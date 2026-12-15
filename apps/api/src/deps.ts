import type { SecurityConfig } from './config';
import type { Db } from './db/pool';
import type { Captcha } from './lib/captcha';
import type { KeyRing } from './lib/crypto';
import type { RateLimiter } from './lib/rate-limit';
import type { PasswordPolicy } from './modules/auth/passwords';
import type { EmailContext } from './modules/email/queue';

/** What services need besides their own repos. Built once per process (server.ts, worker.ts, CLIs, tests). */
export interface ServiceDeps {
  db: Db;
  ring: KeyRing;
  hashKey: string;
  email: EmailContext;
  limiter: RateLimiter;
  passwords: PasswordPolicy;
  appOrigin: string;
  adminOrigin: string;
  supportEmail: string;
  /** Turnstile check for the public forms; a no-op when no secret is configured. */
  captcha: Captcha;
}

export const keyRingOf = (c: Pick<SecurityConfig, 'ENCRYPTION_KEYS' | 'ENCRYPTION_ACTIVE_KEY_ID'>): KeyRing => ({
  keys: c.ENCRYPTION_KEYS,
  activeId: c.ENCRYPTION_ACTIVE_KEY_ID,
});

/** Builds a link into the web or admin app; tokens go in the query string of the page URL only. */
export const linkTo = (origin: string, path: string, params: Record<string, string>): string => {
  const u = new URL(path, origin);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
};
