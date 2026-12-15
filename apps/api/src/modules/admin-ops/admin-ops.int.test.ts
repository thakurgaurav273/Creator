import { randomUUID } from 'node:crypto';
import {
  AdminAuditPage,
  AdminCategoryList,
  AdminCreatorDetail,
  AdminCreatorPage,
  AdminEmailLogPage,
  AdminHealth,
  AdminOverview,
  AdminReportPage,
  AdminSearchResults,
  AdminStaffList,
  CONSENT_VERSION,
  PlatformRules,
  SafetyCaseDetail,
} from '@grovyn/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  browser,
  claimedCreator,
  createTestApp,
  publishedCreator,
  staffMember,
  totp,
  type TestApp,
} from '../../../test/app';
import { createTestDatabase, type TestDatabase } from '../../../test/db';

// P7 admin console APIs (FRONTEND_CONTRACT §7.3; ADR-017): permissions, creators (badge, suspend with step-up,
// ownership checks, notes, CSV, take-down), trust and safety (reports → case → decision with real effects),
// overview/search/health, email log and templates, audit log, team, settings (rules really apply), inboxes.

let t: TestDatabase;
let a: TestApp;
type Staff = Awaited<ReturnType<typeof staffMember>>;
let admin: Staff;

beforeAll(async () => {
  t = await createTestDatabase();
  a = await createTestApp(t);
  admin = await staffMember(a, ['SUPER_ADMIN'], 'Test Console Admin');
});
afterAll(async () => t?.drop());

/** Password + a fresh code: elevates the session for 5 minutes. */
async function stepUp(s: Staff) {
  a.advanceTotp(30);
  const r = await s.client.post('/api/v1/admin/auth/step-up', {
    password: s.password,
    code: await totp(s.secret, a.totpNow()),
  });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
}

const enquiry = (over: Record<string, unknown> = {}) => ({
  submissionId: randomUUID(),
  name: 'Test Brand Contact',
  company: 'Test Brand Co',
  email: `contact.${randomUUID().slice(0, 8)}@brand.example`,
  city: 'Raipur',
  industry: 'Other',
  creatorCategory: 'Food and Culinary',
  budget: 'Not sure yet',
  timeline: 'This month',
  message: 'Looking for two creators for a food festival in Raipur.',
  consentVersion: CONSENT_VERSION,
  ...over,
});

describe('permissions', () => {
  it('follow the admin panel’s role map on the server', async () => {
    const reviewer = await staffMember(a, ['REVIEWER']);
    const leads = await staffMember(a, ['LEAD_MANAGER']);
    const support = await staffMember(a, ['SUPPORT']);
    expect((await reviewer.client.get('/api/v1/admin/insights')).status).toBe(403);
    expect((await reviewer.client.get('/api/v1/admin/creators')).status).toBe(200);
    expect((await leads.client.get('/api/v1/admin/creators')).status).toBe(403);
    expect((await leads.client.get('/api/v1/admin/overview')).status).toBe(200);
    expect((await support.client.get('/api/v1/admin/safety-cases')).status).toBe(403);
    expect((await reviewer.client.get('/api/v1/admin/safety-cases')).status).toBe(200);
    expect((await reviewer.client.get('/api/v1/admin/staff')).status).toBe(403);
    expect((await reviewer.client.get('/api/v1/admin/audit-log')).status).toBe(403);
    expect((await support.client.get('/api/v1/admin/privacy-requests')).status).toBe(403);
    // Creators cannot reach the console at all.
    const creator = await claimedCreator(a, admin.client);
    expect((await creator.client.get('/api/v1/admin/overview')).status).toBe(401);
  });
});

describe('creators', () => {
  it('badge, ownership checks, notes, suspend with step-up, reinstate, CSV and take-down', async () => {
    const c = await publishedCreator(a, admin.client, { name: 'Console Creator', patch: { city: 'Bhilai' } });
    const visitor = await browser(a.app);
    const page = AdminCreatorPage.parse(
      (await admin.client.get('/api/v1/admin/creators?filter=published&q=console')).body
    );
    expect(page.items).toEqual([
      expect.objectContaining({
        id: c.profileId,
        profileStatus: 'PUBLISHED',
        accountStatus: 'ACTIVE',
        foundingBadge: false,
      }),
    ]);
    let d = AdminCreatorDetail.parse(
      (
        await admin.client.put(`/api/v1/admin/creators/${c.profileId}/founding-badge`, {
          granted: true,
          reason: 'Founding batch, Bhilai',
        })
      ).body
    );
    expect(d.foundingBadge).toBe(true);
    expect((await visitor.get(`/api/v1/public/creators/${c.slug}`)).body.foundingBadgeAt).not.toBeNull();

    const social = d.socials[0];
    expect(social?.ownershipStatus).toBe('ADDED_BY_CREATOR');
    d = AdminCreatorDetail.parse(
      (
        await admin.client.post(`/api/v1/admin/social-accounts/${social?.id}/ownership-check`, {
          method: 'BIO_CODE',
          note: 'Code GRV42 in bio on 14 Dec',
        })
      ).body
    );
    expect(d.socials[0]).toMatchObject({
      ownershipStatus: 'OWNERSHIP_CHECKED',
      ownershipMethod: 'BIO_CODE',
      checkedBy: { name: 'Test Console Admin' },
    });
    expect(d.ownershipChecked).toEqual({ checked: 1, total: 1 });
    d = AdminCreatorDetail.parse(
      (await admin.client.delete(`/api/v1/admin/social-accounts/${social?.id}/ownership-check`)).body
    );
    expect(d.socials[0]?.ownershipStatus).toBe('ADDED_BY_CREATOR');
    d = AdminCreatorDetail.parse(
      (await admin.client.post(`/api/v1/admin/creators/${c.profileId}/notes`, { body: 'Met at the Bhilai meetup.' }))
        .body
    );
    expect(d.notes).toEqual([
      expect.objectContaining({
        body: 'Met at the Bhilai meetup.',
        author: { id: admin.userId, name: 'Test Console Admin' },
      }),
    ]);
    expect(JSON.stringify(d)).not.toMatch(/verified/i);

    // Suspension needs a fresh step-up; it ends the creator's sessions and hides the profile.
    const fresh = await staffMember(a, ['ADMIN'], 'Test Fresh Admin');
    const noStep = await fresh.client.post(`/api/v1/admin/creators/${c.profileId}/suspend`, {
      reason: 'Impersonation report',
    });
    expect(noStep.body.error.code).toBe('STEP_UP_REQUIRED');
    await stepUp(fresh);
    a.mail.sent.length = 0;
    d = AdminCreatorDetail.parse(
      (await fresh.client.post(`/api/v1/admin/creators/${c.profileId}/suspend`, { reason: 'Impersonation report' }))
        .body
    );
    expect(d).toMatchObject({
      accountStatus: 'SUSPENDED',
      suspension: { reason: 'Impersonation report', by: { name: 'Test Fresh Admin' } },
    });
    expect((await c.client.get('/api/v1/me')).status).toBe(401);
    const blocked = await (await browser(a.app)).post('/api/v1/auth/login', { email: c.email, password: c.password });
    expect(blocked.body.error.code).toBe('ACCOUNT_SUSPENDED');
    expect((await visitor.get(`/api/v1/public/creators/${c.slug}`)).status).toBe(404);
    await a.drain();
    expect(
      a.mail.sent.filter((m) => m.to === c.email && m.subject === 'Your Grovyn account is suspended')
    ).toHaveLength(1);
    expect((await fresh.client.post(`/api/v1/admin/creators/${c.profileId}/suspend`, { reason: 'Again' })).status).toBe(
      422
    );
    d = AdminCreatorDetail.parse(
      (await fresh.client.post(`/api/v1/admin/creators/${c.profileId}/reinstate`, { reason: 'Appeal accepted' })).body
    );
    expect(d.accountStatus).toBe('ACTIVE');
    const back = await browser(a.app);
    expect((await back.post('/api/v1/auth/login', { email: c.email, password: c.password })).status).toBe(200);

    // CSV export: export permission and step-up; no private fields; audited.
    expect((await admin.client.get('/api/v1/admin/creators/export.csv')).status).toBe(403);
    await stepUp(admin);
    const csv = await admin.client.get('/api/v1/admin/creators/export.csv');
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/^text\/csv/);
    expect(csv.text.split('\r\n')[0]).toBe('creator_id,name,slug,category,city,profile_status,account_status');
    expect(csv.text).toContain(`${c.profileId},Console Creator,${c.slug}`);
    expect(csv.text).not.toContain(c.email);

    // Take-down and restore.
    a.mail.sent.length = 0;
    d = AdminCreatorDetail.parse(
      (
        await admin.client.post(`/api/v1/admin/profiles/${c.profileId}/hide`, {
          version: d.version,
          reason: 'Portfolio shows work by someone else.',
        })
      ).body
    );
    expect(d).toMatchObject({
      profileStatus: 'HIDDEN_BY_ADMIN',
      hiddenReason: 'Portfolio shows work by someone else.',
    });
    expect((await visitor.get(`/api/v1/public/creators/${c.slug}`)).status).toBe(404);
    await a.drain();
    expect(
      a.mail.sent.filter((m) => m.to === c.email && m.subject === 'Your Grovyn profile has been taken down')
    ).toHaveLength(1);
    d = AdminCreatorDetail.parse(
      (
        await admin.client.post(`/api/v1/admin/profiles/${c.profileId}/restore`, {
          version: d.version,
          reason: 'Fixed by the creator',
        })
      ).body
    );
    expect(d.profileStatus).toBe('PUBLISHED');
    expect(d.history.map((h) => h.action)).toEqual(
      expect.arrayContaining(['profile.hide', 'profile.restore', 'creator.suspend', 'creator.reinstate'])
    );
  });
});

describe('trust and safety', () => {
  it('reports become cases; decisions record a reason and take effect', async () => {
    const c = await publishedCreator(a, admin.client, { name: 'Reported Creator' });
    const visitor = await browser(a.app);
    for (const reason of ['STOLEN_CONTENT', 'MISLEADING_FIGURES']) {
      const r = await visitor.post('/api/v1/public/reports', {
        target: { type: 'CREATOR', slug: c.slug },
        reason,
        details: 'Seen elsewhere',
      });
      expect(r.status).toBe(201);
    }
    const reports = AdminReportPage.parse(
      (await admin.client.get('/api/v1/admin/reports?status=OPEN')).body
    ).items.filter((r) => r.targetId === c.profileId);
    expect(reports).toHaveLength(2);
    expect(reports[0]).toMatchObject({ targetLabel: `Reported Creator (${c.slug})`, reporter: 'Visitor', case: null });

    let cs = SafetyCaseDetail.parse(
      (
        await admin.client.post('/api/v1/admin/safety-cases', {
          type: 'STOLEN_CONTENT',
          severity: 'HIGH',
          subjectType: 'CREATOR',
          subjectId: c.profileId,
          evidence: ['Original post: https://example.com/original'],
          reportIds: reports.map((r) => r.id),
        })
      ).body
    );
    expect(cs).toMatchObject({
      reference: expect.stringMatching(/^TS-\d{4}$/),
      status: 'OPEN',
      subject: { label: `Reported Creator (${c.slug})` },
    });
    expect(cs.reports.every((r) => r.status === 'IN_REVIEW')).toBe(true);
    expect((await admin.client.post(`/api/v1/admin/reports/${reports[0]?.id}/dismiss`, { note: 'dup' })).status).toBe(
      422
    );
    cs = SafetyCaseDetail.parse(
      (
        await admin.client.patch(`/api/v1/admin/safety-cases/${cs.id}`, {
          version: cs.version,
          status: 'INVESTIGATING',
          addEvidence: ['Creator replied by email'],
        })
      ).body
    );
    expect(cs).toMatchObject({
      status: 'INVESTIGATING',
      evidence: ['Original post: https://example.com/original', 'Creator replied by email'],
    });
    const wrongSubject = await admin.client.post(`/api/v1/admin/safety-cases/${cs.id}/decision`, {
      version: cs.version,
      action: 'BLOCK_BRAND',
      reason: 'Not for creators at all.',
    });
    expect(wrongSubject.status).toBe(400);
    const shortReason = await admin.client.post(`/api/v1/admin/safety-cases/${cs.id}/decision`, {
      version: cs.version,
      action: 'WARNING',
      reason: 'short',
    });
    expect(shortReason.status).toBe(400);
    const work = await a.db
      .selectFrom('portfolio_items')
      .select('id')
      .where('creator_id', '=', c.profileId)
      .executeTakeFirstOrThrow();
    cs = SafetyCaseDetail.parse(
      (
        await admin.client.post(`/api/v1/admin/safety-cases/${cs.id}/decision`, {
          version: cs.version,
          action: 'REMOVE_CONTENT',
          reason: 'The reel belongs to another creator.',
          portfolioItemId: work.id,
        })
      ).body
    );
    expect(cs).toMatchObject({
      status: 'ACTION_TAKEN',
      canDecide: false,
      decision: { action: 'REMOVE_CONTENT', contentId: work.id, by: { name: 'Test Console Admin' } },
    });
    expect(
      cs.reports.every((r) => r.status === 'ACTIONED' && r.resolutionNote === 'The reel belongs to another creator.')
    ).toBe(true);
    expect((await visitor.get(`/api/v1/public/creators/${c.slug}`)).body.work).toEqual([]);

    // An appeal reopens the case; suspending needs step-up.
    cs = SafetyCaseDetail.parse(
      (await admin.client.patch(`/api/v1/admin/safety-cases/${cs.id}`, { version: cs.version, status: 'APPEALED' }))
        .body
    );
    const fresh = await staffMember(a, ['ADMIN']);
    const suspend = await fresh.client.post(`/api/v1/admin/safety-cases/${cs.id}/decision`, {
      version: cs.version,
      action: 'SUSPEND_ACCOUNT',
      reason: 'Repeated stolen content.',
    });
    expect(suspend.body.error.code).toBe('STEP_UP_REQUIRED');
    cs = SafetyCaseDetail.parse(
      (
        await fresh.client.post(`/api/v1/admin/safety-cases/${cs.id}/decision`, {
          version: cs.version,
          action: 'NO_ACTION',
          reason: 'Appeal upheld: licence shown.',
        })
      ).body
    );
    expect(cs.status).toBe('DISMISSED');

    // Block a brand: their later enquiries are stored but never routed, and they are not told.
    const form = enquiry({
      name: 'Spam Sender',
      company: 'Test Brand Spam',
      email: 'spam@spam-brand.example',
      message: 'Pay a registration fee of Rs 5000 to get featured in our campaign.',
    });
    const ref = (await visitor.post('/api/v1/public/brand-enquiries', form)).body.reference as string;
    const lead = (await admin.client.get(`/api/v1/admin/brand-enquiries?q=${ref}`)).body.items[0];
    let bc = SafetyCaseDetail.parse(
      (
        await admin.client.post('/api/v1/admin/safety-cases', {
          type: 'SUSPICIOUS_ENQUIRY',
          subjectType: 'BRAND_ENQUIRY',
          subjectId: lead.id,
        })
      ).body
    );
    bc = SafetyCaseDetail.parse(
      (
        await admin.client.post(`/api/v1/admin/safety-cases/${bc.id}/decision`, {
          version: bc.version,
          action: 'BLOCK_BRAND',
          reason: 'Asks creators for money upfront.',
        })
      ).body
    );
    expect(bc.status).toBe('ACTION_TAKEN');
    expect((await admin.client.get(`/api/v1/admin/brand-enquiries/${lead.id}`)).body).toMatchObject({
      status: 'NOT_QUALIFIED',
      closeReason: 'SPAM',
      blocked: true,
    });
    const again = await visitor.post('/api/v1/public/brand-enquiries', {
      ...form,
      submissionId: randomUUID(),
      creatorCategory: 'Music',
    });
    expect(again.status).toBe(201);
    const second = (await admin.client.get(`/api/v1/admin/brand-enquiries?q=${again.body.reference}`)).body.items[0];
    expect(second.status).toBe('NOT_QUALIFIED');
    expect(
      (await admin.client.post(`/api/v1/admin/brand-enquiries/${second.id}/route`, { creatorIds: [c.profileId] }))
        .status
    ).toBe(422);
  });
});

describe('overview, search, health, email, audit', () => {
  it('counts real rows, filters search by permission, reports UNKNOWN where nothing is measured', async () => {
    await publishedCreator(a, admin.client, { name: 'Overview Creator' });
    const ov = AdminOverview.parse((await admin.client.get('/api/v1/admin/overview?range=all')).body);
    expect(ov.backlog.publishedProfiles).toBeGreaterThan(0);
    expect(ov.activity.applicationsReceived).toBeGreaterThanOrEqual(ov.funnels.applications.approved);
    expect(ov.activity.medianHoursToDecision).not.toBeNull();
    expect(ov.attention.every((x) => x.count > 0)).toBe(true);
    const lm = await staffMember(a, ['LEAD_MANAGER']);
    const s1 = AdminSearchResults.parse((await admin.client.get('/api/v1/admin/search?q=Overview%20Creator')).body);
    expect(s1.items.map((i) => i.kind)).toEqual(expect.arrayContaining(['CREATOR', 'APPLICATION']));
    expect(
      AdminSearchResults.parse((await lm.client.get('/api/v1/admin/search?q=Overview%20Creator')).body).items
    ).toEqual([]);
    const h = AdminHealth.parse((await admin.client.get('/api/v1/admin/health')).body);
    expect(h.checks.find((c) => c.name === 'Database')?.status).toBe('OK');
    expect(h.checks.find((c) => c.name === 'File storage')).toEqual({
      name: 'File storage',
      status: 'UNKNOWN',
      detail: 'Not measured',
    });

    // Email: preview, "send test to me", and a real retry of a failed email.
    const preview = (await admin.client.get('/api/v1/admin/email-templates/profile_hidden/preview')).body;
    expect(preview).toMatchObject({
      key: 'profile_hidden',
      version: 1,
      subject: 'Your Grovyn profile has been taken down',
    });
    expect((await admin.client.get('/api/v1/admin/email-templates/nope/preview')).status).toBe(404);
    a.mail.sent.length = 0;
    expect((await admin.client.post('/api/v1/admin/email-templates/notification/test')).body).toMatchObject({
      status: 'QUEUED',
    });
    await a.drain();
    expect(
      a.mail.sent.filter((m) => m.to === admin.email && m.subject === 'New brand enquiry from Test Brand 001')
    ).toHaveLength(1);
    a.mail.failNext = 100;
    const visitor = await browser(a.app);
    const form = enquiry({ email: 'retry@retry-brand.example', company: 'Test Brand Retry', creatorCategory: 'Music' });
    expect((await visitor.post('/api/v1/public/brand-enquiries', form)).status).toBe(201);
    for (let i = 0; i < 6; i++) {
      await a.db
        .updateTable('jobs')
        .set({ run_at: new Date(Date.now() - 60_000) })
        .where('status', '=', 'QUEUED')
        .where('type', '=', 'email.send')
        .execute();
      await a.drain();
    }
    a.mail.failNext = 0;
    const failed = AdminEmailLogPage.parse(
      (await admin.client.get('/api/v1/admin/email-log?filter=problems')).body
    ).items.find((e) => e.template === 'brand_enquiry_received');
    expect(failed).toMatchObject({ status: 'FAILED', attempts: 5, to: expect.stringContaining('***') });
    expect((await admin.client.post(`/api/v1/admin/email-log/${failed?.id}/retry`)).body).toEqual({
      emailLogId: failed?.id,
      status: 'QUEUED',
    });
    await a.drain();
    expect(a.mail.sent.filter((m) => m.to === 'retry@retry-brand.example')).toHaveLength(1);
    expect((await admin.client.post(`/api/v1/admin/email-log/${failed?.id}/retry`)).status).toBe(422);

    const audit = AdminAuditPage.parse(
      (await admin.client.get('/api/v1/admin/audit-log?category=DECISIONS&limit=2')).body
    );
    expect(audit.items).toHaveLength(2);
    expect(audit.nextCursor).not.toBeNull();
    const next = AdminAuditPage.parse(
      (await admin.client.get(`/api/v1/admin/audit-log?category=DECISIONS&limit=2&cursor=${audit.nextCursor}`)).body
    );
    expect(next.items[0]?.id).not.toBe(audit.items[0]?.id);
    expect(JSON.stringify(audit)).not.toMatch(/password|token/i);
  });
});

describe('team', () => {
  it('invites with step-up, keeps one super admin, signs people out', async () => {
    const boss = await staffMember(a, ['SUPER_ADMIN'], 'Test Boss');
    const invite = { name: 'New Helper', email: 'helper@example.com', roles: ['SUPPORT'] };
    expect((await boss.client.post('/api/v1/admin/staff/invitations', invite)).status).toBe(403);
    await stepUp(boss);
    a.mail.sent.length = 0;
    const inv = await boss.client.post('/api/v1/admin/staff/invitations', invite);
    expect(inv.status).toBe(201);
    await a.drain();
    expect(a.mail.sent.filter((m) => m.to === 'helper@example.com')).toHaveLength(1);
    const list = AdminStaffList.parse((await boss.client.get('/api/v1/admin/staff')).body);
    expect(list.items.find((m) => m.email === 'helper@example.com')).toMatchObject({
      status: 'INVITED',
      mfaEnabled: false,
      roles: ['SUPPORT'],
    });
    expect(
      (await boss.client.patch(`/api/v1/admin/staff/${inv.body.id}`, { status: 'ACTIVE', reason: 'test' })).status
    ).toBe(422);

    // Demote every other super admin; the last one cannot be demoted or suspended.
    const supers = list.items.filter(
      (m) => m.status === 'ACTIVE' && m.roles.includes('SUPER_ADMIN') && m.id !== boss.userId
    );
    for (const m of supers)
      expect(
        (await boss.client.patch(`/api/v1/admin/staff/${m.id}`, { roles: ['ADMIN'], reason: 'Least privilege' })).status
      ).toBe(200);
    expect(
      (await boss.client.patch(`/api/v1/admin/staff/${boss.userId}`, { roles: ['ADMIN'], reason: 'oops' })).body.error
        .code
    ).toBe('LAST_SUPER_ADMIN');
    expect(
      (await boss.client.patch(`/api/v1/admin/staff/${boss.userId}`, { status: 'SUSPENDED', reason: 'oops' })).body
        .error.code
    ).toBe('LAST_SUPER_ADMIN');
    for (const m of supers)
      await boss.client.patch(`/api/v1/admin/staff/${m.id}`, { roles: ['SUPER_ADMIN'], reason: 'Restore' });

    // Suspending a member signs them out.
    const member = await staffMember(a, ['SUPPORT'], 'Test Support');
    expect((await member.client.get('/api/v1/admin/me')).status).toBe(200);
    const sus = await boss.client.patch(`/api/v1/admin/staff/${member.userId}`, {
      status: 'SUSPENDED',
      reason: 'Left the team',
    });
    expect(sus.body.status).toBe('SUSPENDED');
    expect((await member.client.get('/api/v1/admin/me')).status).toBe(401);
    expect((await boss.client.get(`/api/v1/admin/staff/${boss.userId}/sessions`)).body.items).toEqual([
      expect.objectContaining({ current: true }),
    ]);
    expect((await boss.client.post(`/api/v1/admin/staff/${boss.userId}/sessions/revoke-all`)).body).toEqual({
      revoked: 0,
    });
    expect((await boss.client.get('/api/v1/admin/login-events')).body.items[0]).toMatchObject({ success: true });
  });
});

describe('settings', () => {
  it('lists edit real data, are audited, and the profile-check rule really applies', async () => {
    let cats = AdminCategoryList.parse((await admin.client.get('/api/v1/admin/categories')).body);
    expect(cats.items).toHaveLength(18);
    expect((await admin.client.post('/api/v1/admin/categories', { label: 'food and culinary' })).status).toBe(400);
    cats = AdminCategoryList.parse((await admin.client.post('/api/v1/admin/categories', { label: 'Podcasting' })).body);
    const pod = cats.items.find((x) => x.label === 'Podcasting');
    expect(pod).toMatchObject({ slug: 'podcasting', active: true, subcategories: [] });
    await admin.client.post(`/api/v1/admin/categories/${pod?.id}/subcategories`, { label: 'Interviews' });
    cats = AdminCategoryList.parse(
      (await admin.client.patch(`/api/v1/admin/categories/${pod?.id}`, { active: false })).body
    );
    expect(cats.items.find((x) => x.id === pod?.id)).toMatchObject({
      active: false,
      subcategories: [expect.objectContaining({ slug: 'interviews' })],
    });
    const ref = (await (await browser(a.app)).get('/api/v1/public/reference')).body;
    expect(ref.categories.map((x: { slug: string }) => x.slug)).not.toContain('podcasting');

    const loc = (await admin.client.get('/api/v1/admin/locations')).body.items.find(
      (x: { slug: string }) => x.slug === 'raipur'
    );
    const hidden = await admin.client.patch(`/api/v1/admin/locations/${loc.id}`, { shownInForms: false });
    expect(hidden.body.items.find((x: { id: string }) => x.id === loc.id).shownInForms).toBe(false);
    await admin.client.patch(`/api/v1/admin/locations/${loc.id}`, { shownInForms: true });

    const rubric = (await admin.client.get('/api/v1/admin/review-rubric')).body.items as {
      key: string;
      label: string;
    }[];
    expect(rubric).toHaveLength(4);
    const put = await admin.client.put('/api/v1/admin/review-rubric', {
      items: [{ key: rubric[1]?.key, label: 'Category and location make sense' }, { label: 'At least 3 recent posts' }],
    });
    expect(put.body.items.map((x: { label: string }) => x.label)).toEqual([
      'Category and location make sense',
      'At least 3 recent posts',
    ]);
    expect(put.body.items[0].key).toBe(rubric[1]?.key);

    const tpl = await admin.client.put('/api/v1/admin/message-templates/REJECTION/OTHER', {
      body: 'Thank you for applying.',
    });
    expect(
      tpl.body.items.find((x: { key: string; kind: string }) => x.kind === 'REJECTION' && x.key === 'OTHER').body
    ).toBe('Thank you for applying.');
    expect((await admin.client.put('/api/v1/admin/message-templates/NOPE/OTHER', { body: 'x' })).status).toBe(404);
    const g = (await admin.client.get('/api/v1/admin/guidelines')).body;
    expect(g.text).not.toMatch(/verif/i);
    expect(
      (
        await admin.client.put('/api/v1/admin/guidelines', {
          version: g.version + 5,
          text: 'New community guidelines text here.',
        })
      ).status
    ).toBe(409);

    // With profile checks off, a new profile goes public at once (not marked as reviewed by Grovyn).
    let rules = PlatformRules.parse((await admin.client.get('/api/v1/admin/platform-rules')).body);
    expect(rules).toMatchObject({
      profileReview: true,
      ageCheck: true,
      resubmitCooldownDays: 30,
      deletionGraceDays: 14,
    });
    rules = PlatformRules.parse(
      (
        await admin.client.patch('/api/v1/admin/platform-rules', {
          version: rules.version,
          profileReview: false,
          reason: 'Beta week',
        })
      ).body
    );
    expect(rules.profileReview).toBe(false);
    const c = await claimedCreator(a, admin.client);
    const profile = (await c.client.get('/api/v1/me/profile')).body;
    await c.client.patch('/api/v1/me/profile', {
      version: profile.version,
      headline: 'Food from Durg',
      city: 'Durg',
      primaryCategory: 'food-and-culinary',
    });
    await c.client.post('/api/v1/me/portfolio', {
      kind: 'REEL',
      title: 'First reel',
      url: 'https://example.com/reel/2',
      isFeatured: true,
    });
    await c.client.post('/api/v1/me/socials', {
      platform: 'instagram',
      handle: '@durg.food',
      url: 'https://instagram.com/durg.food',
    });
    const pub = await c.client.post('/api/v1/me/profile/publish', {
      publicationConsent: true,
      consentVersion: CONSENT_VERSION,
    });
    expect(pub.status, JSON.stringify(pub.body)).toBe(200);
    expect(pub.body.status).toBe('PUBLISHED');
    const row = await a.db
      .selectFrom('creators')
      .select(['reviewed_by_grovyn_at', 'first_published_at'])
      .where('user_id', '=', c.userId)
      .executeTakeFirstOrThrow();
    expect(row.reviewed_by_grovyn_at).toBeNull();
    expect(row.first_published_at).not.toBeNull();
    await admin.client.patch('/api/v1/admin/platform-rules', {
      version: rules.version,
      profileReview: true,
      reason: 'Back to normal',
    });

    const net = (await admin.client.get('/api/v1/admin/network-settings')).body;
    expect(net).toMatchObject({ connectionRequestsPerDay: 20, collabRequestsPerDay: 10 });
    const patched = await admin.client.patch('/api/v1/admin/network-settings', {
      version: net.version,
      connectionRequestsPerDay: 25,
      reason: 'More room in beta',
    });
    expect(patched.body.connectionRequestsPerDay).toBe(25);
    expect((await admin.client.get('/api/v1/admin/retention-policy')).body.note).toBe(
      'Proposed · confirm with counsel'
    );
    const audits = await a.db.selectFrom('audit_log').select('action').where('category', '=', 'SETTINGS').execute();
    expect(audits.map((x) => x.action)).toEqual(
      expect.arrayContaining([
        'category.create',
        'subcategory.create',
        'category.update',
        'location.update',
        'rubric.update',
        'template.update',
        'rules.update',
        'network_settings.update',
      ])
    );
  });
});

describe('inboxes', () => {
  it('feedback, setup calls and feature interest reach staff', async () => {
    const c = await publishedCreator(a, admin.client, { name: 'Inbox Creator' });
    await c.client.post('/api/v1/me/feedback', {
      kind: 'IDEA',
      message: 'Add a WhatsApp share button.',
      contactOk: false,
    });
    expect(
      (await c.client.post('/api/v1/me/setup-call', { mode: 'PHONE', time: 'MORNING', phone: '9876501234' })).status
    ).toBeLessThan(300);
    await c.client.post('/api/v1/me/feature-interest', { feature: 'OPPORTUNITIES' });
    const fb = (await admin.client.get('/api/v1/admin/feedback')).body.items.find(
      (x: { message: string }) => x.message === 'Add a WhatsApp share button.'
    );
    expect(fb).toMatchObject({ kindLabel: 'An idea', email: null, creator: { slug: c.slug } });
    const calls = (await admin.client.get('/api/v1/admin/setup-call-requests')).body.items;
    expect(calls.find((x: { creator: { slug: string } }) => x.creator.slug === c.slug)).toMatchObject({
      phone: expect.stringContaining('9876501234'),
    });
    const interest = (await admin.client.get('/api/v1/admin/feature-interest')).body.items;
    expect(interest.find((x: { feature: string }) => x.feature === 'OPPORTUNITIES').count).toBeGreaterThanOrEqual(1);
    const lm = await staffMember(a, ['LEAD_MANAGER']);
    expect((await lm.client.get('/api/v1/admin/setup-call-requests')).status).toBe(403);
  });
});
