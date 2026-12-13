import { hasPermission, PERMISSIONS, STAFF_ROLES, type Permission, type StaffMe, type StaffRole } from '@grovyn/contracts';
import type { Response } from 'express';
import { sql } from 'kysely';
import { generateSecret, generateURI, verify } from 'otplib';
import type { ServiceDeps } from '../../deps';
import { audit } from '../../lib/audit';
import { decrypt, encrypt, pseudonym } from '../../lib/crypto';
import { AppError, fieldError } from '../../lib/errors';
import { LIMITS } from '../../lib/rate-limit';
import type { StaffAuth } from '../../lib/routes';
import { consumeToken, issueToken } from '../../lib/tokens';
import { queueEmail } from '../email/queue';
import { assertAcceptablePassword, hashPassword, verifyPassword } from '../auth/passwords';
import type { SessionStore } from '../auth/sessions';

// Staff console access (BUILD_SPEC §3O: role + TOTP MFA; D7 first admin by CLI; ADR-009.8 step-up).
// Staff sign in with a password, then a 6-digit TOTP code. Until the code is accepted the session can only reach
// the MFA endpoints. A code is accepted once (the last time step is stored). Step-up (password + code) elevates
// the session for 5 minutes for exports, pauses, suspensions and invitations.

export const STEP_UP_MINUTES = 5;
const ISSUER = 'Grovyn console';
/** Accept the previous and next 30-second window for clock drift. */
const TOLERANCE_S = 30;

export interface Meta {
  ipHash: Buffer | null;
  userAgent: string | null;
  requestId: string;
}

const rolesOf = (roles: string[]): StaffRole[] => roles.filter((r): r is StaffRole => (STAFF_ROLES as readonly string[]).includes(r));

/** `totpNow` (ms) lets tests move the clock across 30-second code windows; production uses Date.now. */
export function createStaffService(d: ServiceDeps, sessions: SessionStore, opts: { totpNow?: () => number } = {}) {
  const totpNow = opts.totpNow ?? Date.now;
  const { db, limiter } = d;
  const emailKey = (email: string) => pseudonym(d.hashKey, 'email', email).toString('hex');

  async function loginEvent(e: { userId: string | null; email: string; success: boolean; step: 'PASSWORD' | 'MFA' | 'INVITE'; reason?: string; meta: Meta }) {
    await db
      .insertInto('staff_login_events')
      .values({
        user_id: e.userId,
        email_hash: pseudonym(d.hashKey, 'email', e.email),
        success: e.success,
        step: e.step,
        reason: e.reason ?? null,
        ip_hash: e.meta.ipHash,
        user_agent: e.meta.userAgent,
      })
      .execute();
  }

  /** Checks a TOTP code against the stored secret; rejects reuse of an accepted time step. */
  async function checkCode(userId: string, code: string, which: 'active' | 'pending'): Promise<boolean> {
    const m = await db
      .selectFrom('staff_members')
      .select(['totp_secret_encrypted', 'totp_pending_secret_encrypted', 'totp_last_step'])
      .where('user_id', '=', userId)
      .executeTakeFirstOrThrow();
    const enc = which === 'active' ? m.totp_secret_encrypted : m.totp_pending_secret_encrypted;
    if (!enc) return false;
    const r = await verify({
      secret: decrypt(d.ring, enc),
      token: code,
      epoch: Math.floor(totpNow() / 1000),
      epochTolerance: TOLERANCE_S,
      ...(m.totp_last_step !== null ? { afterTimeStep: Number(m.totp_last_step) } : {}),
    });
    if (!r.valid || !('timeStep' in r) || typeof r.timeStep !== 'number') return false;
    const step = r.timeStep;
    // Record the step atomically: a parallel request with the same code loses here.
    const upd = await sql`
      UPDATE staff_members SET totp_last_step = ${step}
      WHERE user_id = ${userId} AND (totp_last_step IS NULL OR totp_last_step < ${step})
    `.execute(db);
    return Number(upd.numAffectedRows ?? 0) === 1;
  }

  async function mfaFailure(userId: string, email: string, meta: Meta): Promise<never> {
    await limiter.record(LIMITS.mfaFailuresUser, userId);
    await loginEvent({ userId, email, success: false, step: 'MFA', reason: 'wrong code', meta });
    throw new AppError('INVALID_MFA_CODE');
  }

  async function me(s: StaffAuth): Promise<StaffMe> {
    const session = await db.selectFrom('sessions').select('step_up_until').where('id', '=', s.sessionId).executeTakeFirst();
    const stepUp = session?.step_up_until && session.step_up_until.getTime() > Date.now() ? session.step_up_until : null;
    return {
      id: s.userId,
      name: s.name,
      email: s.email,
      roles: s.roles,
      permissions: (Object.keys(PERMISSIONS) as Permission[]).filter((p) => hasPermission(s.roles, p)),
      mfaEnabled: s.mfaEnabled,
      stepUpUntil: stepUp?.toISOString() ?? null,
      idleTimeoutMinutes: sessions.policy('STAFF').idleMinutes,
    };
  }

  /** Re-reads the staff member after a change to the session (MFA done). */
  async function freshAuth(userId: string, sessionId: string): Promise<StaffAuth> {
    const m = await db
      .selectFrom('staff_members as m')
      .innerJoin('users as u', 'u.id', 'm.user_id')
      .select(['m.name', 'm.roles', 'm.mfa_enabled_at', 'u.email'])
      .where('m.user_id', '=', userId)
      .executeTakeFirstOrThrow();
    return {
      userId,
      sessionId,
      name: m.name,
      email: m.email,
      roles: rolesOf(m.roles),
      mfaEnabled: m.mfa_enabled_at !== null,
      mfaVerified: true,
      stepUpUntil: null,
    };
  }

  return {
    me,

    /**
     * Creates a staff invitation: a user without a password, a staff_members row (INVITED) and a 24 h STAFF_INVITE
     * link, emailed to them. Returns the link too, for the bootstrap CLI when email is not set up yet.
     */
    async invite(input: { email: string; name: string; roles: StaffRole[]; invitedBy: string | null }): Promise<{ acceptUrl: string; userId: string }> {
      return db.transaction().execute(async (trx) => {
        const existing = await trx.selectFrom('users').select('id').where('email', '=', input.email).executeTakeFirst();
        if (existing && (await trx.selectFrom('staff_members').select('user_id').where('user_id', '=', existing.id).executeTakeFirst()))
          throw new AppError('ACCOUNT_EXISTS', { message: 'This person is already on the team.' });
        const userId =
          existing?.id ??
          (await trx.insertInto('users').values({ email: input.email }).returning('id').executeTakeFirstOrThrow()).id;
        await trx.insertInto('staff_members').values({ user_id: userId, name: input.name, roles: input.roles, invited_by: input.invitedBy }).execute();
        const { token } = await issueToken(trx, { purpose: 'STAFF_INVITE', email: input.email, userId });
        // The admin panel uses hash routes.
        const acceptUrl = `${d.adminOrigin}/#/accept-invite?token=${encodeURIComponent(token)}`;
        await queueEmail(trx, d.email, {
          template: 'staff_invite',
          to: input.email,
          vars: { name: input.name, acceptUrl },
          related: { type: 'staff', id: userId },
        });
        await audit(trx, {
          actorType: input.invitedBy ? 'STAFF' : 'SYSTEM',
          actorUserId: input.invitedBy,
          category: 'TEAM',
          action: 'team.invite',
          subjectType: 'staff',
          subjectId: userId,
          details: { roles: input.roles },
        });
        return { acceptUrl, userId };
      });
    },

    /** Sets the password from an invitation and starts a session that must set up the authenticator next. */
    async acceptInvite(input: { token: string; password: string }, meta: Meta, res: Response) {
      if (meta.ipHash) await limiter.hit(LIMITS.claimIp, meta.ipHash.toString('hex'));
      const userId = await db.transaction().execute(async (trx) => {
        const t = await consumeToken(trx, 'STAFF_INVITE', input.token);
        const u = await trx.selectFrom('users').select(['id', 'email']).where('id', '=', t.user_id as string).forUpdate().executeTakeFirst();
        const m = u && (await trx.selectFrom('staff_members').select('status').where('user_id', '=', u.id).executeTakeFirst());
        if (!u || !m || m.status !== 'INVITED') throw new AppError('TOKEN_INVALID');
        assertAcceptablePassword(d.passwords, input.password, u.email);
        const passwordHash = await hashPassword(input.password);
        await trx
          .updateTable('users')
          .set({ password_hash: passwordHash, password_changed_at: new Date(), email_verified_at: new Date() })
          .where('id', '=', u.id)
          .execute();
        return u.id;
      });
      const u = await db.selectFrom('users').select('email').where('id', '=', userId).executeTakeFirstOrThrow();
      await loginEvent({ userId, email: u.email, success: true, step: 'INVITE', meta });
      await sessions.create(userId, 'STAFF', meta, res);
      return { next: 'MFA_SETUP' as const };
    },

    async login(input: { email: string; password: string }, meta: Meta, res: Response) {
      if (meta.ipHash) await limiter.hit(LIMITS.staffLoginIp, meta.ipHash.toString('hex'));
      await limiter.check(LIMITS.staffLoginFailuresEmail, emailKey(input.email));
      const row = await db
        .selectFrom('users as u')
        .innerJoin('staff_members as m', 'm.user_id', 'u.id')
        .select(['u.id', 'u.password_hash', 'u.status as user_status', 'm.status', 'm.mfa_enabled_at'])
        .where('u.email', '=', input.email)
        .executeTakeFirst();
      const ok = await verifyPassword(row?.password_hash ?? null, input.password);
      if (!row || !ok || row.status === 'SUSPENDED' || row.user_status !== 'ACTIVE') {
        await limiter.record(LIMITS.staffLoginFailuresEmail, emailKey(input.email));
        await loginEvent({ userId: row?.id ?? null, email: input.email, success: false, step: 'PASSWORD', reason: 'invalid credentials', meta });
        throw new AppError('INVALID_CREDENTIALS');
      }
      await limiter.reset(LIMITS.staffLoginFailuresEmail, emailKey(input.email));
      await loginEvent({ userId: row.id, email: input.email, success: true, step: 'PASSWORD', meta });
      await sessions.create(row.id, 'STAFF', meta, res);
      return { next: row.mfa_enabled_at ? ('MFA' as const) : ('MFA_SETUP' as const) };
    },

    /** Starts authenticator setup: a new secret, stored encrypted as pending until a code proves it works. */
    async mfaSetup(s: StaffAuth) {
      if (s.mfaEnabled) throw new AppError('INVALID_TRANSITION', { message: 'The authenticator app is already set up.' });
      const secret = generateSecret();
      await db
        .updateTable('staff_members')
        .set({ totp_pending_secret_encrypted: encrypt(d.ring, secret) })
        .where('user_id', '=', s.userId)
        .execute();
      return { otpauthUrl: generateURI({ secret, label: s.email, issuer: ISSUER }), secret };
    },

    /** Confirms setup with a first code: MFA is on, the member is ACTIVE and the session is rotated and verified. */
    async mfaEnroll(s: StaffAuth, code: string, meta: Meta, res: Response) {
      if (s.mfaEnabled) throw new AppError('INVALID_TRANSITION', { message: 'The authenticator app is already set up.' });
      await limiter.check(LIMITS.mfaFailuresUser, s.userId);
      if (!(await checkCode(s.userId, code, 'pending'))) return mfaFailure(s.userId, s.email, meta);
      await db.transaction().execute(async (trx) => {
        await sql`
          UPDATE staff_members SET totp_secret_encrypted = totp_pending_secret_encrypted, totp_pending_secret_encrypted = NULL,
                 mfa_enabled_at = now(), status = 'ACTIVE'
          WHERE user_id = ${s.userId}
        `.execute(trx);
        await audit(trx, {
          actorType: 'STAFF',
          actorUserId: s.userId,
          category: 'TEAM',
          action: 'team.mfa_enabled',
          subjectType: 'staff',
          subjectId: s.userId,
          ipHash: meta.ipHash,
          requestId: meta.requestId,
        });
      });
      await limiter.reset(LIMITS.mfaFailuresUser, s.userId);
      await sessions.revoke(s.sessionId, 'rotated after mfa');
      const ns = await sessions.create(s.userId, 'STAFF', { ...meta, mfaVerified: true }, res);
      await loginEvent({ userId: s.userId, email: s.email, success: true, step: 'MFA', meta });
      return me(await freshAuth(s.userId, ns.id));
    },

    /** Second factor at sign-in. The session is rotated, so the password-only token stops working. */
    async mfaVerify(s: StaffAuth, code: string, meta: Meta, res: Response) {
      if (!s.mfaEnabled) throw new AppError('MFA_SETUP_REQUIRED');
      await limiter.check(LIMITS.mfaFailuresUser, s.userId);
      if (!(await checkCode(s.userId, code, 'active'))) return mfaFailure(s.userId, s.email, meta);
      await limiter.reset(LIMITS.mfaFailuresUser, s.userId);
      await sessions.revoke(s.sessionId, 'rotated after mfa');
      const ns = await sessions.create(s.userId, 'STAFF', { ...meta, mfaVerified: true }, res);
      await loginEvent({ userId: s.userId, email: s.email, success: true, step: 'MFA', meta });
      await audit(db, {
        actorType: 'STAFF',
        actorUserId: s.userId,
        category: 'AUTH',
        action: 'auth.staff_login',
        subjectType: 'staff',
        subjectId: s.userId,
        ipHash: meta.ipHash,
        requestId: meta.requestId,
      });
      return me(await freshAuth(s.userId, ns.id));
    },

    /** "Confirm it's you": password + a fresh code → elevated for STEP_UP_MINUTES. */
    async stepUp(s: StaffAuth, input: { password: string; code: string }, meta: Meta) {
      await limiter.check(LIMITS.mfaFailuresUser, s.userId);
      const u = await db.selectFrom('users').select('password_hash').where('id', '=', s.userId).executeTakeFirstOrThrow();
      if (!(await verifyPassword(u.password_hash, input.password))) {
        await limiter.record(LIMITS.mfaFailuresUser, s.userId);
        throw fieldError('password', 'Enter your password and a 6-digit code.');
      }
      if (!(await checkCode(s.userId, input.code, 'active'))) return mfaFailure(s.userId, s.email, meta);
      const until = new Date(Date.now() + STEP_UP_MINUTES * 60_000);
      await db.updateTable('sessions').set({ step_up_until: until }).where('id', '=', s.sessionId).execute();
      await audit(db, {
        actorType: 'STAFF',
        actorUserId: s.userId,
        category: 'AUTH',
        action: 'auth.step_up',
        subjectType: 'staff',
        subjectId: s.userId,
        ipHash: meta.ipHash,
        requestId: meta.requestId,
      });
      return { stepUpUntil: until.toISOString() };
    },

    async logout(s: StaffAuth, res: Response) {
      await sessions.revoke(s.sessionId, 'logout');
      sessions.clearCookie(res, 'STAFF');
    },
  };
}
export type StaffService = ReturnType<typeof createStaffService>;
