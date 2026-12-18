// Small helpers that turn server values into what the workspace shows. They only format: every number, total and
// state comes from the API (ADR-010.5, P8a). Money is paise on the wire and whole rupees on screen.
import { inr } from '@grovyn/contracts';
import { client, keys, useApi } from '../../api';

/** Paise → "₹12,500". Null → "–" (not known), never ₹0. */
export const money = (paise: number | null | undefined): string => (paise == null ? '–' : inr(paise / 100));
/** Paise → whole rupees for an input field. */
export const rupeesOf = (paise: number | null | undefined): string =>
  paise == null ? '' : String(Math.round(paise / 100));
/** A rupee amount typed by the creator → paise, or null when empty or not a number. */
export function paiseOf(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/[₹,\s]/g, '');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}
/** 'YYYY-MM-DD' (a DATE column) → a local Date at 09:00, so it never shifts a day across time zones. */
export const day = (v: string | null | undefined): Date | null => (v ? new Date(v.slice(0, 10) + 'T09:00:00') : null);
/** ISO timestamp → Date. */
export const at = (v: string | null | undefined): Date | null => (v ? new Date(v) : null);
/** Text input → null when blank. */
export const orNull = (v: string | null | undefined): string | null => {
  const t = (v ?? '').trim();
  return t ? t : null;
};
export const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '·';

/** Reference lists (categories, formats, platforms, places). They change rarely: fetched once per visit. */
export function useReference() {
  return useApi(keys.of('getPublicReference'), () => client.getPublicReference({}), {
    staleTime: Infinity,
    gcTime: Infinity,
  });
}
/** Labels for reference slugs, falling back to the slug itself while the lists load. */
export function useLabels() {
  const ref = useReference().data;
  const find = (list: { slug: string; label: string }[] | undefined, slug: string | null | undefined) =>
    slug ? (list?.find((o) => o.slug === slug)?.label ?? slug) : '';
  return {
    ready: !!ref,
    ref,
    category: (s: string | null | undefined) => find(ref?.categories, s),
    subcategory: (s: string) =>
      find(
        ref?.categories.flatMap((c) => c.subcategories),
        s
      ),
    format: (s: string) => find(ref?.formats, s),
    collabType: (s: string) => find(ref?.collabTypes, s),
    platform: (s: string | null | undefined) =>
      s
        ? ((ref?.contentPlatforms.find((o) => o.slug === s) ?? ref?.socialPlatforms.find((o) => o.slug === s))?.label ??
          s)
        : '',
    industry: (s: string | null | undefined) => find(ref?.industries, s),
    language: (code: string) => ref?.languages.find((l) => l.code === code)?.label ?? code,
  };
}

/** Whole days from today (local) to a DATE value: negative when past, 0 today, null when there is no date. */
export function daysUntil(v: string | null | undefined, now: Date): number | null {
  const d = day(v);
  if (!d) return null;
  const t = new Date(now);
  t.setHours(9, 0, 0, 0);
  return Math.round((d.getTime() - t.getTime()) / 864e5);
}

/** Reads every page of a cursor list (a creator's own records: small). Stops after 50 pages. */
export async function allPages<T>(
  get: (cursor: string | undefined) => Promise<{ items: T[]; nextCursor: string | null }>
): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 50; i++) {
    const p = await get(cursor);
    out.push(...p.items);
    if (!p.nextCursor) break;
    cursor = p.nextCursor;
  }
  return out;
}
