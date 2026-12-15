import { z } from 'zod';
import {
  COLLAB_BUDGETS,
  COLLAB_IDEA_MAX,
  COLLAB_IDEA_MIN,
  COLLAB_REQUEST_KINDS,
  COLLAB_REQUEST_STATUSES,
  COLLAB_TIMING_MAX,
  CONNECTION_NOTE_MAX,
  CONNECTION_STATUSES,
  FEATURED_PLACEMENTS,
  RELATIONSHIP_STATES,
  REPORT_DETAILS_MAX,
} from '../network-rules';
import { AVAILABILITY_VALUES } from '../profiles';
import { REPORT_REASONS } from '../workspace-rules';
import { CreatorCard, DirectoryFilters, IsoDate, LocationDto, PublicMediaRef } from './profile';

// Network and directory DTOs (BUILD_SPEC §3J, §3N, §8 Network; FRONTEND_CONTRACT §2.5, §3). Only public profile
// fields appear here: never phone, email, rates other than the public "from" price, or anything private.

const Limit = z.coerce.number().int().min(1).max(100).default(20);
const Cursor = z.string().max(400).optional();
const Timestamp = z.string();
const page = <T extends z.ZodType>(item: T, id: string) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() }).meta({ id });
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters.`)
    .transform((v) => v || null)
    .nullable()
    .optional();
/** Another creator: by id (workspace lists) or by link (a public profile page). */
const Target = {
  creatorId: z.uuid().optional(),
  slug: z.string().trim().toLowerCase().max(60).optional(),
};
const oneTarget = (v: { creatorId?: string | undefined; slug?: string | undefined }) => !!v.creatorId !== !!v.slug;
const targetMessage = { path: ['creatorId'], message: 'Choose a creator.' };

// ---------------------------------------------------------------------------------------------------------------
// Directory: facets and suggestions

const Count = z.object({ value: z.string(), label: z.string(), count: z.number().int() });
export const DirectoryFacets = z
  .object({
    total: z.number().int(),
    categories: z.array(Count),
    subcategories: z.array(Count.extend({ category: z.string() })),
    countries: z.array(Count),
    states: z.array(Count),
    districts: z.array(Count),
    cities: z.array(Count),
    languages: z.array(Count),
    platforms: z.array(Count),
    formats: z.array(Count),
    collabTypes: z.array(Count),
    availability: z.array(Count),
  })
  .meta({ id: 'DirectoryFacets' });
export const DirectoryFacetsQuery = DirectoryFilters;

export const SearchSuggestQuery = z.object({ q: z.string().trim().max(100) });
export const SearchSuggestions = z
  .object({
    items: z.array(
      z.object({
        kind: z.enum(['CATEGORY', 'DISTRICT', 'CITY', 'CREATOR']),
        /** What to show: "Food and Culinary", "Raipur", "Aarohi · @aarohi.cooks". */
        label: z.string(),
        /** The filter value (category slug, district slug, city name) or the creator's link. */
        value: z.string(),
      })
    ),
  })
  .meta({ id: 'SearchSuggestions' });

// ---------------------------------------------------------------------------------------------------------------
// People in the workspace

export const NetworkPerson = z
  .object({
    id: z.uuid(),
    slug: z.string(),
    displayName: z.string(),
    headline: z.string().nullable(),
    category: z.object({ slug: z.string(), label: z.string() }).nullable(),
    location: LocationDto,
    avatar: PublicMediaRef.nullable(),
    availability: z.enum(AVAILABILITY_VALUES),
    /** false when their profile is not public now: no link to it. */
    profilePublic: z.boolean(),
    allows: z.object({ connections: z.boolean(), collabRequests: z.boolean() }),
  })
  .meta({ id: 'NetworkPerson' });

/** A discover card: the public card plus where the viewer stands with this creator. */
export const DiscoverCard = CreatorCard.extend({
  id: z.uuid(),
  relationship: z.enum(RELATIONSHIP_STATES),
  /** The pending request to accept (INCOMING) or cancel (REQUESTED). */
  connectionRequestId: z.uuid().nullable(),
  saved: z.boolean(),
  allows: z.object({ connections: z.boolean(), collabRequests: z.boolean() }),
}).meta({ id: 'DiscoverCard' });
export const DiscoverPage = page(DiscoverCard, 'DiscoverPage');
export const DiscoverQuery = DirectoryFilters.extend({
  sort: z.enum(['relevance', 'new', 'updated', 'name']).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(24),
  cursor: Cursor,
});

// ---------------------------------------------------------------------------------------------------------------
// Connections

export const ConnectionDto = z
  .object({ id: z.uuid(), person: NetworkPerson, since: Timestamp })
  .meta({ id: 'Connection' });
export const ConnectionList = page(ConnectionDto, 'ConnectionList');
export const ConnectionListQuery = z.object({ limit: Limit, cursor: Cursor });

export const ConnectionRequestDto = z
  .object({
    id: z.uuid(),
    direction: z.enum(['INCOMING', 'OUTGOING']),
    person: NetworkPerson,
    note: z.string().nullable(),
    status: z.enum(CONNECTION_STATUSES),
    createdAt: Timestamp,
    respondedAt: Timestamp.nullable(),
  })
  .meta({ id: 'ConnectionRequest' });
export const ConnectionRequestList = page(ConnectionRequestDto, 'ConnectionRequestList');
export const ConnectionRequestListQuery = z.object({
  direction: z.enum(['incoming', 'outgoing']).default('incoming'),
  /** pending (default) or all. */
  status: z.enum(['pending', 'all']).default('pending'),
  limit: Limit,
  cursor: Cursor,
});
export const ConnectionRequestCreateRequest = z
  .object({ ...Target, note: optionalText(CONNECTION_NOTE_MAX) })
  .refine(oneTarget, targetMessage)
  .meta({ id: 'ConnectionRequestCreateRequest' });

// ---------------------------------------------------------------------------------------------------------------
// Saved and blocked

export const SavedCreatorDto = z.object({ person: NetworkPerson, savedAt: Timestamp }).meta({ id: 'SavedCreator' });
export const SavedCreatorList = page(SavedCreatorDto, 'SavedCreatorList');
export const BlockDto = z
  .object({
    /** Only what is needed to recognise and unblock them. */
    person: z.object({ id: z.uuid(), slug: z.string(), displayName: z.string() }),
    blockedAt: Timestamp,
  })
  .meta({ id: 'Block' });
export const BlockList = page(BlockDto, 'BlockList');
export const NetworkListQuery = z.object({ limit: Limit, cursor: Cursor });
export const SavedCreateRequest = z.object(Target).refine(oneTarget, targetMessage).meta({ id: 'SavedCreateRequest' });
export const BlockCreateRequest = z.object(Target).refine(oneTarget, targetMessage).meta({ id: 'BlockCreateRequest' });

// ---------------------------------------------------------------------------------------------------------------
// Collaboration requests

export const CollabRequestDto = z
  .object({
    id: z.uuid(),
    direction: z.enum(['INCOMING', 'OUTGOING']),
    person: NetworkPerson,
    kind: z.enum(COLLAB_REQUEST_KINDS),
    kindLabel: z.string(),
    idea: z.string(),
    timing: z.string(),
    budget: z.enum(COLLAB_BUDGETS),
    budgetLabel: z.string(),
    status: z.enum(COLLAB_REQUEST_STATUSES),
    statusLabel: z.string(),
    createdAt: Timestamp,
    respondedAt: Timestamp.nullable(),
    /** Your collaboration tracking this request, if you track it. */
    collaborationId: z.uuid().nullable(),
    footer: z.string(),
  })
  .meta({ id: 'CollabRequest' });
export const CollabRequestList = page(CollabRequestDto, 'CollabRequestList');
export const CollabRequestListQuery = z.object({
  direction: z.enum(['incoming', 'outgoing']).default('incoming'),
  status: z.enum(['pending', 'all']).default('all'),
  limit: Limit,
  cursor: Cursor,
});
export const CollabRequestCreateRequest = z
  .object({
    ...Target,
    kind: z.enum(COLLAB_REQUEST_KINDS).default('COLLAB_VIDEO'),
    idea: z
      .string()
      .trim()
      .min(COLLAB_IDEA_MIN, 'Describe your idea in a sentence or two.')
      .max(COLLAB_IDEA_MAX, `Use at most ${COLLAB_IDEA_MAX} characters.`),
    timing: optionalText(COLLAB_TIMING_MAX),
    budget: z.enum(COLLAB_BUDGETS).default('NO_BUDGET'),
  })
  .refine(oneTarget, targetMessage)
  .meta({ id: 'CollabRequestCreateRequest' });
/** "Track it as a collaboration in my workspace" is on by default (WS creq-accept). */
export const CollabRequestAcceptRequest = z
  .object({ track: z.boolean().default(true) })
  .meta({ id: 'CollabRequestAcceptRequest' });

// ---------------------------------------------------------------------------------------------------------------
// Reports (Q21) and featured placements (Q33)

export const PublicReportRequest = z
  .object({
    target: z.discriminatedUnion('type', [
      z.object({ type: z.literal('CREATOR'), slug: z.string().trim().toLowerCase().max(60) }),
      z.object({ type: z.literal('CONNECTION_REQUEST'), id: z.uuid() }),
      z.object({ type: z.literal('COLLAB_REQUEST'), id: z.uuid() }),
    ]),
    reason: z.enum(REPORT_REASONS),
    details: optionalText(REPORT_DETAILS_MAX),
    /** Optional, so the team can follow up with a visitor. */
    email: z.email('Enter a valid email.').max(254).nullable().optional(),
    /** Cloudflare Turnstile token (visitors only); required only when the server has Turnstile on. */
    turnstileToken: z.string().max(2048).nullish(),
  })
  .meta({ id: 'PublicReportRequest' });
export const PublicReportResponse = z
  .object({ received: z.literal(true), message: z.string() })
  .meta({ id: 'PublicReportResponse' });

export const FeaturedDto = z
  .object({
    id: z.uuid(),
    creatorId: z.uuid(),
    placement: z.enum(FEATURED_PLACEMENTS),
    reason: z.string(),
    startsOn: IsoDate,
    endsOn: IsoDate.nullable(),
    active: z.boolean(),
    createdAt: Timestamp,
    endedAt: Timestamp.nullable(),
    endReason: z.string().nullable(),
  })
  .meta({ id: 'FeaturedPlacement' });
export const FeaturedList = z.object({ items: z.array(FeaturedDto) }).meta({ id: 'FeaturedList' });
export const FeaturedCreateRequest = z
  .object({
    reason: z.string().trim().min(3, 'Add a reason.').max(500),
    /** Default: today (Asia/Kolkata). */
    startsOn: IsoDate.optional(),
    endsOn: IsoDate.nullable().optional(),
  })
  .refine((v) => !v.endsOn || !v.startsOn || v.endsOn >= v.startsOn, {
    path: ['endsOn'],
    message: 'The end date must be on or after the start date.',
  })
  .meta({ id: 'FeaturedCreateRequest' });
export const FeaturedEndRequest = z
  .object({ reason: z.string().trim().min(3, 'Add a reason.').max(500) })
  .meta({ id: 'FeaturedEndRequest' });
