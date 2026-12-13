import pg from 'pg';
import { ConfigError, loadConfig, migrateEnvSchema, migrationsDir } from '../config';
import { migrate, schemaStatus } from '../db/migrations';
import { createLogger } from '../lib/logger';

// Usage: migrate up | migrate down [--count N | --all] | migrate status
// Runs as DATABASE_MIGRATOR_URL (the DDL role) when set, else DATABASE_URL.

const USAGE = 'usage: migrate up | migrate down [--count N | --all] | migrate status';

async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  let config;
  try {
    config = loadConfig(migrateEnvSchema);
  } catch (e) {
    if (e instanceof ConfigError) {
      console.error(e.message);
      return 1;
    }
    throw e;
  }
  const logger = createLogger({ level: config.LOG_LEVEL, service: 'migrate', version: config.APP_VERSION });
  const databaseUrl = (config.DATABASE_MIGRATOR_URL ?? config.DATABASE_URL) as string;
  const dir = migrationsDir(config);

  if (cmd === 'status') {
    const client = new pg.Client({ connectionString: databaseUrl });
    await client.connect();
    try {
      const s = await schemaStatus(client, dir);
      logger.info({ applied: s.applied, pending: s.pending, unknown: s.unknown }, 'migration status');
      return 0;
    } finally {
      await client.end();
    }
  }
  if (cmd !== 'up' && cmd !== 'down') {
    console.error(USAGE);
    return 2;
  }
  let count: number | undefined;
  if (rest[0] === '--all') count = Infinity;
  else if (rest[0] === '--count') {
    count = Number(rest[1]);
    if (!Number.isInteger(count) || count < 1) {
      console.error(USAGE);
      return 2;
    }
  } else if (rest.length) {
    console.error(USAGE);
    return 2;
  }
  const ran = await migrate({ databaseUrl, dir, direction: cmd, ...(count !== undefined ? { count } : {}), logger });
  logger.info({ direction: cmd, migrations: ran.map((m) => m.name) }, ran.length ? 'migrations run' : 'nothing to run');
  return 0;
}

// `pnpm run x -- --all` passes the `--` through; it is not an argument.
main(process.argv.slice(2).filter((a) => a !== '--')).then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }
);
