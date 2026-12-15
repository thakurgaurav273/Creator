import { z } from 'zod';
import {
  AVAILABILITY_VALUES,
  HTTPS_URL,
  INSIGHT_EVENT_KINDS,
  MAX_BIO_LINKS,
  OWNERSHIP_STATUSES,
  PORTFOLIO_KINDS,
  PROFILE_STATUSES,
  PUBLISH_REQUIREMENTS,
  RATE_VISIBILITIES,
  REFERRER_BUCKETS,
  SLUG_PATTERN,
  STRENGTH_CHECKS,
  VISIBILITY_KEYS,
} from '../profiles';

// Profile and presence endpoints (BUILD_SPEC §8 Presence, Public; FRONTEND_CONTRACT §2.5, §2.6, §3.4, §7.2).
// Money in the API is paise (integer); the UI shows rupees. Calendar dates are 'YYYY-MM-DD'. Every metric has a
// source and a date (§1). Public DTOs are explicit allowlists: nothing private can be added by accident.

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const IsoDate = z.string().regex(DATE, 'Use a date like 2026-12-31.');
const Paise = z.number().int().min(0).max(100_000_000_000);
const Slug = z.string().regex(/^[a-z0-9-]{1,60}$/);
const httpsUrl = (msg: string) =>
  z
    .string()
    .trim()
    .max(500)
    .regex(HTTPS_URL, msg)
    .refine((v) => !/\s/.test(v), msg);
const text = (max: number) => z.string().trim().max(max, `Use at most ${max} characters.`);
const nullableText = (max: number) =>
  text(max)
    .nullable()
    .transform((v) => (v === '' ? null : v));
/** Optimistic concurrency (BUILD_SPEC §8): editable aggregates send the version they read. */
export const VersionField = z.number().int().min(1);

const boolShape = <K extends readonly string[]>(keys: K) =>
  Object.fromEntries(keys.map((k) => [k, z.boolean()])) as { [P in K[number]]: z.ZodBoolean };

export const VisibilitySettings = z.object(boolShape(VISIBILITY_KEYS)).meta({ id: 'VisibilitySettings' });

const MediaUrls = z.object({ small: z.string(), large: z.string() });
export const MediaRef = z
  .object({
    id: z.uuid(),
    status: z.enum(['PENDING', 'PROCESSING', 'READY', 'REJECTED']),
    /** Variant URLs, present only when READY. */
    urls: MediaUrls.nullable(),
    width: z.number().int().nullable(),
    height: z.number().int().nullable(),
  })
  .meta({ id: 'MediaRef' });

export const PublicMediaRef = z
  .object({ urls: MediaUrls, width: z.number().int(), height: z.number().int() })
  .meta({ id: 'PublicMediaRef' });

const Check = <K extends readonly [string, ...string[]]>(keys: K) =>
  z.object({ key: z.enum(keys), label: z.string(), done: z.boolean() });

const Labelled = z.object({ slug: z.string(), label: z.string() });

export const LocationDto = z
  .object({
    city: z.string().nullable(),
    district: z.object({ slug: z.string(), name: z.string(), nameHi: z.string().nullable() }).nullable(),
    state: z.object({ gstStateCode: z.string(), name: z.string() }).nullable(),
    country: z.object({ code: z.string(), name: z.string() }).nullable(),
  })
  .meta({ id: 'Location' });

/** GET /me/profile: the owner's view, including private settings. Never served publicly. */
export const MyProfile = z
  .object({
    id: z.uuid(),
    slug: z.string(),
    publicUrl: z.string(),
    displayName: z.string(),
    fullName: z.string().nullable(),
    headline: z.string().nullable(),
    about: z.string().nullable(),
    location: LocationDto,
    primaryCategory: z.string().nullable(),
    subcategories: z.array(z.string()),
    formats: z.array(z.string()),
    openTo: z.array(z.string()),
    languages: z.array(z.string()),
    availability: z.enum(AVAILABILITY_VALUES),
    status: z.enum(PROFILE_STATUSES),
    reviewMessage: z.string().nullable(),
    reviewedAt: z.iso.datetime().nullable(),
    publishedAt: z.iso.datetime().nullable(),
    publicationConsentAt: z.iso.datetime().nullable(),
    visibility: VisibilitySettings,
    showRates: z.boolean(),
    madeWithGrovyn: z.boolean(),
    foundingBadgeAt: z.iso.datetime().nullable(),
    avatar: MediaRef.nullable(),
    cover: MediaRef.nullable(),
    strength: z.object({ percent: z.number().int(), checks: z.array(Check(STRENGTH_CHECKS)) }),
    publishChecklist: z.array(Check(PUBLISH_REQUIREMENTS)),
    version: z.number().int(),
  })
  .meta({ id: 'MyProfile' });

const slugList = z.array(Slug).max(20);

export const ProfilePatchRequest = z
  .object({
    version: VersionField,
    displayName: z.string().trim().min(1, 'Add your display name.').max(60, 'Use at most 60 characters.').optional(),
    fullName: nullableText(100).optional(),
    headline: nullableText(120).optional(),
    about: nullableText(1500).optional(),
    city: nullableText(80).optional(),
    districtSlug: Slug.nullable().optional(),
    stateGstCode: z.string().regex(/^[0-9]{2}$/).nullable().optional(),
    countryCode: z.string().regex(/^[A-Z]{2}$/).nullable().optional(),
    primaryCategory: Slug.nullable().optional(),
    subcategories: slugList.optional(),
    formats: slugList.optional(),
    openTo: slugList.optional(),
    languages: z.array(z.string().regex(/^[a-z]{2,8}$/)).max(10).optional(),
    availability: z.enum(AVAILABILITY_VALUES).optional(),
    visibility: VisibilitySettings.partial().optional(),
    showRates: z.boolean().optional(),
    madeWithGrovyn: z.boolean().optional(),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(SLUG_PATTERN, 'Use 3–50 lower-case letters, numbers and dashes.')
      .optional(),
    avatarMediaId: z.uuid().nullable().optional(),
    coverMediaId: z.uuid().nullable().optional(),
  })
  .meta({ id: 'ProfilePatchRequest' });

export const PublishRequest = z
  .object({
    /** "I agree that my profile, work and links are shown publicly on Grovyn." Must be true. */
    publicationConsent: z.literal(true, { error: 'Please agree to publish your profile.' }),
    consentVersion: z.string().min(1).max(40),
  })
  .meta({ id: 'PublishRequest' });

export const OnboardingResponse = z
  .object({
    status: z.enum(PROFILE_STATUSES),
    canPublish: z.boolean(),
    checklist: z.array(Check(PUBLISH_REQUIREMENTS)),
    reviewMessage: z.string().nullable(),
    consentVersion: z.string(),
  })
  .meta({ id: 'OnboardingResponse' });

// ---- Social accounts ----------------------------------------------------------------------------------------

export const SocialAccount = z
  .object({
    id: z.uuid(),
    platform: z.string(),
    handle: z.string().nullable(),
    url: z.string(),
    showOnProfile: z.boolean(),
    ownership: z.enum(OWNERSHIP_STATUSES),
    ownershipCheckedAt: z.iso.datetime().nullable(),
    followers: z.object({ count: z.number().int(), source: z.literal('SELF_REPORTED'), asOf: IsoDate }).nullable(),
    isPrimary: z.boolean(),
    sortOrder: z.number().int(),
  })
  .meta({ id: 'SocialAccount' });

const Followers = z.object({ count: z.number().int().min(0).max(10_000_000_000), asOf: IsoDate });
export const SocialAccountInput = z
  .object({
    platform: Slug,
    handle: nullableText(100).optional(),
    url: httpsUrl('Use a full link starting with https://'),
    showOnProfile: z.boolean().default(true),
    followers: Followers.nullable().optional(),
    isPrimary: z.boolean().default(false),
  })
  .meta({ id: 'SocialAccountCreateRequest' });
export const SocialAccountPatch = z
  .object({
    platform: Slug.optional(),
    handle: nullableText(100).optional(),
    url: httpsUrl('Use a full link starting with https://').optional(),
    showOnProfile: z.boolean().optional(),
    followers: Followers.nullable().optional(),
    isPrimary: z.boolean().optional(),
  })
  .meta({ id: 'SocialAccountUpdateRequest' });

// ---- Bio links ----------------------------------------------------------------------------------------------

export const BioLinkDto = z
  .object({ id: z.uuid(), title: z.string(), url: z.string(), enabled: z.boolean(), sortOrder: z.number().int() })
  .meta({ id: 'BioLinkDto' });
export const BioLinkInput = z
  .object({
    title: z.string().trim().min(1, 'Add the button text.').max(60, 'Use at most 60 characters.'),
    url: httpsUrl('Use a full link starting with https://'),
    enabled: z.boolean().default(true),
  })
  .meta({ id: 'BioLinkCreateRequest' });
export const BioLinkPatch = z
  .object({
    title: z.string().trim().min(1, 'Add the button text.').max(60, 'Use at most 60 characters.').optional(),
    url: httpsUrl('Use a full link starting with https://').optional(),
    enabled: z.boolean().optional(),
  })
  .meta({ id: 'BioLinkUpdateRequest' });
export const OrderRequest = z.object({ ids: z.array(z.uuid()).min(1).max(200) }).meta({ id: 'OrderRequest' });
export const BIO_LINK_LIMIT_MESSAGE = `You can add up to ${MAX_BIO_LINKS} links.`;

// ---- Audience -----------------------------------------------------------------------------------------------

const Row = z.object({ label: z.string().trim().min(1).max(60), value: text(60) });
const RowOut = z.object({ label: z.string(), value: z.string() });
export const AudienceSnapshot = z
  .object({
    id: z.uuid(),
    platform: z.string().nullable(),
    source: z.literal('SELF_REPORTED'),
    sourceNote: z.string().nullable(),
    asOf: IsoDate,
    rows: z.array(RowOut),
    topCities: z.array(RowOut).nullable(),
    ageBands: z.array(RowOut).nullable(),
    genderSplit: z.array(RowOut).nullable(),
  })
  .meta({ id: 'AudienceSnapshot' });
export const AudienceSnapshotInput = z
  .object({
    platform: Slug.nullable().optional(),
    sourceNote: nullableText(200).optional(),
    asOf: IsoDate,
    rows: z.array(Row).max(30),
    topCities: z.array(Row).max(20).nullable().optional(),
    ageBands: z.array(Row).max(20).nullable().optional(),
    genderSplit: z.array(Row).max(10).nullable().optional(),
  })
  .meta({ id: 'AudienceSnapshotCreateRequest' });
export const AudienceSnapshotPatch = z
  .object({
    platform: Slug.nullable().optional(),
    sourceNote: nullableText(200).optional(),
    asOf: IsoDate.optional(),
    rows: z.array(Row).max(30).optional(),
    topCities: z.array(Row).max(20).nullable().optional(),
    ageBands: z.array(Row).max(20).nullable().optional(),
    genderSplit: z.array(Row).max(10).nullable().optional(),
  })
  .meta({ id: 'AudienceSnapshotUpdateRequest' });

// ---- Services -----------------------------------------------------------------------------------------------

export const ServiceDto = z
  .object({
    id: z.uuid(),
    name: z.string(),
    description: z.string().nullable(),
    platform: z.string().nullable(),
    format: z.string().nullable(),
    rateMinPaise: z.number().int().nullable(),
    rateMaxPaise: z.number().int().nullable(),
    currency: z.literal('INR'),
    rateVisibility: z.enum(RATE_VISIBILITIES),
    turnaroundDays: z.number().int().nullable(),
    includes: z.array(z.string()),
    sortOrder: z.number().int(),
    active: z.boolean(),
  })
  .meta({ id: 'ServiceDto' });
const serviceFields = {
  name: z.string().trim().min(1, 'Name the service.').max(80),
  description: nullableText(500).optional(),
  platform: Slug.nullable().optional(),
  format: Slug.nullable().optional(),
  rateMinPaise: Paise.nullable().optional(),
  rateMaxPaise: Paise.nullable().optional(),
  turnaroundDays: z.number().int().min(0).max(365).nullable().optional(),
};
export const ServiceInput = z
  .object({
    ...serviceFields,
    rateVisibility: z.enum(RATE_VISIBILITIES).default('PUBLIC_RANGE'),
    includes: z.array(text(120)).max(20).default([]),
    active: z.boolean().default(true),
  })
  .meta({ id: 'ServiceCreateRequest' });
export const ServicePatch = z
  .object({
    ...serviceFields,
    name: serviceFields.name.optional(),
    rateVisibility: z.enum(RATE_VISIBILITIES).optional(),
    includes: z.array(text(120)).max(20).optional(),
    active: z.boolean().optional(),
  })
  .meta({ id: 'ServiceUpdateRequest' });

// ---- Portfolio ----------------------------------------------------------------------------------------------

export const SelfReportedViews = z
  .object({ count: z.number().int(), source: z.literal('SELF_REPORTED'), recordedOn: IsoDate })
  .meta({ id: 'SelfReportedViews' });

export const PortfolioItem = z
  .object({
    id: z.uuid(),
    kind: z.enum(PORTFOLIO_KINDS),
    title: z.string(),
    description: z.string().nullable(),
    brandName: z.string().nullable(),
    url: z.string().nullable(),
    media: MediaRef.nullable(),
    views: SelfReportedViews.nullable(),
    isFeatured: z.boolean(),
    isCaseStudy: z.boolean(),
    collaborationId: z.uuid().nullable(),
    visibility: z.enum(['PUBLIC', 'PRIVATE']),
    sortOrder: z.number().int(),
    publishedOn: IsoDate.nullable(),
  })
  .meta({ id: 'PortfolioItem' });
const portfolioFields = {
  kind: z.enum(PORTFOLIO_KINDS),
  title: z.string().trim().min(1, 'Add a title.').max(100, 'Use at most 100 characters.'),
  description: nullableText(1000).optional(),
  brandName: nullableText(100).optional(),
  url: httpsUrl('Add a full link starting with https://').nullable().optional(),
  mediaId: z.uuid().nullable().optional(),
  views: z.number().int().min(0).max(100_000_000_000).nullable().optional(),
  viewsRecordedOn: IsoDate.nullable().optional(),
  publishedOn: IsoDate.nullable().optional(),
};
export const PortfolioItemInput = z
  .object({
    ...portfolioFields,
    isFeatured: z.boolean().default(false),
    isCaseStudy: z.boolean().default(false),
    visibility: z.enum(['PUBLIC', 'PRIVATE']).default('PUBLIC'),
  })
  .meta({ id: 'PortfolioItemCreateRequest' });
export const PortfolioItemPatch = z
  .object({
    ...portfolioFields,
    kind: portfolioFields.kind.optional(),
    title: portfolioFields.title.optional(),
    isFeatured: z.boolean().optional(),
    isCaseStudy: z.boolean().optional(),
    visibility: z.enum(['PUBLIC', 'PRIVATE']).optional(),
  })
  .meta({ id: 'PortfolioItemUpdateRequest' });

// ---- Uploads ------------------------------------------------------------------------------------------------

export const UPLOAD_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
export const UploadRequest = z
  .object({
    purpose: z.enum(['AVATAR', 'COVER', 'PORTFOLIO']),
    contentType: z.enum(UPLOAD_MIME_TYPES, { error: 'Upload a JPEG, PNG or WebP image.' }),
    bytes: z.number().int().min(1).max(UPLOAD_MAX_BYTES, 'Images can be up to 10 MB.'),
  })
  .meta({ id: 'UploadRequest' });
export const UploadResponse = z
  .object({
    id: z.uuid(),
    /** PUT the file here with these headers, before expiresAt; then call confirm. */
    uploadUrl: z.string(),
    headers: z.record(z.string(), z.string()),
    expiresAt: z.iso.datetime(),
  })
  .meta({ id: 'UploadResponse' });

// ---- Media kit ----------------------------------------------------------------------------------------------

export const MEDIA_KIT_SECTIONS = ['about', 'audience', 'services', 'brandWork', 'selectedWork'] as const;
const KitSections = z.object(boolShape(MEDIA_KIT_SECTIONS));
export const MediaKitSettings = z
  .object({
    sections: KitSections,
    madeWithGrovyn: z.boolean(),
    shareEnabled: z.boolean(),
    shareCreatedAt: z.iso.datetime().nullable(),
    version: z.number().int(),
  })
  .meta({ id: 'MediaKitSettings' });
export const MediaKitPatchRequest = z
  .object({ version: VersionField, sections: KitSections.partial().optional(), madeWithGrovyn: z.boolean().optional() })
  .meta({ id: 'MediaKitPatchRequest' });
export const MediaKitShareLink = z
  .object({ url: z.string(), createdAt: z.iso.datetime() })
  .meta({ id: 'MediaKitShareLink' });

// ---- Lists --------------------------------------------------------------------------------------------------

export const SocialAccountList = z.object({ items: z.array(SocialAccount) }).meta({ id: 'SocialAccountList' });
export const BioLinkList = z.object({ items: z.array(BioLinkDto) }).meta({ id: 'BioLinkList' });
export const AudienceSnapshotList = z.object({ items: z.array(AudienceSnapshot) }).meta({ id: 'AudienceSnapshotList' });
export const ServiceList = z.object({ items: z.array(ServiceDto) }).meta({ id: 'ServiceList' });
export const PortfolioItemList = z.object({ items: z.array(PortfolioItem) }).meta({ id: 'PortfolioItemList' });

// ---- Public DTOs (allowlists) -------------------------------------------------------------------------------

export const PublicSocial = z
  .object({ platform: z.string(), handle: z.string().nullable(), url: z.string(), ownership: z.enum(OWNERSHIP_STATUSES) })
  .meta({ id: 'PublicSocial' });

export const PublicWork = z
  .object({
    id: z.uuid(),
    kind: z.enum(PORTFOLIO_KINDS),
    title: z.string(),
    description: z.string().nullable(),
    brandName: z.string().nullable(),
    url: z.string().nullable(),
    media: PublicMediaRef.nullable(),
    views: SelfReportedViews.nullable(),
    isFeatured: z.boolean(),
    isCaseStudy: z.boolean(),
  })
  .meta({ id: 'PublicWork' });

export const PublicService = z
  .object({ name: z.string(), description: z.string().nullable(), includes: z.array(z.string()) })
  .meta({ id: 'PublicService' });

export const PublicAudience = z
  .object({ source: z.literal('SELF_REPORTED'), sourceNote: z.string().nullable(), asOf: IsoDate, rows: z.array(RowOut) })
  .meta({ id: 'PublicAudience' });

/** GET /public/creators/:slug and GET /me/profile/preview: exactly what a visitor can see. */
export const PublicProfile = z
  .object({
    slug: z.string(),
    url: z.string(),
    displayName: z.string(),
    headline: z.string().nullable(),
    about: z.string().nullable(),
    location: LocationDto,
    category: Labelled.nullable(),
    subcategories: z.array(Labelled),
    formats: z.array(Labelled),
    openTo: z.array(Labelled),
    /** Empty when the creator turned "Show my languages" off. */
    languages: z.array(z.object({ code: z.string(), label: z.string(), nativeLabel: z.string() })),
    availability: z.enum(AVAILABILITY_VALUES),
    avatar: PublicMediaRef.nullable(),
    cover: PublicMediaRef.nullable(),
    socials: z.array(PublicSocial),
    links: z.array(z.object({ title: z.string(), url: z.string() })),
    work: z.array(PublicWork),
    services: z.array(PublicService),
    /** "From ₹X": only when the creator chose to show rates; never the full rate card (§1). */
    publicRateFromPaise: z.number().int().nullable(),
    /** Null when "Show audience figures" is off or nothing was added. */
    audience: PublicAudience.nullable(),
    /** Brand names from case studies; empty when "Show previous brand collaborations" is off. */
    pastCollaborations: z.array(z.object({ brandName: z.string(), title: z.string() })),
    foundingBadge: z.boolean(),
    /** "Profile reviewed by the Grovyn team on <date>." Not an endorsement. */
    reviewedAt: z.iso.datetime().nullable(),
    joinedAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    allows: z.object({ enquiries: z.boolean(), connections: z.boolean(), collabRequests: z.boolean() }),
  })
  .meta({ id: 'PublicProfile' });

/** A directory card (FRONTEND_CONTRACT §3.3). */
export const CreatorCard = z
  .object({
    slug: z.string(),
    displayName: z.string(),
    headline: z.string().nullable(),
    category: Labelled.nullable(),
    location: LocationDto,
    platforms: z.array(z.string()),
    availability: z.enum(AVAILABILITY_VALUES),
    avatar: PublicMediaRef.nullable(),
    cover: PublicMediaRef.nullable(),
    firstWorkTitle: z.string().nullable(),
    publicRateFromPaise: z.number().int().nullable(),
    featured: z.boolean(),
    joinedAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'CreatorCard' });

export const CreatorCardPage = z
  .object({ items: z.array(CreatorCard), nextCursor: z.string().nullable() })
  .meta({ id: 'CreatorCardPage' });

/** One value, or several joined with `|` (any of them matches: OR within a filter, AND across filters). */
const filterSlug = z.string().trim().toLowerCase().max(400).optional();
/** Whole rupees, as the directory shows them ("From ₹X"). */
const rupeesFilter = z.coerce.number().int().min(0).max(1_000_000_000).optional();
/**
 * Directory filters (BUILD_SPEC §3N, FRONTEND_CONTRACT §3): all combine (AND). `q` searches name, link, handles,
 * headline, category (with Hindi and Hinglish words), subcategories, city, district (English and Hindi), state,
 * languages and formats, in English, Devanagari or Hinglish (ADR-016). rmin/rmax are whole rupees and filter on
 * public "from" prices only.
 */
export const DirectoryFilters = z.object({
  q: z.string().trim().max(100).optional(),
  cat: filterSlug,
  sub: filterSlug,
  country: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}(\|[A-Z]{2})*$/)
    .optional(),
  /** GST state code, e.g. 22 for Chhattisgarh. */
  state: z
    .string()
    .regex(/^[0-9]{2}(\|[0-9]{2})*$/)
    .optional(),
  district: filterSlug,
  city: z.string().trim().max(400).optional(),
  lang: z.string().trim().toLowerCase().max(100).optional(),
  plat: filterSlug,
  format: filterSlug,
  type: filterSlug,
  avail: z
    .string()
    .regex(new RegExp(`^(${AVAILABILITY_VALUES.join('|')})(\\|(${AVAILABILITY_VALUES.join('|')}))*$`))
    .optional(),
  rmin: rupeesFilter,
  rmax: rupeesFilter,
  featured: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
/** GET /public/creators. Sort defaults to relevance when searching, else most recently joined. */
export const PublicCreatorListQuery = DirectoryFilters.extend({
  sort: z.enum(['relevance', 'new', 'updated', 'name']).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(24),
  cursor: z.string().max(400).optional(),
});

/** GET /public/media-kits/:token and GET /me/media-kit/preview. */
export const PublicMediaKit = z
  .object({ profile: PublicProfile, sections: KitSections, madeWithGrovyn: z.boolean(), generatedAt: z.iso.datetime() })
  .meta({ id: 'PublicMediaKit' });

// ---- Insights -----------------------------------------------------------------------------------------------

export const InsightEventRequest = z
  .object({
    slug: z.string().trim().toLowerCase().max(60),
    kind: z.enum(INSIGHT_EVENT_KINDS),
    /** document.referrer; only the bucket is stored. */
    referrer: z.string().max(2000).nullable().optional(),
  })
  .meta({ id: 'InsightEventRequest' });

export const InsightsQuery = z.object({ days: z.enum(['7', '30', '90']).default('30') });

export const InsightsResponse = z
  .object({
    source: z.literal('GROVYN_TRACKED'),
    days: z.number().int(),
    from: IsoDate,
    to: IsoDate,
    timezone: z.string(),
    totals: z.object({
      profileViews: z.number().int(),
      portfolioViews: z.number().int(),
      shares: z.number().int(),
      enquiryClicks: z.number().int(),
    }),
    /** One entry per day in [from, to], zero-filled. */
    series: z.array(z.object({ day: IsoDate, profileViews: z.number().int() })),
    referrers: z.array(z.object({ bucket: z.enum(REFERRER_BUCKETS), count: z.number().int() })),
    /** First day with any tracked event; null when nothing was recorded yet. */
    trackingSince: IsoDate.nullable(),
  })
  .meta({ id: 'InsightsResponse' });

export const TrustSummary = z
  .object({
    emailConfirmedAt: z.iso.datetime().nullable(),
    reviewedAt: z.iso.datetime().nullable(),
    socials: z.array(
      z.object({
        platform: z.string(),
        url: z.string(),
        ownership: z.enum(OWNERSHIP_STATUSES),
        checkedAt: z.iso.datetime().nullable(),
      })
    ),
  })
  .meta({ id: 'TrustSummary' });

// ---- Admin profile review -----------------------------------------------------------------------------------

export const AdminProfileListQuery = z.object({
  status: z.enum(PROFILE_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(200).optional(),
});
export const AdminProfileListItem = z
  .object({
    id: z.uuid(),
    slug: z.string(),
    displayName: z.string(),
    status: z.enum(PROFILE_STATUSES),
    category: z.string().nullable(),
    city: z.string().nullable(),
    submittedForReviewAt: z.iso.datetime().nullable(),
    publishedAt: z.iso.datetime().nullable(),
    unreviewedEdits: z.number().int(),
  })
  .meta({ id: 'AdminProfileListItem' });
export const AdminProfilePage = z
  .object({ items: z.array(AdminProfileListItem), nextCursor: z.string().nullable() })
  .meta({ id: 'AdminProfilePage' });
export const AdminProfileDetail = z
  .object({
    id: z.uuid(),
    status: z.enum(PROFILE_STATUSES),
    version: z.number().int(),
    preview: PublicProfile,
    reviewMessage: z.string().nullable(),
    hiddenReason: z.string().nullable(),
    events: z.array(
      z.object({
        action: z.string(),
        from: z.string(),
        to: z.string(),
        actorType: z.string(),
        message: z.string().nullable(),
        at: z.iso.datetime(),
      })
    ),
    edits: z.array(
      z.object({
        id: z.uuid(),
        field: z.string(),
        from: z.unknown(),
        to: z.unknown(),
        editedAt: z.iso.datetime(),
        reviewedAt: z.iso.datetime().nullable(),
      })
    ),
  })
  .meta({ id: 'AdminProfileDetail' });
export const AdminProfileDecision = z
  .object({ version: VersionField, message: z.string().trim().max(2000).optional() })
  .meta({ id: 'AdminProfileDecisionRequest' });
export const AdminRequestChanges = z
  .object({
    version: VersionField,
    message: z.string().trim().min(10, 'Tell the creator what to change (at least 10 characters).').max(2000),
  })
  .meta({ id: 'AdminRequestChangesRequest' });
