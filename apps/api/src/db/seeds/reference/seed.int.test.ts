import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../../../../test/db';
import type { Db } from '../../pool';
import { DATASETS, seedReference, type Dataset } from './index';

let t: TestDatabase;
let db: Db;

const count = async (table: string) =>
  Number((await sql<{ n: string }>`SELECT count(*) AS n FROM ${sql.table(table)}`.execute(db)).rows[0]?.n);

beforeAll(async () => {
  t = await createTestDatabase();
  await t.migrateUp();
  db = t.migratorDb();
});
afterAll(async () => t?.drop());

describe('reference seed', () => {
  it('loads every dataset on a fresh database', async () => {
    const report = await seedReference(db);
    expect(report.map((r) => r.status)).toEqual(DATASETS.map(() => 'applied'));
    expect(await count('categories')).toBe(18);
    expect(await count('subcategories')).toBe(6);
    expect(await count('formats')).toBe(7);
    expect(await count('collab_types')).toBe(5);
    expect(await count('content_platforms')).toBe(7);
    expect(await count('social_platforms')).toBe(7);
    expect(await count('industries')).toBe(10);
    expect(await count('budget_ranges')).toBe(6);
    expect(await count('timelines')).toBe(4);
    expect(await count('languages')).toBe(10);
    expect(await count('countries')).toBe(250);
    expect(await count('states')).toBe(37);
    expect(await count('districts')).toBe(33);
    expect(await count('reference_seed_runs')).toBe(DATASETS.length);
  });

  it('links every Chhattisgarh district to GST state 22 with its Hindi name', async () => {
    const rows = await db
      .selectFrom('districts as d')
      .innerJoin('states as s', 's.id', 'd.state_id')
      .select(['d.name', 'd.name_hi', 'd.aliases', 's.gst_state_code', 's.name as state'])
      .execute();
    expect(new Set(rows.map((r) => r.gst_state_code))).toEqual(new Set(['22']));
    expect(rows[0]?.state).toBe('Chhattisgarh');
    expect(rows.every((r) => r.name_hi && /[\u0900-\u097F]/.test(r.name_hi))).toBe(true);
    expect(rows.find((r) => r.name === 'Korea')?.aliases).toEqual(['Koriya']);
  });

  it('running again changes nothing', async () => {
    const before = await db.selectFrom('districts').select(['id', 'updated_at']).orderBy('id').execute();
    const report = await seedReference(db);
    expect(report.every((r) => r.status === 'unchanged')).toBe(true);
    const after = await db.selectFrom('districts').select(['id', 'updated_at']).orderBy('id').execute();
    expect(after).toEqual(before);
  });

  it('keeps staff choices (active, shown in forms) when a dataset is re-applied', async () => {
    await db.updateTable('districts').set({ shown_in_forms: false }).where('name', '=', 'Sukma').execute();
    await db.updateTable('categories').set({ active: false }).where('slug', '=', 'gaming').execute();
    // Force every dataset to re-apply, as a new seed version would.
    await db.deleteFrom('reference_seed_runs').execute();
    const report = await seedReference(db);
    expect(report.every((r) => r.status === 'applied')).toBe(true);
    const sukma = await db.selectFrom('districts').select('shown_in_forms').where('name', '=', 'Sukma').executeTakeFirstOrThrow();
    const gaming = await db.selectFrom('categories').select('active').where('slug', '=', 'gaming').executeTakeFirstOrThrow();
    expect(sukma.shown_in_forms).toBe(false);
    expect(gaming.active).toBe(false);
    expect(await count('districts')).toBe(33);
  });

  it('a new dataset version updates labels in place and keeps row ids', async () => {
    const before = await db.selectFrom('timelines').select(['id', 'label']).where('slug', '=', 'later').executeTakeFirstOrThrow();
    const changed: Dataset = {
      ...DATASETS.find((d) => d.name === 'timelines')!,
      version: 'test-v2',
      apply: async (trx) => {
        await sql`UPDATE timelines SET label = 'Later this year' WHERE slug = 'later'`.execute(trx);
      },
    };
    const report = await seedReference(db, [changed]);
    expect(report).toEqual([{ dataset: 'timelines', version: 'test-v2', status: 'applied' }]);
    const after = await db.selectFrom('timelines').select(['id', 'label']).where('slug', '=', 'later').executeTakeFirstOrThrow();
    expect(after).toEqual({ id: before.id, label: 'Later this year' });
    const run = await db.selectFrom('reference_seed_runs').select('version').where('dataset', '=', 'timelines').executeTakeFirstOrThrow();
    expect(run.version).toBe('test-v2');
  });

  it('two seed runs at the same time both succeed and load each row once', async () => {
    await db.deleteFrom('reference_seed_runs').execute();
    const other = t.migratorDb();
    const [a, b] = await Promise.all([seedReference(db), seedReference(other)]);
    // The advisory lock serialises them: one applies, the other then finds nothing to do.
    const statuses = [a, b].map((r) => (r.every((x) => x.status === 'applied') ? 'applied' : r.every((x) => x.status === 'unchanged') ? 'unchanged' : 'mixed'));
    expect(statuses.sort()).toEqual(['applied', 'unchanged']);
    expect(await count('countries')).toBe(250);
  });
});
