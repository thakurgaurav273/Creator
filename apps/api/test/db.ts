import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import pg from 'pg';
import { inject } from 'vitest';
import { migrate } from '../src/db/migrations';
import { createDb, createPool, type Db } from '../src/db/pool';
import { createLogger } from '../src/lib/logger';
import { TEST_ROLE_PASSWORDS } from './roles';

export const MIGRATIONS_DIR = resolve(import.meta.dirname, '../migrations');
export const silentLogger = createLogger({ level: 'silent', service: 'test', version: 'test' });

export interface TestDatabase {
  name: string;
  adminUrl: string;
  migratorUrl: string;
  runtimeUrl: string;
  migrateUp(): Promise<void>;
  /** A Kysely instance connected as app_runtime (what the API uses). */
  runtimeDb(): Db;
  /** A Kysely instance connected as app_migrator (what migrations and seeds use). */
  migratorDb(): Db;
  drop(): Promise<void>;
}

const withDb = (url: string, db: string) => {
  const u = new URL(url);
  u.pathname = '/' + db;
  return u;
};

/** A fresh, empty database owned by app_migrator, like production (infra/postgres/init/10-roles.sh). */
export async function createTestDatabase(): Promise<TestDatabase> {
  const adminRoot = inject('pgAdminUrl');
  const name = 't_' + randomBytes(6).toString('hex');
  const admin = new pg.Client({ connectionString: adminRoot });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name} OWNER app_migrator`);
  await admin.query(`GRANT CONNECT ON DATABASE ${name} TO app_runtime`);
  await admin.end();

  const asRole = (user: string, password: string) => {
    const u = withDb(adminRoot, name);
    u.username = user;
    u.password = password;
    return u.toString();
  };
  const migratorUrl = asRole('app_migrator', TEST_ROLE_PASSWORDS.migrator);
  const runtimeUrl = asRole('app_runtime', TEST_ROLE_PASSWORDS.runtime);
  // Pools are ended directly: Kysely's destroy() skips a pool it never used.
  const pools: pg.Pool[] = [];
  const open = (url: string) => {
    const pool = createPool({ connectionString: url, max: 5, statementTimeoutMs: 30_000, applicationName: 'test' });
    pools.push(pool);
    return createDb(pool);
  };

  return {
    name,
    adminUrl: withDb(adminRoot, name).toString(),
    migratorUrl,
    runtimeUrl,
    migrateUp: async () => {
      await migrate({ databaseUrl: migratorUrl, dir: MIGRATIONS_DIR, direction: 'up', logger: silentLogger });
    },
    runtimeDb: () => open(runtimeUrl),
    migratorDb: () => open(migratorUrl),
    drop: async () => {
      await Promise.all(pools.map((p) => p.end()));
      const a = new pg.Client({ connectionString: adminRoot });
      await a.connect();
      await a.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await a.end();
    },
  };
}
