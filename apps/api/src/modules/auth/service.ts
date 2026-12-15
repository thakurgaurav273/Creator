import type { MeResponse } from '@grovyn/contracts';
import { canTransition } from '@grovyn/contracts';
import type { Response } from 'express';
import { linkTo, type ServiceDeps } from '../../deps';
import { audit } from '../../lib/audit';
import { maskEmail, pseudonym } from '../../lib/crypto';
import { AppError } from '../../lib/errors';
import { LIMITS } from '../../lib/rate-limit';
import type { CreatorAuth } from '../../lib/routes';
import { consumeToken, issueToken } from '../../lib/tokens';
import type { AdmissionService } from '../admission/service';
import { applicationsRepo } from '../applications/repo';
import { queueEmail } from '../email/queue';
import { createProfileForApplication } from '../profiles/service';
import { assertAcceptablePassword, hashPassword, verifyPassword } from './passwords';
import type { SessionStore } from './sessions';

// Creator accounts (BUILD_SPEC §3A): claim after approval, login, logout, logout everywhere, password reset and
// change, email change with re-confirmation. Login errors are generic; lockout counts failures per email (also
// for emails with no account) and per network, so neither reveals whether an account exists.

export interface Meta {
  ipHash: Buffer | null;
  userAgent: string | null;
  requestId: string;
}

const PATH = { reset: '/reset-password', confirmEmail: '/confirm-email' } as const;

export function createAuthService(d: ServiceDeps, sessions: SessionStore, admission: AdmissionService) {
  const { db, limiter } = d;
  const emailKey = (email: string) => pseudonym(d.hashKey, 'email', email).toString('hex');
  const sessionUser = (u: { id: string; email: string; email_verified_at: Date | null; timezone: string }) => ({
    id: u.id,
    email: u.email,
    emailConfirmed: u.email_verified_at !== null,
    timezone: u.timezone,
  });
  const idle = () => sessions.policy('CREATOR').idleMinutes;

  return {
    /** Creates the account for an approved application and signs the creator in. */
    async claim(input: { token: string; password: string }, meta: Meta, res: Response) {
      if (meta.ipHash) await limiter.hit(LIMITS.claimIp, meta.ipHash.toString('hex'));
      const user = await db.transaction().execute(async (trx) => {
        const t = await consumeToken(trx, 'CLAIM', input.token);
        const repo = applicationsRepo(trx);
        const app = await repo.lockById(t.application_id as string);
        if (!app || !canTransition(app.state, 'CLAIM', 'ACTIVATED')) throw new AppError('TOKEN_INVALID');
        assertAcceptablePassword(d.passwords, input.password, app.email);
        if (await trx.selectFrom('users').select('id').where('email', '=', app.email).executeTakeFirst())
          throw new AppError('ACCOUNT_EXISTS');
        const now = new Date();
        const u = await trx
          .insertInto('users')
          .values({
            email: app.email,
            password_hash: await hashPassword(input.password),
            // Opening the claim link proves the applicant controls this inbox.
            email_verified_at: now,
            password_changed_at: now,
            last_login_at: now,
          })
          .returning(['id', 'email', 'email_verified_at', 'timezone'])
          .executeTakeFirstOrThrow();
        await trx
          .updateTable('applications')
          .set((eb) => ({ state: 'ACTIVATED', user_id: u.id, activated_at: now, version: eb('version', '+', 1) }))
          .where('id', '=', app.id)
          .execute();
        await trx.updateTable('consents').set({ user_id: u.id }).where('application_id', '=', app.id).execute();
        // The creator profile starts as a private DRAFT from what the applicant told us (BUILD_SPEC §3K).
        const phone = await trx.selectFrom('applications').select('phone_encrypted').where('id', '=', app.id).executeTakeFirstOrThrow();
        await createProfileForApplication(trx, { ...app, phone_encrypted: phone.phone_encrypted }, u.id);
        await admission.completeSlot(trx, app.id);
        await repo.event({ applicationId: app.id, action: 'CLAIM', from: app.state, to: 'ACTIVATED', actorType: 'APPLICANT', actorUserId: u.id });
        await audit(trx, {
          actorType: 'CREATOR',
          actorUserId: u.id,
          category: 'AUTH',
          action: 'auth.claim',
          subjectType: 'user',
          subjectId: u.id,
          details: { reference: app.reference },
          ipHash: meta.ipHash,
          requestId: meta.requestId,
        });
        return u;
      });
      await sessions.create(user.id, 'CREATOR', meta, res);
      return { authenticated: true, user: sessionUser(user), idleTimeoutMinutes: idle() };
    },

    async login(input: { email: string; password: string }, meta: Meta, res: Response) {
      if (meta.ipHash) await limiter.hit(LIMITS.loginIp, meta.ipHash.toString('hex'));
      await limiter.check(LIMITS.loginFailuresEmail, emailKey(input.email));
      const u = await db
        .selectFrom('users')
        .select(['id', 'email', 'password_hash', 'email_verified_at', 'timezone', 'status'])
        .where('email', '=', input.email)
        .executeTakeFirst();
      // A creator account is a user with an activated application; staff-only users sign in on the console.
      const isCreator =
        !!u &&
        !!(await db.selectFrom('applications').select('id').where('user_id', '=', u.id).where('state', '=', 'ACTIVATED').executeTakeFirst());
      const ok = await verifyPassword(u && isCreator ? u.password_hash : null, input.password);
      if (!u || !isCreator || !ok) {
        await limiter.record(LIMITS.loginFailuresEmail, emailKey(input.email));
        throw new AppError('INVALID_CREDENTIALS');
      }
      if (u.status === 'SUSPENDED') throw new AppError('ACCOUNT_SUSPENDED');
      if (u.status !== 'ACTIVE' && u.status !== 'DELETION_PENDING') throw new AppError('INVALID_CREDENTIALS');
      await limiter.reset(LIMITS.loginFailuresEmail, emailKey(input.email));
      await db.updateTable('users').set({ last_login_at: new Date() }).where('id', '=', u.id).execute();
      await audit(db, {
        actorType: 'CREATOR',
        actorUserId: u.id,
        category: 'AUTH',
        action: 'auth.login',
        subjectType: 'user',
        subjectId: u.id,
        ipHash: meta.ipHash,
        requestId: meta.requestId,
      });
      await sessions.create(u.id, 'CREATOR', meta, res);
      return { authenticated: true, user: sessionUser(u), idleTimeoutMinutes: idle() };
    },

    async logout(auth: CreatorAuth, res: Response) {
      await sessions.revoke(auth.sessionId, 'logout');
      sessions.clearCookie(res, 'CREATOR');
    },

    async logoutAll(auth: CreatorAuth, meta: Meta, res: Response) {
      const n = await sessions.revokeAll(auth.userId, 'logout all', { kind: 'CREATOR' });
      sessions.clearCookie(res, 'CREATOR');
      await audit(db, {
        actorType: 'CREATOR',
        actorUserId: auth.userId,
        category: 'AUTH',
        action: 'auth.logout_all',
        subjectType: 'user',
        subjectId: auth.userId,
        details: { sessions: n },
        ipHash: meta.ipHash,
        requestId: meta.requestId,
      });
    },

    async session(auth: CreatorAuth | null) {
      if (!auth) return { authenticated: false, user: null, idleTimeoutMinutes: null };
      const u = await db
        .selectFrom('users')
        .select(['id', 'email', 'email_verified_at', 'timezone'])
        .where('id', '=', auth.userId)
        .executeTakeFirstOrThrow();
      return { authenticated: true, user: sessionUser(u), idleTimeoutMinutes: idle() };
    },

    async me(auth: CreatorAuth): Promise<MeResponse> {
      const u = await db
        .selectFrom('users')
        .select(['id', 'email', 'email_verified_at', 'timezone'])
        .where('id', '=', auth.userId)
        .executeTakeFirstOrThrow();
      const app = await db
        .selectFrom('applications')
        .select(['reference', 'state', 'submitted_at'])
        .where('user_id', '=', auth.userId)
        .orderBy('submitted_at', 'desc')
        .limit(1)
        .executeTakeFirst();
      const profile = await db.selectFrom('creators').select(['slug', 'profile_status']).where('user_id', '=', auth.userId).executeTakeFirst();
      return {
        user: sessionUser(u),
        application: app ? { reference: app.reference, state: app.state, submittedAt: app.submitted_at.toISOString() } : null,
        profile: profile ? { slug: profile.slug, status: profile.profile_status } : null,
        onboarding: { status: await admission.onboardingStatus() },
      };
    },

    /** Always the same answer, whether or not the email has an account. */
    async forgotPassword(email: string, meta: Meta) {
      if (meta.ipHash) await limiter.hit(LIMITS.forgotIp, meta.ipHash.toString('hex'));
      const perEmail = await limiter.record(LIMITS.forgotEmail, emailKey(email));
      if (!perEmail.allowed) return;
      await db.transaction().execute(async (trx) => {
        const u = await trx.selectFrom('users').select(['id', 'email', 'status', 'password_hash']).where('email', '=', email).executeTakeFirst();
        if (!u || u.status !== 'ACTIVE' || !u.password_hash) return;
        const { token } = await issueToken(trx, { purpose: 'PASSWORD_RESET', email: u.email, userId: u.id });
        await queueEmail(trx, d.email, {
          template: 'password_reset',
          to: u.email,
          vars: { resetUrl: linkTo(d.appOrigin, PATH.reset, { token }) },
          related: { type: 'user', id: u.id },
        });
      });
    },

    /** Sets a new password and signs out every session of the account (creator and staff). */
    async resetPassword(input: { token: string; password: string }, meta: Meta) {
      if (meta.ipHash) await limiter.hit(LIMITS.resetIp, meta.ipHash.toString('hex'));
      await db.transaction().execute(async (trx) => {
        const t = await consumeToken(trx, 'PASSWORD_RESET', input.token);
        const u = await trx.selectFrom('users').select(['id', 'email', 'status']).where('id', '=', t.user_id as string).forUpdate().executeTakeFirst();
        if (!u || u.status !== 'ACTIVE') throw new AppError('TOKEN_INVALID');
        assertAcceptablePassword(d.passwords, input.password, u.email);
        const passwordHash = await hashPassword(input.password);
        await trx
          .updateTable('users')
          .set((eb) => ({ password_hash: passwordHash, password_changed_at: new Date(), version: eb('version', '+', 1) }))
          .where('id', '=', u.id)
          .execute();
        await trx
          .updateTable('sessions')
          .set({ revoked_at: new Date(), revoke_reason: 'password reset' })
          .where('user_id', '=', u.id)
          .where('revoked_at', 'is', null)
          .execute();
        await audit(trx, {
          actorType: 'CREATOR',
          actorUserId: u.id,
          category: 'AUTH',
          action: 'auth.password_reset',
          subjectType: 'user',
          subjectId: u.id,
          ipHash: meta.ipHash,
          requestId: meta.requestId,
        });
      });
    },

    /** Changes the password, signs out other sessions and rotates this one. */
    async changePassword(auth: CreatorAuth, input: { currentPassword: string; newPassword: string }, meta: Meta, res: Response) {
      const u = await db.selectFrom('users').select(['id', 'email', 'password_hash']).where('id', '=', auth.userId).executeTakeFirstOrThrow();
      if (!(await verifyPassword(u.password_hash, input.currentPassword)))
        throw new AppError('VALIDATION_FAILED', { fields: { currentPassword: 'Your current password is not right.' } });
      assertAcceptablePassword(d.passwords, input.newPassword, u.email, 'newPassword');
      const passwordHash = await hashPassword(input.newPassword);
      await db
        .updateTable('users')
        .set((eb) => ({ password_hash: passwordHash, password_changed_at: new Date(), version: eb('version', '+', 1) }))
        .where('id', '=', u.id)
        .execute();
      await sessions.revokeAll(u.id, 'password changed');
      await audit(db, {
        actorType: 'CREATOR',
        actorUserId: u.id,
        category: 'AUTH',
        action: 'auth.password_change',
        subjectType: 'user',
        subjectId: u.id,
        ipHash: meta.ipHash,
        requestId: meta.requestId,
      });
      await sessions.create(u.id, 'CREATOR', meta, res);
      const fresh = await db.selectFrom('users').select(['id', 'email', 'email_verified_at', 'timezone']).where('id', '=', u.id).executeTakeFirstOrThrow();
      return { authenticated: true, user: sessionUser(fresh), idleTimeoutMinutes: idle() };
    },

    async requestEmailChange(auth: CreatorAuth, input: { newEmail: string; password: string }, meta: Meta) {
      await limiter.hit(LIMITS.emailChangeUser, auth.userId);
      const u = await db.selectFrom('users').select(['id', 'email', 'password_hash']).where('id', '=', auth.userId).executeTakeFirstOrThrow();
      if (!(await verifyPassword(u.password_hash, input.password)))
        throw new AppError('VALIDATION_FAILED', { fields: { password: 'Your password is not right.' } });
      if (input.newEmail === u.email) throw new AppError('VALIDATION_FAILED', { fields: { newEmail: 'That is already your email.' } });
      if (await db.selectFrom('users').select('id').where('email', '=', input.newEmail).executeTakeFirst()) throw new AppError('EMAIL_TAKEN');
      await db.transaction().execute(async (trx) => {
        const { token } = await issueToken(trx, {
          purpose: 'EMAIL_CHANGE',
          email: input.newEmail,
          userId: u.id,
          payload: { newEmail: input.newEmail },
        });
        await queueEmail(trx, d.email, {
          template: 'email_change_confirm',
          to: input.newEmail,
          vars: { confirmUrl: linkTo(d.appOrigin, PATH.confirmEmail, { token }) },
          related: { type: 'user', id: u.id },
        });
        await audit(trx, {
          actorType: 'CREATOR',
          actorUserId: u.id,
          category: 'AUTH',
          action: 'auth.email_change_requested',
          subjectType: 'user',
          subjectId: u.id,
          details: { newEmail: maskEmail(input.newEmail) },
          ipHash: meta.ipHash,
          requestId: meta.requestId,
        });
      });
    },

    /** Confirms a new email from the link sent to it, and tells the old address. */
    async confirmEmailChange(token: string, meta: Meta) {
      return db.transaction().execute(async (trx) => {
        const t = await consumeToken(trx, 'EMAIL_CHANGE', token);
        const newEmail = t.payload.newEmail;
        if (!newEmail) throw new AppError('TOKEN_INVALID');
        const u = await trx.selectFrom('users').select(['id', 'email', 'status']).where('id', '=', t.user_id as string).forUpdate().executeTakeFirst();
        if (!u || u.status !== 'ACTIVE') throw new AppError('TOKEN_INVALID');
        if (await trx.selectFrom('users').select('id').where('email', '=', newEmail).where('id', '<>', u.id).executeTakeFirst())
          throw new AppError('EMAIL_TAKEN');
        const updated = await trx
          .updateTable('users')
          .set((eb) => ({ email: newEmail, email_verified_at: new Date(), version: eb('version', '+', 1) }))
          .where('id', '=', u.id)
          .returning(['id', 'email', 'email_verified_at', 'timezone'])
          .executeTakeFirstOrThrow();
        await queueEmail(trx, d.email, {
          template: 'email_changed_notice',
          to: u.email,
          vars: { newEmailMasked: maskEmail(newEmail) },
          related: { type: 'user', id: u.id },
        });
        await audit(trx, {
          actorType: 'CREATOR',
          actorUserId: u.id,
          category: 'AUTH',
          action: 'auth.email_changed',
          subjectType: 'user',
          subjectId: u.id,
          details: { from: maskEmail(u.email), to: maskEmail(newEmail) },
          ipHash: meta.ipHash,
          requestId: meta.requestId,
        });
        return sessionUser(updated);
      });
    },
  };
}
export type AuthService = ReturnType<typeof createAuthService>;
