// Platform rules for P7 (BUILD_SPEC §3I, §3L–P, §7, §19; FRONTEND_CONTRACT §2.3, §4.2–4.5; ADR-017).
// Brand enquiries (leads), safety cases, privacy requests and opportunities are small state machines: one
// transition function each over a table of allowed moves, with a unit test for every combination.

// ---------------------------------------------------------------------------------------------------------------
// Notifications (WS Settings › Notifications, L408; ADR-009.4)

export const NOTIFICATION_TYPE_CODES = [
  'BRAND_ENQUIRY',
  'NETWORK_REQUEST',
  'FOLLOW_UP',
  'DEADLINE',
  'INVOICE_DUE',
] as const;
export type NotificationTypeCode = (typeof NOTIFICATION_TYPE_CODES)[number];
export const NOTIFICATION_TYPE_LABELS: Record<NotificationTypeCode, string> = {
  BRAND_ENQUIRY: 'Brand enquiries routed by Grovyn',
  NETWORK_REQUEST: 'Connection and collaboration requests',
  FOLLOW_UP: 'Follow-up reminders',
  DEADLINE: 'Deadlines, revisions and publish dates',
  INVOICE_DUE: 'Invoice due and overdue',
};
/** The legacy default is on for both channels for every type (WS L408). */
export const DEFAULT_NOTIFICATION_PREFERENCE = { inApp: true, email: true } as const;

// ---------------------------------------------------------------------------------------------------------------
// Feature flags and kill switches (§19)

export const KILL_SWITCHES = [
  'directory',
  'connection_requests',
  'collab_requests',
  'brand_enquiries',
  'uploads',
  'outgoing_email',
  // Turn off for maintenance mode: the site stays readable and changes answer 503 MAINTENANCE (staff can still work).
  'writes',
] as const;
export type KillSwitch = (typeof KILL_SWITCHES)[number];
export const FEATURES = ['opportunities'] as const;
export type Feature = (typeof FEATURES)[number];
export type FlagKey = KillSwitch | Feature;
export const FLAG_KEYS: readonly FlagKey[] = [...KILL_SWITCHES, ...FEATURES];

/** A kill switch is on for everyone when enabled; a feature is on for everyone when enabled, else for listed users. */
export const flagOn = (
  f: { kind: 'KILL_SWITCH' | 'FEATURE'; enabled: boolean; userIds: readonly string[] },
  userId?: string | null
): boolean => f.enabled || (f.kind === 'FEATURE' && !!userId && f.userIds.includes(userId));

// ---------------------------------------------------------------------------------------------------------------
// Brand enquiries = admin "leads" (FRONTEND_CONTRACT §4.3 LNEXT, Q30)

export const LEAD_STATUSES = [
  'NEW',
  'REVIEWING',
  'CONTACTED',
  'QUALIFIED',
  'IN_DISCUSSION',
  'CONVERTED',
  'CLOSED',
  'NOT_QUALIFIED',
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: 'New',
  REVIEWING: 'Reviewing',
  CONTACTED: 'Contacted',
  QUALIFIED: 'Qualified',
  IN_DISCUSSION: 'In discussion',
  CONVERTED: 'Converted',
  CLOSED: 'Closed',
  NOT_QUALIFIED: 'Not qualified',
};
export const LEAD_TERMINAL: readonly LeadStatus[] = ['CONVERTED', 'CLOSED', 'NOT_QUALIFIED'];
const LEAD_NEXT: Record<LeadStatus, readonly LeadStatus[]> = {
  NEW: ['REVIEWING', 'CONTACTED', 'NOT_QUALIFIED', 'CLOSED'],
  REVIEWING: ['CONTACTED', 'NOT_QUALIFIED', 'CLOSED'],
  CONTACTED: ['QUALIFIED', 'IN_DISCUSSION', 'NOT_QUALIFIED', 'CLOSED'],
  QUALIFIED: ['IN_DISCUSSION', 'CONVERTED', 'CLOSED'],
  IN_DISCUSSION: ['CONVERTED', 'CLOSED', 'NOT_QUALIFIED'],
  // Reopening a closed enquiry is for admins only ("Only admins can reopen a closed enquiry.").
  CONVERTED: ['REVIEWING'],
  CLOSED: ['REVIEWING'],
  NOT_QUALIFIED: ['REVIEWING'],
};
export type LeadMove = 'OK' | 'FORBIDDEN_REOPEN' | 'NOT_ALLOWED';
/** Whether staff may move a lead from → to. Reopening (terminal → REVIEWING) needs the admin permission. */
export function leadMove(from: LeadStatus, to: LeadStatus, isAdmin: boolean): LeadMove {
  if (!LEAD_NEXT[from].includes(to)) return 'NOT_ALLOWED';
  if (LEAD_TERMINAL.includes(from) && !isAdmin) return 'FORBIDDEN_REOPEN';
  return 'OK';
}
export const leadNext = (from: LeadStatus): readonly LeadStatus[] => LEAD_NEXT[from];
/** Closing (CLOSED, NOT_QUALIFIED) needs one of these reasons ("Choose a reason to close."). */
export const LEAD_CLOSE_REASONS = ['NO_RESPONSE', 'NOT_A_FIT', 'BUDGET', 'DUPLICATE', 'SPAM'] as const;
export type LeadCloseReason = (typeof LEAD_CLOSE_REASONS)[number];
export const LEAD_CLOSE_REASON_LABELS: Record<LeadCloseReason, string> = {
  NO_RESPONSE: 'No response',
  NOT_A_FIT: 'Not a fit',
  BUDGET: 'Budget',
  DUPLICATE: 'Duplicate',
  SPAM: 'Spam',
};
/** Board columns (LCOLS): Closed holds CLOSED and NOT_QUALIFIED. */
export const leadColumn = (s: LeadStatus): string => (s === 'NOT_QUALIFIED' ? 'Closed' : LEAD_STATUS_LABELS[s]);
/** "I contacted them just now" moves NEW/REVIEWING to CONTACTED; later statuses only record the time. */
export const leadAfterContact = (s: LeadStatus): LeadStatus => (s === 'NEW' || s === 'REVIEWING' ? 'CONTACTED' : s);
/** Route to creators: at most this many per request (admin "up to 6"). */
export const ROUTE_MAX_CREATORS = 6;
/** Q30: same email and same creator category within this many hours → 409 DUPLICATE_ENQUIRY. */
export const DUPLICATE_ENQUIRY_HOURS = 24;
export const ENQUIRY_BRIEF_MIN = 20;
export const ENQUIRY_BRIEF_MAX = 1500;

// ---------------------------------------------------------------------------------------------------------------
// Trust and safety (admin SafetyView, Modals new-case)

export const SAFETY_CASE_TYPES = [
  'IMPERSONATION',
  'STOLEN_CONTENT',
  'FAKE_PORTFOLIO_CLAIM',
  'INAPPROPRIATE_CONTENT',
  'HARASSMENT',
  'SUSPICIOUS_ENQUIRY',
  'OTHER',
] as const;
export type SafetyCaseType = (typeof SAFETY_CASE_TYPES)[number];
export const SAFETY_CASE_TYPE_LABELS: Record<SafetyCaseType, string> = {
  IMPERSONATION: 'Impersonation',
  STOLEN_CONTENT: 'Stolen content',
  FAKE_PORTFOLIO_CLAIM: 'Fake portfolio claim',
  INAPPROPRIATE_CONTENT: 'Inappropriate content',
  HARASSMENT: 'Harassment',
  SUSPICIOUS_ENQUIRY: 'Suspicious enquiry',
  OTHER: 'Other',
};
export const SAFETY_SEVERITIES = ['LOW', 'MEDIUM', 'HIGH'] as const;
export type SafetySeverity = (typeof SAFETY_SEVERITIES)[number];
export const SAFETY_STATUSES = ['OPEN', 'INVESTIGATING', 'ACTION_TAKEN', 'DISMISSED', 'APPEALED'] as const;
export type SafetyStatus = (typeof SAFETY_STATUSES)[number];
export const SAFETY_STATUS_LABELS: Record<SafetyStatus, string> = {
  OPEN: 'Open',
  INVESTIGATING: 'Investigating',
  ACTION_TAKEN: 'Action taken',
  DISMISSED: 'Dismissed',
  APPEALED: 'Appealed',
};
/** Filter "Open" in the admin list. */
export const SAFETY_OPEN_STATUSES: readonly SafetyStatus[] = ['OPEN', 'INVESTIGATING', 'APPEALED'];
export const SAFETY_SUBJECT_TYPES = ['CREATOR', 'BRAND_ENQUIRY', 'OTHER'] as const;
export type SafetySubjectType = (typeof SAFETY_SUBJECT_TYPES)[number];
export const SAFETY_ACTIONS = [
  'NO_ACTION',
  'WARNING',
  'REMOVE_CONTENT',
  'UNPUBLISH_PROFILE',
  'SUSPEND_ACCOUNT',
  'BLOCK_BRAND',
] as const;
export type SafetyAction = (typeof SAFETY_ACTIONS)[number];
export const SAFETY_ACTION_LABELS: Record<SafetyAction, string> = {
  NO_ACTION: 'No action',
  WARNING: 'Warning',
  REMOVE_CONTENT: 'Remove content',
  UNPUBLISH_PROFILE: 'Unpublish profile',
  SUSPEND_ACCOUNT: 'Suspend account',
  BLOCK_BRAND: 'Block brand',
};
/** Which subject each action applies to. */
export const SAFETY_ACTION_SUBJECT: Record<SafetyAction, readonly SafetySubjectType[]> = {
  NO_ACTION: ['CREATOR', 'BRAND_ENQUIRY', 'OTHER'],
  WARNING: ['CREATOR'],
  REMOVE_CONTENT: ['CREATOR'],
  UNPUBLISH_PROFILE: ['CREATOR'],
  SUSPEND_ACCOUNT: ['CREATOR'],
  BLOCK_BRAND: ['BRAND_ENQUIRY'],
};
/** "Every enforcement decision needs a recorded reason": at least this many characters. */
export const SAFETY_REASON_MIN = 10;
/** Status changes staff make by hand (owner/status form). Decisions move a case to ACTION_TAKEN or DISMISSED. */
const SAFETY_MANUAL: Record<SafetyStatus, readonly SafetyStatus[]> = {
  OPEN: ['INVESTIGATING'],
  INVESTIGATING: ['OPEN'],
  ACTION_TAKEN: ['APPEALED'],
  DISMISSED: ['APPEALED'],
  APPEALED: ['INVESTIGATING'],
};
export const safetyManualMove = (from: SafetyStatus, to: SafetyStatus): boolean => SAFETY_MANUAL[from].includes(to);
/** A decision can be recorded on a case that is open, being investigated or appealed. */
export const safetyCanDecide = (s: SafetyStatus): boolean => SAFETY_OPEN_STATUSES.includes(s);
export const safetyDecisionStatus = (a: SafetyAction): SafetyStatus =>
  a === 'NO_ACTION' ? 'DISMISSED' : 'ACTION_TAKEN';
export const REPORT_STATUSES = ['OPEN', 'IN_REVIEW', 'ACTIONED', 'DISMISSED'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

// ---------------------------------------------------------------------------------------------------------------
// Privacy requests (BUILD_SPEC §9; admin PrivacyView). The response target is internal, not a legal deadline.

export const PRIVACY_KINDS = ['EXPORT', 'DELETE', 'CORRECTION'] as const;
export type PrivacyKind = (typeof PRIVACY_KINDS)[number];
export const PRIVACY_KIND_LABELS: Record<PrivacyKind, string> = {
  EXPORT: 'Export',
  DELETE: 'Delete',
  CORRECTION: 'Correct',
};
export const PRIVACY_STATUSES = ['OPEN', 'IN_PROGRESS', 'ON_HOLD', 'COMPLETED', 'CANCELLED'] as const;
export type PrivacyStatus = (typeof PRIVACY_STATUSES)[number];
export const PRIVACY_STATUS_LABELS: Record<PrivacyStatus, string> = {
  OPEN: 'Open',
  IN_PROGRESS: 'In progress',
  ON_HOLD: 'On hold',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};
export const ID_CHECKS = ['PENDING', 'SIGNED_IN', 'EMAIL_LINK', 'SUPPORT_CALL'] as const;
export type IdCheck = (typeof ID_CHECKS)[number];
export const ID_CHECK_LABELS: Record<IdCheck, string> = {
  PENDING: 'Pending',
  SIGNED_IN: 'Confirmed by signing in',
  EMAIL_LINK: 'Confirmed by email link',
  SUPPORT_CALL: 'Confirmed by support call',
};
export type PrivacyActor = 'CREATOR' | 'STAFF' | 'SYSTEM';
const PRIVACY_TABLE: Record<PrivacyStatus, Partial<Record<PrivacyStatus, readonly PrivacyActor[]>>> = {
  OPEN: {
    IN_PROGRESS: ['STAFF', 'SYSTEM'],
    ON_HOLD: ['STAFF'],
    COMPLETED: ['STAFF', 'SYSTEM'],
    CANCELLED: ['CREATOR', 'STAFF'],
  },
  IN_PROGRESS: { OPEN: ['SYSTEM'], ON_HOLD: ['STAFF'], COMPLETED: ['STAFF', 'SYSTEM'], CANCELLED: ['STAFF'] },
  ON_HOLD: { OPEN: ['STAFF'], IN_PROGRESS: ['STAFF'], CANCELLED: ['CREATOR', 'STAFF'] },
  COMPLETED: {},
  CANCELLED: {},
};
/**
 * Whether `actor` may move a request of `kind` from → to. Staff complete only corrections by hand: the worker builds
 * exports and carries out deletions after the grace period. A creator may cancel only their own deletion request.
 */
export function privacyMove(kind: PrivacyKind, from: PrivacyStatus, to: PrivacyStatus, actor: PrivacyActor): boolean {
  if (!(PRIVACY_TABLE[from][to] ?? []).includes(actor)) return false;
  if (to === 'COMPLETED' && actor === 'STAFF' && kind !== 'CORRECTION') return false;
  if (to === 'CANCELLED' && actor === 'CREATOR' && kind !== 'DELETE') return false;
  return true;
}

// ---------------------------------------------------------------------------------------------------------------
// Feedback, interest (WS §2.3)

export const FEEDBACK_KIND_CODES = ['IDEA', 'BROKEN', 'CONFUSING', 'LOVE'] as const;
export type FeedbackKindCode = (typeof FEEDBACK_KIND_CODES)[number];
export const FEEDBACK_KIND_LABELS: Record<FeedbackKindCode, string> = {
  IDEA: 'An idea',
  BROKEN: 'Something is broken',
  CONFUSING: 'Something is confusing',
  LOVE: 'I love this',
};
export const INTEREST_FEATURES = ['OPPORTUNITIES', 'INSTAGRAM_AUTOMATIONS', 'CONNECTED_INSTAGRAM'] as const;
export type InterestFeature = (typeof INTEREST_FEATURES)[number];
export const AUTOMATION_OPTIONS = [
  'Replying to common questions',
  'Sending my media kit to brands',
  'Reminders to post',
  'Tracking brand mentions',
  'Something else',
] as const;

// ---------------------------------------------------------------------------------------------------------------
// Opportunities (BUILD_SPEC §3I, §7 "Opportunities")

export const OPPORTUNITY_STATUSES = ['DRAFT', 'OPEN', 'CLOSED'] as const;
export type OpportunityStatus = (typeof OPPORTUNITY_STATUSES)[number];
const OPPORTUNITY_TABLE: Record<OpportunityStatus, readonly OpportunityStatus[]> = {
  DRAFT: ['OPEN'],
  OPEN: ['CLOSED'],
  CLOSED: ['OPEN'],
};
export const opportunityMove = (from: OpportunityStatus, to: OpportunityStatus): boolean =>
  OPPORTUNITY_TABLE[from].includes(to);
export const OPPORTUNITY_APPLICATION_STATUSES = ['SUBMITTED', 'SHORTLISTED', 'NOT_SELECTED', 'WITHDRAWN'] as const;
export type OpportunityApplicationStatus = (typeof OPPORTUNITY_APPLICATION_STATUSES)[number];
export const OPPORTUNITY_APPLICATION_LABELS: Record<OpportunityApplicationStatus, string> = {
  SUBMITTED: 'Submitted',
  SHORTLISTED: 'Shortlisted',
  NOT_SELECTED: 'Not selected',
  WITHDRAWN: 'Withdrawn',
};
export type OpportunityApplicationActor = 'CREATOR' | 'STAFF';
const OPP_APP_TABLE: Record<
  OpportunityApplicationStatus,
  Partial<Record<OpportunityApplicationStatus, OpportunityApplicationActor>>
> = {
  SUBMITTED: { SHORTLISTED: 'STAFF', NOT_SELECTED: 'STAFF', WITHDRAWN: 'CREATOR' },
  SHORTLISTED: { NOT_SELECTED: 'STAFF', WITHDRAWN: 'CREATOR', SUBMITTED: 'STAFF' },
  NOT_SELECTED: { SHORTLISTED: 'STAFF' },
  // A creator who withdrew may apply again while the listing is open (apply resubmits the same row).
  WITHDRAWN: { SUBMITTED: 'CREATOR' },
};
export const opportunityApplicationMove = (
  from: OpportunityApplicationStatus,
  to: OpportunityApplicationStatus,
  actor: OpportunityApplicationActor
): boolean => OPP_APP_TABLE[from][to] === actor;
/** Applying is open on the apply-by date itself (Asia/Kolkata) and closes the day after. */
export const applyOpen = (applyBy: string, todayIst: string): boolean => todayIst <= applyBy;

// ---------------------------------------------------------------------------------------------------------------
// Social ownership checks (Q4, admin "Record ownership check")

export const OWNERSHIP_METHODS = ['BIO_CODE', 'DM_FROM_ACCOUNT', 'OTHER'] as const;
export type OwnershipMethod = (typeof OWNERSHIP_METHODS)[number];
export const OWNERSHIP_METHOD_LABELS: Record<OwnershipMethod, string> = {
  BIO_CODE: 'Code placed in bio',
  DM_FROM_ACCOUNT: 'Message from the account',
  OTHER: 'Other',
};

// ---------------------------------------------------------------------------------------------------------------
// Retention (admin Settings › Rules and retention). Display only: proposed values, counsel to confirm (D6).

export const RETENTION_POLICY = [
  { record: 'Rejected applications', period: '12 months, then anonymised' },
  { record: 'Closed brand enquiries', period: '24 months' },
  { record: 'Audit log', period: '3 years' },
  { record: 'Access logs', period: '12 months' },
] as const;
export const RETENTION_NOTE = 'Proposed · confirm with counsel';
