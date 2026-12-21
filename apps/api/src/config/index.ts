import { resolve } from 'node:path';
import { z } from 'zod';

// Environment configuration (BUILD_SPEC §5 config/, §11). Every process validates its environment at boot and
// refuses to start on invalid config. Error messages name the variable but never echo its value.
// docs/CONFIG.md documents every variable.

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
const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
/** Treat empty strings (common in Docker Compose / Dokploy UIs) as unset for optional variables. */
const emptyToUndef = (v: unknown) => (v === '' ? undefined : v);

const origin = z.string().refine((v) => {
  try {
    const u = new URL(v);
    return (u.protocol === 'https:' || u.protocol === 'http:') && u.origin === v;
  } catch {
    return false;
  }
}, 'must be an origin like https://creator.grovyn.in (scheme + host + optional port, no path)');

const base64Key = (minBytes: number) =>
  z.string().refine((v) => {
    try {
      return Buffer.from(v, 'base64').length >= minBytes;
    } catch {
      return false;
    }
  }, `must be base64 of at least ${minBytes} random bytes`);

/** "k1:<base64 32 bytes>,k2:<base64 32 bytes>" — every key ever used, so old ciphertext stays readable. */
const keyRing = z
  .string()
  .min(1)
  .transform((v, ctx) => {
    const keys = new Map<string, Buffer>();
    for (const part of v.split(',').map((s) => s.trim()).filter(Boolean)) {
      const i = part.indexOf(':');
      const id = part.slice(0, i);
      const key = Buffer.from(part.slice(i + 1), 'base64');
      if (i < 1 || !/^[a-z0-9]{1,16}$/.test(id) || key.length !== 32) {
        ctx.addIssue({ code: 'custom', message: 'each entry must be "<id>:<base64 of 32 bytes>", id a-z0-9' });
        return z.NEVER;
      }
      keys.set(id, key);
    }
    if (!keys.size) {
      ctx.addIssue({ code: 'custom', message: 'at least one key is required' });
      return z.NEVER;
    }
    return keys;
  });

const base = {
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_VERSION: z.string().min(1).default('0.0.0-dev'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: postgresUrl,
  DB_POOL_MAX: int(1, 100).default(10),
  MIGRATIONS_DIR: z.string().min(1).default('migrations'),
};

/** Secrets and links shared by the API, the worker and the CLIs that create tokens or emails. */
const security = {
  /** Public origin of the creator web app; used in email links and the CSRF origin check. */
  APP_ORIGIN: origin,
  /** Origin of the admin panel; used in staff invite links and the CSRF origin check. */
  ADMIN_ORIGIN: origin,
  /** AES-256-GCM keys for PAN, GSTIN, phone, bank account, TOTP secrets and queued email data. */
  ENCRYPTION_KEYS: keyRing,
  /** Key id used for new ciphertext; must be one of ENCRYPTION_KEYS. */
  ENCRYPTION_ACTIVE_KEY_ID: z.string().regex(/^[a-z0-9]{1,16}$/),
  /** HMAC key for pseudonymising IP addresses and emails in logs and rate limits. */
  HASH_KEY: base64Key(32),
  /** Support address shown in emails (D8). */
  SUPPORT_EMAIL: z.email().default('contact@grovyn.in'),
  /** Cloudflare Turnstile secret. When set, the application and brand enquiry forms need a valid Turnstile token. */
  TURNSTILE_SECRET_KEY: z.preprocess(emptyToUndef, z.string().min(8).max(200).optional()),
  /** Resend webhook signing secret (whsec_…). When set, bounce and complaint events are accepted at /api/v1/webhooks/resend. */
  RESEND_WEBHOOK_SECRET: z.preprocess(emptyToUndef, z.string().min(8).max(200).optional()),
};

/**
 * S3-compatible object storage (BUILD_SPEC §4 Files: Cloudflare R2 in production, SeaweedFS locally, ADR-011).
 * Optional outside production: without S3_BUCKET, uploads answer 503 STORAGE_UNAVAILABLE.
 */
const storage = {
  S3_ENDPOINT: z.preprocess(emptyToUndef, z.url({ protocol: /^https?$/ }).optional()),
  /** Endpoint used in presigned upload URLs given to browsers; defaults to S3_ENDPOINT. */
  S3_PUBLIC_ENDPOINT: z.preprocess(emptyToUndef, z.url({ protocol: /^https?$/ }).optional()),
  S3_REGION: z.string().min(1).default('auto'),
  S3_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, 'must be a valid bucket name').optional(),
  S3_ACCESS_KEY_ID: z.string().min(1).optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  S3_FORCE_PATH_STYLE: bool.default(true),
};

const withStorageRules = <T extends z.ZodObject>(schema: T): T =>
  schema.superRefine((out, ctx) => {
    const e = out as Record<string, unknown>;
    const set = ['S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'].filter((k) => e[k] !== undefined);
    if (set.length > 0 && set.length < 3)
      for (const k of ['S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'])
        if (e[k] === undefined) ctx.addIssue({ code: 'custom', path: [k], message: 'set all of S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY' });
    if (e.NODE_ENV === 'production' && e.S3_BUCKET === undefined)
      ctx.addIssue({ code: 'custom', path: ['S3_BUCKET'], message: 'object storage is required in production' });
  });

const withSecurityRules = <T extends z.ZodObject>(schema: T): T =>
  schema.superRefine((out, ctx) => {
    const e = out as Record<string, unknown>;
    const ring = e.ENCRYPTION_KEYS as Map<string, Buffer> | undefined;
    if (ring && !ring.has(e.ENCRYPTION_ACTIVE_KEY_ID as string))
      ctx.addIssue({ code: 'custom', path: ['ENCRYPTION_ACTIVE_KEY_ID'], message: 'must name a key in ENCRYPTION_KEYS' });
    if (e.NODE_ENV === 'production') {
      for (const k of ['APP_ORIGIN', 'ADMIN_ORIGIN'] as const)
        if (typeof e[k] === 'string' && !(e[k] as string).startsWith('https://'))
          ctx.addIssue({ code: 'custom', path: [k], message: 'must use https in production' });
      if (e.COOKIE_SECURE === false)
        ctx.addIssue({ code: 'custom', path: ['COOKIE_SECURE'], message: 'must be true in production' });
      if (e.EMAIL_PROVIDER === 'log')
        ctx.addIssue({ code: 'custom', path: ['EMAIL_PROVIDER'], message: '"log" sends nothing and is not allowed in production' });
    }
  });

export const apiEnvSchema = withStorageRules(withSecurityRules(
  z.object({
    ...base,
    ...security,
    ...storage,
    /**
     * Where the API reads the web app's index.html to render public profile pages (BUILD_SPEC §8 Pages), e.g.
     * http://web:8080/index.html. Unset: a minimal page that still has the meta tags and content.
     */
    WEB_INDEX_URL: z.url({ protocol: /^https?$/ }).optional(),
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
    /** Secure flag on cookies. Only `false` for plain-http local development; required true in production. */
    COOKIE_SECURE: bool.default(true),
    CREATOR_SESSION_IDLE_DAYS: int(1, 365).default(30),
    CREATOR_SESSION_MAX_DAYS: int(1, 365).default(90),
    STAFF_SESSION_IDLE_MINUTES: int(5, 1440).default(30),
    STAFF_SESSION_MAX_HOURS: int(1, 72).default(12),
    /** Folder with data files (common-password list). */
    DATA_DIR: z.string().min(1).default('data'),
  })
));

export const workerEnvSchema = withStorageRules(withSecurityRules(
  z.object({
    ...base,
    ...security,
    ...storage,
    DB_STATEMENT_TIMEOUT_MS: int(100, 600_000).default(60_000),
    WORKER_POLL_MS: int(100, 60_000).default(1_000),
    WORKER_BATCH_SIZE: int(1, 100).default(5),
    /** A RUNNING job whose lock is older than this is treated as abandoned (worker crashed) and claimed again. */
    WORKER_LOCK_TIMEOUT_S: int(30, 86_400).default(600),
    /** If set, the worker touches this file after every poll; the container healthcheck reads its age. */
    WORKER_HEARTBEAT_FILE: z.string().min(1).optional(),
    SHUTDOWN_GRACE_MS: int(0, 120_000).default(30_000),
    /** smtp (Mailpit locally), resend (production default, D5), or log (development only: sends nothing). */
    EMAIL_PROVIDER: z.enum(['smtp', 'resend', 'log']).default('log'),
    EMAIL_FROM: z.string().min(3).default('Grovyn <no-reply@grovyn.in>'),
    SMTP_URL: z.preprocess(emptyToUndef, z.url({ protocol: /^smtps?$/ }).optional()),
    RESEND_API_KEY: z.preprocess(emptyToUndef, z.string().min(10).optional()),
  }).superRefine((e, ctx) => {
    if (e.EMAIL_PROVIDER === 'smtp' && !e.SMTP_URL)
      ctx.addIssue({ code: 'custom', path: ['SMTP_URL'], message: 'required when EMAIL_PROVIDER=smtp' });
    if (e.EMAIL_PROVIDER === 'resend' && !e.RESEND_API_KEY)
      ctx.addIssue({ code: 'custom', path: ['RESEND_API_KEY'], message: 'required when EMAIL_PROVIDER=resend' });
  })
));

/** Migrations and seeds run as the DDL role when DATABASE_MIGRATOR_URL is set (BUILD_SPEC §6 DB roles). */
export const migrateEnvSchema = z.object({
  ...base,
  DATABASE_URL: postgresUrl.optional(),
  DATABASE_MIGRATOR_URL: postgresUrl.optional(),
}).refine((e) => e.DATABASE_MIGRATOR_URL || e.DATABASE_URL, {
  message: 'set DATABASE_MIGRATOR_URL (preferred) or DATABASE_URL',
  path: ['DATABASE_MIGRATOR_URL'],
});

/** CLIs that write tokens, encrypted data or queued emails (bootstrap-admin, rotate-keys). */
export const adminCliEnvSchema = withSecurityRules(
  z.object({
    ...base,
    ...security,
    DATABASE_URL: postgresUrl.optional(),
    DATABASE_MIGRATOR_URL: postgresUrl.optional(),
  })
).refine((e) => e.DATABASE_MIGRATOR_URL || e.DATABASE_URL, {
  message: 'set DATABASE_MIGRATOR_URL or DATABASE_URL',
  path: ['DATABASE_URL'],
});

export type ApiConfig = z.infer<typeof apiEnvSchema>;
export type WorkerConfig = z.infer<typeof workerEnvSchema>;
export type MigrateConfig = z.infer<typeof migrateEnvSchema>;
export type AdminCliConfig = z.infer<typeof adminCliEnvSchema>;
/** The settings every token/encryption user needs. */
export type SecurityConfig = Pick<
  ApiConfig,
  'APP_ORIGIN' | 'ADMIN_ORIGIN' | 'ENCRYPTION_KEYS' | 'ENCRYPTION_ACTIVE_KEY_ID' | 'HASH_KEY' | 'SUPPORT_EMAIL' | 'TURNSTILE_SECRET_KEY' | 'RESEND_WEBHOOK_SECRET'
>;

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
export const dataDir = (c: { DATA_DIR: string }): string => resolve(process.cwd(), c.DATA_DIR);
