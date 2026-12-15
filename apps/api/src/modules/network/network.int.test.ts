import {
  CollabRequestDto,
  ConnectionRequestDto,
  CreatorCardPage,
  DirectoryFacets,
  DiscoverPage,
  SearchSuggestions,
  TodayResponse,
} from '@grovyn/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  browser,
  claimedCreator,
  createTestApp,
  publishedCreator,
  staffMember,
  type Browser,
  type TestApp,
} from '../../../test/app';
import { createTestDatabase, type TestDatabase } from '../../../test/db';
import { refreshSearch } from './search-index';

// P6 network and directory (BUILD_SPEC §3J, §3N, §5 Network; ADR-016): search in three scripts, filters, facets,
// suggestions, featured, connections, limits, cooldown, blocks, collaboration requests, reports and data leaks.

let t: TestDatabase;
let a: TestApp;
let staff: Browser;
type Creator = Awaited<ReturnType<typeof publishedCreator>>;
let aarohi: Creator;
let lata: Creator;
let hidden: Creator;
let anon: Browser;

const cards = async (q: string) =>
  CreatorCardPage.parse((await anon.get(`/api/v1/public/creators?${q}`)).body).items.map((c) => c.slug);

beforeAll(async () => {
  t = await createTestDatabase();
  a = await createTestApp(t);
  staff = (await staffMember(a, ['ADMIN', 'REVIEWER'])).client;
  aarohi = await publishedCreator(a, staff, {
    name: 'Aarohi Cooks',
    handle: '@aarohi.cooks',
    patch: {
      city: 'Raipur',
      districtSlug: 'raipur',
      stateGstCode: '22',
      countryCode: 'IN',
      primaryCategory: 'food-and-culinary',
      languages: ['hi', 'en'],
      availability: 'OPEN',
    },
  });
  lata = await publishedCreator(a, staff, {
    name: 'Lata Sings',
    handle: '@lata.sings',
    patch: {
      city: 'Jagdalpur',
      districtSlug: 'bastar',
      stateGstCode: '22',
      countryCode: 'IN',
      primaryCategory: 'music',
      languages: ['hne'],
      availability: 'LIMITED',
      headline: 'Folk songs from Bastar',
    },
  });
  hidden = await publishedCreator(a, staff, {
    name: 'Neel Unlisted',
    patch: {
      city: 'Raipur',
      primaryCategory: 'food-and-culinary',
      visibility: { directoryListed: false, allowConnections: false, allowCollabRequests: false },
    },
  });
  anon = await browser(a.app);
}, 120_000);
afterAll(async () => t?.drop());

describe('directory search', () => {
  it('finds creators in English, Devanagari and Hinglish', async () => {
    expect(await cards('q=raipur')).toEqual([aarohi.slug]);
    expect(await cards('q=' + encodeURIComponent('रायपुर'))).toEqual([aarohi.slug]);
    expect(await cards('q=khaana')).toEqual([aarohi.slug]);
    expect(await cards('q=' + encodeURIComponent('खाना'))).toEqual([aarohi.slug]);
    expect(await cards('q=sangeet')).toEqual([lata.slug]);
    expect(await cards('q=' + encodeURIComponent('संगीत'))).toEqual([lata.slug]);
    expect(await cards('q=' + encodeURIComponent('बस्तर'))).toEqual([lata.slug]);
    expect(await cards('q=chattisgarh').then((s) => s.sort())).toEqual([aarohi.slug, lata.slug].sort());
    expect(await cards('q=aarohi.cooks')).toEqual([aarohi.slug]);
    expect(await cards('q=' + encodeURIComponent('हिन्दी'))).toEqual([aarohi.slug]);
    expect(await cards('q=khana+bastar')).toEqual([]);
  });

  it('keeps the index current when a profile changes', async () => {
    const p = (await lata.client.get('/api/v1/me/profile')).body;
    await lata.client.patch('/api/v1/me/profile', {
      version: p.version,
      headline: 'Folk songs and street food from Bastar',
    });
    expect(await cards('q=street+food')).toEqual([lata.slug]);
    expect(await refreshSearch(a.db)).toBe(0);
  });

  it('hides creators not listed in the directory, but their profile stays public', async () => {
    expect(await cards('q=neel')).toEqual([]);
    expect(await cards('limit=50').then((s) => s.includes(hidden.slug))).toBe(false);
    expect((await anon.get(`/api/v1/public/creators/${hidden.slug}`)).status).toBe(200);
  });

  it('filters and counts facets (each facet without its own filter)', async () => {
    expect(await cards('cat=food-and-culinary')).toEqual([aarohi.slug]);
    expect(await cards('district=bastar')).toEqual([lata.slug]);
    expect(await cards('state=22&lang=hne')).toEqual([lata.slug]);
    expect(await cards('avail=LIMITED')).toEqual([lata.slug]);
    expect(await cards('city=RAIPUR')).toEqual([aarohi.slug]);
    expect(await cards('plat=instagram').then((s) => s.length)).toBe(2);
    // Several values in one filter (joined with |) match any of them; filters still combine with AND.
    expect((await cards('cat=food-and-culinary%7Cmusic')).sort()).toEqual([aarohi.slug, lata.slug].sort());
    expect(await cards('cat=food-and-culinary%7Cmusic&district=bastar')).toEqual([lata.slug]);
    expect((await cards('avail=LIMITED%7COPEN')).length).toBeGreaterThanOrEqual(2);
    expect((await anon.get('/api/v1/public/creators?avail=OPEN%7CNOPE')).status).toBe(400);
    const f = DirectoryFacets.parse((await anon.get('/api/v1/public/facets?cat=music')).body);
    expect(f.total).toBe(1);
    expect(f.categories).toEqual(
      expect.arrayContaining([
        { value: 'music', label: 'Music', count: 1 },
        { value: 'food-and-culinary', label: 'Food and Culinary', count: 1 },
      ])
    );
    expect(f.districts).toEqual([{ value: 'bastar', label: 'Bastar', count: 1 }]);
    expect(f.availability).toEqual([{ value: 'LIMITED', label: 'Limited availability', count: 1 }]);
    expect(f.languages.map((l) => l.value)).toEqual(['hne']);
    expect((await anon.get('/api/v1/public/creators?rmin=-1')).status).toBe(400);
  });

  it('sorts and pages with a cursor', async () => {
    const first = CreatorCardPage.parse((await anon.get('/api/v1/public/creators?sort=name&limit=1')).body);
    expect(first.items.map((c) => c.displayName)).toEqual(['Aarohi Cooks']);
    const next = CreatorCardPage.parse(
      (await anon.get(`/api/v1/public/creators?sort=name&limit=1&cursor=${first.nextCursor}`)).body
    );
    expect(next.items.map((c) => c.displayName)).toEqual(['Lata Sings']);
    expect(next.nextCursor).toBeNull();
    const rel = CreatorCardPage.parse((await anon.get('/api/v1/public/creators?q=lata&limit=1')).body);
    expect(rel.items.map((c) => c.slug)).toEqual([lata.slug]);
    expect((await anon.get('/api/v1/public/creators?sort=relevance&cursor=bad')).status).toBe(400);
  });

  it('suggests categories, places and creators', async () => {
    const s = SearchSuggestions.parse((await anon.get('/api/v1/public/search/suggest?q=rai')).body);
    expect(s.items).toEqual(expect.arrayContaining([{ kind: 'DISTRICT', label: 'Raipur', value: 'raipur' }]));
    const food = SearchSuggestions.parse(
      (await anon.get('/api/v1/public/search/suggest?q=' + encodeURIComponent('खाना'))).body
    );
    expect(food.items[0]).toEqual({ kind: 'CATEGORY', label: 'Food and Culinary', value: 'food-and-culinary' });
    const who = SearchSuggestions.parse((await anon.get('/api/v1/public/search/suggest?q=aarohi')).body);
    expect(who.items).toContainEqual({ kind: 'CREATOR', label: 'Aarohi Cooks · @aarohi.cooks', value: aarohi.slug });
    expect((await anon.get('/api/v1/public/search/suggest?q=r')).body).toEqual({ items: [] });
  });

  it('features a creator with a reason, audited, and ends it', async () => {
    const f = await staff.post(`/api/v1/admin/profiles/${lata.profileId}/featured`, {
      reason: 'Strong folk series this month',
    });
    expect(f.status).toBe(201);
    expect(f.body).toMatchObject({ active: true, placement: 'DIRECTORY' });
    expect((await staff.post(`/api/v1/admin/profiles/${lata.profileId}/featured`, { reason: 'Again' })).status).toBe(
      422
    );
    expect(await cards('featured=true')).toEqual([lata.slug]);
    const card = CreatorCardPage.parse((await anon.get(`/api/v1/public/creators?q=lata`)).body).items[0];
    expect(card?.featured).toBe(true);
    const reviewer = (await staffMember(a, ['REVIEWER'])).client;
    expect(
      (await reviewer.post(`/api/v1/admin/profiles/${aarohi.profileId}/featured`, { reason: 'Not allowed' })).status
    ).toBe(403);
    const ended = await staff.post(`/api/v1/admin/profiles/${lata.profileId}/featured/end`, { reason: 'Month over' });
    expect(ended.body).toMatchObject({ active: false, endReason: 'Month over' });
    expect(await cards('featured=true')).toEqual([]);
    const actions = await a.db
      .selectFrom('audit_log')
      .select('action')
      .where('subject_id', '=', lata.profileId)
      .execute();
    expect(actions.map((x) => x.action)).toEqual(expect.arrayContaining(['creator.feature', 'creator.unfeature']));
  });
});

describe('connections, limits and cooldown', () => {
  it('refuses requests that are not allowed, with one generic answer', async () => {
    const draft = await claimedCreator(a, staff);
    expect((await draft.client.post('/api/v1/me/connection-requests', { slug: aarohi.slug })).body.error.code).toBe(
      'PUBLISH_FIRST'
    );
    const self = await aarohi.client.post('/api/v1/me/connection-requests', { slug: aarohi.slug });
    expect([self.status, self.body.error.code]).toEqual([422, 'NOT_ALLOWED']);
    const off = await aarohi.client.post('/api/v1/me/connection-requests', { slug: hidden.slug });
    expect(off.body.error).toMatchObject({ code: 'NOT_ALLOWED', message: self.body.error.message });
    expect((await aarohi.client.post('/api/v1/me/connection-requests', { slug: 'no-such-creator' })).status).toBe(404);
    const draftSlug = (await draft.client.get('/api/v1/me/profile')).body.slug as string;
    expect((await aarohi.client.post('/api/v1/me/connection-requests', { slug: draftSlug })).status).toBe(404);
    expect(
      (await aarohi.client.post('/api/v1/me/collab-requests', { slug: hidden.slug, idea: 'A joint recipe reel' })).body
        .error.code
    ).toBe('NOT_ALLOWED');
  });

  it('sends, repeats safely, accepts by asking back, and only the two sides can act', async () => {
    const one = await publishedCreator(a, staff, { name: 'Om Films' });
    const two = await publishedCreator(a, staff, { name: 'Meera Frames' });
    const sent = await one.client.post('/api/v1/me/connection-requests', { slug: two.slug, note: 'Loved your frames' });
    expect(sent.status).toBe(201);
    const req = ConnectionRequestDto.parse(sent.body);
    expect(req).toMatchObject({
      direction: 'OUTGOING',
      status: 'PENDING',
      note: 'Loved your frames',
      person: { slug: two.slug, profilePublic: true },
    });
    const again = await one.client.post('/api/v1/me/connection-requests', { slug: two.slug });
    expect([again.status, again.body.id]).toEqual([200, req.id]);

    // The recipient sees it in "New for you" and on the network card.
    const today = TodayResponse.parse((await two.client.get('/api/v1/me/today')).body);
    expect(today.groups.find((g) => g.bucket === 'NEW_FOR_YOU')?.items).toContainEqual(
      expect.objectContaining({
        kind: 'CONNECTION',
        title: 'Connection request: Om Films',
        source: { type: 'CONNECTION_REQUEST', id: req.id },
      })
    );
    expect(today.network).toEqual({ connections: 0, requestsToAnswer: 1, saved: 0 });

    // Nobody else can see or act on it.
    expect((await aarohi.client.post(`/api/v1/me/connection-requests/${req.id}/accept`)).status).toBe(404);
    expect((await one.client.post(`/api/v1/me/connection-requests/${req.id}/accept`)).body.error.code).toBe(
      'INVALID_TRANSITION'
    );

    // Asking back accepts.
    const back = await two.client.post('/api/v1/me/connection-requests', { slug: one.slug });
    expect(back.status).toBe(200);
    expect(back.body).toMatchObject({ id: req.id, status: 'ACCEPTED', direction: 'INCOMING' });
    const conns = (await one.client.get('/api/v1/me/connections')).body;
    expect(conns.items.map((c: { person: { slug: string } }) => c.person.slug)).toEqual([two.slug]);
    expect(TodayResponse.parse((await two.client.get('/api/v1/me/today')).body).network).toEqual({
      connections: 1,
      requestsToAnswer: 0,
      saved: 0,
    });

    // Either side can remove it; then it is gone for both.
    expect((await two.client.delete(`/api/v1/me/connections/${req.id}`)).status).toBe(204);
    expect((await one.client.get('/api/v1/me/connections')).body.items).toEqual([]);
    expect((await one.client.delete(`/api/v1/me/connections/${req.id}`)).status).toBe(422);
  });

  it('blocks re-sending for 30 days after a decline', async () => {
    const one = await publishedCreator(a, staff, { name: 'Dev Edits' });
    const req = (await one.client.post('/api/v1/me/connection-requests', { slug: lata.slug })).body;
    expect((await lata.client.post(`/api/v1/me/connection-requests/${req.id}/decline`)).body.status).toBe('DECLINED');
    expect((await one.client.post('/api/v1/me/connection-requests', { slug: lata.slug })).body.error.code).toBe(
      'NOT_ALLOWED'
    );
    // The one who declined can still ask.
    expect((await lata.client.post('/api/v1/me/connection-requests', { slug: one.slug })).status).toBe(201);
  });

  it('limits requests per day (configurable) with Retry-After', async () => {
    const one = await publishedCreator(a, staff, { name: 'Isha Limits' });
    const targets: Creator[] = [];
    for (const i of [1, 2, 3]) targets.push(await publishedCreator(a, staff, { name: `Target Person ${i}` }));
    await a.db
      .updateTable('network_settings')
      .set({ connection_requests_per_day: 2, collab_requests_per_day: 1 })
      .execute();
    try {
      expect((await one.client.post('/api/v1/me/connection-requests', { slug: targets[0]?.slug })).status).toBe(201);
      expect((await one.client.post('/api/v1/me/connection-requests', { slug: targets[1]?.slug })).status).toBe(201);
      const third = await one.client.post('/api/v1/me/connection-requests', { slug: targets[2]?.slug });
      expect(third.status).toBe(429);
      expect(Number(third.headers['retry-after'])).toBeGreaterThan(86_000);
      expect(
        (
          await one.client.post('/api/v1/me/collab-requests', {
            slug: targets[0]?.slug,
            idea: 'A collab reel together',
          })
        ).status
      ).toBe(201);
      expect(
        (
          await one.client.post('/api/v1/me/collab-requests', {
            slug: targets[1]?.slug,
            idea: 'A collab reel together',
          })
        ).status
      ).toBe(429);
    } finally {
      await a.db
        .updateTable('network_settings')
        .set({ connection_requests_per_day: 20, collab_requests_per_day: 10 })
        .execute();
    }
  });
});

describe('saved, discover and blocks', () => {
  it('saves, shows relationship on discover cards, and a block hides both sides and ends everything', async () => {
    const one = await publishedCreator(a, staff, { name: 'Zoya Styles' });
    const two = await publishedCreator(a, staff, { name: 'Kriti Sketches' });
    expect((await one.client.post('/api/v1/me/saved', { slug: two.slug })).body.person.slug).toBe(two.slug);
    expect((await two.client.post('/api/v1/me/saved', { slug: one.slug })).status).toBe(200);
    const req = (await one.client.post('/api/v1/me/connection-requests', { slug: two.slug })).body;
    const collab = (
      await two.client.post('/api/v1/me/collab-requests', { slug: one.slug, idea: 'Styling meets sketching' })
    ).body;

    let disc = DiscoverPage.parse((await one.client.get(`/api/v1/me/network/discover?q=kriti`)).body);
    expect(disc.items).toEqual([
      expect.objectContaining({ slug: two.slug, relationship: 'REQUESTED', connectionRequestId: req.id, saved: true }),
    ]);
    disc = DiscoverPage.parse((await one.client.get(`/api/v1/me/network/discover?q=zoya`)).body);
    expect(disc.items).toEqual([]);

    // Two blocks one: hidden both ways, connection and requests ended, saved entries removed, sends refused.
    const blocked = await two.client.post('/api/v1/me/blocks', { slug: one.slug });
    expect(blocked.status).toBe(200);
    expect(blocked.body).toEqual({
      person: { id: expect.any(String), slug: one.slug, displayName: 'Zoya Styles' },
      blockedAt: expect.any(String),
    });
    expect(DiscoverPage.parse((await one.client.get('/api/v1/me/network/discover?q=kriti')).body).items).toEqual([]);
    expect(DiscoverPage.parse((await two.client.get('/api/v1/me/network/discover?q=zoya')).body).items).toEqual([]);
    const reqRow = await a.db
      .selectFrom('connections')
      .select('status')
      .where('id', '=', req.id)
      .executeTakeFirstOrThrow();
    expect(reqRow.status).toBe('DECLINED');
    const collabRow = await a.db
      .selectFrom('collab_requests')
      .select('status')
      .where('id', '=', collab.id)
      .executeTakeFirstOrThrow();
    expect(collabRow.status).toBe('WITHDRAWN');
    expect((await one.client.get('/api/v1/me/saved')).body.items).toEqual([]);
    expect((await two.client.get('/api/v1/me/saved')).body.items).toEqual([]);
    const tryConnect = await one.client.post('/api/v1/me/connection-requests', { slug: two.slug });
    expect(tryConnect.body.error.code).toBe('NOT_ALLOWED');
    expect((await one.client.post('/api/v1/me/saved', { slug: two.slug })).body.error.code).toBe('NOT_ALLOWED');
    expect(
      (await two.client.post('/api/v1/me/collab-requests', { slug: one.slug, idea: 'Styling meets sketching' })).body
        .error.code
    ).toBe('NOT_ALLOWED');
    const today = TodayResponse.parse((await one.client.get('/api/v1/me/today?range=all')).body);
    expect(
      today.groups.flatMap((g) => g.items).filter((i) => i.kind === 'COLLAB_REQUEST' || i.kind === 'CONNECTION')
    ).toEqual([]);
    expect(
      (await two.client.get('/api/v1/me/blocks')).body.items.map((b: { person: { slug: string } }) => b.person.slug)
    ).toEqual([one.slug]);
    // The public profile stays public (it is public to everyone, signed in or not).
    expect((await anon.get(`/api/v1/public/creators/${one.slug}`)).status).toBe(200);

    // Unblock: nothing comes back. The request the block declined keeps its 30-day cooldown for the blocked creator;
    // the one who blocked can ask.
    expect((await two.client.delete(`/api/v1/me/blocks/${blocked.body.person.id}`)).status).toBe(204);
    expect((await one.client.post('/api/v1/me/connection-requests', { slug: two.slug })).body.error.code).toBe(
      'NOT_ALLOWED'
    );
    expect((await two.client.post('/api/v1/me/connection-requests', { slug: one.slug })).status).toBe(201);
  });
});

describe('collaboration requests', () => {
  it('accepts with tracking (connects both), lets the other side track too, and expires old requests', async () => {
    const one = await publishedCreator(a, staff, { name: 'Rahul Eats' });
    const two = await publishedCreator(a, staff, { name: 'Sana Podcasts' });
    const sent = await one.client.post('/api/v1/me/collab-requests', {
      slug: two.slug,
      kind: 'GUEST_APPEARANCE',
      idea: 'Be a guest on my food podcast',
      budget: 'SPLIT_COSTS',
    });
    expect(sent.status).toBe(201);
    const req = CollabRequestDto.parse(sent.body);
    expect(req).toMatchObject({
      direction: 'OUTGOING',
      timing: 'Flexible',
      budgetLabel: 'We split costs',
      statusLabel: 'Pending',
      collaborationId: null,
    });
    expect(
      (await one.client.post('/api/v1/me/collab-requests', { slug: two.slug, idea: 'Another idea for us' })).status
    ).toBe(200);
    expect((await aarohi.client.get(`/api/v1/me/collab-requests/${req.id}`)).status).toBe(404);
    expect((await one.client.post(`/api/v1/me/collab-requests/${req.id}/accept`, {})).body.error.code).toBe(
      'INVALID_TRANSITION'
    );

    const accepted = CollabRequestDto.parse(
      (await two.client.post(`/api/v1/me/collab-requests/${req.id}/accept`, {})).body
    );
    expect(accepted).toMatchObject({ status: 'ACCEPTED', direction: 'INCOMING', collaborationId: expect.any(String) });
    const collab = (await two.client.get(`/api/v1/me/collaborations/${accepted.collaborationId}`)).body;
    expect(collab.title).toBe('Guest appearance with Rahul Eats');
    expect(
      (await one.client.get('/api/v1/me/connections')).body.items.map(
        (c: { person: { slug: string } }) => c.person.slug
      )
    ).toContain(two.slug);
    expect((await one.client.get(`/api/v1/me/collaborations/${accepted.collaborationId}`)).status).toBe(404);

    const tracked = CollabRequestDto.parse((await one.client.post(`/api/v1/me/collab-requests/${req.id}/track`)).body);
    expect(tracked.collaborationId).not.toBe(accepted.collaborationId);
    expect((await one.client.post(`/api/v1/me/collab-requests/${req.id}/track`)).body.collaborationId).toBe(
      tracked.collaborationId
    );

    // Withdraw shows as Cancelled; expiry after the configured days.
    const w = (await one.client.post('/api/v1/me/collab-requests', { slug: lata.slug, idea: 'Food and folk songs' }))
      .body;
    expect((await one.client.post(`/api/v1/me/collab-requests/${w.id}/withdraw`)).body).toMatchObject({
      status: 'WITHDRAWN',
      statusLabel: 'Cancelled',
    });
    const old = (
      await one.client.post('/api/v1/me/collab-requests', { slug: aarohi.slug, idea: 'Two cooks, one kitchen' })
    ).body;
    await a.db
      .updateTable('collab_requests')
      .set({ created_at: new Date(Date.now() - 31 * 86_400_000) } as never)
      .where('id', '=', old.id)
      .execute();
    expect(await a.services.network.network.expireRequests()).toBe(1);
    expect((await aarohi.client.get(`/api/v1/me/collab-requests/${old.id}`)).body.status).toBe('EXPIRED');
  });
});

describe('reports and leaks', () => {
  it('takes reports from visitors and from recipients only', async () => {
    const r = await anon.post('/api/v1/public/reports', {
      target: { type: 'CREATOR', slug: lata.slug },
      reason: 'FAKE_OR_IMPERSONATED',
      details: 'Not the real singer',
    });
    expect(r.status).toBe(201);
    const row = await a.db
      .selectFrom('reports')
      .selectAll()
      .where('target_id', '=', lata.profileId)
      .executeTakeFirstOrThrow();
    expect(row).toMatchObject({
      target_type: 'CREATOR',
      reason: 'FAKE_OR_IMPERSONATED',
      reporter_user_id: null,
      status: 'OPEN',
    });
    expect(row.reporter_ip_hash).not.toBeNull();
    expect(
      (
        await anon.post('/api/v1/public/reports', {
          target: { type: 'CREATOR', slug: hidden.slug + 'x' },
          reason: 'SPAM',
        })
      ).status
    ).toBe(404);

    const one = await publishedCreator(a, staff, { name: 'Arjun Teaches' });
    const req = (await one.client.post('/api/v1/me/connection-requests', { slug: aarohi.slug })).body;
    const target = { type: 'CONNECTION_REQUEST', id: req.id };
    expect((await anon.post('/api/v1/public/reports', { target, reason: 'SPAM' })).status).toBe(404);
    expect((await one.client.post('/api/v1/public/reports', { target, reason: 'SPAM' })).status).toBe(404);
    expect((await aarohi.client.post('/api/v1/public/reports', { target, reason: 'SPAM' })).status).toBe(201);
    expect(
      (await a.db.selectFrom('connections').select('status').where('id', '=', req.id).executeTakeFirstOrThrow()).status
    ).toBe('DECLINED');
  });

  it('never returns private fields from the directory or network lists', async () => {
    const bodies = [
      (await anon.get('/api/v1/public/creators?limit=50')).text,
      (await anon.get('/api/v1/public/facets')).text,
      (await anon.get('/api/v1/public/search/suggest?q=aarohi')).text,
      (await lata.client.get('/api/v1/me/network/discover?limit=50')).text,
      (await aarohi.client.get('/api/v1/me/connection-requests?status=all')).text,
    ];
    for (const b of bodies) {
      expect(b).not.toContain(aarohi.email);
      expect(b).not.toContain('9876543210');
      expect(b).not.toMatch(/"(email|phone|fullName|userId|visibility|searchText)"/);
      expect(b.toLowerCase()).not.toContain('verified');
    }
  });
});
