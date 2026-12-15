import { randomUUID } from 'node:crypto';
import { AdminPrivacyPage, PrivacyRequestDto, PrivacyRequestList } from '@grovyn/contracts';
import type request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enqueue } from './jobs/runner';
import { readZip } from './lib/zip';
import { deletedEmailOf } from './modules/privacy/service';
import { browser, createTestApp, publishedCreator, staffMember, type TestApp } from '../test/app';
import { createTestDatabase, type TestDatabase } from '../test/db';

// BUILD_SPEC §12 scenario 5 (half of the P7 gate): a creator exports their data and deletes their account, both
// carried out by the worker.

let t: TestDatabase;
let a: TestApp;

beforeAll(async () => {
  t = await createTestDatabase();
  a = await createTestApp(t);
});
afterAll(async () => t?.drop());

/** Buffers a binary response body for supertest. */
const binary = (res: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

describe('scenario 5: data export and account deletion through the worker', () => {
  it('runs end to end', async () => {
    const admin = await staffMember(a, ['SUPER_ADMIN'], 'Test Privacy Admin');
    const me = await publishedCreator(a, admin.client, { name: 'Kavya Export', patch: { city: 'Durg' } });
    const other = await publishedCreator(a, admin.client, { name: 'Other Creator' });

    // Some real data across the workspace: a connection, a deal (and its brand), an invoice with a payment, feedback.
    const conn = await me.client.post('/api/v1/me/connection-requests', { slug: other.slug });
    await other.client.post(`/api/v1/me/connection-requests/${conn.body.id}/accept`);
    const deal = await me.client.post('/api/v1/me/deals/quick', {
      brandName: 'Test Brand Bhilai Sweets',
      ask: '1 reel',
      budgetPaise: 500_000,
    });
    expect(deal.status).toBe(201);
    const inv = await me.client
      .post('/api/v1/me/invoices', {
        clientName: 'Test Brand Bhilai Sweets',
        lines: [{ description: 'Reel', quantity: 1, unitPricePaise: 500_000 }],
      })
      .set('Idempotency-Key', randomUUID());
    expect(inv.status).toBe(201);
    const paid = await me.client
      .post(`/api/v1/me/invoices/${inv.body.id}/payments`, { amountPaise: 200_000 })
      .set('Idempotency-Key', randomUUID());
    expect(paid.status).toBe(201);
    const fb = await me.client.post('/api/v1/me/feedback', {
      kind: 'LOVE',
      message: 'The invoice view is great.',
      route: '/app/money',
    });
    expect(fb.status).toBe(201);

    // 1. Export: queued, then built by the worker and announced by email.
    const ex = await me.client.post('/api/v1/me/privacy/export');
    expect(ex.status).toBe(201);
    const exportReq = PrivacyRequestDto.parse(ex.body);
    expect(exportReq).toMatchObject({ kind: 'EXPORT', status: 'OPEN', download: null });
    expect((await me.client.post('/api/v1/me/privacy/export')).body.error.code).toBe('REQUEST_OPEN');
    a.mail.sent.length = 0;
    await a.drain();
    const list = PrivacyRequestList.parse((await me.client.get('/api/v1/me/privacy/requests')).body);
    expect(list.items[0]).toMatchObject({
      id: exportReq.id,
      status: 'COMPLETED',
      download: { bytes: expect.any(Number) },
    });
    expect(
      a.mail.sent.filter((m) => m.to === me.email && m.subject.startsWith('Your Grovyn data export is ready'))
    ).toHaveLength(1);

    // 2. Download: only the owner; the zip holds JSON and CSV of their own data, decrypted, without secrets.
    expect((await other.client.get(`/api/v1/me/privacy/requests/${exportReq.id}/download`)).status).toBe(404);
    const dl = await me.client.get(`/api/v1/me/privacy/requests/${exportReq.id}/download`).buffer(true).parse(binary);
    expect(dl.status).toBe(200);
    expect(dl.headers['content-type']).toBe('application/zip');
    expect(dl.headers['content-disposition']).toMatch(/^attachment; filename="grovyn-export-PR-\d{4}\.zip"$/);
    const files = readZip(dl.body as Buffer);
    expect([...files.keys()]).toEqual(
      expect.arrayContaining(['README.txt', 'json/profile.json', 'csv/deals.csv', 'json/payments.json'])
    );
    const json = (n: string) =>
      JSON.parse((files.get(`json/${n}.json`) as Buffer).toString('utf8')) as Record<string, unknown>[];
    expect(json('profile')[0]).toMatchObject({ display_name: 'Kavya Export', city: 'Durg' });
    expect(json('account')[0]).toMatchObject({ email: me.email });
    expect(json('applications')[0]).toMatchObject({ phone: '9876543210' });
    expect(json('deals')).toHaveLength(1);
    expect(json('payments')).toEqual([expect.objectContaining({ amount_paise: '200000' })]);
    expect(json('connections')).toHaveLength(1);
    expect(json('feedback')).toEqual([expect.objectContaining({ message: 'The invoice view is great.' })]);
    expect((files.get('csv/deals.csv') as Buffer).toString('utf8')).toContain('TALKING');
    const all = [...files.values()].map((b) => b.toString('utf8')).join('\n');
    for (const secret of ['password_hash', 'token_hash', 'search_keys', other.email]) expect(all).not.toContain(secret);

    // 3. Deletion needs the password; the profile is hidden at once and the creator can cancel.
    expect(
      (await me.client.post('/api/v1/me/privacy/delete', { password: 'not-my-password', confirm: true })).status
    ).toBe(400);
    let del = PrivacyRequestDto.parse(
      (await me.client.post('/api/v1/me/privacy/delete', { password: me.password, confirm: true })).body
    );
    expect(del).toMatchObject({ kind: 'DELETE', status: 'OPEN', scheduledFor: expect.any(String) });
    const visitor = await browser(a.app);
    expect((await visitor.get(`/api/v1/public/creators/${me.slug}`)).status).toBe(404);
    expect((await me.client.get('/api/v1/me')).status).toBe(200);
    expect((await me.client.post(`/api/v1/me/privacy/requests/${del.id}/cancel`)).body.status).toBe('CANCELLED');
    expect((await visitor.get(`/api/v1/public/creators/${me.slug}`)).status).toBe(200);
    del = PrivacyRequestDto.parse(
      (await me.client.post('/api/v1/me/privacy/delete', { password: me.password, confirm: true })).body
    );
    await a.drain();
    expect(
      a.mail.sent.filter((m) => m.to === me.email && m.subject.startsWith('Your Grovyn account will be deleted on'))
    ).toHaveLength(2);

    // 4. Staff can hold a deletion; the worker skips it while held.
    const pending = AdminPrivacyPage.parse((await admin.client.get('/api/v1/admin/privacy-requests')).body).items.find(
      (r) => r.id === del.id
    );
    expect(pending).toMatchObject({
      kind: 'DELETE',
      status: 'OPEN',
      idCheck: 'SIGNED_IN',
      from: expect.stringContaining('***'),
    });
    const held = await admin.client.patch(`/api/v1/admin/privacy-requests/${del.id}`, {
      version: pending?.version,
      status: 'ON_HOLD',
      holdReason: 'Invoices under a tax query; counsel is checking what must be kept.',
    });
    expect(held.body.status).toBe('ON_HOLD');
    await a.db
      .updateTable('privacy_requests')
      .set({ scheduled_for: new Date(Date.now() - 60_000) })
      .where('id', '=', del.id)
      .execute();
    await enqueue(a.db, { type: 'privacy.process' });
    await a.drain();
    const stillThere = await a.db
      .selectFrom('users')
      .select('status')
      .where('id', '=', me.userId)
      .executeTakeFirstOrThrow();
    expect(stillThere.status).toBe('DELETION_PENDING');
    const released = await admin.client.patch(`/api/v1/admin/privacy-requests/${del.id}`, {
      version: held.body.version,
      status: 'OPEN',
    });
    expect(released.body.status).toBe('OPEN');

    // 5. The grace period is over: the worker deletes the data and anonymises the account.
    a.mail.sent.length = 0;
    await enqueue(a.db, { type: 'privacy.process' });
    await a.drain();
    const user = await a.db
      .selectFrom('users')
      .select(['status', 'email', 'password_hash'])
      .where('id', '=', me.userId)
      .executeTakeFirstOrThrow();
    expect(user).toEqual({ status: 'DELETED', email: deletedEmailOf(me.userId), password_hash: null });
    expect(await a.db.selectFrom('creators').select('id').where('user_id', '=', me.userId).execute()).toEqual([]);
    for (const table of ['deals', 'invoices', 'payments', 'brands'] as const)
      expect(await a.db.selectFrom(table).select('id').where('creator_id', '=', me.profileId).execute()).toEqual([]);
    expect(await a.db.selectFrom('feedback').select('id').where('user_id', '=', me.userId).execute()).toEqual([]);
    expect(
      await a.db
        .selectFrom('applications')
        .select(['email', 'full_name', 'phone_encrypted'])
        .where('user_id', '=', me.userId)
        .executeTakeFirstOrThrow()
    ).toEqual({ email: deletedEmailOf(me.userId), full_name: 'Deleted account', phone_encrypted: null });
    // Consents stay as proof; the other creator keeps their account but loses the connection.
    expect(
      (await a.db.selectFrom('consents').select('id').where('user_id', '=', me.userId).execute()).length
    ).toBeGreaterThan(0);
    expect((await other.client.get('/api/v1/me/connections')).body.items).toEqual([]);
    expect((await visitor.get(`/api/v1/public/creators/${me.slug}`)).status).toBe(404);
    expect((await me.client.get('/api/v1/me')).status).toBe(401);
    const login = await (await browser(a.app)).post('/api/v1/auth/login', { email: me.email, password: me.password });
    expect(login.status).toBe(401);
    expect(
      a.mail.sent.filter((m) => m.to === me.email && m.subject.startsWith('Your Grovyn account has been deleted'))
    ).toHaveLength(1);
    const done = AdminPrivacyPage.parse(
      (await admin.client.get('/api/v1/admin/privacy-requests?filter=closed')).body
    ).items;
    expect(done.find((r) => r.id === del.id)).toMatchObject({
      status: 'COMPLETED',
      resolution: 'Account and data deleted.',
    });
    const audits = await a.db
      .selectFrom('audit_log')
      .select('action')
      .where('subject_id', 'in', [del.id, exportReq.id])
      .execute();
    expect(audits.map((x) => x.action)).toEqual(
      expect.arrayContaining([
        'privacy.export_requested',
        'privacy.export_ready',
        'privacy.export_download',
        'privacy.deletion_requested',
        'privacy.update',
        'privacy.account_deleted',
      ])
    );
  });
});
