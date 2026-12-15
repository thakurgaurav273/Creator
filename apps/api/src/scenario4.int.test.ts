import { randomUUID } from 'node:crypto';
import {
  AdminLeadDetail,
  AdminLeadMatches,
  AdminLeadPage,
  BrandEnquirySubmitResponse,
  CONSENT_VERSION,
  InboxAcceptResponse,
  InboxEnquiryList,
  NotificationPage,
  TodayResponse,
} from '@grovyn/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { browser, createTestApp, publishedCreator, staffMember, type TestApp } from '../test/app';
import { createTestDatabase, type TestDatabase } from '../test/db';

// BUILD_SPEC §12 scenario 4 (half of the P7 gate): a brand posts a requirement → staff route it to a creator → the
// creator is notified → accepts → a deal with source GROVYN_ENQUIRY.

let t: TestDatabase;
let a: TestApp;

beforeAll(async () => {
  t = await createTestDatabase();
  a = await createTestApp(t);
});
afterAll(async () => t?.drop());

const brandForm = (over: Record<string, unknown> = {}) => ({
  submissionId: randomUUID(),
  name: 'Asha Verma',
  company: 'Test Brand Sunrise Foods',
  email: 'asha@sunrise-foods.example',
  phone: '9876543210',
  website: 'https://sunrise-foods.example',
  city: 'Raipur',
  industry: 'Food or FMCG brand',
  creatorCategory: 'Food and Culinary',
  budget: '₹25,000 to ₹1,00,000',
  timeline: 'In 1 to 3 months',
  message: 'Two Reels showing our new masala range, shot at our Raipur outlet.',
  consentVersion: CONSENT_VERSION,
  website_hp: '',
  source: 'landing',
  ...over,
});

describe('scenario 4: brand enquiry → routed → notified → accepted → deal', () => {
  it('runs end to end', async () => {
    const reviewer = (await staffMember(a, ['REVIEWER'])).client;
    const leads = await staffMember(a, ['LEAD_MANAGER'], 'Test Lead Manager');
    const creator = await publishedCreator(a, reviewer, {
      name: 'Meera Cooks',
      patch: {
        city: 'Raipur',
        districtSlug: 'raipur',
        stateGstCode: '22',
        countryCode: 'IN',
        primaryCategory: 'food-and-culinary',
      },
    });
    a.mail.sent.length = 0;

    // 1. The brand posts a requirement (directory form with a shortlist). The submissionId makes a retry safe.
    const visitor = await browser(a.app);
    const form = brandForm({ creatorSlugs: [creator.slug, 'no-such-creator'], source: 'directory' });
    const sent = await visitor.post('/api/v1/public/brand-enquiries', form).set('Idempotency-Key', form.submissionId);
    expect(sent.status).toBe(201);
    const { reference } = BrandEnquirySubmitResponse.parse(sent.body);
    expect(reference).toMatch(/^GRV-B-[0-9A-HJKMNP-TV-Z]{8}$/);
    const replay = await visitor.post('/api/v1/public/brand-enquiries', form).set('Idempotency-Key', form.submissionId);
    expect(replay.status).toBe(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body.reference).toBe(reference);
    // Q30: the same email asking for the same kind of creator within a day.
    const again = await visitor.post('/api/v1/public/brand-enquiries', brandForm());
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('DUPLICATE_ENQUIRY');
    await a.drain();
    const thanks = a.mail.sent.filter((m) => m.to === 'asha@sunrise-foods.example');
    expect(thanks).toHaveLength(1);
    expect(thanks[0]?.subject).toContain(reference);

    // 2. The lead manager finds it, takes it and marks it contacted.
    const page = AdminLeadPage.parse((await leads.client.get('/api/v1/admin/brand-enquiries?filter=unowned')).body);
    const lead = page.items.find((l) => l.reference === reference);
    expect(lead).toMatchObject({
      status: 'NEW',
      organisation: 'Test Brand Sunrise Foods',
      lookingFor: 'Food and Culinary',
      source: 'directory',
    });
    let detail = AdminLeadDetail.parse(
      (
        await leads.client.patch(`/api/v1/admin/brand-enquiries/${lead?.id}`, {
          version: lead?.version,
          ownerId: leads.userId,
          contacted: true,
          note: 'Called Asha; she wants creators in Raipur.',
        })
      ).body
    );
    expect(detail).toMatchObject({ status: 'CONTACTED', owner: { id: leads.userId, name: 'Test Lead Manager' } });
    expect(detail.contact).toMatchObject({
      name: 'Asha Verma',
      email: 'asha@sunrise-foods.example',
      phone: '9876543210',
    });
    expect(detail.requestedCreators.map((c) => c.slug)).toEqual([creator.slug]);
    expect(detail.notes).toHaveLength(1);

    // 3. Matching creators: the one the brand picked comes first. Route it to them.
    const matches = AdminLeadMatches.parse(
      (await leads.client.get(`/api/v1/admin/brand-enquiries/${detail.id}/matching-creators`)).body
    );
    expect(matches.items[0]).toMatchObject({ id: creator.profileId, requested: true, alreadyRouted: false });
    expect(matches.shortlistText).toContain(
      `- Meera Cooks (Food and Culinary, Raipur): https://creator.test/creators/${creator.slug}`
    );
    detail = AdminLeadDetail.parse(
      (await leads.client.post(`/api/v1/admin/brand-enquiries/${detail.id}/route`, { creatorIds: [creator.profileId] }))
        .body
    );
    expect(detail.routed).toEqual([expect.objectContaining({ id: creator.profileId, creatorStatus: 'NEW' })]);
    // Routing twice does not notify twice.
    await leads.client.post(`/api/v1/admin/brand-enquiries/${detail.id}/route`, { creatorIds: [creator.profileId] });

    // 4. The creator is notified in the app and by email; the inbox shows the ask but not the contact yet.
    const notes = NotificationPage.parse((await creator.client.get('/api/v1/me/notifications')).body);
    expect(notes.items).toEqual([
      expect.objectContaining({
        type: 'BRAND_ENQUIRY',
        title: 'New brand enquiry from Test Brand Sunrise Foods',
        read: false,
      }),
    ]);
    expect(JSON.stringify(notes)).not.toContain('asha@sunrise-foods.example');
    expect((await creator.client.get('/api/v1/me/notifications/unread-count')).body).toEqual({ count: 1 });
    await a.drain();
    expect(
      a.mail.sent.filter(
        (m) => m.to === creator.email && m.subject === 'New brand enquiry from Test Brand Sunrise Foods'
      )
    ).toHaveLength(1);
    const inbox = InboxEnquiryList.parse((await creator.client.get('/api/v1/me/brand-enquiries?status=NEW')).body);
    expect(inbox.items).toEqual([expect.objectContaining({ brand: 'Test Brand Sunrise Foods', contact: null })]);
    const today = TodayResponse.parse((await creator.client.get('/api/v1/me/today?range=all')).body);
    expect(today.groups.flatMap((g) => g.items).map((i) => i.kind)).toContain('ENQUIRY');

    // 5. The creator accepts: a deal at Talking with source GROVYN_ENQUIRY, and the contact is revealed.
    const routingId = inbox.items[0]?.id as string;
    const accepted = await creator.client
      .post(`/api/v1/me/brand-enquiries/${routingId}/accept`)
      .set('Idempotency-Key', randomUUID());
    expect(accepted.status).toBe(200);
    const acc = InboxAcceptResponse.parse(accepted.body);
    expect(acc.deal).toMatchObject({ source: 'GROVYN_ENQUIRY', stage: 'TALKING', fromGrovynEnquiry: true });
    expect(acc.enquiry.contact).toMatchObject({ email: 'asha@sunrise-foods.example' });
    await creator.client.post(`/api/v1/me/notifications/${notes.items[0]?.id}/read`);
    expect((await creator.client.get('/api/v1/me/notifications/unread-count')).body).toEqual({ count: 0 });

    // 6. Staff see the creator accepted it, and the audit trail has the routing.
    detail = AdminLeadDetail.parse((await leads.client.get(`/api/v1/admin/brand-enquiries/${detail.id}`)).body);
    expect(detail.routed[0]?.creatorStatus).toBe('ACCEPTED');
    const audits = await a.db.selectFrom('audit_log').select('action').where('subject_id', '=', detail.id).execute();
    expect(audits.map((x) => x.action)).toEqual(
      expect.arrayContaining(['lead.update', 'lead.route', 'enquiry.accept'])
    );
  });
});
