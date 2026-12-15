import { writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { ConfigError, loadConfig, migrationsDir, workerEnvSchema } from './config';
import { assertSchemaUpToDate, SchemaBehindError } from './db/migrations';
import { createDb, createPool } from './db/pool';
import { jobHandlers } from './jobs/handlers';
import { mediaLinks } from './modules/media/urls';
import { createReminderService } from './modules/money/records';
import { createNetworkService } from './modules/network/service';
import { createNotificationService } from './modules/notifications/service';
import { createPrivacyService } from './modules/privacy/service';
import { ensureRecurring } from './jobs/recurring';
import { JobRunner } from './jobs/runner';
import { createLogger } from './lib/logger';
import { createAdmissionService } from './modules/admission/service';
import { logSender, resendSender, smtpSender, type EmailSender } from './modules/email/senders';
import { storageFromConfig } from './lib/storage';
import { buildDeps } from './wire';

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig(workerEnvSchema);
  } catch (e) {
    if (e instanceof ConfigError) {
      console.error(e.message);
      process.exit(1);
    }
    throw e;
  }
  const logger = createLogger({ level: config.LOG_LEVEL, service: 'worker', version: config.APP_VERSION });
  const pool = createPool({
    connectionString: config.DATABASE_URL,
    max: config.DB_POOL_MAX,
    statementTimeoutMs: config.DB_STATEMENT_TIMEOUT_MS,
    applicationName: 'grovyn-worker',
  });
  pool.on('error', (err) => logger.error({ err }, 'idle database client error'));
  try {
    await assertSchemaUpToDate(pool, migrationsDir(config));
  } catch (e) {
    logger.fatal({ err: e }, e instanceof SchemaBehindError ? 'refusing to start: schema is behind' : 'database check failed');
    await pool.end();
    process.exit(1);
  }

  const db = createDb(pool);
  const deps = buildDeps({ db, security: config });
  const sender: EmailSender =
    config.EMAIL_PROVIDER === 'smtp'
      ? smtpSender(config.SMTP_URL as string)
      : config.EMAIL_PROVIDER === 'resend'
        ? resendSender(config.RESEND_API_KEY as string)
        : logSender();
  const storage = storageFromConfig(config);
  const handlers = jobHandlers({
    db,
    ring: deps.ring,
    sender,
    emailFrom: config.EMAIL_FROM,
    supportEmail: config.SUPPORT_EMAIL,
    admission: createAdmissionService(deps),
    storage,
    reminders: createReminderService(deps),
    network: createNetworkService(deps, mediaLinks(deps.appOrigin, deps.hashKey)),
    notifications: createNotificationService(deps),
    privacy: createPrivacyService(deps, storage),
    unsubscribe: { appOrigin: deps.appOrigin, hashKey: deps.hashKey },
  });
  const heartbeatFile = config.WORKER_HEARTBEAT_FILE;
  let lastRecurringCheck = 0;
  const runner = new JobRunner({
    db,
    handlers,
    beforePoll: async () => {
      // Recurring jobs run every minute or hour; checking every 15 s is enough.
      if (Date.now() - lastRecurringCheck < 15_000) return;
      lastRecurringCheck = Date.now();
      await ensureRecurring(db);
    },
    workerId: `${hostname()}:${process.pid}`,
    logger,
    batchSize: config.WORKER_BATCH_SIZE,
    lockTimeoutS: config.WORKER_LOCK_TIMEOUT_S,
    ...(heartbeatFile
      ? {
          onPoll: () => {
            try {
              writeFileSync(heartbeatFile, new Date().toISOString());
            } catch (err) {
              logger.warn({ err }, 'could not write heartbeat file');
            }
          },
        }
      : {}),
  });
  logger.info({ jobTypes: Object.keys(handlers), emailProvider: sender.name }, 'worker started');
  const running = runner.start(config.WORKER_POLL_MS);

  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'shutting down; finishing the current job');
    const force = setTimeout(() => {
      logger.error('forced exit after grace period; the running job will be claimed again after its lock expires');
      process.exit(1);
    }, config.SHUTDOWN_GRACE_MS);
    force.unref();
    void runner
      .stop()
      .then(() => running)
      .then(() => db.destroy())
      .then(
        () => {
          logger.info('stopped');
          process.exit(0);
        },
        (err: unknown) => {
          logger.error({ err }, 'error during shutdown');
          process.exit(1);
        }
      );
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

void main();
