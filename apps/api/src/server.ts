import { sql } from 'kysely';
import { createServer } from 'node:http';
import { createApp } from './app';
import { apiEnvSchema, ConfigError, dataDir, loadConfig, migrationsDir } from './config';
import { assertSchemaUpToDate, schemaStatus, SchemaBehindError } from './db/migrations';
import { createDb, createPool } from './db/pool';
import { createLogger } from './lib/logger';
import { loadPasswordPolicy } from './modules/auth/passwords';
import { createReferenceRepo } from './modules/reference/repo';
import { createReferenceService } from './modules/reference/service';
import { storageFromConfig } from './lib/storage';
import { sessionConfigOf, wireServices } from './wire';

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig(apiEnvSchema);
  } catch (e) {
    if (e instanceof ConfigError) {
      console.error(e.message);
      process.exit(1);
    }
    throw e;
  }
  const logger = createLogger({ level: config.LOG_LEVEL, service: 'api', version: config.APP_VERSION });
  const pool = createPool({
    connectionString: config.DATABASE_URL,
    max: config.DB_POOL_MAX,
    statementTimeoutMs: config.DB_STATEMENT_TIMEOUT_MS,
    applicationName: 'grovyn-api',
  });
  pool.on('error', (err) => logger.error({ err }, 'idle database client error'));
  const dir = migrationsDir(config);

  try {
    await assertSchemaUpToDate(pool, dir);
  } catch (e) {
    logger.fatal({ err: e }, e instanceof SchemaBehindError ? 'refusing to start: schema is behind' : 'database check failed');
    await pool.end();
    process.exit(1);
  }

  const db = createDb(pool);
  const { services, authResolver } = wireServices({
    db,
    security: config,
    passwords: loadPasswordPolicy(dataDir(config)),
    sessions: sessionConfigOf(config),
    storage: storageFromConfig(config),
    pages: { webIndexUrl: config.WEB_INDEX_URL },
  });
  const app = createApp({
    config,
    logger,
    checks: {
      database: async () => {
        try {
          await pool.query('SELECT 1');
          return true;
        } catch {
          return false;
        }
      },
      migrationsUpToDate: async () => (await schemaStatus(pool, dir)).pending.length === 0,
    },
    // Measured at each /metrics scrape: the figures the alerts in docs/RUNBOOK.md watch.
    gauges: async () => {
      const q = await sql<{ queued: string; oldest: string | null; dead: string }>`
        SELECT count(*) FILTER (WHERE status = 'QUEUED' AND run_at <= now())::text AS queued,
               extract(epoch FROM now() - min(run_at) FILTER (WHERE status = 'QUEUED' AND run_at <= now()))::text AS oldest,
               count(*) FILTER (WHERE status = 'DEAD')::text AS dead
        FROM jobs`.execute(db);
      const m = await sql<{ failed: string; queued: string }>`
        SELECT count(*) FILTER (WHERE status IN ('FAILED', 'BOUNCED', 'COMPLAINED') AND created_at > now() - interval '24 hours')::text AS failed,
               count(*) FILTER (WHERE status = 'QUEUED')::text AS queued
        FROM email_log`.execute(db);
      const j = q.rows[0];
      const e = m.rows[0];
      return {
        jobs_queued_due: Number(j?.queued ?? 0),
        jobs_oldest_queued_seconds: Number(j?.oldest ?? 0),
        jobs_dead: Number(j?.dead ?? 0),
        email_failed_24h: Number(e?.failed ?? 0),
        email_queued: Number(e?.queued ?? 0),
        db_pool_total: pool.totalCount,
        db_pool_idle: pool.idleCount,
        db_pool_waiting: pool.waitingCount,
      };
    },
    reference: createReferenceService(createReferenceRepo(db)),
    services,
    authResolver,
  });

  const server = createServer(app);
  server.keepAliveTimeout = 65_000;
  server.listen(config.PORT, config.HOST, () => logger.info({ port: config.PORT }, 'api listening'));

  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'shutting down');
    const force = setTimeout(() => {
      logger.error('forced exit after grace period');
      process.exit(1);
    }, config.SHUTDOWN_GRACE_MS);
    force.unref();
    server.close(() => {
      void db.destroy().then(
        () => {
          logger.info('stopped');
          process.exit(0);
        },
        (err: unknown) => {
          logger.error({ err }, 'error closing database pool');
          process.exit(1);
        }
      );
    });
    server.closeIdleConnections();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

void main();
