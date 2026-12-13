import {
  DEFAULT_VISIBILITY,
  profileStrength,
  publishChecklist,
  VISIBILITY_KEYS,
  type ProfileFacts,
  type VisibilityMap,
} from '@grovyn/contracts';
import type { Kysely, Transaction } from 'kysely';
import type { Database, MediaVariant } from '../../db/schema';
import type { MediaLinks } from '../media/urls';

// Loads everything a profile view needs in a fixed number of queries (no N+1, BUILD_SPEC §17) and builds the
// two views from it: the owner's MyProfile and the PublicProfile allowlist. The public builder copies named
// fields only; it never spreads a row (§5), so a new private column cannot leak by accident.

type Db = Kysely<Database> | Transaction<Database>;

export interface MediaRow {
  id: string;
  status: 'PENDING' | 'PROCESSING' | 'READY' | 'REJECTED';
  width: number | null;
  height: number | null;
  variants: Record<string, MediaVariant>;
  deleted_at: Date | null;
}

export async function loadProfile(db: Db, creatorId: string) {
  const c = await db
    .selectFrom('creators as c')
    .innerJoin('users as u', 'u.id', 'c.user_id')
    .leftJoin('districts as d', 'd.id', 'c.district_id')
    .leftJoin('states as s', 's.id', 'c.state_id')
    .leftJoin('countries as co', 'co.code', 'c.country_code')
    .leftJoin('categories as cat', 'cat.id', 'c.primary_category_id')
    .select([
      'c.id',
      'c.user_id',
      'c.slug',
      'c.display_name',
      'c.full_name',
      'c.headline',
      'c.bio',
      'c.city',
      'c.availability',
      'c.profile_status',
      'c.publication_consent_at',
      'c.submitted_for_review_at',
      'c.reviewed_by_grovyn_at',
      'c.review_message',
      'c.first_published_at',
      'c.published_at',
      'c.public_updated_at',
      'c.hidden_reason',
      'c.founding_badge_at',
      'c.made_with_grovyn',
      'c.show_rates',
      'c.visibility',
      'c.avatar_media_id',
      'c.cover_media_id',
      'c.version',
      'c.created_at',
      'u.email_verified_at',
      'u.status as user_status',
      'u.timezone',
      'd.slug as district_slug',
      'd.name as district_name',
      'd.name_hi as district_name_hi',
      's.gst_state_code as state_code',
      's.name as state_name',
      'co.code as country_code',
      'co.name as country_name',
      'cat.slug as category_slug',
      'cat.label as category_label',
    ])
    .where('c.id', '=', creatorId)
    .executeTakeFirst();
  if (!c) return null;

  const [subcategories, formats, openTo, languages, socials, links, work, services, audience, media] = await Promise.all([
    db
      .selectFrom('creator_subcategories as x')
      .innerJoin('subcategories as o', 'o.id', 'x.subcategory_id')
      .select(['o.slug', 'o.label'])
      .where('x.creator_id', '=', creatorId)
      .orderBy('o.sort_order')
      .execute(),
    db
      .selectFrom('creator_formats as x')
      .innerJoin('formats as o', 'o.id', 'x.format_id')
      .select(['o.slug', 'o.label'])
      .where('x.creator_id', '=', creatorId)
      .orderBy('o.sort_order')
      .execute(),
    db
      .selectFrom('creator_collab_types as x')
      .innerJoin('collab_types as o', 'o.id', 'x.collab_type_id')
      .select(['o.slug', 'o.label'])
      .where('x.creator_id', '=', creatorId)
      .orderBy('o.sort_order')
      .execute(),
    db
      .selectFrom('creator_languages as x')
      .innerJoin('languages as l', 'l.code', 'x.language_code')
      .select(['l.code', 'l.label', 'l.native_label'])
      .where('x.creator_id', '=', creatorId)
      .orderBy('x.sort_order')
      .orderBy('l.sort_order')
      .execute(),
    db
      .selectFrom('social_accounts as a')
      .innerJoin('social_platforms as p', 'p.id', 'a.platform_id')
      .select([
        'a.id',
        'p.slug as platform',
        'a.handle',
        'a.url',
        'a.show_on_profile',
        'a.ownership_status',
        'a.ownership_checked_at',
        'a.follower_count',
        'a.follower_as_of',
        'a.is_primary',
        'a.sort_order',
      ])
      .where('a.creator_id', '=', creatorId)
      .orderBy('a.sort_order')
      .orderBy('a.created_at')
      .execute(),
    db
      .selectFrom('bio_links')
      .select(['id', 'title', 'url', 'enabled', 'sort_order'])
      .where('creator_id', '=', creatorId)
      .orderBy('sort_order')
      .orderBy('created_at')
      .execute(),
    db
      .selectFrom('portfolio_items')
      .select([
        'id',
        'kind',
        'title',
        'description',
        'brand_name',
        'url',
        'media_id',
        'views',
        'views_recorded_on',
        'is_featured',
        'is_case_study',
        'collaboration_id',
        'visibility',
        'sort_order',
        'published_on',
      ])
      .where('creator_id', '=', creatorId)
      .orderBy('sort_order')
      .orderBy('created_at')
      .execute(),
    db
      .selectFrom('services as s')
      .leftJoin('content_platforms as p', 'p.id', 's.platform_id')
      .leftJoin('formats as f', 'f.id', 's.format_id')
      .select([
        's.id',
        's.name',
        's.description',
        'p.slug as platform',
        'f.slug as format',
        's.rate_min_paise',
        's.rate_max_paise',
        's.rate_visibility',
        's.turnaround_days',
        's.includes',
        's.sort_order',
        's.active',
      ])
      .where('s.creator_id', '=', creatorId)
      .orderBy('s.sort_order')
      .orderBy('s.created_at')
      .execute(),
    db
      .selectFrom('audience_snapshots as a')
      .leftJoin('social_platforms as p', 'p.id', 'a.platform_id')
      .select(['a.id', 'p.slug as platform', 'a.source_note', 'a.as_of', 'a.rows', 'a.top_cities', 'a.age_bands', 'a.gender_split'])
      .where('a.creator_id', '=', creatorId)
      .orderBy('a.as_of', 'desc')
      .orderBy('a.created_at', 'desc')
      .limit(1)
      .executeTakeFirst(),
    db
      .selectFrom('media_assets')
      .select(['id', 'status', 'width', 'height', 'variants', 'deleted_at'])
      .where('owner_creator_id', '=', creatorId)
      .where('deleted_at', 'is', null)
      .where('status', 'in', ['PENDING', 'PROCESSING', 'READY', 'REJECTED'])
      .execute(),
  ]);
  const mediaById = new Map<string, MediaRow>(media.map((m) => [m.id, m as MediaRow]));
  return { c, subcategories, formats, openTo, languages, socials, links, work, services, audience: audience ?? null, mediaById };
}
export type LoadedProfile = NonNullable<Awaited<ReturnType<typeof loadProfile>>>;

export const visibilityOf = (v: Record<string, boolean> | null | undefined): VisibilityMap => {
  const out = { ...DEFAULT_VISIBILITY };
  for (const k of VISIBILITY_KEYS) if (typeof v?.[k] === 'boolean') out[k] = v[k] as boolean;
  return out;
};

export function factsOf(p: LoadedProfile): ProfileFacts {
  return {
    displayName: p.c.display_name,
    primaryCategory: p.c.category_slug !== null,
    city: p.c.city,
    headline: p.c.headline,
    about: p.c.bio,
    hasAvatar: p.c.avatar_media_id !== null && p.mediaById.get(p.c.avatar_media_id)?.status === 'READY',
    portfolioCount: p.work.length,
    featuredCount: p.work.filter((w) => w.is_featured).length,
    caseStudyCount: p.work.filter((w) => w.is_case_study).length,
    enabledLinkCount: p.links.filter((l) => l.enabled).length,
    activeServiceCount: p.services.filter((s) => s.active).length,
    audienceRowCount: p.audience?.rows.length ?? 0,
  };
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export const publicUrlOf = (origin: string, slug: string) => `${origin}/creators/${slug}`;

function location(p: LoadedProfile) {
  const c = p.c;
  return {
    city: c.city,
    district: c.district_slug ? { slug: c.district_slug, name: c.district_name as string, nameHi: c.district_name_hi } : null,
    state: c.state_code ? { gstStateCode: c.state_code, name: c.state_name as string } : null,
    country: c.country_code ? { code: c.country_code, name: c.country_name as string } : null,
  };
}

export function ownerMedia(links: MediaLinks, m: MediaRow | undefined) {
  if (!m) return null;
  return {
    id: m.id,
    status: m.status,
    urls: m.status === 'READY' ? { small: links.signed(m.id, 'small'), large: links.signed(m.id, 'large') } : null,
    width: m.width,
    height: m.height,
  };
}

function publicMedia(links: MediaLinks, m: MediaRow | undefined) {
  if (!m || m.status !== 'READY' || m.deleted_at || m.width === null || m.height === null) return null;
  return { urls: { small: links.publicUrl(m.id, 'small'), large: links.publicUrl(m.id, 'large') }, width: m.width, height: m.height };
}

export function toMyProfile(p: LoadedProfile, ctx: { appOrigin: string; links: MediaLinks }) {
  const c = p.c;
  const facts = factsOf(p);
  return {
    id: c.id,
    slug: c.slug,
    publicUrl: publicUrlOf(ctx.appOrigin, c.slug),
    displayName: c.display_name,
    fullName: c.full_name,
    headline: c.headline,
    about: c.bio,
    location: location(p),
    primaryCategory: c.category_slug,
    subcategories: p.subcategories.map((x) => x.slug),
    formats: p.formats.map((x) => x.slug),
    openTo: p.openTo.map((x) => x.slug),
    languages: p.languages.map((x) => x.code),
    availability: c.availability,
    status: c.profile_status,
    reviewMessage: c.profile_status === 'CHANGES_REQUESTED' ? c.review_message : null,
    reviewedAt: iso(c.reviewed_by_grovyn_at),
    publishedAt: iso(c.published_at),
    publicationConsentAt: iso(c.publication_consent_at),
    visibility: visibilityOf(c.visibility),
    showRates: c.show_rates,
    madeWithGrovyn: c.made_with_grovyn,
    foundingBadgeAt: iso(c.founding_badge_at),
    avatar: c.avatar_media_id ? ownerMedia(ctx.links, p.mediaById.get(c.avatar_media_id)) : null,
    cover: c.cover_media_id ? ownerMedia(ctx.links, p.mediaById.get(c.cover_media_id)) : null,
    strength: profileStrength(facts),
    publishChecklist: publishChecklist(facts),
    version: c.version,
  };
}

/** The lowest starting rate the creator chose to show, or null (§1: rates private by default). */
export function publicRateFrom(p: {
  c: { show_rates: boolean };
  services: { active: boolean; rate_visibility: string; rate_min_paise: string | null }[];
}): number | null {
  if (!p.c.show_rates) return null;
  const rates = p.services
    .filter((s) => s.active && s.rate_visibility === 'PUBLIC_RANGE' && s.rate_min_paise !== null)
    .map((s) => Number(s.rate_min_paise));
  return rates.length ? Math.min(...rates) : null;
}

export function toPublicProfile(p: LoadedProfile, ctx: { appOrigin: string; links: MediaLinks }) {
  const c = p.c;
  const vis = visibilityOf(c.visibility);
  const publicWork = p.work.filter((w) => w.visibility === 'PUBLIC');
  return {
    slug: c.slug,
    url: publicUrlOf(ctx.appOrigin, c.slug),
    displayName: c.display_name,
    headline: c.headline,
    about: c.bio,
    location: location(p),
    category: c.category_slug ? { slug: c.category_slug, label: c.category_label as string } : null,
    subcategories: p.subcategories.map((x) => ({ slug: x.slug, label: x.label })),
    formats: p.formats.map((x) => ({ slug: x.slug, label: x.label })),
    openTo: p.openTo.map((x) => ({ slug: x.slug, label: x.label })),
    languages: vis.showLanguages ? p.languages.map((l) => ({ code: l.code, label: l.label, nativeLabel: l.native_label })) : [],
    availability: c.availability,
    avatar: c.avatar_media_id ? publicMedia(ctx.links, p.mediaById.get(c.avatar_media_id)) : null,
    cover: c.cover_media_id ? publicMedia(ctx.links, p.mediaById.get(c.cover_media_id)) : null,
    socials: p.socials
      .filter((s) => s.show_on_profile)
      .map((s) => ({ platform: s.platform, handle: s.handle, url: s.url, ownership: s.ownership_status })),
    links: p.links.filter((l) => l.enabled).map((l) => ({ title: l.title, url: l.url })),
    work: publicWork.map((w) => ({
      id: w.id,
      kind: w.kind,
      title: w.title,
      description: w.description,
      brandName: w.brand_name,
      url: w.url,
      media: w.media_id ? publicMedia(ctx.links, p.mediaById.get(w.media_id)) : null,
      views:
        w.views !== null && w.views_recorded_on !== null
          ? { count: Number(w.views), source: 'SELF_REPORTED' as const, recordedOn: w.views_recorded_on }
          : null,
      isFeatured: w.is_featured,
      isCaseStudy: w.is_case_study,
    })),
    services: p.services.filter((s) => s.active).map((s) => ({ name: s.name, description: s.description, includes: s.includes })),
    publicRateFromPaise: publicRateFrom(p),
    audience:
      vis.showAudience && p.audience && p.audience.rows.length > 0
        ? { source: 'SELF_REPORTED' as const, sourceNote: p.audience.source_note, asOf: p.audience.as_of, rows: p.audience.rows }
        : null,
    pastCollaborations: vis.showPastCollabs
      ? publicWork.filter((w) => w.is_case_study && w.brand_name).map((w) => ({ brandName: w.brand_name as string, title: w.title }))
      : [],
    foundingBadge: c.founding_badge_at !== null && vis.showFoundingBadge,
    reviewedAt: iso(c.reviewed_by_grovyn_at),
    joinedAt: (c.first_published_at ?? c.created_at).toISOString(),
    updatedAt: c.public_updated_at.toISOString(),
    allows: { enquiries: vis.allowEnquiries, connections: vis.allowConnections, collabRequests: vis.allowCollabRequests },
  };
}
export type PublicProfileDto = ReturnType<typeof toPublicProfile>;
