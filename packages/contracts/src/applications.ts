// Creator application state machine (BUILD_SPEC §3B, §7; admin NEXT_APP in helpers.ts; Q2 default).
// One transition table; every allowed and forbidden transition has a unit test.
//
// Persisted states. NOT_STARTED and REGISTRATION_STARTED from §3B are not stored: the landing form keeps step 1
// in the browser and creates the row only on submit, so "no row" is NOT_STARTED (ADR-012).

export const APPLICATION_STATES = [
  'APPLICATION_SUBMITTED',
  'UNDER_REVIEW',
  'ADDITIONAL_INFORMATION_REQUIRED',
  'WAITING_FOR_CAPACITY',
  'APPROVED',
  'REJECTED',
  'ACTIVATED',
] as const;
export type ApplicationState = (typeof APPLICATION_STATES)[number];

/** States that count as "the one active application" for an email (one active application per email). */
export const ACTIVE_APPLICATION_STATES = [
  'APPLICATION_SUBMITTED',
  'UNDER_REVIEW',
  'ADDITIONAL_INFORMATION_REQUIRED',
  'WAITING_FOR_CAPACITY',
  'APPROVED',
] as const satisfies readonly ApplicationState[];

/** Staff and system actions on an application. */
export const APPLICATION_ACTIONS = [
  'START_REVIEW',
  'APPROVE',
  'REQUEST_INFO',
  'REJECT',
  'BACK_TO_REVIEW',
  'RECONSIDER',
  'ADMIT',
  'EXPIRE',
  'CLAIM',
] as const;
export type ApplicationAction = (typeof APPLICATION_ACTIONS)[number];

/**
 * from → action → to. APPROVE goes to APPROVED when onboarding capacity is free, otherwise to
 * WAITING_FOR_CAPACITY (the waiting room); ADMIT moves a waiting application to APPROVED when capacity frees;
 * EXPIRE sends it back to the waiting room when its claim link expires unused.
 */
const TABLE: Record<ApplicationState, Partial<Record<ApplicationAction, readonly ApplicationState[]>>> = {
  APPLICATION_SUBMITTED: {
    START_REVIEW: ['UNDER_REVIEW'],
    APPROVE: ['APPROVED', 'WAITING_FOR_CAPACITY'],
    REQUEST_INFO: ['ADDITIONAL_INFORMATION_REQUIRED'],
    REJECT: ['REJECTED'],
  },
  UNDER_REVIEW: {
    APPROVE: ['APPROVED', 'WAITING_FOR_CAPACITY'],
    REQUEST_INFO: ['ADDITIONAL_INFORMATION_REQUIRED'],
    REJECT: ['REJECTED'],
  },
  ADDITIONAL_INFORMATION_REQUIRED: {
    BACK_TO_REVIEW: ['UNDER_REVIEW'],
    REJECT: ['REJECTED'],
  },
  WAITING_FOR_CAPACITY: { ADMIT: ['APPROVED'] },
  APPROVED: { CLAIM: ['ACTIVATED'], EXPIRE: ['WAITING_FOR_CAPACITY'] },
  REJECTED: { RECONSIDER: ['UNDER_REVIEW'] },
  ACTIVATED: {},
};

/** The states `action` may lead to from `from`; empty when the action is not allowed. */
export function applicationTargets(from: ApplicationState, action: ApplicationAction): readonly ApplicationState[] {
  return TABLE[from][action] ?? [];
}

export function canTransition(from: ApplicationState, action: ApplicationAction, to: ApplicationState): boolean {
  return applicationTargets(from, action).includes(to);
}

const SYSTEM_ACTIONS: readonly ApplicationAction[] = ['ADMIT', 'EXPIRE', 'CLAIM'];

/** Actions a staff member can take from a state (admin "Allowed next"). ADMIT, EXPIRE and CLAIM are system actions. */
export function staffActions(from: ApplicationState): ApplicationAction[] {
  return (Object.keys(TABLE[from]) as ApplicationAction[]).filter((a) => !SYSTEM_ACTIONS.includes(a));
}

/** Actions that need a written reason (BUILD_SPEC §7). */
export const REASON_REQUIRED: readonly ApplicationAction[] = ['REJECT', 'REQUEST_INFO', 'RECONSIDER'];

/** Admin panel status (Q2): the 5 tabs the admin UI knows, derived from the stored state. */
export const ADMIN_APPLICATION_STATUSES = ['SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUESTED', 'APPROVED', 'REJECTED'] as const;
export type AdminApplicationStatus = (typeof ADMIN_APPLICATION_STATUSES)[number];
export const adminStatusOf = (s: ApplicationState): AdminApplicationStatus =>
  s === 'APPLICATION_SUBMITTED'
    ? 'SUBMITTED'
    : s === 'UNDER_REVIEW'
      ? 'UNDER_REVIEW'
      : s === 'ADDITIONAL_INFORMATION_REQUIRED'
        ? 'INFO_REQUESTED'
        : s === 'REJECTED'
          ? 'REJECTED'
          : 'APPROVED';

/** Rejection reasons (admin Modals.tsx). "Unverifiable identity" is renamed (ADR-006 / Q4). */
export const REJECTION_REASONS = [
  'INSUFFICIENT_PORTFOLIO',
  'IDENTITY_NOT_CONFIRMED',
  'INAPPROPRIATE_CONTENT',
  'DUPLICATE',
  'OUT_OF_SCOPE',
  'UNDER_AGE',
  'OTHER',
] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];
export const REJECTION_REASON_LABELS: Record<RejectionReason, string> = {
  INSUFFICIENT_PORTFOLIO: 'Insufficient portfolio',
  IDENTITY_NOT_CONFIRMED: 'Identity not confirmed',
  INAPPROPRIATE_CONTENT: 'Inappropriate content',
  DUPLICATE: 'Duplicate',
  OUT_OF_SCOPE: 'Out of scope',
  UNDER_AGE: 'Under age',
  OTHER: 'Other',
};

/** Landing "Where are you based?" options besides "<District>, Chhattisgarh" (FRONTEND_CONTRACT §1.2). */
export const LOCATION_ELSEWHERE_IN_INDIA = 'Elsewhere in India';
export const LOCATION_OUTSIDE_INDIA = 'Outside India';
