import { AdminInviteCodePage, ErrorEnvelope, InviteCodesCreated, INVITE_CODE_PATTERN } from '@grovyn/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applicationPayload, browser, createTestApp, staffMember, type TestApp } from '../../../test/app';
import { createTestDatabase, type TestDatabase } from '../../../test/db';
import { hashInviteCode } from './service';

// Invite codes for the closed beta (BUILD_SPEC §19; ADR-020): created by staff, single use, expiring, revocable,
// stored only as a hash, and a valid code lets an application in while public applications are paused.

let t: TestDatabase;
let a: TestApp;
type Staff = Awaited<ReturnType<typeof staffMember>>;
let admin: Staff;

beforeAll(async () => {
  t = await createTestDatabase();
  a = await createTestApp(t);
  admin = await staffMember(a, ['SUPER_ADMIN'], 'Test Invite Admin');
});
afterAll(async () => t?.drop());

const create = async (over: Record<string, unknown> = {}) => {
  const res = await admin.client.post('/api/v1/admin/invite-codes', { label: 'Batch 1', ...over });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return InviteCodesCreated.parse(res.body);
};
const submit = async (body: Record<string, unknown>) => (await browser(a.app)).post('/api/v1/public/applications', body);
const pause = (open: boolean) => t.migratorDb().updateTable('admission_settings').set({ applications_open: open }).execute();
const errorOf = (res: { body: unknown }) => ErrorEnvelope.parse(res.body).error;

describe('creating and listing codes', () => {
  it('creates codes in the GRV-XXXXX-XXXXX format and stores only a hash', async () => {
    const made = await create({ count: 3, label: 'Hash check' });
    expect(made.codes).toHaveLength(3);
    for (const c of made.codes) {
      expect(c.code).toMatch(INVITE_CODE_PATTERN);
      const row = await a.db.selectFrom('invite_codes').selectAll().where('id', '=', c.id).executeTakeFirstOrThrow();
      expect(row.code_hash.equals(hashInviteCode(c.code))).toBe(true);
      expect(row.code_hint).toBe(c.code.slice(-4));
      expect(JSON.stringify(row)).not.toContain(c.code);
    }
    expect(new Set(made.codes.map((c) => c.code)).size).toBe(3);
  });

  it('lists them with status and never shows the code; filters by status', async () => {
    const made = await create({ label: 'List check' });
    const res = await admin.client.get('/api/v1/admin/invite-codes?status=ACTIVE&limit=100');
    expect(res.status).toBe(200);
    const body = AdminInviteCodePage.parse(res.body);
    const mine = body.items.find((i) => i.id === made.codes[0]!.id);
    expect(mine).toMatchObject({ label: 'List check', status: 'ACTIVE', cohort: 'BETA', usedByReference: null });
    expect(JSON.stringify(res.body)).not.toContain(made.codes[0]!.code);
  });

  it('only staff with the admin permission can create, list or revoke', async () => {
    const reviewer = await staffMember(a, ['REVIEWER']);
    expect((await reviewer.client.get('/api/v1/admin/invite-codes')).status).toBe(403);
    expect((await reviewer.client.post('/api/v1/admin/invite-codes', { label: 'x' })).status).toBe(403);
  });

  it('validates the request and writes an audit entry without the code', async () => {
    expect((await admin.client.post('/api/v1/admin/invite-codes', { label: '' })).status).toBe(400);
    expect((await admin.client.post('/api/v1/admin/invite-codes', { label: 'x', count: 26 })).status).toBe(400);
    const made = await create({ label: 'Audit check' });
    const entry = await a.db.selectFrom('audit_log').select(['action', 'details']).where('subject_id', '=', made.codes[0]!.id).executeTakeFirstOrThrow();
    expect(entry.action).toBe('invite_code.create');
    expect(JSON.stringify(entry.details)).not.toContain(made.codes[0]!.code);
  });
});

describe('using a code on an application', () => {
  it('lets an application in while applications are paused, once, and links the code to it', async () => {
    const made = await create({ label: 'Paused use' });
    const code = made.codes[0]!.code;
    await pause(false);
    try {
      expect(errorOf(await submit(applicationPayload())).code).toBe('APPLICATIONS_PAUSED');
      const ok = await submit(applicationPayload({ inviteCode: code.toLowerCase().replace('-', ' - ') }));
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      const row = await a.db.selectFrom('invite_codes').select(['used_at', 'used_by_application_id']).where('id', '=', made.codes[0]!.id).executeTakeFirstOrThrow();
      expect(row.used_at).not.toBeNull();
      const app = await a.db.selectFrom('applications').select('reference').where('id', '=', row.used_by_application_id as string).executeTakeFirstOrThrow();
      expect(app.reference).toBe(ok.body.reference);

      const again = await submit(applicationPayload({ inviteCode: code }));
      expect(again.status).toBe(400);
      expect(errorOf(again).fields?.inviteCode).toBeTruthy();
    } finally {
      await pause(true);
    }
  });

  it('refuses an unknown, expired or revoked code with the same message, and does not create an application', async () => {
    const expired = await create({ label: 'Expiring' });
    await t.migratorDb().updateTable('invite_codes').set({ expires_at: new Date(Date.now() - 1000) }).where('id', '=', expired.codes[0]!.id).execute();
    const revoked = await create({ label: 'Revoked' });
    expect((await admin.client.post(`/api/v1/admin/invite-codes/${revoked.codes[0]!.id}/revoke`)).status).toBe(200);
    const messages = new Set<string>();
    for (const code of ['GRV-AAAAA-AAAAA', expired.codes[0]!.code, revoked.codes[0]!.code]) {
      const payload = applicationPayload({ inviteCode: code });
      const res = await submit(payload);
      expect(res.status, code).toBe(400);
      messages.add(String(errorOf(res).fields?.inviteCode));
      expect(await a.db.selectFrom('applications').select('id').where('email', '=', payload.email as string).executeTakeFirst()).toBeUndefined();
    }
    expect(messages.size).toBe(1);
  });

  it('a failed submission does not burn the code', async () => {
    const made = await create({ label: 'No burn' });
    const bad = await submit(applicationPayload({ inviteCode: made.codes[0]!.code, category: 'Podcasts' }));
    expect(bad.status).toBe(400);
    const row = await a.db.selectFrom('invite_codes').select('used_at').where('id', '=', made.codes[0]!.id).executeTakeFirstOrThrow();
    expect(row.used_at).toBeNull();
    expect((await submit(applicationPayload({ inviteCode: made.codes[0]!.code }))).status).toBe(201);
  });

  it('two applications racing for one code: exactly one wins', async () => {
    const made = await create({ label: 'Race' });
    const code = made.codes[0]!.code;
    const results = await Promise.all([submit(applicationPayload({ inviteCode: code })), submit(applicationPayload({ inviteCode: code }))]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
  });
});

describe('revoking', () => {
  it('revokes an unused code once; a used code cannot be revoked', async () => {
    const made = await create({ label: 'Revoke twice', count: 2 });
    const [first, second] = made.codes;
    expect((await admin.client.post(`/api/v1/admin/invite-codes/${first!.id}/revoke`)).status).toBe(200);
    expect((await admin.client.post(`/api/v1/admin/invite-codes/${first!.id}/revoke`)).status).toBe(422);
    expect((await submit(applicationPayload({ inviteCode: second!.code }))).status).toBe(201);
    expect((await admin.client.post(`/api/v1/admin/invite-codes/${second!.id}/revoke`)).status).toBe(422);
    expect((await admin.client.post('/api/v1/admin/invite-codes/00000000-0000-4000-8000-000000000000/revoke')).status).toBe(404);
  });
});
