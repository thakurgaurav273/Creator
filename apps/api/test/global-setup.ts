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
  container = await new PostgreSqlContainer('postgres:17-alpine')
    .withDatabase('postgres')
    .withUsername('postgres')
    .withPassword('postgres')
    .start();
  const adminUrl = container.getConnectionUri();

  // Same roles as infra/postgres/init/10-roles.sh (BUILD_SPEC §6 DB roles).
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE ROLE app_migrator LOGIN PASSWORD '${TEST_ROLE_PASSWORDS.migrator}'`);
  await admin.query(`CREATE ROLE app_runtime LOGIN PASSWORD '${TEST_ROLE_PASSWORDS.runtime}'`);
  await admin.end();

  project.provide('pgAdminUrl', adminUrl);
  return async () => {
    await container?.stop();
  };
}
