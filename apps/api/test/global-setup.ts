import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { TEST_ROLE_PASSWORDS } from './roles';

// One PostgreSQL 17 container for the integration run. Each test file creates its own database in it
// (test/db.ts), so files are isolated and can run in parallel.

declare module 'vitest' {
  export interface ProvidedContext {
    pgAdminUrl: string;
  }
}

let container: StartedPostgreSqlContainer | undefined;

export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  // TEST_PG_ADMIN_URL: use an existing PostgreSQL (superuser URL) instead of starting a container, for machines
  // where Docker cannot pull images. Each test file still gets its own throwaway database.
  let adminUrl = process.env.TEST_PG_ADMIN_URL;
  if (!adminUrl) {
    container = await new PostgreSqlContainer('postgres:17-alpine')
      .withDatabase('postgres')
      .withUsername('postgres')
      .withPassword('postgres')
      .start();
    adminUrl = container.getConnectionUri();
  }

  // Same roles as infra/postgres/init/10-roles.sh (BUILD_SPEC §6 DB roles). On an existing server the roles may
  // already exist; they are reset to the test passwords.
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  for (const [role, password] of [
    ['app_migrator', TEST_ROLE_PASSWORDS.migrator],
    ['app_runtime', TEST_ROLE_PASSWORDS.runtime],
  ] as const) {
    const exists = await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
    await admin.query(`${exists.rowCount ? 'ALTER' : 'CREATE'} ROLE ${role} LOGIN PASSWORD '${password}'`);
  }
  await admin.end();

  project.provide('pgAdminUrl', adminUrl);
  return async () => {
    await container?.stop();
  };
}
