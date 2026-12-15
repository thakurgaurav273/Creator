import { randomInt } from 'node:crypto';
import type { ApplicantStatus, ApplicationSubmitRequest } from '@grovyn/contracts';
import { LOCATION_ELSEWHERE_IN_INDIA, LOCATION_OUTSIDE_INDIA } from '@grovyn/contracts';
import { linkTo, type ServiceDeps } from '../../deps';
import { encrypt, pseudonym } from '../../lib/crypto';
import { dateIn, DEFAULT_TIMEZONE } from '../../lib/dates';
import { AppError, fieldError } from '../../lib/errors';
import { withIdempotency } from '../../lib/idempotency';
import { LIMITS } from '../../lib/rate-limit';
import { consumeToken, issueToken } from '../../lib/tokens';
import { queueEmail } from '../email/queue';
import { redeemInviteCode } from '../invites/service';
import { applicationsRepo, type ApplicationRow } from './repo';

// Public application flow (BUILD_SPEC §3B, FRONTEND_CONTRACT §1.2, Q18): submit, confirm email, status link,
// status page and the answer to an information request.

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** GRV-A- + 8 random Crockford base32 characters: not sequential, so references cannot be enumerated. */
export const newReference = (): string =>
  'GRV-A-' + Array.from({ length: 8 }, () => CROCKFORD[randomInt(CROCKFORD.length)]).join('');

export const PATHS = {
  confirm: '/apply/confirm',
  status: '/apply/status',
  claim: '/claim',
} as const;

const isUniqueViolation = (e: unknown, constraint: string) =>
  typeof e === 'object' && e !== null && (e as { code?: string }).code === '23505' && (e as { constraint?: string }).constraint === constraint;

export function applicantStatusOf(a: ApplicationRow): ApplicantStatus {
  return {
    reference: a.reference,
    state: a.state,
    submittedAt: a.submitted_at.toISOString(),
    emailConfirmed: a.email_confirmed_at !== null,
    informationRequest:
      a.info_request_message && a.info_requested_at
        ? {
            message: a.info_request_message,
            requestedAt: a.info_requested_at.toISOString(),
            respondedAt: a.info_responded_at?.toISOString() ?? null,
          }
        : null,
    rejection:
      a.state === 'REJECTED' && a.decision_message
        ? { message: a.decision_message, reapplyFrom: a.can_reapply ? a.resubmit_after : null }
        : null,
  };
}

export function createApplicationService(d: ServiceDeps) {
  const { db, limiter } = d;

  return {
    async submit(
      input: ApplicationSubmitRequest,
      meta: { idempotencyKey: string | null; ipHash: Buffer | null }
    ): Promise<{ status: number; body: unknown; replayed: boolean }> {
      if (meta.idempotencyKey && meta.idempotencyKey !== input.submissionId)
        throw fieldError('submissionId', 'submissionId and the Idempotency-Key header must be the same.');
      if (meta.ipHash) await limiter.hit(LIMITS.applySubmitIp, meta.ipHash.toString('hex'));
      await limiter.hit(LIMITS.applySubmitEmail, pseudonym(d.hashKey, 'email', input.email).toString('hex'));
      await d.captcha.verify(input.turnstileToken);

      const settings = await db.selectFrom('admission_settings').select('applications_open').executeTakeFirstOrThrow();
      // A valid invite code lets an applicant in while public applications are paused (closed beta, ADR-020). The code
      // itself is checked and redeemed inside the submission's transaction below.
      if (!settings.applications_open && !input.inviteCode) throw new AppError('APPLICATIONS_PAUSED');

      try {
        return await db.transaction().execute((trx) =>
          withIdempotency(trx, 'application.submit', input.submissionId, input, async () => {
            const repo = applicationsRepo(trx);
            const [category, policy] = await Promise.all([repo.categoryByLabel(input.category), repo.currentPolicyVersion()]);
            if (!category) throw fieldError('category', 'Please choose a category.');
            if (!policy || input.consentVersion !== policy.version)
              throw new AppError('CONSENT_VERSION_OUTDATED', { details: { currentVersion: policy?.version ?? null } });

            let locationKind: 'CG_DISTRICT' | 'ELSEWHERE_IN_INDIA' | 'OUTSIDE_INDIA';
            let districtId: string | null = null;
            if (input.location === LOCATION_ELSEWHERE_IN_INDIA) locationKind = 'ELSEWHERE_IN_INDIA';
            else if (input.location === LOCATION_OUTSIDE_INDIA) locationKind = 'OUTSIDE_INDIA';
            else {
              const m = input.location.match(/^(.+), Chhattisgarh$/);
              const district = m?.[1] ? await repo.formDistrictByName(m[1]) : undefined;
              if (!district) throw fieldError('location', 'Please choose where you are based.');
              locationKind = 'CG_DISTRICT';
              districtId = district.id;
            }

            if (await repo.userExists(input.email)) throw new AppError('ACCOUNT_EXISTS');
            const prior = await repo.latestByEmail(input.email);
            if (prior?.state === 'REJECTED') {
              if (!prior.can_reapply) throw new AppError('REAPPLY_NOT_ALLOWED');
              const today = dateIn(DEFAULT_TIMEZONE);
              if (prior.resubmit_after && prior.resubmit_after > today)
                throw new AppError('RESUBMIT_COOLDOWN', {
                  message: `You can apply again from ${prior.resubmit_after}.`,
                  details: { reapplyFrom: prior.resubmit_after },
                });
            }

            const duplicate = meta.ipHash ? await repo.recentFromSameNetwork(meta.ipHash, input.email) : undefined;
            const reference = newReference();
            const app = await trx
              .insertInto('applications')
              .values({
                reference,
                submission_id: input.submissionId,
                email: input.email,
                full_name: input.fullName,
                category_id: category.id,
                location_kind: locationKind,
                district_id: districtId,
                city: input.city,
                instagram: input.instagram,
                other_link: input.otherLink,
                intro: input.intro,
                phone_encrypted: input.phone ? encrypt(d.ring, input.phone) : null,
                age_confirmed: true,
                ip_hash: meta.ipHash,
                duplicate_of: duplicate?.id ?? null,
              })
              .returning(['id'])
              .executeTakeFirstOrThrow();

            if (input.inviteCode) await redeemInviteCode(trx, input.inviteCode, app.id);

            await trx
              .insertInto('consents')
              .values([
                { application_id: app.id, email: input.email, purpose: 'APPLICATION_PRIVACY', policy_version: policy.version, ip_hash: meta.ipHash },
                { application_id: app.id, email: input.email, purpose: 'AGE_18_PLUS', policy_version: policy.version, ip_hash: meta.ipHash },
              ])
              .execute();
            await repo.event({ applicationId: app.id, action: 'SUBMIT', from: null, to: 'APPLICATION_SUBMITTED', actorType: 'APPLICANT' });

            const { token } = await issueToken(trx, { purpose: 'APPLICATION_CONFIRM', email: input.email, applicationId: app.id });
            await queueEmail(trx, d.email, {
              template: 'application_received',
              to: input.email,
              vars: { fullName: input.fullName, reference, confirmUrl: linkTo(d.appOrigin, PATHS.confirm, { token }) },
              related: { type: 'application', id: app.id },
            });
            return {
              status: 201,
              body: { reference, state: 'APPLICATION_SUBMITTED' as const, confirmationEmailQueued: true as const },
            };
          })
        );
      } catch (e) {
        if (isUniqueViolation(e, 'applications_one_active_per_email_idx')) throw new AppError('APPLICATION_EXISTS');
        throw e;
      }
    },

    async confirmEmail(token: string, ipHash: Buffer | null): Promise<{ reference: string; emailConfirmed: true }> {
      if (ipHash) await limiter.hit(LIMITS.applyConfirmIp, ipHash.toString('hex'));
      return db.transaction().execute(async (trx) => {
        const t = await consumeToken(trx, 'APPLICATION_CONFIRM', token);
        const repo = applicationsRepo(trx);
        const app = await repo.lockById(t.application_id as string);
        if (!app) throw new AppError('TOKEN_INVALID');
        if (!app.email_confirmed_at) {
          await trx
            .updateTable('applications')
            .set((eb) => ({ email_confirmed_at: new Date(), version: eb('version', '+', 1) }))
            .where('id', '=', app.id)
            .execute();
          await repo.event({ applicationId: app.id, action: 'EMAIL_CONFIRMED', from: app.state, to: app.state, actorType: 'APPLICANT' });
        }
        return { reference: app.reference, emailConfirmed: true as const };
      });
    },

    /** Always answers the same way, whether or not an application exists (no enumeration). */
    async sendStatusLink(email: string, ipHash: Buffer | null): Promise<void> {
      if (ipHash) await limiter.hit(LIMITS.statusLinkIp, ipHash.toString('hex'));
      const perEmail = await limiter.record(LIMITS.statusLinkEmail, pseudonym(d.hashKey, 'email', email).toString('hex'));
      if (!perEmail.allowed) return;
      await db.transaction().execute(async (trx) => {
        const repo = applicationsRepo(trx);
        const latest = await repo.latestByEmail(email);
        if (!latest || latest.state === 'ACTIVATED') return;
        const app = await repo.lockById(latest.id);
        if (!app) return;
        const status = await issueToken(trx, { purpose: 'APPLICATION_STATUS', email: app.email, applicationId: app.id });
        const confirm = app.email_confirmed_at
          ? null
          : await issueToken(trx, { purpose: 'APPLICATION_CONFIRM', email: app.email, applicationId: app.id });
        let claim: { token: string } | null = null;
        if (app.state === 'APPROVED') {
          const slot = await trx
            .selectFrom('admission_slots')
            .select('expires_at')
            .where('application_id', '=', app.id)
            .where('status', '=', 'ACTIVE')
            .executeTakeFirst();
          // A new claim link ends with the onboarding slot: asking again never extends it.
          if (slot && slot.expires_at.getTime() > Date.now())
            claim = await issueToken(trx, { purpose: 'CLAIM', email: app.email, applicationId: app.id, expiresAt: slot.expires_at });
        }
        await queueEmail(trx, d.email, {
          template: 'application_status_link',
          to: app.email,
          vars: {
            fullName: app.full_name,
            reference: app.reference,
            statusUrl: linkTo(d.appOrigin, PATHS.status, { token: status.token }),
            confirmUrl: confirm ? linkTo(d.appOrigin, PATHS.confirm, { token: confirm.token }) : null,
            claimUrl: claim ? linkTo(d.appOrigin, PATHS.claim, { token: claim.token }) : null,
          },
          related: { type: 'application', id: app.id },
        });
      });
    },

    async status(token: string, ipHash: Buffer | null): Promise<ApplicantStatus> {
      if (ipHash) await limiter.hit(LIMITS.statusReadIp, ipHash.toString('hex'));
      return db.transaction().execute(async (trx) => {
        const t = await consumeToken(trx, 'APPLICATION_STATUS', token);
        const app = await applicationsRepo(trx).byId(t.application_id as string);
        if (!app) throw new AppError('TOKEN_INVALID');
        return applicantStatusOf(app);
      });
    },

    async respond(
      input: { token: string; displayName: string; city: string; link: string; note: string },
      ipHash: Buffer | null
    ): Promise<ApplicantStatus> {
      if (ipHash) await limiter.hit(LIMITS.statusReadIp, ipHash.toString('hex'));
      return db.transaction().execute(async (trx) => {
        const t = await consumeToken(trx, 'APPLICATION_STATUS', input.token);
        const repo = applicationsRepo(trx);
        const app = await repo.lockById(t.application_id as string);
        if (!app) throw new AppError('TOKEN_INVALID');
        if (app.state !== 'ADDITIONAL_INFORMATION_REQUIRED') throw new AppError('INVALID_TRANSITION');
        const response = { displayName: input.displayName, city: input.city, link: input.link, note: input.note };
        await trx
          .updateTable('applications')
          .set((eb) => ({ info_response: JSON.stringify(response), info_responded_at: new Date(), version: eb('version', '+', 1) }))
          .where('id', '=', app.id)
          .execute();
        await repo.event({ applicationId: app.id, action: 'RESPOND', from: app.state, to: app.state, actorType: 'APPLICANT' });
        const updated = await repo.byId(app.id);
        return applicantStatusOf(updated as ApplicationRow);
      });
    },
  };
}
export type ApplicationService = ReturnType<typeof createApplicationService>;
