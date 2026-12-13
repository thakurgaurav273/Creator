import { ReadinessResponse, ReferenceResponse } from '@grovyn/contracts';
import type pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, MIGRATIONS_DIR, silentLogger, type TestDatabase } from '../../../test/db';
import { createApp } from '../../app';
import { schemaStatus } from '../../db/migrations';
import { createDb, createPool } from '../../db/pool';
import { seedReference } from '../../db/seeds/reference';
import { createReferenceRepo } from './repo';
import { createReferenceService } from './service';
import { REFERENCE_CACHE_CONTROL } from './routes';

// GET /api/v1/public/reference and GET /readyz against a real database, connected as app_runtime.

let t: TestDatabase;
let pool: pg.Pool;

const config = {
  APP_VERSION: 'test',
  CORS_ORIGINS: [],
  TRUST_PROXY_HOPS: 0,
  BODY_LIMIT_KB: 100,
  COOKIE_SECURE: false,
  APP_ORIGIN: 'https://creator.test',
  ADMIN_ORIGIN: 'https://console.test',
  HASH_KEY: Buffer.alloc(32, 1).toString('base64'),
};
const appFor = (p: pg.Pool) =>
  createApp({
    config,
    logger: silentLogger,
    checks: {
      database: async () => {
        try {
          await p.query('SELECT 1');
          return true;
        } catch {
          return false;
        }
      },
      migrationsUpToDate: async () => (await schemaStatus(p, MIGRATIONS_DIR)).pending.length === 0,
    },
    reference: createReferenceService(createReferenceRepo(createDb(p))),
  });

beforeAll(async () => {
  t = await createTestDatabase();
  pool = createPool({ connectionString: t.runtimeUrl, max: 3, statementTimeoutMs: 5_000, applicationName: 'test' });
});
afterAll(async () => {
  await pool?.end();
  await t?.drop();
});

describe('GET /readyz', () => {
  it('is 503 with migrations "pending" before the schema is migrated', async () => {
    const res = await request(appFor(pool)).get('/readyz');
    expect(res.status).toBe(503);
    expect(ReadinessResponse.parse(res.body)).toEqual({
      status: 'not_ready',
      checks: { database: 'ok', migrations: 'pending' },
    });
  });

  it('is 200 once migrations are applied', async () => {
    await t.migrateUp();
    const res = await request(appFor(pool)).get('/readyz');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ready', checks: { database: 'ok', migrations: 'ok' } });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('is 503 with database "unreachable" when the database is down', async () => {
    const dead = createPool({
      connectionString: t.runtimeUrl.replace(/:\d+\//, ':1/'),
      max: 1,
      statementTimeoutMs: 1_000,
      applicationName: 'test',
    });
    const res = await request(appFor(dead)).get('/readyz');
    await dead.end();
    expect(res.status).toBe(503);
    expect(res.body.status).toBe('not_ready');
    expect(res.body.checks.database).toBe('unreachable');
  });
});

describe('GET /api/v1/public/reference', () => {
  beforeAll(async () => {
    await seedReference(t.migratorDb());
  });

  it('returns every list, matching the response schema', async () => {
    const res = await request(appFor(pool)).get('/api/v1/public/reference');
    expect(res.status).toBe(200);
    const body = ReferenceResponse.parse(res.body);
    expect(body.categories).toHaveLength(18);
    expect(body.categories[0]).toEqual({ slug: 'food-and-culinary', label: 'Food and Culinary', subcategories: [
      { slug: 'recipes', label: 'Recipes' },
      { slug: 'street-food', label: 'Street food' },
      { slug: 'restaurant-reviews', label: 'Restaurant reviews' },
    ] });
    expect(body.budgetRanges.map((b) => b.label)).toContain('Above ₹5,00,000');
    expect(body.states.find((s) => s.gstStateCode === '22')).toEqual({ gstStateCode: '22', name: 'Chhattisgarh', countryCode: 'IN' });
    expect(body.countries.find((c) => c.code === 'IN')).toEqual({ code: 'IN', name: 'India' });
    expect(body.districts).toHaveLength(33);
    expect(body.districts.find((d) => d.slug === 'raipur')).toEqual({
      slug: 'raipur',
      name: 'Raipur',
      nameHi: 'रायपुर',
      gstStateCode: '22',
    });
    expect(body.languages.find((l) => l.code === 'hne')).toEqual({ code: 'hne', label: 'Chhattisgarhi', nativeLabel: 'छत्तीसगढ़ी' });
  });

  it('is publicly cacheable and answers 304 to a matching If-None-Match', async () => {
    const app = appFor(pool);
    const first = await request(app).get('/api/v1/public/reference');
    expect(first.headers['cache-control']).toBe(REFERENCE_CACHE_CONTROL);
    const etag = first.headers.etag as string;
    expect(etag).toMatch(/^W\//);
    const second = await request(app).get('/api/v1/public/reference').set('If-None-Match', etag);
    expect(second.status).toBe(304);
  });

  it('leaves out districts that staff hid from forms and inactive rows', async () => {
    const m = t.migratorDb();
    await m.updateTable('districts').set({ shown_in_forms: false }).where('slug', '=', 'sukma').execute();
    await m.updateTable('formats').set({ active: false }).where('slug', '=', 'editing').execute();
    const body = ReferenceResponse.parse((await request(appFor(pool)).get('/api/v1/public/reference')).body);
    expect(body.districts.map((d) => d.slug)).not.toContain('sukma');
    expect(body.districts).toHaveLength(32);
    expect(body.formats.map((f) => f.slug)).not.toContain('editing');
  });

  it('never says "verified" anywhere in the response', async () => {
    const res = await request(appFor(pool)).get('/api/v1/public/reference');
    expect(JSON.stringify(res.body).toLowerCase()).not.toContain('verif');
  });
});
