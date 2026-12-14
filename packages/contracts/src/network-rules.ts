// Network rules (BUILD_SPEC §3J, §7 Network, FRONTEND_CONTRACT §2.5/§2.8, Q21, Q24, Q33; ADR-016).
// Connections and collaboration requests are small state machines: one transition function each, with a table of
// allowed actions per status and side, and a unit test for every combination.

// ---------------------------------------------------------------------------------------------------------------
// Connections

export const CONNECTION_STATUSES = ['PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN', 'REMOVED'] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];
export const CONNECTION_ACTIONS = ['ACCEPT', 'DECLINE', 'WITHDRAW', 'REMOVE'] as const;
export type ConnectionAction = (typeof CONNECTION_ACTIONS)[number];
/** Who acts: the creator who sent the request, or the one who received it. */
export type RequestSide = 'REQUESTER' | 'RECIPIENT';

const CONNECTION_TABLE: Record<
  ConnectionStatus,
  Partial<Record<ConnectionAction, { by: readonly RequestSide[]; to: ConnectionStatus }>>
> = {
  PENDING: {
    ACCEPT: { by: ['RECIPIENT'], to: 'ACCEPTED' },
    DECLINE: { by: ['RECIPIENT'], to: 'DECLINED' },
    WITHDRAW: { by: ['REQUESTER'], to: 'WITHDRAWN' },
  },
  ACCEPTED: { REMOVE: { by: ['REQUESTER', 'RECIPIENT'], to: 'REMOVED' } },
  DECLINED: {},
  WITHDRAWN: {},
  REMOVED: {},
};

/** The status after `action` by `side`, or null when not allowed. */
export function connectionAfter(
  status: ConnectionStatus,
  action: ConnectionAction,
  side: RequestSide
): ConnectionStatus | null {
  const t = CONNECTION_TABLE[status][action];
  return t && t.by.includes(side) ? t.to : null;
}

export const CONNECTION_NOTE_MAX = 200;

// ---------------------------------------------------------------------------------------------------------------
// Collaboration requests

export const COLLAB_REQUEST_STATUSES = ['PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN', 'EXPIRED'] as const;
export type CollabRequestStatusCode = (typeof COLLAB_REQUEST_STATUSES)[number];
/** WS shows "Cancelled" for WITHDRAWN; EXPIRED is API-only (FRONTEND_CONTRACT §2.5). */
export const COLLAB_REQUEST_STATUS_LABELS: Record<CollabRequestStatusCode, string> = {
  PENDING: 'Pending',
  ACCEPTED: 'Accepted',
  DECLINED: 'Declined',
  WITHDRAWN: 'Cancelled',
  EXPIRED: 'Expired',
};
export const COLLAB_REQUEST_ACTIONS = ['ACCEPT', 'DECLINE', 'WITHDRAW', 'EXPIRE'] as const;
export type CollabRequestAction = (typeof COLLAB_REQUEST_ACTIONS)[number];
export type CollabRequestActor = RequestSide | 'SYSTEM';

const COLLAB_TABLE: Record<
  CollabRequestStatusCode,
  Partial<Record<CollabRequestAction, { by: readonly CollabRequestActor[]; to: CollabRequestStatusCode }>>
> = {
  PENDING: {
    ACCEPT: { by: ['RECIPIENT'], to: 'ACCEPTED' },
    DECLINE: { by: ['RECIPIENT'], to: 'DECLINED' },
    WITHDRAW: { by: ['REQUESTER'], to: 'WITHDRAWN' },
    EXPIRE: { by: ['SYSTEM'], to: 'EXPIRED' },
  },
  ACCEPTED: {},
  DECLINED: {},
  WITHDRAWN: {},
  EXPIRED: {},
};

export function collabRequestAfter(
  status: CollabRequestStatusCode,
  action: CollabRequestAction,
  by: CollabRequestActor
): CollabRequestStatusCode | null {
  const t = COLLAB_TABLE[status][action];
  return t && t.by.includes(by) ? t.to : null;
}

/** WS CTYPES L272. */
export const COLLAB_REQUEST_KINDS = [
  'COLLAB_VIDEO',
  'JOINT_SHOOT',
  'GUEST_APPEARANCE',
  'EVENT_OR_MEETUP',
  'OTHER',
] as const;
export type CollabRequestKind = (typeof COLLAB_REQUEST_KINDS)[number];
export const COLLAB_REQUEST_KIND_LABELS: Record<CollabRequestKind, string> = {
  COLLAB_VIDEO: 'Collab Reel or video',
  JOINT_SHOOT: 'Joint shoot',
  GUEST_APPEARANCE: 'Guest appearance',
  EVENT_OR_MEETUP: 'Event or meetup',
  OTHER: 'Other',
};
/** WS BUDGETS L273. */
export const COLLAB_BUDGETS = ['NO_BUDGET', 'SPLIT_COSTS', 'BRAND_PAYING', 'REQUESTER_PAYS'] as const;
export type CollabBudget = (typeof COLLAB_BUDGETS)[number];
export const COLLAB_BUDGET_LABELS: Record<CollabBudget, string> = {
  NO_BUDGET: 'No budget, just for fun',
  SPLIT_COSTS: 'We split costs',
  BRAND_PAYING: 'A brand is paying',
  REQUESTER_PAYS: 'I will pay you',
};
export const COLLAB_IDEA_MIN = 10;
export const COLLAB_IDEA_MAX = 600;
export const COLLAB_TIMING_MAX = 100;
/** WS: an empty "When" means flexible. */
export const COLLAB_TIMING_DEFAULT = 'Flexible';
export const COLLAB_REQUEST_FOOTER =
  'Exchange contact details only when you are comfortable. Grovyn never shares your phone or email.';

/**
 * "Track it as a collaboration in my workspace" (WS trackCreq L1359): the collaboration a request becomes, with the
 * other creator as partner. Values the UI fixes are fixed here; the creator edits the rest later.
 */
export function trackedCollaboration(v: {
  kind: CollabRequestKind;
  partnerName: string;
  idea: string;
  today: string;
  addDays: (d: string, n: number) => string;
}) {
  const label = COLLAB_REQUEST_KIND_LABELS[v.kind];
  return {
    title: `${label} with ${v.partnerName}`.slice(0, 120),
    brief: v.idea,
    agreedFeePaise: 0,
    deliverable: { title: label, quantity: 1, dueOn: v.addDays(v.today, 14), revisionLimit: 0 },
    usageScope: 'Shared between both creators',
    usageMonths: 0,
    advancePct: 0,
    payWithinDays: 0,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Relationship between the viewer and another creator (discover cards, person drawer)

export const RELATIONSHIP_STATES = ['NONE', 'REQUESTED', 'INCOMING', 'CONNECTED'] as const;
export type RelationshipState = (typeof RELATIONSHIP_STATES)[number];

/** From the active connection row between viewer and other (if any). */
export function relationshipOf(
  active: { status: 'PENDING' | 'ACCEPTED'; viewerIsRequester: boolean } | null
): RelationshipState {
  if (!active) return 'NONE';
  if (active.status === 'ACCEPTED') return 'CONNECTED';
  return active.viewerIsRequester ? 'REQUESTED' : 'INCOMING';
}

// ---------------------------------------------------------------------------------------------------------------
// Reports (Q21: one reason enum; the public profile shows its own list)

export const PUBLIC_REPORT_REASON_CODES = [
  'FAKE_OR_IMPERSONATED',
  'STOLEN_CONTENT',
  'MISLEADING_FIGURES',
  'INAPPROPRIATE_CONTENT',
  'OTHER',
] as const;
export const REPORT_REASON_LABELS = {
  FAKE_OR_IMPERSONATED: 'Fake or impersonated profile',
  SPAM: 'Spam requests',
  HARASSMENT: 'Harassment',
  MONEY_UPFRONT: 'Asked for money upfront',
  PERSONAL_DOCUMENTS: 'Asked for personal documents',
  INAPPROPRIATE_CONTENT: 'Inappropriate content',
  STOLEN_CONTENT: 'Stolen content',
  MISLEADING_FIGURES: 'Misleading figures or claims',
  OTHER: 'Something else',
} as const;
export const REPORT_DETAILS_MAX = 2000;
export const REPORT_TARGET_TYPES = ['CREATOR', 'CONNECTION_REQUEST', 'COLLAB_REQUEST'] as const;

// ---------------------------------------------------------------------------------------------------------------
// Directory

export const DIRECTORY_SORTS = ['relevance', 'new', 'updated', 'name'] as const;
export type DirectorySort = (typeof DIRECTORY_SORTS)[number];
export const AVAILABILITY_LABELS = {
  OPEN: 'Open to work',
  LIMITED: 'Limited availability',
  NOT_AVAILABLE: 'Not available',
} as const;
export const FEATURED_PLACEMENTS = ['DIRECTORY'] as const;
/** Suggestions (DIR suggest L343): up to 8 in all, at most 5 creators, from 2 characters. */
export const SUGGEST_MIN_CHARS = 2;
export const SUGGEST_MAX = 8;
export const SUGGEST_MAX_CREATORS = 5;
/** A featured placement is active on `today` (IST) when it has started, has not ended and was not ended early. */
export const featuredActive = (
  f: { startsOn: string; endsOn: string | null; endedAt: unknown },
  today: string
): boolean => !f.endedAt && f.startsOn <= today && (f.endsOn === null || f.endsOn >= today);
