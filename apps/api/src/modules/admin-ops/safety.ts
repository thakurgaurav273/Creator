import {
  REPORT_REASON_LABELS,
  SAFETY_ACTION_LABELS,
  SAFETY_ACTION_SUBJECT,
  SAFETY_CASE_TYPE_LABELS,
  SAFETY_OPEN_STATUSES,
  SAFETY_STATUSES,
  SAFETY_STATUS_LABELS,
  hasPermission,
  safetyCanDecide,
  safetyDecisionStatus,
  safetyManualMove,
  type AdminReportListQuery,
  type ReportStatus,
  type SafetyAction,
  type SafetyCaseCreateRequest,
  type SafetyCaseListQuery,
  type SafetyCasePatch,
  type SafetyCaseType,
  type SafetyDecisionRequest,
  type SafetySeverity,
  type SafetyStatus,
  type SafetySubjectType,
} from '@grovyn/contracts';
import { sql, type Transaction } from 'kysely';
import type { z } from 'zod';
import type { Database } from '../../db/schema';
import type { ServiceDeps } from '../../deps';
import { audit } from '../../lib/audit';
import { maskEmail } from '../../lib/crypto';
import { AppError, fieldError } from '../../lib/errors';
import { decodeCursor, page } from '../../lib/pagination';
import type { StaffAuth } from '../../lib/routes';
import { queueEmail } from '../email/queue';
import { hideProfile, suspendUser } from './creators';

// Trust and safety (FRONTEND_CONTRACT §4.4 SafetyView; ADR-017). Reports from creators and visitors land in a queue;
// staff group them into cases, work the case and record a decision with a reason. Decisions have real effects:
// a warning email, a piece of work made private, the profile taken down, the account suspended (step-up), or a
// brand's email blocked from future enquiries. Linked reports close with the case.

type Trx = Transaction<Database>;
type Db = ServiceDeps['db'];
type Meta = { ipHash: Buffer | null; requestId: string };
type In<T extends z.ZodType> = z.infer<T>;
interface Decision {
  action: SafetyAction;
  reason: string;
  by: string | null;
  at: string;
  contentId: string | null;
}

const reportQuery = (q: Trx | Db) =>
  q
    .selectFrom('reports as r')
    .leftJoin('safety_case_reports as cr', 'cr.report_id', 'r.id')
    .leftJoin('safety_cases as sc', 'sc.id', 'cr.case_id')
    .select([
      'r.id',
      'r.target_type',
      'r.target_id',
      'r.reason',
      'r.details',
      'r.status',
      'r.reporter_user_id',
      'r.reporter_email',
      'r.resolution_note',
      'r.created_at',
      'sc.id as case_id',
      'sc.reference as case_reference',
      sql<string>`r.created_at::text`.as('k'),
      // What was reported, as staff need to see it.
      sql<string | null>`CASE r.target_type
        WHEN 'CREATOR' THEN (SELECT c.display_name || ' (' || c.slug || ')' FROM creators c WHERE c.id = r.target_id)
        WHEN 'BRAND_ENQUIRY' THEN (SELECT e.org_name || ' (' || e.reference || ')' FROM brand_enquiries e WHERE e.id = r.target_id)
        WHEN 'CONNECTION_REQUEST' THEN (SELECT 'Connection request from ' || c.display_name FROM connections x
                                        JOIN creators c ON c.id = x.requester_id WHERE x.id = r.target_id)
        WHEN 'COLLAB_REQUEST' THEN (SELECT 'Collaboration request from ' || c.display_name FROM collab_requests x
                                    JOIN creators c ON c.id = x.requester_id WHERE x.id = r.target_id)
      END`.as('target_label'),
      sql<string | null>`(SELECT c.display_name FROM creators c WHERE c.user_id = r.reporter_user_id)`.as(
        'reporter_name'
      ),
    ]);
type ReportRow = Awaited<ReturnType<ReturnType<typeof reportQuery>['executeTakeFirstOrThrow']>>;
const reportDto = (r: ReportRow) => ({
  id: r.id,
  targetType: r.target_type,
  targetId: r.target_id,
  targetLabel: r.target_label ?? 'Removed',
  reason: r.reason,
  reasonLabel: (REPORT_REASON_LABELS as Record<string, string>)[r.reason] ?? r.reason,
  details: r.details,
  status: r.status as ReportStatus,
  reporter: r.reporter_user_id
    ? `Creator: ${r.reporter_name ?? 'deleted account'}`
    : r.reporter_email
      ? maskEmail(r.reporter_email)
      : 'Visitor',
  createdAt: r.created_at.toISOString(),
  case: r.case_id ? { id: r.case_id, reference: r.case_reference as string } : null,
  resolutionNote: r.resolution_note,
});

const caseQuery = (q: Trx | Db) =>
  q
    .selectFrom('safety_cases as sc')
    .leftJoin('staff_members as s', 's.user_id', 'sc.owner_user_id')
    .select([
      'sc.id',
      'sc.reference',
      'sc.type',
      'sc.severity',
      'sc.status',
      'sc.subject_type',
      'sc.subject_id',
      'sc.subject_label',
      'sc.reporter_label',
      'sc.owner_user_id',
      's.name as owner_name',
      'sc.evidence',
      'sc.decision',
      'sc.version',
      'sc.created_at',
      sql<string>`sc.created_at::text`.as('k'),
    ]);
type CaseRow = Awaited<ReturnType<ReturnType<typeof caseQuery>['executeTakeFirstOrThrow']>>;
const caseSummary = (r: CaseRow) => ({
  id: r.id,
  reference: r.reference,
  type: r.type as SafetyCaseType,
  typeLabel: SAFETY_CASE_TYPE_LABELS[r.type as SafetyCaseType],
  severity: r.severity,
  status: r.status,
  statusLabel: SAFETY_STATUS_LABELS[r.status],
  subject: { type: r.subject_type, id: r.subject_id, label: r.subject_label },
  reporter: r.reporter_label,
  owner: r.owner_user_id ? { id: r.owner_user_id, name: r.owner_name ?? 'Former staff' } : null,
  openedAt: r.created_at.toISOString(),
  version: r.version,
});

export function createSafetyService(d: ServiceDeps) {
  const { db } = d;

  const record = (
    trx: Trx | Db,
    staff: StaffAuth,
    action: string,
    subjectType: string,
    id: string,
    meta: Meta,
    details: Record<string, unknown>
  ) =>
    audit(trx, {
      actorType: 'STAFF',
      actorUserId: staff.userId,
      category: 'DECISIONS',
      action,
      subjectType,
      subjectId: id,
      details,
      ipHash: meta.ipHash,
      requestId: meta.requestId,
    });

  async function caseDetail(q: Trx | Db, id: string) {
    const r = await caseQuery(q).where('sc.id', '=', id).executeTakeFirst();
    if (!r) throw new AppError('NOT_FOUND');
    const reports = await reportQuery(q).where('cr.case_id', '=', id).orderBy('r.created_at').execute();
    const dec = r.decision as Decision | null;
    const by = dec?.by
      ? await q.selectFrom('staff_members').select('name').where('user_id', '=', dec.by).executeTakeFirst()
      : undefined;
    const status: SafetyStatus = r.status;
    return {
      ...caseSummary(r),
      evidence: r.evidence,
      reports: reports.map(reportDto),
      decision: dec
        ? {
            action: dec.action,
            actionLabel: SAFETY_ACTION_LABELS[dec.action],
            reason: dec.reason,
            by: dec.by ? { id: dec.by, name: by?.name ?? 'Former staff' } : null,
            at: dec.at,
            contentId: dec.contentId,
          }
        : null,
      allowedStatuses: SAFETY_STATUSES.filter((s) => safetyManualMove(status, s)),
      canDecide: safetyCanDecide(status),
    };
  }

  async function subjectLabel(trx: Trx, type: SafetySubjectType, id: string | undefined, given: string | undefined) {
    if (type === 'CREATOR') {
      const c = await trx
        .selectFrom('creators')
        .select(['display_name', 'slug'])
        .where('id', '=', id as string)
        .executeTakeFirst();
      if (!c) throw fieldError('subjectId', 'That creator does not exist.');
      return `${c.display_name} (${c.slug})`;
    }
    if (type === 'BRAND_ENQUIRY') {
      const e = await trx
        .selectFrom('brand_enquiries')
        .select(['org_name', 'reference'])
        .where('id', '=', id as string)
        .executeTakeFirst();
      if (!e) throw fieldError('subjectId', 'That enquiry does not exist.');
      return `${e.org_name} (${e.reference})`;
    }
    return given as string;
  }

  /** Carries out the decision; returns the content id for REMOVE_CONTENT. */
  async function apply(
    trx: Trx,
    c: { subject_id: string | null; reference: string },
    caseId: string,
    b: In<typeof SafetyDecisionRequest>,
    staff: StaffAuth
  ): Promise<string | null> {
    const subject = c.subject_id as string;
    switch (b.action) {
      case 'WARNING': {
        const cr = await trx
          .selectFrom('creators as cr')
          .innerJoin('users as u', 'u.id', 'cr.user_id')
          .select(['cr.display_name', 'u.email', 'u.status'])
          .where('cr.id', '=', subject)
          .executeTakeFirst();
        if (!cr) throw new AppError('NOT_FOUND');
        if (cr.status !== 'DELETED')
          await queueEmail(trx, d.email, {
            template: 'safety_warning',
            to: cr.email,
            vars: {
              displayName: cr.display_name,
              reference: c.reference,
              reason: b.reason,
              guidelinesNote:
                'Our community guidelines ask every creator to show their own work, use accurate information and respect others.',
            },
            related: { type: 'safety_case', id: caseId },
          });
        return null;
      }
      case 'REMOVE_CONTENT': {
        const item = await trx
          .updateTable('portfolio_items')
          .set({ visibility: 'PRIVATE', is_featured: false })
          .where('id', '=', b.portfolioItemId as string)
          .where('creator_id', '=', subject)
          .returning('id')
          .executeTakeFirst();
        if (!item) throw fieldError('portfolioItemId', "That piece of work is not on this creator's profile.");
        await trx.updateTable('creators').set({ public_updated_at: new Date() }).where('id', '=', subject).execute();
        return item.id;
      }
      case 'UNPUBLISH_PROFILE':
        await hideProfile(trx, d, subject, b.reason, staff, null);
        return null;
      case 'SUSPEND_ACCOUNT': {
        const cr = await trx.selectFrom('creators').select('user_id').where('id', '=', subject).executeTakeFirst();
        if (!cr) throw new AppError('NOT_FOUND');
        await suspendUser(trx, d, cr.user_id, b.reason, staff);
        return null;
      }
      case 'BLOCK_BRAND': {
        const e = await trx
          .selectFrom('brand_enquiries')
          .select(['email', 'status'])
          .where('id', '=', subject)
          .forUpdate()
          .executeTakeFirst();
        if (!e) throw new AppError('NOT_FOUND');
        await trx
          .insertInto('blocked_enquiry_emails')
          .values({ email: e.email, reason: b.reason, blocked_by: staff.userId })
          .onConflict((oc) => oc.column('email').doNothing())
          .execute();
        const closed = e.status === 'CLOSED' || e.status === 'NOT_QUALIFIED';
        await trx
          .updateTable('brand_enquiries')
          .set(
            closed
              ? { blocked: true, version: sql`version + 1` }
              : {
                  blocked: true,
                  status: 'NOT_QUALIFIED',
                  close_reason: 'SPAM',
                  closed_at: new Date(),
                  version: sql`version + 1`,
                }
          )
          .where('id', '=', subject)
          .execute();
        await trx
          .insertInto('brand_enquiry_events')
          .values({
            enquiry_id: subject,
            action: 'blocked',
            from_status: e.status,
            to_status: closed ? e.status : 'NOT_QUALIFIED',
            actor_user_id: staff.userId,
            note: c.reference,
          })
          .execute();
        return null;
      }
      case 'NO_ACTION':
        return null;
    }
  }

  return {
    async listReports(q: In<typeof AdminReportListQuery>) {
      let query = reportQuery(db);
      if (q.status) query = query.where('r.status', '=', q.status);
      if (q.targetType) query = query.where('r.target_type', '=', q.targetType);
      if (q.cursor) {
        const [k, id] = decodeCursor(q.cursor, ['timestamp', 'uuid']);
        query = query.where(sql<boolean>`(r.created_at, r.id) < (${k}::timestamptz, ${id}::uuid)`);
      }
      const rows = await query
        .orderBy('r.created_at', 'desc')
        .orderBy('r.id', 'desc')
        .limit(q.limit + 1)
        .execute();
      const p = page(rows, q.limit, (r) => [r.k, r.id]);
      return { items: p.items.map(reportDto), nextCursor: p.nextCursor };
    },

    /** Dismiss a report that is not part of a case (a case closes its reports when it is decided). */
    async dismissReport(id: string, note: string, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const r = await trx
          .selectFrom('reports as r')
          .leftJoin('safety_case_reports as cr', 'cr.report_id', 'r.id')
          .select(['r.id', 'r.status', 'cr.case_id'])
          .where('r.id', '=', id)
          .forUpdate('r')
          .executeTakeFirst();
        if (!r) throw new AppError('NOT_FOUND');
        if (r.case_id || (r.status !== 'OPEN' && r.status !== 'IN_REVIEW')) throw new AppError('INVALID_TRANSITION');
        await trx
          .updateTable('reports')
          .set({ status: 'DISMISSED', resolution_note: note, resolved_by: staff.userId })
          .where('id', '=', id)
          .execute();
        await record(trx, staff, 'report.dismiss', 'report', id, meta, { note });
      });
      return reportDto(await reportQuery(db).where('r.id', '=', id).executeTakeFirstOrThrow());
    },

    async listCases(q: In<typeof SafetyCaseListQuery>) {
      let query = caseQuery(db);
      if (q.filter === 'open') query = query.where('sc.status', 'in', SAFETY_OPEN_STATUSES);
      if (q.filter === 'closed') query = query.where('sc.status', 'in', ['ACTION_TAKEN', 'DISMISSED']);
      if (q.cursor) {
        const [k, id] = decodeCursor(q.cursor, ['timestamp', 'uuid']);
        query = query.where(sql<boolean>`(sc.created_at, sc.id) < (${k}::timestamptz, ${id}::uuid)`);
      }
      const rows = await query
        .orderBy('sc.created_at', 'desc')
        .orderBy('sc.id', 'desc')
        .limit(q.limit + 1)
        .execute();
      const p = page(rows, q.limit, (r) => [r.k, r.id]);
      return { items: p.items.map(caseSummary), nextCursor: p.nextCursor };
    },

    getCase: (id: string) => caseDetail(db, id),

    /** New case, optionally from reports (they move to IN_REVIEW and are linked to the case). */
    async createCase(b: In<typeof SafetyCaseCreateRequest>, staff: StaffAuth, meta: Meta) {
      const id = await db.transaction().execute(async (trx) => {
        const label = await subjectLabel(trx, b.subjectType, b.subjectId, b.subjectLabel);
        const c = await trx
          .insertInto('safety_cases')
          .values({
            type: b.type,
            severity: b.severity,
            subject_type: b.subjectType,
            subject_id: b.subjectId ?? null,
            subject_label: label,
            reporter_label: b.reporterLabel ?? null,
            evidence: JSON.stringify(b.evidence),
            created_by: staff.userId,
            owner_user_id: staff.userId,
          })
          .returning(['id', 'reference'])
          .executeTakeFirstOrThrow();
        if (b.reportIds.length) {
          const rs = await trx
            .selectFrom('reports as r')
            .leftJoin('safety_case_reports as cr', 'cr.report_id', 'r.id')
            .select(['r.id', 'r.status', 'cr.case_id'])
            .where('r.id', 'in', b.reportIds)
            .forUpdate('r')
            .execute();
          if (rs.length !== b.reportIds.length) throw fieldError('reportIds', 'Some of these reports do not exist.');
          if (rs.some((r) => r.case_id || (r.status !== 'OPEN' && r.status !== 'IN_REVIEW')))
            throw fieldError('reportIds', 'Some of these reports are already part of a case or closed.');
          await trx
            .insertInto('safety_case_reports')
            .values(b.reportIds.map((r) => ({ case_id: c.id, report_id: r })))
            .execute();
          await trx.updateTable('reports').set({ status: 'IN_REVIEW' }).where('id', 'in', b.reportIds).execute();
        }
        await record(trx, staff, 'safety.case_create', 'safety_case', c.id, meta, {
          reference: c.reference,
          type: b.type,
          severity: b.severity,
          reports: b.reportIds.length,
        });
        return c.id;
      });
      return caseDetail(db, id);
    },

    async patchCase(id: string, b: In<typeof SafetyCasePatch>, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const c = await trx
          .selectFrom('safety_cases')
          .select(['status', 'version', 'owner_user_id', 'severity', 'evidence', 'reference'])
          .where('id', '=', id)
          .forUpdate()
          .executeTakeFirst();
        if (!c) throw new AppError('NOT_FOUND');
        if (c.version !== b.version) throw new AppError('VERSION_CONFLICT', { details: { currentVersion: c.version } });
        const set: {
          status?: SafetyStatus;
          owner_user_id?: string | null;
          severity?: SafetySeverity;
          evidence?: string;
        } = {};
        const changes: Record<string, unknown> = {};
        if (b.status && b.status !== c.status) {
          if (!safetyManualMove(c.status, b.status)) throw new AppError('INVALID_TRANSITION');
          set.status = b.status;
          changes.status = { from: c.status, to: b.status };
        }
        if (b.ownerId !== undefined && b.ownerId !== c.owner_user_id) {
          if (b.ownerId) {
            const o = await trx
              .selectFrom('staff_members')
              .select(['roles', 'status'])
              .where('user_id', '=', b.ownerId)
              .executeTakeFirst();
            if (!o || o.status !== 'ACTIVE' || !hasPermission(o.roles as StaffAuth['roles'], 'safety'))
              throw fieldError('ownerId', 'Choose a team member who works on trust and safety.');
          }
          set.owner_user_id = b.ownerId;
          changes.owner = b.ownerId;
        }
        if (b.severity && b.severity !== c.severity) {
          set.severity = b.severity;
          changes.severity = b.severity;
        }
        if (b.addEvidence?.length) {
          const all = [...c.evidence, ...b.addEvidence];
          if (all.length > 50) throw fieldError('addEvidence', 'A case holds up to 50 pieces of evidence.');
          set.evidence = JSON.stringify(all);
          changes.evidenceAdded = b.addEvidence.length;
        }
        if (!Object.keys(set).length) return;
        await trx
          .updateTable('safety_cases')
          .set({ ...set, version: sql`version + 1` })
          .where('id', '=', id)
          .execute();
        await record(trx, staff, 'safety.case_update', 'safety_case', id, meta, { reference: c.reference, ...changes });
      });
      return caseDetail(db, id);
    },

    /** Records the decision and applies it. Suspending an account needs a fresh step-up. */
    async decide(id: string, b: In<typeof SafetyDecisionRequest>, staff: StaffAuth, meta: Meta) {
      if (b.action === 'SUSPEND_ACCOUNT' && !(staff.stepUpUntil && staff.stepUpUntil.getTime() > Date.now()))
        throw new AppError('STEP_UP_REQUIRED');
      await db.transaction().execute(async (trx) => {
        const c = await trx
          .selectFrom('safety_cases')
          .select(['status', 'version', 'subject_type', 'subject_id', 'reference'])
          .where('id', '=', id)
          .forUpdate()
          .executeTakeFirst();
        if (!c) throw new AppError('NOT_FOUND');
        if (c.version !== b.version) throw new AppError('VERSION_CONFLICT', { details: { currentVersion: c.version } });
        if (!safetyCanDecide(c.status)) throw new AppError('INVALID_TRANSITION');
        if (!SAFETY_ACTION_SUBJECT[b.action].includes(c.subject_type))
          throw fieldError('action', `${SAFETY_ACTION_LABELS[b.action]} does not apply to this case's subject.`);
        const contentId = await apply(trx, c, id, b, staff);
        const decision: Decision = {
          action: b.action,
          reason: b.reason,
          by: staff.userId,
          at: new Date().toISOString(),
          contentId,
        };
        await trx
          .updateTable('safety_cases')
          .set({
            status: safetyDecisionStatus(b.action),
            decision: JSON.stringify(decision),
            version: sql`version + 1`,
          })
          .where('id', '=', id)
          .execute();
        await trx
          .updateTable('reports')
          .set({
            status: b.action === 'NO_ACTION' ? 'DISMISSED' : 'ACTIONED',
            resolution_note: b.reason,
            resolved_by: staff.userId,
          })
          .where(sql<boolean>`id IN (SELECT report_id FROM safety_case_reports WHERE case_id = ${id})`)
          .execute();
        await record(trx, staff, 'safety.decision', 'safety_case', id, meta, {
          reference: c.reference,
          action: b.action,
          reason: b.reason,
          subject: { type: c.subject_type, id: c.subject_id },
          ...(contentId ? { contentId } : {}),
        });
      });
      return caseDetail(db, id);
    },
  };
}
export type SafetyService = ReturnType<typeof createSafetyService>;
