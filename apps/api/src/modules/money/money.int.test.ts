import {
  ExpenseDto,
  ExpenseList,
  indianFy,
  InvoiceDetail,
  InvoiceList,
  invoiceNumber,
  PaymentCreateResponse,
  ReminderDto,
} from '@grovyn/contracts';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { claimedCreator, createTestApp, staffMember, type Browser, type TestApp } from '../../../test/app';
import { createTestDatabase, type TestDatabase } from '../../../test/db';

// P5 money through HTTP: numbering under concurrency, payment caps, void and draft rules, ownership, print view,
// CSV export, payment details (encrypted, masked), scheduled reminders and their email, expenses.

let t: TestDatabase;
let a: TestApp;
let reviewer: Browser;

beforeAll(async () => {
  t = await createTestDatabase();
  a = await createTestApp(t);
  reviewer = (await staffMember(a, ['SUPER_ADMIN'])).client;
});
afterAll(async () => t?.drop());

const creator = async () => claimedCreator(a, reviewer);
const line = (unitPricePaise: number, description = 'Reel') => ({ description, quantity: 1, unitPricePaise });

async function invoice(c: Browser, body: Record<string, unknown> = {}) {
  const r = await c
    .post('/api/v1/me/invoices', { clientName: 'Test Brand 001', lines: [line(100_000)], ...body })
    .set('Idempotency-Key', randomUUID());
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return InvoiceDetail.parse(r.body);
}
const pay = (c: Browser, id: string, body: Record<string, unknown>) =>
  c.post(`/api/v1/me/invoices/${id}/payments`, body).set('Idempotency-Key', randomUUID());

describe('invoices', () => {
  it('numbers are gapless and unique when many are issued at once', async () => {
    const { client: c } = await creator();
    const drafts = await Promise.all(Array.from({ length: 8 }, () => invoice(c, { issueNow: false })));
    expect(drafts.every((d) => d.number === null && d.status === 'DRAFT')).toBe(true);
    const issued = await Promise.all(
      drafts.map((d) =>
        c.post(`/api/v1/me/invoices/${d.id}/issue`, { version: d.version }).set('Idempotency-Key', randomUUID())
      )
    );
    expect(issued.map((r) => r.status)).toEqual(Array(8).fill(200));
    const numbers = issued.map((r) => InvoiceDetail.parse(r.body).number).sort();
    const fy = indianFy(InvoiceDetail.parse(issued[0]?.body).issueDate as string);
    expect(numbers).toEqual(Array.from({ length: 8 }, (_, i) => invoiceNumber('INV-', fy, i + 1)));
    // Issuing again is refused; numbers never change.
    const again = await c
      .post(`/api/v1/me/invoices/${drafts[0]?.id}/issue`, { version: InvoiceDetail.parse(issued[0]?.body).version })
      .set('Idempotency-Key', randomUUID());
    expect(again.status).toBe(422);
    expect(again.body.error.code).toBe('INVALID_TRANSITION');
  });

  it('computes GST on the server, with the split from the states', async () => {
    const { client: c } = await creator();
    await c.put('/api/v1/me/payment-details', { gstRegistered: true, gstStateCode: '27' });
    const intra = await invoice(c, { clientStateCode: '27', lines: [line(100_000_00)] });
    expect(intra).toMatchObject({
      gstRateBp: 1800,
      gstType: 'CGST_SGST',
      cgstPaise: 9_000_00,
      sgstPaise: 9_000_00,
      totalPaise: 118_000_00,
    });
    const inter = await invoice(c, { clientStateCode: '29', lines: [line(100_000_00)], tdsRateBp: 1000 });
    expect(inter).toMatchObject({
      gstType: 'IGST',
      igstPaise: 18_000_00,
      totalPaise: 118_000_00,
      expectedTdsPaise: 10_000_00,
    });
    // Default TDS: the expected TDS rides along with the payment.
    const p = await pay(c, inter.id, { amountPaise: 108_000_00 });
    expect(p.status).toBe(201);
    expect(PaymentCreateResponse.parse(p.body)).toMatchObject({
      payment: { amountPaise: 108_000_00, tdsDeductedPaise: 10_000_00 },
      invoice: { status: 'PAID', balancePaise: 0, tdsDeductedPaise: 10_000_00 },
    });
    const none = await invoice(c, { gstRateBp: 0 });
    expect(none).toMatchObject({ gstType: 'NONE', totalPaise: 100_000 });
  });

  it('records exactly one of two payments that each fit only alone', async () => {
    const { client: c } = await creator();
    const inv = await invoice(c, { lines: [line(1_000_00)] });
    const rs = await Promise.all([pay(c, inv.id, { amountPaise: 700_00 }), pay(c, inv.id, { amountPaise: 700_00 })]);
    expect(rs.map((r) => r.status).sort()).toEqual([201, 422]);
    expect(rs.find((r) => r.status === 422)?.body.error).toMatchObject({
      code: 'PAYMENT_EXCEEDS_BALANCE',
      details: { balancePaise: 300_00 },
    });
    const got = InvoiceDetail.parse((await c.get(`/api/v1/me/invoices/${inv.id}`)).body);
    expect(got).toMatchObject({ receivedPaise: 700_00, balancePaise: 300_00, status: 'PARTIALLY_PAID' });
    // A future date and a draft are refused.
    const future = await pay(c, inv.id, { amountPaise: 1, receivedOn: '2999-01-01' });
    expect(future.status).toBe(400);
    const draft = await invoice(c, { issueNow: false });
    expect((await pay(c, draft.id, { amountPaise: 1 })).body.error.code).toBe('INVOICE_NOT_ISSUED');
    // Deleting the payment recomputes the status.
    expect((await c.delete(`/api/v1/me/payments/${got.payments[0]?.id}`)).status).toBe(204);
    expect(InvoiceDetail.parse((await c.get(`/api/v1/me/invoices/${inv.id}`)).body)).toMatchObject({
      status: 'ISSUED',
      balancePaise: 1_000_00,
    });
  });

  it('drafts can be edited and deleted; issued invoices are voided, only without payments', async () => {
    const { client: c } = await creator();
    const d = await invoice(c, { issueNow: false });
    const edited = await c.patch(`/api/v1/me/invoices/${d.id}`, {
      version: d.version,
      lines: [line(250_00), line(50_00, 'Story')],
    });
    expect(edited.status).toBe(200);
    expect(InvoiceDetail.parse(edited.body)).toMatchObject({
      subtotalPaise: 300_00,
      lines: [{ position: 0 }, { position: 1 }],
    });
    expect((await c.delete(`/api/v1/me/invoices/${d.id}`)).status).toBe(204);
    expect((await c.get(`/api/v1/me/invoices/${d.id}`)).status).toBe(404);

    const inv = await invoice(c);
    expect((await c.delete(`/api/v1/me/invoices/${inv.id}`)).body.error.code).toBe('INVOICE_LOCKED');
    // Only the due date and notes change once issued.
    const notes = await c.patch(`/api/v1/me/invoices/${inv.id}`, { version: inv.version, notes: 'Thanks!' });
    expect(notes.status).toBe(200);
    expect(InvoiceDetail.parse(notes.body).notes).toBe('Thanks!');
    // A payment changes the status, so the version moves on.
    const v = PaymentCreateResponse.parse((await pay(c, inv.id, { amountPaise: 1_00 })).body).invoice.version;
    const blocked = await c.post(`/api/v1/me/invoices/${inv.id}/void`, { version: v, reason: 'Wrong client' });
    expect(blocked.body.error.code).toBe('INVOICE_HAS_PAYMENTS');
    const p = InvoiceDetail.parse((await c.get(`/api/v1/me/invoices/${inv.id}`)).body);
    await c.delete(`/api/v1/me/payments/${p.payments[0]?.id}`);
    const cur = InvoiceDetail.parse((await c.get(`/api/v1/me/invoices/${inv.id}`)).body);
    const voided = await c.post(`/api/v1/me/invoices/${inv.id}/void`, { version: cur.version, reason: 'Wrong client' });
    expect(voided.status).toBe(200);
    expect(InvoiceDetail.parse(voided.body)).toMatchObject({
      status: 'VOID',
      number: inv.number,
      voidReason: 'Wrong client',
    });
    expect((await pay(c, inv.id, { amountPaise: 1 })).body.error.code).toBe('INVALID_TRANSITION');
    const list = InvoiceList.parse((await c.get('/api/v1/me/invoices?filter=void')).body);
    expect(list.items.map((x) => x.id)).toEqual([inv.id]);
    const audit = await a.db
      .selectFrom('audit_log')
      .select('action')
      .where('category', '=', 'MONEY')
      .where('subject_id', '=', inv.id)
      .execute();
    expect(audit.map((x) => x.action)).toEqual(expect.arrayContaining(['invoice.issue', 'invoice.void']));
  });

  it("another creator's invoice, payment or reminder is a 404", async () => {
    const owner = await creator();
    const other = await creator();
    const inv = await invoice(owner.client);
    const p = PaymentCreateResponse.parse((await pay(owner.client, inv.id, { amountPaise: 1_00 })).body);
    const c = other.client;
    expect((await c.get(`/api/v1/me/invoices/${inv.id}`)).status).toBe(404);
    expect((await c.get(`/api/v1/me/invoices/${inv.id}/print`)).status).toBe(404);
    expect((await c.patch(`/api/v1/me/invoices/${inv.id}`, { version: 1, notes: 'x' })).status).toBe(404);
    expect((await pay(c, inv.id, { amountPaise: 1 })).status).toBe(404);
    expect((await c.delete(`/api/v1/me/payments/${p.payment.id}`)).status).toBe(404);
    // A body reference to another creator's invoice is a field error, as for every other body reference.
    expect(
      (
        await c.post('/api/v1/me/reminders', {
          invoiceId: inv.id,
          remindAt: new Date(Date.now() + 3600_000).toISOString(),
        })
      ).status
    ).toBe(400);
    expect(InvoiceList.parse((await c.get('/api/v1/me/invoices')).body).items).toEqual([]);
  });
});

describe('print view, payment details and export', () => {
  it('prints escaped HTML with the UPI QR code and keeps it private', async () => {
    const { client: c } = await creator();
    const put = await c.put('/api/v1/me/payment-details', {
      upiId: 'test.creator@okaxis',
      pan: 'ABCDE1234F',
      accountNumber: '123456789012',
      ifsc: 'HDFC0001234',
      accountHolder: 'Test Creator 001',
    });
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({ accountNumberMasked: 'XXXXXX9012', ifsc: 'HDFC0001234', hasPaymentMethod: true });
    expect(JSON.stringify(put.body)).not.toContain('123456789012');
    const row = await a.db
      .selectFrom('creator_payment_details')
      .selectAll()
      .where('account_last4', '=', '9012')
      .executeTakeFirstOrThrow();
    expect(row.account_number_encrypted).not.toContain('123456789012');
    const crow = await a.db
      .selectFrom('creators')
      .select('pan_encrypted')
      .where('id', '=', row.creator_id)
      .executeTakeFirstOrThrow();
    expect(crow.pan_encrypted).not.toContain('ABCDE1234F');
    // Omitting the account keeps it; an account without IFSC and a malformed UPI ID are refused.
    const kept = await c.put('/api/v1/me/payment-details', {
      upiId: 'test.creator@okaxis',
      ifsc: 'HDFC0001234',
      pan: 'ABCDE1234F',
    });
    expect(kept.body.accountNumberMasked).toBe('XXXXXX9012');
    expect(
      (await c.put('/api/v1/me/payment-details', { upiId: 'test.creator@okaxis', pan: 'ABCDE1234F' })).status
    ).toBe(400);
    expect((await c.put('/api/v1/me/payment-details', { upiId: 'not a upi' })).status).toBe(400);

    const inv = await invoice(c, { clientName: '<script>alert(1)</script> Brand', notes: 'Pay "soon" & thanks' });
    const r = await c.get(`/api/v1/me/invoices/${inv.id}/print`);
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('text/html');
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.headers['x-robots-tag']).toContain('noindex');
    expect(r.headers['content-security-policy']).toContain("default-src 'none'");
    expect(r.text).not.toContain('<script>');
    expect(r.text).toContain('&lt;script&gt;alert(1)&lt;/script&gt; Brand');
    expect(r.text).toContain(inv.number as string);
    expect(r.text).toContain('aria-label="UPI QR code"');
    expect(r.text).toContain('test.creator@okaxis');
    expect(r.text).toContain('123456789012');
    expect(r.text).toContain('ABCDE1234F');
    expect(r.text).not.toMatch(/verified/i);
  });

  it('exports CSV with formula injection neutralised, and audits the export', async () => {
    const { client: c, userId } = await creator();
    const inv = await invoice(c, { clientName: '=HYPERLINK("http://x")', lines: [line(50_000_00, '+cmd')] });
    await pay(c, inv.id, { amountPaise: 20_000_00, reference: '@ref' });
    const e = await c.post('/api/v1/me/expenses', { description: '-Ring light', amountPaise: 2_500_00 });
    expect(e.status).toBe(201);
    const r = await c.get('/api/v1/me/money/export.csv');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('text/csv');
    expect(r.headers['content-disposition']).toMatch(/^attachment; filename="grovyn-money-\d{4}-\d{2}-\d{2}\.csv"$/);
    const rows = r.text.trim().split('\r\n');
    expect(rows[0]).toBe(
      'type,date,number,client,description,status,amount_before_gst_inr,gst_inr,total_inr,received_inr,tds_inr,balance_inr'
    );
    expect(rows.find((x) => x.startsWith('invoice,'))).toContain(
      `"'=HYPERLINK(""http://x"")",'+cmd,Part-paid,50000.00,0.00,50000.00,20000.00,0.00,30000.00`
    );
    expect(rows.find((x) => x.startsWith('payment,'))).toContain('UPI @ref');
    expect(rows.find((x) => x.startsWith('expense,'))).toContain(",'-Ring light,");
    const audit = await a.db
      .selectFrom('audit_log')
      .select(['action', 'details'])
      .where('category', '=', 'EXPORTS')
      .where('actor_user_id', '=', userId)
      .execute();
    expect(audit).toEqual([{ action: 'money.export', details: { from: null, to: null, rows: 3 } }]);
  });
});

describe('reminders and expenses', () => {
  it('copied reminders are logged; scheduled ones show in Today or email the creator', async () => {
    const { client: c, email } = await creator();
    await c.put('/api/v1/me/payment-details', { upiId: 'test.creator@okaxis' });
    const inv = await invoice(c, { lines: [line(5_000_00)] });
    const text = await c.get(`/api/v1/me/invoices/${inv.id}/reminder-text`);
    expect(text.body).toMatchObject({ overdue: false, lastRemindedAt: null });
    expect((await c.post(`/api/v1/me/invoices/${inv.id}/reminders`, { channel: 'COPIED' })).status).toBe(201);
    expect((await c.get(`/api/v1/me/invoices/${inv.id}/reminder-text`)).body.lastRemindedAt).not.toBeNull();

    const soon = new Date(Date.now() + 60_000).toISOString();
    expect(
      (
        await c.post('/api/v1/me/reminders', {
          invoiceId: inv.id,
          remindAt: new Date(Date.now() - 60_000).toISOString(),
        })
      ).status
    ).toBe(400);
    const inApp = ReminderDto.parse(
      (await c.post('/api/v1/me/reminders', { invoiceId: inv.id, remindAt: soon, note: 'Call them' })).body
    );
    const byEmail = ReminderDto.parse(
      (await c.post('/api/v1/me/reminders', { invoiceId: inv.id, channel: 'EMAIL_TO_CREATOR', remindAt: soon })).body
    );
    const today = await c.get('/api/v1/me/today?range=all');
    const items = (today.body.groups as { items: { kind: string; sub: string }[] }[]).flatMap((g) => g.items);
    expect(items.filter((x) => x.kind === 'REMINDER')).toEqual([expect.objectContaining({ sub: 'Call them' })]);
    expect((await c.get('/api/v1/me/reminders?filter=upcoming')).body.items).toHaveLength(2);

    // The worker sends what is due, once.
    const later = new Date(Date.now() + 120_000);
    expect(await a.services.money.reminders.sendDue(later)).toBe(2);
    expect(await a.services.money.reminders.sendDue(later)).toBe(0);
    await a.drain();
    const mail = a.mail.sent.filter((m) => m.to === email && m.text.includes(inv.number as string));
    expect(mail).toHaveLength(1);
    expect(mail[0]?.text).toContain('₹5,000');
    expect(mail[0]?.text).toContain('/app/money');
    // A sent reminder cannot change.
    expect((await c.patch(`/api/v1/me/reminders/${byEmail.id}`, { note: 'x' })).body.error.code).toBe(
      'INVALID_TRANSITION'
    );
    expect((await c.delete(`/api/v1/me/reminders/${inApp.id}`)).status).toBe(204);
  });

  it('expenses: create, edit, page, delete', async () => {
    const { client: c } = await creator();
    for (let i = 0; i < 3; i++)
      expect((await c.post('/api/v1/me/expenses', { description: `Props ${i}`, amountPaise: 1_000 + i })).status).toBe(
        201
      );
    expect(
      (await c.post('/api/v1/me/expenses', { description: 'x', amountPaise: 1, spentOn: '2999-01-01' })).status
    ).toBe(400);
    expect(
      (await c.post('/api/v1/me/expenses', { description: 'x', amountPaise: 1, collaborationId: randomUUID() })).status
    ).toBe(400);
    const p1 = ExpenseList.parse((await c.get('/api/v1/me/expenses?limit=2')).body);
    expect(p1.items).toHaveLength(2);
    const p2 = ExpenseList.parse((await c.get(`/api/v1/me/expenses?limit=2&cursor=${p1.nextCursor}`)).body);
    expect(p2.items).toHaveLength(1);
    expect(new Set([...p1.items, ...p2.items].map((x) => x.id)).size).toBe(3);
    const e = p2.items[0] as z.infer<typeof ExpenseDto>;
    const edited = await c.patch(`/api/v1/me/expenses/${e.id}`, { amountPaise: 9_999 });
    expect(ExpenseDto.parse(edited.body).amountPaise).toBe(9_999);
    const sum = await c.get('/api/v1/me/money/summary');
    expect(sum.body.period.expensesPaise).toBe(1_000 + 1_001 + 1_002 - e.amountPaise + 9_999);
    expect((await c.delete(`/api/v1/me/expenses/${e.id}`)).status).toBe(204);
    expect(ExpenseList.parse((await c.get('/api/v1/me/expenses')).body).items).toHaveLength(2);
  });
});
