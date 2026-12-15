import {
  AUTOMATION_OPTIONS,
  FEEDBACK_KIND_LABELS,
  INTEREST_FEATURES,
  hasPermission,
  type AdminAuditQuery,
  type AdminEmailLogQuery,
  type AdminInboxQuery,
  type AdminOverviewQuery,
} from '@grovyn/contracts';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ServiceDeps } from '../../deps';
import { audit } from '../../lib/audit';
import { decrypt } from '../../lib/crypto';
import { DEFAULT_TIMEZONE, dateIn } from '../../lib/dates';
import { AppError } from '../../lib/errors';
import { enqueue } from '../../jobs/runner';
import { RECURRING } from '../../jobs/recurring';
import { decodeCursor, page } from '../../lib/pagination';
import { LIMITS } from '../../lib/rate-limit';
import type { StaffAuth } from '../../lib/routes';
import { EMAIL_JOB, EMAIL_MAX_ATTEMPTS, queueEmail } from '../email/queue';
import { TEMPLATE_SAMPLES } from '../email/samples';
import { render, TEMPLATES, type TemplateKey } from '../email/templates';

// Admin console operations (FRONTEND_CONTRACT §4.4 Overview, Emails and alerts, Audit log, Insights, Waiting room
// health; ADR-017). Every number is counted from the database now; anything not measured is reported as UNKNOWN
// (Q27). The email retry and "Send test to me" report what really happened: a queued email, not a sent one.

type Meta = { ipHash: Buffer | null; requestId: string };
type In<T extends z.ZodType> = z.infer<T>;
type Health = { name: string; status: 'OK' | 'DEGRADED' | 'DOWN' | 'UNKNOWN'; detail: string };
type SearchItem = {
  kind: 'APPLICATION' | 'CREATOR' | 'ENQUIRY' | 'CASE';
  id: string;
  title: string;
  subtitle: string | null;
  route: string;
};
const n = (v: unknown) => Number(v ?? 0);
const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (m) => '\\' + m)}%`;

function rangeStart(range: 'today' | '7' | '30' | 'all', now = new Date()): Date {
  if (range === 'all') return new Date(0);
  if (range === 'today') return new Date(`${dateIn(DEFAULT_TIMEZONE, now)}T00:00:00+05:30`);
  return new Date(now.getTime() - Number(range) * 86_400_000);
}

export function createOpsService(d: ServiceDeps) {
  const { db } = d;

  return {
    async overview(q: In<typeof AdminOverviewQuery>) {
      const from = rangeStart(q.range);
      const today = dateIn(DEFAULT_TIMEZONE);
      const c = (
        await sql<Record<string, number | string | null>>`
        SELECT
          (SELECT count(*) FROM applications WHERE submitted_at >= ${from}) AS apps_received,
          (SELECT count(*) FROM applications WHERE decided_at >= ${from}) AS decisions,
          (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM decided_at - submitted_at) / 3600)
             FROM applications WHERE decided_at >= ${from}) AS median_hours,
          (SELECT count(*) FROM brand_enquiries WHERE created_at >= ${from}) AS enquiries,
          (SELECT count(*) FROM applications WHERE state = 'APPLICATION_SUBMITTED') AS new_apps,
          (SELECT count(*) FROM applications WHERE state = 'UNDER_REVIEW') AS under_review,
          (SELECT count(*) FROM applications WHERE state = 'ADDITIONAL_INFORMATION_REQUIRED') AS awaiting_info,
          (SELECT count(*) FROM creators c JOIN users u ON u.id = c.user_id
            WHERE c.profile_status = 'DRAFT' AND u.status <> 'DELETED') AS setup_pending,
          (SELECT count(*) FROM creators c WHERE c.profile_status = 'IN_REVIEW'
              OR (c.profile_status = 'PUBLISHED'
                  AND EXISTS (SELECT 1 FROM profile_edits e WHERE e.creator_id = c.id AND e.reviewed_at IS NULL))) AS to_check,
          (SELECT count(*) FROM creators c JOIN users u ON u.id = c.user_id
            WHERE c.profile_status = 'PUBLISHED' AND u.status = 'ACTIVE') AS published,
          (SELECT count(*) FROM creators c JOIN users u ON u.id = c.user_id WHERE u.status = 'SUSPENDED') AS suspended,
          (SELECT count(*) FROM brand_enquiries
            WHERE follow_up_on < ${today}::date AND status NOT IN ('CONVERTED', 'CLOSED', 'NOT_QUALIFIED')) AS overdue,
          (SELECT count(*) FROM applications
            WHERE state = 'APPLICATION_SUBMITTED' AND submitted_at < now() - interval '48 hours') AS waiting_48h,
          (SELECT count(*) FROM brand_enquiries WHERE status = 'NEW' AND owner_staff_id IS NULL) AS unowned,
          (SELECT count(*) FROM safety_cases
            WHERE severity = 'HIGH' AND status IN ('OPEN', 'INVESTIGATING', 'APPEALED')) AS high_cases,
          (SELECT count(*) FROM email_log WHERE status IN ('FAILED', 'BOUNCED', 'COMPLAINED')) AS email_problems,
          (SELECT count(*) FROM privacy_requests WHERE status IN ('OPEN', 'IN_PROGRESS', 'ON_HOLD')) AS privacy_open,
          (SELECT count(*) FROM applications a
            WHERE a.submitted_at >= ${from} AND a.state <> 'APPLICATION_SUBMITTED') AS f_reviewed,
          (SELECT count(*) FROM applications a WHERE a.submitted_at >= ${from} AND a.approved_at IS NOT NULL) AS f_approved,
          (SELECT count(*) FROM applications a JOIN creators c ON c.application_id = a.id
            WHERE a.submitted_at >= ${from} AND c.first_published_at IS NOT NULL) AS f_published,
          (SELECT count(*) FROM brand_enquiries e WHERE e.created_at >= ${from} AND (e.contacted_at IS NOT NULL
             OR e.status IN ('CONTACTED', 'QUALIFIED', 'IN_DISCUSSION', 'CONVERTED')
             OR EXISTS (SELECT 1 FROM brand_enquiry_events v WHERE v.enquiry_id = e.id
                        AND v.to_status IN ('CONTACTED', 'QUALIFIED', 'IN_DISCUSSION', 'CONVERTED')))) AS f_contacted,
          (SELECT count(*) FROM brand_enquiries e WHERE e.created_at >= ${from}
             AND (e.status IN ('QUALIFIED', 'IN_DISCUSSION', 'CONVERTED')
             OR EXISTS (SELECT 1 FROM brand_enquiry_events v WHERE v.enquiry_id = e.id
                        AND v.to_status IN ('QUALIFIED', 'IN_DISCUSSION', 'CONVERTED')))) AS f_qualified,
          (SELECT count(*) FROM brand_enquiries e WHERE e.created_at >= ${from} AND (e.status = 'CONVERTED'
             OR EXISTS (SELECT 1 FROM brand_enquiry_events v WHERE v.enquiry_id = e.id AND v.to_status = 'CONVERTED'))) AS f_converted
      `.execute(db)
      ).rows[0] as Record<string, number | string | null>;
      const supply = await sql<{ category: string; published: number; enquiries: number }>`
        SELECT cat.label AS category,
               (SELECT count(*)::int FROM creators c JOIN users u ON u.id = c.user_id
                 WHERE c.primary_category_id = cat.id AND c.profile_status = 'PUBLISHED' AND u.status = 'ACTIVE') AS published,
               (SELECT count(*)::int FROM brand_enquiries e
                 WHERE e.creator_category_id = cat.id AND e.created_at >= ${from}) AS enquiries
        FROM categories cat
        ORDER BY enquiries DESC, published DESC, cat.sort_order
        LIMIT 7
      `.execute(db);
      const cities = await sql<{ city: string; published: number }>`
        SELECT min(btrim(c.city)) AS city, count(*)::int AS published
        FROM creators c JOIN users u ON u.id = c.user_id
        WHERE c.profile_status = 'PUBLISHED' AND u.status = 'ACTIVE' AND coalesce(btrim(c.city), '') <> ''
        GROUP BY lower(btrim(c.city))
        ORDER BY published DESC, city
        LIMIT 10
      `.execute(db);
      const attention = [
        {
          key: 'applications_waiting',
          label: 'Applications waiting more than 48 hours',
          count: n(c.waiting_48h),
          urgent: true,
          route: 'review',
        },
        {
          key: 'profiles_to_check',
          label: 'Profiles waiting for a check',
          count: n(c.to_check),
          urgent: false,
          route: 'profiles',
        },
        {
          key: 'overdue_follow_ups',
          label: 'Brand follow-ups overdue',
          count: n(c.overdue),
          urgent: false,
          route: 'leads',
        },
        {
          key: 'unowned_enquiries',
          label: 'New enquiries with no owner',
          count: n(c.unowned),
          urgent: false,
          route: 'leads',
        },
        {
          key: 'high_cases',
          label: 'High-severity safety cases open',
          count: n(c.high_cases),
          urgent: true,
          route: 'safety',
        },
        {
          key: 'email_problems',
          label: 'Emails failed, bounced or reported',
          count: n(c.email_problems),
          urgent: false,
          route: 'email',
        },
        {
          key: 'privacy_open',
          label: 'Privacy requests open',
          count: n(c.privacy_open),
          urgent: false,
          route: 'privacy',
        },
      ].filter((x) => x.count > 0);
      return {
        range: q.range,
        activity: {
          applicationsReceived: n(c.apps_received),
          decisionsMade: n(c.decisions),
          medianHoursToDecision: c.median_hours === null ? null : Math.round(Number(c.median_hours) * 10) / 10,
          enquiriesReceived: n(c.enquiries),
        },
        backlog: {
          newApplications: n(c.new_apps),
          underReview: n(c.under_review),
          awaitingCreatorInfo: n(c.awaiting_info),
          profileSetupPending: n(c.setup_pending),
          profilesToCheck: n(c.to_check),
          publishedProfiles: n(c.published),
          suspended: n(c.suspended),
          overdueFollowUps: n(c.overdue),
        },
        attention,
        funnels: {
          applications: {
            received: n(c.apps_received),
            reviewed: n(c.f_reviewed),
            approved: n(c.f_approved),
            published: n(c.f_published),
          },
          enquiries: {
            received: n(c.enquiries),
            contacted: n(c.f_contacted),
            qualified: n(c.f_qualified),
            converted: n(c.f_converted),
          },
        },
        supplyDemand: supply.rows.map((r) => ({
          category: r.category,
          publishedCreators: r.published,
          enquiries: r.enquiries,
          gap: r.enquiries > r.published,
        })),
        citySupply: cities.rows.map((r) => ({ city: r.city, publishedCreators: r.published })),
      };
    },

    /** Command palette: applications, creators, enquiries and cases the staff member may see. */
    async search(q: string, staff: StaffAuth) {
      if (!q) return { items: [] };
      const like = likePattern(q);
      const items: SearchItem[] = [];
      if (hasPermission(staff.roles, 'review')) {
        const apps = await db
          .selectFrom('applications')
          .select(['id', 'full_name', 'reference', 'state'])
          .where((eb) =>
            eb.or([eb('full_name', 'ilike', like), eb('reference', 'ilike', like), eb(sql`email::text`, 'ilike', like)])
          )
          .orderBy('submitted_at', 'desc')
          .limit(5)
          .execute();
        for (const a of apps)
          items.push({
            kind: 'APPLICATION',
            id: a.id,
            title: a.full_name,
            subtitle: `${a.reference} · ${a.state}`,
            route: `review/${a.id}`,
          });
        const cr = await db
          .selectFrom('creators')
          .select(['id', 'display_name', 'slug'])
          .where((eb) =>
            eb.or([eb('display_name', 'ilike', like), eb('slug', 'ilike', like), eb(sql`id::text`, 'ilike', like)])
          )
          .orderBy('created_at', 'desc')
          .limit(5)
          .execute();
        for (const x of cr)
          items.push({ kind: 'CREATOR', id: x.id, title: x.display_name, subtitle: x.slug, route: `creators/${x.id}` });
      }
      if (hasPermission(staff.roles, 'leads')) {
        const e = await db
          .selectFrom('brand_enquiries')
          .select(['id', 'org_name', 'reference', 'status'])
          .where((eb) => eb.or([eb('org_name', 'ilike', like), eb('reference', 'ilike', like)]))
          .orderBy('created_at', 'desc')
          .limit(5)
          .execute();
        for (const x of e)
          items.push({
            kind: 'ENQUIRY',
            id: x.id,
            title: x.org_name,
            subtitle: `${x.reference} · ${x.status}`,
            route: `leads/${x.id}`,
          });
      }
      if (hasPermission(staff.roles, 'safety')) {
        const cs = await db
          .selectFrom('safety_cases')
          .select(['id', 'reference', 'subject_label', 'status'])
          .where((eb) => eb.or([eb('reference', 'ilike', like), eb('subject_label', 'ilike', like)]))
          .orderBy('created_at', 'desc')
          .limit(5)
          .execute();
        for (const x of cs)
          items.push({
            kind: 'CASE',
            id: x.id,
            title: `${x.reference} · ${x.subject_label}`,
            subtitle: x.status,
            route: `safety/${x.id}`,
          });
      }
      return { items };
    },

    async insights() {
      const rows = await sql<{
        category: string;
        published: number;
        enquiries: number;
        approved: number;
        decided: number;
      }>`
        SELECT cat.label AS category,
               (SELECT count(*)::int FROM creators c JOIN users u ON u.id = c.user_id
                 WHERE c.primary_category_id = cat.id AND c.profile_status = 'PUBLISHED' AND u.status = 'ACTIVE') AS published,
               (SELECT count(*)::int FROM brand_enquiries e WHERE e.creator_category_id = cat.id) AS enquiries,
               (SELECT count(*)::int FROM applications a WHERE a.category_id = cat.id AND a.approved_at IS NOT NULL) AS approved,
               (SELECT count(*)::int FROM applications a WHERE a.category_id = cat.id
                 AND (a.approved_at IS NOT NULL OR a.state = 'REJECTED')) AS decided
        FROM categories cat
        ORDER BY cat.sort_order
      `.execute(db);
      const age = (
        await sql<{ a: number; b: number; c: number }>`
          SELECT count(*) FILTER (WHERE submitted_at >= now() - interval '24 hours')::int AS a,
                 count(*) FILTER (WHERE submitted_at < now() - interval '24 hours'
                                    AND submitted_at >= now() - interval '48 hours')::int AS b,
                 count(*) FILTER (WHERE submitted_at < now() - interval '48 hours')::int AS c
          FROM applications WHERE state = 'APPLICATION_SUBMITTED'
        `.execute(db)
      ).rows[0] ?? { a: 0, b: 0, c: 0 };
      return {
        supplyDemand: rows.rows.map((r) => ({
          category: r.category,
          publishedCreators: r.published,
          enquiries: r.enquiries,
          approvalRate: r.decided ? Math.round((r.approved / r.decided) * 1000) / 1000 : null,
          recruitHere: r.enquiries > r.published,
        })),
        backlogAge: { under24h: age.a, from24to48h: age.b, over48h: age.c },
      };
    },

    /** Measured now, or UNKNOWN (Q27: "Unknown means not measured. Values are never estimated."). */
    async health() {
      const checks: Health[] = [];
      const t0 = performance.now();
      await sql`SELECT 1`.execute(db);
      const ms = Math.round(performance.now() - t0);
      checks.push({ name: 'Database', status: ms < 200 ? 'OK' : 'DEGRADED', detail: `Responded in ${ms} ms just now` });
      const last = await db
        .selectFrom('jobs')
        .select(sql<Date | null>`max(finished_at)`.as('at'))
        .where('status', '=', 'SUCCEEDED')
        .where(
          'type',
          'in',
          RECURRING.map((r) => r.type)
        )
        .executeTakeFirst();
      if (!last?.at)
        checks.push({ name: 'Background worker', status: 'UNKNOWN', detail: 'No finished scheduled job yet' });
      else {
        const mins = Math.round((Date.now() - last.at.getTime()) / 60_000);
        checks.push({
          name: 'Background worker',
          status: mins <= 5 ? 'OK' : mins <= 60 ? 'DEGRADED' : 'DOWN',
          detail: `Last scheduled job finished ${mins} minute${mins === 1 ? '' : 's'} ago`,
        });
      }
      const queue = await db
        .selectFrom('jobs')
        .select([sql<number>`count(*)::int`.as('n'), sql<Date | null>`min(run_at)`.as('oldest')])
        .where('status', '=', 'QUEUED')
        .where('run_at', '<=', new Date())
        .executeTakeFirstOrThrow();
      const oldestMin = queue.oldest ? Math.round((Date.now() - queue.oldest.getTime()) / 60_000) : 0;
      checks.push({
        name: 'Job queue',
        status: oldestMin > 10 ? 'DEGRADED' : 'OK',
        detail: queue.n ? `${queue.n} ready to run; oldest waiting ${oldestMin} min` : 'Nothing waiting',
      });
      const mail = await db
        .selectFrom('email_log')
        .select([
          sql<number>`count(*) FILTER (WHERE status = 'SENT')::int`.as('sent'),
          sql<number>`count(*) FILTER (WHERE status IN ('FAILED', 'BOUNCED', 'COMPLAINED'))::int`.as('bad'),
        ])
        .where('created_at', '>=', new Date(Date.now() - 86_400_000))
        .executeTakeFirstOrThrow();
      checks.push(
        mail.sent + mail.bad === 0
          ? { name: 'Email delivery', status: 'UNKNOWN', detail: 'No emails in the last 24 hours' }
          : {
              name: 'Email delivery',
              status: mail.bad === 0 ? 'OK' : 'DEGRADED',
              detail: `Last 24 hours: ${mail.sent} sent, ${mail.bad} failed, bounced or reported`,
            }
      );
      checks.push({ name: 'File storage', status: 'UNKNOWN', detail: 'Not measured' });
      checks.push({ name: 'API errors', status: 'UNKNOWN', detail: 'Not measured' });
      return { checkedAt: new Date().toISOString(), checks };
    },

    async emailLog(q: In<typeof AdminEmailLogQuery>) {
      let query = db
        .selectFrom('email_log')
        .select([
          'id',
          'template',
          'template_version',
          'to_masked',
          'related_type',
          'related_id',
          'status',
          'attempts',
          'last_error',
          'created_at',
          'sent_at',
          sql<string>`created_at::text`.as('k'),
        ]);
      if (q.filter === 'problems') query = query.where('status', 'in', ['FAILED', 'BOUNCED', 'COMPLAINED']);
      if (q.filter === 'sent') query = query.where('status', '=', 'SENT');
      if (q.filter === 'skipped') query = query.where('status', '=', 'SKIPPED');
      if (q.filter === 'queued') query = query.where('status', '=', 'QUEUED');
      if (q.cursor) {
        const [k, id] = decodeCursor(q.cursor, ['timestamp', 'uuid']);
        query = query.where(sql<boolean>`(created_at, id) < (${k}::timestamptz, ${id}::uuid)`);
      }
      const rows = await query
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(q.limit + 1)
        .execute();
      const p = page(rows, q.limit, (r) => [r.k, r.id]);
      return {
        items: p.items.map((r) => ({
          id: r.id,
          template: r.template,
          version: r.template_version,
          to: r.to_masked,
          related: r.related_type && r.related_id ? { type: r.related_type, id: r.related_id } : null,
          status: r.status,
          attempts: r.attempts,
          error: r.last_error,
          createdAt: r.created_at.toISOString(),
          sentAt: r.sent_at ? r.sent_at.toISOString() : null,
        })),
        nextCursor: p.nextCursor,
      };
    },

    /** Queues a failed email again with its original (encrypted) payload. The answer is QUEUED, not SENT. */
    async retryEmail(id: string, staff: StaffAuth, meta: Meta) {
      return db.transaction().execute(async (trx) => {
        const log = await trx
          .selectFrom('email_log')
          .select(['id', 'status', 'job_id', 'template'])
          .where('id', '=', id)
          .forUpdate()
          .executeTakeFirst();
        if (!log) throw new AppError('NOT_FOUND');
        if (log.status !== 'FAILED')
          throw new AppError('INVALID_TRANSITION', { message: 'Only failed emails can be sent again.' });
        const job = log.job_id
          ? await trx.selectFrom('jobs').select('payload').where('id', '=', log.job_id).executeTakeFirst()
          : undefined;
        if (!job)
          throw new AppError('INVALID_TRANSITION', {
            message: 'This email is too old to send again: its content is no longer kept.',
          });
        const jobId = await enqueue(trx, { type: EMAIL_JOB, payload: job.payload, maxAttempts: EMAIL_MAX_ATTEMPTS });
        await trx
          .updateTable('email_log')
          .set({ status: 'QUEUED', job_id: jobId, last_error: null })
          .where('id', '=', id)
          .execute();
        await audit(trx, {
          actorType: 'STAFF',
          actorUserId: staff.userId,
          category: 'SETTINGS',
          action: 'email.retry',
          subjectType: 'email_log',
          subjectId: id,
          details: { template: log.template },
          ipHash: meta.ipHash,
          requestId: meta.requestId,
        });
        return { emailLogId: id, status: 'QUEUED' as const };
      });
    },

    templates() {
      return {
        items: (Object.keys(TEMPLATES) as TemplateKey[]).map((k) => ({
          key: k,
          version: TEMPLATES[k].version,
          subject: render(k, TEMPLATE_SAMPLES[k] as never, d.supportEmail).subject,
        })),
      };
    },

    preview(key: string) {
      if (!Object.hasOwn(TEMPLATES, key)) throw new AppError('NOT_FOUND');
      const k = key as TemplateKey;
      return { key: k, version: TEMPLATES[k].version, ...render(k, TEMPLATE_SAMPLES[k] as never, d.supportEmail) };
    },

    /** "Send test to me": the template with sample values, to the signed-in staff member only. */
    async testSend(key: string, staff: StaffAuth, meta: Meta) {
      if (!Object.hasOwn(TEMPLATES, key)) throw new AppError('NOT_FOUND');
      await d.limiter.hit(LIMITS.emailTestUser, staff.userId);
      const k = key as TemplateKey;
      return db.transaction().execute(async (trx) => {
        const id = await queueEmail(trx, d.email, {
          template: k,
          to: staff.email,
          vars: TEMPLATE_SAMPLES[k] as never,
          related: { type: 'template_test', id: k },
        });
        await audit(trx, {
          actorType: 'STAFF',
          actorUserId: staff.userId,
          category: 'SETTINGS',
          action: 'email.test',
          subjectType: 'email_template',
          subjectId: k,
          ipHash: meta.ipHash,
          requestId: meta.requestId,
        });
        return { emailLogId: id, status: 'QUEUED' as const };
      });
    },

    async auditLog(q: In<typeof AdminAuditQuery>) {
      let query = db
        .selectFrom('audit_log as a')
        .leftJoin('staff_members as s', 's.user_id', 'a.actor_user_id')
        .leftJoin('creators as c', 'c.user_id', 'a.actor_user_id')
        .select([
          'a.id',
          'a.at',
          'a.actor_type',
          'a.actor_user_id',
          'a.category',
          'a.action',
          'a.subject_type',
          'a.subject_id',
          'a.details',
          'a.ip_hash',
          sql<string | null>`coalesce(s.name, c.display_name)`.as('actor_name'),
          sql<string>`a.at::text`.as('k'),
        ]);
      if (q.category) query = query.where('a.category', '=', q.category);
      if (q.q) {
        const like = likePattern(q.q);
        query = query.where((eb) =>
          eb.or([
            eb('a.action', 'ilike', like),
            eb('a.subject_id', 'ilike', like),
            eb('s.name', 'ilike', like),
            eb('c.display_name', 'ilike', like),
          ])
        );
      }
      if (q.cursor) {
        const [k, id] = decodeCursor(q.cursor, ['timestamp', 'int']);
        query = query.where(sql<boolean>`(a.at, a.id) < (${k}::timestamptz, ${id}::bigint)`);
      }
      const rows = await query
        .orderBy('a.at', 'desc')
        .orderBy('a.id', 'desc')
        .limit(q.limit + 1)
        .execute();
      const p = page(rows, q.limit, (r) => [r.k, String(r.id)]);
      return {
        items: p.items.map((r) => ({
          id: String(r.id),
          at: r.at.toISOString(),
          actor: { type: r.actor_type, id: r.actor_user_id, name: r.actor_name },
          category: r.category,
          action: r.action,
          subject: r.subject_type && r.subject_id ? { type: r.subject_type, id: r.subject_id } : null,
          details: r.details,
          network: r.ip_hash ? r.ip_hash.toString('hex').slice(0, 8) : null,
        })),
        nextCursor: p.nextCursor,
      };
    },

    // ---- inboxes (API only) ----
    async feedback(q: In<typeof AdminInboxQuery>) {
      let query = db
        .selectFrom('feedback as f')
        .innerJoin('users as u', 'u.id', 'f.user_id')
        .leftJoin('creators as c', 'c.user_id', 'f.user_id')
        .select([
          'f.id',
          'f.kind',
          'f.message',
          'f.contact_ok',
          'f.route',
          'f.app_version',
          'f.user_agent',
          'f.created_at',
          'u.email',
          'c.id as creator_id',
          'c.slug',
          'c.display_name',
          sql<string>`f.created_at::text`.as('k'),
        ]);
      if (q.cursor) {
        const [k, id] = decodeCursor(q.cursor, ['timestamp', 'uuid']);
        query = query.where(sql<boolean>`(f.created_at, f.id) < (${k}::timestamptz, ${id}::uuid)`);
      }
      const rows = await query
        .orderBy('f.created_at', 'desc')
        .orderBy('f.id', 'desc')
        .limit(q.limit + 1)
        .execute();
      const p = page(rows, q.limit, (r) => [r.k, r.id]);
      return {
        items: p.items.map((r) => ({
          id: r.id,
          kind: r.kind,
          kindLabel: FEEDBACK_KIND_LABELS[r.kind],
          message: r.message,
          contactOk: r.contact_ok,
          email: r.contact_ok ? r.email : null,
          creator: r.creator_id
            ? { id: r.creator_id, slug: r.slug as string, displayName: r.display_name as string }
            : null,
          route: r.route,
          appVersion: r.app_version,
          userAgent: r.user_agent,
          createdAt: r.created_at.toISOString(),
        })),
        nextCursor: p.nextCursor,
      };
    },

    async setupCalls(q: In<typeof AdminInboxQuery>) {
      let query = db
        .selectFrom('setup_call_requests as s')
        .innerJoin('creators as c', 'c.id', 's.creator_id')
        .select([
          's.id',
          's.mode',
          's.time_slot',
          's.phone_encrypted',
          's.note',
          's.status',
          's.created_at',
          'c.id as creator_id',
          'c.slug',
          'c.display_name',
          sql<string>`s.created_at::text`.as('k'),
        ]);
      if (q.cursor) {
        const [k, id] = decodeCursor(q.cursor, ['timestamp', 'uuid']);
        query = query.where(sql<boolean>`(s.created_at, s.id) < (${k}::timestamptz, ${id}::uuid)`);
      }
      const rows = await query
        .orderBy('s.created_at', 'desc')
        .orderBy('s.id', 'desc')
        .limit(q.limit + 1)
        .execute();
      const p = page(rows, q.limit, (r) => [r.k, r.id]);
      return {
        items: p.items.map((r) => ({
          id: r.id,
          creator: { id: r.creator_id, slug: r.slug, displayName: r.display_name },
          mode: r.mode,
          time: r.time_slot,
          phone: decrypt(d.ring, r.phone_encrypted),
          note: r.note,
          status: r.status,
          createdAt: r.created_at.toISOString(),
        })),
        nextCursor: p.nextCursor,
      };
    },

    async featureInterest() {
      const rows = await db
        .selectFrom('feature_interest as f')
        .innerJoin('creators as c', 'c.user_id', 'f.user_id')
        .select(['f.feature', 'f.options', 'f.note', 'f.updated_at', 'c.id', 'c.slug', 'c.display_name'])
        .orderBy('f.updated_at', 'desc')
        .execute();
      return {
        items: INTEREST_FEATURES.map((feature) => {
          const mine = rows.filter((r) => r.feature === feature);
          return {
            feature,
            count: mine.length,
            options:
              feature === 'INSTAGRAM_AUTOMATIONS'
                ? AUTOMATION_OPTIONS.map((o) => ({
                    option: o,
                    count: mine.filter((r) => r.options.includes(o)).length,
                  }))
                : [],
            notes: mine
              .filter((r) => r.note)
              .slice(0, 50)
              .map((r) => ({
                creator: { id: r.id, slug: r.slug, displayName: r.display_name },
                note: r.note as string,
                at: r.updated_at.toISOString(),
              })),
          };
        }),
      };
    },
  };
}
export type OpsService = ReturnType<typeof createOpsService>;
