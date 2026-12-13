import type { AdminApplicationDetail } from '@grovyn/contracts';
import {
  adminStatusOf,
  applicationTargets,
  hasPermission,
  REJECTION_REASONS,
  staffActions,
  STAFF_ROLES,
  type ApplicationAction,
  type RejectionReason,
  type StaffRole,
} from '@grovyn/contracts';
import { sql, type Transaction } from 'kysely';
import { linkTo, type ServiceDeps } from '../../deps';
import type { Database, DbApplicationState } from '../../db/schema';
import { audit } from '../../lib/audit';
import { addDays } from '../../lib/dates';
import { AppError, fieldError } from '../../lib/errors';
import { LIMITS } from '../../lib/rate-limit';
import type { StaffAuth } from '../../lib/routes';
import { issueToken } from '../../lib/tokens';
import { PATHS } from '../applications/service';
import { applicationsRepo, locationLabel, type ApplicationRow } from '../applications/repo';
import type { AdmissionService } from '../admission/service';
import { queueEmail } from '../email/queue';

// Review queue (admin ReviewQueueView, FRONTEND_CONTRACT §4.3–§4.5). Every decision checks the version
// (409 VERSION_CONFLICT), the transition table, writes an application event and an audit entry.

type Trx = Transaction<Database>;
type Tab = 'NEW' | 'REVIEW' | 'INFO' | 'DONE';

const TAB_STATES: Record<Tab, DbApplicationState[]> = {
  NEW: ['APPLICATION_SUBMITTED'],
  REVIEW: ['UNDER_REVIEW'],
  INFO: ['ADDITIONAL_INFORMATION_REQUIRED'],
  DONE: ['APPROVED', 'WAITING_FOR_CAPACITY', 'ACTIVATED', 'REJECTED'],
};

// The cursor holds the timestamp as Postgres text (microsecond precision); a JS Date would lose the microseconds
// and repeat or skip rows.
const encodeCursor = (t: string, id: string) => Buffer.from(JSON.stringify([t, id])).toString('base64url');
function decodeCursor(c: string): [string, string] {
  try {
    const v = JSON.parse(Buffer.from(c, 'base64url').toString('utf8')) as unknown;
    if (
      Array.isArray(v) &&
      typeof v[0] === 'string' &&
      /^\d{4}-\d{2}-\d{2}[ T][\d:.]+[+-]\d{2}(:\d{2})?$/.test(v[0]) &&
      typeof v[1] === 'string' &&
      /^[0-9a-f-]{36}$/.test(v[1])
    )
      return [v[0], v[1]];
  } catch {
    /* fall through */
  }
  throw fieldError('cursor', 'This cursor is not valid.');
}

export function createAdminApplicationService(d: ServiceDeps, admission: AdmissionService) {
  const { db } = d;

  async function staffNames(ids: (string | null)[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids.filter((x): x is string => !!x))];
    if (!unique.length) return new Map();
    const rows = await db.selectFrom('staff_members').select(['user_id', 'name']).where('user_id', 'in', unique).execute();
    return new Map(rows.map((r) => [r.user_id, r.name]));
  }
  const ref = (names: Map<string, string>, id: string | null) => (id ? { id, name: names.get(id) ?? 'Former staff member' } : null);

  async function detail(id: string): Promise<AdminApplicationDetail> {
    const app = await applicationsRepo(db).byId(id);
    if (!app) throw new AppError('NOT_FOUND');
    const [category, district, dup, rubricItems, notes, events] = await Promise.all([
      db.selectFrom('categories').select('label').where('id', '=', app.category_id).executeTakeFirstOrThrow(),
      app.district_id ? db.selectFrom('districts').select('name').where('id', '=', app.district_id).executeTakeFirst() : undefined,
      app.duplicate_of ? db.selectFrom('applications').select('reference').where('id', '=', app.duplicate_of).executeTakeFirst() : undefined,
      db.selectFrom('review_rubric_items').select(['key', 'label']).where('active', '=', true).orderBy('sort_order').execute(),
      db
        .selectFrom('application_notes')
        .select(['id', 'body', 'author_user_id', 'created_at'])
        .where('application_id', '=', id)
        .orderBy('created_at')
        .execute(),
      db
        .selectFrom('application_events')
        .select(['at', 'action', 'from_state', 'to_state', 'actor_user_id', 'note'])
        .where('application_id', '=', id)
        .orderBy('at')
        .orderBy('id')
        .execute(),
    ]);
    const names = await staffNames([app.assignee_user_id, app.decided_by, ...notes.map((n) => n.author_user_id), ...events.map((e) => e.actor_user_id)]);
    const rubric = (app.rubric ?? {}) as Record<string, boolean>;
    const resp = app.info_response as { displayName: string; city: string; link: string; note: string } | null;
    return {
      id: app.id,
      reference: app.reference,
      fullName: app.full_name,
      email: app.email,
      category: category.label,
      location: locationLabel(app.location_kind, district?.name ?? null),
      status: adminStatusOf(app.state),
      state: app.state,
      submittedAt: app.submitted_at.toISOString(),
      emailConfirmed: app.email_confirmed_at !== null,
      assignee: ref(names, app.assignee_user_id),
      possibleDuplicateOf: dup?.reference ?? null,
      creatorReplied: app.state === 'ADDITIONAL_INFORMATION_REQUIRED' && app.info_responded_at !== null,
      version: app.version,
      city: app.city,
      instagram: app.instagram,
      otherLink: app.other_link,
      intro: app.intro,
      rubric: rubricItems.map((r) => ({ key: r.key, label: r.label, checked: rubric[r.key] === true })),
      informationRequest:
        app.info_request_message && app.info_requested_at
          ? {
              message: app.info_request_message,
              requestedAt: app.info_requested_at.toISOString(),
              response: resp && app.info_responded_at ? { ...resp, at: app.info_responded_at.toISOString() } : null,
            }
          : null,
      decision: app.decided_at
        ? {
            reason: (REJECTION_REASONS as readonly string[]).includes(app.rejection_reason ?? '') ? (app.rejection_reason as RejectionReason) : null,
            message: app.decision_message,
            by: ref(names, app.decided_by),
            at: app.decided_at.toISOString(),
            reapplyFrom: app.state === 'REJECTED' && app.can_reapply ? app.resubmit_after : null,
          }
        : null,
      notes: notes.map((n) => ({ id: n.id, body: n.body, author: ref(names, n.author_user_id), at: n.created_at.toISOString() })),
      history: events.map((e) => ({
        at: e.at.toISOString(),
        action: e.action,
        from: (e.from_state as DbApplicationState | null) ?? null,
        to: (e.to_state as DbApplicationState | null) ?? null,
        actor: ref(names, e.actor_user_id),
        note: e.note,
      })),
      allowedActions: staffActions(app.state),
    };
  }

  /** Locks the application, checks the version and that `action` is allowed, runs `fn`, audits, returns the detail. */
  async function act(
    id: string,
    version: number | null,
    staff: StaffAuth,
    meta: { ipHash: Buffer | null; requestId: string },
    action: ApplicationAction | 'ASSIGN' | 'RUBRIC' | 'RESEND_CONFIRMATION',
    fn: (trx: Trx, app: ApplicationRow) => Promise<Record<string, unknown> | void>
  ): Promise<AdminApplicationDetail> {
    await db.transaction().execute(async (trx) => {
      const app = await applicationsRepo(trx).lockById(id);
      if (!app) throw new AppError('NOT_FOUND');
      if (version !== null && app.version !== version)
        throw new AppError('VERSION_CONFLICT', { details: { currentVersion: app.version } });
      if (action !== 'ASSIGN' && action !== 'RUBRIC' && action !== 'RESEND_CONFIRMATION' && applicationTargets(app.state, action).length === 0)
        throw new AppError('INVALID_TRANSITION');
      const details = (await fn(trx, app)) ?? {};
      await audit(trx, {
        actorType: 'STAFF',
        actorUserId: staff.userId,
        category: 'DECISIONS',
        action: `application.${action.toLowerCase()}`,
        subjectType: 'application',
        subjectId: app.id,
        details: { reference: app.reference, from: app.state, ...details },
        ipHash: meta.ipHash,
        requestId: meta.requestId,
      });
    });
    return detail(id);
  }

  const setState = (trx: Trx, id: string, to: DbApplicationState, extra: Record<string, unknown> = {}) =>
    trx
      .updateTable('applications')
      .set((eb) => ({ ...extra, state: to, version: eb('version', '+', 1) }))
      .where('id', '=', id)
      .execute();

  const event = (
    trx: Trx,
    app: ApplicationRow,
    action: string,
    to: DbApplicationState | null,
    staff: StaffAuth,
    note: string | null = null
  ) => applicationsRepo(trx).event({ applicationId: app.id, action, from: app.state, to, actorType: 'STAFF', actorUserId: staff.userId, note });

  return {
    detail,

    async list(q: { tab: Tab; q?: string | undefined; category?: string | undefined; cursor?: string | undefined; limit: number }) {
      const newestFirst = q.tab === 'DONE';
      let query = db
        .selectFrom('applications as a')
        .innerJoin('categories as c', 'c.id', 'a.category_id')
        .leftJoin('districts as d', 'd.id', 'a.district_id')
        .leftJoin('applications as dup', 'dup.id', 'a.duplicate_of')
        .leftJoin('staff_members as s', 's.user_id', 'a.assignee_user_id')
        .select([
          'a.id',
          'a.reference',
          'a.full_name',
          'a.email',
          'c.label as category',
          'a.location_kind',
          'd.name as district',
          'a.state',
          'a.submitted_at',
          'a.email_confirmed_at',
          'a.assignee_user_id',
          's.name as assignee_name',
          'dup.reference as dup_reference',
          'a.info_responded_at',
          'a.version',
          sql<string>`a.submitted_at::text`.as('cursor_time'),
        ])
        .where('a.state', 'in', TAB_STATES[q.tab]);
      if (q.q) {
        const like = `%${q.q.replace(/[\\%_]/g, (m) => '\\' + m)}%`;
        query = query.where((eb) =>
          eb.or([eb('a.full_name', 'ilike', like), eb('a.email', 'ilike', like), eb('a.reference', 'ilike', like)])
        );
      }
      if (q.category) query = query.where('c.label', '=', q.category);
      if (q.cursor) {
        const [t, cid] = decodeCursor(q.cursor);
        query = query.where(sql<boolean>`(a.submitted_at, a.id) ${sql.raw(newestFirst ? '<' : '>')} (${t}::timestamptz, ${cid}::uuid)`);
      }
      const dir = newestFirst ? 'desc' : 'asc';
      const rows = await query.orderBy('a.submitted_at', dir).orderBy('a.id', dir).limit(q.limit + 1).execute();
      const page = rows.slice(0, q.limit);
      const last = page.at(-1);
      return {
        items: page.map((r) => ({
          id: r.id,
          reference: r.reference,
          fullName: r.full_name,
          email: r.email,
          category: r.category,
          location: locationLabel(r.location_kind, r.district),
          status: adminStatusOf(r.state),
          state: r.state,
          submittedAt: r.submitted_at.toISOString(),
          emailConfirmed: r.email_confirmed_at !== null,
          assignee: r.assignee_user_id ? { id: r.assignee_user_id, name: r.assignee_name ?? 'Former staff member' } : null,
          possibleDuplicateOf: r.dup_reference,
          creatorReplied: r.state === 'ADDITIONAL_INFORMATION_REQUIRED' && r.info_responded_at !== null,
          version: r.version,
        })),
        nextCursor: rows.length > q.limit && last ? encodeCursor(last.cursor_time, last.id) : null,
      };
    },

    startReview: (id: string, version: number, staff: StaffAuth, meta: { ipHash: Buffer | null; requestId: string }) =>
      act(id, version, staff, meta, 'START_REVIEW', async (trx, app) => {
        await setState(trx, app.id, 'UNDER_REVIEW');
        await event(trx, app, 'START_REVIEW', 'UNDER_REVIEW', staff);
      }),

    approve: (id: string, input: { version: number; note: string }, staff: StaffAuth, meta: { ipHash: Buffer | null; requestId: string }) =>
      act(id, input.version, staff, meta, 'APPROVE', async (trx, app) => {
        if (!app.email_confirmed_at) throw new AppError('EMAIL_NOT_CONFIRMED');
        const items = await trx.selectFrom('review_rubric_items').select('key').where('active', '=', true).execute();
        const checked = (app.rubric ?? {}) as Record<string, boolean>;
        if (items.some((i) => checked[i.key] !== true) && input.note.length < 5)
          throw fieldError('note', 'Explain why you are approving with items unticked.');
        const to = await admission.approve(trx, app, { type: 'STAFF', userId: staff.userId, ipHash: meta.ipHash, requestId: meta.requestId }, input.note || null);
        return { to };
      }),

    requestInfo: (id: string, input: { version: number; message: string }, staff: StaffAuth, meta: { ipHash: Buffer | null; requestId: string }) =>
      act(id, input.version, staff, meta, 'REQUEST_INFO', async (trx, app) => {
        await setState(trx, app.id, 'ADDITIONAL_INFORMATION_REQUIRED', {
          info_request_message: input.message,
          info_requested_at: new Date(),
          info_response: null,
          info_responded_at: null,
        });
        await event(trx, app, 'REQUEST_INFO', 'ADDITIONAL_INFORMATION_REQUIRED', staff, input.message);
        const { token } = await issueToken(trx, { purpose: 'APPLICATION_STATUS', email: app.email, applicationId: app.id });
        await queueEmail(trx, d.email, {
          template: 'application_info_requested',
          to: app.email,
          vars: { fullName: app.full_name, reference: app.reference, message: input.message, statusUrl: linkTo(d.appOrigin, PATHS.status, { token }) },
          related: { type: 'application', id: app.id },
        });
      }),

    reject: (
      id: string,
      input: { version: number; reason: RejectionReason; message: string; internalNote: string; allowReapply: boolean },
      staff: StaffAuth,
      meta: { ipHash: Buffer | null; requestId: string }
    ) =>
      act(id, input.version, staff, meta, 'REJECT', async (trx, app) => {
        if (input.reason === 'DUPLICATE' && app.duplicate_of && !input.internalNote)
          throw fieldError('internalNote', 'Add an internal note when rejecting as a duplicate.');
        const s = await trx.selectFrom('admission_settings').select('resubmit_cooldown_days').executeTakeFirstOrThrow();
        const reapplyFrom = input.allowReapply ? addDays(admission.today(), s.resubmit_cooldown_days) : null;
        await setState(trx, app.id, 'REJECTED', {
          rejection_reason: input.reason,
          decision_message: input.message,
          can_reapply: input.allowReapply,
          resubmit_after: reapplyFrom,
          decided_by: staff.userId,
          decided_at: new Date(),
        });
        await event(trx, app, 'REJECT', 'REJECTED', staff, `Reason: ${input.reason}`);
        if (input.internalNote)
          await trx.insertInto('application_notes').values({ application_id: app.id, author_user_id: staff.userId, body: input.internalNote }).execute();
        await queueEmail(trx, d.email, {
          template: 'application_rejected',
          to: app.email,
          vars: { fullName: app.full_name, reference: app.reference, message: input.message, reapplyFrom },
          related: { type: 'application', id: app.id },
        });
        return { reason: input.reason, allowReapply: input.allowReapply };
      }),

    backToReview: (id: string, version: number, staff: StaffAuth, meta: { ipHash: Buffer | null; requestId: string }) =>
      act(id, version, staff, meta, 'BACK_TO_REVIEW', async (trx, app) => {
        await setState(trx, app.id, 'UNDER_REVIEW');
        await event(trx, app, 'BACK_TO_REVIEW', 'UNDER_REVIEW', staff);
      }),

    reconsider: (id: string, input: { version: number; reason: string }, staff: StaffAuth, meta: { ipHash: Buffer | null; requestId: string }) =>
      act(id, input.version, staff, meta, 'RECONSIDER', async (trx, app) => {
        await setState(trx, app.id, 'UNDER_REVIEW', {
          rejection_reason: null,
          decision_message: null,
          can_reapply: null,
          resubmit_after: null,
          decided_by: null,
          decided_at: null,
        });
        await event(trx, app, 'RECONSIDER', 'UNDER_REVIEW', staff, input.reason);
        return { reason: input.reason };
      }),

    resendConfirmation: (id: string, staff: StaffAuth, meta: { ipHash: Buffer | null; requestId: string }) =>
      act(id, null, staff, meta, 'RESEND_CONFIRMATION', async (trx, app) => {
        if (app.email_confirmed_at) throw new AppError('INVALID_TRANSITION', { message: 'The email is already confirmed.' });
        await d.limiter.hit(LIMITS.resendConfirmation, app.id);
        const { token } = await issueToken(trx, { purpose: 'APPLICATION_CONFIRM', email: app.email, applicationId: app.id });
        await queueEmail(trx, d.email, {
          template: 'application_received',
          to: app.email,
          vars: { fullName: app.full_name, reference: app.reference, confirmUrl: linkTo(d.appOrigin, PATHS.confirm, { token }) },
          related: { type: 'application', id: app.id },
        });
        await event(trx, app, 'RESEND_CONFIRMATION', null, staff);
      }),

    assign: (id: string, input: { version: number; staffId: string | null }, staff: StaffAuth, meta: { ipHash: Buffer | null; requestId: string }) =>
      act(id, input.version, staff, meta, 'ASSIGN', async (trx, app) => {
        if (input.staffId) {
          const m = await trx.selectFrom('staff_members').select(['roles', 'status']).where('user_id', '=', input.staffId).executeTakeFirst();
          const roles = (m?.roles ?? []).filter((r): r is StaffRole => (STAFF_ROLES as readonly string[]).includes(r));
          if (!m || m.status !== 'ACTIVE' || !hasPermission(roles, 'review'))
            throw fieldError('staffId', 'Choose an active team member who can review applications.');
        }
        await trx
          .updateTable('applications')
          .set((eb) => ({ assignee_user_id: input.staffId, version: eb('version', '+', 1) }))
          .where('id', '=', app.id)
          .execute();
        await event(trx, app, 'ASSIGN', null, staff);
        return { assignee: input.staffId };
      }),

    setRubric: (id: string, input: { version: number; checked: Record<string, boolean> }, staff: StaffAuth, meta: { ipHash: Buffer | null; requestId: string }) =>
      act(id, input.version, staff, meta, 'RUBRIC', async (trx, app) => {
        const items = await trx.selectFrom('review_rubric_items').select('key').where('active', '=', true).execute();
        const known = new Set(items.map((i) => i.key));
        const unknown = Object.keys(input.checked).filter((k) => !known.has(k));
        if (unknown.length) throw fieldError('checked', `Unknown checklist item: ${unknown.join(', ')}`);
        const merged = { ...((app.rubric ?? {}) as Record<string, boolean>), ...input.checked };
        await trx
          .updateTable('applications')
          .set((eb) => ({ rubric: JSON.stringify(merged), version: eb('version', '+', 1) }))
          .where('id', '=', app.id)
          .execute();
        return { checked: input.checked };
      }),

    async addNote(id: string, body: string, staff: StaffAuth): Promise<AdminApplicationDetail> {
      const app = await applicationsRepo(db).byId(id);
      if (!app) throw new AppError('NOT_FOUND');
      await db.insertInto('application_notes').values({ application_id: id, author_user_id: staff.userId, body }).execute();
      return detail(id);
    },
  };
}
export type AdminApplicationService = ReturnType<typeof createAdminApplicationService>;
