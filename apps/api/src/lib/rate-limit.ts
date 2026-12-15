import { sql } from 'kysely';
import type { Db } from '../db/pool';
import { AppError } from './errors';

// Fixed-window rate limits on Postgres (BUILD_SPEC §4: no Redis at launch, behind an interface).
// Keys never contain raw IPs or emails: callers pass pseudonyms (lib/crypto pseudonym()).

export interface RateLimitRule {
  /** e.g. "login:ip". The subject (hashed IP, email, session) is appended by the caller. */
  name: string;
  limit: number;
  windowSeconds: number;
}

export interface RateLimiter {
  /** Counts one attempt. Throws 429 RATE_LIMITED with Retry-After when the limit is exceeded. */
  hit(rule: RateLimitRule, subject: string): Promise<void>;
  /** Counts one attempt without throwing; returns whether it was within the limit. */
  record(rule: RateLimitRule, subject: string): Promise<{ allowed: boolean; retryAfterSeconds: number }>;
  /** Throws 429 if the current window is already over the limit, without counting. */
  check(rule: RateLimitRule, subject: string): Promise<void>;
  /** Clears the counter, e.g. failed logins after a successful one. */
  reset(rule: RateLimitRule, subject: string): Promise<void>;
}

const windowStart = (now: Date, seconds: number) => new Date(Math.floor(now.getTime() / (seconds * 1000)) * seconds * 1000);
const retryAfter = (now: Date, start: Date, seconds: number) =>
  Math.max(1, Math.ceil((start.getTime() + seconds * 1000 - now.getTime()) / 1000));
const limited = (retryAfterSeconds: number) =>
  new AppError('RATE_LIMITED', { headers: { 'Retry-After': String(retryAfterSeconds) }, details: { retryAfterSeconds } });

export function createRateLimiter(db: Db, now: () => Date = () => new Date()): RateLimiter {
  const key = (rule: RateLimitRule, subject: string) => `${rule.name}:${subject}`;
  const record: RateLimiter['record'] = async (rule, subject) => {
    const t = now();
    const start = windowStart(t, rule.windowSeconds);
    const r = await sql<{ count: number }>`
      INSERT INTO rate_limit_buckets (key, window_start, count) VALUES (${key(rule, subject)}, ${start}, 1)
      ON CONFLICT (key, window_start) DO UPDATE SET count = rate_limit_buckets.count + 1
      RETURNING count
    `.execute(db);
    const count = r.rows[0]?.count ?? 1;
    return { allowed: count <= rule.limit, retryAfterSeconds: retryAfter(t, start, rule.windowSeconds) };
  };
  return {
    record,
    async hit(rule, subject) {
      const r = await record(rule, subject);
      if (!r.allowed) throw limited(r.retryAfterSeconds);
    },
    async check(rule, subject) {
      const t = now();
      const start = windowStart(t, rule.windowSeconds);
      const row = await db
        .selectFrom('rate_limit_buckets')
        .select('count')
        .where('key', '=', key(rule, subject))
        .where('window_start', '=', start)
        .executeTakeFirst();
      if (row && row.count >= rule.limit) throw limited(retryAfter(t, start, rule.windowSeconds));
    },
    async reset(rule, subject) {
      await db.deleteFrom('rate_limit_buckets').where('key', '=', key(rule, subject)).execute();
    },
  };
}

/** Limits used by P2 (configurable later; values are placeholders to tune from load tests). */
export const LIMITS = {
  // A workshop or college network can send many genuine applications; the per-email limit does the rest.
  applySubmitIp: { name: 'apply:ip', limit: 30, windowSeconds: 3600 },
  applySubmitEmail: { name: 'apply:email', limit: 5, windowSeconds: 3600 },
  applyConfirmIp: { name: 'apply-confirm:ip', limit: 30, windowSeconds: 3600 },
  statusLinkIp: { name: 'status-link:ip', limit: 10, windowSeconds: 3600 },
  statusLinkEmail: { name: 'status-link:email', limit: 3, windowSeconds: 3600 },
  statusReadIp: { name: 'status-read:ip', limit: 60, windowSeconds: 3600 },
  loginIp: { name: 'login:ip', limit: 30, windowSeconds: 900 },
  /** Failed logins per account (also counted for emails with no account, so the limit reveals nothing). */
  loginFailuresEmail: { name: 'login-fail:email', limit: 5, windowSeconds: 900 },
  claimIp: { name: 'claim:ip', limit: 20, windowSeconds: 3600 },
  forgotIp: { name: 'forgot:ip', limit: 10, windowSeconds: 3600 },
  forgotEmail: { name: 'forgot:email', limit: 3, windowSeconds: 3600 },
  resetIp: { name: 'reset:ip', limit: 20, windowSeconds: 3600 },
  emailChangeUser: { name: 'email-change:user', limit: 5, windowSeconds: 3600 },
  staffLoginIp: { name: 'staff-login:ip', limit: 20, windowSeconds: 900 },
  staffLoginFailuresEmail: { name: 'staff-login-fail:email', limit: 5, windowSeconds: 900 },
  /** Wrong second-factor codes per staff member. */
  mfaFailuresUser: { name: 'mfa-fail:user', limit: 5, windowSeconds: 900 },
  resendConfirmation: { name: 'resend-confirm:application', limit: 5, windowSeconds: 3600 },
  /** Public page-view events per IP. */
  insightsIp: { name: 'insights:ip', limit: 300, windowSeconds: 3600 },
  /** One counted event per visitor, profile and kind per 30-minute window (ADR-013). */
  insightDedupe: { name: 'insight-dedupe', limit: 1, windowSeconds: 1800 },
  /** Upload slots a creator can ask for. */
  uploadsUser: { name: 'uploads:user', limit: 60, windowSeconds: 3600 },
  /** Media kit share links per creator (each one replaces the last). */
  kitShareUser: { name: 'kit-share:user', limit: 10, windowSeconds: 3600 },
  /** Public media kit reads per IP (token guessing). */
  kitReadIp: { name: 'kit-read:ip', limit: 120, windowSeconds: 3600 },
  /** Public reports per IP and per signed-in user (P6). */
  reportIp: { name: 'report:ip', limit: 10, windowSeconds: 3600 },
  reportUser: { name: 'report:user', limit: 20, windowSeconds: 3600 },
  /** Directory suggestions per IP (one per keystroke after debounce). */
  suggestIp: { name: 'suggest:ip', limit: 600, windowSeconds: 3600 },
  /** Brand enquiry form (P7): per network and per email. */
  enquiryIp: { name: 'enquiry:ip', limit: 20, windowSeconds: 3600 },
  enquiryEmail: { name: 'enquiry:email', limit: 5, windowSeconds: 3600 },
  /** Data exports are heavy: three a day per account. */
  exportUser: { name: 'export:user', limit: 3, windowSeconds: 86_400 },
  feedbackUser: { name: 'feedback:user', limit: 20, windowSeconds: 3600 },
  /** Staff "Send test to me". */
  emailTestUser: { name: 'email-test:user', limit: 10, windowSeconds: 3600 },
} as const satisfies Record<string, RateLimitRule>;
