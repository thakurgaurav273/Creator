import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { Database } from './schema';

// Calendar dates (DATE, OID 1082) stay 'YYYY-MM-DD' strings. The default parser turns them into a Date at
// local midnight, which shifts the day in any timezone west of the server's.
pg.types.setTypeParser(1082, (v: string) => v);

// Pool settings (BUILD_SPEC §17): statement_timeout 5 s for the API, 60 s for the worker;
// idle_in_transaction_session_timeout 10 s for both.
export interface PoolOptions {
  connectionString: string;
  max: number;
  statementTimeoutMs: number;
  applicationName: string;
}

export function createPool(o: PoolOptions): pg.Pool {
  return new pg.Pool({
    connectionString: o.connectionString,
    max: o.max,
    statement_timeout: o.statementTimeoutMs,
    idle_in_transaction_session_timeout: 10_000,
    application_name: o.applicationName,
    connectionTimeoutMillis: 5_000,
  });
}

export function createDb(pool: pg.Pool): Kysely<Database> {
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}

export type Db = Kysely<Database>;
