import {
  MAX_BIO_LINKS,
  MAX_FEATURED_WORK,
  REFERRER_BUCKETS,
  referrerBucket,
  type AudienceSnapshotInput,
  type AudienceSnapshotPatch,
  type BioLinkInput,
  type BioLinkPatch,
  type InsightEventRequest,
  type MediaKitPatchRequest,
  type PortfolioItemInput,
  type PortfolioItemPatch,
  type ServiceInput,
  type ServicePatch,
  type SocialAccountInput,
  type SocialAccountPatch,
} from '@grovyn/contracts';
import { sql, type Transaction } from 'kysely';
import type { z } from 'zod';
import type { ServiceDeps } from '../../deps';
import type { Database } from '../../db/schema';
import { randomToken, sha256 } from '../../lib/crypto';
import { addDays, dateIn } from '../../lib/dates';
import { AppError, fieldError } from '../../lib/errors';
import { LIMITS } from '../../lib/rate-limit';
import type { MediaLinks } from '../media/urls';
import { loadProfile, ownerMedia, toPublicProfile, type LoadedProfile, type MediaRow } from '../profiles/load';
import { creatorIdOf, isUniqueViolation, touchPublic } from '../profiles/service';

// Presence (BUILD_SPEC §3K): social accounts, links in bio, audience, services and rates, portfolio, media kit,
// insights. Every query is scoped by the creator id of the session's user; another creator's item is a 404 (§5).

type Trx = Transaction<Database>;
type Q = Trx | ServiceDeps['db'];
type In<T extends z.ZodType> = z.infer<T>;

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const num = (v: string | number | null) => (v === null ? null : Number(v));
const json = (v: unknown) => (v === undefined ? undefined : v === null ? null : JSON.stringify(v));

/** Path of the shared media kit page in the web app. */
export const KIT_PATH = '/kit';

export function createPresenceService(d: ServiceDeps, links: MediaLinks) {
  const { db } = d;
  const tx = <T>(fn: (trx: Trx) => Promise<T>) => db.transaction().execute(fn);
  const ctx = { appOrigin: d.appOrigin, links };

  async function optionId(
    trx: Trx,
    table: 'social_platforms' | 'content_platforms' | 'formats',
    slug: string | null | undefined,
    field: string
  ): Promise<string | null | undefined> {
    if (slug === undefined) return undefined;
    if (slug === null) return null;
    const r = await trx.selectFrom(table).select('id').where('slug', '=', slug).where('active', '=', true).executeTakeFirst();
    if (!r) throw fieldError(field, 'Choose from the list.');
    return r.id;
  }
  async function nextOrder(trx: Trx, table: 'bio_links' | 'portfolio_items' | 'social_accounts' | 'services', creatorId: string) {
    const r = await trx
      .selectFrom(table)
      .select(sql<number>`coalesce(max(sort_order), -1)::int + 1`.as('n'))
      .where('creator_id', '=', creatorId)
      .executeTakeFirstOrThrow();
    return Number(r.n);
  }
  /** Rewrites sort_order from an exact list of this creator's ids (400 unless the list is exactly that set). */
  async function reorder(trx: Trx, table: 'bio_links' | 'portfolio_items', creatorId: string, ids: string[]) {
    const existing = await trx.selectFrom(table).select('id').where('creator_id', '=', creatorId).execute();
    const have = new Set(existing.map((r) => r.id));
    if (ids.length !== have.size || new Set(ids).size !== ids.length || ids.some((id) => !have.has(id)))
      throw fieldError('ids', 'Send every item exactly once.');
    for (const [i, id] of ids.entries())
      await trx.updateTable(table).set({ sort_order: i }).where('id', '=', id).where('creator_id', '=', creatorId).execute();
  }
  const lockCreatorRow = (trx: Trx, cid: string) => trx.selectFrom('creators').select('id').where('id', '=', cid).forUpdate().execute();

  // ---- mappers ----
  const socialDto = (r: LoadedProfile['socials'][number]) => ({
    id: r.id,
    platform: r.platform,
    handle: r.handle,
    url: r.url,
    showOnProfile: r.show_on_profile,
    ownership: r.ownership_status,
    ownershipCheckedAt: iso(r.ownership_checked_at),
    followers:
      r.follower_count !== null && r.follower_as_of !== null
        ? { count: Number(r.follower_count), source: 'SELF_REPORTED' as const, asOf: r.follower_as_of }
        : null,
    isPrimary: r.is_primary,
    sortOrder: r.sort_order,
  });
  const linkDto = (r: LoadedProfile['links'][number]) => ({
    id: r.id,
    title: r.title,
    url: r.url,
    enabled: r.enabled,
    sortOrder: r.sort_order,
  });
  const serviceDto = (r: LoadedProfile['services'][number]) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    platform: r.platform,
    format: r.format,
    rateMinPaise: num(r.rate_min_paise),
    rateMaxPaise: num(r.rate_max_paise),
    currency: 'INR' as const,
    rateVisibility: r.rate_visibility,
    turnaroundDays: r.turnaround_days,
    includes: r.includes,
    sortOrder: r.sort_order,
    active: r.active,
  });
  const workDto = (r: LoadedProfile['work'][number], media: Map<string, MediaRow>) => ({
    id: r.id,
    kind: r.kind,
    title: r.title,
    description: r.description,
    brandName: r.brand_name,
    url: r.url,
    media: r.media_id ? ownerMedia(links, media.get(r.media_id)) : null,
    views:
      r.views !== null && r.views_recorded_on !== null
        ? { count: Number(r.views), source: 'SELF_REPORTED' as const, recordedOn: r.views_recorded_on }
        : null,
    isFeatured: r.is_featured,
    isCaseStudy: r.is_case_study,
    collaborationId: r.collaboration_id,
    visibility: r.visibility,
    sortOrder: r.sort_order,
    publishedOn: r.published_on,
  });
  const audienceDto = (r: NonNullable<LoadedProfile['audience']>) => ({
    id: r.id,
    platform: r.platform,
    source: 'SELF_REPORTED' as const,
    sourceNote: r.source_note,
    asOf: r.as_of,
    rows: r.rows,
    topCities: r.top_cities,
    ageBands: r.age_bands,
    genderSplit: r.gender_split,
  });

  // ---- social accounts ----
  const socialQuery = (q: Q, creatorId: string) =>
    q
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
      .where('a.creator_id', '=', creatorId);
  const duplicateUrl = (e: unknown) => {
    if (isUniqueViolation(e, 'social_accounts_unique_url_idx')) throw fieldError('url', 'You already added this link.');
    throw e;
  };

  const socials = {
    async list(userId: string) {
      const cid = await creatorIdOf(db, userId);
      const rows = await socialQuery(db, cid).orderBy('a.sort_order').orderBy('a.created_at').execute();
      return { items: rows.map(socialDto) };
    },
    async create(userId: string, b: In<typeof SocialAccountInput>) {
      return tx(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        await lockCreatorRow(trx, cid);
        const platformId = (await optionId(trx, 'social_platforms', b.platform, 'platform')) as string;
        if (b.isPrimary) await trx.updateTable('social_accounts').set({ is_primary: false }).where('creator_id', '=', cid).execute();
        const r = await trx
          .insertInto('social_accounts')
          .values({
            creator_id: cid,
            platform_id: platformId,
            handle: b.handle ?? null,
            url: b.url,
            show_on_profile: b.showOnProfile,
            follower_count: b.followers?.count ?? null,
            follower_source: b.followers ? 'SELF_REPORTED' : null,
            follower_as_of: b.followers?.asOf ?? null,
            is_primary: b.isPrimary,
            sort_order: await nextOrder(trx, 'social_accounts', cid),
          })
          .returning('id')
          .executeTakeFirstOrThrow()
          .catch(duplicateUrl);
        await touchPublic(trx, cid, [{ field: 'socials.add', from: null, to: { platform: b.platform, url: b.url } }]);
        return socialDto(await socialQuery(trx, cid).where('a.id', '=', r.id).executeTakeFirstOrThrow());
      });
    },
    async patch(userId: string, id: string, b: In<typeof SocialAccountPatch>) {
      return tx(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        const cur = await trx
          .selectFrom('social_accounts')
          .selectAll()
          .where('id', '=', id)
          .where('creator_id', '=', cid)
          .forUpdate()
          .executeTakeFirst();
        if (!cur) throw new AppError('NOT_FOUND');
        const set: Record<string, unknown> = {};
        const platformId = await optionId(trx, 'social_platforms', b.platform, 'platform');
        if (platformId) set.platform_id = platformId;
        if (b.handle !== undefined) set.handle = b.handle;
        if (b.url !== undefined && b.url !== cur.url) {
          set.url = b.url;
          // A changed link may be a different account: an earlier ownership check no longer applies (§1).
          set.ownership_status = 'ADDED_BY_CREATOR';
          set.ownership_method = null;
          set.ownership_checked_by = null;
          set.ownership_checked_at = null;
        }
        if (b.showOnProfile !== undefined) set.show_on_profile = b.showOnProfile;
        if (b.followers !== undefined) {
          set.follower_count = b.followers?.count ?? null;
          set.follower_source = b.followers ? 'SELF_REPORTED' : null;
          set.follower_as_of = b.followers?.asOf ?? null;
        }
        if (b.isPrimary !== undefined) {
          if (b.isPrimary)
            await trx.updateTable('social_accounts').set({ is_primary: false }).where('creator_id', '=', cid).where('id', '<>', id).execute();
          set.is_primary = b.isPrimary;
        }
        if (Object.keys(set).length) {
          await trx.updateTable('social_accounts').set(set).where('id', '=', id).execute().catch(duplicateUrl);
          await touchPublic(trx, cid, [{ field: 'socials.edit', from: { url: cur.url }, to: { url: b.url ?? cur.url } }]);
        }
        return socialDto(await socialQuery(trx, cid).where('a.id', '=', id).executeTakeFirstOrThrow());
      });
    },
    async remove(userId: string, id: string) {
      await tx(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        const r = await trx.deleteFrom('social_accounts').where('id', '=', id).where('creator_id', '=', cid).returning('url').executeTakeFirst();
        if (!r) throw new AppError('NOT_FOUND');
        await touchPublic(trx, cid, [{ field: 'socials.remove', from: { url: r.url }, to: null }]);
      });
    },
  };

  // ---- links in bio ----
  const linkCols = ['id', 'title', 'url', 'enabled', 'sort_order'] as const;
  const bioLinks = {
    async list(userId: string) {
      const cid = await creatorIdOf(db, userId);
      const rows = await db.selectFrom('bio_links').select(linkCols).where('creator_id', '=', cid).orderBy('sort_order').orderBy('created_at').execute();
      return { items: rows.map(linkDto) };
    },
    async create(userId: string, b: In<typeof BioLinkInput>) {
      return tx(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        // Lock the creator so two concurrent adds cannot both pass the count; the trigger is the backstop.
        await lockCreatorRow(trx, cid);
        const n = await trx.selectFrom('bio_links').select(sql<number>`count(*)::int`.as('n')).where('creator_id', '=', cid).executeTakeFirstOrThrow();
        if (n.n >= MAX_BIO_LINKS) throw new AppError('BIO_LINK_LIMIT');
        const r = await trx
          .insertInto('bio_links')
          .values({ creator_id: cid, title: b.title, url: b.url, enabled: b.enabled, sort_order: await nextOrder(trx, 'bio_links', cid) })
          .returning(linkCols)
          .executeTakeFirstOrThrow();
        await touchPublic(trx, cid, [{ field: 'links.add', from: null, to: { title: b.title, url: b.url } }]);
        return linkDto(r);
      });
    },
    async patch(userId: string, id: string, b: In<typeof BioLinkPatch>) {
      return tx(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        const cur = await trx.selectFrom('bio_links').select(linkCols).where('id', '=', id).where('creator_id', '=', cid).forUpdate().executeTakeFirst();
        if (!cur) throw new AppError('NOT_FOUND');
        const set: Record<string, unknown> = {};
        if (b.title !== undefined) set.title = b.title;
        if (b.url !== undefined) set.url = b.url;
        if (b.enabled !== undefined) set.enabled = b.enabled;
        if (!Object.keys(set).length) return linkDto(cur);
        const r = await trx.updateTable('bio_links').set(set).where('id', '=', id).returning(linkCols).executeTakeFirstOrThrow();
        await touchPublic(trx, cid, [
          { field: 'links.edit', from: { title: cur.title, url: cur.url, enabled: cur.enabled }, to: { title: r.title, url: r.url, enabled: r.enabled } },
        ]);
        return linkDto(r);
      });
    },
    async remove(userId: string, id: string) {
      await tx(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        const r = await trx.deleteFrom('bio_links').where('id', '=', id).where('creator_id', '=', cid).returning(['title', 'url']).executeTakeFirst();
        if (!r) throw new AppError('NOT_FOUND');
        await touchPublic(trx, cid, [{ field: 'links.remove', from: r, to: null }]);
      });
    },
    async order(userId: string, ids: string[]) {
      await tx(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        await lockCreatorRow(trx, cid);
        await reorder(trx, 'bio_links', cid, ids);
        await touchPublic(trx, cid, [{ field: 'links.order', from: null, to: ids }]);
      });
      return bioLinks.list(userId);
    },
  };

  // ---- audience ----
  const audienceQuery = (q: Q, creatorId: string) =>
    q
      .selectFrom('audience_snapshots as a')
      .leftJoin('social_platforms as p', 'p.id', 'a.platform_id')
      .select(['a.id', 'p.slug as platform', 'a.source_note', 'a.as_of', 'a.rows', 'a.top_cities', 'a.age_bands', 'a.gender_split'])
      .where('a.creator_id', '=', creatorId);

  const audience = {
    async list(userId: string) {
      const cid = await creatorIdOf(db, userId);
      const rows = await audienceQuery(db, cid).orderBy('a.as_of', 'desc').orderBy('a.created_at', 'desc').execute();
      return { items: rows.map(audienceDto) };
    },
    async create(userId: string, b: In<typeof AudienceSnapshotInput>) {
      return tx(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        const r = await trx
          .insertInto('audience_snapshots')
          .values({
            creator_id: cid,
            platform_id: (await optionId(trx, 'social_platforms', b.platform ?? null, 'platform')) ?? null,
            source_note: b.sourceNote ?? null,
            as_of: b.asOf,
            rows: JSON.stringify(b.rows),
            top_cities: json(b.topCities ?? null) ?? null,
            age_bands: json(b.ageBands ?? null) ?? null,
            gender_split: json(b.genderSplit ?? null) ?? null,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await touchPublic(trx, cid, [{ field: 'audience.add', from: null, to: { asOf: b.asOf, rows: b.rows } }]);
        return audienceDto(await audienceQuery(trx, cid).where('a.id', '=', r.id).executeTakeFirstOrThrow());
      });
    },
    async patch(userId: string, id: string, b: In<typeof AudienceSnapshotPatch>) {
      return tx(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        const cur = await trx
          .selectFrom('audience_snapshots')
          .select(['id', 'rows', 'as_of'])
          .where('id', '=', id)
          .where('creator_id', '=', cid)
          .forUpdate()
          .executeTakeFirst();
        if (!cur) throw new AppError('NOT_FOUND');
        const set: Record<string, unknown> = {};
        const platformId = await optionId(trx, 'social_platforms', b.platform, 'platform');
        if (platformId !== undefined) set.platform_id = platformId;
        if (b.sourceNote !== undefined) set.source_note = b.sourceNote;
        if (b.asOf !== undefined) set.as_of = b.asOf;
        if (b.rows !== undefined) set.rows = JSON.stringify(b.rows);
        if (b.topCities !== undefined) set.top_cities = json(b.topCities);
        if (b.ageBands !== undefined) set.age_bands = json(b.ageBands);
        if (b.genderSplit !== undefined) set.gender_split = json(b.genderSplit);
        if (Object.keys(set).length) {
          await trx.updateTable('audience_snapshots').set(set).where('id', '=', id).execute();
          await touchPublic(trx, cid, [
            { field: 'audience.edit', from: { asOf: cur.as_of, rows: cur.rows }, to: { asOf: b.asOf ?? cur.as_of, rows: b.rows ?? cur.rows } },
          ]);
        }
        return audienceDto(await audienceQuery(trx, cid).where('a.id', '=', id).executeTakeFirstOrThrow());
      });
    },
    async remove(userId: string, id: string) {
      await tx(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        const r = await trx.deleteFrom('audience_snapshots').where('id', '=', id).where('creator_id', '=', cid).returning('as_of').executeTakeFirst();
        if (!r) throw new AppError('NOT_FOUND');
        await touchPublic(trx, cid, [{ field: 'audience.remove', from: { asOf: r.as_of }, to: null }]);
      });
    },
  };

  // ---- services and rates ----
  const serviceQuery = (q: Q, creatorId: string) =>
    q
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
      .where('s.creator_id', '=', creatorId);
  const rateCheck = (min: number | null | undefined, max: number | null | undefined) => {
    if (max != null && min == null) throw fieldError('rateMinPaise', 'Add a starting rate.');
    if (max != null && min != null && max < min) throw fieldError('rateMaxPaise', 'The highest rate must be at least the starting rate.');
  };

  const services = {
    async list(userId: string) {
      const cid = await creatorIdOf(db, userId);
      const rows = await serviceQuery(db, cid).orderBy('s.sort_order').orderBy('s.created_at').execute();
      return { items: rows.map(serviceDto) };
    },
    async create(userId: string, b: In<typeof ServiceInput>) {
      rateCheck(b.rateMinPaise, b.rateMaxPaise);
      return tx(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        const r = await trx
          .insertInto('services')
          .values({
            creator_id: cid,
            name: b.name,
            description: b.description ?? null,
            platform_id: (await optionId(trx, 'content_platforms', b.platform ?? null, 'platform')) ?? null,
            format_id: (await optionId(trx, 'formats', b.format ?? null, 'format')) ?? null,
            rate_min_paise: b.rateMinPaise ?? null,
            rate_max_paise: b.rateMaxPaise ?? null,
            rate_visibility: b.rateVisibility,
            turnaround_days: b.turnaroundDays ?? null,
            includes: JSON.stringify(b.includes),
            active: b.active,
            sort_order: await nextOrder(trx, 'services', cid),
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await touchPublic(trx, cid, [{ field: 'services.add', from: null, to: { name: b.name } }]);
        return serviceDto(await serviceQuery(trx, cid).where('s.id', '=', r.id).executeTakeFirstOrThrow());
      });
    },
    async patch(userId: string, id: string, b: In<typeof ServicePatch>) {
      return tx(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        const cur = await trx.selectFrom('services').selectAll().where('id', '=', id).where('creator_id', '=', cid).forUpdate().executeTakeFirst();
        if (!cur) throw new AppError('NOT_FOUND');
        rateCheck(
          b.rateMinPaise !== undefined ? b.rateMinPaise : num(cur.rate_min_paise),
          b.rateMaxPaise !== undefined ? b.rateMaxPaise : num(cur.rate_max_paise)
        );
        const set: Record<string, unknown> = {};
        if (b.name !== undefined) set.name = b.name;
        if (b.description !== undefined) set.description = b.description;
        const pl = await optionId(trx, 'content_platforms', b.platform, 'platform');
        if (pl !== undefined) set.platform_id = pl;
        const fo = await optionId(trx, 'formats', b.format, 'format');
        if (fo !== undefined) set.format_id = fo;
        if (b.rateMinPaise !== undefined) set.rate_min_paise = b.rateMinPaise;
        if (b.rateMaxPaise !== undefined) set.rate_max_paise = b.rateMaxPaise;
        if (b.rateVisibility !== undefined) set.rate_visibility = b.rateVisibility;
        if (b.turnaroundDays !== undefined) set.turnaround_days = b.turnaroundDays;
        if (b.includes !== undefined) set.includes = JSON.stringify(b.includes);
        if (b.active !== undefined) set.active = b.active;
        if (Object.keys(set).length) {
          await trx.updateTable('services').set(set).where('id', '=', id).execute();
          await touchPublic(trx, cid, [{ field: 'services.edit', from: { name: cur.name }, to: { name: b.name ?? cur.name } }]);
        }
        return serviceDto(await serviceQuery(trx, cid).where('s.id', '=', id).executeTakeFirstOrThrow());
      });
    },
    async remove(userId: string, id: string) {
      await tx(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        const r = await trx.deleteFrom('services').where('id', '=', id).where('creator_id', '=', cid).returning('name').executeTakeFirst();
        if (!r) throw new AppError('NOT_FOUND');
        await touchPublic(trx, cid, [{ field: 'services.remove', from: r, to: null }]);
      });
    },
  };

  // ---- portfolio ----
  async function assertPortfolioMedia(trx: Trx, cid: string, mediaId: string) {
    const m = await trx
      .selectFrom('media_assets')
      .select(['status', 'purpose'])
      .where('id', '=', mediaId)
      .where('owner_creator_id', '=', cid)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
    if (!m || m.status !== 'READY' || m.purpose !== 'PORTFOLIO') throw new AppError('MEDIA_NOT_READY');
  }
  async function featuredCount(trx: Trx, cid: string, exceptId?: string) {
    let q = trx.selectFrom('portfolio_items').select(sql<number>`count(*)::int`.as('n')).where('creator_id', '=', cid).where('is_featured', '=', true);
    if (exceptId) q = q.where('id', '<>', exceptId);
    return (await q.executeTakeFirstOrThrow()).n;
  }
  async function workItem(q: Q, cid: string, id: string) {
    const p = await loadProfile(q, cid);
    const w = p?.work.find((x) => x.id === id);
    if (!p || !w) throw new AppError('NOT_FOUND');
    return workDto(w, p.mediaById);
  }
  const needsLink = () => fieldError('url', 'Add a full link starting with https:// or upload a photo.');
  const needsDate = () => fieldError('viewsRecordedOn', 'Add the date you noted the views.');

  const portfolio = {
    async list(userId: string) {
      const p = await loadProfile(db, await creatorIdOf(db, userId));
      if (!p) throw new AppError('NOT_FOUND');
      return { items: p.work.map((w) => workDto(w, p.mediaById)) };
    },
    /** `opts.trx` runs inside the caller's transaction (the planner's "Add to portfolio" is one transaction). */
    async create(userId: string, b: In<typeof PortfolioItemInput>, opts: { trx?: Trx; collaborationId?: string | null } = {}) {
      if (!b.url && !b.mediaId) throw needsLink();
      if (b.views != null && !b.viewsRecordedOn) throw needsDate();
      const run = <T>(fn: (trx: Trx) => Promise<T>) => (opts.trx ? fn(opts.trx) : tx(fn));
      return run(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        await lockCreatorRow(trx, cid);
        if (b.mediaId) await assertPortfolioMedia(trx, cid, b.mediaId);
        if (b.isFeatured && (await featuredCount(trx, cid)) >= MAX_FEATURED_WORK) throw new AppError('FEATURE_LIMIT');
        const r = await trx
          .insertInto('portfolio_items')
          .values({
            creator_id: cid,
            kind: b.kind,
            title: b.title,
            description: b.description ?? null,
            brand_name: b.brandName ?? null,
            url: b.url ?? null,
            media_id: b.mediaId ?? null,
            views: b.views ?? null,
            views_recorded_on: b.views != null ? (b.viewsRecordedOn ?? null) : null,
            is_featured: b.isFeatured,
            is_case_study: b.isCaseStudy,
            visibility: b.visibility,
            published_on: b.publishedOn ?? null,
            collaboration_id: opts.collaborationId ?? null,
            sort_order: await nextOrder(trx, 'portfolio_items', cid),
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await touchPublic(trx, cid, [{ field: 'portfolio.add', from: null, to: { title: b.title, url: b.url ?? null } }]);
        return workItem(trx, cid, r.id);
      });
    },
    async patch(userId: string, id: string, b: In<typeof PortfolioItemPatch>) {
      return tx(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        await lockCreatorRow(trx, cid);
        const cur = await trx.selectFrom('portfolio_items').selectAll().where('id', '=', id).where('creator_id', '=', cid).executeTakeFirst();
        if (!cur) throw new AppError('NOT_FOUND');
        const set: Record<string, unknown> = {};
        if (b.kind !== undefined) set.kind = b.kind;
        if (b.title !== undefined) set.title = b.title;
        if (b.description !== undefined) set.description = b.description;
        if (b.brandName !== undefined) set.brand_name = b.brandName;
        if (b.url !== undefined) set.url = b.url;
        if (b.isCaseStudy !== undefined) set.is_case_study = b.isCaseStudy;
        if (b.visibility !== undefined) set.visibility = b.visibility;
        if (b.publishedOn !== undefined) set.published_on = b.publishedOn;
        if (b.mediaId !== undefined) {
          if (b.mediaId) await assertPortfolioMedia(trx, cid, b.mediaId);
          set.media_id = b.mediaId;
        }
        const url = b.url !== undefined ? b.url : cur.url;
        const mediaId = b.mediaId !== undefined ? b.mediaId : cur.media_id;
        if (!url && !mediaId) throw needsLink();
        if (b.views !== undefined || b.viewsRecordedOn !== undefined) {
          const views = b.views !== undefined ? b.views : num(cur.views);
          const on = b.viewsRecordedOn !== undefined ? b.viewsRecordedOn : cur.views_recorded_on;
          if (views != null && !on) throw needsDate();
          set.views = views;
          set.views_recorded_on = views == null ? null : on;
        }
        if (b.isFeatured === true && !cur.is_featured && (await featuredCount(trx, cid, id)) >= MAX_FEATURED_WORK)
          throw new AppError('FEATURE_LIMIT');
        if (b.isFeatured !== undefined) set.is_featured = b.isFeatured;
        if (Object.keys(set).length) {
          await trx.updateTable('portfolio_items').set(set).where('id', '=', id).execute();
          await touchPublic(trx, cid, [{ field: 'portfolio.edit', from: { title: cur.title, url: cur.url }, to: { title: b.title ?? cur.title, url } }]);
        }
        return workItem(trx, cid, id);
      });
    },
    async remove(userId: string, id: string) {
      await tx(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        const r = await trx.deleteFrom('portfolio_items').where('id', '=', id).where('creator_id', '=', cid).returning(['title', 'url']).executeTakeFirst();
        if (!r) throw new AppError('NOT_FOUND');
        await touchPublic(trx, cid, [{ field: 'portfolio.remove', from: r, to: null }]);
      });
    },
    async order(userId: string, ids: string[]) {
      await tx(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        await lockCreatorRow(trx, cid);
        await reorder(trx, 'portfolio_items', cid, ids);
        await touchPublic(trx, cid, [{ field: 'portfolio.order', from: null, to: ids }]);
      });
      return portfolio.list(userId);
    },
  };

  // ---- media kit ----
  const kitRow = (q: Q, cid: string) =>
    q
      .selectFrom('media_kits as k')
      .innerJoin('creators as c', 'c.id', 'k.creator_id')
      .select(['k.sections', 'k.share_enabled', 'k.share_created_at', 'k.version', 'c.made_with_grovyn'])
      .where('k.creator_id', '=', cid)
      .executeTakeFirstOrThrow();
  type KitRow = Awaited<ReturnType<typeof kitRow>>;
  const sectionsOf = (s: Record<string, boolean>) => ({
    about: s.about !== false,
    audience: s.audience !== false,
    services: s.services !== false,
    brandWork: s.brandWork !== false,
    selectedWork: s.selectedWork !== false,
  });
  const kitDto = (k: KitRow) => ({
    sections: sectionsOf(k.sections),
    madeWithGrovyn: k.made_with_grovyn,
    shareEnabled: k.share_enabled,
    shareCreatedAt: iso(k.share_created_at),
    version: k.version,
  });

  /** The kit as a brand sees it: built only from the public allowlist, so private fields cannot be part of it (§6). */
  async function kitView(cid: string) {
    const p = await loadProfile(db, cid);
    if (!p) throw new AppError('NOT_FOUND');
    const k = await kitRow(db, cid);
    return {
      profile: toPublicProfile(p, ctx),
      sections: sectionsOf(k.sections),
      madeWithGrovyn: k.made_with_grovyn,
      generatedAt: new Date().toISOString(),
    };
  }

  const mediaKit = {
    async get(userId: string) {
      return kitDto(await kitRow(db, await creatorIdOf(db, userId)));
    },
    async patch(userId: string, b: In<typeof MediaKitPatchRequest>) {
      return tx(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        const k = await trx.selectFrom('media_kits').select(['sections', 'version']).where('creator_id', '=', cid).forUpdate().executeTakeFirstOrThrow();
        if (k.version !== b.version) throw new AppError('VERSION_CONFLICT', { details: { current: kitDto(await kitRow(trx, cid)) } });
        await trx
          .updateTable('media_kits')
          .set({ sections: JSON.stringify({ ...sectionsOf(k.sections), ...(b.sections ?? {}) }), version: sql`version + 1` })
          .where('creator_id', '=', cid)
          .execute();
        if (b.madeWithGrovyn !== undefined) await trx.updateTable('creators').set({ made_with_grovyn: b.madeWithGrovyn }).where('id', '=', cid).execute();
        return kitDto(await kitRow(trx, cid));
      });
    },
    async preview(userId: string) {
      return kitView(await creatorIdOf(db, userId));
    },
    /** A new share link replaces any earlier one. The token is shown once; only its hash is stored. */
    async createShareLink(userId: string) {
      await d.limiter.hit(LIMITS.kitShareUser, userId);
      return tx(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        const token = randomToken(32);
        const now = new Date();
        await trx
          .updateTable('media_kits')
          .set({ share_token_hash: sha256(token), share_enabled: true, share_created_at: now, version: sql`version + 1` })
          .where('creator_id', '=', cid)
          .execute();
        return { url: `${d.appOrigin}${KIT_PATH}/${token}`, createdAt: now.toISOString() };
      });
    },
    async revokeShareLink(userId: string) {
      await tx(async (trx) => {
        const cid = await creatorIdOf(trx, userId);
        await trx
          .updateTable('media_kits')
          .set({ share_token_hash: null, share_enabled: false, share_created_at: null, version: sql`version + 1` })
          .where('creator_id', '=', cid)
          .execute();
      });
    },
    /** Public read by share token. Unknown, revoked or unpublished → 404 (no hint which). */
    async byToken(token: string, ipHash: string) {
      await d.limiter.hit(LIMITS.kitReadIp, ipHash);
      if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw new AppError('NOT_FOUND');
      const k = await db
        .selectFrom('media_kits as k')
        .innerJoin('creators as c', 'c.id', 'k.creator_id')
        .innerJoin('users as u', 'u.id', 'c.user_id')
        .select(['k.creator_id'])
        .where('k.share_token_hash', '=', sha256(token))
        .where('k.share_enabled', '=', true)
        .where('c.profile_status', '=', 'PUBLISHED')
        .where('u.status', '=', 'ACTIVE')
        .executeTakeFirst();
      if (!k) throw new AppError('NOT_FOUND');
      return kitView(k.creator_id);
    },
  };

  // ---- insights ----
  const KIND_COLUMN = {
    PROFILE_VIEW: 'profile_views',
    PORTFOLIO_VIEW: 'portfolio_views',
    SHARE: 'shares',
    ENQUIRY_CLICK: 'enquiry_clicks',
  } as const;

  /**
   * Counts one public event (GROVYN_TRACKED). Silently ignores: unknown or unpublished slugs, the owner viewing their
   * own page, and repeats from the same visitor within the dedupe window. Always answers 204 so it reveals nothing.
   */
  async function recordInsight(b: In<typeof InsightEventRequest>, viewer: { ipHash: string; userId: string | null }) {
    await d.limiter.hit(LIMITS.insightsIp, viewer.ipHash);
    const c = await db
      .selectFrom('creators as c')
      .innerJoin('users as u', 'u.id', 'c.user_id')
      .select(['c.id', 'c.user_id', 'u.timezone'])
      .where('c.slug', '=', b.slug)
      .where('c.profile_status', '=', 'PUBLISHED')
      .where('u.status', '=', 'ACTIVE')
      .executeTakeFirst();
    if (!c || c.user_id === viewer.userId) return;
    const first = await d.limiter.record(LIMITS.insightDedupe, `${viewer.ipHash}:${c.id}:${b.kind}`);
    if (!first.allowed) return;
    const day = dateIn(c.timezone);
    const col = KIND_COLUMN[b.kind];
    const bucket = b.kind === 'PROFILE_VIEW' ? referrerBucket(b.referrer, new URL(d.appOrigin).hostname) : null;
    const refs = bucket ? JSON.stringify({ [bucket]: 1 }) : '{}';
    await db
      .insertInto('profile_view_daily')
      .values({ creator_id: c.id, day, [col]: 1, referrers: refs })
      .onConflict((oc) =>
        oc.columns(['creator_id', 'day']).doUpdateSet({
          [col]: sql`profile_view_daily.${sql.ref(col)} + 1`,
          referrers: bucket
            ? sql`jsonb_set(profile_view_daily.referrers, ARRAY[${bucket}::text], to_jsonb(coalesce((profile_view_daily.referrers ->> ${bucket})::int, 0) + 1))`
            : sql`profile_view_daily.referrers`,
        })
      )
      .execute();
  }

  async function insights(userId: string, days: 7 | 30 | 90) {
    const cid = await creatorIdOf(db, userId);
    const u = await db.selectFrom('users').select('timezone').where('id', '=', userId).executeTakeFirstOrThrow();
    const to = dateIn(u.timezone);
    const from = addDays(to, -(days - 1));
    const rows = await db
      .selectFrom('profile_view_daily')
      .select(['day', 'profile_views', 'portfolio_views', 'shares', 'enquiry_clicks', 'referrers'])
      .where('creator_id', '=', cid)
      .where('day', '>=', from)
      .where('day', '<=', to)
      .orderBy('day')
      .execute();
    const first = await db.selectFrom('profile_view_daily').select(sql<string | null>`min(day)::text`.as('first')).where('creator_id', '=', cid).executeTakeFirst();
    const byDay = new Map(rows.map((r) => [r.day, r]));
    const series = Array.from({ length: days }, (_, i) => {
      const day = addDays(from, i);
      return { day, profileViews: byDay.get(day)?.profile_views ?? 0 };
    });
    const totals = { profileViews: 0, portfolioViews: 0, shares: 0, enquiryClicks: 0 };
    const ref: Record<string, number> = {};
    for (const r of rows) {
      totals.profileViews += r.profile_views;
      totals.portfolioViews += r.portfolio_views;
      totals.shares += r.shares;
      totals.enquiryClicks += r.enquiry_clicks;
      for (const [k, v] of Object.entries(r.referrers)) ref[k] = (ref[k] ?? 0) + Number(v);
    }
    return {
      source: 'GROVYN_TRACKED' as const,
      days,
      from,
      to,
      timezone: u.timezone,
      totals,
      series,
      referrers: REFERRER_BUCKETS.filter((k) => (ref[k] ?? 0) > 0)
        .map((k) => ({ bucket: k, count: ref[k] ?? 0 }))
        .sort((a, b) => b.count - a.count),
      trackingSince: first?.first ?? null,
    };
  }

  return { socials, bioLinks, audience, services, portfolio, mediaKit, kitView, recordInsight, insights };
}
export type PresenceService = ReturnType<typeof createPresenceService>;
