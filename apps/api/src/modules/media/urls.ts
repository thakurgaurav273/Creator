import { createHmac } from 'node:crypto';
import { safeEqual } from '../../lib/crypto';

// URLs for image variants. Public URLs work only while the image is part of a PUBLISHED profile (checked on every
// request). Signed URLs let the owner (and staff reviewing a profile) see images that are not public yet; they
// carry an expiry and an HMAC, and no session or token.

export const MEDIA_VARIANTS = ['small', 'large'] as const;
export type MediaVariantName = (typeof MEDIA_VARIANTS)[number];
export const SIGNED_URL_TTL_SECONDS = 3600;

export interface MediaLinks {
  publicUrl(id: string, variant: MediaVariantName): string;
  signed(id: string, variant: MediaVariantName): string;
  /** True when exp/sig are a valid, unexpired signature for this id and variant. */
  verify(id: string, variant: string, exp: string | undefined, sig: string | undefined, nowMs?: number): boolean;
}

export function mediaLinks(origin: string, hashKey: string, now: () => number = Date.now): MediaLinks {
  const mac = (id: string, variant: string, exp: string) =>
    createHmac('sha256', Buffer.from(hashKey, 'base64')).update(`media:${id}:${variant}:${exp}`).digest('base64url');
  const base = (id: string, variant: string) => `${origin}/api/v1/media/${id}/${variant}`;
  return {
    publicUrl: base,
    signed(id, variant) {
      // Rounded to the hour so the URL (and the browser cache) stays the same for a while.
      const exp = String(Math.ceil(now() / 1000 / SIGNED_URL_TTL_SECONDS) * SIGNED_URL_TTL_SECONDS + SIGNED_URL_TTL_SECONDS);
      return `${base(id, variant)}?exp=${exp}&sig=${mac(id, variant, exp)}`;
    },
    verify(id, variant, exp, sig, nowMs = now()) {
      if (!exp || !sig || !/^\d{9,12}$/.test(exp)) return false;
      if (Number(exp) * 1000 < nowMs) return false;
      return safeEqual(mac(id, variant, exp), sig);
    },
  };
}
