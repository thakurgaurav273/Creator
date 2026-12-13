import type { AdmissionSettings, AdmissionSummary } from '@grovyn/contracts';
import { canTransition } from '@grovyn/contracts';
import { sql, type Transaction } from 'kysely';
import { linkTo, type ServiceDeps } from '../../deps';
import type { Database, DbApplicationState } from '../../db/schema';
import { audit } from '../../lib/audit';
import { dateIn, DEFAULT_TIMEZONE } from '../../lib/dates';
import { AppError } from '../../lib/errors';
import { issueToken, TOKEN_TTL_MINUTES } from '../../lib/tokens';
import { queueEmail } from '../email/queue';
import { PATHS } from '../applications/service';
import { applicationsRepo, type ApplicationRow } from '../applications/repo';

// The waiting room (BUILD_SPEC §3B "Waiting room gates profile onboarding, not the application insert";
// admin "Waiting room" view). Approval admits an applicant straight away when there is room, otherwise the
// application waits in WAITING_FOR_CAPACITY until a release admits it. Admission = an ACTIVE onboarding slot +
// a claim link that ends with the slot (72 h). Claiming the account completes the slot; an unclaimed slot
// expires and the application goes back to the waiting room. Only real counts are shown; no positions or times.

type Trx = Transaction<Database>;

export interface Actor {
  type: 'STAFF' | 'SYSTEM';
  userId: string | null;
  ipHash?: Buffer | null;
  requestId?: string | null;
}

const settingsDto = (s: {
  applications_open: boolean;
  onboarding_open: boolean;
  waiting_room_on: boolean;
  max_active_onboarding: number;
  per_minute: number;
  per_hour: number;
  batch: number;
  resubmit_cooldown_days: number;
  version: number;
  updated_at: Date;
}): AdmissionSettings => ({
  applicationsOpen: s.applications_open,
  onboardingOpen: s.onboarding_open,
  waitingRoomOn: s.waiting_room_on,
  maxActiveOnboarding: s.max_active_onboarding,
  perMinute: s.per_minute,
  perHour: s.per_hour,
  batch: s.batch,
  resubmitCooldownDays: s.resubmit_cooldown_days,
  version: s.version,
  updatedAt: s.updated_at.toISOString(),
});

export function createAdmissionService(d: ServiceDeps) {
  const { db } = d;

  const lockSettings = (trx: Trx) => trx.selectFrom('admission_settings').selectAll().forUpdate().executeTakeFirstOrThrow();

  /** How many applicants may be admitted right now. Call with the settings row locked. */
  async function room(trx: Trx, s: Awaited<ReturnType<typeof lockSettings>>): Promise<number> {
    if (!s.onboarding_open) return 0;
    if (!s.waiting_room_on) return Number.MAX_SAFE_INTEGER;
    const c = await sql<{ active: number; last_minute: number; last_hour: number }>`
      SELECT count(*) FILTER (WHERE status = 'ACTIVE')::int AS active,
             count(*) FILTER (WHERE admitted_at > now() - interval '1 minute')::int AS last_minute,
             count(*) FILTER (WHERE admitted_at > now() - interval '1 hour')::int AS last_hour
      FROM admission_slots
      WHERE status = 'ACTIVE' OR admitted_at > now() - interval '1 hour'
    `.execute(trx);
    const r = c.rows[0] ?? { active: 0, last_minute: 0, last_hour: 0 };
    return Math.max(0, Math.min(s.max_active_onboarding - r.active, s.per_minute - r.last_minute, s.per_hour - r.last_hour));
  }

  /** Gives an application an onboarding slot and emails the claim link. The row must be locked by the caller. */
  async function admit(trx: Trx, app: ApplicationRow, action: 'APPROVE' | 'ADMIT', actor: Actor, note: string | null) {
    const to: DbApplicationState = 'APPROVED';
    if (!canTransition(app.state, action, to)) throw new AppError('INVALID_TRANSITION');
    const expiresAt = new Date(Date.now() + TOKEN_TTL_MINUTES.CLAIM * 60_000);
    await trx.insertInto('admission_slots').values({ application_id: app.id, expires_at: expiresAt }).execute();
    await trx
      .updateTable('applications')
      .set((eb) => ({
        state: to,
        approved_at: app.approved_at ?? new Date(),
        ...(action === 'APPROVE' ? { decided_by: actor.userId, decided_at: new Date() } : {}),
        version: eb('version', '+', 1),
      }))
      .where('id', '=', app.id)
      .execute();
    await applicationsRepo(trx).event({
      applicationId: app.id,
      action,
      from: app.state,
      to,
      actorType: actor.type,
      actorUserId: actor.userId,
      note,
    });
    const { token } = await issueToken(trx, { purpose: 'CLAIM', email: app.email, applicationId: app.id, expiresAt });
    await queueEmail(trx, d.email, {
      template: 'application_approved',
      to: app.email,
      vars: {
        fullName: app.full_name,
        reference: app.reference,
        claimUrl: linkTo(d.appOrigin, PATHS.claim, { token }),
        expiresOn: new Intl.DateTimeFormat('en-IN', { timeZone: DEFAULT_TIMEZONE, dateStyle: 'long', timeStyle: 'short' }).format(expiresAt) + ' IST',
      },
      related: { type: 'application', id: app.id },
    });
  }

  return {
    /** Staff approval: admits now if there is room, otherwise the application waits. Returns the new state. */
    async approve(trx: Trx, app: ApplicationRow, actor: Actor, note: string | null): Promise<DbApplicationState> {
      const s = await lockSettings(trx);
      if ((await room(trx, s)) > 0) {
        await admit(trx, app, 'APPROVE', actor, note);
        return 'APPROVED';
      }
      const to: DbApplicationState = 'WAITING_FOR_CAPACITY';
      if (!canTransition(app.state, 'APPROVE', to)) throw new AppError('INVALID_TRANSITION');
      await trx
        .updateTable('applications')
        .set((eb) => ({ state: to, approved_at: new Date(), decided_by: actor.userId, decided_at: new Date(), version: eb('version', '+', 1) }))
        .where('id', '=', app.id)
        .execute();
      await applicationsRepo(trx).event({ applicationId: app.id, action: 'APPROVE', from: app.state, to, actorType: actor.type, actorUserId: actor.userId, note });
      await queueEmail(trx, d.email, {
        template: 'application_waiting',
        to: app.email,
        vars: { fullName: app.full_name, reference: app.reference },
        related: { type: 'application', id: app.id },
      });
      return to;
    },

    /**
     * Expires unclaimed slots (the application goes back to waiting), then admits waiting applications in
     * approval order up to the room available and the batch size. Safe to run from several workers at once:
     * the settings row lock serialises releases.
     */
    async release(actor: Actor): Promise<{ admitted: number; expired: number; stillWaiting: number }> {
      return db.transaction().execute(async (trx) => {
        const s = await lockSettings(trx);
        const expired = await sql<{ application_id: string }>`
          UPDATE admission_slots SET status = 'EXPIRED', ended_at = now()
          WHERE status = 'ACTIVE' AND expires_at <= now()
          RETURNING application_id
        `.execute(trx);
        for (const e of expired.rows) {
          const app = await applicationsRepo(trx).lockById(e.application_id);
          if (app && canTransition(app.state, 'EXPIRE', 'WAITING_FOR_CAPACITY')) {
            await trx
              .updateTable('applications')
              .set((eb) => ({ state: 'WAITING_FOR_CAPACITY', version: eb('version', '+', 1) }))
              .where('id', '=', app.id)
              .execute();
            await applicationsRepo(trx).event({
              applicationId: app.id,
              action: 'EXPIRE',
              from: 'APPROVED',
              to: 'WAITING_FOR_CAPACITY',
              actorType: 'SYSTEM',
              note: 'The claim link expired unused.',
            });
          }
        }
        const n = Math.min(await room(trx, s), s.batch);
        let admitted = 0;
        if (n > 0) {
          const waiting = await trx
            .selectFrom('applications')
            .select('id')
            .where('state', '=', 'WAITING_FOR_CAPACITY')
            .orderBy('approved_at')
            .limit(n)
            .forUpdate()
            .skipLocked()
            .execute();
          for (const w of waiting) {
            const app = await applicationsRepo(trx).byId(w.id);
            if (!app) continue;
            await admit(trx, app, 'ADMIT', actor, null);
            admitted++;
          }
        }
        const left = await trx
          .selectFrom('applications')
          .select((eb) => eb.fn.countAll<string>().as('n'))
          .where('state', '=', 'WAITING_FOR_CAPACITY')
          .executeTakeFirstOrThrow();
        if (actor.type === 'STAFF' || admitted || expired.rows.length)
          await audit(trx, {
            actorType: actor.type,
            actorUserId: actor.userId,
            category: 'SETTINGS',
            action: 'admission.release',
            details: { admitted, expired: expired.rows.length },
            ipHash: actor.ipHash ?? null,
            requestId: actor.requestId ?? null,
          });
        return { admitted, expired: expired.rows.length, stillWaiting: Number(left.n) };
      });
    },

    /** Marks the onboarding slot complete when the account is claimed. */
    async completeSlot(trx: Trx, applicationId: string): Promise<void> {
      await trx
        .updateTable('admission_slots')
        .set({ status: 'COMPLETED', ended_at: new Date() })
        .where('application_id', '=', applicationId)
        .where('status', '=', 'ACTIVE')
        .execute();
    },

    async getSettings(): Promise<AdmissionSettings> {
      return settingsDto(await db.selectFrom('admission_settings').selectAll().executeTakeFirstOrThrow());
    },

    async patchSettings(
      patch: Partial<Omit<AdmissionSettings, 'version' | 'updatedAt'>> & { version: number; reason: string },
      actor: Actor
    ): Promise<AdmissionSettings> {
      return db.transaction().execute(async (trx) => {
        const s = await lockSettings(trx);
        if (s.version !== patch.version) throw new AppError('VERSION_CONFLICT', { details: { current: settingsDto(s) } });
        const set = {
          ...(patch.applicationsOpen !== undefined ? { applications_open: patch.applicationsOpen } : {}),
          ...(patch.onboardingOpen !== undefined ? { onboarding_open: patch.onboardingOpen } : {}),
          ...(patch.waitingRoomOn !== undefined ? { waiting_room_on: patch.waitingRoomOn } : {}),
          ...(patch.maxActiveOnboarding !== undefined ? { max_active_onboarding: patch.maxActiveOnboarding } : {}),
          ...(patch.perMinute !== undefined ? { per_minute: patch.perMinute } : {}),
          ...(patch.perHour !== undefined ? { per_hour: patch.perHour } : {}),
          ...(patch.batch !== undefined ? { batch: patch.batch } : {}),
          ...(patch.resubmitCooldownDays !== undefined ? { resubmit_cooldown_days: patch.resubmitCooldownDays } : {}),
        };
        const updated = await trx
          .updateTable('admission_settings')
          .set((eb) => ({ ...set, updated_by: actor.userId, version: eb('version', '+', 1) }))
          .returningAll()
          .executeTakeFirstOrThrow();
        await audit(trx, {
          actorType: actor.type,
          actorUserId: actor.userId,
          category: 'SETTINGS',
          action: 'admission.settings_update',
          details: { changes: set, reason: patch.reason },
          ipHash: actor.ipHash ?? null,
          requestId: actor.requestId ?? null,
        });
        return settingsDto(updated);
      });
    },

    /** Emergency pause: applications and onboarding off in one step (admin + step-up). */
    async pause(reason: string, actor: Actor): Promise<AdmissionSettings> {
      return db.transaction().execute(async (trx) => {
        await lockSettings(trx);
        const updated = await trx
          .updateTable('admission_settings')
          .set((eb) => ({ applications_open: false, onboarding_open: false, updated_by: actor.userId, version: eb('version', '+', 1) }))
          .returningAll()
          .executeTakeFirstOrThrow();
        await audit(trx, {
          actorType: actor.type,
          actorUserId: actor.userId,
          category: 'SETTINGS',
          action: 'admission.emergency_pause',
          details: { reason },
          ipHash: actor.ipHash ?? null,
          requestId: actor.requestId ?? null,
        });
        return settingsDto(updated);
      });
    },

    async summary(): Promise<AdmissionSummary> {
      const r = await sql<{ waiting: number; setting_up: number; admitted: number; expired: number }>`
        SELECT (SELECT count(*)::int FROM applications WHERE state = 'WAITING_FOR_CAPACITY') AS waiting,
               (SELECT count(*)::int FROM admission_slots WHERE status = 'ACTIVE') AS setting_up,
               (SELECT count(*)::int FROM admission_slots WHERE admitted_at > now() - interval '1 hour') AS admitted,
               (SELECT count(*)::int FROM admission_slots WHERE status = 'EXPIRED' AND ended_at > now() - interval '1 hour') AS expired
      `.execute(db);
      const x = r.rows[0] ?? { waiting: 0, setting_up: 0, admitted: 0, expired: 0 };
      return { waiting: x.waiting, settingUpNow: x.setting_up, admittedLastHour: x.admitted, expiredLastHour: x.expired };
    },

    /** OPEN while staff keep onboarding open (GET /me). */
    async onboardingStatus(): Promise<'OPEN' | 'WAITING'> {
      const s = await db.selectFrom('admission_settings').select('onboarding_open').executeTakeFirstOrThrow();
      return s.onboarding_open ? 'OPEN' : 'WAITING';
    },

    today: () => dateIn(DEFAULT_TIMEZONE),
  };
}
export type AdmissionService = ReturnType<typeof createAdmissionService>;
