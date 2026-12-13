import { AdminApplicationDetail, ApplicationSubmitResponse, MeResponse, SessionResponse } from '@grovyn/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applicationPayload, browser, createTestApp, staffMember, tokenFrom, type TestApp } from '../test/app';
import { createTestDatabase, type TestDatabase } from '../test/db';

// BUILD_SPEC §12 scenario 1, up to login (P2 gate): apply → confirm email → staff approve (MFA) → claim → login.
// Everything goes through HTTP and the worker; emails are taken from what the worker hands to the provider.

let t: TestDatabase;
let a: TestApp;

beforeAll(async () => {
  t = await createTestDatabase();
  a = await createTestApp(t);
});
afterAll(async () => t?.drop());

describe('scenario 1: apply → approve → claim → login', () => {
  it('runs end to end', async () => {
    // 1. Apply from the landing form.
    const applicant = await browser(a.app);
    const form = applicationPayload();
    const submitted = await applicant.post('/api/v1/public/applications', form).set('Idempotency-Key', form.submissionId);
    expect(submitted.status).toBe(201);
    const { reference } = ApplicationSubmitResponse.parse(submitted.body);
    expect(reference).toMatch(/^GRV-A-[0-9A-Z]{8}$/);

    // 2. The worker sends the confirmation email; the applicant opens the link.
    await a.drain();
    const received = a.mail.sent.find((m) => m.to === form.email);
    expect(received?.subject).toContain(reference);
    const confirm = await applicant.post('/api/v1/public/applications/confirm-email', { token: tokenFrom(received, '/apply/confirm') });
    expect(confirm.status).toBe(200);
    expect(confirm.body).toEqual({ reference, emailConfirmed: true });

    // 3. A reviewer (signed in with password + authenticator code) finds it in the queue and approves it.
    const { client: staff } = await staffMember(a, ['REVIEWER']);
    const queue = await staff.get('/api/v1/admin/applications?tab=NEW');
    expect(queue.status).toBe(200);
    const item = queue.body.items.find((i: { reference: string }) => i.reference === reference);
    expect(item).toMatchObject({ status: 'SUBMITTED', emailConfirmed: true, fullName: form.fullName });
    const detail = AdminApplicationDetail.parse((await staff.get(`/api/v1/admin/applications/${item.id}`)).body);
    const ticked = await staff.put(`/api/v1/admin/applications/${item.id}/rubric`, {
      version: detail.version,
      checked: Object.fromEntries(detail.rubric.map((r) => [r.key, true])),
    });
    expect(ticked.status).toBe(200);
    const approved = await staff.post(`/api/v1/admin/applications/${item.id}/approve`, { version: ticked.body.version, note: '' });
    expect(approved.status).toBe(200);
    expect(approved.body.state).toBe('APPROVED');

    // 4. The approval email carries the claim link; the applicant sets a password and is signed in.
    await a.drain();
    const approvalEmail = a.mail.sent.find((m) => m.to === form.email && m.subject.includes('approved'));
    const claimToken = tokenFrom(approvalEmail, '/claim');
    const claimant = await browser(a.app);
    const password = 'a-long-unusual-passphrase-001';
    const claimed = await claimant.post('/api/v1/auth/claim', { token: claimToken, password });
    expect(claimed.status).toBe(201);
    expect(SessionResponse.parse(claimed.body)).toMatchObject({ authenticated: true, user: { email: form.email, emailConfirmed: true } });
    const meAfterClaim = MeResponse.parse((await claimant.get('/api/v1/me')).body);
    expect(meAfterClaim.application).toMatchObject({ reference, state: 'ACTIVATED' });

    // 5. Later, on another device, the creator signs in with that password.
    const device2 = await browser(a.app);
    expect((await device2.get('/api/v1/me')).status).toBe(401);
    const login = await device2.post('/api/v1/auth/login', { email: form.email, password });
    expect(login.status).toBe(200);
    expect(login.body).toMatchObject({ authenticated: true, user: { email: form.email } });
    const me = MeResponse.parse((await device2.get('/api/v1/me')).body);
    expect(me).toMatchObject({ user: { email: form.email }, application: { reference, state: 'ACTIVATED' }, onboarding: { status: 'OPEN' } });

    // The claim link worked once only.
    expect((await browser(a.app).then((b) => b.post('/api/v1/auth/claim', { token: claimToken, password }))).status).toBe(410);

    // Every step left a trace: application history and audit log.
    const history = (await staff.get(`/api/v1/admin/applications/${item.id}`)).body.history.map((h: { action: string }) => h.action);
    expect(history).toEqual(['SUBMIT', 'EMAIL_CONFIRMED', 'APPROVE', 'CLAIM']);
    const audit = await a.db.selectFrom('audit_log').select('action').orderBy('id').execute();
    expect(audit.map((r) => r.action)).toEqual(
      expect.arrayContaining(['team.invite', 'team.mfa_enabled', 'application.rubric', 'application.approve', 'auth.claim', 'auth.login'])
    );
    // The emails were real sends (status SENT), never including the word "verified".
    const logs = await a.db.selectFrom('email_log').select(['template', 'status']).execute();
    expect(logs.every((l) => l.status === 'SENT')).toBe(true);
    expect(a.mail.sent.every((m) => !/verif/i.test(m.text + m.subject))).toBe(true);
  });
});
