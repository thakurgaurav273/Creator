import {
  addCalendarDays,
  BrandDetail,
  BrandDto,
  CollaborationDetail,
  DealDetail,
  DealDto,
  DealWinResponse,
  DeliverableDto,
  DeliverableStatusResponse,
  InboxAcceptResponse,
  InboxEnquiryList,
  PlanCalendar,
  PlanToPortfolioResponse,
  SetupChecklist,
  TaskDto,
  TodayResponse,
} from '@grovyn/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { browser, claimedCreator, createTestApp, staffMember, type Browser, type TestApp } from '../../../test/app';
import { createTestDatabase, type TestDatabase } from '../../../test/db';
import { encrypt } from '../../lib/crypto';

// P4 workspace core through HTTP: deals and their state machine, win (idempotent, one transaction), the routed
// enquiry inbox (contact only after accept), brands, collaborations and deliverables, tasks and Today, planner.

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
const today = async (c: Browser, range = 'all') => {
  const r = await c.get(`/api/v1/me/today?range=${range}`);
  expect(r.status).toBe(200);
  return TodayResponse.parse(r.body);
};
const allTasks = (d: Awaited<ReturnType<typeof today>>) =>
  d.groups.flatMap((g) => g.items.map((i) => ({ ...i, bucket: g.bucket })));
const deal = async (c: Browser, id: string) => DealDetail.parse((await c.get(`/api/v1/me/deals/${id}`)).body);
const countCollabs = async (dealId: string) =>
  Number(
    (
      await a.db
        .selectFrom('collaborations')
        .select(a.db.fn.countAll<string>().as('n'))
        .where('deal_id', '=', dealId)
        .executeTakeFirstOrThrow()
    ).n
  );

async function quickDeal(c: Browser, brandName = 'Chai Point', extra: Record<string, unknown> = {}) {
  const r = await c.post('/api/v1/me/deals/quick', {
    brandName,
    ask: '2 reels for Diwali',
    budgetPaise: 1_500_000,
    message: 'Hi!',
    ...extra,
  });
  expect(r.status).toBe(201);
  return DealDto.parse(r.body);
}

/** A brand enquiry routed to a creator (staff routing is P7; these are the rows it writes). */
async function routeEnquiry(creatorUserId: string, org = 'Sunrise Foods') {
  const db = t.migratorDb();
  const creatorRow = await db
    .selectFrom('creators')
    .select('id')
    .where('user_id', '=', creatorUserId)
    .executeTakeFirstOrThrow();
  const industry = await db.selectFrom('industries').select('id').limit(1).executeTakeFirst();
  const e = await db
    .insertInto('brand_enquiries')
    .values({
      submission_id: randomUUID(),
      org_name: org,
      contact_name: 'Asha Verma',
      email: `asha.${randomUUID().slice(0, 8)}@sunrise.example`,
      phone_encrypted: encrypt(a.deps.ring, '+919876543210'),
      website: 'https://sunrise.example',
      city: 'Raipur',
      industry_id: industry?.id ?? null,
      brief: 'Launch of our new masala range. Looking for 2 reels and stories.',
      status: 'QUALIFIED',
      routed_at: new Date(),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const r = await db
    .insertInto('brand_enquiry_creators')
    .values({ enquiry_id: e.id, creator_id: creatorRow.id })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { enquiryId: e.id, routingId: r.id };
}

describe('deals', () => {
  it('logs an enquiry: brand found-or-created, deal at Talking, activity, follow-up task on Today', async () => {
    const cr = await creator();
    const d1 = await quickDeal(cr.client, 'Chai Point');
    expect(d1).toMatchObject({
      stage: 'TALKING',
      source: 'INSTAGRAM_DM',
      valuePaise: 1_500_000,
      title: '2 reels for Diwali',
    });
    const d2 = await quickDeal(cr.client, '  chai point ');
    expect(d2.brand.id).toBe(d1.brand.id);
    const detail = await deal(cr.client, d1.id);
    expect(detail.activities.map((x) => x.kind)).toEqual(['ENQUIRY_RECEIVED']);
    const td = await today(cr.client);
    expect(td.isDayOne).toBe(false);
    const fu = allTasks(td).filter((x) => x.kind === 'FOLLOW_UP');
    expect(fu.map((x) => x.source?.id).sort()).toEqual([d1.id, d2.id].sort());
    expect(fu[0]?.dueOn).toBe(addCalendarDays(td.today, 3));
    expect(fu[0]?.bucket).toBe('NEXT_7_DAYS');
  });

  it('moves stages with activities, refuses stale versions, closes and reopens', async () => {
    const cr = await creator();
    const d = await quickDeal(cr.client);
    const moved = await cr.client.post(`/api/v1/me/deals/${d.id}/stage`, { version: d.version, stage: 'NEGOTIATING' });
    expect(moved.status).toBe(200);
    const stale = await cr.client.post(`/api/v1/me/deals/${d.id}/stage`, { version: d.version, stage: 'PITCHED' });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toMatchObject({
      code: 'VERSION_CONFLICT',
      details: { currentVersion: moved.body.version },
    });
    const lost = await cr.client.post(`/api/v1/me/deals/${d.id}/lose`, {
      version: moved.body.version,
      reason: 'BUDGET_TOO_LOW',
    });
    expect(lost.status).toBe(200);
    expect(lost.body).toMatchObject({ stage: 'LOST', lostReason: 'BUDGET_TOO_LOW', nextFollowUpOn: null });
    expect(allTasks(await today(cr.client)).some((x) => x.source?.id === d.id)).toBe(false);
    const closed = await cr.client.post(`/api/v1/me/deals/${d.id}/stage`, {
      version: lost.body.version,
      stage: 'TALKING',
    });
    expect(closed.status).toBe(422);
    expect(closed.body.error.code).toBe('DEAL_CLOSED');
    const reopened = await cr.client.post(`/api/v1/me/deals/${d.id}/reopen`, {
      version: lost.body.version,
      stage: 'PITCHED',
    });
    expect(reopened.status).toBe(200);
    expect(reopened.body).toMatchObject({ stage: 'PITCHED', lostReason: null, lostAt: null });
    const kinds = (await deal(cr.client, d.id)).activities.map((x) => x.kind).reverse();
    expect(kinds).toEqual(['ENQUIRY_RECEIVED', 'STAGE_CHANGED', 'LOST', 'REOPENED']);
  });

  it('logging a conversation moves Lead→Pitched and "They replied"→Talking; follow-up done reschedules', async () => {
    const cr = await creator();
    const created = await cr.client.post('/api/v1/me/deals', { brandName: 'Raipur Sweets' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ stage: 'LEAD', title: 'Raipur Sweets', source: 'OWN_PITCH' });
    const id = created.body.id as string;
    const logged = await cr.client.post(`/api/v1/me/deals/${id}/activities`, {
      kind: 'MESSAGE',
      body: 'Sent my rate card',
    });
    expect(logged.status).toBe(201);
    expect(logged.body.stage).toBe('PITCHED');
    const replied = await cr.client.post(`/api/v1/me/deals/${id}/activities`, {
      kind: 'THEY_REPLIED',
      body: 'They want a call',
      nextFollowUpOn: null,
    });
    expect(replied.body).toMatchObject({ stage: 'TALKING', nextFollowUpOn: null });
    const done = await cr.client.post(`/api/v1/me/deals/${id}/follow-up-done`, {
      version: replied.body.version,
      days: 5,
    });
    expect(done.status).toBe(200);
    const td = await today(cr.client);
    expect(done.body.nextFollowUpOn).toBe(addCalendarDays(td.today, 5));
    const pipe = await cr.client.get('/api/v1/me/deals/pipeline');
    expect(pipe.body.stages.find((s: { stage: string }) => s.stage === 'TALKING').count).toBe(1);
  });

  it('wins once: one collaboration with parsed deliverables, rights, barter; replay is identical', async () => {
    const cr = await creator();
    const d = await quickDeal(cr.client, 'Masala Co');
    const key = randomUUID();
    const body = {
      version: d.version,
      agreedFeePaise: 2_500_000,
      deliverables: '2 x Reel\nStory set',
      firstDueOn: '2027-01-10',
      publishByOn: '2027-01-31',
      usageMonths: 3,
      barterItem: 'Gift hamper',
      barterValuePaise: 200_000,
    };
    const [r1, r2] = await Promise.all([
      cr.client.post(`/api/v1/me/deals/${d.id}/win`, body).set('Idempotency-Key', key),
      cr.client.post(`/api/v1/me/deals/${d.id}/win`, body).set('Idempotency-Key', key),
    ]);
    expect([r1.status, r2.status]).toEqual([201, 201]);
    expect(r2.body).toEqual(r1.body);
    const won = DealWinResponse.parse(r1.body);
    expect(won.deal).toMatchObject({
      stage: 'WON',
      valuePaise: 2_500_000,
      nextFollowUpOn: null,
      collaborationId: won.collaboration.id,
    });
    const c = won.collaboration;
    expect(c).toMatchObject({
      title: '2 reels for Diwali',
      status: 'NOT_STARTED',
      agreedFeePaise: 2_500_000,
      advancePct: 50,
      payWithinDays: 15,
    });
    expect(
      c.deliverables.map((x) => [x.title, x.quantity, x.dueOn, x.publishByOn, x.revisionLimit, x.platform])
    ).toEqual([
      ['Reel', 2, '2027-01-10', '2027-01-31', 1, 'INSTAGRAM'],
      ['Story set', 1, '2027-01-10', '2027-01-31', 1, 'INSTAGRAM'],
    ]);
    expect(c.usageRights).toMatchObject({
      startsOn: '2027-01-31',
      months: 3,
      endsOn: '2027-04-30',
      scopeText: 'Organic on their pages',
    });
    expect(c.barter).toEqual({
      item: 'Gift hamper',
      valuePaise: 200_000,
      received: false,
      receivedOn: null,
      helperText: 'Barter can count as income for tax. Check with your CA.',
    });
    expect(await countCollabs(d.id)).toBe(1);
    const reused = await cr.client
      .post(`/api/v1/me/deals/${d.id}/win`, { ...body, agreedFeePaise: 1 })
      .set('Idempotency-Key', key);
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
    const again = await cr.client
      .post(`/api/v1/me/deals/${d.id}/win`, { ...body, version: won.deal.version })
      .set('Idempotency-Key', randomUUID());
    expect(again.status).toBe(422);
    expect(again.body.error.code).toBe('DEAL_CLOSED');
    expect((await cr.client.post(`/api/v1/me/deals/${d.id}/win`, body)).status).toBe(400);
    const brand = BrandDetail.parse((await cr.client.get(`/api/v1/me/brands/${d.brand.id}`)).body);
    expect(brand.relationship).toBe('ACTIVE');
    expect(brand.collaborations).toHaveLength(1);
    expect((await deal(cr.client, d.id)).activities[0]?.kind).toBe('WON');
  });

  it('a double-click with two keys still makes one collaboration', async () => {
    const cr = await creator();
    const d = await quickDeal(cr.client, 'Double Click Ltd');
    const body = { version: d.version, agreedFeePaise: 500_000 };
    const rs = await Promise.all(
      [1, 2].map(() => cr.client.post(`/api/v1/me/deals/${d.id}/win`, body).set('Idempotency-Key', randomUUID()))
    );
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await countCollabs(d.id)).toBe(1);
  });

  it("another creator's deal, brand, collaboration and deliverable are 404", async () => {
    const owner = await creator();
    const other = await creator();
    const d = await quickDeal(owner.client, 'Private Brand');
    const won = DealWinResponse.parse(
      (
        await owner.client
          .post(`/api/v1/me/deals/${d.id}/win`, { version: d.version, agreedFeePaise: 100_000 })
          .set('Idempotency-Key', randomUUID())
      ).body
    );
    const delId = won.collaboration.deliverables[0]?.id as string;
    for (const path of [
      `/api/v1/me/deals/${d.id}`,
      `/api/v1/me/deals/${d.id}/activities`,
      `/api/v1/me/brands/${d.brand.id}`,
      `/api/v1/me/brands/${d.brand.id}/summary`,
      `/api/v1/me/collaborations/${won.collaboration.id}`,
      `/api/v1/me/collaborations/${won.collaboration.id}/deliverables`,
      '/api/v1/me/deals/not-a-uuid',
    ])
      expect((await other.client.get(path)).status, path).toBe(404);
    expect((await other.client.patch(`/api/v1/me/deals/${d.id}`, { version: 1, title: 'x' })).status).toBe(404);
    expect((await other.client.post(`/api/v1/me/deliverables/${delId}/status`, { status: 'SUBMITTED' })).status).toBe(
      404
    );
    expect((await other.client.delete(`/api/v1/me/brands/${d.brand.id}`)).status).toBe(404);
    const metric = { metric: 'Views', value: 1, recordedOn: '2026-12-01' };
    expect((await other.client.post(`/api/v1/me/collaborations/${won.collaboration.id}/metrics`, metric)).status).toBe(
      404
    );
    expect((await other.client.get('/api/v1/me/deals?filter=all')).body.items).toEqual([]);
    expect((await other.client.get('/api/v1/me/brands')).body.items).toEqual([]);
  });

  it('paginates deals with a cursor', async () => {
    const cr = await creator();
    for (const n of [1, 2, 3]) await quickDeal(cr.client, `Brand ${n}`);
    const p1 = await cr.client.get('/api/v1/me/deals?limit=2');
    expect(p1.body.items).toHaveLength(2);
    const p2 = await cr.client.get(`/api/v1/me/deals?limit=2&cursor=${p1.body.nextCursor}`);
    expect(p2.body.items).toHaveLength(1);
    expect(p2.body.nextCursor).toBeNull();
  });
});

describe('brands', () => {
  it('duplicate names are 409 with the id; a brand in use cannot be deleted; contacts keep one primary', async () => {
    const cr = await creator();
    const b = await cr.client.post('/api/v1/me/brands', { name: 'Nykaa', industry: 'Beauty', city: 'Mumbai' });
    expect(b.status).toBe(201);
    const brand = BrandDto.parse(b.body);
    const dup = await cr.client.post('/api/v1/me/brands', { name: 'NYKAA ' });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toMatchObject({ code: 'BRAND_EXISTS', details: { brandId: brand.id } });
    const c1 = await cr.client.post(`/api/v1/me/brands/${brand.id}/contacts`, {
      name: 'Riya',
      value: '+91 98765 00000',
      isPrimary: true,
    });
    const c2 = await cr.client.post(`/api/v1/me/brands/${brand.id}/contacts`, {
      name: 'Dev',
      channel: 'EMAIL',
      value: 'dev@nykaa.example',
      isPrimary: true,
    });
    expect([c1.status, c2.status]).toEqual([201, 201]);
    const contacts = (await cr.client.get(`/api/v1/me/brands/${brand.id}/contacts`)).body.items;
    expect(contacts.map((x: { name: string; isPrimary: boolean }) => [x.name, x.isPrimary])).toEqual([
      ['Dev', true],
      ['Riya', false],
    ]);
    const tagged = await cr.client.patch(`/api/v1/me/brands/${brand.id}`, {
      version: brand.version,
      tags: ['beauty', 'retainer'],
    });
    expect(tagged.status).toBe(200);
    expect(
      (await cr.client.patch(`/api/v1/me/brands/${brand.id}`, { version: brand.version, city: 'Pune' })).status
    ).toBe(409);
    const found = await cr.client.get('/api/v1/me/brands?q=beau');
    expect(found.body.items.map((x: { id: string }) => x.id)).toEqual([brand.id]);
    expect((await cr.client.post('/api/v1/me/deals', { brandId: brand.id, title: 'Lipstick launch' })).status).toBe(
      201
    );
    const del = await cr.client.delete(`/api/v1/me/brands/${brand.id}`);
    expect(del.status).toBe(422);
    expect(del.body.error.code).toBe('BRAND_IN_USE');
    const spare = await cr.client.post('/api/v1/me/brands', { name: 'Spare' });
    expect((await cr.client.delete(`/api/v1/me/brands/${spare.body.id}`)).status).toBe(204);
    expect((await cr.client.post('/api/v1/me/brands', { name: 'spare' })).status).toBe(201);
  });
});

describe('routed enquiry inbox', () => {
  it('hides contact until accepted; accept creates brand, contact and a Grovyn deal, once, audited', async () => {
    const cr = await creator();
    const { routingId, enquiryId } = await routeEnquiry(cr.userId);
    const before = InboxEnquiryList.parse((await cr.client.get('/api/v1/me/brand-enquiries')).body);
    expect(before.items).toHaveLength(1);
    expect(before.items[0]).toMatchObject({
      status: 'NEW',
      brand: 'Sunrise Foods',
      contact: null,
      dealId: null,
      city: 'Raipur',
    });
    expect(JSON.stringify(before)).not.toContain('asha');
    expect(JSON.stringify(before)).not.toContain('98765');
    const td = await today(cr.client, 'today');
    expect(td.groups.find((g) => g.bucket === 'NEW_FOR_YOU')?.items[0]?.source).toEqual({
      type: 'BRAND_ENQUIRY',
      id: routingId,
    });
    const key = randomUUID();
    const acc = await cr.client.post(`/api/v1/me/brand-enquiries/${routingId}/accept`).set('Idempotency-Key', key);
    expect(acc.status).toBe(200);
    const res = InboxAcceptResponse.parse(acc.body);
    expect(res.enquiry.contact).toMatchObject({
      name: 'Asha Verma',
      phone: '+919876543210',
      website: 'https://sunrise.example',
    });
    expect(res.deal).toMatchObject({ stage: 'TALKING', source: 'GROVYN_ENQUIRY', fromGrovynEnquiry: true });
    expect(res.deal.brand.name).toBe('Sunrise Foods');
    const replay = await cr.client.post(`/api/v1/me/brand-enquiries/${routingId}/accept`).set('Idempotency-Key', key);
    expect(replay.body).toEqual(acc.body);
    const twice = await cr.client
      .post(`/api/v1/me/brand-enquiries/${routingId}/accept`)
      .set('Idempotency-Key', randomUUID());
    expect(twice.status).toBe(422);
    expect((await cr.client.post(`/api/v1/me/brand-enquiries/${routingId}/decline`, {})).status).toBe(422);
    const brand = BrandDetail.parse((await cr.client.get(`/api/v1/me/brands/${res.deal.brand.id}`)).body);
    expect(brand.contacts[0]).toMatchObject({ name: 'Asha Verma', channel: 'EMAIL' });
    const kinds = (await deal(cr.client, res.deal.id)).activities.map((x) => x.kind).reverse();
    expect(kinds).toEqual(['ENQUIRY_RECEIVED', 'ENQUIRY_ACCEPTED']);
    const logged = await a.db
      .selectFrom('audit_log')
      .select('action')
      .where('action', '=', 'enquiry.accept')
      .where('subject_id', '=', enquiryId)
      .execute();
    expect(logged).toHaveLength(1);
    expect((await today(cr.client, 'today')).groups.find((g) => g.bucket === 'NEW_FOR_YOU')).toBeUndefined();
  });

  it('decline and report record the answer; a report reaches the safety queue', async () => {
    const cr = await creator();
    const one = await routeEnquiry(cr.userId, 'Spammy Ltd');
    const two = await routeEnquiry(cr.userId, 'Busy Brand');
    const rep = await cr.client.post(`/api/v1/me/brand-enquiries/${one.routingId}/report`, {
      reason: 'SPAM',
      details: 'Asked for money upfront',
    });
    expect(rep.status).toBe(200);
    expect(rep.body).toMatchObject({ status: 'REPORTED', contact: null });
    const report = await a.db
      .selectFrom('reports')
      .selectAll()
      .where('target_id', '=', one.enquiryId)
      .executeTakeFirstOrThrow();
    expect(report).toMatchObject({
      target_type: 'BRAND_ENQUIRY',
      reason: 'SPAM',
      status: 'OPEN',
      reporter_user_id: cr.userId,
    });
    const dec = await cr.client.post(`/api/v1/me/brand-enquiries/${two.routingId}/decline`, {
      reason: 'NOT_AVAILABLE_ON_DATES',
    });
    expect(dec.body).toMatchObject({ status: 'DECLINED', contact: null });
    const declined = await cr.client.get('/api/v1/me/brand-enquiries?status=DECLINED');
    expect(declined.body.items.map((x: { id: string }) => x.id)).toEqual([two.routingId]);
    const other = await creator();
    expect(
      (await other.client.post(`/api/v1/me/brand-enquiries/${two.routingId}/report`, { reason: 'SPAM' })).status
    ).toBe(404);
  });
});

describe('collaborations, deliverables and tasks', () => {
  async function wonCollab(c: Browser, deliverables = 'Reel') {
    const d = await quickDeal(c, `Collab ${randomUUID().slice(0, 6)}`);
    const r = await c
      .post(`/api/v1/me/deals/${d.id}/win`, {
        version: d.version,
        agreedFeePaise: 1_000_000,
        deliverables,
        firstDueOn: '2027-02-01',
        publishByOn: '2027-02-10',
      })
      .set('Idempotency-Key', randomUUID());
    expect(r.status).toBe(201);
    return DealWinResponse.parse(r.body).collaboration;
  }

  it('published needs the live link; status changes drive the collaboration and the tasks', async () => {
    const cr = await creator();
    const col = await wonCollab(cr.client);
    const del = col.deliverables[0] as { id: string };
    const tasksFor = async () => allTasks(await today(cr.client)).filter((x) => x.source?.id === del.id);
    expect(await tasksFor()).toMatchObject([{ kind: 'DELIVERABLE', dueOn: '2027-02-01' }]);
    const sub = await cr.client.post(`/api/v1/me/deliverables/${del.id}/status`, { status: 'SUBMITTED' });
    expect(DeliverableStatusResponse.parse(sub.body)).toMatchObject({
      collaborationStatus: 'IN_PRODUCTION',
      allPublished: false,
    });
    expect((await tasksFor()).map((x) => [x.kind, x.bucket])).toEqual([['WAITING', 'WAITING']]);
    const rev = await cr.client.post(`/api/v1/me/deliverables/${del.id}/revisions`, { note: 'Brighter thumbnail' });
    expect(DeliverableDto.parse(rev.body)).toMatchObject({
      status: 'CHANGES_REQUESTED',
      revisionsUsed: 1,
      overLimit: false,
    });
    await cr.client.post(`/api/v1/me/deliverables/${del.id}/status`, { status: 'SUBMITTED' });
    const rev2 = await cr.client.post(`/api/v1/me/deliverables/${del.id}/revisions`, { note: 'Shorter intro' });
    expect(rev2.body).toMatchObject({ revisionsUsed: 2, overLimit: true });
    expect((await tasksFor()).map((x) => x.kind)).toEqual(['REVISION']);
    await cr.client.post(`/api/v1/me/deliverables/${del.id}/status`, { status: 'APPROVED' });
    expect(await tasksFor()).toMatchObject([{ kind: 'PUBLISH', dueOn: '2027-02-10' }]);
    const noLink = await cr.client.post(`/api/v1/me/deliverables/${del.id}/status`, { status: 'PUBLISHED' });
    expect(noLink.status).toBe(422);
    expect(noLink.body.error.code).toBe('LIVE_URL_REQUIRED');
    const pub = await cr.client.post(`/api/v1/me/deliverables/${del.id}/status`, {
      status: 'PUBLISHED',
      liveUrl: 'https://instagram.com/reel/abc',
    });
    expect(pub.status).toBe(200);
    expect(pub.body).toMatchObject({
      allPublished: true,
      deliverable: { status: 'PUBLISHED', liveUrl: 'https://instagram.com/reel/abc' },
    });
    expect(pub.body.deliverable.publishedAt).not.toBeNull();
    expect(await tasksFor()).toEqual([]);
    expect((await cr.client.patch(`/api/v1/me/deliverables/${del.id}`, { liveUrl: null })).status).toBe(422);
  });

  it('rights, exclusivity, barter, terms and figures; completing records when', async () => {
    const cr = await creator();
    const col = await wonCollab(cr.client, '1 x Reel\n1 x Story');
    const td = await today(cr.client);
    const soon = addCalendarDays(td.today, 10);
    const ur = await cr.client.put(`/api/v1/me/collaborations/${col.id}/usage-rights`, {
      scopeText: 'Paid ads',
      startsOn: addCalendarDays(td.today, -20),
      months: 1,
      paidUsage: true,
    });
    expect(ur.status).toBe(200);
    expect(CollaborationDetail.parse(ur.body).usageRights?.status).toBe('ENDING_SOON');
    const ex = await cr.client.put(`/api/v1/me/collaborations/${col.id}/exclusivity`, {
      text: 'No other masala brands',
      endsOn: soon,
    });
    expect(CollaborationDetail.parse(ex.body).exclusivity).toMatchObject({ endsOn: soon, endingSoon: true });
    const tasks = allTasks(await today(cr.client));
    expect(
      tasks
        .filter((x) => x.source?.id === col.id)
        .map((x) => x.kind)
        .sort()
    ).toEqual(['EXCLUSIVITY_ENDING', 'RIGHTS_ENDING']);
    const backwards = { text: 'x', startsOn: '2027-02-01', endsOn: '2027-01-01' };
    expect((await cr.client.put(`/api/v1/me/collaborations/${col.id}/exclusivity`, backwards)).status).toBe(400);
    expect((await cr.client.delete(`/api/v1/me/collaborations/${col.id}/exclusivity`)).status).toBe(204);
    const bt = await cr.client.put(`/api/v1/me/collaborations/${col.id}/barter`, {
      item: 'Hamper',
      valuePaise: 50_000,
      received: true,
    });
    expect(bt.body.barter).toMatchObject({ item: 'Hamper', received: true, receivedOn: td.today });
    const terms = await cr.client.put(`/api/v1/me/collaborations/${col.id}/terms`, {
      version: bt.body.version,
      advancePct: 30,
      payWithinDays: 7,
    });
    expect(terms.body).toMatchObject({ advancePct: 30, payWithinDays: 7 });
    const m = await cr.client.post(`/api/v1/me/collaborations/${col.id}/metrics`, {
      metric: 'Views',
      value: 120_000,
      recordedOn: td.today,
      deliverableId: col.deliverables[0]?.id,
    });
    expect(m.status).toBe(201);
    expect(m.body).toMatchObject({ source: 'SELF_REPORTED', value: 120_000 });
    const foreign = { metric: 'Views', value: 1, recordedOn: td.today, deliverableId: randomUUID() };
    expect((await cr.client.post(`/api/v1/me/collaborations/${col.id}/metrics`, foreign)).status).toBe(400);
    expect((await cr.client.patch(`/api/v1/me/campaign-metrics/${m.body.id}`, { value: 130_000 })).body.value).toBe(
      130_000
    );
    const done = await cr.client.post(`/api/v1/me/collaborations/${col.id}/status`, {
      version: terms.body.version,
      status: 'COMPLETED',
    });
    expect(done.status).toBe(200);
    expect(done.body.completedAt).not.toBeNull();
    expect(
      (
        await cr.client.post(`/api/v1/me/collaborations/${col.id}/status`, {
          version: done.body.version,
          status: 'COMPLETED',
        })
      ).status
    ).toBe(422);
    const doneList = await cr.client.get('/api/v1/me/collaborations?filter=done');
    expect(doneList.body.items.map((x: { id: string }) => x.id)).toEqual([col.id]);
  });

  it('manual tasks; automatic tasks cannot be edited and come back when their source changes', async () => {
    const cr = await creator();
    const td0 = await today(cr.client);
    const mt = await cr.client.post('/api/v1/me/tasks', { title: 'Buy a ring light' });
    expect(TaskDto.parse(mt.body)).toMatchObject({ kind: 'MANUAL', isAuto: false, status: 'OPEN' });
    expect(allTasks(await today(cr.client)).find((x) => x.id === mt.body.id)?.bucket).toBe('NO_DATE');
    expect((await cr.client.post(`/api/v1/me/tasks/${mt.body.id}/snooze`, { until: td0.today })).status).toBe(400);
    const sn = await cr.client.post(`/api/v1/me/tasks/${mt.body.id}/snooze`, { until: addCalendarDays(td0.today, 2) });
    expect(sn.body.status).toBe('SNOOZED');
    expect(allTasks(await today(cr.client)).some((x) => x.id === mt.body.id)).toBe(false);
    expect((await cr.client.post(`/api/v1/me/tasks/${mt.body.id}/complete`)).body.status).toBe('DONE');
    expect((await cr.client.post(`/api/v1/me/tasks/${mt.body.id}/complete`)).status).toBe(422);
    expect((await cr.client.post(`/api/v1/me/tasks/${mt.body.id}/reopen`)).body.status).toBe('OPEN');

    const d = await quickDeal(cr.client, 'Follow Up Inc');
    const auto = allTasks(await today(cr.client)).find((x) => x.source?.id === d.id);
    expect(auto?.isAuto).toBe(true);
    expect((await cr.client.patch(`/api/v1/me/tasks/${auto?.id}`, { title: 'x' })).status).toBe(422);
    expect((await cr.client.delete(`/api/v1/me/tasks/${auto?.id}`)).status).toBe(422);
    expect((await cr.client.post(`/api/v1/me/tasks/${auto?.id}/dismiss`)).body.status).toBe('DISMISSED');
    expect(allTasks(await today(cr.client)).some((x) => x.source?.id === d.id)).toBe(false);
    const cur = await deal(cr.client, d.id);
    const moved = await cr.client.patch(`/api/v1/me/deals/${d.id}`, {
      version: cur.version,
      nextFollowUpOn: addCalendarDays(td0.today, 1),
    });
    expect(moved.status).toBe(200);
    const back = allTasks(await today(cr.client)).find((x) => x.source?.id === d.id);
    expect(back).toMatchObject({ id: auto?.id, status: 'OPEN', dueOn: addCalendarDays(td0.today, 1) });
  });

  it('the hourly sync job keeps automatic tasks in step', async () => {
    const cr = await creator();
    const d = await quickDeal(cr.client, 'Job Brand');
    await t.migratorDb().deleteFrom('tasks').where('source_id', '=', d.id).execute();
    await t
      .migratorDb()
      .insertInto('jobs')
      .values({ type: 'tasks.sync', run_at: new Date(Date.now() - 1000), max_attempts: 3 })
      .execute();
    await a.drain();
    const row = await a.db
      .selectFrom('tasks')
      .select(['kind', 'status'])
      .where('source_id', '=', d.id)
      .executeTakeFirst();
    expect(row).toEqual({ kind: 'FOLLOW_UP', status: 'OPEN' });
  });
});

describe('planner, setup checklist and setup call', () => {
  it('plans content, shows deliverable dates in the calendar, and turns a post into portfolio work once', async () => {
    const cr = await creator();
    const d = await quickDeal(cr.client, 'Planner Brand');
    const won = DealWinResponse.parse(
      (
        await cr.client
          .post(`/api/v1/me/deals/${d.id}/win`, {
            version: d.version,
            agreedFeePaise: 300_000,
            firstDueOn: '2027-03-05',
          })
          .set('Idempotency-Key', randomUUID())
      ).body
    );
    const p = await cr.client.post('/api/v1/me/content-plan', {
      title: 'Diwali reel',
      plannedOn: '2027-03-04',
      collaborationId: won.collaboration.id,
      referenceUrl: 'https://instagram.com/reel/xyz',
    });
    expect(p.status).toBe(201);
    expect(p.body.collaboration).toEqual({ id: won.collaboration.id, title: won.collaboration.title });
    const cal = PlanCalendar.parse(
      (await cr.client.get('/api/v1/me/content-plan/calendar?from=2027-03-01&to=2027-03-31')).body
    );
    expect(cal.events.map((e) => [e.type, e.date])).toEqual([
      ['CONTENT', '2027-03-04'],
      ['DELIVERABLE_DUE', '2027-03-05'],
    ]);
    expect((await cr.client.get('/api/v1/me/content-plan/calendar?from=2027-01-01&to=2027-12-31')).status).toBe(400);
    expect(
      (await cr.client.post('/api/v1/me/content-plan', { title: 'x', collaborationId: randomUUID() })).status
    ).toBe(400);
    const tp = await cr.client.post(`/api/v1/me/content-plan/${p.body.id}/to-portfolio`, {});
    expect(tp.status).toBe(201);
    const res = PlanToPortfolioResponse.parse(tp.body);
    expect(res.item).toMatchObject({ stage: 'PUBLISHED', portfolioItemId: res.portfolioItem.id });
    expect(res.portfolioItem).toMatchObject({
      title: 'Diwali reel',
      kind: 'REEL',
      url: 'https://instagram.com/reel/xyz',
      brandName: 'Planner Brand',
    });
    const linked = await a.db
      .selectFrom('portfolio_items')
      .select('collaboration_id')
      .where('id', '=', res.portfolioItem.id)
      .executeTakeFirstOrThrow();
    expect(linked.collaboration_id).toBe(won.collaboration.id);
    expect((await cr.client.post(`/api/v1/me/content-plan/${p.body.id}/to-portfolio`, {})).status).toBe(422);
    const idea = await cr.client.post('/api/v1/me/content-plan', { title: 'Idea' });
    expect((await cr.client.post(`/api/v1/me/content-plan/${idea.body.id}/to-portfolio`, {})).status).toBe(400);
    expect((await cr.client.patch(`/api/v1/me/content-plan/${idea.body.id}`, { version: 99, title: 'y' })).status).toBe(
      409
    );
  });

  it('setup checklist reflects real data; a second call request returns the open one', async () => {
    const cr = await creator();
    let s = SetupChecklist.parse((await cr.client.get('/api/v1/me/setup-checklist')).body);
    expect(s).toMatchObject({ total: 5, doneCount: 0, hidden: false });
    await cr.client.post('/api/v1/me/brands', { name: 'First Brand' });
    expect((await cr.client.post('/api/v1/me/setup-checklist/shared')).status).toBe(204);
    const call = await cr.client.post('/api/v1/me/setup-call', { phone: '98765 43210', time: 'MORNING' });
    expect(call.status).toBe(201);
    const again = await cr.client.post('/api/v1/me/setup-call', { phone: '98765 43210' });
    expect(again.status).toBe(200);
    expect(again.body.id).toBe(call.body.id);
    expect((await cr.client.post('/api/v1/me/setup-call', { phone: '12' })).status).toBe(400);
    const stored = await a.db
      .selectFrom('setup_call_requests')
      .select('phone_encrypted')
      .where('id', '=', call.body.id)
      .executeTakeFirstOrThrow();
    expect(stored.phone_encrypted).not.toContain('98765');
    s = SetupChecklist.parse((await cr.client.get('/api/v1/me/setup-checklist')).body);
    expect(
      s.items
        .filter((i) => i.done)
        .map((i) => i.key)
        .sort()
    ).toEqual(['FIRST_BRAND_OR_DEAL', 'SETUP_CALL', 'SHARE_LINK']);
    await cr.client.post('/api/v1/me/setup-checklist/hide');
    expect((await cr.client.get('/api/v1/me/setup-checklist')).body.hidden).toBe(true);
  });

  it('workspace endpoints need a creator session', async () => {
    const anon = await browser(a.app);
    for (const path of [
      '/api/v1/me/today',
      '/api/v1/me/deals',
      '/api/v1/me/brands',
      '/api/v1/me/brand-enquiries',
      '/api/v1/me/content-plan',
    ])
      expect((await anon.get(path)).status, path).toBe(401);
  });
});
