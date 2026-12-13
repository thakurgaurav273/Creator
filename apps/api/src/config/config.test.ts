import { describe, expect, it } from 'vitest';
import { apiEnvSchema, ConfigError, loadConfig, migrateEnvSchema, workerEnvSchema } from './index';

const ok = { DATABASE_URL: 'postgres://app_runtime:s3cret-value@db:5432/grovyn' };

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
    ['DATABASE_URL missing', {}, 'DATABASE_URL'],
    ['DATABASE_URL not postgres', { DATABASE_URL: 'mysql://x@y/z' }, 'DATABASE_URL'],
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
      loadConfig(apiEnvSchema, { DATABASE_URL: 'mysql://root:hunter2-secret@db/x', PORT: 'hunter2-port' });
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).not.toContain('hunter2');
    }
  });

  it('migrations accept DATABASE_MIGRATOR_URL alone, and need one of the two URLs', () => {
    expect(loadConfig(migrateEnvSchema, { DATABASE_MIGRATOR_URL: ok.DATABASE_URL }).DATABASE_MIGRATOR_URL).toBe(ok.DATABASE_URL);
    expect(() => loadConfig(migrateEnvSchema, {})).toThrow(ConfigError);
  });
});
