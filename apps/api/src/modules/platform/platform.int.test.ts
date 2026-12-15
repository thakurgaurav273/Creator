import { randomUUID } from 'node:crypto';
import {
  AdminFeatureFlagList,
  ConsentList,
  CONSENT_VERSION,
  MeFeatureFlags,
  MeSearchResults,
  NavCounts,
  NotificationPage,
  NotificationPreferences,
  OpportunityApplicationDto,
  OpportunityPage,
  SessionList,
  SettingsDto,
} from '@grovyn/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enqueue } from '../../jobs/runner';
import { browser, claimedCreator, createTestApp, publishedCreator, staffMember, type TestApp } from '../../../test/app';
import { createTestDatabase, type TestDatabase } from '../../../test/db';

// P7 creator-side platform (ADR-017): notifications and preferences, the due-task notifications job, account
// settings, devices, consents, feedback, notify-me, nav counts, workspace search, kill switches and opportunities.

let t: TestDatabase;
let a: TestApp;
let admin: Awaited<ReturnType<typeof staffMember>>;

beforeAll(async () => {
  t = await createTestDatabase();
  a = await createTestApp(t);
  admin = await staffMember(a, ['SUPER_ADMIN'], 'Test Platform Admin');
});
afterAll(async () => t?.drop());

const brandForm = (over: Record<string, unknown> = {}) => ({
  submissionId: randomUUID(),
  name: 'Test Brand Contact',
  company: `Test Brand ${randomUUID().slice(0, 6)}`,
  email: `brand.${randomUUID().slice(0, 8)}@example.com`,
  city: 'Raipur',
  industry: 'Events',
  creatorCategory: 'Not sure, please suggest',
  budget: 'Not sure yet',
  timeline: 'Just exploring',
  message: 'We need two reels for a wedding expo in Raipur next month.',
  consentVersion: CONSENT_VERSION,
  ...over,
});

async function setFlag(key: string, enabled: boolean, userIds?: string[]) {
  const list = AdminFeatureFlagList.parse((await admin.client.get('/api/v1/admin/feature-flags')).body);
  const f = list.items.find((x) => x.key === key);
  const r = await admin.client.patch(`/api/v1/admin/feature-flags/${key}`, {
    version: f?.version,
    enabled,
    reason: 'Integration test',
    ...(userIds ? { userIds } : {}),
  });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
}

describe('notifications', () => {
  it('follow the creator’s in-app and email preferences per type', async () => {
    const me = await publishedCreator(a, admin.client, { name: 'Prefs Creator' });
    const other = await publishedCreator(a, admin.client, { name: 'Prefs Sender' });
    const prefs = NotificationPreferences.parse((await me.client.get('/api/v1/me/notification-preferences')).body);
    expect(prefs.items).toHaveLength(5);
    expect(prefs.items.every((p) => p.inApp && p.email)).toBe(true);
    // Network requests: in the app only.
    const put = await me.client.put('/api/v1/me/notification-preferences', {
      items: [{ type: 'NETWORK_REQUEST', inApp: true, email: false }],
    });
    expect(NotificationPreferences.parse(put.body).items.find((p) => p.type === 'NETWORK_REQUEST')).toMatchObject({
      inApp: true,
      email: false,
    });
    a.mail.sent.length = 0;
    expect(
      (await other.client.post('/api/v1/me/connection-requests', { slug: me.slug, note: 'Hello from a test' })).status
    ).toBe(201);
    await a.drain();
    expect(a.mail.sent.filter((m) => m.to === me.email)).toEqual([]);
    const list = NotificationPage.parse((await me.client.get('/api/v1/me/notifications?filter=unread')).body);
    expect(list.items).toEqual([
      expect.objectContaining({
        type: 'NETWORK_REQUEST',
        title: 'Prefs Sender wants to connect',
        body: 'Hello from a test',
      }),
    ]);
    // Then email only: the in-app list does not show the next one, but the email goes out.
    await me.client.put('/api/v1/me/notification-preferences', {
      items: [{ type: 'NETWORK_REQUEST', inApp: false, email: true }],
    });
    const third = await publishedCreator(a, admin.client, { name: 'Prefs Third' });
    const creq = await third.client.post('/api/v1/me/collab-requests', {
      slug: me.slug,
      kind: 'JOINT_SHOOT',
      idea: 'A shoot at the Raipur lake',
      budget: 'SPLIT_COSTS',
    });
    expect(creq.status).toBe(201);
    await a.drain();
    expect(
      a.mail.sent.filter((m) => m.to === me.email && m.subject === 'Prefs Third sent you a collaboration request')
    ).toHaveLength(1);
    expect((await me.client.get('/api/v1/me/notifications/unread-count')).body).toEqual({ count: 1 });
    expect((await me.client.post('/api/v1/me/notifications/read-all')).body).toEqual({ marked: 1 });
    // Another creator's notification is a 404.
    expect((await other.client.post(`/api/v1/me/notifications/${list.items[0]?.id}/read`)).status).toBe(404);
  });

  it('notify once about a follow-up that is due (worker job)', async () => {
    const me = await claimedCreator(a, admin.client);
    const deal = await me.client.post('/api/v1/me/deals/quick', {
      brandName: 'Test Brand Follow Up',
      ask: '1 reel',
      budgetPaise: 100_000,
    });
    expect(deal.status).toBe(201);
    await a.db.updateTable('deals').set({ next_follow_up_on: '2026-01-01' }).where('id', '=', deal.body.id).execute();
    await enqueue(a.db, { type: 'tasks.sync' });
    await a.drain();
    await enqueue(a.db, { type: 'notifications.due' });
    await a.drain();
    await enqueue(a.db, { type: 'notifications.due' });
    await a.drain();
    const n = NotificationPage.parse((await me.client.get('/api/v1/me/notifications')).body);
    expect(n.items.filter((x) => x.type === 'FOLLOW_UP')).toEqual([
      expect.objectContaining({ link: `/app/deals?deal=${deal.body.id}` }),
    ]);
  });
});

describe('account', () => {
  it('settings, devices, consents, feedback, notify me, nav counts and search', async () => {
    const me = await publishedCreator(a, admin.client, { name: 'Account Creator' });
    let s = SettingsDto.parse((await me.client.get('/api/v1/me/settings')).body);
    expect(s).toMatchObject({
      email: me.email,
      emailConfirmed: true,
      currency: 'INR',
      timezone: 'Asia/Kolkata',
      followUpDays: 3,
    });
    expect((await me.client.patch('/api/v1/me/settings', { timezone: 'Mars/Olympus' })).status).toBe(400);
    s = SettingsDto.parse(
      (
        await me.client.patch('/api/v1/me/settings', {
          timezone: 'Europe/London',
          phone: '+91 98765 00000',
          followUpDays: 7,
        })
      ).body
    );
    expect(s).toMatchObject({ timezone: 'Europe/London', phone: '+919876500000', followUpDays: 7 });
    const row = await a.db
      .selectFrom('creators')
      .select('phone_encrypted')
      .where('user_id', '=', me.userId)
      .executeTakeFirstOrThrow();
    expect(row.phone_encrypted).not.toContain('98765');

    // A second device; sign it out from the first.
    const second = await browser(a.app);
    expect((await second.post('/api/v1/auth/login', { email: me.email, password: me.password })).status).toBe(200);
    const sessions = SessionList.parse((await me.client.get('/api/v1/me/sessions')).body);
    expect(sessions.items).toHaveLength(2);
    const other = sessions.items.find((x) => !x.current);
    expect((await me.client.delete(`/api/v1/me/sessions/${other?.id}`)).status).toBe(204);
    expect((await second.get('/api/v1/me')).status).toBe(401);
    expect((await me.client.get('/api/v1/me')).status).toBe(200);

    const consents = ConsentList.parse((await me.client.get('/api/v1/me/consents')).body);
    expect(consents.currentPolicy).toEqual({ version: CONSENT_VERSION, accepted: true });
    expect((await me.client.post('/api/v1/me/consents', { policyVersion: 'old-1' })).body.error.code).toBe(
      'CONSENT_VERSION_OUTDATED'
    );

    expect((await me.client.post('/api/v1/me/feedback', { kind: 'BROKEN', message: 'Hi' })).status).toBe(400);
    const fb = await me.client.post('/api/v1/me/feedback', {
      kind: 'BROKEN',
      message: 'The planner calendar skips a day.',
      route: '/app/planner',
    });
    expect(fb.status).toBe(201);
    expect(
      (
        await me.client.post('/api/v1/me/feature-interest', {
          feature: 'OPPORTUNITIES',
          options: ['Reminders to post'],
        })
      ).status
    ).toBe(400);
    const interest = await me.client.post('/api/v1/me/feature-interest', {
      feature: 'INSTAGRAM_AUTOMATIONS',
      options: ['Reminders to post', 'Tracking brand mentions'],
      note: 'DM replies too',
    });
    expect(interest.body).toMatchObject({
      feature: 'INSTAGRAM_AUTOMATIONS',
      options: ['Reminders to post', 'Tracking brand mentions'],
    });
    await me.client.post('/api/v1/me/feature-interest', {
      feature: 'INSTAGRAM_AUTOMATIONS',
      options: ['Something else'],
    });
    expect((await me.client.get('/api/v1/me/feature-interest')).body.items).toEqual([
      expect.objectContaining({ feature: 'INSTAGRAM_AUTOMATIONS', options: ['Something else'], note: null }),
    ]);

    // Nav counts and search.
    const asker = await publishedCreator(a, admin.client, { name: 'Search Asker' });
    await asker.client.post('/api/v1/me/connection-requests', { slug: me.slug });
    await me.client.post('/api/v1/me/deals/quick', {
      brandName: 'Test Brand Zebra Cafe',
      ask: 'Zebra launch reel',
      budgetPaise: 100_000,
    });
    const nav = NavCounts.parse((await me.client.get('/api/v1/me/nav-counts')).body);
    expect(nav).toMatchObject({ incomingConnections: 1, unreadNotifications: 1, newEnquiries: 0 });
    const found = MeSearchResults.parse((await me.client.get('/api/v1/me/search?q=zebra')).body);
    expect(found.items.map((i) => i.kind).sort()).toEqual(['BRAND', 'DEAL']);
    expect(MeSearchResults.parse((await asker.client.get('/api/v1/me/search?q=zebra')).body).items).toEqual([]);
    expect(MeSearchResults.parse((await me.client.get('/api/v1/me/search?q=search%20asker')).body).items).toEqual([
      expect.objectContaining({ kind: 'CREATOR', title: 'Search Asker' }),
    ]);
  });
});

describe('kill switches and feature flags', () => {
  it('pause the directory, requests, the brand form, uploads and outgoing email, then resume', async () => {
    const me = await publishedCreator(a, admin.client, { name: 'Switch Creator' });
    const other = await publishedCreator(a, admin.client, { name: 'Switch Other' });
    const visitor = await browser(a.app);

    await setFlag('directory', false);
    expect((await visitor.get('/api/v1/public/creators')).body.error.code).toBe('FEATURE_PAUSED');
    expect((await me.client.get('/api/v1/me/network/discover')).status).toBe(503);
    expect((await visitor.get(`/api/v1/public/creators/${me.slug}`)).status).toBe(200);
    await setFlag('directory', true);
    expect((await visitor.get('/api/v1/public/creators')).status).toBe(200);

    await setFlag('connection_requests', false);
    expect((await me.client.post('/api/v1/me/connection-requests', { slug: other.slug })).status).toBe(503);
    await setFlag('connection_requests', true);
    expect((await me.client.post('/api/v1/me/connection-requests', { slug: other.slug })).status).toBe(201);

    await setFlag('brand_enquiries', false);
    expect((await visitor.post('/api/v1/public/brand-enquiries', brandForm())).body.error.code).toBe('FEATURE_PAUSED');
    await setFlag('brand_enquiries', true);

    await setFlag('uploads', false);
    expect(
      (await me.client.post('/api/v1/me/uploads', { purpose: 'AVATAR', contentType: 'image/png', bytes: 1000 })).status
    ).toBe(503);
    await setFlag('uploads', true);

    // Outgoing email paused: the email stays queued (not failed), then goes out when switched back on.
    await setFlag('outgoing_email', false);
    a.mail.sent.length = 0;
    const form = brandForm();
    expect((await visitor.post('/api/v1/public/brand-enquiries', form)).status).toBe(201);
    await a.drain();
    expect(a.mail.sent).toEqual([]);
    const log = await a.db
      .selectFrom('email_log')
      .select(['id', 'status', 'job_id'])
      .where('template', '=', 'brand_enquiry_received')
      .orderBy('created_at', 'desc')
      .executeTakeFirstOrThrow();
    expect(log.status).toBe('QUEUED');
    const job = await a.db
      .selectFrom('jobs')
      .select(['status', 'attempts'])
      .where('id', '=', log.job_id as string)
      .executeTakeFirstOrThrow();
    expect(job).toEqual({ status: 'QUEUED', attempts: 0 });
    await setFlag('outgoing_email', true);
    await a.db
      .updateTable('jobs')
      // A minute back: the database container's clock may lag the host's.
      .set({ run_at: new Date(Date.now() - 60_000) })
      .where('id', '=', log.job_id as string)
      .execute();
    await a.drain();
    expect(a.mail.sent.filter((m) => m.to === form.email)).toHaveLength(1);

    // A stale version is refused; every change is audited.
    const stale = await admin.client.patch('/api/v1/admin/feature-flags/directory', {
      version: 1,
      enabled: true,
      reason: 'x stale',
    });
    expect(stale.status).toBe(409);
    const audits = await a.db
      .selectFrom('audit_log')
      .select('subject_id')
      .where('action', '=', 'flag.update')
      .execute();
    expect(new Set(audits.map((x) => x.subject_id))).toEqual(
      new Set(['directory', 'connection_requests', 'brand_enquiries', 'uploads', 'outgoing_email'])
    );
  });
});

describe('opportunities', () => {
  it('are hidden behind the flag, real listings only, apply / withdraw / shortlist / close', async () => {
    const me = await publishedCreator(a, admin.client, { name: 'Opportunity Creator' });
    const draftOnly = await claimedCreator(a, admin.client);
    expect((await me.client.get('/api/v1/me/opportunities')).body.error.code).toBe('FEATURE_OFF');
    expect(MeFeatureFlags.parse((await me.client.get('/api/v1/me/feature-flags')).body).flags.opportunities).toBe(
      false
    );
    await setFlag('opportunities', false, [me.userId, draftOnly.userId]);
    expect(MeFeatureFlags.parse((await me.client.get('/api/v1/me/feature-flags')).body).flags.opportunities).toBe(true);
    expect(OpportunityPage.parse((await me.client.get('/api/v1/me/opportunities')).body).items).toEqual([]);

    const listing = {
      brandDisplayName: 'Test Brand Hotel',
      title: 'Hotel staycation reels',
      description: 'Two reels about a weekend staycation at our Raipur hotel.',
      cities: ['Raipur'],
      budgetMinPaise: 1_000_000,
      budgetMaxPaise: 2_500_000,
      applyBy: '2099-01-31',
    };
    expect(
      (await admin.client.post('/api/v1/admin/opportunities', { ...listing, categorySlugs: ['no-such-category'] }))
        .status
    ).toBe(400);
    const created = await admin.client.post('/api/v1/admin/opportunities', {
      ...listing,
      categorySlugs: ['travel-and-tourism'],
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body).toMatchObject({ status: 'DRAFT', budget: { text: '₹10,000 to ₹25,000' } });
    expect(OpportunityPage.parse((await me.client.get('/api/v1/me/opportunities')).body).items).toEqual([]);
    const published = await admin.client.post(`/api/v1/admin/opportunities/${created.body.id}/publish`, {
      version: created.body.version,
    });
    expect(published.body.status).toBe('OPEN');
    expect(OpportunityPage.parse((await me.client.get('/api/v1/me/opportunities')).body).items).toEqual([
      expect.objectContaining({
        title: 'Hotel staycation reels',
        applyOpen: true,
        myApplication: null,
        categories: [{ slug: 'travel-and-tourism', label: 'Travel and Tourism' }],
      }),
    ]);

    const pitch = 'I make travel reels around Chhattisgarh every week.';
    const id = created.body.id as string;
    expect((await draftOnly.client.post(`/api/v1/me/opportunities/${id}/apply`, { pitch })).body.error.code).toBe(
      'PUBLISH_FIRST'
    );
    const applied = await me.client.post(`/api/v1/me/opportunities/${id}/apply`, { pitch });
    expect(applied.status).toBe(201);
    const app = OpportunityApplicationDto.parse(applied.body);
    expect((await me.client.post(`/api/v1/me/opportunities/${id}/apply`, { pitch })).status).toBe(200);
    expect((await me.client.post(`/api/v1/me/opportunity-applications/${app.id}/withdraw`)).body.status).toBe(
      'WITHDRAWN'
    );
    expect((await me.client.post(`/api/v1/me/opportunities/${id}/apply`, { pitch })).status).toBe(201);
    const shortlisted = await admin.client.post(`/api/v1/admin/opportunity-applications/${app.id}/status`, {
      status: 'SHORTLISTED',
    });
    expect(shortlisted.body.items[0]).toMatchObject({ status: 'SHORTLISTED', creator: { slug: me.slug } });
    expect((await me.client.get('/api/v1/me/opportunity-applications')).body.items[0]).toMatchObject({
      status: 'SHORTLISTED',
    });

    // After the apply-by date: 422 APPLY_CLOSED. Closed listings leave the list but stay visible to applicants.
    const cur = (await admin.client.get(`/api/v1/admin/opportunities/${id}`)).body;
    const past = await admin.client.patch(`/api/v1/admin/opportunities/${id}`, {
      version: cur.version,
      applyBy: '2020-01-01',
    });
    expect(past.body.applyOpen).toBe(false);
    const late = await publishedCreator(a, admin.client, { name: 'Late Creator' });
    await setFlag('opportunities', true);
    expect((await late.client.post(`/api/v1/me/opportunities/${id}/apply`, { pitch })).body.error.code).toBe(
      'APPLY_CLOSED'
    );
    await admin.client.post(`/api/v1/admin/opportunities/${id}/close`, { version: past.body.version });
    expect(OpportunityPage.parse((await late.client.get('/api/v1/me/opportunities')).body).items).toEqual([]);
    expect((await me.client.get(`/api/v1/me/opportunities/${id}`)).body.status).toBe('CLOSED');
    expect((await late.client.get(`/api/v1/me/opportunities/${id}`)).status).toBe(404);
    await setFlag('opportunities', false, []);
  });
});

describe('brand enquiry pipeline rules', () => {
  it('closing needs a reason, only admins reopen, honeypot and consent are checked', async () => {
    const lm = await staffMember(a, ['LEAD_MANAGER'], 'Test Lead Two');
    const visitor = await browser(a.app);
    expect((await visitor.post('/api/v1/public/brand-enquiries', brandForm({ website_hp: 'bot' }))).status).toBe(400);
    expect(
      (await visitor.post('/api/v1/public/brand-enquiries', brandForm({ consentVersion: 'old' }))).body.error.code
    ).toBe('CONSENT_VERSION_OUTDATED');
    const ref = (await visitor.post('/api/v1/public/brand-enquiries', brandForm())).body.reference as string;
    const lead = (await lm.client.get(`/api/v1/admin/brand-enquiries?q=${ref}`)).body.items[0];
    expect(lead).toMatchObject({ reference: ref, lookingFor: 'Not sure, please suggest' });
    const noReason = await lm.client.patch(`/api/v1/admin/brand-enquiries/${lead.id}`, {
      version: lead.version,
      status: 'CLOSED',
    });
    expect(noReason.body.error.fields).toEqual({ closeReason: 'Choose a reason to close.' });
    const closed = await lm.client.patch(`/api/v1/admin/brand-enquiries/${lead.id}`, {
      version: lead.version,
      status: 'CLOSED',
      closeReason: 'NO_RESPONSE',
    });
    expect(closed.body).toMatchObject({ status: 'CLOSED', closeReason: 'NO_RESPONSE', allowedNext: [] });
    expect(
      (
        await lm.client.patch(`/api/v1/admin/brand-enquiries/${lead.id}`, {
          version: closed.body.version,
          status: 'REVIEWING',
        })
      ).status
    ).toBe(403);
    const byAdmin = await admin.client.patch(`/api/v1/admin/brand-enquiries/${lead.id}`, {
      version: closed.body.version,
      status: 'REVIEWING',
    });
    expect(byAdmin.body).toMatchObject({ status: 'REVIEWING', closeReason: null });
    expect(
      (await lm.client.post(`/api/v1/admin/brand-enquiries/${lead.id}/route`, { creatorIds: [randomUUID()] })).status
    ).toBe(400);
    // A reviewer has no access to brand enquiries.
    const rv = await staffMember(a, ['REVIEWER']);
    expect((await rv.client.get('/api/v1/admin/brand-enquiries')).status).toBe(403);
  });
});
