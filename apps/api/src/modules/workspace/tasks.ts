import {
  addCalendarDays,
  bucketsFor,
  canTaskTransition,
  endingSoon,
  profileStrength,
  RIGHTS_REMINDER_DAYS_BEFORE,
  rightsStatus,
  SETUP_ITEM_LABELS,
  SETUP_ITEMS,
  taskBucket,
  taskVisible,
  TODAY_BUCKETS,
  type SetupCallCreateRequest,
  type SetupItem,
  type TaskActionCode,
  type TaskCreateRequest,
  type TaskKind,
  type TaskStatus,
  type TaskUpdateRequest,
  type TodayBucket,
  type TodayRange,
} from '@grovyn/contracts';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ServiceDeps } from '../../deps';
import { encrypt } from '../../lib/crypto';
import { dateIn } from '../../lib/dates';
import { AppError, fieldError } from '../../lib/errors';
import { decodeCursor, page } from '../../lib/pagination';
import { factsOf, loadProfile } from '../profiles/load';
import { moneyKpis } from '../money/summary';
import { creatorCtx, iso, rupees, type Q, type Trx } from './common';

// One task system (BUILD_SPEC §3C, §7 Tasks). Manual tasks are the creator's own. Automatic tasks are derived from
// their sources and kept in step by `syncTasks`, keyed by dedupe_key (`deal:{id}:followup`, `deliverable:{id}:work`,
// `rights:{collabId}:ending`, …). A task whose source no longer needs anything closes itself; a task the creator
// completed or dismissed stays closed until its source changes (a new due date, a new change request), which
// reopens it. Sync runs inside every workspace write and when Today is read, so the list is never stale.

type In<T extends z.ZodType> = z.infer<T>;
type SourceType =
  | 'BRAND_ENQUIRY'
  | 'DEAL'
  | 'DELIVERABLE'
  | 'COLLABORATION'
  | 'CONTENT_PLAN_ITEM'
  | 'INVOICE'
  | 'CONNECTION_REQUEST'
  | 'COLLAB_REQUEST';

interface Wanted {
  kind: TaskKind;
  title: string;
  sub: string | null;
  dueOn: string | null;
  sourceType: SourceType;
  sourceId: string;
  fingerprint: string;
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/** What the automatic tasks of one creator should be right now. */
async function wantedTasks(q: Q, creatorId: string, timezone: string, today: string): Promise<Map<string, Wanted>> {
  const want = new Map<string, Wanted>();

  const enquiries = await q
    .selectFrom('brand_enquiry_creators as r')
    .innerJoin('brand_enquiries as e', 'e.id', 'r.enquiry_id')
    .select(['r.id', 'r.routed_at', 'e.org_name', 'e.brief'])
    .where('r.creator_id', '=', creatorId)
    .where('r.creator_status', '=', 'NEW')
    .execute();
  for (const e of enquiries)
    want.set(`enquiry:${e.id}`, {
      kind: 'ENQUIRY',
      title: clip(`Brand enquiry: ${e.org_name}`, 200),
      sub: clip(e.brief, 200),
      dueOn: dateIn(timezone, e.routed_at),
      sourceType: 'BRAND_ENQUIRY',
      sourceId: e.id,
      fingerprint: 'new',
    });

  const deals = await q
    .selectFrom('deals')
    .innerJoin('brands', 'brands.id', 'deals.brand_id')
    .select(['deals.id', 'deals.title', 'deals.next_follow_up_on', 'brands.name as brand'])
    .where('deals.creator_id', '=', creatorId)
    .where('deals.deleted_at', 'is', null)
    .where('deals.stage', 'in', ['LEAD', 'PITCHED', 'TALKING', 'NEGOTIATING'])
    .where('deals.next_follow_up_on', 'is not', null)
    .execute();
  for (const d of deals)
    want.set(`deal:${d.id}:followup`, {
      kind: 'FOLLOW_UP',
      title: clip(`${d.brand}: ${d.title}`, 200),
      sub: 'Follow up',
      dueOn: d.next_follow_up_on,
      sourceType: 'DEAL',
      sourceId: d.id,
      fingerprint: `due:${d.next_follow_up_on}`,
    });

  const dels = await q
    .selectFrom('deliverables as d')
    .innerJoin('collaborations as c', 'c.id', 'd.collaboration_id')
    .select([
      'd.id',
      'd.title',
      'd.status',
      'd.due_on',
      'd.publish_by_on',
      'c.title as collab',
      sql<number>`(SELECT count(*)::int FROM deliverable_revisions r WHERE r.deliverable_id = d.id)`.as('revisions'),
    ])
    .where('d.creator_id', '=', creatorId)
    .where('c.status', 'not in', ['COMPLETED', 'CANCELLED'])
    .execute();
  for (const d of dels) {
    const title = clip(`${d.collab}: ${d.title}`, 200);
    if ((d.status === 'TO_DO' || d.status === 'IN_PROGRESS') && d.due_on)
      want.set(`deliverable:${d.id}:work`, {
        kind: 'DELIVERABLE',
        title,
        sub: 'Submit to the brand',
        dueOn: d.due_on,
        sourceType: 'DELIVERABLE',
        sourceId: d.id,
        fingerprint: `due:${d.due_on}`,
      });
    if (d.status === 'CHANGES_REQUESTED')
      want.set(`deliverable:${d.id}:work`, {
        kind: 'REVISION',
        title,
        sub: 'Changes requested',
        dueOn: d.due_on ?? today,
        sourceType: 'DELIVERABLE',
        sourceId: d.id,
        fingerprint: `rev:${d.revisions}:${d.due_on ?? ''}`,
      });
    if (d.status === 'APPROVED' && d.publish_by_on)
      want.set(`deliverable:${d.id}:publish`, {
        kind: 'PUBLISH',
        title,
        sub: 'Approved. Publish it',
        dueOn: d.publish_by_on,
        sourceType: 'DELIVERABLE',
        sourceId: d.id,
        fingerprint: `due:${d.publish_by_on}`,
      });
    if (d.status === 'SUBMITTED')
      want.set(`deliverable:${d.id}:waiting`, {
        kind: 'WAITING',
        title,
        sub: 'Waiting for the brand to approve',
        dueOn: null,
        sourceType: 'DELIVERABLE',
        sourceId: d.id,
        fingerprint: 'submitted',
      });
  }

  const rights = await q
    .selectFrom('usage_rights as u')
    .innerJoin('collaborations as c', 'c.id', 'u.collaboration_id')
    .select(['c.id', 'c.title', 'u.starts_on', 'u.ends_on'])
    .where('u.creator_id', '=', creatorId)
    .where('c.status', '<>', 'CANCELLED')
    .where('u.ends_on', '>=', today)
    .execute();
  for (const r of rights)
    if (rightsStatus(r.starts_on, r.ends_on, today) === 'ENDING_SOON')
      want.set(`rights:${r.id}:ending`, {
        kind: 'RIGHTS_ENDING',
        title: clip(`${r.title}: usage rights end ${r.ends_on}`, 200),
        sub: 'Usage rights ending',
        dueOn: addCalendarDays(r.ends_on, -RIGHTS_REMINDER_DAYS_BEFORE),
        sourceType: 'COLLABORATION',
        sourceId: r.id,
        fingerprint: `ends:${r.ends_on}`,
      });

  const excl = await q
    .selectFrom('exclusivities as x')
    .innerJoin('collaborations as c', 'c.id', 'x.collaboration_id')
    .select(['c.id', 'c.title', 'x.ends_on'])
    .where('x.creator_id', '=', creatorId)
    .where('c.status', '<>', 'CANCELLED')
    .where('x.ends_on', 'is not', null)
    .where('x.ends_on', '>=', today)
    .execute();
  for (const x of excl)
    if (endingSoon(x.ends_on, today))
      want.set(`exclusivity:${x.id}:ending`, {
        kind: 'EXCLUSIVITY_ENDING',
        title: clip(`${x.title}: exclusivity ends ${x.ends_on}`, 200),
        sub: 'Exclusivity ending',
        dueOn: x.ends_on,
        sourceType: 'COLLABORATION',
        sourceId: x.id,
        fingerprint: `ends:${x.ends_on}`,
      });

  const plan = await q
    .selectFrom('content_plan_items')
    .select(['id', 'title', 'planned_on'])
    .where('creator_id', '=', creatorId)
    .where('stage', '<>', 'PUBLISHED')
    .where('planned_on', 'is not', null)
    .execute();
  for (const p of plan)
    want.set(`plan:${p.id}`, {
      kind: 'CONTENT',
      title: clip(p.title, 200),
      sub: 'Planned content',
      dueOn: p.planned_on,
      sourceType: 'CONTENT_PLAN_ITEM',
      sourceId: p.id,
      fingerprint: `due:${p.planned_on}`,
    });

  // Money (P5, WS allTasks steps 3 and 5): a completed collaboration with fees not yet invoiced; an issued invoice
  // with a balance (due, then overdue); a reminder the creator set for themself in Today.
  const uninvoiced = await q
    .selectFrom('collaborations as c')
    .select([
      'c.id',
      'c.title',
      'c.completed_at',
      sql<string>`(c.agreed_fee_paise - coalesce((SELECT sum(i.subtotal_paise) FROM invoices i WHERE i.collaboration_id = c.id AND i.status <> 'VOID'), 0))::text`.as(
        'left'
      ),
    ])
    .where('c.creator_id', '=', creatorId)
    .where('c.status', '=', 'COMPLETED')
    .execute();
  for (const c of uninvoiced)
    if (Number(c.left) > 0 && c.completed_at) {
      const on = dateIn(timezone, c.completed_at);
      want.set(`collab:${c.id}:invoice`, {
        kind: 'INVOICE',
        title: clip(`Invoice ${c.title}`, 200),
        sub: `${rupees(Number(c.left))} not invoiced`,
        dueOn: on,
        sourceType: 'COLLABORATION',
        sourceId: c.id,
        fingerprint: `completed:${on}`,
      });
    }

  const open = await q
    .selectFrom('invoices as i')
    .select([
      'i.id',
      'i.number',
      'i.client_name',
      'i.due_date',
      sql<string>`(i.total_paise - coalesce((SELECT sum(p.amount_paise + p.tds_deducted_paise) FROM payments p WHERE p.invoice_id = i.id), 0))::text`.as(
        'balance'
      ),
    ])
    .where('i.creator_id', '=', creatorId)
    .where('i.status', 'in', ['ISSUED', 'PARTIALLY_PAID'])
    .execute();
  const openIds = new Map(open.filter((i) => Number(i.balance) > 0).map((i) => [i.id, i]));
  for (const i of openIds.values())
    want.set(`invoice:${i.id}:due`, {
      kind: 'PAYMENT',
      title: clip(`${i.client_name}: ${i.number ?? ''}`, 200),
      sub: `${i.due_date < today ? 'Payment overdue' : 'Payment due'} · ${rupees(Number(i.balance))}`,
      dueOn: i.due_date,
      sourceType: 'INVOICE',
      sourceId: i.id,
      fingerprint: `due:${i.due_date}`,
    });

  const reminders = await q
    .selectFrom('reminders')
    .select(['id', 'target_id', 'remind_at', 'note'])
    .where('creator_id', '=', creatorId)
    .where('channel', '=', 'IN_APP')
    .execute();
  for (const r of reminders) {
    const inv = openIds.get(r.target_id);
    if (!inv) continue;
    const on = dateIn(timezone, r.remind_at);
    want.set(`reminder:${r.id}`, {
      kind: 'REMINDER',
      title: clip(`Payment reminder: ${inv.client_name} ${inv.number ?? ''}`, 200),
      sub: clip(r.note ?? 'Follow up on this payment', 200),
      dueOn: on,
      sourceType: 'INVOICE',
      sourceId: inv.id,
      fingerprint: `at:${on}`,
    });
  }

  // P6 network: requests waiting for this creator's answer ("New for you"). Blocked creators never appear: a block
  // ends pending requests both ways.
  const connReqs = await q
    .selectFrom('connections as x')
    .innerJoin('creators as o', 'o.id', 'x.requester_id')
    .select(['x.id', 'x.created_at', 'x.note', 'o.display_name'])
    .where('x.addressee_id', '=', creatorId)
    .where('x.status', '=', 'PENDING')
    .execute();
  for (const r of connReqs)
    want.set(`connection:${r.id}`, {
      kind: 'CONNECTION',
      title: clip(`Connection request: ${r.display_name}`, 200),
      sub: r.note ? clip(r.note, 200) : null,
      dueOn: dateIn(timezone, r.created_at),
      sourceType: 'CONNECTION_REQUEST',
      sourceId: r.id,
      fingerprint: 'new',
    });
  const collabReqs = await q
    .selectFrom('collab_requests as x')
    .innerJoin('creators as o', 'o.id', 'x.requester_id')
    .select(['x.id', 'x.created_at', 'x.idea', 'o.display_name'])
    .where('x.recipient_id', '=', creatorId)
    .where('x.status', '=', 'PENDING')
    .execute();
  for (const r of collabReqs)
    want.set(`collab_request:${r.id}`, {
      kind: 'COLLAB_REQUEST',
      title: clip(`Collaboration request: ${r.display_name}`, 200),
      sub: clip(r.idea, 200),
      dueOn: dateIn(timezone, r.created_at),
      sourceType: 'COLLAB_REQUEST',
      sourceId: r.id,
      fingerprint: 'new',
    });

  return want;
}

/** Brings one creator's automatic tasks in line with their sources. Idempotent; call inside the write's transaction. */
export async function syncTasks(trx: Trx, creatorId: string, now: Date = new Date()): Promise<void> {
  const u = await trx
    .selectFrom('creators')
    .innerJoin('users', 'users.id', 'creators.user_id')
    .select('users.timezone')
    .where('creators.id', '=', creatorId)
    .executeTakeFirst();
  if (!u) return;
  const today = dateIn(u.timezone, now);
  const want = await wantedTasks(trx, creatorId, u.timezone, today);
  const have = await trx
    .selectFrom('tasks')
    .select(['id', 'dedupe_key', 'status', 'fingerprint', 'closed_by', 'kind', 'title', 'sub', 'due_on'])
    .where('creator_id', '=', creatorId)
    .where('is_auto', '=', true)
    .execute();
  const byKey = new Map(have.map((t) => [t.dedupe_key as string, t]));

  for (const [key, w] of want) {
    const t = byKey.get(key);
    const fields = {
      kind: w.kind,
      title: w.title,
      sub: w.sub,
      due_on: w.dueOn,
      source_type: w.sourceType,
      source_id: w.sourceId,
      fingerprint: w.fingerprint,
    };
    if (!t) {
      await trx
        .insertInto('tasks')
        .values({ creator_id: creatorId, ...fields, dedupe_key: key, is_auto: true, status: 'OPEN' })
        .onConflict((oc) => oc.columns(['creator_id', 'dedupe_key']).doNothing())
        .execute();
      continue;
    }
    const reopen = t.fingerprint !== w.fingerprint || (t.status === 'DONE' && t.closed_by === 'SOURCE');
    if (reopen)
      await trx
        .updateTable('tasks')
        .set({ ...fields, status: 'OPEN', snoozed_until: null, completed_at: null, closed_by: null })
        .where('id', '=', t.id)
        .execute();
    else if (t.kind !== w.kind || t.title !== w.title || t.sub !== w.sub || t.due_on !== w.dueOn)
      await trx.updateTable('tasks').set(fields).where('id', '=', t.id).execute();
  }
  const gone = have.filter((t) => !want.has(t.dedupe_key as string) && (t.status === 'OPEN' || t.status === 'SNOOZED'));
  if (gone.length)
    await trx
      .updateTable('tasks')
      .set({ status: 'DONE', snoozed_until: null, completed_at: now, closed_by: 'SOURCE' })
      .where(
        'id',
        'in',
        gone.map((t) => t.id)
      )
      .execute();
}

type TaskRow = {
  id: string;
  kind: string;
  title: string;
  sub: string | null;
  due_on: string | null;
  status: string;
  snoozed_until: string | null;
  is_auto: boolean;
  source_type: string | null;
  source_id: string | null;
  completed_at: Date | null;
  created_at: Date;
  collaboration_id: string | null;
};
const TASK_COLS = [
  'id',
  'kind',
  'title',
  'sub',
  'due_on',
  'status',
  'snoozed_until',
  'is_auto',
  'source_type',
  'source_id',
  'completed_at',
  'created_at',
  // The collaboration a task belongs to (its own source, or the deliverable's collaboration), for the "Open" link.
  sql<string | null>`CASE WHEN source_type = 'COLLABORATION' THEN source_id
    WHEN source_type = 'DELIVERABLE' THEN (SELECT dl.collaboration_id FROM deliverables dl WHERE dl.id = source_id)
    END`.as('collaboration_id'),
] as const;

export const taskDto = (t: TaskRow) => ({
  id: t.id,
  kind: t.kind as TaskKind,
  title: t.title,
  sub: t.sub,
  dueOn: t.due_on,
  status: t.status as TaskStatus,
  snoozedUntil: t.snoozed_until,
  isAuto: t.is_auto,
  source: t.source_type && t.source_id ? { type: t.source_type as SourceType, id: t.source_id } : null,
  completedAt: iso(t.completed_at),
  createdAt: t.created_at.toISOString(),
  collaborationId: t.collaboration_id,
});

const TARGET: Record<TaskActionCode, TaskStatus> = {
  COMPLETE: 'DONE',
  SNOOZE: 'SNOOZED',
  DISMISS: 'DISMISSED',
  REOPEN: 'OPEN',
};

export function createTaskService(d: ServiceDeps) {
  const { db } = d;
  const tx = <T>(fn: (trx: Trx) => Promise<T>) => db.transaction().execute(fn);

  const getTask = async (q: Q, id: string, creatorId: string) => {
    const t = await q
      .selectFrom('tasks')
      .select(TASK_COLS)
      .where('id', '=', id)
      .where('creator_id', '=', creatorId)
      .executeTakeFirst();
    if (!t) throw new AppError('NOT_FOUND');
    return t;
  };

  async function act(userId: string, id: string, action: TaskActionCode, until?: string) {
    return tx(async (trx) => {
      const c = await creatorCtx(trx, userId);
      const t = await trx
        .selectFrom('tasks')
        .select(TASK_COLS)
        .where('id', '=', id)
        .where('creator_id', '=', c.id)
        .forUpdate()
        .executeTakeFirst();
      if (!t) throw new AppError('NOT_FOUND');
      const to = TARGET[action];
      if (!canTaskTransition(t.status as TaskStatus, action, to)) throw new AppError('INVALID_TRANSITION');
      if (action === 'SNOOZE' && (!until || until <= c.today)) throw fieldError('until', 'Pick a date after today.');
      await trx
        .updateTable('tasks')
        .set({
          status: to,
          snoozed_until: to === 'SNOOZED' ? (until as string) : null,
          completed_at: to === 'DONE' ? new Date() : null,
          closed_by: to === 'DONE' || to === 'DISMISSED' ? 'CREATOR' : null,
        })
        .where('id', '=', id)
        .execute();
      return taskDto(await getTask(trx, id, c.id));
    });
  }

  return {
    async list(userId: string, q: { status: 'open' | 'done' | 'all'; limit: number; cursor?: string | undefined }) {
      const c = await creatorCtx(db, userId);
      let query = db
        .selectFrom('tasks')
        .select(TASK_COLS)
        .select(sql<string>`created_at::text`.as('at_text'))
        .where('creator_id', '=', c.id);
      if (q.status === 'open') query = query.where('status', 'in', ['OPEN', 'SNOOZED']);
      if (q.status === 'done') query = query.where('status', 'in', ['DONE', 'DISMISSED']);
      if (q.cursor) {
        const [at, id] = decodeCursor(q.cursor, ['timestamp', 'uuid']) as [string, string];
        query = query.where(sql<boolean>`(created_at, id) < (${at}::timestamptz, ${id}::uuid)`);
      }
      const rows = await query
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(q.limit + 1)
        .execute();
      const p = page(rows, q.limit, (r) => [r.at_text, r.id]);
      return { items: p.items.map(taskDto), nextCursor: p.nextCursor };
    },
    async create(userId: string, b: In<typeof TaskCreateRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const r = await trx
          .insertInto('tasks')
          .values({ creator_id: c.id, kind: 'MANUAL', title: b.title, due_on: b.dueOn ?? null, is_auto: false })
          .returning(TASK_COLS)
          .executeTakeFirstOrThrow();
        return taskDto(r);
      });
    },
    /** Only manual tasks can be edited or deleted; automatic ones follow their source. */
    async patch(userId: string, id: string, b: In<typeof TaskUpdateRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const t = await getTask(trx, id, c.id);
        if (t.is_auto) throw new AppError('INVALID_TRANSITION');
        const set: { title?: string; due_on?: string | null } = {};
        if (b.title !== undefined) set.title = b.title;
        if (b.dueOn !== undefined) set.due_on = b.dueOn;
        if (Object.keys(set).length) await trx.updateTable('tasks').set(set).where('id', '=', id).execute();
        return taskDto(await getTask(trx, id, c.id));
      });
    },
    async remove(userId: string, id: string) {
      await tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const t = await getTask(trx, id, c.id);
        if (t.is_auto) throw new AppError('INVALID_TRANSITION');
        await trx.deleteFrom('tasks').where('id', '=', id).execute();
      });
    },
    complete: (userId: string, id: string) => act(userId, id, 'COMPLETE'),
    snooze: (userId: string, id: string, until: string) => act(userId, id, 'SNOOZE', until),
    dismiss: (userId: string, id: string) => act(userId, id, 'DISMISS'),
    reopen: (userId: string, id: string) => act(userId, id, 'REOPEN'),

    /** Today (WS vToday): the task groups for a range, in the creator's timezone, plus the side cards. */
    async today(userId: string, range: TodayRange, now: Date = new Date()) {
      const c = await creatorCtx(db, userId, now);
      await tx((trx) => syncTasks(trx, c.id, now));
      const rows = await db
        .selectFrom('tasks')
        .select(TASK_COLS)
        .where('creator_id', '=', c.id)
        .where('status', 'in', ['OPEN', 'SNOOZED'])
        .orderBy(sql`due_on asc nulls last`)
        .orderBy('created_at', 'asc')
        .execute();
      const groups = new Map<TodayBucket, ReturnType<typeof taskDto>[]>();
      for (const r of rows) {
        if (!taskVisible({ status: r.status as TaskStatus, snoozedUntil: r.snoozed_until }, c.today)) continue;
        const b = taskBucket({ kind: r.kind as TaskKind, dueOn: r.due_on }, c.today);
        groups.set(b, [...(groups.get(b) ?? []), taskDto(r)]);
      }
      const shown = bucketsFor(range);
      const needsYouToday = (['OVERDUE', 'TODAY', 'NEW_FOR_YOU'] as const).reduce(
        (n, b) => n + (groups.get(b)?.length ?? 0),
        0
      );

      const counts = await db
        .selectNoFrom([
          sql<number>`(SELECT count(*)::int FROM portfolio_items WHERE creator_id = ${c.id})`.as('work'),
          sql<number>`(SELECT count(*)::int FROM deals WHERE creator_id = ${c.id} AND deleted_at IS NULL)`.as('deals'),
          sql<number>`(SELECT count(*)::int FROM collaborations WHERE creator_id = ${c.id})`.as('collabs'),
        ])
        .executeTakeFirstOrThrow();
      const active = await db
        .selectFrom('collaborations as c')
        .leftJoin('brands as b', 'b.id', 'c.brand_id')
        .leftJoin('creators as p', 'p.id', 'c.partner_creator_id')
        .select([
          'c.id',
          'c.title',
          sql<string>`coalesce(b.name, p.display_name, '')`.as('with'),
          sql<number>`(SELECT count(*)::int FROM deliverables d WHERE d.collaboration_id = c.id AND d.status IN ('APPROVED', 'PUBLISHED'))`.as(
            'approved'
          ),
          sql<number>`(SELECT count(*)::int FROM deliverables d WHERE d.collaboration_id = c.id)`.as('total'),
        ])
        .where('c.creator_id', '=', c.id)
        .where('c.status', 'not in', ['COMPLETED', 'CANCELLED'])
        .orderBy('c.updated_at', 'desc')
        .limit(10)
        .execute();
      const profile = await loadProfile(db, c.id);
      const money = await moneyKpis(db, c.id, c.today);
      const network = await db
        .selectNoFrom([
          sql<number>`(SELECT count(*)::int FROM connections
            WHERE status = 'ACCEPTED' AND (requester_id = ${c.id} OR addressee_id = ${c.id}))`.as('connections'),
          sql<number>`((SELECT count(*) FROM connections WHERE status = 'PENDING' AND addressee_id = ${c.id})
            + (SELECT count(*) FROM collab_requests WHERE status = 'PENDING' AND recipient_id = ${c.id}))::int`.as('requests'),
          sql<number>`(SELECT count(*)::int FROM saved_creators WHERE creator_id = ${c.id})`.as('saved'),
        ])
        .executeTakeFirstOrThrow();
      return {
        today: c.today,
        timezone: c.timezone,
        range,
        displayName: c.displayName,
        isDayOne: counts.work === 0 && counts.deals === 0 && counts.collabs === 0,
        needsYouToday,
        groups: TODAY_BUCKETS.filter((b) => shown.includes(b) && groups.has(b)).map((b) => ({
          bucket: b,
          items: groups.get(b) ?? [],
        })),
        activeCollaborations: active.map((x) => ({
          id: x.id,
          title: x.title,
          with: x.with,
          approved: x.approved,
          total: x.total,
        })),
        profileStrengthPercent: profile ? profileStrength(factsOf(profile)).percent : 0,
        money: money.hasMoney
          ? {
              receivedThisMonthPaise: money.kpis.receivedThisMonthPaise,
              outstandingPaise: money.kpis.outstandingPaise,
              overduePaise: money.kpis.overduePaise,
              wonNotInvoicedPaise: money.kpis.wonNotInvoicedPaise,
            }
          : null,
        network: { connections: network.connections, requestsToAnswer: network.requests, saved: network.saved },
      };
    },

    /** Founding setup checklist (WS setupItems): real completion state only. */
    async setupChecklist(userId: string) {
      const c = await creatorCtx(db, userId);
      const profile = await loadProfile(db, c.id);
      if (!profile) throw new AppError('NOT_FOUND');
      const facts = factsOf(profile);
      const row = await db
        .selectFrom('creators')
        .select([
          'setup_shared_at',
          'setup_hidden_at',
          sql<number>`(SELECT count(*)::int FROM deals WHERE creator_id = ${c.id} AND deleted_at IS NULL)
                    + (SELECT count(*)::int FROM brands WHERE creator_id = ${c.id} AND deleted_at IS NULL)`.as('crm'),
          sql<number>`(SELECT count(*)::int FROM setup_call_requests WHERE creator_id = ${c.id} AND status <> 'CANCELLED')`.as(
            'calls'
          ),
        ])
        .where('id', '=', c.id)
        .executeTakeFirstOrThrow();
      const done: Record<SetupItem, boolean> = {
        PROFILE_COMPLETE: profileStrength(facts).percent === 100,
        FEATURE_THREE: facts.featuredCount >= 3,
        SHARE_LINK: row.setup_shared_at !== null,
        FIRST_BRAND_OR_DEAL: row.crm > 0,
        SETUP_CALL: row.calls > 0,
      };
      const items = SETUP_ITEMS.map((key) => ({ key, label: SETUP_ITEM_LABELS[key], done: done[key] }));
      const doneCount = items.filter((i) => i.done).length;
      return {
        items,
        doneCount,
        total: items.length,
        allDone: doneCount === items.length,
        hidden: row.setup_hidden_at !== null,
      };
    },
    async markShared(userId: string) {
      const c = await creatorCtx(db, userId);
      await db
        .updateTable('creators')
        .set({ setup_shared_at: sql`coalesce(setup_shared_at, now())` })
        .where('id', '=', c.id)
        .execute();
    },
    async hideChecklist(userId: string) {
      const c = await creatorCtx(db, userId);
      await db
        .updateTable('creators')
        .set({ setup_hidden_at: sql`coalesce(setup_hidden_at, now())` })
        .where('id', '=', c.id)
        .execute();
    },

    /** "Book your free setup call". One open request at a time: asking again returns the open one. */
    async requestSetupCall(userId: string, b: In<typeof SetupCallCreateRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        await trx.selectFrom('creators').select('id').where('id', '=', c.id).forUpdate().execute();
        const open = await trx
          .selectFrom('setup_call_requests')
          .select(['id', 'mode', 'time_slot', 'status', 'created_at'])
          .where('creator_id', '=', c.id)
          .where('status', '=', 'REQUESTED')
          .executeTakeFirst();
        const r =
          open ??
          (await trx
            .insertInto('setup_call_requests')
            .values({
              creator_id: c.id,
              mode: b.mode,
              time_slot: b.time,
              phone_encrypted: encrypt(d.ring, b.phone),
              note: b.note ?? null,
            })
            .returning(['id', 'mode', 'time_slot', 'status', 'created_at'])
            .executeTakeFirstOrThrow());
        return {
          created: !open,
          body: {
            id: r.id,
            mode: r.mode as 'PHONE' | 'WHATSAPP_VIDEO' | 'IN_PERSON_RAIPUR',
            time: r.time_slot as 'MORNING' | 'AFTERNOON' | 'EVENING',
            status: r.status as 'REQUESTED' | 'SCHEDULED' | 'DONE' | 'CANCELLED',
            createdAt: r.created_at.toISOString(),
          },
        };
      });
    },
  };
}

export type TaskService = ReturnType<typeof createTaskService>;

export const TASKS_SYNC_JOB = 'tasks.sync';

/**
 * Hourly: re-derives automatic tasks for every creator with workspace data, so date-driven tasks (usage rights
 * entering the 45-day window, exclusivity ending) appear without a write. One short transaction per creator.
 */
export function tasksSyncHandler(db: ServiceDeps['db']) {
  return async (_payload: unknown, ctx: { logger: { info: (o: object, m: string) => void } }) => {
    const creators = await db
      .selectFrom('creators as c')
      .select('c.id')
      .where((eb) =>
        eb.or([
          eb.exists(eb.selectFrom('deals').select('id').whereRef('deals.creator_id', '=', 'c.id')),
          eb.exists(eb.selectFrom('collaborations').select('id').whereRef('collaborations.creator_id', '=', 'c.id')),
          eb.exists(
            eb.selectFrom('content_plan_items').select('id').whereRef('content_plan_items.creator_id', '=', 'c.id')
          ),
          eb.exists(
            eb
              .selectFrom('brand_enquiry_creators')
              .select('id')
              .whereRef('brand_enquiry_creators.creator_id', '=', 'c.id')
          ),
          eb.exists(
            eb
              .selectFrom('tasks')
              .select('id')
              .whereRef('tasks.creator_id', '=', 'c.id')
              .where('tasks.is_auto', '=', true)
          ),
        ])
      )
      .execute();
    for (const c of creators) await db.transaction().execute((trx) => syncTasks(trx, c.id));
    if (creators.length) ctx.logger.info({ creators: creators.length }, 'tasks synced');
  };
}
