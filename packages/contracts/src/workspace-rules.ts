// Creator workspace rules (BUILD_SPEC §3C–F, §3H, §7 Deals / Enquiry inbox / Deliverables / Usage rights / Tasks;
// FRONTEND_CONTRACT §2.3, §2.7; ADR-009, ADR-014). API enums are UPPER_SNAKE codes; the UI labels live in
// enums.ts. Pure functions, shared by the API and the web app, each covered by a unit test.

// ---------------------------------------------------------------------------------------------------------------
// Enums (FRONTEND_CONTRACT §2.3 "API enum" column).

export const DEAL_STAGES = ['LEAD', 'PITCHED', 'TALKING', 'NEGOTIATING', 'WON', 'LOST'] as const;
export type DealStage = (typeof DEAL_STAGES)[number];
export const OPEN_DEAL_STAGES = ['LEAD', 'PITCHED', 'TALKING', 'NEGOTIATING'] as const satisfies readonly DealStage[];
export type OpenDealStage = (typeof OPEN_DEAL_STAGES)[number];
export const isOpenStage = (s: string): s is OpenDealStage => (OPEN_DEAL_STAGES as readonly string[]).includes(s);

/** AGENCY and OTHER are API-only (ADR-004). */
export const DEAL_SOURCES = [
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
] as const;
export type DealSource = (typeof DEAL_SOURCES)[number];
/** GROVYN_ENQUIRY is set only by accepting a routed enquiry, never typed by the creator. */
export const CREATOR_DEAL_SOURCES = [
  'INSTAGRAM_DM',
  'WHATSAPP',
  'EMAIL',
  'PHONE',
  'REFERRAL',
  'EVENT',
  'OWN_PITCH',
  'AGENCY',
  'OTHER',
] as const satisfies readonly DealSource[];

export const BRAND_RELATIONSHIPS = ['NEW', 'ACTIVE', 'PAST_CLIENT', 'PAUSED', 'DO_NOT_WORK_WITH'] as const;
export const CONTACT_CHANNEL_CODES = ['WHATSAPP', 'EMAIL', 'PHONE', 'INSTAGRAM'] as const;

/** Activities the creator logs ("Log a conversation"). */
export const USER_ACTIVITY_KINDS = ['MESSAGE', 'CALL', 'EMAIL', 'MEETING', 'PROPOSAL_SENT', 'THEY_REPLIED'] as const;
export type UserActivityKind = (typeof USER_ACTIVITY_KINDS)[number];
/** Activities the system writes (ADR-009.9: every stage change writes one). */
export const SYSTEM_ACTIVITY_KINDS = [
  'ENQUIRY_RECEIVED',
  'ENQUIRY_ACCEPTED',
  'FOLLOW_UP',
  'STAGE_CHANGED',
  'WON',
  'LOST',
  'REOPENED',
] as const;
export const ACTIVITY_KINDS = [...USER_ACTIVITY_KINDS, ...SYSTEM_ACTIVITY_KINDS] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export const LOST_REASON_CODES = [
  'BUDGET_TOO_LOW',
  'NO_REPLY',
  'CHOSE_SOMEONE_ELSE',
  'TIMING',
  'NOT_RIGHT_FIT',
  'OTHER',
] as const;
export const ENQUIRY_DECLINE_CODES = ['NOT_AVAILABLE_ON_DATES', 'BUDGET_TOO_LOW', 'NOT_RIGHT_FIT', 'OTHER'] as const;
export const INBOX_STATUSES = ['NEW', 'ACCEPTED', 'DECLINED', 'REPORTED'] as const;
export type InboxStatusCode = (typeof INBOX_STATUSES)[number];

/** Q21 default: one reason enum, the union of the in-app and public lists; each surface shows its own subset. */
export const REPORT_REASONS = [
  'FAKE_OR_IMPERSONATED',
  'SPAM',
  'HARASSMENT',
  'MONEY_UPFRONT',
  'PERSONAL_DOCUMENTS',
  'INAPPROPRIATE_CONTENT',
  'STOLEN_CONTENT',
  'MISLEADING_FIGURES',
  'OTHER',
] as const;
export const IN_APP_REPORT_REASON_CODES = [
  'FAKE_OR_IMPERSONATED',
  'SPAM',
  'HARASSMENT',
  'MONEY_UPFRONT',
  'PERSONAL_DOCUMENTS',
  'INAPPROPRIATE_CONTENT',
  'OTHER',
] as const satisfies readonly (typeof REPORT_REASONS)[number][];

export const COLLAB_STATUS_CODES = [
  'NOT_STARTED',
  'IN_PRODUCTION',
  'WAITING_ON_BRAND',
  'COMPLETED',
  'CANCELLED',
] as const;
export type CollabStatusCode = (typeof COLLAB_STATUS_CODES)[number];
export const CONTRACT_STATUS_CODES = [
  'NOT_DISCUSSED',
  'AGREED_WHATSAPP',
  'AGREED_EMAIL',
  'DRAFT_SENT',
  'SIGNED',
] as const;
export const DELIVERABLE_STATUS_CODES = [
  'TO_DO',
  'IN_PROGRESS',
  'SUBMITTED',
  'CHANGES_REQUESTED',
  'APPROVED',
  'PUBLISHED',
] as const;
export type DeliverableStatusCode = (typeof DELIVERABLE_STATUS_CODES)[number];
/** Platforms for deliverables and content-plan items (WS PLATFORMS). */
export const CONTENT_PLATFORM_CODES = [
  'INSTAGRAM',
  'YOUTUBE',
  'FACEBOOK',
  'DELIVERY_APPS',
  'WEBSITE',
  'ON_LOCATION',
  'OTHER',
] as const;
export const PLAN_STAGE_CODES = ['IDEAS', 'DRAFTING', 'SCHEDULED', 'PUBLISHED'] as const;

export const SETUP_CALL_MODE_CODES = ['PHONE', 'WHATSAPP_VIDEO', 'IN_PERSON_RAIPUR'] as const;
export const SETUP_CALL_TIME_CODES = ['MORNING', 'AFTERNOON', 'EVENING'] as const;

// ---------------------------------------------------------------------------------------------------------------
// Deal stages (§7 Deals): free movement among the open stages; LOST needs a reason and can be reopened to any open
// stage; WON only through "win", which creates the collaboration; WON is terminal at launch.

export const DEAL_ACTIONS = ['MOVE', 'WIN', 'LOSE', 'REOPEN'] as const;
export type DealAction = (typeof DEAL_ACTIONS)[number];

export function canDealTransition(from: DealStage, action: DealAction, to: DealStage): boolean {
  switch (action) {
    case 'MOVE':
      return isOpenStage(from) && isOpenStage(to) && from !== to;
    case 'WIN':
      return isOpenStage(from) && to === 'WON';
    case 'LOSE':
      return isOpenStage(from) && to === 'LOST';
    case 'REOPEN':
      return from === 'LOST' && isOpenStage(to);
  }
}

/**
 * What logging a conversation or a follow-up does to the stage (WS L882, `log-fu`): anything logged on a Lead means
 * it was pitched, unless they replied, which means Talking; "They replied" also moves a pitched deal to Talking.
 */
export function stageAfterActivity(stage: OpenDealStage, kind: UserActivityKind | 'FOLLOW_UP'): OpenDealStage {
  if (kind === 'THEY_REPLIED' && (stage === 'LEAD' || stage === 'PITCHED')) return 'TALKING';
  if (stage === 'LEAD') return 'PITCHED';
  return stage;
}

// ---------------------------------------------------------------------------------------------------------------
// Routed enquiry inbox (§7): NEW → ACCEPTED | DECLINED | REPORTED, once.

export const INBOX_ACTIONS = ['ACCEPT', 'DECLINE', 'REPORT'] as const;
export type InboxAction = (typeof INBOX_ACTIONS)[number];
const INBOX_TARGET: Record<InboxAction, InboxStatusCode> = {
  ACCEPT: 'ACCEPTED',
  DECLINE: 'DECLINED',
  REPORT: 'REPORTED',
};
export const canInboxTransition = (from: InboxStatusCode, action: InboxAction, to: InboxStatusCode): boolean =>
  from === 'NEW' && INBOX_TARGET[action] === to;

// ---------------------------------------------------------------------------------------------------------------
// Collaborations and deliverables. The UI lets the creator pick any status (WS L1006, L1013); the rules are on what
// a status needs and what it implies, not on the order.

/** Any change to a different status is allowed. COMPLETED and CANCELLED record when they happened. */
export const canCollabStatus = (from: CollabStatusCode, to: CollabStatusCode): boolean => from !== to;

/**
 * The collaboration status a deliverable change implies, or null for no change: leaving To do starts production on
 * a collaboration that had not started; a change request brings one that was waiting on the brand back into
 * production (WS L1013, L1805).
 */
export function collabStatusAfterDeliverable(
  collab: CollabStatusCode,
  deliverableTo: DeliverableStatusCode
): CollabStatusCode | null {
  if (collab === 'NOT_STARTED' && deliverableTo !== 'TO_DO') return 'IN_PRODUCTION';
  if (collab === 'WAITING_ON_BRAND' && deliverableTo === 'CHANGES_REQUESTED') return 'IN_PRODUCTION';
  return null;
}

/** PUBLISHED needs the live link (ADR-009.10). Returns the error code, or null when allowed. */
export function deliverableStatusProblem(
  to: DeliverableStatusCode,
  liveUrl: string | null
): 'LIVE_URL_REQUIRED' | null {
  return to === 'PUBLISHED' && !liveUrl ? 'LIVE_URL_REQUIRED' : null;
}

/** Past the agreed number of revisions: warned, never blocked (§7). */
export const revisionsOverLimit = (used: number, limit: number): boolean => used > limit;

/** "Win" deliverable lines (FRONTEND_CONTRACT §2.7): "2 x Reel" → 2 × "Reel"; other lines are one each. */
export function parseDeliverableLines(text: string): { title: string; quantity: number }[] {
  const out: { title: string; quantity: number }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^(\d+)\s*[x×]\s*(.+)$/i.exec(line);
    const n = m ? Number(m[1]) : NaN;
    if (m && n >= 1 && n <= 100) out.push({ title: (m[2] as string).trim().slice(0, 120), quantity: n });
    else out.push({ title: line.slice(0, 120), quantity: 1 });
  }
  return out.length ? out : [{ title: 'First deliverable', quantity: 1 }];
}

// ---------------------------------------------------------------------------------------------------------------
// Calendar dates ('YYYY-MM-DD'). Usage rights run in calendar months, not 30-day months (§7).

const parts = (d: string) => {
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  return { y, m, day };
};
const fmt = (y: number, m: number, d: number) =>
  `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** Adds calendar months; a day that does not exist in the target month becomes its last day (31 Jan + 1 → 28/29 Feb). */
export function addMonths(date: string, months: number): string {
  const { y, m, day } = parts(date);
  const total = y * 12 + (m - 1) + months;
  const ty = Math.floor(total / 12);
  const tm = (total % 12) + 1;
  return fmt(ty, tm, Math.min(day, daysInMonth(ty, tm)));
}

export function addCalendarDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole days from `a` to `b` (negative when b is earlier). */
export const daysBetween = (a: string, b: string): number =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** "Ending soon" = fewer than 45 days left (WS L451–458). */
export const ENDING_SOON_DAYS = 45;
/** The Today reminder for usage rights is due 30 days before they end (WS L451–458). */
export const RIGHTS_REMINDER_DAYS_BEFORE = 30;

export const RIGHTS_STATUSES = ['STARTS_LATER', 'ACTIVE', 'ENDING_SOON', 'EXPIRED'] as const;
export type RightsStatus = (typeof RIGHTS_STATUSES)[number];

export function rightsStatus(startsOn: string, endsOn: string, today: string): RightsStatus {
  if (today < startsOn) return 'STARTS_LATER';
  if (endsOn < today) return 'EXPIRED';
  return daysBetween(today, endsOn) < ENDING_SOON_DAYS ? 'ENDING_SOON' : 'ACTIVE';
}

/** Exclusivity is "ending soon" in the same 45-day window, counted from its end date. */
export const endingSoon = (endsOn: string | null, today: string): boolean =>
  !!endsOn && endsOn >= today && daysBetween(today, endsOn) < ENDING_SOON_DAYS;

// ---------------------------------------------------------------------------------------------------------------
// Tasks and Today (§3C, §7 Tasks, FRONTEND_CONTRACT §2.6/§2.7, ADR-009.14).

export const TASK_KINDS = [
  'MANUAL',
  'ENQUIRY',
  'FOLLOW_UP',
  'DELIVERABLE',
  'REVISION',
  'PUBLISH',
  'WAITING',
  'RIGHTS_ENDING',
  'EXCLUSIVITY_ENDING',
  'CONTENT',
  // P5 money: invoice a completed collaboration, payment due or overdue, a reminder the creator set.
  'INVOICE',
  'PAYMENT',
  'REMINDER',
  // P6 network: incoming connection and collaboration requests ("New for you").
  'CONNECTION',
  'COLLAB_REQUEST',
] as const;
export type TaskKind = (typeof TASK_KINDS)[number];
export const TASK_STATUSES = ['OPEN', 'DONE', 'SNOOZED', 'DISMISSED'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_ACTIONS = ['COMPLETE', 'SNOOZE', 'DISMISS', 'REOPEN'] as const;
export type TaskActionCode = (typeof TASK_ACTIONS)[number];

const TASK_TABLE: Record<TaskStatus, Partial<Record<TaskActionCode, readonly TaskStatus[]>>> = {
  OPEN: { COMPLETE: ['DONE'], SNOOZE: ['SNOOZED'], DISMISS: ['DISMISSED'] },
  // Snoozing again moves the date.
  SNOOZED: { COMPLETE: ['DONE'], SNOOZE: ['SNOOZED'], DISMISS: ['DISMISSED'], REOPEN: ['OPEN'] },
  DONE: { REOPEN: ['OPEN'] },
  DISMISSED: { REOPEN: ['OPEN'] },
};
export const canTaskTransition = (from: TaskStatus, action: TaskActionCode, to: TaskStatus): boolean =>
  (TASK_TABLE[from][action] ?? []).includes(to);

/** Kinds shown under "New for you" (WS NETK): requests from other people. P6 adds connection and collab requests. */
export const NEW_FOR_YOU_KINDS: readonly TaskKind[] = ['ENQUIRY', 'CONNECTION', 'COLLAB_REQUEST'];

export const TODAY_BUCKETS = ['OVERDUE', 'TODAY', 'NEW_FOR_YOU', 'NEXT_7_DAYS', 'LATER', 'WAITING', 'NO_DATE'] as const;
export type TodayBucket = (typeof TODAY_BUCKETS)[number];
export const TODAY_RANGES = ['today', 'week', 'all'] as const;
export type TodayRange = (typeof TODAY_RANGES)[number];
const RANGE_BUCKETS: Record<TodayRange, readonly TodayBucket[]> = {
  today: ['OVERDUE', 'TODAY', 'NEW_FOR_YOU'],
  week: ['OVERDUE', 'TODAY', 'NEW_FOR_YOU', 'NEXT_7_DAYS', 'WAITING', 'NO_DATE'],
  all: TODAY_BUCKETS,
};
export const bucketsFor = (range: TodayRange): readonly TodayBucket[] => RANGE_BUCKETS[range];

/**
 * Which Today group a visible task belongs to, for `today` in the creator's timezone. Undated automatic tasks are
 * "Waiting on brands"; undated manual tasks get their own "No date" group (ADR-009.14).
 */
export function taskBucket(t: { kind: TaskKind; dueOn: string | null }, today: string): TodayBucket {
  if (NEW_FOR_YOU_KINDS.includes(t.kind)) return 'NEW_FOR_YOU';
  if (!t.dueOn) return t.kind === 'MANUAL' ? 'NO_DATE' : 'WAITING';
  if (t.dueOn < today) return 'OVERDUE';
  if (t.dueOn === today) return 'TODAY';
  return daysBetween(today, t.dueOn) <= 7 ? 'NEXT_7_DAYS' : 'LATER';
}

/** A task is on the list when it is open, or snoozed until today or earlier. */
export const taskVisible = (t: { status: TaskStatus; snoozedUntil: string | null }, today: string): boolean =>
  t.status === 'OPEN' || (t.status === 'SNOOZED' && !!t.snoozedUntil && t.snoozedUntil <= today);

// ---------------------------------------------------------------------------------------------------------------
// Founding setup checklist (WS setupItems L688, ADR-009.12).

export const SETUP_ITEMS = [
  'PROFILE_COMPLETE',
  'FEATURE_THREE',
  'SHARE_LINK',
  'FIRST_BRAND_OR_DEAL',
  'SETUP_CALL',
] as const;
export type SetupItem = (typeof SETUP_ITEMS)[number];
export const SETUP_ITEM_LABELS: Record<SetupItem, string> = {
  PROFILE_COMPLETE: 'Complete your profile',
  FEATURE_THREE: 'Feature 3 pieces of your best work',
  SHARE_LINK: 'Share your profile link',
  FIRST_BRAND_OR_DEAL: 'Add your first brand or deal',
  SETUP_CALL: 'Book your free setup call',
};
