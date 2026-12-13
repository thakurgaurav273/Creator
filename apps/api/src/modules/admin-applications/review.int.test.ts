import { AdminApplicationDetail, AdminApplicationList, ErrorEnvelope } from '@grovyn/contracts';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { applicationPayload, browser, createTestApp, staffMember, tokenFrom, type Browser, type TestApp } from '../../../test/app';
import { createTestDatabase, type TestDatabase } from '../../../test/db';
import { addDays, dateIn } from '../../lib/dates';

let t: TestDatabase;
let a: TestApp;
let staff: Browser;
let staffId: string;
const code = (res: { body: unknown }) => ErrorEnvelope.parse(res.body).error.code;

/** A submitted application; confirmed unless told otherwise. Returns its id, reference and email. */
async function application(opts: { confirm?: boolean; over?: Record<string, unknown> } = {}) {
  const p = applicationPayload(opts.over);
  const c = await browser(a.app);
  const res = await c.post('/api/v1/public/applications', p);
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  if (opts.confirm !== false) {
    await a.drain();
    await c.post('/api/v1/public/applications/confirm-email', { token: tokenFrom(a.mail.sent.findLast((m) => m.to === p.email), '/apply/confirm') });
  }
  const row = await a.db.selectFrom('applications').select('id').where('reference', '=', res.body.reference).executeTakeFirstOrThrow();
  return { id: row.id, reference: res.body.reference as string, email: p.email, payload: p };
}
const get = async (id: string) => AdminApplicationDetail.parse((await staff.get(`/api/v1/admin/applications/${id}`)).body);
const post = (id: string, action: string, body: Record<string, unknown>) => staff.post(`/api/v1/admin/applications/${id}/${action}`, body);
const tickAll = async (id: string) => {
  const d = await get(id);
  return (await staff.put(`/api/v1/admin/applications/${id}/rubric`, { version: d.version, checked: Object.fromEntries(d.rubric.map((r) => [r.key, true])) })).body
    .version as number;
};
const settings = (s: Record<string, unknown>) => t.migratorDb().updateTable('admission_settings').set(s).execute();

beforeAll(async () => {
  t = await createTestDatabase();
  a = await createTestApp(t);
  const s = await staffMember(a, ['ADMIN'], 'Test Reviewer 001');
  staff = s.client;
  staffId = s.userId;
});
afterAll(async () => t?.drop());
beforeEach(async () => {
  await settings({ applications_open: true, onboarding_open: true, waiting_room_on: true, max_active_onboarding: 50, per_minute: 20, per_hour: 400, batch: 10, resubmit_cooldown_days: 30 });
});

describe('review queue', () => {
  it('lists by tab oldest first, pages with a cursor, searches name/email/reference', async () => {
    const apps: Awaited<ReturnType<typeof application>>[] = [];
    for (let i = 0; i < 3; i++) apps.push(await application({ confirm: false }));
    const page1 = AdminApplicationList.parse((await staff.get('/api/v1/admin/applications?tab=NEW&limit=2')).body);
    expect(page1.items).toHaveLength(2);
    expect(page1.nextCursor).not.toBeNull();
    const page2 = AdminApplicationList.parse((await staff.get(`/api/v1/admin/applications?tab=NEW&limit=2&cursor=${page1.nextCursor}`)).body);
    const all = [...page1.items, ...page2.items];
    expect(new Set(all.map((i) => i.id)).size).toBe(all.length);
    const times = all.map((i) => i.submittedAt);
    expect([...times].sort()).toEqual(times);
    const found = AdminApplicationList.parse((await staff.get(`/api/v1/admin/applications?tab=NEW&q=${apps[1]?.reference}`)).body);
    expect(found.items.map((i) => i.id)).toEqual([apps[1]?.id]);
    expect((await staff.get('/api/v1/admin/applications?tab=NEW&cursor=garbage')).status).toBe(400);
  });

  it('a stale version is 409 VERSION_CONFLICT with the current version', async () => {
    const x = await application();
    const d = await get(x.id);
    expect((await post(x.id, 'start-review', { version: d.version })).status).toBe(200);
    const stale = await post(x.id, 'request-info', { version: d.version, message: 'Please share more of your work.' });
    expect(stale.status).toBe(409);
    expect(stale.body.error.details.currentVersion).toBe(d.version + 1);
  });

  it('forbidden transitions are 422 INVALID_TRANSITION', async () => {
    const x = await application();
    const d = await get(x.id);
    expect(code(await post(x.id, 'back-to-review', { version: d.version }))).toBe('INVALID_TRANSITION');
    expect(code(await post(x.id, 'reconsider', { version: d.version, reason: 'Second look requested.' }))).toBe('INVALID_TRANSITION');
    expect(d.allowedActions.sort()).toEqual(['APPROVE', 'REJECT', 'REQUEST_INFO', 'START_REVIEW']);
  });

  it('approval needs a confirmed email', async () => {
    const x = await application({ confirm: false });
    const v = await tickAll(x.id);
    const res = await post(x.id, 'approve', { version: v, note: '' });
    expect(res.status).toBe(422);
    expect(code(res)).toBe('EMAIL_NOT_CONFIRMED');
  });

  it('approving with unticked checklist items needs a note of at least 5 characters', async () => {
    const x = await application();
    const d = await get(x.id);
    const res = await post(x.id, 'approve', { version: d.version, note: 'ok' });
    expect(res.body.error.fields.note).toBe('Explain why you are approving with items unticked.');
    expect((await post(x.id, 'approve', { version: d.version, note: 'Known creator, links checked by phone.' })).status).toBe(200);
  });

  it('unknown checklist keys are refused', async () => {
    const x = await application();
    const d = await get(x.id);
    expect((await staff.put(`/api/v1/admin/applications/${x.id}/rubric`, { version: d.version, checked: { not_a_key: true } })).status).toBe(400);
  });

  it('reject → email with the message and reapply date → reapplying before then is refused', async () => {
    const x = await application();
    const d = await get(x.id);
    const res = await post(x.id, 'reject', {
      version: d.version,
      reason: 'INSUFFICIENT_PORTFOLIO',
      message: 'Please reapply with links to at least 3 recent pieces.',
      allowReapply: true,
    });
    expect(res.status).toBe(200);
    const reapplyFrom = addDays(dateIn('Asia/Kolkata'), 30);
    expect(res.body.decision).toMatchObject({ reason: 'INSUFFICIENT_PORTFOLIO', reapplyFrom });
    await a.drain();
    const mail = a.mail.sent.findLast((m) => m.to === x.email);
    expect(mail?.text).toContain('Please reapply with links to at least 3 recent pieces.');
    expect(mail?.text).toContain(`You can apply again from ${reapplyFrom}.`);

    const again = await (await browser(a.app)).post('/api/v1/public/applications', { ...x.payload, submissionId: x.payload.submissionId + '-again' });
    expect(again.status).toBe(422);
    expect(code(again)).toBe('RESUBMIT_COOLDOWN');
    expect(again.body.error.details.reapplyFrom).toBe(reapplyFrom);
    // After the cooldown they can apply again.
    await sql`UPDATE applications SET resubmit_after = (now() AT TIME ZONE 'Asia/Kolkata')::date WHERE id = ${x.id}`.execute(t.migratorDb());
    expect((await (await browser(a.app)).post('/api/v1/public/applications', { ...x.payload, submissionId: x.payload.submissionId + '-later' })).status).toBe(201);
  });

  it('reject without reapply → applying again is 422 REAPPLY_NOT_ALLOWED', async () => {
    const x = await application();
    const d = await get(x.id);
    await post(x.id, 'reject', { version: d.version, reason: 'INAPPROPRIATE_CONTENT', message: 'Your content does not fit our community guidelines.', allowReapply: false });
    const again = await (await browser(a.app)).post('/api/v1/public/applications', { ...x.payload, submissionId: x.payload.submissionId + '-x' });
    expect(code(again)).toBe('REAPPLY_NOT_ALLOWED');
  });

  it('rejecting a flagged duplicate as DUPLICATE needs an internal note, which is stored as a note', async () => {
    const net = await browser(a.app);
    const p1 = applicationPayload();
    const p2 = applicationPayload();
    await net.post('/api/v1/public/applications', p1);
    const r2 = await net.post('/api/v1/public/applications', p2);
    const id = (await a.db.selectFrom('applications').select('id').where('reference', '=', r2.body.reference).executeTakeFirstOrThrow()).id;
    const d = await get(id);
    expect(d.possibleDuplicateOf).not.toBeNull();
    const body = { version: d.version, reason: 'DUPLICATE', message: 'You already have another application with us.' };
    expect((await post(id, 'reject', body)).body.error.fields.internalNote).toBe('Add an internal note when rejecting as a duplicate.');
    const ok = await post(id, 'reject', { ...body, internalNote: 'Same person as the earlier application.' });
    expect(ok.body.notes.map((n: { body: string }) => n.body)).toContain('Same person as the earlier application.');
  });

  it('reconsider reopens a rejected application and clears the decision', async () => {
    const x = await application();
    let d = await get(x.id);
    await post(x.id, 'reject', { version: d.version, reason: 'OTHER', message: 'Not this time, sorry about that.' });
    d = await get(x.id);
    const res = await post(x.id, 'reconsider', { version: d.version, reason: 'They sent new links by email.' });
    expect(res.body).toMatchObject({ state: 'UNDER_REVIEW', decision: null });
    expect(res.body.history.at(-1)).toMatchObject({ action: 'RECONSIDER', note: 'They sent new links by email.' });
  });

  it('assign accepts an active reviewer and refuses others', async () => {
    const x = await application();
    const d = await get(x.id);
    const ok = await post(x.id, 'assign', { version: d.version, staffId });
    expect(ok.body.assignee).toEqual({ id: staffId, name: 'Test Reviewer 001' });
    const lead = await staffMember(a, ['LEAD_MANAGER']);
    expect((await post(x.id, 'assign', { version: ok.body.version, staffId: lead.userId })).status).toBe(400);
    expect((await post(x.id, 'assign', { version: ok.body.version, staffId: null })).body.assignee).toBeNull();
  });

  it('resend confirmation sends a new link and invalidates the old one', async () => {
    const x = await application({ confirm: false });
    await a.drain();
    const old = tokenFrom(a.mail.sent.findLast((m) => m.to === x.email), '/apply/confirm');
    expect((await staff.post(`/api/v1/admin/applications/${x.id}/resend-confirmation`)).status).toBe(200);
    await a.drain();
    const fresh = tokenFrom(a.mail.sent.findLast((m) => m.to === x.email), '/apply/confirm');
    expect(fresh).not.toBe(old);
    const anon = await browser(a.app);
    expect((await anon.post('/api/v1/public/applications/confirm-email', { token: old })).status).toBe(410);
    expect((await anon.post('/api/v1/public/applications/confirm-email', { token: fresh })).status).toBe(200);
  });

  it('notes are internal and never in the applicant status', async () => {
    const x = await application();
    const res = await staff.post(`/api/v1/admin/applications/${x.id}/notes`, { body: 'Internal: checked with the partner college.' });
    expect(res.status).toBe(201);
    await (await browser(a.app)).post('/api/v1/public/applications/status-link', { email: x.email });
    await a.drain();
    const token = tokenFrom(a.mail.sent.findLast((m) => m.to === x.email), '/apply/status');
    const status = await (await browser(a.app)).post('/api/v1/public/applications/status', { token });
    expect(JSON.stringify(status.body)).not.toContain('partner college');
  });
});

describe('waiting room', () => {
  /** Admits whatever earlier tests left waiting, so each test starts from an empty waiting room. */
  beforeEach(async () => {
    await settings({ max_active_onboarding: 100_000, per_minute: 100_000, per_hour: 100_000, batch: 1000 });
    while ((await a.services.admission.release({ type: 'SYSTEM', userId: null })).stillWaiting > 0);
    await settings({ max_active_onboarding: 50, per_minute: 20, per_hour: 400, batch: 10 });
  });
  const approve = async (id: string) => {
    const v = await tickAll(id);
    return post(id, 'approve', { version: v, note: '' });
  };

  it('with no room, approval waits (WAITING_FOR_CAPACITY) and sends the "approved, your turn will come" email', async () => {
    await settings({ max_active_onboarding: 0 });
    const x = await application();
    const res = await approve(x.id);
    expect(res.body).toMatchObject({ state: 'WAITING_FOR_CAPACITY', status: 'APPROVED' });
    await a.drain();
    const mail = a.mail.sent.findLast((m) => m.to === x.email);
    expect(mail?.text).toContain('when it is your turn');
    expect(mail?.text).not.toMatch(/\/claim/);
    expect(mail?.text).not.toMatch(/position|minutes|hours|days/i);
  });

  it('release admits waiting applications in approval order, up to the room and the batch size', async () => {
    await settings({ max_active_onboarding: 0 });
    const xs: Awaited<ReturnType<typeof application>>[] = [];
    for (let i = 0; i < 3; i++) {
      const x = await application();
      await approve(x.id);
      xs.push(x);
    }
    const active = Number(
      (await a.db.selectFrom('admission_slots').select((eb) => eb.fn.countAll<string>().as('n')).where('status', '=', 'ACTIVE').executeTakeFirstOrThrow()).n
    );
    await settings({ max_active_onboarding: active + 2, batch: 10 });
    const r = await staff.post('/api/v1/admin/admission/release-batch');
    expect(r.status).toBe(200);
    expect(r.body.admitted).toBe(2);
    const states = await a.db.selectFrom('applications').select(['id', 'state']).where('id', 'in', xs.map((x) => x.id)).execute();
    const byId = new Map(states.map((s) => [s.id, s.state]));
    // The earliest approvals were admitted first.
    const waitingOrder = await a.db
      .selectFrom('applications')
      .select(['id', 'approved_at'])
      .where('id', 'in', xs.map((x) => x.id))
      .orderBy('approved_at')
      .execute();
    expect(waitingOrder.slice(0, 2).every((w) => byId.get(w.id) === 'APPROVED')).toBe(true);
    expect(byId.get(waitingOrder[2]?.id as string)).toBe('WAITING_FOR_CAPACITY');
    await a.drain();
    const firstMail = a.mail.sent.findLast((m) => m.to === xs.find((x) => x.id === waitingOrder[0]?.id)?.email);
    expect(firstMail?.text).toMatch(/\/claim\?token=/);
  });

  it('nothing is admitted while onboarding is closed', async () => {
    await settings({ onboarding_open: false });
    const x = await application();
    expect((await approve(x.id)).body.state).toBe('WAITING_FOR_CAPACITY');
    expect((await staff.post('/api/v1/admin/admission/release-batch')).body.admitted).toBe(0);
    await settings({ onboarding_open: true });
    expect((await staff.post('/api/v1/admin/admission/release-batch')).body.admitted).toBeGreaterThanOrEqual(1);
  });

  it('an unclaimed claim link expires: the slot ends and the application waits again; a later release re-admits it', async () => {
    const x = await application();
    expect((await approve(x.id)).body.state).toBe('APPROVED');
    await sql`UPDATE admission_slots SET expires_at = now() - interval '1 second' WHERE application_id = ${x.id} AND status = 'ACTIVE'`.execute(t.migratorDb());
    await sql`UPDATE auth_tokens SET created_at = now() - interval '73 hours', expires_at = now() - interval '1 second'
              WHERE application_id = ${x.id} AND purpose = 'CLAIM' AND used_at IS NULL`.execute(t.migratorDb());
    await settings({ max_active_onboarding: 0 });
    const r = await a.services.admission.release({ type: 'SYSTEM', userId: null });
    expect(r.expired).toBeGreaterThanOrEqual(1);
    expect((await get(x.id)).state).toBe('WAITING_FOR_CAPACITY');
    expect((await get(x.id)).history.at(-1)?.action).toBe('EXPIRE');
    await settings({ max_active_onboarding: 1000 });
    await a.services.admission.release({ type: 'SYSTEM', userId: null });
    expect((await get(x.id)).state).toBe('APPROVED');
    const slots = await a.db.selectFrom('admission_slots').select('status').where('application_id', '=', x.id).orderBy('admitted_at').execute();
    expect(slots.map((s) => s.status)).toEqual(['EXPIRED', 'ACTIVE']);
  });

  it('per-minute limit caps admissions', async () => {
    const recent = Number(
      (await sql<{ n: string }>`SELECT count(*) AS n FROM admission_slots WHERE admitted_at > now() - interval '1 minute'`.execute(a.db)).rows[0]?.n
    );
    await settings({ per_minute: recent });
    const x = await application();
    expect((await approve(x.id)).body.state).toBe('WAITING_FOR_CAPACITY');
  });

  it('two releases at once never admit more than the room', async () => {
    await settings({ max_active_onboarding: 0 });
    const xs: Awaited<ReturnType<typeof application>>[] = [];
    for (let i = 0; i < 4; i++) {
      const x = await application();
      await approve(x.id);
      xs.push(x);
    }
    const active = Number(
      (await a.db.selectFrom('admission_slots').select((eb) => eb.fn.countAll<string>().as('n')).where('status', '=', 'ACTIVE').executeTakeFirstOrThrow()).n
    );
    await settings({ max_active_onboarding: active + 1 });
    const [r1, r2] = await Promise.all([
      a.services.admission.release({ type: 'SYSTEM', userId: null }),
      a.services.admission.release({ type: 'SYSTEM', userId: null }),
    ]);
    expect(r1.admitted + r2.admitted).toBe(1);
  });

  it('settings: version check, reason required, audited; summary has real counts', async () => {
    const s = (await staff.get('/api/v1/admin/admission-settings')).body;
    expect((await staff.patch('/api/v1/admin/admission-settings', { version: s.version, batch: 5 })).status).toBe(400);
    const ok = await staff.patch('/api/v1/admin/admission-settings', { version: s.version, batch: 5, reason: 'Smaller batches today' });
    expect(ok.body.batch).toBe(5);
    expect((await staff.patch('/api/v1/admin/admission-settings', { version: s.version, batch: 6, reason: 'Stale' })).status).toBe(409);
    const audit = await a.db.selectFrom('audit_log').select('details').where('action', '=', 'admission.settings_update').orderBy('id', 'desc').executeTakeFirstOrThrow();
    expect(audit.details).toMatchObject({ changes: { batch: 5 }, reason: 'Smaller batches today' });
    const summary = (await staff.get('/api/v1/admin/admission/summary')).body;
    const waiting = Number((await a.db.selectFrom('applications').select((eb) => eb.fn.countAll<string>().as('n')).where('state', '=', 'WAITING_FOR_CAPACITY').executeTakeFirstOrThrow()).n);
    expect(summary.waiting).toBe(waiting);
  });
});
