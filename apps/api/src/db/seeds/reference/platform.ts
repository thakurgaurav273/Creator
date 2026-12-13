import { CONSENT_VERSION } from '@grovyn/contracts';

// Platform reference data written by the founder in the admin prototype (FRONTEND_CONTRACT §4.6 "Reference data
// to seed"), and the policy version the landing form sends.

/** Review checklist (admin initialData.ts L560–565), in order. Keys are stable; labels may be edited later. */
export const REVIEW_RUBRIC: readonly { key: string; label: string }[] = [
  { key: 'work_is_own', label: "Work samples open and look like the applicant's own" },
  { key: 'category_location_sensible', label: 'Category and location make sense' },
  { key: 'fits_guidelines', label: 'Content fits the community guidelines' },
  { key: 'no_impersonation', label: 'No signs of impersonation or a duplicate account' },
];

/**
 * D10: versioned policy records with placeholder text. The landing form sends CONSENT_VERSION; applications are
 * accepted only for the current version. The body is a placeholder until counsel provides the notice.
 */
export const POLICY_VERSIONS: readonly {
  version: string;
  kind: 'PRIVACY';
  title: string;
  body: string;
  effectiveAt: string;
  current: boolean;
}[] = [
  {
    version: CONSENT_VERSION,
    kind: 'PRIVACY',
    title: 'Privacy notice for creator applications',
    body:
      'Placeholder text, counsel to confirm. Grovyn stores the details in your application so a person on the ' +
      'Grovyn team can review it, and uses your email to send you your reference and updates about it.',
    effectiveAt: '2026-11-01T00:00:00+05:30',
    current: true,
  },
];
