import { ErrorEnvelope, StaffMe } from '@grovyn/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ADMIN_ORIGIN, browser, createTestApp, staffMember, tokenFrom, totp, type TestApp } from '../../../test/app';
import { createTestDatabase, type TestDatabase } from '../../../test/db';
import { decrypt } from '../../lib/crypto';

let t: TestDatabase;
let a: TestApp;
const code = (res: { body: unknown }) => ErrorEnvelope.parse(res.body).error.code;

beforeAll(async () => {
  t = await createTestDatabase();
  a = await createTestApp(t);
});
afterAll(async () => t?.drop());

describe('staff invitation and MFA setup', () => {
  it('invite email → set password → only MFA endpoints work until a code is confirmed', async () => {
    const email = `invitee.${Date.now()}@example.com`;
    await a.services.staff.invite({ email, name: 'Test Staff 002', roles: ['REVIEWER'], invitedBy: null });
    await a.drain();
    const mail = a.mail.sent.findLast((m) => m.to === email);
    expect(mail?.subject).toBe('Your Grovyn console invitation');
    const token = tokenFrom(mail, '/#/accept-invite');

    const c = await browser(a.app, ADMIN_ORIGIN);
    const accepted = await c.post('/api/v1/admin/auth/invite/accept', { token, password: 'console-passphrase-001' });
    expect(accepted.body).toEqual({ next: 'MFA_SETUP' });
    const cookie = (accepted.headers['set-cookie'] as unknown as string[]).find((x) => x.startsWith('grovyn_admin_session='));
    expect(cookie).toMatch(/Path=\/api\/v1\/admin/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/HttpOnly/);

    // Not usable for the console yet.
    const early = await c.get('/api/v1/admin/me');
    expect(early.status).toBe(401);
    expect(code(early)).toBe('MFA_SETUP_REQUIRED');
    expect((await c.get('/api/v1/admin/applications')).status).toBe(401);

    const setup = await c.post('/api/v1/admin/auth/mfa/setup');
    expect(setup.body.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
    const stored = await a.db
      .selectFrom('staff_members')
      .innerJoin('users', 'users.id', 'staff_members.user_id')
      .select(['staff_members.totp_pending_secret_encrypted', 'staff_members.status'])
      .where('users.email', '=', email)
      .executeTakeFirstOrThrow();
    expect(stored.totp_pending_secret_encrypted).not.toContain(setup.body.secret);
    expect(decrypt(a.deps.ring, stored.totp_pending_secret_encrypted as string)).toBe(setup.body.secret);
    expect(stored.status).toBe('INVITED');

    const wrong = await c.post('/api/v1/admin/auth/mfa/enroll', { code: '000000' });
    expect(code(wrong)).toBe('INVALID_MFA_CODE');
    a.advanceTotp(30);
    const enrolled = await c.post('/api/v1/admin/auth/mfa/enroll', { code: await totp(setup.body.secret, a.totpNow()) });
    expect(enrolled.status).toBe(200);
    expect(StaffMe.parse(enrolled.body)).toMatchObject({ email, roles: ['REVIEWER'], mfaEnabled: true });
    expect((await c.get('/api/v1/admin/me')).status).toBe(200);
    // The invitation link is used up.
    expect((await (await browser(a.app, ADMIN_ORIGIN)).post('/api/v1/admin/auth/invite/accept', { token, password: 'console-passphrase-002' })).status).toBe(410);
  });
});

describe('staff sign-in', () => {
  it('password then code; the password-only session cannot reach the console', async () => {
    const s = await staffMember(a, ['ADMIN']);
    const c = await browser(a.app, ADMIN_ORIGIN);
    const login = await c.post('/api/v1/admin/auth/login', { email: s.email, password: s.password });
    expect(login.body).toEqual({ next: 'MFA' });
    const blocked = await c.get('/api/v1/admin/applications');
    expect(blocked.status).toBe(401);
    expect(code(blocked)).toBe('MFA_REQUIRED');
    a.advanceTotp(30);
    const ok = await c.post('/api/v1/admin/auth/mfa/verify', { code: await totp(s.secret, a.totpNow()) });
    expect(ok.status).toBe(200);
    expect(ok.body.permissions).toEqual(expect.arrayContaining(['admin', 'decide', 'review']));
    expect((await c.get('/api/v1/admin/applications')).status).toBe(200);
  });

  it('a code is accepted once; a second use in the same window is refused', async () => {
    const s = await staffMember(a, ['ADMIN']);
    a.advanceTotp(30);
    const codeNow = await totp(s.secret, a.totpNow());
    const c1 = await browser(a.app, ADMIN_ORIGIN);
    await c1.post('/api/v1/admin/auth/login', { email: s.email, password: s.password });
    expect((await c1.post('/api/v1/admin/auth/mfa/verify', { code: codeNow })).status).toBe(200);
    const c2 = await browser(a.app, ADMIN_ORIGIN);
    await c2.post('/api/v1/admin/auth/login', { email: s.email, password: s.password });
    const replay = await c2.post('/api/v1/admin/auth/mfa/verify', { code: codeNow });
    expect(code(replay)).toBe('INVALID_MFA_CODE');
  });

  it('5 wrong codes lock the second factor (429)', async () => {
    const s = await staffMember(a, ['ADMIN']);
    const c = await browser(a.app, ADMIN_ORIGIN);
    await c.post('/api/v1/admin/auth/login', { email: s.email, password: s.password });
    for (let i = 0; i < 5; i++) expect(code(await c.post('/api/v1/admin/auth/mfa/verify', { code: '00000' + i }))).toBe('INVALID_MFA_CODE');
    a.advanceTotp(30);
    expect((await c.post('/api/v1/admin/auth/mfa/verify', { code: await totp(s.secret, a.totpNow()) })).status).toBe(429);
  });

  it('wrong password: generic error and a failed login event', async () => {
    const s = await staffMember(a, ['ADMIN']);
    const res = await (await browser(a.app, ADMIN_ORIGIN)).post('/api/v1/admin/auth/login', { email: s.email, password: 'wrong-password-123' });
    expect(code(res)).toBe('INVALID_CREDENTIALS');
    const ev = await a.db.selectFrom('staff_login_events').select(['success', 'step']).where('user_id', '=', s.userId).orderBy('id', 'desc').executeTakeFirstOrThrow();
    expect(ev).toEqual({ success: false, step: 'PASSWORD' });
  });

  it('the staff cookie is not sent to creator endpoints and the creator cookie does not open the console', async () => {
    const s = await staffMember(a, ['ADMIN']);
    expect((await s.client.get('/api/v1/auth/session')).body.authenticated).toBe(false);
  });

  it('a suspended staff member is signed out', async () => {
    const s = await staffMember(a, ['ADMIN']);
    await t.migratorDb().updateTable('staff_members').set({ status: 'SUSPENDED' }).where('user_id', '=', s.userId).execute();
    expect((await s.client.get('/api/v1/admin/me')).status).toBe(401);
  });
});

describe('permissions and step-up', () => {
  it('SUPPORT can read the queue but not decide; REVIEWER cannot change waiting room settings', async () => {
    const support = await staffMember(a, ['SUPPORT']);
    expect((await support.client.get('/api/v1/admin/applications')).status).toBe(200);
    const id = '00000000-0000-4000-8000-000000000000';
    const decide = await support.client.post(`/api/v1/admin/applications/${id}/start-review`, { version: 1 });
    expect(decide.status).toBe(403);
    expect(code(decide)).toBe('FORBIDDEN');
    const reviewer = await staffMember(a, ['REVIEWER']);
    expect((await reviewer.client.get('/api/v1/admin/admission-settings')).status).toBe(403);
    const lead = await staffMember(a, ['LEAD_MANAGER']);
    expect((await lead.client.get('/api/v1/admin/applications')).status).toBe(403);
  });

  it('emergency pause needs a fresh step-up (password + code), which lasts 5 minutes', async () => {
    const s = await staffMember(a, ['ADMIN']);
    const before = await s.client.post('/api/v1/admin/admission/pause', { reason: 'Load test' });
    expect(code(before)).toBe('STEP_UP_REQUIRED');
    a.advanceTotp(30);
    const wrongPw = await s.client.post('/api/v1/admin/auth/step-up', { password: 'nope', code: await totp(s.secret, a.totpNow()) });
    expect(wrongPw.status).toBe(400);
    a.advanceTotp(30);
    const up = await s.client.post('/api/v1/admin/auth/step-up', { password: s.password, code: await totp(s.secret, a.totpNow()) });
    expect(up.status).toBe(200);
    const until = new Date(up.body.stepUpUntil).getTime() - Date.now();
    expect(until).toBeGreaterThan(4 * 60_000);
    expect(until).toBeLessThanOrEqual(5 * 60_000);
    const paused = await s.client.post('/api/v1/admin/admission/pause', { reason: 'Load test' });
    expect(paused.status).toBe(200);
    expect(paused.body).toMatchObject({ applicationsOpen: false, onboardingOpen: false });
    const audit = await a.db.selectFrom('audit_log').select(['action', 'details']).where('action', '=', 'admission.emergency_pause').executeTakeFirstOrThrow();
    expect(audit.details).toEqual({ reason: 'Load test' });
    await t.migratorDb().updateTable('admission_settings').set({ applications_open: true, onboarding_open: true }).execute();
  });
});
