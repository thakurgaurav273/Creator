import type { render, TemplateKey } from './templates';

// Synthetic sample values for every template (BUILD_SPEC §18 test data): used by the template tests and by the
// admin preview and "Send test to me" (they never contain real people's data).

export const TEMPLATE_SAMPLES: { [K in TemplateKey]: Parameters<typeof render<K>>[1] } = {
  application_received: {
    fullName: 'Test Creator 001',
    reference: 'GRV-A-ABCDEFGH',
    confirmUrl: 'https://creator.test/apply/confirm?token=t',
  },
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
  application_approved: {
    fullName: 'Test Creator 001',
    reference: 'GRV-A-ABCDEFGH',
    claimUrl: 'https://creator.test/claim?token=c',
    expiresOn: '15 December 2026, 10:30 am IST',
  },
  application_waiting: { fullName: 'Test Creator 001', reference: 'GRV-A-ABCDEFGH' },
  application_rejected: {
    fullName: 'Test Creator 001',
    reference: 'GRV-A-ABCDEFGH',
    message: 'Please reapply with 3 pieces.',
    reapplyFrom: '2027-01-11',
  },
  password_reset: { resetUrl: 'https://creator.test/reset-password?token=r' },
  email_change_confirm: { confirmUrl: 'https://creator.test/confirm-email?token=e' },
  email_changed_notice: { newEmailMasked: 'ne***@example.com' },
  profile_published: { displayName: 'Test Creator 001', profileUrl: 'https://creator.test/creators/test-creator-001' },
  profile_changes_requested: {
    displayName: 'Test Creator 001',
    message: 'Please add <b>two</b> pieces of work.',
    editUrl: 'https://creator.test/app/profile',
  },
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
  brand_enquiry_received: { name: 'Test Brand Contact', company: 'Test Brand 001', reference: 'GRV-B-ABCDEFGH' },
  notification: {
    title: 'New brand enquiry from Test Brand 001',
    body: 'The Grovyn team sent you an enquiry. Open it to accept or decline.',
    url: 'https://creator.test/app/deals?inbox=1',
    settingsUrl: 'https://creator.test/app/settings?tab=notify',
  },
  privacy_export_ready: {
    reference: 'PR-0001',
    downloadUrl: 'https://creator.test/app/settings?tab=data',
    expiresOn: '22 Dec 2026',
  },
  privacy_deletion_scheduled: {
    reference: 'PR-0002',
    deleteOn: '29 Dec 2026',
    cancelUrl: 'https://creator.test/app/settings?tab=data',
  },
  privacy_deletion_done: { reference: 'PR-0002' },
  privacy_request_completed: {
    reference: 'PR-0003',
    kindLabel: 'Correct',
    resolution: 'We corrected the city on your profile.',
  },
  safety_warning: {
    displayName: 'Test Creator 001',
    reference: 'TS-0001',
    reason: 'Please credit the original photographer when you post their work.',
    guidelinesNote: 'Our community guidelines ask every creator to show their own work.',
  },
  account_suspended: { displayName: 'Test Creator 001', reason: 'Repeated reports of impersonation.' },
  profile_hidden: { displayName: 'Test Creator 001', reason: 'The portfolio links show work by another creator.' },
};
