import {
  AVAILABILITY_LABELS,
  buildSearchDocument,
  CATEGORY_SEARCH_ALIASES,
  matchesSearch,
  parseSearchQuery,
  relationshipOf,
  SUGGEST_MAX,
  SUGGEST_MAX_CREATORS,
  SUGGEST_MIN_CHARS,
  foldText,
  type DirectoryFilters,
  type PublicCreatorListQuery,
  type QueryToken,
} from '@grovyn/contracts';
import { sql, type RawBuilder } from 'kysely';
import type { z } from 'zod';
import type { ServiceDeps } from '../../deps';
import { dateIn } from '../../lib/dates';
import { decodeCursor, page } from '../../lib/pagination';
import type { MediaLinks } from '../media/urls';
import { ensureFresh } from './search-index';

// The creator directory (BUILD_SPEC §3N, FRONTEND_CONTRACT §3, ADR-016): filters, search in English, Devanagari and
// Hinglish, facet counts and suggestions. Only PUBLISHED profiles of ACTIVE users that are listed in the directory
// appear; a signed-in creator also never sees themselves or anyone in a block with them. Cards carry public fields
// only (the same allowlist as P3).

type Filters = z.infer<typeof DirectoryFilters>;
type ListQuery = z.infer<typeof PublicCreatorListQuery>;
type Facet = 'cat' | 'sub' | 'country' | 'state' | 'district' | 'city' | 'lang' | 'plat' | 'format' | 'type' | 'avail';

const TZ = 'Asia/Kolkata';
const and = (conds: RawBuilder<unknown>[]) => sql<boolean>`(${sql.join(conds, sql` AND `)})`;
const RATE_FROM = sql`(CASE WHEN c.show_rates THEN (
  SELECT min(s.rate_min_paise) FROM services s
  WHERE s.creator_id = c.id AND s.active AND s.rate_visibility = 'PUBLIC_RANGE' AND s.rate_min_paise IS NOT NULL) END)`;
const featuredOn = (today: string) => sql<boolean>`EXISTS (
  SELECT 1 FROM featured_creators f WHERE f.creator_id = c.id AND f.placement = 'DIRECTORY' AND f.ended_at IS NULL
    AND f.starts_on <= ${today}::date AND (f.ends_on IS NULL OR f.ends_on >= ${today}::date))`;
const FROM = sql`creators c
  JOIN users u ON u.id = c.user_id
  LEFT JOIN categories cat ON cat.id = c.primary_category_id
  LEFT JOIN districts di ON di.id = c.district_id
  LEFT JOIN states st ON st.id = c.state_id`;

/** One query token: in the folded text (any script) or by phonetic key (whole word, or word start for long keys). */
function tokenCond(t: QueryToken, col: 'search_text' | 'search_name' = 'search_text'): RawBuilder<unknown> {
  const parts: RawBuilder<unknown>[] = t.texts.map((x) => sql`${sql.ref(`c.${col}`)} LIKE ${`%${x}%`}`);
  if (t.key !== null && col === 'search_text')
    parts.push(sql`c.search_keys LIKE ${t.exactKey ? `% ${t.key} %` : `% ${t.key}%`}`);
  return sql`(${sql.join(parts, sql` OR `)})`;
}

/** A filter value: one, or several joined with `|` (any of them matches). */
const many = (v: string): string[] => [...new Set(v.split('|').map((x) => x.trim()).filter(Boolean))].slice(0, 20);

/** WHERE conditions for the directory, leaving out one facet's own filter (for that facet's counts). */
function conditions(f: Filters, today: string, viewer: string | null, except?: Facet): RawBuilder<unknown>[] {
  const out: RawBuilder<unknown>[] = [
    sql`c.profile_status = 'PUBLISHED'`,
    sql`u.status = 'ACTIVE'`,
    sql`coalesce((c.visibility->>'directoryListed')::boolean, true)`,
  ];
  if (viewer)
    out.push(
      sql`c.id <> ${viewer}`,
      sql`NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ${viewer} AND b.blocked_id = c.id)
        OR (b.blocker_id = c.id AND b.blocked_id = ${viewer}))`
    );
  for (const t of f.q ? parseSearchQuery(f.q) : []) out.push(tokenCond(t));
  if (f.cat && except !== 'cat') out.push(sql`cat.slug = ANY(${many(f.cat)}::text[])`);
  if (f.sub && except !== 'sub')
    out.push(sql`EXISTS (SELECT 1 FROM creator_subcategories cs JOIN subcategories s ON s.id = cs.subcategory_id
      WHERE cs.creator_id = c.id AND s.slug = ANY(${many(f.sub)}::text[]))`);
  if (f.country && except !== 'country') out.push(sql`c.country_code = ANY(${many(f.country)}::text[])`);
  if (f.state && except !== 'state') out.push(sql`st.gst_state_code = ANY(${many(f.state)}::text[])`);
  if (f.district && except !== 'district') out.push(sql`di.slug = ANY(${many(f.district)}::text[])`);
  if (f.city && except !== 'city')
    out.push(sql`lower(btrim(c.city)) = ANY(${many(f.city).map((x) => x.toLowerCase())}::text[])`);
  if (f.lang && except !== 'lang')
    out.push(sql`coalesce((c.visibility->>'showLanguages')::boolean, true) AND EXISTS (
      SELECT 1 FROM creator_languages cl WHERE cl.creator_id = c.id AND cl.language_code = ANY(${many(f.lang)}::text[]))`);
  if (f.plat && except !== 'plat')
    out.push(sql`EXISTS (SELECT 1 FROM social_accounts a JOIN social_platforms p ON p.id = a.platform_id
      WHERE a.creator_id = c.id AND a.show_on_profile AND p.slug = ANY(${many(f.plat)}::text[]))`);
  if (f.format && except !== 'format')
    out.push(sql`EXISTS (SELECT 1 FROM creator_formats cf JOIN formats fo ON fo.id = cf.format_id
      WHERE cf.creator_id = c.id AND fo.slug = ANY(${many(f.format)}::text[]))`);
  if (f.type && except !== 'type')
    out.push(sql`EXISTS (SELECT 1 FROM creator_collab_types ct JOIN collab_types ty ON ty.id = ct.collab_type_id
      WHERE ct.creator_id = c.id AND ty.slug = ANY(${many(f.type)}::text[]))`);
  if (f.avail && except !== 'avail') out.push(sql`c.availability = ANY(${many(f.avail)}::text[])`);
  if (f.rmin !== undefined) out.push(sql`${RATE_FROM} >= ${f.rmin * 100}`);
  if (f.rmax !== undefined) out.push(sql`${RATE_FROM} <= ${f.rmax * 100}`);
  if (f.featured === true) out.push(featuredOn(today));
  if (f.featured === false) out.push(sql`NOT ${featuredOn(today)}`);
  return out;
}

export function createDirectoryService(d: ServiceDeps, links: MediaLinks) {
  const { db } = d;
  const today = () => dateIn(TZ);
  const rows = async <T>(q: RawBuilder<T>) => (await q.execute(db)).rows;

  async function list(q: ListQuery, viewer: string | null = null) {
    await ensureFresh(db);
    const day = today();
    const tokens = q.q ? parseSearchQuery(q.q) : [];
    const sort = q.sort ?? (tokens.length ? 'relevance' : 'new');
    // A name, link or handle match ranks first, then the newest.
    const nameRank = tokens.length
      ? sql`(CASE WHEN ${and(tokens.map((t) => tokenCond(t, 'search_name')))} THEN 0 ELSE 1 END)`
      : sql`1`;
    const key =
      sort === 'relevance'
        ? {
            text: sql<string>`(${nameRank} * 100000000000 - floor(extract(epoch FROM c.published_at)))::bigint::text`,
            expr: sql`(${nameRank} * 100000000000 - floor(extract(epoch FROM c.published_at)))::bigint`,
            part: 'int' as const,
            cast: sql.raw('bigint'),
            dir: 'asc' as const,
          }
        : sort === 'name'
          ? {
              text: sql<string>`lower(c.display_name)`,
              expr: sql`lower(c.display_name)`,
              part: 'text' as const,
              cast: sql.raw('text'),
              dir: 'asc' as const,
            }
          : sort === 'updated'
            ? {
                text: sql<string>`c.public_updated_at::text`,
                expr: sql`c.public_updated_at`,
                part: 'timestamp' as const,
                cast: sql.raw('timestamptz'),
                dir: 'desc' as const,
              }
            : {
                text: sql<string>`c.published_at::text`,
                expr: sql`c.published_at`,
                part: 'timestamp' as const,
                cast: sql.raw('timestamptz'),
                dir: 'desc' as const,
              };
    let query = db
      .selectFrom('creators as c')
      .innerJoin('users as u', 'u.id', 'c.user_id')
      .leftJoin('categories as cat', 'cat.id', 'c.primary_category_id')
      .leftJoin('districts as di', 'di.id', 'c.district_id')
      .leftJoin('states as st', 'st.id', 'c.state_id')
      .leftJoin('countries as co', 'co.code', 'c.country_code')
      .leftJoin('media_assets as am', (j) =>
        j.onRef('am.id', '=', 'c.avatar_media_id').on('am.status', '=', 'READY').on('am.deleted_at', 'is', null)
      )
      .leftJoin('media_assets as cm', (j) =>
        j.onRef('cm.id', '=', 'c.cover_media_id').on('cm.status', '=', 'READY').on('cm.deleted_at', 'is', null)
      )
      .select([
        'c.id',
        'c.slug',
        'c.display_name',
        'c.headline',
        'c.city',
        'c.availability',
        'c.visibility',
        'c.first_published_at',
        'c.created_at',
        'c.public_updated_at',
        'cat.slug as category_slug',
        'cat.label as category_label',
        'di.slug as district_slug',
        'di.name as district_name',
        'di.name_hi as district_name_hi',
        'st.gst_state_code as state_code',
        'st.name as state_name',
        'co.code as country_code',
        'co.name as country_name',
        'am.id as avatar_id',
        'am.width as avatar_w',
        'am.height as avatar_h',
        'cm.id as cover_id',
        'cm.width as cover_w',
        'cm.height as cover_h',
        key.text.as('sort_key'),
        sql<string[]>`coalesce((
          SELECT array_agg(p.slug ORDER BY a.is_primary DESC, a.sort_order, a.created_at)
          FROM social_accounts a JOIN social_platforms p ON p.id = a.platform_id
          WHERE a.creator_id = c.id AND a.show_on_profile), '{}')`.as('platforms'),
        sql<string | null>`(
          SELECT w.title FROM portfolio_items w WHERE w.creator_id = c.id AND w.visibility = 'PUBLIC'
          ORDER BY w.is_featured DESC, w.sort_order, w.created_at LIMIT 1)`.as('first_work'),
        sql<string | null>`${RATE_FROM}::text`.as('rate_from'),
        featuredOn(day).as('featured'),
      ])
      .where(and(conditions(q, day, viewer)));
    if (q.cursor) {
      const [k, id] = decodeCursor(q.cursor, [key.part, 'uuid']);
      const cmp = key.dir === 'desc' ? sql.raw('<') : sql.raw('>');
      query = query.where(sql<boolean>`(${key.expr}, c.id) ${cmp} (${k}::${key.cast}, ${id}::uuid)`);
    }
    const found = await query
      .orderBy(key.expr, key.dir)
      .orderBy('c.id', key.dir)
      .limit(q.limit + 1)
      .execute();
    const res = page(found, q.limit, (r) => [r.sort_key, r.id]);
    const media = (id: string | null, w: number | null, h: number | null) =>
      id && w !== null && h !== null
        ? { urls: { small: links.publicUrl(id, 'small'), large: links.publicUrl(id, 'large') }, width: w, height: h }
        : null;
    const items = res.items.map((r) => ({
      id: r.id,
      allows: {
        connections: r.visibility.allowConnections !== false,
        collabRequests: r.visibility.allowCollabRequests !== false,
      },
      card: {
        slug: r.slug,
        displayName: r.display_name,
        headline: r.headline,
        category: r.category_slug ? { slug: r.category_slug, label: r.category_label as string } : null,
        location: {
          city: r.city,
          district: r.district_slug
            ? { slug: r.district_slug, name: r.district_name as string, nameHi: r.district_name_hi }
            : null,
          state: r.state_code ? { gstStateCode: r.state_code, name: r.state_name as string } : null,
          country: r.country_code ? { code: r.country_code, name: r.country_name as string } : null,
        },
        platforms: [...new Set(r.platforms)],
        availability: r.availability,
        avatar: media(r.avatar_id, r.avatar_w, r.avatar_h),
        cover: media(r.cover_id, r.cover_w, r.cover_h),
        firstWorkTitle: r.first_work,
        publicRateFromPaise: r.rate_from === null ? null : Number(r.rate_from),
        featured: r.featured,
        joinedAt: (r.first_published_at ?? r.created_at).toISOString(),
        updatedAt: r.public_updated_at.toISOString(),
      },
    }));
    return { items, nextCursor: res.nextCursor };
  }

  /** GET /public/creators. */
  async function publicList(q: ListQuery) {
    const r = await list(q);
    return { items: r.items.map((x) => x.card), nextCursor: r.nextCursor };
  }

  /** GET /me/network/discover: the directory for a signed-in creator, with where they stand with each card. */
  async function discover(viewer: string, q: ListQuery) {
    const r = await list(q, viewer);
    const ids = r.items.map((x) => x.id);
    const [conns, saved] = ids.length
      ? await Promise.all([
          db
            .selectFrom('connections')
            .select(['id', 'requester_id', 'addressee_id', 'status'])
            .where('status', 'in', ['PENDING', 'ACCEPTED'])
            .where((w) =>
              w.or([
                w.and([w('requester_id', '=', viewer), w('addressee_id', 'in', ids)]),
                w.and([w('addressee_id', '=', viewer), w('requester_id', 'in', ids)]),
              ])
            )
            .execute(),
          db
            .selectFrom('saved_creators')
            .select('saved_creator_id')
            .where('creator_id', '=', viewer)
            .where('saved_creator_id', 'in', ids)
            .execute(),
        ])
      : [[], []];
    const savedSet = new Set(saved.map((s) => s.saved_creator_id));
    return {
      items: r.items.map((x) => {
        const c = conns.find((k) => k.requester_id === x.id || k.addressee_id === x.id) ?? null;
        const relationship = relationshipOf(
          c ? { status: c.status as 'PENDING' | 'ACCEPTED', viewerIsRequester: c.requester_id === viewer } : null
        );
        return {
          ...x.card,
          id: x.id,
          relationship,
          connectionRequestId: c && c.status === 'PENDING' ? c.id : null,
          saved: savedSet.has(x.id),
          allows: x.allows,
        };
      }),
      nextCursor: r.nextCursor,
    };
  }

  /** GET /public/facets: counts per filter value; each facet applies every filter except its own. */
  async function facets(f: Filters) {
    await ensureFresh(db);
    const day = today();
    const where = (except?: Facet) => and(conditions(f, day, null, except));
    const ids = (except: Facet) => sql`SELECT c.id FROM ${FROM} WHERE ${where(except)}`;
    type C = { value: string; label: string; count: number };
    const [
      total,
      categories,
      subcategories,
      countries,
      states,
      districts,
      cities,
      languages,
      platforms,
      formats,
      collabTypes,
      availability,
    ] = await Promise.all([
      rows(sql<{ count: number }>`SELECT count(*)::int AS count FROM ${FROM} WHERE ${where()}`),
      rows(sql<C>`SELECT cat.slug AS value, cat.label, count(*)::int AS count FROM ${FROM}
          WHERE ${where('cat')} AND cat.id IS NOT NULL GROUP BY cat.slug, cat.label, cat.sort_order ORDER BY count DESC, cat.sort_order`),
      rows(sql<
        C & { category: string }
      >`SELECT s.slug AS value, s.label, pc.slug AS category, count(DISTINCT cs.creator_id)::int AS count
          FROM creator_subcategories cs JOIN subcategories s ON s.id = cs.subcategory_id JOIN categories pc ON pc.id = s.category_id
          WHERE cs.creator_id IN (${ids('sub')}) GROUP BY s.slug, s.label, pc.slug, s.sort_order ORDER BY count DESC, s.sort_order`),
      rows(sql<C>`SELECT co.code AS value, co.name AS label, count(*)::int AS count FROM ${FROM} JOIN countries co ON co.code = c.country_code
          WHERE ${where('country')} GROUP BY co.code, co.name ORDER BY count DESC, co.name`),
      rows(sql<C>`SELECT st.gst_state_code AS value, st.name AS label, count(*)::int AS count FROM ${FROM}
          WHERE ${where('state')} AND st.id IS NOT NULL GROUP BY st.gst_state_code, st.name ORDER BY count DESC, st.name`),
      rows(sql<C>`SELECT di.slug AS value, di.name AS label, count(*)::int AS count FROM ${FROM}
          WHERE ${where('district')} AND di.id IS NOT NULL GROUP BY di.slug, di.name ORDER BY count DESC, di.name`),
      rows(sql<C>`SELECT min(btrim(c.city)) AS value, min(btrim(c.city)) AS label, count(*)::int AS count FROM ${FROM}
          WHERE ${where('city')} AND nullif(btrim(c.city), '') IS NOT NULL GROUP BY lower(btrim(c.city)) ORDER BY count DESC, 2`),
      rows(sql<C>`SELECT l.code AS value, l.label, count(DISTINCT cl.creator_id)::int AS count
          FROM creator_languages cl JOIN languages l ON l.code = cl.language_code JOIN creators lc ON lc.id = cl.creator_id
          WHERE cl.creator_id IN (${ids('lang')}) AND coalesce((lc.visibility->>'showLanguages')::boolean, true)
          GROUP BY l.code, l.label, l.sort_order ORDER BY count DESC, l.sort_order`),
      rows(sql<C>`SELECT p.slug AS value, p.label, count(DISTINCT a.creator_id)::int AS count
          FROM social_accounts a JOIN social_platforms p ON p.id = a.platform_id
          WHERE a.show_on_profile AND a.creator_id IN (${ids('plat')}) GROUP BY p.slug, p.label, p.sort_order ORDER BY count DESC, p.sort_order`),
      rows(sql<C>`SELECT fo.slug AS value, fo.label, count(DISTINCT cf.creator_id)::int AS count
          FROM creator_formats cf JOIN formats fo ON fo.id = cf.format_id
          WHERE cf.creator_id IN (${ids('format')}) GROUP BY fo.slug, fo.label, fo.sort_order ORDER BY count DESC, fo.sort_order`),
      rows(sql<C>`SELECT ty.slug AS value, ty.label, count(DISTINCT ct.creator_id)::int AS count
          FROM creator_collab_types ct JOIN collab_types ty ON ty.id = ct.collab_type_id
          WHERE ct.creator_id IN (${ids('type')}) GROUP BY ty.slug, ty.label, ty.sort_order ORDER BY count DESC, ty.sort_order`),
      rows(sql<{
        value: keyof typeof AVAILABILITY_LABELS;
        count: number;
      }>`SELECT c.availability AS value, count(*)::int AS count
          FROM ${FROM} WHERE ${where('avail')} GROUP BY c.availability ORDER BY count DESC`),
    ]);
    return {
      total: total[0]?.count ?? 0,
      categories,
      subcategories,
      countries,
      states,
      districts,
      cities,
      languages,
      platforms,
      formats,
      collabTypes,
      availability: availability.map((a) => ({ value: a.value, label: AVAILABILITY_LABELS[a.value], count: a.count })),
    };
  }

  /** GET /public/search/suggest: categories, places, then up to 5 creators; 8 in all. */
  async function suggest(q: string) {
    const folded = foldText(q);
    if (folded.replace(/ /g, '').length < SUGGEST_MIN_CHARS || !parseSearchQuery(q).length) return { items: [] };
    await ensureFresh(db);
    const day = today();
    const listed = and(conditions({}, day, null));
    const [cats, places, creators] = await Promise.all([
      db.selectFrom('categories').select(['slug', 'label']).where('active', '=', true).orderBy('sort_order').execute(),
      rows(sql<{ kind: 'DISTRICT' | 'CITY'; value: string; label: string; other: string[] }>`
        SELECT DISTINCT 'DISTRICT' AS kind, di.slug AS value, di.name AS label,
               array_remove(di.aliases || ARRAY[di.name_hi], NULL) AS other
        FROM ${FROM} WHERE ${listed} AND di.id IS NOT NULL
        UNION ALL
        SELECT 'CITY', min(btrim(c.city)), min(btrim(c.city)), ARRAY[]::text[]
        FROM ${FROM} WHERE ${listed} AND nullif(btrim(c.city), '') IS NOT NULL GROUP BY lower(btrim(c.city))`),
      rows(sql<{ slug: string; display_name: string; handle: string | null }>`
        SELECT c.slug, c.display_name, (SELECT a.handle FROM social_accounts a WHERE a.creator_id = c.id AND a.show_on_profile
          AND a.handle IS NOT NULL ORDER BY a.is_primary DESC, a.sort_order LIMIT 1) AS handle
        FROM ${FROM} WHERE ${and(conditions({ q }, day, null))}
        ORDER BY (CASE WHEN ${and(parseSearchQuery(q).map((t) => tokenCond(t, 'search_name')))} THEN 0 ELSE 1 END), lower(c.display_name)
        LIMIT ${SUGGEST_MAX_CREATORS}`),
    ]);
    const items: { kind: 'CATEGORY' | 'DISTRICT' | 'CITY' | 'CREATOR'; label: string; value: string }[] = [];
    for (const c of cats)
      if (
        matchesSearch(buildSearchDocument({ name: [c.label], other: [...(CATEGORY_SEARCH_ALIASES[c.label] ?? [])] }), q)
      )
        items.push({ kind: 'CATEGORY', label: c.label, value: c.slug });
    const seen = new Set<string>();
    for (const p of places.sort((a, b) =>
      a.kind === b.kind ? a.label.localeCompare(b.label) : a.kind === 'DISTRICT' ? -1 : 1
    )) {
      const k = p.label.toLowerCase();
      if (seen.has(k)) continue;
      if (matchesSearch(buildSearchDocument({ name: [p.label], other: p.other }), q)) {
        seen.add(k);
        items.push({ kind: p.kind, label: p.label, value: p.value });
      }
    }
    const head = items.slice(0, SUGGEST_MAX);
    const room = Math.min(SUGGEST_MAX_CREATORS, SUGGEST_MAX - head.length);
    for (const c of creators.slice(0, room))
      head.push({
        kind: 'CREATOR',
        label: `${c.display_name} · @${(c.handle ?? c.slug).replace(/^@+/, '')}`,
        value: c.slug,
      });
    return { items: head };
  }

  return { publicList, discover, facets, suggest };
}
export type DirectoryService = ReturnType<typeof createDirectoryService>;
