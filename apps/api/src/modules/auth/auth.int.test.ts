import { ErrorEnvelope } from '@grovyn/contracts';
import { sql } from 'kysely';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applicationPayload, browser, createTestApp, staffMember, tokenFrom, type TestApp } from '../../../test/app';
import { createTestDatabase, type TestDatabase } from '../../../test/db';

let t: TestDatabase;
let a: TestApp;
const code = (res: { body: unknown }) => ErrorEnvelope.parse(res.body).error.code;

/** An activated creator account through the real flow. Returns the email, password and a signed-in client. */
async function creator(password = 'a-long-unusual-passphrase-002') {
  const p = applicationPayload();
  const c = await browser(a.app);
  const { reference } = (await c.post('/api/v1/public/applications', p)).body as { reference: string };
  await a.drain();
  await c.post('/api/v1/public/applications/confirm-email', {
    token: tokenFrom(
      a.mail.sent.findLast((m) => m.to === p.email),
      '/apply/confirm'
    ),
  });
  const app = await a.db
    .selectFrom('applications')
    .select(['id', 'version', 'rubric'])
    .where('reference', '=', reference)
    .executeTakeFirstOrThrow();
  const staff = (await staffMember(a, ['ADMIN'])).client;
  const approved = await staff.post(`/api/v1/admin/applications/${app.id}/approve`, {
    version: app.version,
    note: 'Approving in a test.',
  });
  if (approved.status !== 200) throw new Error(JSON.stringify(approved.body));
  await a.drain();
  const claim = tokenFrom(
    a.mail.sent.findLast((m) => m.to === p.email && m.subject.includes('approved')),
    '/claim'
  );
  const claimed = await c.post('/api/v1/auth/claim', { token: claim, password });
  if (claimed.status !== 201) throw new Error(JSON.stringify(claimed.body));
  return { email: p.email, password, client: c };
}

beforeAll(async () => {
  t = await createTestDatabase();
  a = await createTestApp(t);
  // One staff member is enough to approve; staffMember() creates more as needed.
});
afterAll(async () => t?.drop());

describe('claim', () => {
  it('rejects a common password and an email-based password, leaving the link usable', async () => {
    const p = applicationPayload();
    const c = await browser(a.app);
    await c.post('/api/v1/public/applications', p);
    await a.drain();
    await c.post('/api/v1/public/applications/confirm-email', {
      token: tokenFrom(
        a.mail.sent.findLast((m) => m.to === p.email),
        '/apply/confirm'
      ),
    });
    const app = await a.db
      .selectFrom('applications')
      .select(['id', 'version'])
      .where('email', '=', p.email)
      .executeTakeFirstOrThrow();
    const staff = (await staffMember(a, ['ADMIN'])).client;
    await staff.post(`/api/v1/admin/applications/${app.id}/approve`, {
      version: app.version,
      note: 'Approving in a test.',
    });
    await a.drain();
    const token = tokenFrom(
      a.mail.sent.findLast((m) => m.to === p.email && m.subject.includes('approved')),
      '/claim'
    );

    const common = await c.post('/api/v1/auth/claim', { token, password: 'qwertyuiop' });
    expect(common.status).toBe(400);
    expect(common.body.error.fields.password).toBe('This password is too common. Choose a less predictable one.');
    const short = await c.post('/api/v1/auth/claim', { token, password: 'short' });
    expect(short.body.error.fields.password).toBe('Use at least 10 characters.');
    const local = p.email.split('@')[0] as string;
    const withEmail = await c.post('/api/v1/auth/claim', { token, password: `${local}-2026` });
    expect(withEmail.body.error.fields.password).toBe('Choose a password that does not contain your email address.');
    // A failed attempt rolls back, so the single-use link still works.
    expect((await c.post('/api/v1/auth/claim', { token, password: 'a-long-unusual-passphrase-003' })).status).toBe(201);
  });
});

describe('login', () => {
  it('uses one generic error for a wrong password and an unknown email', async () => {
    const u = await creator();
    const wrong = await (
      await browser(a.app)
    ).post('/api/v1/auth/login', { email: u.email, password: 'not-the-password-123' });
    const unknown = await (
      await browser(a.app)
    ).post('/api/v1/auth/login', { email: 'no.account@example.com', password: 'not-the-password-123' });
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
    expect(code(wrong)).toBe('INVALID_CREDENTIALS');
  });

  it('locks an email after 5 failures in 15 minutes (also for emails without an account), from any network', async () => {
    const u = await creator();
    for (let i = 0; i < 5; i++)
      expect(
        (await (await browser(a.app)).post('/api/v1/auth/login', { email: u.email, password: `wrong-password-${i}x` }))
          .status
      ).toBe(401);
    const locked = await (await browser(a.app)).post('/api/v1/auth/login', { email: u.email, password: u.password });
    expect(locked.status).toBe(429);
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
    for (let i = 0; i < 5; i++)
      await (
        await browser(a.app)
      ).post('/api/v1/auth/login', { email: 'ghost@example.com', password: `wrong-password-${i}x` });
    expect(
      (
        await (
          await browser(a.app)
        ).post('/api/v1/auth/login', { email: 'ghost@example.com', password: 'whatever-1234' })
      ).status
    ).toBe(429);
  });

  it('a successful login clears the failure count', async () => {
    const u = await creator();
    for (let i = 0; i < 4; i++)
      await (await browser(a.app)).post('/api/v1/auth/login', { email: u.email, password: `wrong-password-${i}x` });
    expect(
      (await (await browser(a.app)).post('/api/v1/auth/login', { email: u.email, password: u.password })).status
    ).toBe(200);
    for (let i = 0; i < 4; i++)
      await (await browser(a.app)).post('/api/v1/auth/login', { email: u.email, password: `wrong-password-${i}y` });
    expect(
      (await (await browser(a.app)).post('/api/v1/auth/login', { email: u.email, password: u.password })).status
    ).toBe(200);
  });

  it('staff-only accounts cannot sign in to the creator app', async () => {
    const s = await staffMember(a, ['ADMIN']);
    const res = await (await browser(a.app)).post('/api/v1/auth/login', { email: s.email, password: s.password });
    expect(res.status).toBe(401);
  });

  it('a suspended account cannot sign in, and its sessions stop working', async () => {
    const u = await creator();
    expect((await u.client.get('/api/v1/me')).status).toBe(200);
    await t
      .migratorDb()
      .updateTable('users')
      .set({ status: 'SUSPENDED', suspended_at: new Date(), suspended_reason: 'Test suspension' })
      .where('email', '=', u.email)
      .execute();
    const me = await u.client.get('/api/v1/me');
    expect(me.status).toBe(403);
    expect(code(me)).toBe('ACCOUNT_SUSPENDED');
    const login = await (await browser(a.app)).post('/api/v1/auth/login', { email: u.email, password: u.password });
    expect(code(login)).toBe('ACCOUNT_SUSPENDED');
  });

  it('the session cookie is httpOnly and SameSite=Lax; a login creates a new session each time', async () => {
    const u = await creator();
    const c = await browser(a.app);
    const res = await c.post('/api/v1/auth/login', { email: u.email, password: u.password });
    const cookie = (res.headers['set-cookie'] as unknown as string[]).find((x) => x.startsWith('grovyn_session='));
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    const sessions = await a.db
      .selectFrom('sessions')
      .innerJoin('users', 'users.id', 'sessions.user_id')
      .select('sessions.id')
      .where('users.email', '=', u.email)
      .execute();
    expect(sessions.length).toBe(2);
  });
});

describe('logout and sessions', () => {
  it('logout ends this session; logout-all ends every session', async () => {
    const u = await creator();
    const other = await browser(a.app);
    await other.post('/api/v1/auth/login', { email: u.email, password: u.password });
    expect((await u.client.post('/api/v1/auth/logout')).status).toBe(204);
    expect((await u.client.get('/api/v1/me')).status).toBe(401);
    expect((await other.get('/api/v1/me')).status).toBe(200);
    const third = await browser(a.app);
    await third.post('/api/v1/auth/login', { email: u.email, password: u.password });
    expect((await third.post('/api/v1/auth/logout-all')).status).toBe(204);
    expect((await other.get('/api/v1/me')).status).toBe(401);
    expect((await third.get('/api/v1/me')).status).toBe(401);
  });

  it('an idle session past its idle deadline stops working', async () => {
    const u = await creator();
    await sql`UPDATE sessions SET idle_expires_at = now() - interval '1 second'
              WHERE user_id = (SELECT id FROM users WHERE email = ${u.email})`.execute(t.migratorDb());
    expect((await u.client.get('/api/v1/me')).status).toBe(401);
  });

  it('GET /auth/session reports signed out without a cookie', async () => {
    const res = await request(a.app).get('/api/v1/auth/session');
    expect(res.body).toEqual({ authenticated: false, user: null, idleTimeoutMinutes: null });
  });
});

describe('password reset and change', () => {
  it('forgot → reset link (30 min) → new password works, old one does not, all sessions end', async () => {
    const u = await creator();
    const anon = await browser(a.app);
    expect((await anon.post('/api/v1/auth/password/forgot', { email: u.email })).status).toBe(202);
    expect((await anon.post('/api/v1/auth/password/forgot', { email: 'nobody.at.all@example.com' })).status).toBe(202);
    await a.drain();
    const mail = a.mail.sent.findLast((m) => m.to === u.email && m.subject.includes('Reset'));
    expect(mail?.text).toContain('30 minutes');
    const token = tokenFrom(mail, '/reset-password');
    const row = await a.db
      .selectFrom('auth_tokens')
      .select(['created_at', 'expires_at'])
      .where('purpose', '=', 'PASSWORD_RESET')
      .where('email', '=', u.email)
      .executeTakeFirstOrThrow();
    expect(Math.round((row.expires_at.getTime() - row.created_at.getTime()) / 60_000)).toBe(30);

    const newPassword = 'another-unusual-passphrase-004';
    expect((await anon.post('/api/v1/auth/password/reset', { token, password: newPassword })).status).toBe(200);
    expect((await u.client.get('/api/v1/me')).status).toBe(401);
    expect(
      (await (await browser(a.app)).post('/api/v1/auth/login', { email: u.email, password: u.password })).status
    ).toBe(401);
    expect(
      (await (await browser(a.app)).post('/api/v1/auth/login', { email: u.email, password: newPassword })).status
    ).toBe(200);
    expect(
      (await anon.post('/api/v1/auth/password/reset', { token, password: 'yet-another-passphrase-005' })).status
    ).toBe(410);
  });

  it('change password needs the current one, ends other sessions and keeps this one', async () => {
    const u = await creator();
    const other = await browser(a.app);
    await other.post('/api/v1/auth/login', { email: u.email, password: u.password });
    const wrong = await u.client.post('/api/v1/auth/password/change', {
      currentPassword: 'nope-nope-nope',
      newPassword: 'changed-passphrase-006',
    });
    expect(wrong.body.error.fields.currentPassword).toBe('Your current password is not right.');
    const ok = await u.client.post('/api/v1/auth/password/change', {
      currentPassword: u.password,
      newPassword: 'changed-passphrase-006',
    });
    expect(ok.status).toBe(200);
    expect((await u.client.get('/api/v1/me')).status).toBe(200);
    expect((await other.get('/api/v1/me')).status).toBe(401);
  });
});

describe('email change', () => {
  it('confirms the new address by link, tells the old one, and refuses a taken address', async () => {
    const u = await creator();
    const other = await creator();
    const taken = await u.client.post('/api/v1/auth/email/change', { newEmail: other.email, password: u.password });
    expect(taken.status).toBe(409);
    expect(code(taken)).toBe('EMAIL_TAKEN');

    const newEmail = `moved.${Date.now()}@example.com`;
    expect((await u.client.post('/api/v1/auth/email/change', { newEmail, password: u.password })).status).toBe(202);
    await a.drain();
    const token = tokenFrom(
      a.mail.sent.findLast((m) => m.to === newEmail),
      '/confirm-email'
    );
    const res = await (await browser(a.app)).post('/api/v1/auth/email/verify', { token });
    expect(res.status).toBe(200);
    expect(res.body.email).toBe(newEmail);
    await a.drain();
    const notice = a.mail.sent.findLast((m) => m.to === u.email);
    expect(notice?.subject).toBe('Your Grovyn email address was changed');
    expect(
      (await (await browser(a.app)).post('/api/v1/auth/login', { email: newEmail, password: u.password })).status
    ).toBe(200);
  });
});
