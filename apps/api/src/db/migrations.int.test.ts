import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, MIGRATIONS_DIR, silentLogger, type TestDatabase } from '../../test/db';
import { assertSchemaUpToDate, listMigrationFiles, migrate, SchemaBehindError, schemaStatus } from './migrations';

// Gate P1: migrate up → down → up works, on a real PostgreSQL 17, as the DDL role.

const APP_TABLES = [
  'admission_settings',
  'admission_slots',
  'application_events',
  'application_notes',
  'applications',
  'audience_snapshots',
  'audit_log',
  'auth_tokens',
  'barter_items',
  'bio_links',
  'blocked_enquiry_emails',
  'blocks',
  'brand_contacts',
  'brand_enquiries',
  'brand_enquiry_creators',
  'brand_enquiry_events',
  'brand_enquiry_notes',
  'brand_enquiry_requested_creators',
  'brands',
  'budget_ranges',
  'campaign_metrics',
  'categories',
  'collab_requests',
  'collab_types',
  'collaborations',
  'connections',
  'consents',
  'content_plan_items',
  'content_platforms',
  'countries',
  'creator_collab_types',
  'creator_formats',
  'creator_languages',
  'creator_notes',
  'creator_payment_details',
  'creator_subcategories',
  'creators',
  'deal_activities',
  'deals',
  'deliverable_revisions',
  'deliverables',
  'districts',
  'email_log',
  'email_suppressions',
  'exclusivities',
  'expenses',
  'feature_flags',
  'feature_interest',
  'featured_creators',
  'feedback',
  'formats',
  'idempotency_keys',
  'industries',
  'invite_codes',
  'invoice_line_items',
  'invoice_number_counters',
  'invoices',
  'jobs',
  'languages',
  'media_assets',
  'media_kits',
  'message_templates',
  'network_settings',
  'notification_preferences',
  'notifications',
  'opportunities',
  'opportunity_applications',
  'payments',
  'platform_settings',
  'policy_versions',
  'portfolio_items',
  'privacy_requests',
  'profile_edits',
  'profile_events',
  'profile_view_daily',
  'rate_limit_buckets',
  'reference_seed_runs',
  'reminders',
  'reports',
  'review_rubric_items',
  'safety_case_reports',
  'safety_cases',
  'saved_creators',
  'services',
  'sessions',
  'setup_call_requests',
  'social_accounts',
  'social_platforms',
  'staff_login_events',
  'staff_members',
  'states',
  'subcategories',
  'tasks',
  'timelines',
  'usage_rights',
  'users',
];

let t: TestDatabase;
let admin: pg.Client;

const tables = async () =>
  (
    await admin.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`
    )
  ).rows.map((r) => r.table_name);
const extensions = async () =>
  (await admin.query<{ extname: string }>(`SELECT extname FROM pg_extension ORDER BY 1`)).rows.map((r) => r.extname);

beforeAll(async () => {
  t = await createTestDatabase();
  admin = new pg.Client({ connectionString: t.adminUrl });
  await admin.connect();
});
afterAll(async () => {
  await admin?.end();
  await t?.drop();
});

describe('migrations', () => {
  it('every migration file has an up and a down section', async () => {
    const files = await listMigrationFiles(MIGRATIONS_DIR);
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const text = readFileSync(resolve(MIGRATIONS_DIR, f + '.sql'), 'utf8');
      expect(text, f).toMatch(/^\s*-- Up Migration/m);
      expect(text, f).toMatch(/^\s*-- Down Migration/m);
    }
  });

  it('reports every migration as pending on an empty database', async () => {
    const s = await schemaStatus(admin, MIGRATIONS_DIR);
    expect(s.applied).toEqual([]);
    expect(s.pending).toEqual(await listMigrationFiles(MIGRATIONS_DIR));
    await expect(assertSchemaUpToDate(admin, MIGRATIONS_DIR)).rejects.toBeInstanceOf(SchemaBehindError);
  });

  it('up creates every table and the extensions', async () => {
    await t.migrateUp();
    expect(await tables()).toEqual([...APP_TABLES, 'pgmigrations'].sort());
    expect(await extensions()).toEqual(expect.arrayContaining(['citext', 'pg_trgm', 'unaccent']));
    const s = await assertSchemaUpToDate(admin, MIGRATIONS_DIR);
    expect(s.applied).toEqual(await listMigrationFiles(MIGRATIONS_DIR));
  });

  it('up again is a no-op', async () => {
    const ran = await migrate({ databaseUrl: t.migratorUrl, dir: MIGRATIONS_DIR, direction: 'up', logger: silentLogger });
    expect(ran).toEqual([]);
  });

  it('down one step reverts only the latest migration', async () => {
    const files = await listMigrationFiles(MIGRATIONS_DIR);
    const ran = await migrate({ databaseUrl: t.migratorUrl, dir: MIGRATIONS_DIR, direction: 'down', logger: silentLogger });
    expect(ran.map((m) => m.name)).toEqual([files.at(-1)]);
    expect((await schemaStatus(admin, MIGRATIONS_DIR)).pending).toEqual([files.at(-1)]);
  });

  it('down all removes everything the migrations created', async () => {
    await migrate({ databaseUrl: t.migratorUrl, dir: MIGRATIONS_DIR, direction: 'down', count: Infinity, logger: silentLogger });
    expect(await tables()).toEqual(['pgmigrations']);
    expect(await extensions()).toEqual(['plpgsql']);
    expect((await admin.query(`SELECT count(*)::int AS n FROM pgmigrations`)).rows[0].n).toBe(0);
    expect((await admin.query(`SELECT count(*)::int AS n FROM pg_proc WHERE proname = 'set_updated_at'`)).rows[0].n).toBe(0);
  });

  it('up again after down all recreates the same schema', async () => {
    await t.migrateUp();
    expect(await tables()).toEqual([...APP_TABLES, 'pgmigrations'].sort());
    await assertSchemaUpToDate(admin, MIGRATIONS_DIR);
  });
});

describe('database roles', () => {
  it('app_runtime can read and write application tables', async () => {
    const rt = new pg.Client({ connectionString: t.runtimeUrl });
    await rt.connect();
    try {
      await rt.query(`INSERT INTO countries (code, name) VALUES ('ZZ', 'Test Country 001')`);
      await rt.query(`UPDATE countries SET name = 'Test Country 002' WHERE code = 'ZZ'`);
      await rt.query(`DELETE FROM countries WHERE code = 'ZZ'`);
      await rt.query(`SELECT count(*) FROM pgmigrations`);
    } finally {
      await rt.end();
    }
  });

  it('app_runtime cannot change the schema or the migrations table', async () => {
    const rt = new pg.Client({ connectionString: t.runtimeUrl });
    await rt.connect();
    try {
      await expect(rt.query(`CREATE TABLE nope (id int)`)).rejects.toThrow(/permission denied/);
      await expect(rt.query(`DROP TABLE countries`)).rejects.toThrow(/must be owner/);
      await expect(rt.query(`ALTER TABLE countries ADD COLUMN x int`)).rejects.toThrow(/must be owner/);
      await expect(rt.query(`DELETE FROM pgmigrations`)).rejects.toThrow(/permission denied/);
      await expect(rt.query(`INSERT INTO pgmigrations (name, run_on) VALUES ('x', now())`)).rejects.toThrow(
        /permission denied/
      );
    } finally {
      await rt.end();
    }
  });

  it('the updated_at trigger maintains updated_at', async () => {
    await admin.query(`INSERT INTO countries (code, name) VALUES ('ZY', 'Test Country 003')`);
    const before = (await admin.query(`SELECT updated_at FROM countries WHERE code = 'ZY'`)).rows[0].updated_at as Date;
    await new Promise((r) => setTimeout(r, 20));
    await admin.query(`UPDATE countries SET name = 'Test Country 004' WHERE code = 'ZY'`);
    const after = (await admin.query(`SELECT updated_at FROM countries WHERE code = 'ZY'`)).rows[0].updated_at as Date;
    expect(after.getTime()).toBeGreaterThan(before.getTime());
    await admin.query(`DELETE FROM countries WHERE code = 'ZY'`);
  });
});
