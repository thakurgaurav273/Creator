import type { ServiceDeps } from '../../deps';
import { AppError } from '../../lib/errors';
import type { MediaLinks } from '../media/urls';
import { loadProfile, publicUrlOf, toPublicProfile, type PublicProfileDto } from '../profiles/load';

// Public reads (BUILD_SPEC §8 Public, §6 serializers). The directory list is in network/directory.ts. Only PUBLISHED profiles of ACTIVE users exist here; anything
// else is a 404 with no hint why. Every response is built from the explicit public allowlist in profiles/load.ts.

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

  return { profile, sitemap, renderPage };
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
