import { hasPermission, STAFF_ROLES, type StaffRole } from '@grovyn/contracts';
import type { Request, Response } from 'express';
import { ZodError } from 'zod';
import type { Db } from '../db/pool';
import { pseudonym } from '../lib/crypto';
import { AppError, validationError } from '../lib/errors';
import type { CreatorAuth, RequestContext, RouteSpec, StaffAuth } from '../lib/routes';
import { COOKIE, type SessionStore } from '../modules/auth/sessions';

// Builds the typed context for a route: authentication and authorisation from the route spec (all checks are
// server-side), then query and body validation.

export interface AuthResolver {
  creator(req: Request): Promise<CreatorAuth | null>;
  staff(req: Request): Promise<StaffAuth | null>;
}

export function createAuthResolver(db: Db, sessions: SessionStore): AuthResolver {
  return {
    async creator(req) {
      const s = await sessions.lookup('CREATOR', cookie(req, COOKIE.CREATOR));
      if (!s) return null;
      const u = await db.selectFrom('users').select(['email', 'timezone', 'status']).where('id', '=', s.userId).executeTakeFirst();
      if (!u) return null;
      // An account waiting for deletion can still sign in, to cancel the request (ADR-017); it is hidden publicly.
      if (u.status !== 'ACTIVE' && u.status !== 'DELETION_PENDING') {
        await sessions.revoke(s.id, `user ${u.status.toLowerCase()}`);
        if (u.status === 'SUSPENDED') throw new AppError('ACCOUNT_SUSPENDED');
        return null;
      }
      return { userId: s.userId, sessionId: s.id, email: u.email, timezone: u.timezone };
    },
    async staff(req) {
      const s = await sessions.lookup('STAFF', cookie(req, COOKIE.STAFF));
      if (!s) return null;
      const m = await db
        .selectFrom('staff_members as m')
        .innerJoin('users as u', 'u.id', 'm.user_id')
        .select(['m.name', 'm.roles', 'm.status', 'm.mfa_enabled_at', 'u.email', 'u.status as user_status'])
        .where('m.user_id', '=', s.userId)
        .executeTakeFirst();
      if (!m || m.status === 'SUSPENDED' || m.user_status !== 'ACTIVE') {
        await sessions.revoke(s.id, 'staff not active');
        return null;
      }
      return {
        userId: s.userId,
        sessionId: s.id,
        name: m.name,
        email: m.email,
        roles: m.roles.filter((r): r is StaffRole => (STAFF_ROLES as readonly string[]).includes(r)),
        mfaEnabled: m.mfa_enabled_at !== null,
        mfaVerified: s.mfaVerifiedAt !== null,
        stepUpUntil: s.stepUpUntil,
      };
    },
  };
}

const cookie = (req: Request, name: string): string | undefined => (req.cookies as Record<string, string> | undefined)?.[name];

const IDEMPOTENCY_KEY = /^[A-Za-z0-9-]{8,100}$/;

export async function buildContext(
  r: RouteSpec,
  req: Request,
  res: Response,
  deps: { auth: AuthResolver; hashKey: string }
): Promise<RequestContext<unknown, unknown>> {
  let creator: CreatorAuth | null = null;
  let staff: StaffAuth | null = null;
  if (r.auth === 'creator' || (r.auth === 'public' && cookie(req, COOKIE.CREATOR))) {
    creator = await deps.auth.creator(req);
    if (r.auth === 'creator' && !creator) throw new AppError('UNAUTHENTICATED');
  }
  if (r.auth === 'staff' || r.auth === 'staffPending') {
    staff = await deps.auth.staff(req);
    if (!staff) throw new AppError('UNAUTHENTICATED');
    if (r.auth === 'staff') {
      if (!staff.mfaEnabled) throw new AppError('MFA_SETUP_REQUIRED');
      if (!staff.mfaVerified) throw new AppError('MFA_REQUIRED');
      if (r.permission && !hasPermission(staff.roles, r.permission)) throw new AppError('FORBIDDEN');
      if (r.stepUp && !(staff.stepUpUntil && staff.stepUpUntil.getTime() > Date.now())) throw new AppError('STEP_UP_REQUIRED');
    }
  }

  let idempotencyKey: string | null = null;
  const rawKey = req.headers['idempotency-key'];
  if (typeof rawKey === 'string') {
    if (!IDEMPOTENCY_KEY.test(rawKey))
      throw new AppError('VALIDATION_FAILED', { fields: { 'Idempotency-Key': 'Use 8–100 letters, digits or dashes.' } });
    idempotencyKey = rawKey;
  }

  let query: unknown = undefined;
  let body: unknown = undefined;
  try {
    if (r.query) query = r.query.parse(req.query);
    if (r.body) body = r.body.parse(req.body ?? {});
  } catch (e) {
    if (e instanceof ZodError) throw validationError(e);
    throw e;
  }
  if (r.idempotencyKey === 'required' && !idempotencyKey && !(body && typeof body === 'object' && 'submissionId' in body))
    throw new AppError('VALIDATION_FAILED', { fields: { 'Idempotency-Key': 'This request needs an Idempotency-Key header.' } });

  const ip = req.ip ?? '';
  return {
    req,
    res,
    body,
    query,
    params: req.params as Record<string, string>,
    requestId: String(req.id),
    ip,
    ipHash: ip ? pseudonym(deps.hashKey, 'ip', ip) : null,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 300) : null,
    creator,
    staff,
    idempotencyKey,
  };
}
