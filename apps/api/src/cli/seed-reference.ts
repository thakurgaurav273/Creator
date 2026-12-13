import { ConfigError, loadConfig, migrateEnvSchema } from '../config';
import { createDb, createPool } from '../db/pool';
import { seedReference } from '../db/seeds/reference';
import { createLogger } from '../lib/logger';

// Loads the versioned reference datasets. Idempotent: unchanged datasets are skipped. Reference data only;
// this never creates creators, brands, metrics or any other user data (BUILD_SPEC §0.3).

async function main(): Promise<number> {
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
  const logger = createLogger({ level: config.LOG_LEVEL, service: 'seed-reference', version: config.APP_VERSION });
  const pool = createPool({
    connectionString: (config.DATABASE_MIGRATOR_URL ?? config.DATABASE_URL) as string,
    max: 1,
    statementTimeoutMs: 60_000,
    applicationName: 'grovyn-seed',
  });
  const db = createDb(pool);
  try {
    const report = await seedReference(db);
    for (const r of report) logger.info(r, `dataset ${r.status}`);
    return 0;
  } finally {
    await db.destroy();
  }
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  }
);
