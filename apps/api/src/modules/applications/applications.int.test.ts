import { ApplicantStatus, ErrorEnvelope } from '@grovyn/contracts';
import { sql } from 'kysely';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applicationPayload, browser, createTestApp, staffMember, tokenFrom, type Browser, type TestApp } from '../../../test/app';
import { createTestDatabase, type TestDatabase } from '../../../test/db';
import { decrypt } from '../../lib/crypto';

let t: TestDatabase;
let a: TestApp;
let b: Browser;

/** Each call comes from a new client (own IP) unless one is given. */
const submit = async (body: Record<string, unknown>, c?: Browser) => (c ?? (await browser(a.app))).post('/api/v1/public/applications', body);
const code = (res: { body: unknown }) => ErrorEnvelope.parse(res.body).error.code;

beforeAll(async () => {
  t = await createTestDatabase();
  a = await createTestApp(t);
  b = await browser(a.app);
});
afterAll(async () => t?.drop());

describe('POST /public/applications', () => {
  it('stores the application with normalised fields, encrypted phone, consents and a confirmation email', async () => {
    const p = applicationPayload({ email: '  MixedCase.Creator@Example.com ', instagram: 'https://instagram.com/Test.Handle', phone: '98765 43210' });
    const res = await submit(p);
    expect(res.status).toBe(201);
    const row = await a.db.selectFrom('applications').selectAll().where('reference', '=', res.body.reference).executeTakeFirstOrThrow();
    expect(row).toMatchObject({ email: 'mixedcase.creator@example.com', instagram: 'test.handle', state: 'APPLICATION_SUBMITTED', location_kind: 'CG_DISTRICT' });
    expect(row.phone_encrypted).not.toContain('9876543210');
    expect(decrypt(a.deps.ring, row.phone_encrypted as string)).toBe('9876543210');
    const consents = await a.db.selectFrom('consents').select(['purpose', 'policy_version']).where('application_id', '=', row.id).execute();
    expect(consents.map((c) => c.purpose).sort()).toEqual(['AGE_18_PLUS', 'APPLICATION_PRIVACY']);
    const queued = await a.db.selectFrom('email_log').select(['template', 'status', 'to_masked']).where('related_id', '=', row.id).execute();
    expect(queued).toEqual([{ template: 'application_received', status: 'QUEUED', to_masked: 'mi***@example.com' }]);
  });

  it('accepts the UI spellings of districts and the two other location options', async () => {
    for (const location of ['Koriya, Chhattisgarh', 'Dantewada, Chhattisgarh', 'Elsewhere in India', 'Outside India'])
      expect((await submit(applicationPayload({ location }))).status, location).toBe(201);
  });

  it.each([
    [{ fullName: 'A' }, 'fullName', 'Please enter your full name.'],
    [{ email: 'not-an-email' }, 'email', 'Please enter a valid email address.'],
    [{ category: 'Podcasts' }, 'category', 'Please choose a category.'],
    [{ location: 'Mumbai, Maharashtra' }, 'location', 'Please choose where you are based.'],
    [{ instagram: 'not a handle!', otherLink: null }, 'instagram', "That doesn't look like an Instagram handle. Use letters, numbers, dots or underscores."],
    [{ instagram: null, otherLink: null }, 'otherLink', 'Please add your Instagram handle or one link to your work.'],
    [{ otherLink: 'www.example.com' }, 'otherLink', 'Please enter a full link starting with https://'],
    [{ phone: '12345' }, 'phone', 'Please enter a valid phone number, or leave it empty.'],
    [{ ageConfirmed: false }, 'ageConfirmed', 'Grovyn is currently open to creators aged 18 and over.'],
    [{ website_hp: 'bot' }, 'website_hp', 'Leave this field empty.'],
  ])('rejects %o with the form message on %s', async (over, field, message) => {
    const res = await submit(applicationPayload(over));
    expect(res.status).toBe(400);
    expect(ErrorEnvelope.parse(res.body).error.fields?.[field]).toBe(message);
  });

  it('replays the same response for the same submissionId and body, and 409s for a different body', async () => {
    const p = applicationPayload();
    const first = await submit(p, b);
    const again = await submit(p, b);
    expect(again.status).toBe(201);
    expect(again.body).toEqual(first.body);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(await a.db.selectFrom('applications').select('id').where('email', '=', p.email).execute()).toHaveLength(1);
    const changed = await submit({ ...p, fullName: 'Test Creator Changed' }, b);
    expect(changed.status).toBe(409);
    expect(code(changed)).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('two simultaneous submissions with one submissionId store one application', async () => {
    const p = applicationPayload();
    const [x, y] = await Promise.all([submit(p), submit(p)]);
    expect([x.status, y.status]).toEqual([201, 201]);
    expect(x.body.reference).toBe(y.body.reference);
    expect(await a.db.selectFrom('applications').select('id').where('email', '=', p.email).execute()).toHaveLength(1);
  });

  it('one active application per email: a second submission is 409 APPLICATION_EXISTS, even at the same time', async () => {
    const p = applicationPayload();
    expect((await submit(p)).status).toBe(201);
    const second = await submit({ ...p, submissionId: p.submissionId + '-2' });
    expect(second.status).toBe(409);
    expect(code(second)).toBe('APPLICATION_EXISTS');
    const q = applicationPayload();
    const both = await Promise.all([submit(q), submit({ ...q, submissionId: q.submissionId + '-b' })]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  it('a different Idempotency-Key header than the submissionId is refused', async () => {
    const p = applicationPayload();
    const res = await (await browser(a.app)).post('/api/v1/public/applications', p).set('Idempotency-Key', 'another-key-123');
    expect(res.status).toBe(400);
  });

  it('only the current consent version is accepted', async () => {
    const res = await submit(applicationPayload({ consentVersion: '2025-01-v1' }));
    expect(res.status).toBe(422);
    expect(code(res)).toBe('CONSENT_VERSION_OUTDATED');
  });

  it('answers 503 APPLICATIONS_PAUSED while applications are closed', async () => {
    await t.migratorDb().updateTable('admission_settings').set({ applications_open: false }).execute();
    const res = await submit(applicationPayload());
    await t.migratorDb().updateTable('admission_settings').set({ applications_open: true }).execute();
    expect(res.status).toBe(503);
    expect(code(res)).toBe('APPLICATIONS_PAUSED');
  });

  it('flags another application from the same network within 24 h (never blocks it)', async () => {
    const net = await browser(a.app);
    const first = await submit(applicationPayload(), net);
    const second = await submit(applicationPayload(), net);
    expect(second.status).toBe(201);
    const row = await a.db.selectFrom('applications').select('duplicate_of').where('reference', '=', second.body.reference).executeTakeFirstOrThrow();
    expect(row.duplicate_of).not.toBeNull();
    expect(first.status).toBe(201);
  });

  it('rate-limits submissions per email (5 an hour) with Retry-After', async () => {
    const p = applicationPayload();
    const statuses: number[] = [];
    // Different networks, one email: only the per-email limit applies.
    for (let i = 0; i < 5; i++) statuses.push((await submit({ ...p, submissionId: `${p.submissionId}-r${i}` })).status);
    expect(statuses.slice(0, 5).every((s) => s !== 429)).toBe(true);
    const last = await submit({ ...p, submissionId: `${p.submissionId}-r9` });
    expect(last.status).toBe(429);
    expect(Number(last.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('needs the CSRF token', async () => {
    const res = await request(a.app).post('/api/v1/public/applications').send(applicationPayload());
    expect(res.status).toBe(403);
    expect(code(res)).toBe('CSRF_FAILED');
    const wrongOrigin = await request(a.app)
      .post('/api/v1/public/applications')
      .set('Cookie', `grovyn_csrf=${b.csrf}`)
      .set('X-CSRF-Token', b.csrf)
      .set('Origin', 'https://evil.example')
      .send(applicationPayload());
    expect(wrongOrigin.status).toBe(403);
  });
});

describe('confirmation, status link, status page and information requests', () => {
  it('confirms once; the link is then used up', async () => {
    const p = applicationPayload();
    await submit(p);
    await a.drain();
    const token = tokenFrom(a.mail.sent.findLast((m) => m.to === p.email), '/apply/confirm');
    expect((await b.post('/api/v1/public/applications/confirm-email', { token })).status).toBe(200);
    const again = await b.post('/api/v1/public/applications/confirm-email', { token });
    expect(again.status).toBe(410);
    expect(code(again)).toBe('TOKEN_USED');
    const bogus = await b.post('/api/v1/public/applications/confirm-email', { token: 'x'.repeat(43) });
    expect(code(bogus)).toBe('TOKEN_INVALID');
  });

  it('an expired confirmation link is 410 TOKEN_EXPIRED', async () => {
    const p = applicationPayload();
    await submit(p);
    await a.drain();
    const token = tokenFrom(a.mail.sent.findLast((m) => m.to === p.email), '/apply/confirm');
    await sql`UPDATE auth_tokens SET expires_at = now() - interval '1 second', created_at = now() - interval '25 hours'
              WHERE purpose = 'APPLICATION_CONFIRM' AND email = ${p.email}`.execute(t.migratorDb());
    const res = await b.post('/api/v1/public/applications/confirm-email', { token });
    expect(res.status).toBe(410);
    expect(code(res)).toBe('TOKEN_EXPIRED');
  });

  it('status-link answers 202 for unknown emails and sends nothing', async () => {
    const before = a.mail.sent.length;
    const res = await b.post('/api/v1/public/applications/status-link', { email: 'nobody.here@example.com' });
    expect(res.status).toBe(202);
    await a.drain();
    expect(a.mail.sent.length).toBe(before);
  });

  it('status link → status page; information request → applicant answers → reviewer sees "Creator replied"', async () => {
    const p = applicationPayload();
    const { reference } = (await submit(p)).body as { reference: string };
    await a.drain();
    await b.post('/api/v1/public/applications/confirm-email', { token: tokenFrom(a.mail.sent.findLast((m) => m.to === p.email), '/apply/confirm') });

    const { client: staff } = await staffMember(a, ['REVIEWER']);
    const id = (await a.db.selectFrom('applications').select('id').where('reference', '=', reference).executeTakeFirstOrThrow()).id;
    const v = (await staff.get(`/api/v1/admin/applications/${id}`)).body.version;
    const asked = await staff.post(`/api/v1/admin/applications/${id}/request-info`, { version: v, message: 'Please share 3 recent pieces of your work.' });
    expect(asked.status).toBe(200);
    await a.drain();
    const statusToken = tokenFrom(a.mail.sent.findLast((m) => m.to === p.email && m.subject.includes('changes')), '/apply/status');

    const status = ApplicantStatus.parse((await b.post('/api/v1/public/applications/status', { token: statusToken })).body);
    expect(status).toMatchObject({ reference, state: 'ADDITIONAL_INFORMATION_REQUIRED', emailConfirmed: true });
    expect(status.informationRequest?.message).toBe('Please share 3 recent pieces of your work.');
    // The status link works more than once until it expires.
    expect((await b.post('/api/v1/public/applications/status', { token: statusToken })).status).toBe(200);

    const bad = await b.post('/api/v1/public/applications/respond', { token: statusToken, displayName: 'Test', city: 'Raipur', link: 'http://insecure.example' });
    expect(bad.body.error.fields.link).toBe('Add a public link to your work starting with https://');
    const answered = await b.post('/api/v1/public/applications/respond', {
      token: statusToken,
      displayName: 'Test Creator',
      city: 'Raipur',
      link: 'https://example.com/portfolio',
      note: 'Here are three.',
    });
    expect(answered.status).toBe(200);
    expect(answered.body.informationRequest.respondedAt).not.toBeNull();
    const detail = (await staff.get(`/api/v1/admin/applications/${id}`)).body;
    expect(detail.creatorReplied).toBe(true);
    expect(detail.informationRequest.response).toMatchObject({ link: 'https://example.com/portfolio', note: 'Here are three.' });
  });
});
