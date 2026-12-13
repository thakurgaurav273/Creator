// Creator profile and presence rules (BUILD_SPEC §3K, §6 Profile, §7 "Profile publish"; FRONTEND_CONTRACT §2.3–2.7;
// Q3, Q19, Q23, Q34). Pure functions, shared by the API and the web app.

import { HTTPS_URL, MAX_BIO_LINKS, MAX_FEATURED_WORK } from './enums';

export { HTTPS_URL, MAX_BIO_LINKS, MAX_FEATURED_WORK };

/** Q3 default: the union of the admin and spec statuses. Admin "UNPUBLISHED" is HIDDEN_BY_ADMIN (Q29). */
export const PROFILE_STATUSES = [
  'DRAFT',
  'IN_REVIEW',
  'CHANGES_REQUESTED',
  'PUBLISHED',
  'HIDDEN_BY_CREATOR',
  'HIDDEN_BY_ADMIN',
] as const;
export type ProfileStatus = (typeof PROFILE_STATUSES)[number];

/**
 * SUBMIT: the creator asks to publish for the first time (or after changes were requested) → staff review (D4).
 * REPUBLISH: a creator who was reviewed before shows a hidden profile again, without a new review.
 * WITHDRAW: the creator takes a profile out of review. UNPUBLISH: the creator hides a published profile.
 * APPROVE / REQUEST_CHANGES: staff decisions on a profile in review.
 * HIDE / RESTORE: staff take a profile down or lift that; only staff lift HIDDEN_BY_ADMIN (§7).
 */
export const PROFILE_ACTIONS = [
  'SUBMIT',
  'REPUBLISH',
  'WITHDRAW',
  'UNPUBLISH',
  'APPROVE',
  'REQUEST_CHANGES',
  'HIDE',
  'RESTORE',
] as const;
export type ProfileAction = (typeof PROFILE_ACTIONS)[number];

const PROFILE_TABLE: Record<ProfileStatus, Partial<Record<ProfileAction, readonly ProfileStatus[]>>> = {
  DRAFT: { SUBMIT: ['IN_REVIEW'], HIDE: ['HIDDEN_BY_ADMIN'] },
  IN_REVIEW: {
    WITHDRAW: ['DRAFT'],
    APPROVE: ['PUBLISHED'],
    REQUEST_CHANGES: ['CHANGES_REQUESTED'],
    HIDE: ['HIDDEN_BY_ADMIN'],
  },
  CHANGES_REQUESTED: { SUBMIT: ['IN_REVIEW'], HIDE: ['HIDDEN_BY_ADMIN'] },
  PUBLISHED: { UNPUBLISH: ['HIDDEN_BY_CREATOR'], HIDE: ['HIDDEN_BY_ADMIN'] },
  HIDDEN_BY_CREATOR: { REPUBLISH: ['PUBLISHED'], HIDE: ['HIDDEN_BY_ADMIN'] },
  // A profile that was never approved goes back to DRAFT; one that was goes back to PUBLISHED.
  HIDDEN_BY_ADMIN: { RESTORE: ['PUBLISHED', 'DRAFT'] },
};

export const canProfileTransition = (from: ProfileStatus, action: ProfileAction, to: ProfileStatus): boolean =>
  (PROFILE_TABLE[from][action] ?? []).includes(to);

export const profileTargets = (from: ProfileStatus, action: ProfileAction): readonly ProfileStatus[] =>
  PROFILE_TABLE[from][action] ?? [];

/** ADR-009.1: OPEN | LIMITED | NOT_AVAILABLE. Labels are the workspace strings (WS L1426). */
export const AVAILABILITY_VALUES = ['OPEN', 'LIMITED', 'NOT_AVAILABLE'] as const;
export type AvailabilityValue = (typeof AVAILABILITY_VALUES)[number];

/** The 8 visibility toggles (WS L404–407), all on by default. */
export const VISIBILITY_KEYS = [
  'directoryListed',
  'allowEnquiries',
  'allowConnections',
  'allowCollabRequests',
  'showLanguages',
  'showAudience',
  'showPastCollabs',
  'showFoundingBadge',
] as const;
export type VisibilityKey = (typeof VISIBILITY_KEYS)[number];
export type VisibilityMap = Record<VisibilityKey, boolean>;
export const DEFAULT_VISIBILITY: VisibilityMap = Object.fromEntries(VISIBILITY_KEYS.map((k) => [k, true])) as VisibilityMap;
export const VISIBILITY_KEY_LABELS: Record<VisibilityKey, string> = {
  directoryListed: 'Listed in the creator directory',
  allowEnquiries: 'Allow brand enquiries',
  allowConnections: 'Allow connection requests',
  allowCollabRequests: 'Allow collaboration requests',
  showLanguages: 'Show my languages',
  showAudience: 'Show audience figures',
  showPastCollabs: 'Show previous brand collaborations',
  showFoundingBadge: 'Show Founding Creator badge',
};

/** Social links are ADDED_BY_CREATOR unless staff record a real ownership check (§1, Q4, ADR-006). */
export const OWNERSHIP_STATUSES = ['ADDED_BY_CREATOR', 'OWNERSHIP_CHECKED'] as const;
export type OwnershipStatus = (typeof OWNERSHIP_STATUSES)[number];

/** Every metric carries its source (§1). OFFICIALLY_CONNECTED is reserved; nothing sets it at launch. */
export const METRIC_SOURCES = ['SELF_REPORTED', 'GROVYN_TRACKED', 'OFFICIALLY_CONNECTED'] as const;
export type MetricSource = (typeof METRIC_SOURCES)[number];

/** Portfolio kinds (WS wk1 L1534). Case study is a flag, not a kind (FRONTEND_CONTRACT §2.3). */
export const PORTFOLIO_KINDS = ['REEL', 'YOUTUBE', 'PHOTO', 'LINK'] as const;
export type PortfolioKind = (typeof PORTFOLIO_KINDS)[number];
export const PORTFOLIO_KIND_LABELS: Record<PortfolioKind, string> = { REEL: 'Reel', YOUTUBE: 'YouTube', PHOTO: 'Photo', LINK: 'Link' };

export const RATE_VISIBILITIES = ['PRIVATE', 'PUBLIC_RANGE'] as const;
export type RateVisibility = (typeof RATE_VISIBILITIES)[number];

/** Insight beacon kinds and referrer buckets (Q9 default: daily aggregate counts only, no visitor identifiers). */
export const INSIGHT_EVENT_KINDS = ['PROFILE_VIEW', 'PORTFOLIO_VIEW', 'SHARE', 'ENQUIRY_CLICK'] as const;
export type InsightEventKind = (typeof INSIGHT_EVENT_KINDS)[number];
export const REFERRER_BUCKETS = ['INSTAGRAM', 'WHATSAPP', 'YOUTUBE', 'SEARCH', 'GROVYN', 'DIRECT', 'OTHER'] as const;
export type ReferrerBucket = (typeof REFERRER_BUCKETS)[number];

/** Maps a Referer host to a bucket. Only the bucket is stored, never the URL. */
export function referrerBucket(referrer: string | null | undefined, ownHost?: string): ReferrerBucket {
  if (!referrer) return 'DIRECT';
  const m = /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/?#]*@)?([^/?#:]+)/i.exec(referrer.trim());
  if (!m?.[1]) return 'OTHER';
  const host = m[1].toLowerCase();
  const is = (...domains: string[]) => domains.some((d) => host === d || host.endsWith('.' + d));
  if (ownHost && is(ownHost.toLowerCase())) return 'GROVYN';
  if (is('grovyn.in')) return 'GROVYN';
  if (is('instagram.com')) return 'INSTAGRAM';
  if (is('whatsapp.com', 'wa.me')) return 'WHATSAPP';
  if (is('youtube.com', 'youtu.be')) return 'YOUTUBE';
  if (is('google.com', 'google.co.in', 'bing.com', 'duckduckgo.com', 'yahoo.com')) return 'SEARCH';
  return 'OTHER';
}

// ---------------------------------------------------------------------------------------------------------------
// Slugs. Public profile URLs are ASCII (`creator.grovyn.in/creators/<slug>`); Devanagari names are transliterated
// so a Hindi name still gets a readable link.

const DEV_CONSONANTS: Record<string, string> = {
  क: 'k', ख: 'kh', ग: 'g', घ: 'gh', ङ: 'n', च: 'ch', छ: 'chh', ज: 'j', झ: 'jh', ञ: 'n',
  ट: 't', ठ: 'th', ड: 'd', ढ: 'dh', ण: 'n', त: 't', थ: 'th', द: 'd', ध: 'dh', न: 'n',
  प: 'p', फ: 'ph', ब: 'b', भ: 'bh', म: 'm', य: 'y', र: 'r', ल: 'l', व: 'v', श: 'sh',
  ष: 'sh', स: 's', ह: 'h', ळ: 'l',
  // Precomposed nukta letters.
  क़: 'q', ख़: 'kh', ग़: 'g', ज़: 'z', ड़: 'r', ढ़: 'rh', फ़: 'f', य़: 'y',
};
const NUKTA_FORMS: Record<string, string> = { क: 'q', ख: 'kh', ग: 'g', ज: 'z', ड: 'r', ढ: 'rh', फ: 'f', य: 'y' };
const DEV_VOWELS: Record<string, string> = {
  अ: 'a', आ: 'aa', इ: 'i', ई: 'ee', उ: 'u', ऊ: 'oo', ऋ: 'ri', ए: 'e', ऐ: 'ai', ओ: 'o', औ: 'au', ऑ: 'o', ऍ: 'e',
};
const DEV_MATRAS: Record<string, string> = {
  'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e',
};
const VIRAMA = '्';
const NUKTA = '़';
const DEV_SIGNS: Record<string, string> = { 'ं': 'n', 'ँ': 'n', 'ः': 'h' };

/** Romanises Devanagari letters (a simple, readable scheme, not ISO 15919); other characters pass through. */
export function transliterateDevanagari(input: string): string {
  const chars = [...input.normalize('NFC')];
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i] as string;
    let consonant = DEV_CONSONANTS[c];
    if (consonant !== undefined) {
      if (chars[i + 1] === NUKTA) {
        consonant = NUKTA_FORMS[c] ?? consonant;
        i++;
      }
      out += consonant;
      const next = chars[i + 1];
      if (next !== undefined && DEV_MATRAS[next] !== undefined) {
        out += DEV_MATRAS[next];
        i++;
      } else if (next === VIRAMA) {
        i++;
      } else if (next !== undefined && (DEV_CONSONANTS[next] !== undefined || DEV_SIGNS[next] !== undefined)) {
        // Inherent vowel inside a word; dropped at the end of a word (schwa deletion).
        out += 'a';
      }
      continue;
    }
    const v = DEV_VOWELS[c] ?? DEV_SIGNS[c];
    if (v !== undefined) {
      out += v;
      continue;
    }
    const code = c.codePointAt(0) as number;
    if (code >= 0x0966 && code <= 0x096f) {
      out += String(code - 0x0966);
      continue;
    }
    if (c === '।' || c === '॥') {
      out += ' ';
      continue;
    }
    out += c;
  }
  return out;
}

export const SLUG_MAX = 50;
export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])$/;
/** Slugs that would collide with routes or mislead (BUILD_SPEC §3N routes, `/creators/shortlist`). */
export const RESERVED_SLUGS = new Set([
  'shortlist', 'new', 'edit', 'admin', 'api', 'app', 'apply', 'login', 'claim', 'grovyn', 'team', 'support',
  'help', 'search', 'settings', 'me', 'creators', 'sitemap', 'official', 'verified',
]);

/** A URL slug from a display name (Latin, accented Latin or Devanagari). Never empty: falls back to "creator". */
export function slugify(name: string): string {
  const latin = transliterateDevanagari(name)
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  let s = latin.slice(0, SLUG_MAX).replace(/-+$/g, '');
  if (s.length < 3) s = s ? `creator-${s}` : 'creator';
  if (RESERVED_SLUGS.has(s)) s = `${s}-creator`;
  return s;
}

/** The candidates tried in order when a slug is taken: base, base-2, base-3, … (truncated to fit SLUG_MAX). */
export function slugCandidate(base: string, attempt: number): string {
  if (attempt <= 1) return base;
  const suffix = `-${attempt}`;
  return base.slice(0, SLUG_MAX - suffix.length).replace(/-+$/g, '') + suffix;
}

export const isValidSlug = (s: string): boolean => SLUG_PATTERN.test(s) && !RESERVED_SLUGS.has(s);

// ---------------------------------------------------------------------------------------------------------------
// Publish checklist (§7 "Profile publish": display name, category, city, headline, ≥1 portfolio item or link,
// publication consent) and profile strength (WS `strength` L683, ADR-009.13).

export interface ProfileFacts {
  displayName: string | null;
  primaryCategory: boolean;
  city: string | null;
  headline: string | null;
  about: string | null;
  hasAvatar: boolean;
  portfolioCount: number;
  featuredCount: number;
  caseStudyCount: number;
  enabledLinkCount: number;
  activeServiceCount: number;
  audienceRowCount: number;
}

export const PUBLISH_REQUIREMENTS = ['displayName', 'category', 'city', 'headline', 'workOrLink'] as const;
export type PublishRequirement = (typeof PUBLISH_REQUIREMENTS)[number];
export const PUBLISH_REQUIREMENT_LABELS: Record<PublishRequirement, string> = {
  displayName: 'Add your display name',
  category: 'Choose your main category',
  city: 'Add your city or town',
  headline: 'Write a headline',
  workOrLink: 'Add one piece of work or one link',
};

const filled = (s: string | null) => !!s && s.trim().length > 0;

export function publishChecklist(f: ProfileFacts): { key: PublishRequirement; label: string; done: boolean }[] {
  const done: Record<PublishRequirement, boolean> = {
    displayName: filled(f.displayName),
    category: f.primaryCategory,
    city: filled(f.city),
    headline: filled(f.headline),
    workOrLink: f.portfolioCount > 0 || f.enabledLinkCount > 0,
  };
  return PUBLISH_REQUIREMENTS.map((key) => ({ key, label: PUBLISH_REQUIREMENT_LABELS[key], done: done[key] }));
}

export const STRENGTH_CHECKS = [
  'photo',
  'headline',
  'about',
  'featured',
  'service',
  'link',
  'caseStudy',
  'audience',
] as const;
export type StrengthCheck = (typeof STRENGTH_CHECKS)[number];
export const STRENGTH_LABELS: Record<StrengthCheck, string> = {
  photo: 'Profile photo',
  headline: 'Headline',
  about: 'About you (more than 40 characters)',
  featured: 'Feature 3 pieces of work',
  service: 'Add a service',
  link: 'Turn on a link',
  caseStudy: 'Add a case study',
  audience: 'Add audience figures',
};

/** 8 checks, percent = round(passed / 8 × 100). "Profile photo" is true only when an avatar exists (ADR-009.13). */
export function profileStrength(f: ProfileFacts): {
  percent: number;
  checks: { key: StrengthCheck; label: string; done: boolean }[];
} {
  const done: Record<StrengthCheck, boolean> = {
    photo: f.hasAvatar,
    headline: filled(f.headline),
    about: (f.about ?? '').trim().length > 40,
    featured: f.featuredCount >= 3,
    service: f.activeServiceCount > 0,
    link: f.enabledLinkCount > 0,
    caseStudy: f.caseStudyCount > 0,
    audience: f.audienceRowCount > 0,
  };
  const checks = STRENGTH_CHECKS.map((key) => ({ key, label: STRENGTH_LABELS[key], done: done[key] }));
  return { percent: Math.round((checks.filter((c) => c.done).length / checks.length) * 100), checks };
}

/** Parses the Audience textarea (WS au1): one "Label: value" per line, split at the first colon. Blank lines skipped. */
export function parseAudienceLines(text: string): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const i = line.indexOf(':');
    const label = (i < 0 ? line : line.slice(0, i)).trim();
    const value = (i < 0 ? '' : line.slice(i + 1)).trim();
    if (label) rows.push({ label, value });
  }
  return rows;
}

