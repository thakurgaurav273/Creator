import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applicationPayload, browser, captureSender, createTestApp, type TestApp } from '../test/app';
import { createTestDatabase, silentLogger, type TestDatabase } from '../test/db';
import { rotateKeys } from './cli/rotate-keys';
import { decrypt, encrypt, keyIdOf } from './lib/crypto';
import { jobHandlers } from './jobs/handlers';
import { ensureRecurring, RECURRING } from './jobs/recurring';
import { JobRunner } from './jobs/runner';
import { logSender } from './modules/email/senders';

const run = promisify(execFile);
let t: TestDatabase;
let a: TestApp;

beforeAll(async () => {
  t = await createTestDatabase();
  a = await createTestApp(t);
});
afterAll(async () => t?.drop());

const submitOne = async () => (await browser(a.app)).post('/api/v1/public/applications', applicationPayload());

describe('audit log', () => {
  it('is append-only for the runtime role', async () => {
    await submitOne();
    await a.services.staff.invite({ email: `audit.${Date.now()}@example.com`, name: 'Test Staff 010', roles: ['ADMIN'], invitedBy: null });
    const rt = new pg.Client({ connectionString: t.runtimeUrl });
    await rt.connect();
    try {
      await expect(rt.query(`UPDATE audit_log SET action = 'x.y'`)).rejects.toThrow(/permission denied/);
      await expect(rt.query(`DELETE FROM audit_log`)).rejects.toThrow(/permission denied/);
      await expect(rt.query(`TRUNCATE audit_log`)).rejects.toThrow(/permission denied/);
      await rt.query(`INSERT INTO audit_log (actor_type, category, action) VALUES ('SYSTEM', 'AUTH', 'test.insert')`);
    } finally {
      await rt.end();
    }
  });

  it('never stores raw emails, tokens or passwords in details', async () => {
    const rows = await a.db.selectFrom('audit_log').select('details').execute();
    const text = JSON.stringify(rows);
    expect(text).not.toMatch(/@example\.com/);
    expect(text).not.toMatch(/token|password/i);
  });
});

describe('email outbox', () => {
  it('a provider failure marks the email FAILED and retries with backoff; it is SENT on a later attempt', async () => {
    await a.drain();
    const res = await submitOne();
    const app = await a.db.selectFrom('applications').select('id').where('reference', '=', res.body.reference).executeTakeFirstOrThrow();
    a.mail.failNext = 1;
    await a.drain();
    let log = await a.db.selectFrom('email_log').select(['status', 'attempts', 'last_error', 'job_id']).where('related_id', '=', app.id).executeTakeFirstOrThrow();
    expect(log).toMatchObject({ status: 'FAILED', attempts: 1, last_error: 'provider unavailable (test)' });
    const job = await a.db.selectFrom('jobs').select(['status', 'run_at']).where('id', '=', log.job_id as string).executeTakeFirstOrThrow();
    expect(job.status).toBe('QUEUED');
    expect(job.run_at.getTime()).toBeGreaterThan(Date.now());
    await sql`UPDATE jobs SET run_at = now() WHERE id = ${log.job_id}`.execute(t.migratorDb());
    await a.drain();
    log = await a.db.selectFrom('email_log').select(['status', 'attempts', 'last_error', 'job_id']).where('related_id', '=', app.id).executeTakeFirstOrThrow();
    expect(log).toMatchObject({ status: 'SENT', attempts: 2, last_error: null });
  });

  it('gives up after 5 attempts (job DEAD, email FAILED)', async () => {
    await a.drain();
    const res = await submitOne();
    const app = await a.db.selectFrom('applications').select('id').where('reference', '=', res.body.reference).executeTakeFirstOrThrow();
    a.mail.failNext = 5;
    for (let i = 0; i < 5; i++) {
      await sql`UPDATE jobs SET run_at = now() WHERE type = 'email.send' AND status = 'QUEUED'`.execute(t.migratorDb());
      await a.drain();
    }
    const log = await a.db.selectFrom('email_log').select(['status', 'attempts', 'job_id']).where('related_id', '=', app.id).executeTakeFirstOrThrow();
    expect(log).toMatchObject({ status: 'FAILED', attempts: 5 });
    expect((await a.db.selectFrom('jobs').select('status').where('id', '=', log.job_id as string).executeTakeFirstOrThrow()).status).toBe('DEAD');
  });

  it('the job payload holds the recipient and links encrypted only', async () => {
    const p = applicationPayload();
    await (await browser(a.app)).post('/api/v1/public/applications', p);
    const job = await a.db.selectFrom('jobs').select('payload').where('type', '=', 'email.send').where('status', '=', 'QUEUED').orderBy('created_at', 'desc').executeTakeFirstOrThrow();
    const text = JSON.stringify(job.payload);
    expect(text).not.toContain(p.email);
    expect(text).not.toContain('token');
    expect(decrypt(a.deps.ring, (job.payload as { data: string }).data)).toContain(p.email);
  });

  it('the "log" provider sends nothing and records SKIPPED, never SENT', async () => {
    await submitOne();
    const runner = new JobRunner({
      db: a.db,
      handlers: jobHandlers({ db: a.db, ring: a.deps.ring, sender: logSender(), emailFrom: 'x <x@example.com>', supportEmail: 's@example.com', admission: a.services.admission, storage: a.storage, reminders: a.services.money.reminders, network: a.services.network.network, notifications: a.services.notifications, privacy: a.services.privacy }),
      workerId: 'log-worker',
      logger: silentLogger,
      batchSize: 50,
      lockTimeoutS: 600,
    });
    while ((await runner.runOnce()) > 0);
    const statuses = await a.db.selectFrom('email_log').select('status').where('provider', '=', 'log').execute();
    expect(statuses.length).toBeGreaterThan(0);
    expect(statuses.every((s) => s.status === 'SKIPPED')).toBe(true);
  });
});

describe('recurring jobs and cleanup', () => {
  it('ensureRecurring queues one job per window even when called many times at once', async () => {
    const at = new Date('2030-01-01T00:00:30Z');
    await Promise.all(Array.from({ length: 5 }, () => ensureRecurring(a.db, RECURRING, at)));
    const n = await a.db.selectFrom('jobs').select(['type']).where('dedupe_key', 'like', 'recurring:%').where('run_at', '>=', new Date('2030-01-01T00:00:00Z')).execute();
    expect(n.map((x) => x.type).sort()).toEqual(['admission.release', 'cleanup.purge', 'media.cleanup', 'network.expire', 'notifications.due', 'privacy.process', 'reminders.send', 'search.refresh', 'tasks.sync']);
  });

  it('cleanup purges expired tokens, old sessions, expired idempotency keys and old rate-limit windows', async () => {
    const m = t.migratorDb();
    await sql`INSERT INTO rate_limit_buckets (key, window_start, count) VALUES ('old:x', now() - interval '2 days', 1)`.execute(m);
    await sql`INSERT INTO idempotency_keys (scope, key, request_hash, response_status, response_body, expires_at)
              VALUES ('t', 'expired-key-1', '\\x00', 200, '{}', now() - interval '1 minute')`.execute(m);
    await sql`UPDATE auth_tokens SET created_at = now() - interval '10 days', expires_at = now() - interval '8 days'`.execute(m);
    await sql`INSERT INTO jobs (type) VALUES ('cleanup.purge')`.execute(m);
    await a.drain();
    expect((await a.db.selectFrom('rate_limit_buckets').select('key').where('key', '=', 'old:x').execute()).length).toBe(0);
    expect((await a.db.selectFrom('idempotency_keys').select('key').where('key', '=', 'expired-key-1').execute()).length).toBe(0);
    expect((await a.db.selectFrom('auth_tokens').select('id').execute()).length).toBe(0);
  });
});

describe('key rotation', () => {
  it('re-encrypts every stored secret with the active key and old data stays readable during the switch', async () => {
    await submitOne();
    const oldRing = a.deps.ring;
    const newRing = { keys: new Map([...oldRing.keys, ['t2', randomBytes(32)]]), activeId: 't2' };
    const counts = await rotateKeys(a.db, newRing);
    expect(counts['applications.phone_encrypted']).toBeGreaterThan(0);
    const phones = await a.db.selectFrom('applications').select('phone_encrypted').where('phone_encrypted', 'is not', null).execute();
    expect(phones.every((p) => keyIdOf(p.phone_encrypted as string) === 't2')).toBe(true);
    expect(decrypt(newRing, phones[0]?.phone_encrypted as string)).toBe('9876543210');
    // Running again changes nothing.
    const again = await rotateKeys(a.db, newRing);
    expect(Object.values(again).every((n) => n === 0)).toBe(true);
    // Old key alone can no longer read it.
    expect(() => decrypt({ keys: new Map([['t1', oldRing.keys.get('t1') as Buffer]]), activeId: 't1' }, phones[0]?.phone_encrypted as string)).toThrow();
    // Queued email payloads were rotated too and still decrypt.
    const job = await a.db.selectFrom('jobs').select('payload').where('type', '=', 'email.send').where('status', '=', 'QUEUED').executeTakeFirst();
    if (job) expect(keyIdOf((job.payload as { data: string }).data)).toBe('t2');
    expect(encrypt(newRing, 'x').split('.')[1]).toBe('t2');
  });
});

describe('bootstrap-admin CLI', () => {
  const env = (extra: Record<string, string> = {}) => ({
    ...process.env,
    DATABASE_MIGRATOR_URL: t.migratorUrl,
    APP_ORIGIN: 'https://creator.test',
    ADMIN_ORIGIN: 'https://console.test',
    ENCRYPTION_KEYS: `k1:${randomBytes(32).toString('base64')}`,
    ENCRYPTION_ACTIVE_KEY_ID: 'k1',
    HASH_KEY: randomBytes(32).toString('base64'),
    LOG_LEVEL: 'silent',
    ...extra,
  });
  const cli = (args: string[], e = env()) =>
    run(resolve(import.meta.dirname, '../node_modules/.bin/tsx'), [resolve(import.meta.dirname, 'cli/bootstrap-admin.ts'), ...args], {
      env: e,
      cwd: resolve(import.meta.dirname, '..'),
    });

  it('creates the first super admin invitation and prints a one-time link; refuses a second without --allow-additional', async () => {
    // Remove super admins created by earlier tests so this is the "first".
    await sql`DELETE FROM staff_members WHERE 'SUPER_ADMIN' = ANY (roles)`.execute(t.migratorDb());
    const email = `first.admin.${Date.now()}@example.com`;
    const out = await cli(['--email', email, '--name', 'Test Admin 001']);
    expect(out.stdout).toMatch(/https:\/\/console\.test\/#\/accept-invite\?token=[A-Za-z0-9_-]{43}/);
    const m = await a.db.selectFrom('staff_members').innerJoin('users', 'users.id', 'staff_members.user_id').select(['staff_members.roles', 'staff_members.status']).where('users.email', '=', email).executeTakeFirstOrThrow();
    expect(m).toEqual({ roles: ['SUPER_ADMIN'], status: 'INVITED' });
    const second = await cli(['--email', `second.${Date.now()}@example.com`, '--name', 'Test Admin 002']).catch((e: { code: number; stderr: string }) => e);
    expect((second as { code: number }).code).toBe(1);
    expect((second as { stderr: string }).stderr).toContain('A super admin already exists');
    const allowed = await cli(['--email', `third.${Date.now()}@example.com`, '--name', 'Test Admin 003', '--allow-additional']);
    expect(allowed.stdout).toContain('Invitation created');
  });

  it('rejects bad arguments and invalid config without echoing secrets', async () => {
    const bad = await cli(['--email', 'not-an-email', '--name', 'X']).catch((e: { code: number; stderr: string }) => e);
    expect((bad as { code: number }).code).toBe(2);
    const noKeys = await cli(['--email', 'x@example.com', '--name', 'X'], env({ ENCRYPTION_KEYS: 'k1:c2hvcnQ=' })).catch((e: { code: number; stderr: string }) => e);
    expect((noKeys as { code: number }).code).toBe(1);
    expect((noKeys as { stderr: string }).stderr).toContain('ENCRYPTION_KEYS');
    expect((noKeys as { stderr: string }).stderr).not.toContain('c2hvcnQ=');
  });
});

describe('test helpers', () => {
  it('captureSender is the test provider', () => {
    expect(captureSender().name).toBe('test');
  });
});
