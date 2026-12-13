import { readFileSync } from 'node:fs';
import { ERROR_CATALOGUE, ErrorEnvelope, HealthResponse, OUT_OF_SCOPE_PATHS } from '@grovyn/contracts';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp, type AppDeps } from './app';
import { createLogger } from './lib/logger';

// HTTP behaviour that does not need a database: envelope, request IDs, headers, CORS, limits, 404, 501.
// Database-backed routes are covered in *.int.test.ts against real PostgreSQL.

const deps = (over: Partial<AppDeps> = {}): AppDeps => ({
  config: {
    APP_VERSION: '1.2.3-test',
    CORS_ORIGINS: ['https://creator.grovyn.in'],
    TRUST_PROXY_HOPS: 0,
    BODY_LIMIT_KB: 1,
    COOKIE_SECURE: true,
    APP_ORIGIN: 'https://creator.grovyn.in',
    ADMIN_ORIGIN: 'https://console.grovyn.in',
    HASH_KEY: Buffer.alloc(32, 7).toString('base64'),
  },
  logger: createLogger({ level: 'silent', service: 'test', version: 'test' }),
  checks: { database: async () => true, migrationsUpToDate: async () => true },
  reference: {
    get: async () => {
      throw new Error('boom: internal detail that must not leak');
    },
  },
  ...over,
});

const expectEnvelope = (body: unknown, code: keyof typeof ERROR_CATALOGUE, requestId?: string) => {
  const e = ErrorEnvelope.parse(body);
  expect(e.error.code).toBe(code);
  expect(e.error.message).toBe(ERROR_CATALOGUE[code].message);
  if (requestId) expect(e.error.requestId).toBe(requestId);
  return e;
};

/** A CSRF token pair for write requests (cookie + header). */
async function csrf(app: express.Express) {
  const res = await request(app).get('/api/v1/auth/csrf');
  const token = res.body.csrfToken as string;
  return { cookie: `grovyn_csrf=${token}`, token };
}

describe('app', () => {
  it('GET /healthz answers with the build version', async () => {
    const res = await request(createApp(deps())).get('/healthz');
    expect(res.status).toBe(200);
    expect(HealthResponse.parse(res.body)).toEqual({ status: 'ok', version: '1.2.3-test' });
    expect(res.headers['x-grovyn-version']).toBe('1.2.3-test');
  });

  it('unknown routes return the 404 envelope with the request ID from the header', async () => {
    const res = await request(createApp(deps())).get('/api/v1/nope');
    expect(res.status).toBe(404);
    expectEnvelope(res.body, 'NOT_FOUND', res.headers['x-request-id']);
  });

  it('keeps a well-formed incoming X-Request-Id and replaces a malformed one', async () => {
    const app = createApp(deps());
    const kept = await request(app).get('/nope').set('X-Request-Id', 'edge-1234abcd');
    expect(kept.headers['x-request-id']).toBe('edge-1234abcd');
    expect(kept.body.error.requestId).toBe('edge-1234abcd');
    const replaced = await request(app).get('/nope').set('X-Request-Id', 'bad id <script>');
    expect(replaced.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('an unexpected error is a 500 envelope without the internal message or a stack', async () => {
    const res = await request(createApp(deps())).get('/api/v1/public/reference');
    expect(res.status).toBe(500);
    expectEnvelope(res.body, 'INTERNAL_ERROR');
    expect(JSON.stringify(res.body)).not.toMatch(/boom|internal detail|at .*\.ts/);
  });

  it('malformed JSON is 400 INVALID_JSON', async () => {
    const app = createApp(deps());
    const c = await csrf(app);
    const res = await request(app)
      .post('/api/v1/nope')
      .set('Cookie', c.cookie)
      .set('X-CSRF-Token', c.token)
      .set('Content-Type', 'application/json')
      .send('{"a":');
    expect(res.status).toBe(400);
    expectEnvelope(res.body, 'INVALID_JSON');
  });

  it('a body over the limit is 413 PAYLOAD_TOO_LARGE', async () => {
    const app = createApp(deps());
    const c = await csrf(app);
    const res = await request(app)
      .post('/api/v1/nope')
      .set('Cookie', c.cookie)
      .set('X-CSRF-Token', c.token)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ x: 'a'.repeat(2048) }));
    expect(res.status).toBe(413);
    expectEnvelope(res.body, 'PAYLOAD_TOO_LARGE');
  });

  it.each(OUT_OF_SCOPE_PATHS.map((o) => o.path))('out-of-scope %s answers 501 OUT_OF_SCOPE for any method and sub-path', async (path) => {
    const app = createApp(deps());
    const c = await csrf(app);
    for (const r of [
      request(app).get(`/api/v1${path}`),
      request(app).post(`/api/v1${path}/x/y`).set('Cookie', c.cookie).set('X-CSRF-Token', c.token).send({}),
    ]) {
      const res = await r;
      expect(res.status).toBe(501);
      expectEnvelope(res.body, 'OUT_OF_SCOPE');
    }
  });

  it('sets security headers and hides the framework', async () => {
    const res = await request(createApp(deps())).get('/healthz');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['strict-transport-security']).toMatch(/max-age=/);
    expect(res.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('API responses are no-store unless a route opts in to caching', async () => {
    const res = await request(createApp(deps())).get('/api/v1/nope');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('CORS: allows listed origins with credentials, ignores others', async () => {
    const app = createApp(deps());
    const allowed = await request(app).options('/api/v1/public/reference').set('Origin', 'https://creator.grovyn.in').set('Access-Control-Request-Method', 'GET');
    expect(allowed.headers['access-control-allow-origin']).toBe('https://creator.grovyn.in');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');
    const other = await request(app).options('/api/v1/public/reference').set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'GET');
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('GET /readyz is 503 when a check throws', async () => {
    const res = await request(
      createApp(deps({ checks: { database: async () => true, migrationsUpToDate: () => Promise.reject(new Error('x')) } }))
    ).get('/readyz');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'not_ready', checks: { database: 'ok', migrations: 'unknown' } });
  });

  it('serves an OpenAPI 3.1 document for the routes it mounts', async () => {
    const res = await request(createApp(deps())).get('/api/v1/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.1.0');
    expect(Object.keys(res.body.paths)).toEqual(expect.arrayContaining(['/healthz', '/readyz', '/api/v1/auth/csrf', '/api/v1/public/reference']));
  });

  it('every catalogued error code is listed in docs/ERRORS.md with its status, and nothing else is', () => {
    const doc = readFileSync(new URL('../../../docs/ERRORS.md', import.meta.url), 'utf8');
    const rows = [...doc.matchAll(/^\| `([A-Z_]+)` \| (\d{3}) \|/gm)].map((m) => [m[1], Number(m[2])]);
    expect(Object.fromEntries(rows)).toEqual(Object.fromEntries(Object.entries(ERROR_CATALOGUE).map(([k, v]) => [k, v.status])));
  });

  it('CSRF: every write needs the token from GET /auth/csrf, matching the cookie, from an allowed origin', async () => {
    const app = createApp(deps());
    const c = await csrf(app);
    const none = await request(app).post('/api/v1/nope').send({});
    expect(none.status).toBe(403);
    expectEnvelope(none.body, 'CSRF_FAILED');
    const mismatch = await request(app).post('/api/v1/nope').set('Cookie', c.cookie).set('X-CSRF-Token', 'x'.repeat(43)).send({});
    expect(mismatch.status).toBe(403);
    const foreign = await request(app)
      .post('/api/v1/nope')
      .set('Cookie', c.cookie)
      .set('X-CSRF-Token', c.token)
      .set('Origin', 'https://evil.example')
      .send({});
    expect(foreign.status).toBe(403);
    const ok = await request(app)
      .post('/api/v1/nope')
      .set('Cookie', c.cookie)
      .set('X-CSRF-Token', c.token)
      .set('Origin', 'https://console.grovyn.in')
      .send({});
    expect(ok.status).toBe(404);
    // GETs need no token.
    expect((await request(app).get('/healthz')).status).toBe(200);
  });

  it('the CSRF cookie is readable by the page (not httpOnly), SameSite=Lax, Secure when configured', async () => {
    const res = await request(createApp(deps())).get('/api/v1/auth/csrf');
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0] ?? '';
    expect(cookie).toMatch(/^grovyn_csrf=/);
    expect(cookie).not.toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Secure/);
  });

  it('is an Express app', () => {
    expect(Object.getPrototypeOf(createApp(deps()))).toBe(Object.getPrototypeOf(express()));
  });
});
