import { z } from 'zod';
import { isValidPhone, stripPhone } from '../forms';
import { PORTFOLIO_KINDS } from '../profiles';
import {
  ACTIVITY_KINDS,
  BRAND_RELATIONSHIPS,
  COLLAB_STATUS_CODES,
  CONTACT_CHANNEL_CODES,
  CONTENT_PLATFORM_CODES,
  CONTRACT_STATUS_CODES,
  CREATOR_DEAL_SOURCES,
  DEAL_SOURCES,
  DEAL_STAGES,
  DELIVERABLE_STATUS_CODES,
  ENQUIRY_DECLINE_CODES,
  IN_APP_REPORT_REASON_CODES,
  INBOX_STATUSES,
  LOST_REASON_CODES,
  OPEN_DEAL_STAGES,
  PLAN_STAGE_CODES,
  RIGHTS_STATUSES,
  SETUP_CALL_MODE_CODES,
  SETUP_CALL_TIME_CODES,
  SETUP_ITEMS,
  TASK_KINDS,
  TASK_STATUSES,
  TODAY_BUCKETS,
  TODAY_RANGES,
  USER_ACTIVITY_KINDS,
} from '../workspace-rules';
import { InvoiceDetail } from './money';
import { IsoDate, PortfolioItem, VersionField } from './profile';

// Workspace core endpoints (BUILD_SPEC §8 Today/tasks, Deals, Enquiry inbox, Brands, Collaborations, Planner;
// FRONTEND_CONTRACT §2.5–§2.7). Everything here is private to the signed-in creator. Money is paise (integer),
// calendar days are 'YYYY-MM-DD', timestamps are ISO 8601 UTC.

const Paise = z.number().int().min(0).max(100_000_000_000);
const Timestamp = z.string();
const text = (max: number) => z.string().trim().max(max, `Use at most ${max} characters.`);
const required = (max: number, msg: string) => text(max).min(1, msg);
const optionalText = (max: number) =>
  text(max)
    .nullable()
    .optional()
    .transform((v) => (v === '' ? null : v));
/** "https://" links; http is accepted like the UI does, the message asks for https (WS L885). */
const WebLink = z
  .string()
  .trim()
  .max(500)
  .regex(/^https?:\/\/\S+$/, 'Add a full link starting with https://');
const linkFields = { name: required(80, 'Add a name and a full link starting with https://'), url: WebLink };
export const NamedLinkDto = z.object(linkFields).meta({ id: 'NamedLink' });
/** Request bodies inline the link shape: a named schema nested in a request would be emitted as an output. */
const Links = z.array(z.object(linkFields)).max(20, 'Add at most 20 links.');
const Limit = z.coerce.number().int().min(1).max(100).default(20);
const page = <T extends z.ZodType>(item: T, id: string) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() }).meta({ id });
const list = <T extends z.ZodType>(item: T, id: string) => z.object({ items: z.array(item) }).meta({ id });

// ---------------------------------------------------------------------------------------------------------------
// Brands (§3E).

export const BrandContactDto = z
  .object({
    id: z.uuid(),
    brandId: z.uuid(),
    name: z.string(),
    role: z.string().nullable(),
    channel: z.enum(CONTACT_CHANNEL_CODES),
    value: z.string(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
    notes: z.string().nullable(),
    isPrimary: z.boolean(),
    createdAt: Timestamp,
  })
  .meta({ id: 'BrandContact' });
export const BrandContactList = list(BrandContactDto, 'BrandContactList');

export const BrandDto = z
  .object({
    id: z.uuid(),
    name: z.string(),
    website: z.string().nullable(),
    industry: z.string().nullable(),
    city: z.string().nullable(),
    instagramHandle: z.string().nullable(),
    source: z.enum(DEAL_SOURCES),
    relationship: z.enum(BRAND_RELATIONSHIPS),
    notes: z.string().nullable(),
    tags: z.array(z.string()),
    /** Where the brand is billed (decides the default GST split) and its billing details for invoices. */
    gstStateCode: z.string().nullable(),
    billingAddress: z.string().nullable(),
    gstin: z.string().nullable(),
    openDealCount: z.number().int(),
    collaborationCount: z.number().int(),
    /** Latest deal activity with this brand (the activity log, as the UI computes it). */
    lastContactAt: Timestamp.nullable(),
    version: z.number().int(),
    createdAt: Timestamp,
    updatedAt: Timestamp,
  })
  .meta({ id: 'Brand' });
export const BrandList = page(BrandDto, 'BrandList');
export const BrandListQuery = z.object({
  /** Searches name, industry and city. */
  q: z.string().trim().max(100).optional(),
  limit: Limit,
  cursor: z.string().max(500).optional(),
});

const DealRef = z.object({ id: z.uuid(), title: z.string(), stage: z.enum(DEAL_STAGES), valuePaise: Paise.nullable() });
const CollabRef = z.object({ id: z.uuid(), title: z.string(), status: z.enum(COLLAB_STATUS_CODES) });
export const DealActivityDto = z
  .object({
    id: z.uuid(),
    dealId: z.uuid(),
    kind: z.enum(ACTIVITY_KINDS),
    body: z.string().nullable(),
    fromStage: z.enum(DEAL_STAGES).nullable(),
    toStage: z.enum(DEAL_STAGES).nullable(),
    at: Timestamp,
  })
  .meta({ id: 'DealActivity' });
export const DealActivityList = list(DealActivityDto, 'DealActivityList');

export const BrandDetail = BrandDto.extend({
  contacts: z.array(BrandContactDto),
  deals: z.array(DealRef),
  collaborations: z.array(CollabRef),
  /** Newest first, across this brand's deals (at most 50). */
  history: z.array(DealActivityDto),
}).meta({ id: 'BrandDetail' });

export const BrandSummary = z
  .object({
    brandId: z.uuid(),
    openDealCount: z.number().int(),
    wonDealCount: z.number().int(),
    lostDealCount: z.number().int(),
    collaborationCount: z.number().int(),
    /** Sum of agreed fees on collaborations with this brand (before GST). */
    agreedFeesPaise: Paise,
    /** "Paid you": received on this brand's invoices. */
    paidPaise: Paise,
    /** Balance left on this brand's issued invoices. */
    outstandingPaise: Paise,
    lastContactAt: Timestamp.nullable(),
  })
  .meta({ id: 'BrandSummary' });

const brandBillingFields = {
  gstStateCode: z.string().regex(/^[0-9]{2}$/, 'Choose a state.').nullable().optional(),
  billingAddress: optionalText(500),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[0-9]{2}[A-Z0-9]{13}$/, 'GSTIN should be 15 characters.')
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
};
export const BrandCreateRequest = z
  .object({
    name: required(120, 'Add the brand name.'),
    industry: optionalText(80),
    city: optionalText(80),
    website: optionalText(300),
    instagramHandle: optionalText(80),
    source: z.enum(CREATOR_DEAL_SOURCES).default('OWN_PITCH'),
    notes: optionalText(5000),
    ...brandBillingFields,
  })
  .meta({ id: 'BrandCreateRequest' });
export const BrandUpdateRequest = z
  .object({
    version: VersionField,
    name: required(120, 'Add the brand name.').optional(),
    industry: optionalText(80),
    city: optionalText(80),
    website: optionalText(300),
    instagramHandle: optionalText(80),
    source: z.enum(CREATOR_DEAL_SOURCES).optional(),
    relationship: z.enum(BRAND_RELATIONSHIPS).optional(),
    notes: optionalText(5000),
    tags: z.array(text(40).min(1)).max(20).optional(),
    ...brandBillingFields,
  })
  .meta({ id: 'BrandUpdateRequest' });

const contactFields = {
  name: required(120, 'Add a name and a number, email or handle.'),
  role: optionalText(80),
  channel: z.enum(CONTACT_CHANNEL_CODES).default('WHATSAPP'),
  value: required(200, 'Add a name and a number, email or handle.'),
  email: z.email('Please enter a valid email address.').max(254).nullable().optional(),
  phone: optionalText(20),
  notes: optionalText(1000),
  isPrimary: z.boolean().optional(),
};
export const BrandContactCreateRequest = z.object(contactFields).meta({ id: 'BrandContactCreateRequest' });
export const BrandContactUpdateRequest = z
  .object({
    name: contactFields.name.optional(),
    role: contactFields.role,
    channel: z.enum(CONTACT_CHANNEL_CODES).optional(),
    value: contactFields.value.optional(),
    email: contactFields.email,
    phone: contactFields.phone,
    notes: contactFields.notes,
    isPrimary: z.boolean().optional(),
  })
  .meta({ id: 'BrandContactUpdateRequest' });

// ---------------------------------------------------------------------------------------------------------------
// Deals (§3D, §7 Deals).

const BrandRef = z.object({ id: z.uuid(), name: z.string(), source: z.enum(DEAL_SOURCES) });
export const DealDto = z
  .object({
    id: z.uuid(),
    brand: BrandRef,
    title: z.string(),
    servicesText: z.string().nullable(),
    stage: z.enum(DEAL_STAGES),
    source: z.enum(DEAL_SOURCES),
    valuePaise: Paise.nullable(),
    expectedCloseOn: IsoDate.nullable(),
    nextFollowUpOn: IsoDate.nullable(),
    lastContactAt: Timestamp.nullable(),
    lostReason: z.enum(LOST_REASON_CODES).nullable(),
    wonAt: Timestamp.nullable(),
    lostAt: Timestamp.nullable(),
    collaborationId: z.uuid().nullable(),
    /** Routed to the creator by the Grovyn team (shows the "Grovyn" badge and "Report it"). */
    fromGrovynEnquiry: z.boolean(),
    notes: z.string().nullable(),
    links: z.array(NamedLinkDto),
    version: z.number().int(),
    createdAt: Timestamp,
    updatedAt: Timestamp,
  })
  .meta({ id: 'Deal' });
export const DealDetail = DealDto.extend({ activities: z.array(DealActivityDto) }).meta({ id: 'DealDetail' });
export const DealList = page(DealDto, 'DealList');
export const DealListQuery = z.object({
  filter: z.enum(['active', 'won', 'lost', 'all']).default('active'),
  brandId: z.uuid().optional(),
  limit: Limit,
  cursor: z.string().max(500).optional(),
});
export const DealPipeline = z
  .object({
    stages: z.array(z.object({ stage: z.enum(DEAL_STAGES), count: z.number().int(), valuePaise: Paise })),
  })
  .meta({ id: 'DealPipeline' });

const brandChoice = {
  brandId: z.uuid().optional(),
  /** Find-or-create by name, case-insensitive (§3D). */
  brandName: text(120).optional(),
};
const needsBrand = (v: { brandId?: string | undefined; brandName?: string | undefined }) =>
  !!v.brandId || !!v.brandName;
export const DealCreateRequest = z
  .object({
    ...brandChoice,
    title: text(120).default(''),
    stage: z.enum(OPEN_DEAL_STAGES).default('LEAD'),
    /** Default: today + the creator's follow-up days. */
    nextFollowUpOn: IsoDate.nullable().optional(),
    valuePaise: Paise.nullable().optional(),
    servicesText: optionalText(500),
    source: z.enum(CREATOR_DEAL_SOURCES).default('OWN_PITCH'),
  })
  .refine(needsBrand, { path: ['brandName'], message: 'Add the brand name.' })
  .meta({ id: 'DealCreateRequest' });

/** "Log an enquiry" (WS logEnquiry): brand + deal at Talking + "Enquiry received", in one request. */
export const DealQuickRequest = z
  .object({
    brandName: required(120, 'Add the brand name.'),
    source: z.enum(CREATOR_DEAL_SOURCES).default('INSTAGRAM_DM'),
    budgetPaise: Paise.nullable().optional(),
    ask: optionalText(120),
    message: optionalText(2000),
  })
  .meta({ id: 'DealQuickRequest' });

export const DealUpdateRequest = z
  .object({
    version: VersionField,
    title: required(120, 'Add a title.').optional(),
    servicesText: optionalText(500),
    valuePaise: Paise.nullable().optional(),
    expectedCloseOn: IsoDate.nullable().optional(),
    nextFollowUpOn: IsoDate.nullable().optional(),
    notes: optionalText(5000),
    links: Links.optional(),
  })
  .meta({ id: 'DealUpdateRequest' });
export const DealStageRequest = z
  .object({ version: VersionField, stage: z.enum(OPEN_DEAL_STAGES) })
  .meta({ id: 'DealStageRequest' });
export const DealLoseRequest = z
  .object({ version: VersionField, reason: z.enum(LOST_REASON_CODES).default('NO_REPLY') })
  .meta({ id: 'DealLoseRequest' });
export const DealReopenRequest = z
  .object({ version: VersionField, stage: z.enum(OPEN_DEAL_STAGES).default('TALKING') })
  .meta({ id: 'DealReopenRequest' });
export const DealFollowUpDoneRequest = z
  .object({
    version: VersionField,
    /** "Done, remind me in N days". Default: the creator's follow-up days. */
    days: z.number().int().min(1).max(30).optional(),
  })
  .meta({ id: 'DealFollowUpDoneRequest' });
export const DealActivityCreateRequest = z
  .object({
    kind: z.enum(USER_ACTIVITY_KINDS).default('MESSAGE'),
    body: required(2000, 'Write a short note about what happened.'),
    /** Default: today + the creator's follow-up days. */
    nextFollowUpOn: IsoDate.nullable().optional(),
  })
  .meta({ id: 'DealActivityCreateRequest' });

/** "Confirm the deal" (WS wonModal, §7): one transaction creates the collaboration. Idempotency-Key required. */
export const DealWinRequest = z
  .object({
    version: VersionField,
    agreedFeePaise: Paise,
    collaborationTitle: text(120).optional(),
    /** One deliverable per line, e.g. "2 x Reel". */
    deliverables: text(5000).default(''),
    firstDueOn: IsoDate.nullable().optional(),
    publishByOn: IsoDate.nullable().optional(),
    advancePct: z.number().int().min(0).max(100).default(50),
    /** Default: the creator's payment terms. */
    payWithinDays: z.number().int().min(0).max(365).optional(),
    usageScope: text(300).default('Organic on their pages'),
    usageMonths: z.number().int().min(0).max(120).default(3),
    barterItem: optionalText(200),
    barterValuePaise: Paise.nullable().optional(),
    /** "Create the advance invoice now" (checked by default): a DRAFT for the advance, when there is one (Q25). */
    createAdvanceInvoice: z.boolean().default(true),
  })
  .refine((v) => v.agreedFeePaise > 0 || !!v.barterItem, {
    path: ['barterItem'],
    message: 'For a barter-only deal, add what you will receive.',
  })
  .meta({ id: 'DealWinRequest' });

// ---------------------------------------------------------------------------------------------------------------
// Routed brand-enquiry inbox (§3D, §7 Enquiry inbox). Contact details appear only after the creator accepts.

export const InboxEnquiryDto = z
  .object({
    id: z.uuid(),
    status: z.enum(INBOX_STATUSES),
    routedAt: Timestamp,
    respondedAt: Timestamp.nullable(),
    brand: z.string(),
    industry: z.string().nullable(),
    city: z.string().nullable(),
    ask: z.string(),
    budget: z.string().nullable(),
    timeline: z.string().nullable(),
    /** Present only when ACCEPTED. */
    contact: z
      .object({ name: z.string(), email: z.string(), phone: z.string().nullable(), website: z.string().nullable() })
      .nullable(),
    dealId: z.uuid().nullable(),
  })
  .meta({ id: 'InboxEnquiry' });
export const InboxEnquiryList = list(InboxEnquiryDto, 'InboxEnquiryList');
export const InboxQuery = z.object({ status: z.enum(INBOX_STATUSES).optional() });
export const InboxAcceptResponse = z
  .object({ enquiry: InboxEnquiryDto, deal: DealDto })
  .meta({ id: 'InboxAcceptResponse' });
export const InboxDeclineRequest = z
  .object({ reason: z.enum(ENQUIRY_DECLINE_CODES).default('NOT_AVAILABLE_ON_DATES') })
  .meta({ id: 'InboxDeclineRequest' });
export const InboxReportRequest = z
  .object({ reason: z.enum(IN_APP_REPORT_REASON_CODES).default('SPAM'), details: optionalText(2000) })
  .meta({ id: 'InboxReportRequest' });

// ---------------------------------------------------------------------------------------------------------------
// Collaborations (§3F).

export const DeliverableDto = z
  .object({
    id: z.uuid(),
    collaborationId: z.uuid(),
    title: z.string(),
    platform: z.enum(CONTENT_PLATFORM_CODES),
    quantity: z.number().int(),
    dueOn: IsoDate.nullable(),
    publishByOn: IsoDate.nullable(),
    status: z.enum(DELIVERABLE_STATUS_CODES),
    revisionLimit: z.number().int(),
    revisionsUsed: z.number().int(),
    /** More change requests than agreed: a warning, never a block (§7). */
    overLimit: z.boolean(),
    liveUrl: z.string().nullable(),
    publishedAt: Timestamp.nullable(),
    notes: z.string().nullable(),
    sortOrder: z.number().int(),
    revisions: z.array(z.object({ id: z.uuid(), note: z.string(), requestedAt: Timestamp })),
  })
  .meta({ id: 'Deliverable' });
export const DeliverableList = list(DeliverableDto, 'DeliverableList');

export const UsageRightsDto = z
  .object({
    scopeText: z.string(),
    channels: z.array(z.string()),
    paidUsage: z.boolean(),
    territory: z.string().nullable(),
    startsOn: IsoDate,
    months: z.number().int(),
    /** startsOn + months, in calendar months. */
    endsOn: IsoDate,
    status: z.enum(RIGHTS_STATUSES),
    notes: z.string().nullable(),
  })
  .meta({ id: 'UsageRights' });
export const ExclusivityDto = z
  .object({
    text: z.string(),
    category: z.string().nullable(),
    startsOn: IsoDate.nullable(),
    endsOn: IsoDate.nullable(),
    endingSoon: z.boolean(),
  })
  .meta({ id: 'Exclusivity' });
export const BarterDto = z
  .object({
    item: z.string(),
    valuePaise: Paise,
    received: z.boolean(),
    receivedOn: IsoDate.nullable(),
    helperText: z.literal('Barter can count as income for tax. Check with your CA.'),
  })
  .meta({ id: 'Barter' });
export const CampaignMetricDto = z
  .object({
    id: z.uuid(),
    collaborationId: z.uuid(),
    deliverableId: z.uuid().nullable(),
    metric: z.string(),
    value: z.number().int(),
    recordedOn: IsoDate,
    source: z.literal('SELF_REPORTED'),
  })
  .meta({ id: 'CampaignMetric' });
export const CampaignMetricList = list(CampaignMetricDto, 'CampaignMetricList');

const With = z.object({
  kind: z.enum(['BRAND', 'CREATOR']),
  brandId: z.uuid().nullable(),
  partnerCreatorId: z.uuid().nullable(),
  /** The partner creator's profile slug, for opening their card. */
  partnerSlug: z.string().nullable(),
  name: z.string(),
});
export const CollaborationDto = z
  .object({
    id: z.uuid(),
    title: z.string(),
    status: z.enum(COLLAB_STATUS_CODES),
    with: With,
    dealId: z.uuid().nullable(),
    agreedFeePaise: Paise,
    contractStatus: z.enum(CONTRACT_STATUS_CODES),
    deliverableCounts: z.object({
      total: z.number().int(),
      submitted: z.number().int(),
      approved: z.number().int(),
      published: z.number().int(),
    }),
    barter: BarterDto.nullable(),
    usageRights: UsageRightsDto.nullable(),
    /** From the collaboration's invoices (void ones excluded; drafts count as invoiced, not as received). */
    money: z.object({
      invoicedPaise: Paise,
      receivedPaise: Paise,
      balancePaise: Paise,
      uninvoicedPaise: Paise,
    }),
    version: z.number().int(),
    createdAt: Timestamp,
    updatedAt: Timestamp,
  })
  .meta({ id: 'Collaboration' });
export const CollaborationDetail = CollaborationDto.extend({
  brief: z.string().nullable(),
  references: z.array(NamedLinkDto),
  contractLink: z.string().nullable(),
  advancePct: z.number().int(),
  payWithinDays: z.number().int(),
  defaultRevisionLimit: z.number().int(),
  startOn: IsoDate.nullable(),
  endOn: IsoDate.nullable(),
  completedAt: Timestamp.nullable(),
  cancelledAt: Timestamp.nullable(),
  deliverables: z.array(DeliverableDto),
  exclusivity: ExclusivityDto.nullable(),
  metrics: z.array(CampaignMetricDto),
}).meta({ id: 'CollaborationDetail' });
export const CollaborationList = page(CollaborationDto, 'CollaborationList');
export const CollaborationListQuery = z.object({
  /** active: not completed or cancelled; done: completed or cancelled (WS `cf`). */
  filter: z.enum(['active', 'done', 'all']).default('active'),
  brandId: z.uuid().optional(),
  limit: Limit,
  cursor: z.string().max(500).optional(),
});

export const CollaborationUpdateRequest = z
  .object({
    version: VersionField,
    title: required(120, 'Add a name.').optional(),
    brief: optionalText(5000),
    references: Links.optional(),
    contractStatus: z.enum(CONTRACT_STATUS_CODES).optional(),
    contractLink: optionalText(500),
    agreedFeePaise: Paise.optional(),
    defaultRevisionLimit: z.number().int().min(0).max(20).optional(),
    startOn: IsoDate.nullable().optional(),
    endOn: IsoDate.nullable().optional(),
  })
  .meta({ id: 'CollaborationUpdateRequest' });
export const CollaborationStatusRequest = z
  .object({ version: VersionField, status: z.enum(COLLAB_STATUS_CODES) })
  .meta({ id: 'CollaborationStatusRequest' });
export const TermsPutRequest = z
  .object({
    version: VersionField,
    advancePct: z.number().int().min(0).max(100),
    payWithinDays: z.number().int().min(0).max(365),
  })
  .meta({ id: 'TermsPutRequest' });
export const UsageRightsPutRequest = z
  .object({
    scopeText: required(300, 'Say what the brand can use the content for.'),
    startsOn: IsoDate,
    months: z.number().int().min(0).max(120),
    channels: z.array(text(40).min(1)).max(10).default([]),
    paidUsage: z.boolean().default(false),
    territory: optionalText(120),
    notes: optionalText(1000),
  })
  .meta({ id: 'UsageRightsPutRequest' });
export const ExclusivityPutRequest = z
  .object({
    text: required(300, 'Describe the exclusivity.'),
    category: optionalText(80),
    startsOn: IsoDate.nullable().optional(),
    endsOn: IsoDate.nullable().optional(),
  })
  .meta({ id: 'ExclusivityPutRequest' });
export const BarterPutRequest = z
  .object({
    item: required(200, 'Add what you received, or use Remove.'),
    valuePaise: Paise.default(0),
    received: z.boolean().default(false),
    receivedOn: IsoDate.nullable().optional(),
  })
  .meta({ id: 'BarterPutRequest' });

export const DeliverableCreateRequest = z
  .object({
    title: required(120, 'Describe the deliverable.'),
    quantity: z.number().int().min(1).max(100).default(1),
    dueOn: IsoDate.nullable().optional(),
    publishByOn: IsoDate.nullable().optional(),
    platform: z.enum(CONTENT_PLATFORM_CODES).default('INSTAGRAM'),
    /** Default: the collaboration's default revision limit. */
    revisionLimit: z.number().int().min(0).max(20).optional(),
    notes: optionalText(2000),
  })
  .meta({ id: 'DeliverableCreateRequest' });
export const DeliverableUpdateRequest = z
  .object({
    title: required(120, 'Describe the deliverable.').optional(),
    quantity: z.number().int().min(1).max(100).optional(),
    dueOn: IsoDate.nullable().optional(),
    publishByOn: IsoDate.nullable().optional(),
    platform: z.enum(CONTENT_PLATFORM_CODES).optional(),
    revisionLimit: z.number().int().min(0).max(20).optional(),
    liveUrl: WebLink.nullable().optional(),
    notes: optionalText(2000),
  })
  .meta({ id: 'DeliverableUpdateRequest' });
export const DeliverableStatusRequest = z
  .object({
    status: z.enum(DELIVERABLE_STATUS_CODES),
    /** Can be sent together with PUBLISHED. */
    liveUrl: WebLink.optional(),
  })
  .meta({ id: 'DeliverableStatusRequest' });
export const DeliverableStatusResponse = z
  .object({
    deliverable: DeliverableDto,
    collaborationStatus: z.enum(COLLAB_STATUS_CODES),
    /** Every deliverable is published ("All published. Time to invoice the balance."). */
    allPublished: z.boolean(),
  })
  .meta({ id: 'DeliverableStatusResponse' });
export const DeliverableRevisionRequest = z
  .object({ note: required(2000, 'Write what they asked for.') })
  .meta({ id: 'DeliverableRevisionRequest' });

export const CampaignMetricCreateRequest = z
  .object({
    deliverableId: z.uuid().nullable().optional(),
    metric: required(60, 'Name the figure, e.g. Views.'),
    value: z.number().int().min(0).max(100_000_000_000),
    recordedOn: IsoDate,
  })
  .meta({ id: 'CampaignMetricCreateRequest' });
export const CampaignMetricUpdateRequest = z
  .object({
    deliverableId: z.uuid().nullable().optional(),
    metric: required(60, 'Name the figure, e.g. Views.').optional(),
    value: z.number().int().min(0).max(100_000_000_000).optional(),
    recordedOn: IsoDate.optional(),
  })
  .meta({ id: 'CampaignMetricUpdateRequest' });

export const DealWinResponse = z
  .object({ deal: DealDto, collaboration: CollaborationDetail, advanceInvoice: InvoiceDetail.nullable() })
  .meta({ id: 'DealWinResponse' });

// ---------------------------------------------------------------------------------------------------------------
// Content planner (§3H).

export const PlanItemDto = z
  .object({
    id: z.uuid(),
    title: z.string(),
    stage: z.enum(PLAN_STAGE_CODES),
    platform: z.enum(CONTENT_PLATFORM_CODES),
    plannedOn: IsoDate.nullable(),
    caption: z.string().nullable(),
    referenceUrl: z.string().nullable(),
    collaboration: z.object({ id: z.uuid(), title: z.string() }).nullable(),
    portfolioItemId: z.uuid().nullable(),
    publishedAt: Timestamp.nullable(),
    version: z.number().int(),
    createdAt: Timestamp,
    updatedAt: Timestamp,
  })
  .meta({ id: 'PlanItem' });
export const PlanItemList = list(PlanItemDto, 'PlanItemList');
export const PlanQuery = z.object({
  from: IsoDate.optional(),
  to: IsoDate.optional(),
  stage: z.enum(PLAN_STAGE_CODES).optional(),
});
export const PlanCalendarQuery = z.object({ from: IsoDate, to: IsoDate });
export const PlanCalendar = z
  .object({
    events: z.array(
      z.object({
        type: z.enum(['CONTENT', 'DELIVERABLE_DUE', 'DELIVERABLE_PUBLISH']),
        date: IsoDate,
        title: z.string(),
        planItemId: z.uuid().nullable(),
        deliverableId: z.uuid().nullable(),
        collaborationId: z.uuid().nullable(),
        done: z.boolean(),
      })
    ),
  })
  .meta({ id: 'PlanCalendar' });
export const PlanItemCreateRequest = z
  .object({
    title: required(120, 'Add a title.'),
    stage: z.enum(PLAN_STAGE_CODES).default('IDEAS'),
    platform: z.enum(CONTENT_PLATFORM_CODES).default('INSTAGRAM'),
    plannedOn: IsoDate.nullable().optional(),
    caption: optionalText(2200),
    referenceUrl: optionalText(500),
    collaborationId: z.uuid().nullable().optional(),
  })
  .meta({ id: 'PlanItemCreateRequest' });
export const PlanItemUpdateRequest = z
  .object({
    version: VersionField,
    title: required(120, 'Add a title.').optional(),
    stage: z.enum(PLAN_STAGE_CODES).optional(),
    platform: z.enum(CONTENT_PLATFORM_CODES).optional(),
    plannedOn: IsoDate.nullable().optional(),
    caption: optionalText(2200),
    referenceUrl: optionalText(500),
    collaborationId: z.uuid().nullable().optional(),
  })
  .meta({ id: 'PlanItemUpdateRequest' });
export const PlanToPortfolioRequest = z
  .object({
    /** Default from the platform: YouTube → YOUTUBE, otherwise REEL. */
    kind: z.enum(PORTFOLIO_KINDS).optional(),
    /** Default: the item's reference link, when it is an https link. */
    url: z.string().trim().max(500).optional(),
  })
  .meta({ id: 'PlanToPortfolioRequest' });
export const PlanToPortfolioResponse = z
  .object({ item: PlanItemDto, portfolioItem: PortfolioItem })
  .meta({ id: 'PlanToPortfolioResponse' });

// ---------------------------------------------------------------------------------------------------------------
// Tasks, Today and the founding setup checklist (§3C).

export const TaskDto = z
  .object({
    id: z.uuid(),
    kind: z.enum(TASK_KINDS),
    title: z.string(),
    sub: z.string().nullable(),
    dueOn: IsoDate.nullable(),
    status: z.enum(TASK_STATUSES),
    snoozedUntil: IsoDate.nullable(),
    isAuto: z.boolean(),
    source: z
      .object({
        type: z.enum([
          'BRAND_ENQUIRY',
          'DEAL',
          'DELIVERABLE',
          'COLLABORATION',
          'CONTENT_PLAN_ITEM',
          'INVOICE',
          'CONNECTION_REQUEST',
          'COLLAB_REQUEST',
        ]),
        id: z.uuid(),
      })
      .nullable(),
    completedAt: Timestamp.nullable(),
    createdAt: Timestamp,
    /** The collaboration this task belongs to (its source, or the source deliverable's collaboration). */
    collaborationId: z.uuid().nullable(),
  })
  .meta({ id: 'Task' });
export const TaskList = page(TaskDto, 'TaskList');
export const TaskListQuery = z.object({
  status: z.enum(['open', 'done', 'all']).default('open'),
  limit: Limit,
  cursor: z.string().max(500).optional(),
});
export const TaskCreateRequest = z
  .object({ title: required(200, 'Describe the task.'), dueOn: IsoDate.nullable().optional() })
  .meta({ id: 'TaskCreateRequest' });
export const TaskUpdateRequest = z
  .object({ title: required(200, 'Describe the task.').optional(), dueOn: IsoDate.nullable().optional() })
  .meta({ id: 'TaskUpdateRequest' });
export const TaskSnoozeRequest = z.object({ until: IsoDate }).meta({ id: 'TaskSnoozeRequest' });

export const TodayQuery = z.object({ range: z.enum(TODAY_RANGES).default('week') });
export const TodayResponse = z
  .object({
    /** The creator's calendar date in their timezone. */
    today: IsoDate,
    timezone: z.string(),
    range: z.enum(TODAY_RANGES),
    displayName: z.string(),
    /** No work, deals or collaborations yet: the UI shows the welcome card. */
    isDayOne: z.boolean(),
    /** Overdue + today + new for you. */
    needsYouToday: z.number().int(),
    groups: z.array(z.object({ bucket: z.enum(TODAY_BUCKETS), items: z.array(TaskDto) })),
    activeCollaborations: z.array(
      z.object({
        id: z.uuid(),
        title: z.string(),
        with: z.string(),
        approved: z.number().int(),
        total: z.number().int(),
      })
    ),
    profileStrengthPercent: z.number().int(),
    /** The money strip (WS vToday), only once there is money to show. */
    money: z
      .object({
        receivedThisMonthPaise: Paise,
        outstandingPaise: Paise,
        overduePaise: Paise,
        wonNotInvoicedPaise: Paise,
      })
      .nullable(),
    /** The network card (WS vToday): connections, requests to answer (connection + collaboration), saved creators. */
    network: z.object({
      connections: z.number().int(),
      requestsToAnswer: z.number().int(),
      saved: z.number().int(),
    }),
  })
  .meta({ id: 'TodayResponse' });

export const SetupChecklist = z
  .object({
    items: z.array(z.object({ key: z.enum(SETUP_ITEMS), label: z.string(), done: z.boolean() })),
    doneCount: z.number().int(),
    total: z.number().int(),
    allDone: z.boolean(),
    hidden: z.boolean(),
  })
  .meta({ id: 'SetupChecklist' });

export const SetupCallCreateRequest = z
  .object({
    mode: z.enum(SETUP_CALL_MODE_CODES).default('PHONE'),
    time: z.enum(SETUP_CALL_TIME_CODES).default('EVENING'),
    phone: z
      .string()
      .trim()
      .max(20)
      .refine((v) => v !== '' && isValidPhone(v), 'Add a valid phone or WhatsApp number so we can reach you.')
      .transform(stripPhone),
    note: optionalText(1000),
  })
  .meta({ id: 'SetupCallCreateRequest' });
export const SetupCallResponse = z
  .object({
    id: z.uuid(),
    mode: z.enum(SETUP_CALL_MODE_CODES),
    time: z.enum(SETUP_CALL_TIME_CODES),
    status: z.enum(['REQUESTED', 'SCHEDULED', 'DONE', 'CANCELLED']),
    createdAt: Timestamp,
  })
  .meta({ id: 'SetupCallResponse' });
