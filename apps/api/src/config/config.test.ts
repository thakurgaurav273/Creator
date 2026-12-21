import { describe, expect, it } from 'vitest';
import { apiEnvSchema, ConfigError, loadConfig, migrateEnvSchema, workerEnvSchema } from './index';

const KEY = Buffer.alloc(32, 9).toString('base64');
const ok = {
  DATABASE_URL: 'postgres://app_runtime:s3cret-value@db:5432/grovyn',
  APP_ORIGIN: 'http://localhost:5173',
  ADMIN_ORIGIN: 'http://localhost:5174',
  ENCRYPTION_KEYS: `k1:${KEY}`,
  ENCRYPTION_ACTIVE_KEY_ID: 'k1',
  HASH_KEY: KEY,
};

describe('config', () => {
  it('applies defaults for a minimal valid environment', () => {
    const c = loadConfig(apiEnvSchema, ok);
    expect(c.PORT).toBe(3000);
    expect(c.NODE_ENV).toBe('development');
    expect(c.CORS_ORIGINS).toEqual([]);
    expect(c.DB_STATEMENT_TIMEOUT_MS).toBe(5_000);
    expect(c.BODY_LIMIT_KB).toBe(100);
  });

  it('gives the worker a 60 s statement timeout by default', () => {
    expect(loadConfig(workerEnvSchema, ok).DB_STATEMENT_TIMEOUT_MS).toBe(60_000);
  });

  it('parses a comma-separated CORS origin list', () => {
    const c = loadConfig(apiEnvSchema, { ...ok, CORS_ORIGINS: 'https://creator.grovyn.in, http://localhost:5173' });
    expect(c.CORS_ORIGINS).toEqual(['https://creator.grovyn.in', 'http://localhost:5173']);
  });

  it.each([
    ['DATABASE_URL missing', { ...ok, DATABASE_URL: undefined }, 'DATABASE_URL'],
    ['no encryption keys', { ...ok, ENCRYPTION_KEYS: undefined }, 'ENCRYPTION_KEYS'],
    ['a short encryption key', { ...ok, ENCRYPTION_KEYS: 'k1:c2hvcnQ=' }, 'ENCRYPTION_KEYS'],
    ['the active key id not in the ring', { ...ok, ENCRYPTION_ACTIVE_KEY_ID: 'k9' }, 'ENCRYPTION_ACTIVE_KEY_ID'],
    ['a short HASH_KEY', { ...ok, HASH_KEY: 'c2hvcnQ=' }, 'HASH_KEY'],
    ['plain-http origins in production', { ...ok, NODE_ENV: 'production' }, 'APP_ORIGIN'],
    ['insecure cookies in production', { ...ok, NODE_ENV: 'production', APP_ORIGIN: 'https://a.example', ADMIN_ORIGIN: 'https://b.example', COOKIE_SECURE: 'false' }, 'COOKIE_SECURE'],
    ['DATABASE_URL not postgres', { ...ok, DATABASE_URL: 'mysql://x@y/z' }, 'DATABASE_URL'],
    ['PORT not a number', { ...ok, PORT: 'eighty' }, 'PORT'],
    ['PORT out of range', { ...ok, PORT: '70000' }, 'PORT'],
    ['CORS origin with a path', { ...ok, CORS_ORIGINS: 'https://creator.grovyn.in/app' }, 'CORS_ORIGINS'],
    ['unknown NODE_ENV', { ...ok, NODE_ENV: 'staging' }, 'NODE_ENV'],
  ])('refuses to start when %s', (_name, env, variable) => {
    let err: unknown;
    try {
      loadConfig(apiEnvSchema, env);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(ConfigError);
    expect((err as ConfigError).problems.join('\n')).toContain(variable);
  });

  it('never echoes a value in the error message', () => {
    try {
      loadConfig(apiEnvSchema, { ...ok, DATABASE_URL: 'mysql://root:hunter2-secret@db/x', PORT: 'hunter2-port', ENCRYPTION_KEYS: 'k1:hunter2' });
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).not.toContain('hunter2');
    }
  });

  it('the worker refuses the "log" email provider in production and needs SMTP_URL for smtp', () => {
    const prod = { ...ok, NODE_ENV: 'production', APP_ORIGIN: 'https://a.example', ADMIN_ORIGIN: 'https://b.example' };
    expect(() => loadConfig(workerEnvSchema, { ...prod, EMAIL_PROVIDER: 'log' })).toThrow(/EMAIL_PROVIDER/);
    expect(() => loadConfig(workerEnvSchema, { ...ok, EMAIL_PROVIDER: 'smtp' })).toThrow(/SMTP_URL/);
    expect(loadConfig(workerEnvSchema, { ...ok, EMAIL_PROVIDER: 'smtp', SMTP_URL: 'smtp://mailpit:1025' }).EMAIL_PROVIDER).toBe('smtp');
  });

  it('parses the key ring', () => {
    const c = loadConfig(apiEnvSchema, { ...ok, ENCRYPTION_KEYS: `k1:${KEY},k2:${KEY}`, ENCRYPTION_ACTIVE_KEY_ID: 'k2' });
    expect([...c.ENCRYPTION_KEYS.keys()]).toEqual(['k1', 'k2']);
    expect(c.ENCRYPTION_KEYS.get('k2')?.length).toBe(32);
  });

  it('migrations accept DATABASE_MIGRATOR_URL alone, and need one of the two URLs', () => {
    expect(loadConfig(migrateEnvSchema, { DATABASE_MIGRATOR_URL: ok.DATABASE_URL }).DATABASE_MIGRATOR_URL).toBe(ok.DATABASE_URL);
    expect(() => loadConfig(migrateEnvSchema, {})).toThrow(ConfigError);
  });

  it('treats empty strings as unset for optional variables (Docker Compose / Dokploy)', () => {
    const c = loadConfig(apiEnvSchema, {
      ...ok,
      TURNSTILE_SECRET_KEY: '',
      RESEND_WEBHOOK_SECRET: '',
      S3_ENDPOINT: '',
      S3_PUBLIC_ENDPOINT: '',
    });
    expect(c.TURNSTILE_SECRET_KEY).toBeUndefined();
    expect(c.RESEND_WEBHOOK_SECRET).toBeUndefined();
    expect(c.S3_ENDPOINT).toBeUndefined();
    expect(c.S3_PUBLIC_ENDPOINT).toBeUndefined();

    const w = loadConfig(workerEnvSchema, {
      ...ok,
      EMAIL_PROVIDER: 'smtp',
      SMTP_URL: 'smtp://mailpit:1025',
      RESEND_API_KEY: '',
    });
    expect(w.RESEND_API_KEY).toBeUndefined();

    expect(() =>
      loadConfig(workerEnvSchema, { ...ok, EMAIL_PROVIDER: 'resend', RESEND_API_KEY: '' })
    ).toThrow(/RESEND_API_KEY/);
  });
});
