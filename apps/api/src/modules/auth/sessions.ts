import { sql } from 'kysely';
import type { CookieOptions, Response } from 'express';
import type { Db } from '../../db/pool';
import type { SessionKind } from '../../db/schema';
import { randomToken, sha256 } from '../../lib/crypto';

// Server-side sessions (BUILD_SPEC §4 Auth): an opaque 32-byte token in an httpOnly cookie, stored as SHA-256.
// A new session is created on every login and privilege change (rotation). Idle and absolute timeouts come from
// config; last_seen_at and the idle deadline are refreshed at most every 5 minutes.

export const COOKIE = {
  CREATOR: 'grovyn_session',
  STAFF: 'grovyn_admin_session',
  CSRF: 'grovyn_csrf',
} as const;

export interface SessionPolicy {
  idleMinutes: number;
  maxMinutes: number;
}

export interface SessionConfig {
  secureCookies: boolean;
  creator: SessionPolicy;
  staff: SessionPolicy;
}

export interface ActiveSession {
  id: string;
  userId: string;
  kind: SessionKind;
  mfaVerifiedAt: Date | null;
  stepUpUntil: Date | null;
  expiresAt: Date;
}

const TOUCH_EVERY_MS = 5 * 60_000;

export function cookieOptions(cfg: SessionConfig, kind: SessionKind, maxAgeMs?: number): CookieOptions {
  return {
    httpOnly: true,
    secure: cfg.secureCookies,
    // The admin cookie is strict and only sent to admin endpoints (BUILD_SPEC §13 "stricter cookies").
    sameSite: kind === 'STAFF' ? 'strict' : 'lax',
    path: kind === 'STAFF' ? '/api/v1/admin' : '/',
    ...(maxAgeMs !== undefined ? { maxAge: maxAgeMs } : {}),
  };
}

export function createSessionStore(db: Db, cfg: SessionConfig) {
  const policy = (kind: SessionKind) => (kind === 'STAFF' ? cfg.staff : cfg.creator);

  return {
    policy,

    async create(
      userId: string,
      kind: SessionKind,
      meta: { ipHash: Buffer | null; userAgent: string | null; mfaVerified?: boolean },
      res: Response
    ): Promise<ActiveSession> {
      const p = policy(kind);
      const token = randomToken();
      const now = Date.now();
      const expiresAt = new Date(now + p.maxMinutes * 60_000);
      const idleExpiresAt = new Date(Math.min(now + p.idleMinutes * 60_000, expiresAt.getTime()));
      const row = await db
        .insertInto('sessions')
        .values({
          user_id: userId,
          kind,
          token_hash: sha256(token),
          idle_expires_at: idleExpiresAt,
          expires_at: expiresAt,
          ip_hash: meta.ipHash,
          user_agent: meta.userAgent?.slice(0, 300) ?? null,
          mfa_verified_at: kind === 'STAFF' && meta.mfaVerified ? new Date(now) : null,
        })
        .returning(['id', 'mfa_verified_at', 'step_up_until', 'expires_at'])
        .executeTakeFirstOrThrow();
      res.cookie(COOKIE[kind], token, cookieOptions(cfg, kind, p.maxMinutes * 60_000));
      return { id: row.id, userId, kind, mfaVerifiedAt: row.mfa_verified_at, stepUpUntil: row.step_up_until, expiresAt: row.expires_at };
    },

    /** The live session for a cookie value, or null (unknown, revoked, idle or past its absolute end). */
    async lookup(kind: SessionKind, token: string | undefined): Promise<ActiveSession | null> {
      if (!token || token.length > 100) return null;
      const row = await db
        .selectFrom('sessions')
        .select(['id', 'user_id', 'kind', 'mfa_verified_at', 'step_up_until', 'expires_at', 'idle_expires_at', 'last_seen_at'])
        .where('token_hash', '=', sha256(token))
        .where('kind', '=', kind)
        .where('revoked_at', 'is', null)
        .executeTakeFirst();
      const now = Date.now();
      if (!row || row.expires_at.getTime() <= now || row.idle_expires_at.getTime() <= now) return null;
      if (now - row.last_seen_at.getTime() > TOUCH_EVERY_MS) {
        const p = policy(kind);
        await sql`
          UPDATE sessions SET last_seen_at = now(),
                 idle_expires_at = LEAST(now() + make_interval(mins => ${p.idleMinutes}), expires_at)
          WHERE id = ${row.id}
        `.execute(db);
      }
      return {
        id: row.id,
        userId: row.user_id,
        kind: row.kind,
        mfaVerifiedAt: row.mfa_verified_at,
        stepUpUntil: row.step_up_until,
        expiresAt: row.expires_at,
      };
    },

    async revoke(sessionId: string, reason: string): Promise<void> {
      await db
        .updateTable('sessions')
        .set({ revoked_at: new Date(), revoke_reason: reason })
        .where('id', '=', sessionId)
        .where('revoked_at', 'is', null)
        .execute();
    },

    /** Revokes every live session of a user (optionally of one kind, optionally keeping one). Returns the count. */
    async revokeAll(userId: string, reason: string, opts: { kind?: SessionKind; exceptId?: string } = {}): Promise<number> {
      let q = db
        .updateTable('sessions')
        .set({ revoked_at: new Date(), revoke_reason: reason })
        .where('user_id', '=', userId)
        .where('revoked_at', 'is', null);
      if (opts.kind) q = q.where('kind', '=', opts.kind);
      if (opts.exceptId) q = q.where('id', '<>', opts.exceptId);
      const r = await q.executeTakeFirst();
      return Number(r.numUpdatedRows);
    },

    clearCookie(res: Response, kind: SessionKind): void {
      res.clearCookie(COOKIE[kind], cookieOptions(cfg, kind));
    },
  };
}
export type SessionStore = ReturnType<typeof createSessionStore>;
