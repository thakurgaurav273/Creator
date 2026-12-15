import { STAFF_ROLES, type StaffInviteRequest, type StaffPatchRequest, type StaffRole } from '@grovyn/contracts';
import { sql, type Transaction } from 'kysely';
import type { z } from 'zod';
import type { Database } from '../../db/schema';
import type { ServiceDeps } from '../../deps';
import { audit } from '../../lib/audit';
import { AppError } from '../../lib/errors';
import type { StaffAuth } from '../../lib/routes';
import type { StaffService } from '../staff/service';

// Admin › Team and roles (FRONTEND_CONTRACT §4.4 TeamView, ADR-009.8, ADR-017): staff list, invitations (super admin
// + step-up), sessions and sign-out, recent sign-ins, and role / status changes. There is always at least one
// active super admin.

type Trx = Transaction<Database>;
type Meta = { ipHash: Buffer | null; requestId: string };
const rolesOf = (r: string[]) => r.filter((x): x is StaffRole => (STAFF_ROLES as readonly string[]).includes(x));

export function createTeamService(d: ServiceDeps, staffService: Pick<StaffService, 'invite'>) {
  const { db } = d;

  const memberQuery = () =>
    db
      .selectFrom('staff_members as m')
      .innerJoin('users as u', 'u.id', 'm.user_id')
      .select([
        'm.user_id',
        'm.name',
        'u.email',
        'm.roles',
        'm.status',
        'm.mfa_enabled_at',
        'm.created_at',
        sql<Date | null>`(SELECT max(at) FROM staff_login_events e
                          WHERE e.user_id = m.user_id AND e.success AND e.step = 'MFA')`.as('last_sign_in'),
        sql<number>`(SELECT count(*)::int FROM sessions s WHERE s.user_id = m.user_id AND s.kind = 'STAFF'
                      AND s.revoked_at IS NULL AND s.expires_at > now() AND s.idle_expires_at > now())`.as(
          'active_sessions'
        ),
      ]);
  type MemberRow = Awaited<ReturnType<ReturnType<typeof memberQuery>['executeTakeFirstOrThrow']>>;
  const dto = (r: MemberRow) => ({
    id: r.user_id,
    name: r.name,
    email: r.email,
    roles: rolesOf(r.roles),
    mfaEnabled: r.mfa_enabled_at !== null,
    status: r.status,
    lastSignInAt: r.last_sign_in ? r.last_sign_in.toISOString() : null,
    activeSessions: r.active_sessions,
  });
  async function member(id: string) {
    const r = await memberQuery().where('m.user_id', '=', id).executeTakeFirst();
    if (!r) throw new AppError('NOT_FOUND');
    return r;
  }

  const record = (
    q: Trx | ServiceDeps['db'],
    staff: StaffAuth,
    action: string,
    id: string,
    meta: Meta,
    details: Record<string, unknown>
  ) =>
    audit(q, {
      actorType: 'STAFF',
      actorUserId: staff.userId,
      category: 'TEAM',
      action,
      subjectType: 'staff',
      subjectId: id,
      details,
      ipHash: meta.ipHash,
      requestId: meta.requestId,
    });

  async function sessions(id: string, currentSessionId: string) {
    await member(id);
    const now = new Date();
    const rows = await db
      .selectFrom('sessions')
      .select(['id', 'created_at', 'last_seen_at', 'user_agent'])
      .where('user_id', '=', id)
      .where('kind', '=', 'STAFF')
      .where('revoked_at', 'is', null)
      .where('expires_at', '>', now)
      .where('idle_expires_at', '>', now)
      .orderBy('last_seen_at', 'desc')
      .execute();
    return {
      items: rows.map((r) => ({
        id: r.id,
        current: r.id === currentSessionId,
        createdAt: r.created_at.toISOString(),
        lastSeenAt: r.last_seen_at.toISOString(),
        userAgent: r.user_agent,
      })),
    };
  }

  return {
    async list() {
      const rows = await memberQuery().orderBy('m.created_at').execute();
      return { items: rows.map(dto) };
    },

    /** Invites a team member (super admin + step-up): they get a one-time link to set a password and an authenticator. */
    async invite(b: z.infer<typeof StaffInviteRequest>, staff: StaffAuth) {
      const r = await staffService.invite({ email: b.email, name: b.name, roles: b.roles, invitedBy: staff.userId });
      return { id: r.userId, email: b.email, inviteEmailQueued: true as const };
    },

    sessions,

    async revokeSession(id: string, sessionId: string, staff: StaffAuth, meta: Meta) {
      const r = await db
        .updateTable('sessions')
        .set({ revoked_at: new Date(), revoke_reason: 'signed out by staff' })
        .where('id', '=', sessionId)
        .where('user_id', '=', id)
        .where('kind', '=', 'STAFF')
        .where('revoked_at', 'is', null)
        .executeTakeFirst();
      if (!Number(r.numUpdatedRows)) throw new AppError('NOT_FOUND');
      await record(db, staff, 'team.session_revoke', id, meta, { sessionId });
      return sessions(id, staff.sessionId);
    },

    /** "Sign out everywhere": every session of that member except the caller's current one. */
    async revokeAll(id: string, staff: StaffAuth, meta: Meta) {
      await member(id);
      const r = await db
        .updateTable('sessions')
        .set({ revoked_at: new Date(), revoke_reason: 'signed out everywhere by staff' })
        .where('user_id', '=', id)
        .where('kind', '=', 'STAFF')
        .where('revoked_at', 'is', null)
        .where('id', '<>', staff.sessionId)
        .executeTakeFirst();
      const revoked = Number(r.numUpdatedRows);
      await record(db, staff, 'team.sessions_revoke_all', id, meta, { revoked });
      return { revoked };
    },

    async loginEvents() {
      const rows = await db
        .selectFrom('staff_login_events as e')
        .leftJoin('staff_members as m', 'm.user_id', 'e.user_id')
        .select(['m.name', 'e.at', 'e.success', 'e.step', 'e.reason', 'e.user_agent'])
        .orderBy('e.at', 'desc')
        .limit(100)
        .execute();
      return {
        items: rows.map((r) => ({
          who: r.name ?? 'Unknown address',
          at: r.at.toISOString(),
          success: r.success,
          step: r.step,
          reason: r.reason,
          device: r.user_agent,
        })),
      };
    },

    /** Roles and status (super admin + step-up). Suspending signs the member out. */
    async patch(id: string, b: z.infer<typeof StaffPatchRequest>, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const m = await trx
          .selectFrom('staff_members')
          .select(['roles', 'status'])
          .where('user_id', '=', id)
          .forUpdate()
          .executeTakeFirst();
        if (!m) throw new AppError('NOT_FOUND');
        const nextRoles = b.roles ?? rolesOf(m.roles);
        const nextStatus = b.status ?? m.status;
        if (b.status === 'ACTIVE' && m.status === 'INVITED')
          throw new AppError('INVALID_TRANSITION', {
            message: 'An invited member becomes active when they finish setting up.',
          });
        const wasActiveSuper = m.status === 'ACTIVE' && m.roles.includes('SUPER_ADMIN');
        const staysActiveSuper = nextStatus === 'ACTIVE' && nextRoles.includes('SUPER_ADMIN');
        if (wasActiveSuper && !staysActiveSuper) {
          // Lock every active super admin row, so two changes at once cannot remove the last two.
          const others = await trx
            .selectFrom('staff_members')
            .select('user_id')
            .where('user_id', '<>', id)
            .where('status', '=', 'ACTIVE')
            .where(sql<boolean>`'SUPER_ADMIN' = ANY(roles)`)
            .forUpdate()
            .execute();
          if (others.length === 0) throw new AppError('LAST_SUPER_ADMIN');
        }
        await trx
          .updateTable('staff_members')
          .set({ roles: nextRoles, status: nextStatus })
          .where('user_id', '=', id)
          .execute();
        if (nextStatus === 'SUSPENDED' && m.status !== 'SUSPENDED')
          await trx
            .updateTable('sessions')
            .set({ revoked_at: new Date(), revoke_reason: 'staff suspended' })
            .where('user_id', '=', id)
            .where('kind', '=', 'STAFF')
            .where('revoked_at', 'is', null)
            .execute();
        await record(trx, staff, 'team.update', id, meta, {
          reason: b.reason,
          ...(b.roles ? { roles: { from: m.roles, to: nextRoles } } : {}),
          ...(b.status ? { status: { from: m.status, to: nextStatus } } : {}),
        });
      });
      return dto(await member(id));
    },
  };
}
export type TeamService = ReturnType<typeof createTeamService>;
