import type { PublicCreatorListQuery } from '@grovyn/contracts';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ServiceDeps } from '../../deps';
import { AppError } from '../../lib/errors';
import { decodeCursor, page } from '../../lib/pagination';
import type { MediaLinks } from '../media/urls';
import { loadProfile, publicUrlOf, toPublicProfile, type PublicProfileDto } from '../profiles/load';

// Public reads (BUILD_SPEC §8 Public, §6 serializers). Only PUBLISHED profiles of ACTIVE users exist here; anything
// else is a 404 with no hint why. Every response is built from the explicit public allowlist in profiles/load.ts.

type ListQuery = z.infer<typeof PublicCreatorListQuery>;

export interface PublicDeps {
  /** URL of the web app's built index.html; when set, the SSR page is that shell with the profile injected. */
  webIndexUrl?: string | undefined;
  fetchText?: (url: string) => Promise<string>;
}

const TEMPLATE_TTL_MS = 5 * 60 * 1000;

export function createPublicService(d: ServiceDeps, links: MediaLinks, opts: PublicDeps = {}) {
  const { db } = d;
  const ctx = { appOrigin: d.appOrigin, links };
  const fetchText =
    opts.fetchText ??
    (async (url: string) => {
      const r = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (!r.ok) throw new Error(`index template ${r.status}`);
      return r.text();
    });
  let template: { html: string; at: number } | null = null;

  async function publishedId(slug: string): Promise<string> {
    const s = slug.toLowerCase();
    if (!/^[a-z0-9-]{3,60}$/.test(s)) throw new AppError('NOT_FOUND');
    const c = await db
      .selectFrom('creators as c')
      .innerJoin('users as u', 'u.id', 'c.user_id')
      .select('c.id')
      .where('c.slug', '=', s)
      .where('c.profile_status', '=', 'PUBLISHED')
      .where('u.status', '=', 'ACTIVE')
      .executeTakeFirst();
    if (!c) throw new AppError('NOT_FOUND');
    return c.id;
  }

  async function profile(slug: string): Promise<PublicProfileDto> {
    const p = await loadProfile(db, await publishedId(slug));
    if (!p) throw new AppError('NOT_FOUND');
    return toPublicProfile(p, ctx);
  }

  async function list(q: ListQuery) {
    // Sort key, as text for the cursor, and the matching expression to compare and order by.
    const key =
      q.sort === 'name'
        ? { text: sql<string>`lower(c.display_name)`, expr: sql`lower(c.display_name)`, part: 'text' as const, cast: sql.raw('text') }
        : q.sort === 'updated'
          ? { text: sql<string>`c.public_updated_at::text`, expr: sql`c.public_updated_at`, part: 'timestamp' as const, cast: sql.raw('timestamptz') }
          : { text: sql<string>`c.published_at::text`, expr: sql`c.published_at`, part: 'timestamp' as const, cast: sql.raw('timestamptz') };
    const dir = q.sort === 'name' ? 'asc' : 'desc';
    let query = db
      .selectFrom('creators as c')
      .innerJoin('users as u', 'u.id', 'c.user_id')
      .leftJoin('categories as cat', 'cat.id', 'c.primary_category_id')
      .leftJoin('districts as di', 'di.id', 'c.district_id')
      .leftJoin('states as st', 'st.id', 'c.state_id')
      .leftJoin('countries as co', 'co.code', 'c.country_code')
      .leftJoin('media_assets as am', (j) => j.onRef('am.id', '=', 'c.avatar_media_id').on('am.status', '=', 'READY').on('am.deleted_at', 'is', null))
      .leftJoin('media_assets as cm', (j) => j.onRef('cm.id', '=', 'c.cover_media_id').on('cm.status', '=', 'READY').on('cm.deleted_at', 'is', null))
      .select([
        'c.id',
        'c.slug',
        'c.display_name',
        'c.headline',
        'c.city',
        'c.availability',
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
        sql<string | null>`CASE WHEN c.show_rates THEN (
          SELECT min(s.rate_min_paise)::text FROM services s
          WHERE s.creator_id = c.id AND s.active AND s.rate_visibility = 'PUBLIC_RANGE' AND s.rate_min_paise IS NOT NULL) END`.as('rate_from'),
      ])
      .where('c.profile_status', '=', 'PUBLISHED')
      .where('u.status', '=', 'ACTIVE');
    if (q.cursor) {
      const [k, id] = decodeCursor(q.cursor, [key.part, 'uuid']);
      const cmp = dir === 'desc' ? sql.raw('<') : sql.raw('>');
      query = query.where(sql<boolean>`(${key.expr}, c.id) ${cmp} (${k}::${key.cast}, ${id}::uuid)`);
    }
    const rows = await query
      .orderBy(key.expr, dir)
      .orderBy('c.id', dir)
      .limit(q.limit + 1)
      .execute();
    const res = page(rows, q.limit, (r) => [r.sort_key, r.id]);
    const media = (id: string | null, w: number | null, h: number | null) =>
      id && w !== null && h !== null ? { urls: { small: links.publicUrl(id, 'small'), large: links.publicUrl(id, 'large') }, width: w, height: h } : null;
    return {
      items: res.items.map((r) => ({
        slug: r.slug,
        displayName: r.display_name,
        headline: r.headline,
        category: r.category_slug ? { slug: r.category_slug, label: r.category_label as string } : null,
        location: {
          city: r.city,
          district: r.district_slug ? { slug: r.district_slug, name: r.district_name as string, nameHi: r.district_name_hi } : null,
          state: r.state_code ? { gstStateCode: r.state_code, name: r.state_name as string } : null,
          country: r.country_code ? { code: r.country_code, name: r.country_name as string } : null,
        },
        platforms: [...new Set(r.platforms)],
        availability: r.availability,
        avatar: media(r.avatar_id, r.avatar_w, r.avatar_h),
        cover: media(r.cover_id, r.cover_w, r.cover_h),
        firstWorkTitle: r.first_work,
        publicRateFromPaise: r.rate_from === null ? null : Number(r.rate_from),
        // Featured placement is staff-only and arrives with the directory (P6); nobody is featured before that.
        featured: false,
        joinedAt: (r.first_published_at ?? r.created_at).toISOString(),
        updatedAt: r.public_updated_at.toISOString(),
      })),
      nextCursor: res.nextCursor,
    };
  }

  async function sitemap(): Promise<string> {
    const rows = await db
      .selectFrom('creators as c')
      .innerJoin('users as u', 'u.id', 'c.user_id')
      .select(['c.slug', 'c.public_updated_at'])
      .where('c.profile_status', '=', 'PUBLISHED')
      .where('u.status', '=', 'ACTIVE')
      .orderBy('c.public_updated_at', 'desc')
      .limit(50_000)
      .execute();
    const urls = [
      `<url><loc>${esc(`${d.appOrigin}/`)}</loc></url>`,
      `<url><loc>${esc(`${d.appOrigin}/creators`)}</loc></url>`,
      ...rows.map((r) => `<url><loc>${esc(publicUrlOf(d.appOrigin, r.slug))}</loc><lastmod>${r.public_updated_at.toISOString()}</lastmod></url>`),
    ];
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
  }

  async function shell(): Promise<string | null> {
    if (!opts.webIndexUrl) return null;
    if (template && Date.now() - template.at < TEMPLATE_TTL_MS) return template.html;
    try {
      template = { html: await fetchText(opts.webIndexUrl), at: Date.now() };
      return template.html;
    } catch {
      // The standalone page is complete on its own; a missing shell only loses the app chrome.
      return template?.html ?? null;
    }
  }

  /** The profile page for people and crawlers: meta tags, canonical, JSON-LD and the content itself. */
  async function renderPage(slug: string): Promise<{ status: number; html: string }> {
    let p: PublicProfileDto | null = null;
    try {
      p = await profile(slug);
    } catch (e) {
      if (!(e instanceof AppError) || e.code !== 'NOT_FOUND') throw e;
    }
    const base = await shell();
    if (!p) return { status: 404, html: compose(base, notFoundHead(), notFoundBody(d.appOrigin)) };
    return { status: 200, html: compose(base, profileHead(p), profileBody(p)) };
  }

  return { profile, list, sitemap, renderPage };
}
export type PublicService = ReturnType<typeof createPublicService>;

// ---- HTML -----------------------------------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ENTITIES[ch] as string);
/** JSON for a <script> block: `<`, `>`, `&` and line separators can never end the block. */
export const scriptJson = (v: unknown) =>
  JSON.stringify(v).replace(/[<>&\u2028\u2029]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

function describe(p: PublicProfileDto): string {
  const where = p.location.city ?? p.location.district?.name ?? p.location.state?.name ?? null;
  const parts = [p.headline, p.category?.label, where].filter(Boolean) as string[];
  return clip(parts.length ? parts.join(' · ') : (p.about ?? `${p.displayName} on Grovyn`), 160);
}

function profileHead(p: PublicProfileDto): string {
  const title = `${p.displayName}${p.category ? ` · ${p.category.label}` : ''} | Grovyn`;
  const desc = describe(p);
  const image = p.avatar?.urls.large ?? p.cover?.urls.large ?? null;
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: p.displayName,
    url: p.url,
    ...(p.headline ? { description: p.headline } : {}),
    ...(image ? { image } : {}),
    ...(p.location.city
      ? { address: { '@type': 'PostalAddress', addressLocality: p.location.city, ...(p.location.country ? { addressCountry: p.location.country.code } : {}) } }
      : {}),
    sameAs: p.socials.map((s) => s.url),
  };
  return [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(desc)}">`,
    `<meta name="robots" content="index,follow">`,
    `<link rel="canonical" href="${esc(p.url)}">`,
    `<meta property="og:type" content="profile">`,
    `<meta property="og:site_name" content="Grovyn">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:url" content="${esc(p.url)}">`,
    image ? `<meta property="og:image" content="${esc(image)}">` : '',
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(desc)}">`,
    image ? `<meta name="twitter:image" content="${esc(image)}">` : '',
    `<script type="application/ld+json">${scriptJson(ld)}</script>`,
    `<script id="grovyn-profile" type="application/json">${scriptJson(p)}</script>`,
  ]
    .filter(Boolean)
    .join('\n');
}

function profileBody(p: PublicProfileDto): string {
  const where = [p.location.city, p.location.state?.name].filter(Boolean).join(', ');
  const list = (items: string[]) => (items.length ? `<ul>${items.join('')}</ul>` : '');
  const out = (href: string, label: string, rel = 'nofollow noopener') => `<a href="${esc(href)}" rel="${rel}">${esc(label)}</a>`;
  const sections = [
    p.about ? `<section><h2>About</h2><p>${esc(p.about)}</p></section>` : '',
    p.socials.length ? `<section><h2>Find me on</h2>${list(p.socials.map((s) => `<li>${out(s.url, s.handle ?? s.platform, 'me nofollow noopener')}</li>`))}</section>` : '',
    p.work.length
      ? `<section><h2>Work</h2>${list(p.work.map((w) => `<li>${w.url ? out(w.url, w.title) : esc(w.title)}${w.brandName ? ` · ${esc(w.brandName)}` : ''}</li>`))}</section>`
      : '',
    p.services.length ? `<section><h2>Services</h2>${list(p.services.map((s) => `<li>${esc(s.name)}</li>`))}</section>` : '',
    p.links.length ? `<section><h2>Links</h2>${list(p.links.map((l) => `<li>${out(l.url, l.title)}</li>`))}</section>` : '',
  ];
  return [
    '<main class="ssr-profile">',
    '<header>',
    p.avatar ? `<img src="${esc(p.avatar.urls.small)}" width="400" alt="${esc(p.displayName)}">` : '',
    `<h1>${esc(p.displayName)}</h1>`,
    p.headline ? `<p>${esc(p.headline)}</p>` : '',
    p.category || where ? `<p>${esc([p.category?.label, where].filter(Boolean).join(' · '))}</p>` : '',
    '</header>',
    ...sections,
    '</main>',
  ]
    .filter(Boolean)
    .join('\n');
}

const notFoundHead = () => `<title>Profile not found | Grovyn</title>\n<meta name="robots" content="noindex">`;
const notFoundBody = (origin: string) =>
  `<main class="ssr-profile"><h1>This profile is not available</h1><p><a href="${esc(`${origin}/creators`)}">See creators on Grovyn</a></p></main>`;

/** Puts head tags and content into the web app's shell, or makes a standalone page when there is no shell. */
export function compose(shellHtml: string | null, head: string, body: string): string {
  if (shellHtml && /<\/head>/i.test(shellHtml) && shellHtml.includes('<div id="root"></div>')) {
    return shellHtml
      .replace(/<title>[\s\S]*?<\/title>/i, '')
      .replace(/<\/head>/i, () => `${head}\n</head>`)
      .replace('<div id="root"></div>', () => `<div id="root">${body}</div>`);
  }
  return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n${head}\n</head>\n<body>\n${body}\n</body>\n</html>\n`;
}
