import { z } from 'zod';
import { APPLICATION_STATES } from '../applications';
import { PROFILE_STATUSES } from '../profiles';

// Creator auth endpoints (BUILD_SPEC §3A, §8 Auth).

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const email = z.string().trim().toLowerCase().max(254).regex(EMAIL, 'Please enter a valid email address.');
/** Length only here; the server also rejects common passwords (BUILD_SPEC §9). */
export const NewPassword = z.string().min(10, 'Use at least 10 characters.').max(200, 'Use at most 200 characters.');

export const LoginRequest = z
  .object({ email, password: z.string().min(1, 'Please enter your password.').max(200) })
  .meta({ id: 'LoginRequest' });

export const ClaimRequest = z
  .object({ token: z.string().min(16).max(200), password: NewPassword })
  .meta({ id: 'ClaimRequest' });

export const PasswordResetRequest = z
  .object({ token: z.string().min(16).max(200), password: NewPassword })
  .meta({ id: 'PasswordResetRequest' });

export const PasswordChangeRequest = z
  .object({ currentPassword: z.string().min(1, 'Enter your current password.').max(200), newPassword: NewPassword })
  .meta({ id: 'PasswordChangeRequest' });

export const EmailChangeRequest = z
  .object({ newEmail: email, password: z.string().min(1, 'Enter your password.').max(200) })
  .meta({ id: 'EmailChangeRequest' });

export const CsrfResponse = z.object({ csrfToken: z.string() }).meta({ id: 'CsrfResponse' });

export const SessionUser = z
  .object({
    id: z.uuid(),
    email: z.string(),
    emailConfirmed: z.boolean(),
    timezone: z.string(),
  })
  .meta({ id: 'SessionUser' });

export const SessionResponse = z
  .object({
    authenticated: z.boolean(),
    user: SessionUser.nullable(),
    /** Idle timeout of this session, so the client can warn before it ends. */
    idleTimeoutMinutes: z.number().int().nullable(),
  })
  .meta({ id: 'SessionResponse' });

/** GET /me: the signed-in creator account and where it is in admission (gate screens, Q20). */
export const MeResponse = z
  .object({
    user: SessionUser,
    application: z
      .object({
        reference: z.string(),
        state: z.enum(APPLICATION_STATES),
        submittedAt: z.iso.datetime(),
      })
      .nullable(),
    /** The creator's profile; created as a private DRAFT when the account is claimed. */
    profile: z.object({ slug: z.string(), status: z.enum(PROFILE_STATUSES) }).nullable(),
    onboarding: z.object({
      /** OPEN: may set up the profile now. WAITING: onboarding is paused or full (no position or time is shown). */
      status: z.enum(['OPEN', 'WAITING']),
    }),
  })
  .meta({ id: 'MeResponse' });
export type MeResponse = z.infer<typeof MeResponse>;
