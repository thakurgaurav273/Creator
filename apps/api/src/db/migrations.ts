import { readdir } from 'node:fs/promises';
import { runner } from 'node-pg-migrate';

type RunMigration = Awaited<ReturnType<typeof runner>>[number];
import pg from 'pg';
import type { Logger } from '../lib/logger';

// Plain SQL migrations with up and down sections (node-pg-migrate). Never edit a migration that has been applied.
export const MIGRATIONS_TABLE = 'pgmigrations';

/** Migration names from the directory, in apply order (file name without `.sql`). */
export async function listMigrationFiles(dir: string): Promise<string[]> {
  const files = (await readdir(dir)).filter((f) => /^\d{4}_[a-z0-9_-]+\.sql$/.test(f)).sort();
  return files.map((f) => f.slice(0, -'.sql'.length));
}

export interface SchemaStatus {
  applied: string[];
  pending: string[];
  /** Applied in the database but not present in this build (the database is ahead, e.g. during a rollback). */
  unknown: string[];
}

export async function schemaStatus(client: pg.Pool | pg.Client, dir: string): Promise<SchemaStatus> {
  const files = await listMigrationFiles(dir);
  const exists = await client.query<{ t: string | null }>('SELECT to_regclass($1) AS t', [MIGRATIONS_TABLE]);
  const applied = exists.rows[0]?.t
    ? (await client.query<{ name: string }>(`SELECT name FROM ${MIGRATIONS_TABLE} ORDER BY run_on, id`)).rows.map(
        (r) => r.name
      )
    : [];
  const appliedSet = new Set(applied);
  const fileSet = new Set(files);
  return {
    applied,
    pending: files.filter((f) => !appliedSet.has(f)),
    unknown: applied.filter((a) => !fileSet.has(a)),
  };
}

export class SchemaBehindError extends Error {
  constructor(readonly pending: string[]) {
    super(`Database schema is behind this build. Pending migrations: ${pending.join(', ')}. Run migrate:up first.`);
    this.name = 'SchemaBehindError';
  }
}

/** BUILD_SPEC §20: the app refuses to start if the schema is behind. */
export async function assertSchemaUpToDate(client: pg.Pool | pg.Client, dir: string): Promise<SchemaStatus> {
  const s = await schemaStatus(client, dir);
  if (s.pending.length) throw new SchemaBehindError(s.pending);
  return s;
}

export async function migrate(opts: {
  databaseUrl: string;
  dir: string;
  direction: 'up' | 'down';
  /** Number of migrations; Infinity for all. Default: all for up, 1 for down. */
  count?: number;
  logger: Logger;
}): Promise<RunMigration[]> {
  const client = new pg.Client({ connectionString: opts.databaseUrl, application_name: 'grovyn-migrate' });
  await client.connect();
  try {
    return await runner({
      dbClient: client,
      dir: opts.dir,
      direction: opts.direction,
      count: opts.count ?? (opts.direction === 'up' ? Infinity : 1),
      migrationsTable: MIGRATIONS_TABLE,
      checkOrder: true,
      singleTransaction: true,
      // Wait for a concurrent migrate run instead of failing (two deploys at once).
      advisoryLockMode: 'wait',
      ignorePattern: '(\\..*)|(.*\\.md)',
      logger: {
        debug: (m: string) => opts.logger.debug(m),
        info: (m: string) => opts.logger.info(m),
        warn: (m: string) => opts.logger.warn(m),
        error: (m: string) => opts.logger.error(m),
      },
    });
  } finally {
    await client.end();
  }
}
