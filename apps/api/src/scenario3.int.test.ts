import {
  CollabRequestDto,
  ConnectionRequestDto,
  CreatorCardPage,
  DiscoverPage,
  TodayResponse,
} from '@grovyn/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { browser, createTestApp, publishedCreator, staffMember, type TestApp } from '../test/app';
import { createTestDatabase, type TestDatabase } from '../test/db';

// BUILD_SPEC §12 scenario 3 (the P6 gate): connection request → accept → collaboration request → decline; a block
// removes the connection and hides the two creators from each other. Plus the gate's second half: the directory
// finds them in English, Devanagari and Hinglish.

let t: TestDatabase;
let a: TestApp;

beforeAll(async () => {
  t = await createTestDatabase();
  a = await createTestApp(t);
});
afterAll(async () => t?.drop());

describe('scenario 3: connect → accept → collab request → decline → block', () => {
  it('runs end to end', async () => {
    const staff = (await staffMember(a, ['REVIEWER'])).client;
    const isha = await publishedCreator(a, staff, {
      name: 'Isha Cooks',
      handle: '@isha.cooks',
      patch: {
        city: 'Raipur',
        districtSlug: 'raipur',
        stateGstCode: '22',
        countryCode: 'IN',
        primaryCategory: 'food-and-culinary',
        headline: 'Chhattisgarhi home food',
      },
    });
    const neel = await publishedCreator(a, staff, {
      name: 'Neel In Bastar',
      handle: '@neel.bastar',
      patch: {
        city: 'Jagdalpur',
        districtSlug: 'bastar',
        stateGstCode: '22',
        countryCode: 'IN',
        primaryCategory: 'travel-and-tourism',
        headline: 'Waterfalls and villages of Bastar',
      },
    });
    const visitor = await browser(a.app);
    const find = async (q: string) =>
      CreatorCardPage.parse((await visitor.get(`/api/v1/public/creators?q=${encodeURIComponent(q)}`)).body).items.map(
        (c) => c.slug
      );

    // 0. The directory finds them in English, Devanagari and Hinglish.
    expect(await find('Raipur')).toEqual([isha.slug]);
    expect(await find('रायपुर')).toEqual([isha.slug]);
    expect(await find('khaana raipur')).toEqual([isha.slug]);
    expect(await find('बस्तर')).toEqual([neel.slug]);
    expect(await find('safar')).toEqual([neel.slug]);
    expect(await find('यात्रा')).toEqual([neel.slug]);
    expect(await find('jagdalpur')).toEqual([neel.slug]);

    // 1. Isha finds Neel in Discover and asks to connect.
    const disc = DiscoverPage.parse((await isha.client.get('/api/v1/me/network/discover?q=bastar')).body);
    expect(disc.items).toEqual([
      expect.objectContaining({
        slug: neel.slug,
        relationship: 'NONE',
        allows: { connections: true, collabRequests: true },
      }),
    ]);
    const sent = await isha.client.post('/api/v1/me/connection-requests', {
      creatorId: disc.items[0]?.id,
      note: 'Would love to cook in Bastar with you',
    });
    expect(sent.status).toBe(201);
    const request = ConnectionRequestDto.parse(sent.body);

    // 2. Neel sees it in "New for you" and accepts.
    let today = TodayResponse.parse((await neel.client.get('/api/v1/me/today')).body);
    expect(today.groups.find((g) => g.bucket === 'NEW_FOR_YOU')?.items.map((i) => i.kind)).toEqual(['CONNECTION']);
    const incoming = (await neel.client.get('/api/v1/me/connection-requests?direction=incoming')).body;
    expect(incoming.items).toEqual([
      expect.objectContaining({
        id: request.id,
        note: 'Would love to cook in Bastar with you',
        person: expect.objectContaining({ slug: isha.slug }),
      }),
    ]);
    const accepted = await neel.client.post(`/api/v1/me/connection-requests/${request.id}/accept`);
    expect(accepted.body).toMatchObject({ status: 'ACCEPTED' });
    today = TodayResponse.parse((await neel.client.get('/api/v1/me/today')).body);
    expect(today.groups.find((g) => g.bucket === 'NEW_FOR_YOU')).toBeUndefined();
    expect(today.network).toEqual({ connections: 1, requestsToAnswer: 0, saved: 0 });
    expect(
      DiscoverPage.parse((await isha.client.get('/api/v1/me/network/discover?q=bastar')).body).items[0]?.relationship
    ).toBe('CONNECTED');

    // 3. Isha sends a collaboration request; Neel declines it.
    const creq = CollabRequestDto.parse(
      (
        await isha.client.post('/api/v1/me/collab-requests', {
          creatorId: disc.items[0]?.id,
          kind: 'JOINT_SHOOT',
          idea: 'Cook a Bastar dish at Chitrakote falls',
          timing: 'January',
          budget: 'SPLIT_COSTS',
        })
      ).body
    );
    expect(creq).toMatchObject({ status: 'PENDING', kindLabel: 'Joint shoot', timing: 'January' });
    expect(TodayResponse.parse((await neel.client.get('/api/v1/me/today')).body).network.requestsToAnswer).toBe(1);
    const declined = CollabRequestDto.parse(
      (await neel.client.post(`/api/v1/me/collab-requests/${creq.id}/decline`)).body
    );
    expect(declined).toMatchObject({ status: 'DECLINED', statusLabel: 'Declined', collaborationId: null });
    const outgoing = (await isha.client.get('/api/v1/me/collab-requests?direction=outgoing')).body;
    expect(outgoing.items).toEqual([expect.objectContaining({ id: creq.id, status: 'DECLINED' })]);
    expect((await isha.client.post(`/api/v1/me/collab-requests/${creq.id}/withdraw`)).body.error.code).toBe(
      'INVALID_TRANSITION'
    );

    // 4. Neel blocks Isha: the connection is removed and they no longer see each other.
    expect((await neel.client.post('/api/v1/me/blocks', { slug: isha.slug })).status).toBe(200);
    expect((await neel.client.get('/api/v1/me/connections')).body.items).toEqual([]);
    expect((await isha.client.get('/api/v1/me/connections')).body.items).toEqual([]);
    const row = await a.db
      .selectFrom('connections')
      .select(['status', 'ended_at'])
      .where('id', '=', request.id)
      .executeTakeFirstOrThrow();
    expect(row.status).toBe('REMOVED');
    expect(row.ended_at).not.toBeNull();
    expect(DiscoverPage.parse((await isha.client.get('/api/v1/me/network/discover?q=bastar')).body).items).toEqual([]);
    expect(DiscoverPage.parse((await neel.client.get('/api/v1/me/network/discover?q=raipur')).body).items).toEqual([]);
    const refused = await isha.client.post('/api/v1/me/connection-requests', { slug: neel.slug });
    expect(refused.body.error.code).toBe('NOT_ALLOWED');
    expect(refused.body.error.message).not.toMatch(/block/i);
    expect(TodayResponse.parse((await neel.client.get('/api/v1/me/today')).body).network.connections).toBe(0);
    // Visitors who are not signed in still see both in the directory.
    expect((await find('chhattisgarh')).sort()).toEqual([isha.slug, neel.slug].sort());
  });
});
