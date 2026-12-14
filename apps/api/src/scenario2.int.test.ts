import {
  addCalendarDays,
  BrandDetail,
  CollaborationDetail,
  CollaborationList,
  DealDetail,
  DealDto,
  DealList,
  DealWinResponse,
  indianFy,
  InvoiceDetail,
  invoiceNumber,
  MoneySummary,
  PaymentCreateResponse,
  TodayResponse,
} from '@grovyn/contracts';
import { randomUUID } from 'node:crypto';
import type { z } from 'zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { claimedCreator, createTestApp, staffMember, type TestApp } from '../test/app';
import { createTestDatabase, type TestDatabase } from '../test/db';

// BUILD_SPEC §12 scenario 2: log enquiry → stages → win → collaboration with deliverables → advance invoice issue →
// partial payment → balance invoice → full payment → money summary matches (the P5 gate).

let t: TestDatabase;
let a: TestApp;

beforeAll(async () => {
  t = await createTestDatabase();
  a = await createTestApp(t);
});
afterAll(async () => t?.drop());

describe('scenario 2: enquiry → win → collaboration → invoices → payments → money summary', () => {
  it('runs end to end', async () => {
    const { client: c } = await claimedCreator(a, (await staffMember(a, ['REVIEWER'])).client);

    // Day one: nothing yet.
    let today = TodayResponse.parse((await c.get('/api/v1/me/today')).body);
    expect(today).toMatchObject({ isDayOne: true, needsYouToday: 0, groups: [] });

    // 1. A brand DMs on Instagram: "Log an enquiry".
    const logged = await c.post('/api/v1/me/deals/quick', {
      brandName: 'Chhattisgarh Chai Co',
      source: 'INSTAGRAM_DM',
      ask: 'Winter campaign',
      budgetPaise: 3_000_000,
      message: 'Loved your kitchen reels. Can we do 2 reels and stories?',
    });
    expect(logged.status).toBe(201);
    let deal = DealDto.parse(logged.body);
    expect(deal).toMatchObject({ stage: 'TALKING', source: 'INSTAGRAM_DM', valuePaise: 3_000_000 });
    today = TodayResponse.parse((await c.get('/api/v1/me/today')).body);
    expect(today.isDayOne).toBe(false);
    const followUp = today.groups.flatMap((g) => g.items).find((x) => x.source?.id === deal.id);
    expect(followUp).toMatchObject({ kind: 'FOLLOW_UP', dueOn: addCalendarDays(today.today, 3) });

    // 2. Conversation and stages: proposal sent, follow-up done, then negotiating.
    const proposal = { kind: 'PROPOSAL_SENT', body: 'Sent rates: ₹30,000 for 2 reels + stories' };
    deal = DealDto.parse((await c.post(`/api/v1/me/deals/${deal.id}/activities`, proposal)).body);
    deal = DealDto.parse(
      (await c.post(`/api/v1/me/deals/${deal.id}/follow-up-done`, { version: deal.version, days: 2 })).body
    );
    expect(deal.nextFollowUpOn).toBe(addCalendarDays(today.today, 2));
    const neg = await c.post(`/api/v1/me/deals/${deal.id}/stage`, { version: deal.version, stage: 'NEGOTIATING' });
    expect(neg.status).toBe(200);
    deal = DealDto.parse(neg.body);
    expect((await c.get('/api/v1/me/deals/pipeline')).body.stages).toContainEqual({
      stage: 'NEGOTIATING',
      count: 1,
      valuePaise: 3_000_000,
    });

    // 3. Win: "Confirm the deal" (double-clicked; one result).
    const win = {
      version: deal.version,
      agreedFeePaise: 2_800_000,
      collaborationTitle: 'Chai Co winter campaign',
      deliverables: '2 x Reel\n3 x Story',
      firstDueOn: addCalendarDays(today.today, 7),
      publishByOn: addCalendarDays(today.today, 14),
      advancePct: 50,
      usageMonths: 3,
    };
    const key = randomUUID();
    const [w1, w2] = await Promise.all([
      c.post(`/api/v1/me/deals/${deal.id}/win`, win).set('Idempotency-Key', key),
      c.post(`/api/v1/me/deals/${deal.id}/win`, win).set('Idempotency-Key', key),
    ]);
    expect([w1.status, w2.status]).toEqual([201, 201]);
    const won = DealWinResponse.parse(w1.body);
    expect(w2.body).toEqual(w1.body);

    // 4. The collaboration with its deliverables.
    expect(won.deal).toMatchObject({ stage: 'WON', collaborationId: won.collaboration.id, nextFollowUpOn: null });
    expect(won.collaboration).toMatchObject({
      title: 'Chai Co winter campaign',
      status: 'NOT_STARTED',
      agreedFeePaise: 2_800_000,
      advancePct: 50,
      with: { kind: 'BRAND', name: 'Chhattisgarh Chai Co' },
      deliverableCounts: { total: 2, submitted: 0, approved: 0, published: 0 },
    });
    expect(won.collaboration.deliverables.map((d) => `${d.quantity} x ${d.title}`)).toEqual(['2 x Reel', '3 x Story']);
    expect(won.collaboration.usageRights).toMatchObject({
      startsOn: win.publishByOn,
      months: 3,
      status: 'STARTS_LATER',
    });

    const collabs = CollaborationList.parse((await c.get('/api/v1/me/collaborations')).body);
    expect(collabs.items.map((x) => x.id)).toEqual([won.collaboration.id]);
    const deals = DealList.parse((await c.get('/api/v1/me/deals?filter=won')).body);
    expect(deals.items.map((x) => x.id)).toEqual([deal.id]);
    expect(DealList.parse((await c.get('/api/v1/me/deals')).body).items).toEqual([]);

    // Today: the follow-up is gone; deliverable tasks and the active collaboration are there.
    today = TodayResponse.parse((await c.get('/api/v1/me/today')).body);
    const items = today.groups.flatMap((g) => g.items);
    expect(items.some((x) => x.kind === 'FOLLOW_UP')).toBe(false);
    expect(items.filter((x) => x.kind === 'DELIVERABLE').map((x) => x.dueOn)).toEqual([win.firstDueOn, win.firstDueOn]);
    expect(today.activeCollaborations).toEqual([
      {
        id: won.collaboration.id,
        title: 'Chai Co winter campaign',
        with: 'Chhattisgarh Chai Co',
        approved: 0,
        total: 2,
      },
    ]);

    // The deal history and the brand record tell the story.
    const history = DealDetail.parse((await c.get(`/api/v1/me/deals/${deal.id}`)).body)
      .activities.map((x) => x.kind)
      .reverse();
    expect(history).toEqual(['ENQUIRY_RECEIVED', 'PROPOSAL_SENT', 'FOLLOW_UP', 'STAGE_CHANGED', 'WON']);
    const brand = BrandDetail.parse((await c.get(`/api/v1/me/brands/${deal.brand.id}`)).body);
    expect(brand).toMatchObject({ relationship: 'ACTIVE', openDealCount: 0, collaborationCount: 1 });
    expect((await c.get(`/api/v1/me/brands/${deal.brand.id}/summary`)).body).toMatchObject({
      wonDealCount: 1,
      agreedFeesPaise: 2_800_000,
      paidPaise: 0,
      outstandingPaise: 0,
    });

    // 5. Winning created the 50% advance invoice as a draft (no number yet, nothing due).
    const adv0 = won.advanceInvoice as z.infer<typeof InvoiceDetail>;
    expect(adv0).toMatchObject({
      kind: 'ADVANCE',
      status: 'DRAFT',
      displayStatus: 'DRAFT',
      number: null,
      client: { brandId: deal.brand.id, name: 'Chhattisgarh Chai Co' },
      collaboration: { id: won.collaboration.id },
      description: 'Chai Co winter campaign: 50% advance',
      subtotalPaise: 1_400_000,
      gstType: 'NONE',
      totalPaise: 1_400_000,
      balancePaise: 1_400_000,
      dueDate: addCalendarDays(today.today, 15),
    });
    expect(won.collaboration.money).toEqual({
      invoicedPaise: 1_400_000,
      receivedPaise: 0,
      balancePaise: 0,
      uninvoicedPaise: 1_400_000,
    });
    expect(today.money).toEqual({
      receivedThisMonthPaise: 0,
      outstandingPaise: 0,
      overduePaise: 0,
      wonNotInvoicedPaise: 1_400_000,
    });

    // Payment details (for the invoice and the reminder): UPI and PAN.
    const pd = await c.put('/api/v1/me/payment-details', {
      upiId: 'chai.creator@okaxis',
      pan: 'abcde1234f',
      payWithinDays: 15,
    });
    expect(pd.status).toBe(200);
    expect(pd.body).toMatchObject({ upiId: 'chai.creator@okaxis', pan: 'ABCDE1234F', hasPaymentMethod: true });

    // 6. Issue the advance (double-clicked; one number).
    const ikey = randomUUID();
    const [i1, i2] = await Promise.all([
      c.post(`/api/v1/me/invoices/${adv0.id}/issue`, { version: adv0.version }).set('Idempotency-Key', ikey),
      c.post(`/api/v1/me/invoices/${adv0.id}/issue`, { version: adv0.version }).set('Idempotency-Key', ikey),
    ]);
    expect([i1.status, i2.status]).toEqual([200, 200]);
    expect(i2.body).toEqual(i1.body);
    let advance = InvoiceDetail.parse(i1.body);
    const fy = indianFy(advance.issueDate as string);
    expect(advance).toMatchObject({ status: 'ISSUED', displayStatus: 'DUE', number: invoiceNumber('INV-', fy, 1) });
    // Amounts are frozen once issued.
    const locked = await c.patch(`/api/v1/me/invoices/${advance.id}`, {
      version: advance.version,
      lines: [{ description: 'x', quantity: 1, unitPricePaise: 1 }],
    });
    expect(locked.status).toBe(422);
    expect(locked.body.error.code).toBe('INVOICE_LOCKED');
    // The reminder the creator copies; Grovyn never sends it to the brand.
    const rt = await c.get(`/api/v1/me/invoices/${advance.id}/reminder-text`);
    expect(rt.status).toBe(200);
    expect(rt.body.text).toContain(`invoice ${advance.number} for ₹14,000`);
    expect(rt.body.upiLink).toContain('am=14000.00');

    // 7. Partial payment (double-submitted; recorded once).
    const pkey = randomUUID();
    const part = { amountPaise: 1_000_000, method: 'UPI', reference: 'UTR123' };
    const [p1, p2] = await Promise.all([
      c.post(`/api/v1/me/invoices/${advance.id}/payments`, part).set('Idempotency-Key', pkey),
      c.post(`/api/v1/me/invoices/${advance.id}/payments`, part).set('Idempotency-Key', pkey),
    ]);
    expect([p1.status, p2.status]).toEqual([201, 201]);
    expect(p2.body).toEqual(p1.body);
    advance = PaymentCreateResponse.parse(p1.body).invoice;
    expect(advance).toMatchObject({
      status: 'PARTIALLY_PAID',
      displayStatus: 'PART_PAID',
      receivedPaise: 1_000_000,
      balancePaise: 400_000,
    });
    expect(advance.payments).toHaveLength(1);
    today = TodayResponse.parse((await c.get('/api/v1/me/today?range=all')).body);
    expect(today.money).toEqual({
      receivedThisMonthPaise: 1_000_000,
      outstandingPaise: 400_000,
      overduePaise: 0,
      wonNotInvoicedPaise: 1_400_000,
    });
    expect(today.groups.flatMap((g) => g.items).find((x) => x.kind === 'PAYMENT')).toMatchObject({
      source: { type: 'INVOICE', id: advance.id },
      dueOn: advance.dueDate,
    });

    // The work is done: Today asks for the balance invoice.
    const collab0 = CollaborationDetail.parse((await c.get(`/api/v1/me/collaborations/${won.collaboration.id}`)).body);
    const done = await c.post(`/api/v1/me/collaborations/${collab0.id}/status`, {
      version: collab0.version,
      status: 'COMPLETED',
    });
    expect(done.status).toBe(200);
    today = TodayResponse.parse((await c.get('/api/v1/me/today?range=all')).body);
    expect(today.groups.flatMap((g) => g.items).find((x) => x.kind === 'INVOICE')).toMatchObject({
      title: 'Invoice Chai Co winter campaign',
      source: { type: 'COLLABORATION', id: collab0.id },
    });

    // 8. Balance invoice, created and issued in one request: the next number.
    const bal = await c
      .post('/api/v1/me/invoices', {
        brandId: deal.brand.id,
        collaborationId: collab0.id,
        kind: 'BALANCE',
        lines: [{ description: 'Chai Co winter campaign: balance', quantity: 1, unitPricePaise: 1_400_000 }],
      })
      .set('Idempotency-Key', randomUUID());
    expect(bal.status).toBe(201);
    let balance = InvoiceDetail.parse(bal.body);
    expect(balance).toMatchObject({ status: 'ISSUED', number: invoiceNumber('INV-', fy, 2), totalPaise: 1_400_000 });
    today = TodayResponse.parse((await c.get('/api/v1/me/today?range=all')).body);
    expect(today.groups.flatMap((g) => g.items).some((x) => x.kind === 'INVOICE')).toBe(false);

    // Paying more than the balance is refused with the balance.
    const over = await c
      .post(`/api/v1/me/invoices/${balance.id}/payments`, { amountPaise: 1_400_001 })
      .set('Idempotency-Key', randomUUID());
    expect(over.status).toBe(422);
    expect(over.body.error).toMatchObject({ code: 'PAYMENT_EXCEEDS_BALANCE', details: { balancePaise: 1_400_000 } });

    // 9. Full payment of both.
    for (const [inv, amount] of [
      [advance, 400_000],
      [balance, 1_400_000],
    ] as const) {
      const r = await c
        .post(`/api/v1/me/invoices/${inv.id}/payments`, { amountPaise: amount, method: 'BANK_TRANSFER' })
        .set('Idempotency-Key', randomUUID());
      expect(r.status).toBe(201);
      expect(PaymentCreateResponse.parse(r.body).invoice).toMatchObject({
        status: 'PAID',
        displayStatus: 'PAID',
        balancePaise: 0,
      });
    }
    balance = InvoiceDetail.parse((await c.get(`/api/v1/me/invoices/${balance.id}`)).body);
    expect(balance.receivedPaise).toBe(1_400_000);

    // 10. The money summary matches.
    const sum = MoneySummary.parse((await c.get('/api/v1/me/money/summary?groupBy=brand')).body);
    expect(sum.kpis).toEqual({
      receivedThisMonthPaise: 2_800_000,
      outstandingPaise: 0,
      overduePaise: 0,
      wonNotInvoicedPaise: 0,
      barterReceivedPaise: 0,
    });
    expect(sum.period).toEqual({
      invoiceCount: 2,
      invoicedPaise: 2_800_000,
      gstPaise: 0,
      receivedPaise: 2_800_000,
      tdsDeductedPaise: 0,
      expensesPaise: 0,
    });
    expect(sum.groups).toEqual([
      {
        key: `brand:${deal.brand.id}`,
        label: 'Chhattisgarh Chai Co',
        count: 2,
        invoicedPaise: 2_800_000,
        receivedPaise: 2_800_000,
        balancePaise: 0,
      },
    ]);
    const byStatus = MoneySummary.parse((await c.get('/api/v1/me/money/summary?groupBy=status')).body);
    expect(byStatus.groups.map((g) => [g.key, g.count])).toEqual([['PAID', 2]]);
    expect((await c.get(`/api/v1/me/brands/${deal.brand.id}/summary`)).body).toMatchObject({
      paidPaise: 2_800_000,
      outstandingPaise: 0,
    });
    const collab = CollaborationDetail.parse((await c.get(`/api/v1/me/collaborations/${collab0.id}`)).body);
    expect(collab.money).toEqual({
      invoicedPaise: 2_800_000,
      receivedPaise: 2_800_000,
      balancePaise: 0,
      uninvoicedPaise: 0,
    });
    today = TodayResponse.parse((await c.get('/api/v1/me/today?range=all')).body);
    expect(today.money).toEqual({
      receivedThisMonthPaise: 2_800_000,
      outstandingPaise: 0,
      overduePaise: 0,
      wonNotInvoicedPaise: 0,
    });
    expect(today.groups.flatMap((g) => g.items).some((x) => x.kind === 'PAYMENT' || x.kind === 'INVOICE')).toBe(false);
  });
});
