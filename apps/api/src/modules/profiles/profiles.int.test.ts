import { MyProfile, OnboardingResponse, PublicProfile } from '@grovyn/contracts';
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { browser, claimedCreator, createTestApp, staffMember, testImage, type Browser, type TestApp } from '../../../test/app';
import { createTestDatabase, type TestDatabase } from '../../../test/db';
import { rotateKeys } from '../../cli/rotate-keys';
import { decrypt, keyIdOf } from '../../lib/crypto';

// P3: profile, presence, uploads, media kit, insights, public pages, staff review. Everything through HTTP.

let t: TestDatabase;
let a: TestApp;
let reviewer: Browser;

beforeAll(async () => {
  t = await createTestDatabase();
  a = await createTestApp(t);
  reviewer = (await staffMember(a, ['SUPER_ADMIN'])).client;
});
afterAll(async () => t?.drop());

const me = async (c: Browser) => MyProfile.parse((await c.get('/api/v1/me/profile')).body);
const consentVersion = async (c: Browser) => OnboardingResponse.parse((await c.get('/api/v1/me/onboarding')).body).consentVersion;

/** Fills the publish checklist (headline + a link), publishes, and has staff approve. */
async function publishedCreator(over: Record<string, unknown> = {}) {
  const cr = await claimedCreator(a, reviewer, over);
  const p = await me(cr.client);
  const patched = await cr.client.patch('/api/v1/me/profile', { version: p.version, headline: 'Home recipes from Raipur', about: 'I cook and film.' });
  expect(patched.status).toBe(200);
  expect((await cr.client.post('/api/v1/me/bio-links', { title: 'My recipes', url: 'https://example.com/recipes' })).status).toBe(201);
  const sent = await cr.client.post('/api/v1/me/profile/publish', { publicationConsent: true, consentVersion: await consentVersion(cr.client) });
  expect(sent.status).toBe(200);
  expect(sent.body.status).toBe('IN_REVIEW');
  const approved = await reviewer.post(`/api/v1/admin/profiles/${p.id}/approve`, { version: sent.body.version });
  expect(approved.status).toBe(200);
  expect(approved.body.status).toBe('PUBLISHED');
  return { ...cr, slug: p.slug, id: p.id };
}

describe('profile lifecycle', () => {
  it('claiming creates a private DRAFT profile named after the applicant', async () => {
    const cr = await claimedCreator(a, reviewer);
    const p = await me(cr.client);
    expect(p).toMatchObject({ status: 'DRAFT', displayName: cr.form.fullName, madeWithGrovyn: false, showRates: false });
    expect(p.slug).toMatch(/^test-creator-\d{3}/);
    expect(p.publishChecklist.find((x) => x.key === 'headline')?.done).toBe(false);
    const meRes = await cr.client.get('/api/v1/me');
    expect(meRes.body.profile).toEqual({ slug: p.slug, status: 'DRAFT' });
    const anon = await browser(a.app);
    expect((await anon.get(`/api/v1/public/creators/${p.slug}`)).status).toBe(404);
    const page = await anon.get(`/creators/${p.slug}`);
    expect(page.status).toBe(404);
    expect(page.text).toContain('noindex');
    expect((await anon.get('/sitemap.xml')).text).not.toContain(p.slug);
  });

  it('rejects a stale version with the current profile, a taken slug and a reserved slug', async () => {
    const one = await claimedCreator(a, reviewer);
    const two = await claimedCreator(a, reviewer);
    const p = await me(one.client);
    expect((await one.client.patch('/api/v1/me/profile', { version: p.version, headline: 'First' })).status).toBe(200);
    const stale = await one.client.patch('/api/v1/me/profile', { version: p.version, headline: 'Second' });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    expect(stale.body.error.details.current.headline).toBe('First');
    const p2 = await me(two.client);
    const taken = await two.client.patch('/api/v1/me/profile', { version: p2.version, slug: p.slug });
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe('SLUG_TAKEN');
    const reserved = await two.client.patch('/api/v1/me/profile', { version: p2.version, slug: 'admin' });
    expect(reserved.status).toBe(400);
  });

  it('will not publish an incomplete profile or with an old consent version', async () => {
    const cr = await claimedCreator(a, reviewer);
    const v = await consentVersion(cr.client);
    const r = await cr.client.post('/api/v1/me/profile/publish', { publicationConsent: true, consentVersion: v });
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe('PROFILE_INCOMPLETE');
    expect(r.body.error.details.missing).toEqual(expect.arrayContaining(['headline', 'workOrLink']));
    const p = await me(cr.client);
    await cr.client.patch('/api/v1/me/profile', { version: p.version, headline: 'Food reels' });
    await cr.client.post('/api/v1/me/bio-links', { title: 'Site', url: 'https://example.com' });
    const old = await cr.client.post('/api/v1/me/profile/publish', { publicationConsent: true, consentVersion: 'old-version' });
    expect(old.status).toBe(422);
    expect(old.body.error.code).toBe('CONSENT_VERSION_OUTDATED');
    expect((await me(cr.client)).status).toBe('DRAFT');
  });

  it('review: changes requested (emailed) → resubmit → approve (emailed) → public; hide and show again without review', async () => {
    const cr = await claimedCreator(a, reviewer);
    let p = await me(cr.client);
    await cr.client.patch('/api/v1/me/profile', { version: p.version, headline: 'Street food' });
    await cr.client.post('/api/v1/me/portfolio', { kind: 'LINK', title: 'Best momos', url: 'https://example.com/momos' });
    const v = await consentVersion(cr.client);
    p = MyProfile.parse((await cr.client.post('/api/v1/me/profile/publish', { publicationConsent: true, consentVersion: v })).body);
    expect(p.status).toBe('IN_REVIEW');
    // Publishing twice is harmless.
    expect((await cr.client.post('/api/v1/me/profile/publish', { publicationConsent: true, consentVersion: v })).body.status).toBe('IN_REVIEW');

    const queue = await reviewer.get('/api/v1/admin/profiles?status=IN_REVIEW');
    expect(queue.body.items.map((i: { id: string }) => i.id)).toContain(p.id);
    const short = await reviewer.post(`/api/v1/admin/profiles/${p.id}/request-changes`, { version: p.version, message: 'short' });
    expect(short.status).toBe(400);
    const changes = await reviewer.post(`/api/v1/admin/profiles/${p.id}/request-changes`, {
      version: p.version,
      message: 'Please add a photo and one more piece of work.',
    });
    expect(changes.status).toBe(200);
    expect(changes.body.status).toBe('CHANGES_REQUESTED');
    await a.drain();
    expect(a.mail.sent.find((m) => m.to === cr.email && m.subject.includes('changes'))?.text).toContain('one more piece of work');
    expect((await me(cr.client)).reviewMessage).toContain('photo');

    const again = await cr.client.post('/api/v1/me/profile/publish', { publicationConsent: true, consentVersion: v });
    expect(again.body.status).toBe('IN_REVIEW');
    const stale = await reviewer.post(`/api/v1/admin/profiles/${p.id}/approve`, { version: p.version });
    expect(stale.status).toBe(409);
    const ok = await reviewer.post(`/api/v1/admin/profiles/${p.id}/approve`, { version: again.body.version });
    expect(ok.status).toBe(200);
    await a.drain();
    expect(a.mail.sent.find((m) => m.to === cr.email && m.subject.includes('live'))?.text).toContain(`/creators/${p.slug}`);
    const after = await me(cr.client);
    expect(after).toMatchObject({ status: 'PUBLISHED', reviewMessage: null });
    expect(after.reviewedAt).not.toBeNull();
    expect((await reviewer.post(`/api/v1/admin/profiles/${p.id}/approve`, { version: after.version })).status).toBe(422);

    // Edits after publishing go live at once and are listed for staff.
    await cr.client.post('/api/v1/me/bio-links', { title: 'New link', url: 'https://example.com/new' });
    const detail = await reviewer.get(`/api/v1/admin/profiles/${p.id}`);
    expect(detail.body.edits.some((e: { field: string; reviewedAt: string | null }) => e.field === 'links.add' && e.reviewedAt === null)).toBe(true);
    expect(detail.body.events.map((e: { action: string }) => e.action)).toEqual(['APPROVE', 'SUBMIT', 'REQUEST_CHANGES', 'SUBMIT']);
    const reviewed = await reviewer.post(`/api/v1/admin/profiles/${p.id}/edits/reviewed`);
    expect(reviewed.body.edits.every((e: { reviewedAt: string | null }) => e.reviewedAt !== null)).toBe(true);

    const anon = await browser(a.app);
    const pub = PublicProfile.parse((await anon.get(`/api/v1/public/creators/${p.slug}`)).body);
    expect(pub.links.map((l) => l.title)).toContain('New link');

    expect((await cr.client.post('/api/v1/me/profile/unpublish')).body.status).toBe('HIDDEN_BY_CREATOR');
    expect((await anon.get(`/api/v1/public/creators/${p.slug}`)).status).toBe(404);
    const back = await cr.client.post('/api/v1/me/profile/publish', { publicationConsent: true, consentVersion: v });
    expect(back.body.status).toBe('PUBLISHED');
    expect((await anon.get(`/api/v1/public/creators/${p.slug}`)).status).toBe(200);
    const audit = await a.db.selectFrom('audit_log').select('action').where('subject_id', '=', p.id).execute();
    expect(audit.map((r) => r.action)).toEqual(
      expect.arrayContaining(['profile.submit', 'profile.request_changes', 'profile.approve', 'profile.unpublish', 'profile.republish', 'profile.edits_reviewed'])
    );
  });

  it('staff without the decide permission cannot approve; creators cannot use admin routes', async () => {
    const cr = await claimedCreator(a, reviewer);
    const p = await me(cr.client);
    const support = (await staffMember(a, ['SUPPORT'])).client;
    expect((await support.get(`/api/v1/admin/profiles/${p.id}`)).status).toBe(200);
    expect((await support.post(`/api/v1/admin/profiles/${p.id}/approve`, { version: p.version })).status).toBe(403);
    expect((await cr.client.get('/api/v1/admin/profiles')).status).toBe(401);
  });
});

describe('presence', () => {
  it('limits links in bio to 10 and keeps an exact order', async () => {
    const cr = await claimedCreator(a, reviewer);
    const ids: string[] = [];
    for (let i = 0; i < 10; i++) {
      const r = await cr.client.post('/api/v1/me/bio-links', { title: `Link ${i}`, url: `https://example.com/${i}` });
      expect(r.status).toBe(201);
      ids.push(r.body.id);
    }
    const over = await cr.client.post('/api/v1/me/bio-links', { title: 'Eleven', url: 'https://example.com/11' });
    expect(over.status).toBe(422);
    expect(over.body.error.code).toBe('BIO_LINK_LIMIT');
    const reversed = [...ids].reverse();
    const ordered = await cr.client.put('/api/v1/me/bio-links/order', { ids: reversed });
    expect(ordered.body.items.map((l: { id: string }) => l.id)).toEqual(reversed);
    expect((await cr.client.put('/api/v1/me/bio-links/order', { ids: reversed.slice(1) })).status).toBe(400);
    expect((await cr.client.post('/api/v1/me/bio-links', { title: 'Plain http', url: 'http://example.com' })).status).toBe(400);
  });

  it('allows 6 featured portfolio items and checks link, views, rates, socials and audience', async () => {
    const cr = await claimedCreator(a, reviewer);
    for (let i = 0; i < 6; i++)
      expect((await cr.client.post('/api/v1/me/portfolio', { kind: 'REEL', title: `Reel ${i}`, url: `https://example.com/r${i}`, isFeatured: true })).status).toBe(201);
    const seventh = await cr.client.post('/api/v1/me/portfolio', { kind: 'REEL', title: 'Reel 7', url: 'https://example.com/r7', isFeatured: true });
    expect(seventh.body.error.code).toBe('FEATURE_LIMIT');
    const plain = await cr.client.post('/api/v1/me/portfolio', { kind: 'REEL', title: 'Reel 8', url: 'https://example.com/r8' });
    expect(plain.status).toBe(201);
    expect((await cr.client.patch(`/api/v1/me/portfolio/${plain.body.id}`, { isFeatured: true })).body.error.code).toBe('FEATURE_LIMIT');

    const noLink = await cr.client.post('/api/v1/me/portfolio', { kind: 'LINK', title: 'Nothing' });
    expect(noLink.status).toBe(400);
    expect(noLink.body.error.fields.url).toBeDefined();
    const noDate = await cr.client.post('/api/v1/me/portfolio', { kind: 'REEL', title: 'Views', url: 'https://example.com/v', views: 1200 });
    expect(noDate.body.error.fields.viewsRecordedOn).toBeDefined();
    const views = await cr.client.post('/api/v1/me/portfolio', {
      kind: 'REEL',
      title: 'Views',
      url: 'https://example.com/v',
      views: 1200,
      viewsRecordedOn: '2026-12-01',
    });
    expect(views.body.views).toEqual({ count: 1200, source: 'SELF_REPORTED', recordedOn: '2026-12-01' });

    const badRate = await cr.client.post('/api/v1/me/services', { name: 'Reel', rateMinPaise: 500000, rateMaxPaise: 100000 });
    expect(badRate.body.error.fields.rateMaxPaise).toBeDefined();
    const svc = await cr.client.post('/api/v1/me/services', { name: 'Reel', rateMinPaise: 500000, rateMaxPaise: 900000 });
    expect(svc.body).toMatchObject({ rateMinPaise: 500000, rateMaxPaise: 900000, currency: 'INR', rateVisibility: 'PUBLIC_RANGE' });
    expect((await cr.client.patch(`/api/v1/me/services/${svc.body.id}`, { rateMaxPaise: 1000 })).status).toBe(400);

    const social = await cr.client.post('/api/v1/me/socials', {
      platform: 'instagram',
      handle: '@test.creator',
      url: 'https://instagram.com/test.creator',
      followers: { count: 12000, asOf: '2026-12-01' },
    });
    expect(social.body).toMatchObject({ ownership: 'ADDED_BY_CREATOR', followers: { count: 12000, source: 'SELF_REPORTED', asOf: '2026-12-01' } });
    const dup = await cr.client.post('/api/v1/me/socials', { platform: 'instagram', url: 'https://INSTAGRAM.com/test.creator' });
    expect(dup.body.error.fields.url).toBeDefined();
    expect((await cr.client.post('/api/v1/me/socials', { platform: 'myspace', url: 'https://example.com/m' })).body.error.fields.platform).toBeDefined();
    const aud = await cr.client.post('/api/v1/me/audience', { asOf: '2026-12-01', rows: [{ label: 'Raipur', value: '40%' }] });
    expect(aud.body).toMatchObject({ source: 'SELF_REPORTED', asOf: '2026-12-01' });
  });

  it("another creator's items are 404 everywhere (IDOR)", async () => {
    const owner = await claimedCreator(a, reviewer);
    const other = await claimedCreator(a, reviewer);
    const ids = {
      socials: (await owner.client.post('/api/v1/me/socials', { platform: 'youtube', url: 'https://youtube.com/@x' })).body.id,
      'bio-links': (await owner.client.post('/api/v1/me/bio-links', { title: 'x', url: 'https://example.com/x' })).body.id,
      audience: (await owner.client.post('/api/v1/me/audience', { asOf: '2026-12-01', rows: [] })).body.id,
      services: (await owner.client.post('/api/v1/me/services', { name: 'x' })).body.id,
      portfolio: (await owner.client.post('/api/v1/me/portfolio', { kind: 'LINK', title: 'x', url: 'https://example.com/x' })).body.id,
    };
    for (const [path, id] of Object.entries(ids)) {
      expect((await other.client.patch(`/api/v1/me/${path}/${id}`, {})).status, path).toBe(404);
      expect((await other.client.delete(`/api/v1/me/${path}/${id}`)).status, path).toBe(404);
      expect((await owner.client.patch(`/api/v1/me/${path}/${id}`, {})).status, path).toBe(200);
    }
    const up = await owner.client.post('/api/v1/me/uploads', { purpose: 'AVATAR', contentType: 'image/png', bytes: 1000 });
    expect((await other.client.get(`/api/v1/me/media/${up.body.id}`)).status).toBe(404);
    expect((await other.client.post(`/api/v1/me/uploads/${up.body.id}/confirm`)).status).toBe(404);
    expect((await other.client.delete(`/api/v1/me/media/${up.body.id}`)).status).toBe(404);
    const p = await me(other.client);
    expect((await other.client.patch('/api/v1/me/profile', { version: p.version, avatarMediaId: up.body.id })).body.error.code).toBe('MEDIA_NOT_READY');
    expect((await other.client.patch('/api/v1/me/socials/not-a-uuid', {})).status).toBe(404);
    expect((await (await browser(a.app)).get('/api/v1/me/socials')).status).toBe(401);
  });
});

describe('uploads', () => {
  async function upload(c: Browser, body: Buffer, purpose = 'AVATAR', contentType = 'image/png') {
    const slot = await c.post('/api/v1/me/uploads', { purpose, contentType, bytes: body.length });
    expect(slot.status).toBe(201);
    const key = (await a.db.selectFrom('media_assets').select('storage_key').where('id', '=', slot.body.id).executeTakeFirstOrThrow()).storage_key;
    a.storage.putDirect(key, body, contentType);
    const confirmed = await c.post(`/api/v1/me/uploads/${slot.body.id}/confirm`);
    expect(confirmed.status).toBe(200);
    expect(confirmed.body.status).toBe('PROCESSING');
    await a.drain();
    return { id: slot.body.id as string, key };
  }

  it('re-encodes to WebP variants without EXIF, deletes the original, and serves only signed or public', async () => {
    const cr = await claimedCreator(a, reviewer);
    const early = await cr.client.post('/api/v1/me/uploads', { purpose: 'AVATAR', contentType: 'image/jpeg', bytes: 100 });
    expect((await cr.client.post(`/api/v1/me/uploads/${early.body.id}/confirm`)).body.error.code).toBe('MEDIA_NOT_READY');

    const { id, key } = await upload(cr.client, await testImage(2000, 1000, 'jpeg'), 'AVATAR', 'image/jpeg');
    const m = await cr.client.get(`/api/v1/me/media/${id}`);
    expect(m.body).toMatchObject({ status: 'READY', width: 1600, height: 800 });
    expect(a.storage.objects.has(key)).toBe(false);
    const small = a.storage.objects.get(`${key}/small.webp`);
    expect(small?.contentType).toBe('image/webp');
    const meta = await sharp(small?.body).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 400 });
    expect(meta.exif).toBeUndefined();

    const anon = await browser(a.app);
    expect((await anon.get(`/api/v1/media/${id}/small`)).status).toBe(404);
    const u = new URL(m.body.urls.small);
    const img = await anon.get(u.pathname + u.search);
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toBe('image/webp');
    expect(img.headers['x-content-type-options']).toBe('nosniff');
    expect((await anon.get((u.pathname + u.search).replace(/sig=[^&]+/, 'sig=forged'))).status).toBe(404);

    const p = await me(cr.client);
    const set = await cr.client.patch('/api/v1/me/profile', { version: p.version, avatarMediaId: id });
    expect(set.body.avatar).toMatchObject({ id, status: 'READY' });
    const cover = await cr.client.patch('/api/v1/me/profile', { version: set.body.version, coverMediaId: id });
    expect(cover.body.error.code).toBe('MEDIA_NOT_READY');
  });

  it('rejects files that are not images or too small, whatever the declared type', async () => {
    const cr = await claimedCreator(a, reviewer);
    const fake = await upload(cr.client, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'));
    const r1 = await a.db.selectFrom('media_assets').select(['status', 'reject_reason']).where('id', '=', fake.id).executeTakeFirstOrThrow();
    expect(r1).toEqual({ status: 'REJECTED', reject_reason: 'UNSUPPORTED_TYPE' });
    expect(a.storage.objects.has(fake.key)).toBe(false);
    const tiny = await upload(cr.client, await testImage(50, 50));
    const r2 = await a.db.selectFrom('media_assets').select(['status', 'reject_reason']).where('id', '=', tiny.id).executeTakeFirstOrThrow();
    expect(r2).toEqual({ status: 'REJECTED', reject_reason: 'TOO_SMALL' });
    expect((await cr.client.post('/api/v1/me/uploads', { purpose: 'AVATAR', contentType: 'image/gif', bytes: 10 })).status).toBe(400);
    expect((await cr.client.post('/api/v1/me/uploads', { purpose: 'AVATAR', contentType: 'image/png', bytes: 11 * 1024 * 1024 })).status).toBe(400);
  });

  it('a published avatar is public without a signature; removing it takes it off the profile and deletes the files', async () => {
    const pc = await publishedCreator();
    const { id, key } = await upload(pc.client, await testImage());
    const p = await me(pc.client);
    await pc.client.patch('/api/v1/me/profile', { version: p.version, avatarMediaId: id });
    const anon = await browser(a.app);
    const pub = PublicProfile.parse((await anon.get(`/api/v1/public/creators/${pc.slug}`)).body);
    expect(pub.avatar?.urls.small).toBe(`https://creator.test/api/v1/media/${id}/small`);
    const img = await anon.get(`/api/v1/media/${id}/small`);
    expect(img.status).toBe(200);
    expect(img.headers['cache-control']).toContain('public');
    expect((await pc.client.delete(`/api/v1/me/media/${id}`)).status).toBe(204);
    expect((await me(pc.client)).avatar).toBeNull();
    expect((await anon.get(`/api/v1/media/${id}/small`)).status).toBe(404);
    await a.drain();
    expect([...a.storage.objects.keys()].some((k) => k.startsWith(key))).toBe(false);
  });

  it('a storage outage is a 503 STORAGE_UNAVAILABLE and creates nothing', async () => {
    const cr = await claimedCreator(a, reviewer);
    const before = await a.db.selectFrom('media_assets').select('id').execute();
    a.storage.failNext = 1;
    const r = await cr.client.post('/api/v1/me/uploads', { purpose: 'COVER', contentType: 'image/png', bytes: 100 });
    expect(r.status).toBe(503);
    expect(r.body.error.code).toBe('STORAGE_UNAVAILABLE');
    expect(await a.db.selectFrom('media_assets').select('id').execute()).toHaveLength(before.length);
  });
});

describe('public pages never show private data', () => {
  const PRIVATE_KEYS = ['email', 'phone', 'fullName', 'userId', 'version', 'visibility', 'reviewMessage', 'rateMinPaise', 'rateMaxPaise', 'storageKey'];
  const keysOf = (v: unknown, out = new Set<string>()): Set<string> => {
    if (Array.isArray(v)) v.forEach((x) => keysOf(x, out));
    else if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) {
        out.add(k);
        keysOf(x, out);
      }
    return out;
  };

  it('profile JSON, cards, SSR page, sitemap and shared media kit carry only public fields', async () => {
    const pc = await publishedCreator({ phone: '9811122233' });
    const c = pc.client;
    let p = await me(c);
    const renamed = await c.patch('/api/v1/me/profile', { version: p.version, displayName: 'Test Creator Public', fullName: 'Test Legal Name Private' });
    expect(renamed.status).toBe(200);
    // Every private value is really stored, so its absence from public output means something.
    for (const [path, body] of [
      ['/api/v1/me/services', { name: 'Secret retainer', rateMinPaise: 7777700, rateVisibility: 'PRIVATE' }],
      ['/api/v1/me/services', { name: 'Public reel', rateMinPaise: 300000, rateMaxPaise: 500000 }],
      ['/api/v1/me/portfolio', { kind: 'LINK', title: 'Private draft work', url: 'https://example.com/private-work', visibility: 'PRIVATE' }],
      ['/api/v1/me/socials', { platform: 'facebook', url: 'https://facebook.com/hidden-account', showOnProfile: false }],
    ] as const)
      expect((await c.post(path, body)).status, path).toBe(201);
    expect((await c.post('/api/v1/me/bio-links', { title: 'Disabled', url: 'https://example.com/disabled-link', enabled: false })).status).toBe(201);
    expect((await c.post('/api/v1/me/audience', { asOf: '2026-12-01', rows: [{ label: 'Hidden audience row', value: '99%' }] })).status).toBe(201);
    p = await me(c);
    expect((await c.patch('/api/v1/me/profile', { version: p.version, visibility: { showAudience: false } })).status).toBe(200);
    const kit = await c.post('/api/v1/me/media-kit/share-link');
    expect(kit.status).toBe(201);
    const token = new URL(kit.body.url).pathname.split('/').pop() as string;

    const anon = await browser(a.app);
    const profile = (await anon.get(`/api/v1/public/creators/${pc.slug}`)).body;
    expect(profile.publicRateFromPaise).toBeNull(); // show_rates is off by default
    const cards = (await anon.get('/api/v1/public/creators?sort=updated&limit=50')).body;
    const card = cards.items.find((x: { slug: string }) => x.slug === pc.slug);
    expect(card).toBeDefined();
    const page = (await anon.get(`/creators/${pc.slug}`)).text;
    const sitemap = (await anon.get('/sitemap.xml')).text;
    const sharedKit = (await anon.get(`/api/v1/public/media-kits/${token}`)).body;
    expect(sharedKit.profile.slug).toBe(pc.slug);

    const PRIVATE_VALUES = [
      pc.email,
      '9811122233',
      'Test Legal Name Private',
      '7777700',
      'Private draft work',
      'hidden-account',
      'disabled-link',
      'Hidden audience row',
      pc.userId,
    ];
    for (const [name, body] of Object.entries({ profile, card, page, sitemap, sharedKit })) {
      const text = typeof body === 'string' ? body : JSON.stringify(body);
      for (const v of PRIVATE_VALUES) expect(text, `${name} contains ${v}`).not.toContain(v);
      if (typeof body !== 'string') for (const k of PRIVATE_KEYS) expect(keysOf(body).has(k), `${name} has key ${k}`).toBe(false);
    }
    expect(page).toContain('Test Creator Public');
    expect(page).toContain(`<link rel="canonical" href="https://creator.test/creators/${pc.slug}">`);
    expect(page).toContain('"@type":"Person"');
    expect(sitemap).toContain(`https://creator.test/creators/${pc.slug}`);
    // A private rate hides the amount, not the service.
    expect(profile.services.map((s: { name: string }) => s.name).sort()).toEqual(['Public reel', 'Secret retainer']);

    // Turning rates on shows only the lowest public starting rate.
    p = await me(c);
    await c.patch('/api/v1/me/profile', { version: p.version, showRates: true });
    expect((await anon.get(`/api/v1/public/creators/${pc.slug}`)).body.publicRateFromPaise).toBe(300000);

    // A revoked link stops working.
    await c.delete('/api/v1/me/media-kit/share-link');
    expect((await anon.get(`/api/v1/public/media-kits/${token}`)).status).toBe(404);
  });

  it('escapes creator text in the SSR page', async () => {
    const pc = await publishedCreator();
    const p = await me(pc.client);
    await pc.client.patch('/api/v1/me/profile', { version: p.version, headline: '</script><script>alert(1)</script>', about: '<img src=x onerror=alert(1)>' });
    const page = (await (await browser(a.app)).get(`/creators/${pc.slug}`)).text;
    expect(page).not.toContain('<script>alert(1)</script>');
    expect(page).not.toContain('<img src=x');
    expect(page).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
});

describe('insights', () => {
  it('counts a visitor once per 30 minutes, never the owner, by referrer bucket', async () => {
    const pc = await publishedCreator();
    const visitor = await browser(a.app);
    const send = (b: Browser, body: Record<string, unknown>) => b.post('/api/v1/public/insights-events', body);
    expect((await send(visitor, { slug: pc.slug, kind: 'PROFILE_VIEW', referrer: 'https://l.instagram.com/?u=x' })).status).toBe(204);
    expect((await send(visitor, { slug: pc.slug, kind: 'PROFILE_VIEW', referrer: 'https://l.instagram.com/?u=x' })).status).toBe(204);
    expect((await send(await browser(a.app), { slug: pc.slug, kind: 'PROFILE_VIEW', referrer: null })).status).toBe(204);
    expect((await send(pc.client, { slug: pc.slug, kind: 'PROFILE_VIEW' })).status).toBe(204);
    expect((await send(visitor, { slug: pc.slug, kind: 'ENQUIRY_CLICK' })).status).toBe(204);
    expect((await send(visitor, { slug: 'nobody-here', kind: 'PROFILE_VIEW' })).status).toBe(204);
    const r = await pc.client.get('/api/v1/me/insights?days=7');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ source: 'GROVYN_TRACKED', days: 7, totals: { profileViews: 2, enquiryClicks: 1, shares: 0 } });
    expect(r.body.series).toHaveLength(7);
    expect(r.body.referrers).toEqual(expect.arrayContaining([{ bucket: 'INSTAGRAM', count: 1 }, { bucket: 'DIRECT', count: 1 }]));
    expect((await pc.client.get('/api/v1/me/insights?days=5')).status).toBe(400);
  });
});

describe('media kit settings', () => {
  it('keeps the footer off by default and checks the version; a link to an unpublished profile opens nothing', async () => {
    const cr = await claimedCreator(a, reviewer);
    const k = await cr.client.get('/api/v1/me/media-kit');
    expect(k.body).toMatchObject({ madeWithGrovyn: false, shareEnabled: false, sections: { about: true, audience: true } });
    const on = await cr.client.patch('/api/v1/me/media-kit', { version: k.body.version, madeWithGrovyn: true, sections: { audience: false } });
    expect(on.body).toMatchObject({ madeWithGrovyn: true, sections: { audience: false, about: true } });
    expect((await cr.client.patch('/api/v1/me/media-kit', { version: k.body.version, madeWithGrovyn: false })).status).toBe(409);
    const link = await cr.client.post('/api/v1/me/media-kit/share-link');
    const token = new URL(link.body.url).pathname.split('/').pop() as string;
    expect((await (await browser(a.app)).get(`/api/v1/public/media-kits/${token}`)).status).toBe(404);
  });
});

// Last in this file: it switches the active encryption key.
describe('key rotation', () => {
  it('re-encrypts the phone copied to the creator profile', async () => {
    const cr = await claimedCreator(a, reviewer, { phone: '9822233344' });
    await a.drain();
    const newRing = { keys: new Map([...a.deps.ring.keys, ['p3', randomBytes(32)]]), activeId: 'p3' };
    const counts = await rotateKeys(a.db, newRing);
    expect(counts['creators.phone_encrypted']).toBeGreaterThan(0);
    const row = await a.db.selectFrom('creators').select('phone_encrypted').where('user_id', '=', cr.userId).executeTakeFirstOrThrow();
    expect(keyIdOf(row.phone_encrypted as string)).toBe('p3');
    expect(decrypt(newRing, row.phone_encrypted as string)).toBe('9822233344');
  });
});
