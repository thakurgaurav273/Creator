// API codes ↔ the legacy workspace labels (FRONTEND_CONTRACT §7). Forms keep the legacy label values and schemas;
// writes send codes. The pairs are listed in the same order on both sides (contracts enums.ts and workspace-rules.ts).
import {
  ACTIVITY_TYPES,
  BRAND_RELATIONSHIPS,
  COLLAB_STATUS_CODES,
  COLLAB_STATUSES,
  CONTACT_CHANNEL_CODES,
  CONTACT_CHANNELS,
  CONTENT_PLATFORM_CODES,
  CONTENT_PLATFORMS,
  CONTRACT_STATUS_CODES,
  CONTRACT_STATUSES,
  DEAL_STAGES,
  DELIVERABLE_STATUS_CODES,
  DELIVERABLE_STATUSES,
  ENQUIRY_DECLINE_CODES,
  ENQUIRY_DECLINE_REASONS,
  FEEDBACK_KIND_CODES,
  FEEDBACK_KINDS,
  IN_APP_REPORT_REASON_CODES,
  IN_APP_REPORT_REASONS,
  LOST_REASON_CODES,
  LOST_REASONS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHODS,
  PLAN_STAGE_CODES,
  PLAN_STAGES,
  RELATIONSHIPS,
  SETUP_CALL_MODE_CODES,
  SETUP_CALL_MODES,
  SETUP_CALL_TIME_CODES,
  SETUP_CALL_TIMES,
  STAGES,
  USER_ACTIVITY_KINDS,
} from '@grovyn/contracts';

export interface Pair<C extends string> {
  codes: readonly C[];
  /** Code → label. Unknown codes show as they are. */
  label: (code: C | string | null | undefined) => string;
  /** Label (or code) → code, or undefined when it matches neither. */
  code: (labelOrCode: string | null | undefined) => C | undefined;
  /** Labels in code order, for <Options>. */
  labels: string[];
}
function pair<C extends string>(codes: readonly C[], labelOf: Record<C, string>): Pair<C> {
  const byLabel = new Map<string, C>();
  codes.forEach((c) => byLabel.set(labelOf[c], c));
  return {
    codes,
    label: (c) => (c ? (labelOf[c as C] ?? c) : ''),
    code: (v) =>
      v ? (byLabel.get(v) ?? ((codes as readonly string[]).includes(v) ? (v as C) : undefined)) : undefined,
    labels: codes.map((c) => labelOf[c]),
  };
}
/** Pairs two lists given in the same order. */
function zip<C extends string>(codes: readonly C[], labels: readonly string[]): Pair<C> {
  if (codes.length !== labels.length) throw new Error('label list does not match its codes');
  return pair(codes, Object.fromEntries(codes.map((c, i) => [c, labels[i]])) as Record<C, string>);
}

export const STAGE = zip(DEAL_STAGES, STAGES);
export const SOURCE = pair(
  [
    'INSTAGRAM_DM',
    'WHATSAPP',
    'EMAIL',
    'PHONE',
    'GROVYN_ENQUIRY',
    'REFERRAL',
    'EVENT',
    'OWN_PITCH',
    'AGENCY',
    'OTHER',
  ] as const,
  {
    INSTAGRAM_DM: 'Instagram DM',
    WHATSAPP: 'WhatsApp',
    EMAIL: 'Email',
    PHONE: 'Phone',
    GROVYN_ENQUIRY: 'Grovyn enquiry',
    REFERRAL: 'Referral',
    EVENT: 'Event',
    OWN_PITCH: 'My pitch',
    AGENCY: 'Agency',
    OTHER: 'Other',
  }
);
/** Sources a creator can pick (Grovyn enquiries arrive only through the inbox). */
export const CREATOR_SOURCE_LABELS = SOURCE.labels.filter((l) => l !== 'Grovyn enquiry');
export const RELATIONSHIP = zip(BRAND_RELATIONSHIPS, RELATIONSHIPS);
export const COLLAB_STATUS = zip(COLLAB_STATUS_CODES, COLLAB_STATUSES);
export const DELIVERABLE_STATUS = zip(DELIVERABLE_STATUS_CODES, DELIVERABLE_STATUSES);
export const CONTRACT_STATUS = zip(CONTRACT_STATUS_CODES, CONTRACT_STATUSES);
export const CONTENT_PLATFORM = zip(CONTENT_PLATFORM_CODES, CONTENT_PLATFORMS);
export const PLAN_STAGE = zip(PLAN_STAGE_CODES, PLAN_STAGES);
export const USER_ACTIVITY = zip(USER_ACTIVITY_KINDS, ACTIVITY_TYPES);
export const ACTIVITY = pair(
  [
    ...USER_ACTIVITY_KINDS,
    'ENQUIRY_RECEIVED',
    'ENQUIRY_ACCEPTED',
    'FOLLOW_UP',
    'STAGE_CHANGED',
    'WON',
    'LOST',
    'REOPENED',
  ] as const,
  {
    ...(Object.fromEntries(USER_ACTIVITY_KINDS.map((c, i) => [c, ACTIVITY_TYPES[i]])) as Record<
      (typeof USER_ACTIVITY_KINDS)[number],
      string
    >),
    ENQUIRY_RECEIVED: 'Enquiry received',
    ENQUIRY_ACCEPTED: 'Enquiry accepted',
    FOLLOW_UP: 'Follow-up',
    STAGE_CHANGED: 'Stage changed',
    WON: 'Won',
    LOST: 'Lost',
    REOPENED: 'Reopened',
  }
);
export const LOST_REASON = zip(LOST_REASON_CODES, LOST_REASONS);
export const DECLINE_REASON = zip(ENQUIRY_DECLINE_CODES, ENQUIRY_DECLINE_REASONS);
export const REPORT_REASON = zip(IN_APP_REPORT_REASON_CODES, IN_APP_REPORT_REASONS);
export const CONTACT_CHANNEL = zip(CONTACT_CHANNEL_CODES, CONTACT_CHANNELS);
export const FEEDBACK_KIND = zip(FEEDBACK_KIND_CODES, FEEDBACK_KINDS);
export const SETUP_CALL_MODE = zip(SETUP_CALL_MODE_CODES, SETUP_CALL_MODES);
export const SETUP_CALL_TIME = zip(SETUP_CALL_TIME_CODES, SETUP_CALL_TIMES);
export const PAYMENT_METHOD = pair(PAYMENT_METHODS, PAYMENT_METHOD_LABELS);
