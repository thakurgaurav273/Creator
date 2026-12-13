import { resolve } from 'node:path';
import { z } from 'zod';

// Environment configuration (BUILD_SPEC §5 config/, §11). Every process validates its environment at boot and
// refuses to start on invalid config. Error messages name the variable but never echo its value.

const postgresUrl = z
  .string()
  .min(1)
  .refine((v) => {
    try {
      const u = new URL(v);
      return u.protocol === 'postgres:' || u.protocol === 'postgresql:';
    } catch {
      return false;
    }
  }, 'must be a postgres:// or postgresql:// URL');

const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

const origin = z.string().refine((v) => {
  try {
    const u = new URL(v);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.origin === v;
  } catch {
    return false;
  }
}, 'must be an origin like https://creator.grovyn.in (scheme + host + optional port, no path)');

const base = {
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_VERSION: z.string().min(1).default('0.0.0-dev'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: postgresUrl,
  DB_POOL_MAX: int(1, 100).default(10),
  MIGRATIONS_DIR: z.string().min(1).default('migrations'),
};

export const apiEnvSchema = z.object({
  ...base,
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: int(1, 65535).default(3000),
  /** Comma-separated browser origins allowed to call the API with credentials. Empty = same-origin only. */
  CORS_ORIGINS: z
    .string()
    .default('')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    )
    .pipe(z.array(origin)),
  /** Number of reverse proxies in front of the API (Express "trust proxy"). 0 = none. */
  TRUST_PROXY_HOPS: int(0, 10).default(0),
  BODY_LIMIT_KB: int(1, 10240).default(100),
  DB_STATEMENT_TIMEOUT_MS: int(100, 600_000).default(5_000),
  SHUTDOWN_GRACE_MS: int(0, 120_000).default(10_000),
});

export const workerEnvSchema = z.object({
  ...base,
  DB_STATEMENT_TIMEOUT_MS: int(100, 600_000).default(60_000),
  WORKER_POLL_MS: int(100, 60_000).default(1_000),
  WORKER_BATCH_SIZE: int(1, 100).default(5),
  /** A RUNNING job whose lock is older than this is treated as abandoned (worker crashed) and claimed again. */
  WORKER_LOCK_TIMEOUT_S: int(30, 86_400).default(600),
  /** If set, the worker touches this file after every poll; the container healthcheck reads its age. */
  WORKER_HEARTBEAT_FILE: z.string().min(1).optional(),
  SHUTDOWN_GRACE_MS: int(0, 120_000).default(30_000),
});

/** Migrations and seeds run as the DDL role when DATABASE_MIGRATOR_URL is set (BUILD_SPEC §6 DB roles). */
export const migrateEnvSchema = z.object({
  ...base,
  DATABASE_URL: postgresUrl.optional(),
  DATABASE_MIGRATOR_URL: postgresUrl.optional(),
}).refine((e) => e.DATABASE_MIGRATOR_URL || e.DATABASE_URL, {
  message: 'set DATABASE_MIGRATOR_URL (preferred) or DATABASE_URL',
  path: ['DATABASE_MIGRATOR_URL'],
});

export type ApiConfig = z.infer<typeof apiEnvSchema>;
export type WorkerConfig = z.infer<typeof workerEnvSchema>;
export type MigrateConfig = z.infer<typeof migrateEnvSchema>;

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super('Invalid configuration:\n' + problems.map((p) => '  - ' + p).join('\n'));
    this.name = 'ConfigError';
  }
}

export function loadConfig<S extends z.ZodType>(schema: S, env: NodeJS.ProcessEnv = process.env): z.infer<S> {
  const r = schema.safeParse(env);
  if (!r.success) {
    // Only the variable name and the rule; never the value (it may be a secret).
    throw new ConfigError(r.error.issues.map((i) => `${i.path.join('.') || '(env)'}: ${i.message}`));
  }
  return r.data;
}

export const migrationsDir = (c: { MIGRATIONS_DIR: string }): string => resolve(process.cwd(), c.MIGRATIONS_DIR);
