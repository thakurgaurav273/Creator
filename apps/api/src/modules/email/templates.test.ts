import { ApplicationSubmitRequest, CONSENT_VERSION } from '@grovyn/contracts';
import { describe, expect, it } from 'vitest';
import { render, TEMPLATES, type TemplateKey } from './templates';

const SAMPLE: { [K in TemplateKey]: Parameters<typeof render<K>>[1] } = {
  application_received: { fullName: 'Test Creator 001', reference: 'GRV-A-ABCDEFGH', confirmUrl: 'https://creator.test/apply/confirm?token=t' },
  application_status_link: {
    fullName: 'Test Creator 001',
    reference: 'GRV-A-ABCDEFGH',
    statusUrl: 'https://creator.test/apply/status?token=s',
    confirmUrl: null,
    claimUrl: 'https://creator.test/claim?token=c',
  },
  application_info_requested: {
    fullName: 'Test Creator 001',
    reference: 'GRV-A-ABCDEFGH',
    message: 'Please share 3 recent pieces <b>of work</b>.',
    statusUrl: 'https://creator.test/apply/status?token=s',
  },
  application_approved: { fullName: 'Test Creator 001', reference: 'GRV-A-ABCDEFGH', claimUrl: 'https://creator.test/claim?token=c', expiresOn: '15 December 2026, 10:30 am IST' },
  application_waiting: { fullName: 'Test Creator 001', reference: 'GRV-A-ABCDEFGH' },
  application_rejected: { fullName: 'Test Creator 001', reference: 'GRV-A-ABCDEFGH', message: 'Please reapply with 3 pieces.', reapplyFrom: '2027-01-11' },
  password_reset: { resetUrl: 'https://creator.test/reset-password?token=r' },
  email_change_confirm: { confirmUrl: 'https://creator.test/confirm-email?token=e' },
  email_changed_notice: { newEmailMasked: 'ne***@example.com' },
  profile_published: { displayName: 'Test Creator 001', profileUrl: 'https://creator.test/creators/test-creator-001' },
  profile_changes_requested: { displayName: 'Test Creator 001', message: 'Please add <b>two</b> pieces of work.', editUrl: 'https://creator.test/app/profile' },
  staff_invite: { name: 'Test Staff 001', acceptUrl: 'https://console.test/#/accept-invite?token=i' },
  invoice_reminder: {
    displayName: 'Test Creator 001',
    number: 'INV-2026-27/0001',
    client: 'Test Brand <b>001</b>',
    balance: '₹12,500',
    dueOn: '14 Dec 2026',
    overdue: true,
    note: null,
    moneyUrl: 'https://creator.test/app/money',
  },
};

describe('email templates', () => {
  it.each(Object.keys(TEMPLATES) as TemplateKey[])('%s renders text and HTML with the support address and no "verified"', (k) => {
    const r = render(k, SAMPLE[k] as never, 'support@example.com');
    expect(r.subject.length).toBeGreaterThan(5);
    expect(r.text.toLowerCase()).not.toContain('verif');
    expect(r.html.toLowerCase()).not.toContain('verif');
    expect(r.text + r.html).toContain('support@example.com');
    for (const v of Object.values(SAMPLE[k] as Record<string, unknown>)) if (typeof v === 'string' && v.startsWith('https://')) {
      expect(r.text).toContain(v);
      expect(r.html).toContain(`href="${v.replace(/&/g, '&amp;')}"`);
    }
  });

  it('escapes HTML in staff-written messages', () => {
    const r = render('application_info_requested', SAMPLE.application_info_requested, 'support@example.com');
    expect(r.html).toContain('&lt;b&gt;of work&lt;/b&gt;');
    expect(r.html).not.toContain('<b>of work</b>');
  });

  it('never promises a queue position or wait time in the waiting-room email', () => {
    const r = render('application_waiting', SAMPLE.application_waiting, 'support@example.com');
    expect(r.text).not.toMatch(/position|minutes|hours|days|weeks|\d+ (people|creators)/i);
  });
});

describe('application request schema (landing form rules)', () => {
  const base = {
    submissionId: 'id-1700000000000-abcdef',
    fullName: '  Test Creator 001 ',
    email: ' Test@Example.COM ',
    category: 'Food and Culinary',
    location: 'Raipur, Chhattisgarh',
    instagram: 'instagram.com/Some.Handle',
    otherLink: '',
    phone: '+91 98765-43210',
    ageConfirmed: true,
    consentVersion: CONSENT_VERSION,
  };

  it('normalises like the landing page and accepts the non-UUID submissionId fallback', () => {
    const v = ApplicationSubmitRequest.parse(base);
    expect(v).toMatchObject({ fullName: 'Test Creator 001', email: 'test@example.com', instagram: 'some.handle', otherLink: null, phone: '+919876543210', city: null });
  });

  it('accepts Devanagari names and intros', () => {
    const v = ApplicationSubmitRequest.parse({ ...base, fullName: 'आरोही शर्मा', intro: 'रायपुर की रसोई से' });
    expect(v.fullName).toBe('आरोही शर्मा');
  });

  it('caps the intro at 300 characters', () => {
    expect(ApplicationSubmitRequest.safeParse({ ...base, intro: 'x'.repeat(301) }).success).toBe(false);
  });
});
