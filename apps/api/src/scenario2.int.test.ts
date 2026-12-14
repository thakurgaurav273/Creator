import {
  addCalendarDays,
  BrandDetail,
  CollaborationList,
  DealDetail,
  DealDto,
  DealList,
  DealWinResponse,
  TodayResponse,
} from '@grovyn/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { claimedCreator, createTestApp, staffMember, type TestApp } from '../test/app';
import { createTestDatabase, type TestDatabase } from '../test/db';

// BUILD_SPEC §12 scenario 2, the P4 part: log enquiry → stages → win → collaboration with deliverables.
// The money part (advance invoice → payments → summary) is added in P5.

let t: TestDatabase;
let a: TestApp;

beforeAll(async () => {
  t = await createTestDatabase();
  a = await createTestApp(t);
});
afterAll(async () => t?.drop());

describe('scenario 2 (up to collaboration): log enquiry → stages → win → collaboration', () => {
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
    });
  });
});
