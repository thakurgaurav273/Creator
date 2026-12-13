import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { Database } from './schema';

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
