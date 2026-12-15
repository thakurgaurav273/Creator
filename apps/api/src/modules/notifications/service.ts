import {
  DEFAULT_NOTIFICATION_PREFERENCE,
  NOTIFICATION_TYPE_CODES,
  NOTIFICATION_TYPE_LABELS,
  type NotificationListQuery,
  type NotificationPreferencesPut,
  type NotificationTypeCode,
} from '@grovyn/contracts';
import { sql, type Transaction } from 'kysely';
import type { z } from 'zod';
import type { Database } from '../../db/schema';
import type { Db } from '../../db/pool';
import type { ServiceDeps } from '../../deps';
import { AppError } from '../../lib/errors';
import type { JobHandler } from '../../jobs/runner';
import { decodeCursor, page } from '../../lib/pagination';
import { queueEmail, type EmailContext } from '../email/queue';

// Notifications (BUILD_SPEC §3L, ADR-017). One function, `notify`, records an event for a user in the caller's
// transaction: an in-app notification when that type is on in the app, and an email (through the outbox) when it is
// on by email. A dedupe key makes repeats (job reruns, a request sent twice) a no-op.

type Trx = Transaction<Database>;
export const NOTIFICATIONS_DUE_JOB = 'notifications.due';

export interface NotifyDeps {
  email: EmailContext;
  appOrigin: string;
}
export interface NotifyInput {
  userId: string;
  type: NotificationTypeCode;
  title: string;
  body?: string | null;
  /** A workspace route ("/app/…"). */
  link: string;
  dedupeKey?: string;
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export async function preferenceOf(q: Db | Trx, userId: string, type: NotificationTypeCode) {
  const r = await q
    .selectFrom('notification_preferences')
    .select(['in_app', 'email'])
    .where('user_id', '=', userId)
    .where('type', '=', type)
    .executeTakeFirst();
  return r ? { inApp: r.in_app, email: r.email } : { ...DEFAULT_NOTIFICATION_PREFERENCE };
}

/** Records a notification; returns false when the dedupe key was already used (nothing new happened). */
export async function notify(trx: Trx, d: NotifyDeps, n: NotifyInput): Promise<boolean> {
  const user = await trx.selectFrom('users').select(['email', 'status']).where('id', '=', n.userId).executeTakeFirst();
  if (!user || user.status === 'DELETED') return false;
  const pref = await preferenceOf(trx, n.userId, n.type);
  const sendEmail = pref.email && user.status === 'ACTIVE';
  const inserted = await sql<{ id: string }>`
    INSERT INTO notifications (user_id, type, title, body, link, dedupe_key, shown, emailed)
    VALUES (${n.userId}, ${n.type}, ${clip(n.title, 160)}, ${n.body ? clip(n.body, 600) : null}, ${n.link},
            ${n.dedupeKey ?? null}, ${pref.inApp}, ${sendEmail})
    ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
    RETURNING id
  `.execute(trx);
  const row = inserted.rows[0];
  if (!row) return false;
  if (sendEmail)
    await queueEmail(trx, d.email, {
      template: 'notification',
      to: user.email,
      vars: {
        title: n.title,
        body: n.body ?? null,
        url: new URL(n.link, d.appOrigin).toString(),
        settingsUrl: new URL('/app/settings?tab=notify', d.appOrigin).toString(),
      },
      related: { type: 'notification', id: row.id },
    });
  return true;
}

/** Which notification type an automatic task belongs to. */
const TASK_TYPE: Partial<Record<string, NotificationTypeCode>> = {
  FOLLOW_UP: 'FOLLOW_UP',
  DELIVERABLE: 'DEADLINE',
  REVISION: 'DEADLINE',
  PUBLISH: 'DEADLINE',
  CONTENT: 'DEADLINE',
  INVOICE: 'INVOICE_DUE',
  PAYMENT: 'INVOICE_DUE',
};
const taskLink = (sourceType: string | null, sourceId: string | null): string => {
  if (!sourceId) return '/app/today';
  switch (sourceType) {
    case 'DEAL':
      return `/app/deals?deal=${sourceId}`;
    case 'COLLABORATION':
      return `/app/collabs?id=${sourceId}`;
    case 'DELIVERABLE':
      // The source is a deliverable, not its collaboration: open the list, where due deliverables are shown.
      return '/app/collabs';
    case 'INVOICE':
      return `/app/money?invoice=${sourceId}`;
    case 'CONTENT_PLAN_ITEM':
      return `/app/planner?item=${sourceId}`;
    default:
      return '/app/today';
  }
};

type Row = {
  id: string;
  type: NotificationTypeCode;
  title: string;
  body: string | null;
  link: string | null;
  read_at: Date | null;
  created_at: Date;
};
const dto = (r: Row) => ({
  id: r.id,
  type: r.type,
  typeLabel: NOTIFICATION_TYPE_LABELS[r.type],
  title: r.title,
  body: r.body,
  link: r.link,
  read: r.read_at !== null,
  createdAt: r.created_at.toISOString(),
});

export function createNotificationService(d: ServiceDeps) {
  const { db } = d;
  const nd: NotifyDeps = { email: d.email, appOrigin: d.appOrigin };

  async function preferences(userId: string) {
    const rows = await db
      .selectFrom('notification_preferences')
      .select(['type', 'in_app', 'email'])
      .where('user_id', '=', userId)
      .execute();
    const by = new Map(rows.map((r) => [r.type, r]));
    return {
      items: NOTIFICATION_TYPE_CODES.map((t) => {
        const r = by.get(t);
        return {
          type: t,
          label: NOTIFICATION_TYPE_LABELS[t],
          inApp: r ? r.in_app : DEFAULT_NOTIFICATION_PREFERENCE.inApp,
          email: r ? r.email : DEFAULT_NOTIFICATION_PREFERENCE.email,
        };
      }),
    };
  }

  return {
    notifyDeps: nd,
    preferences,

    async list(userId: string, q: z.infer<typeof NotificationListQuery>) {
      let query = db
        .selectFrom('notifications')
        .select(['id', 'type', 'title', 'body', 'link', 'read_at', 'created_at', sql<string>`created_at::text`.as('k')])
        .where('user_id', '=', userId)
        .where('shown', '=', true);
      if (q.filter === 'unread') query = query.where('read_at', 'is', null);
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
      return { items: p.items.map(dto), nextCursor: p.nextCursor };
    },

    async unreadCount(userId: string) {
      const r = await db
        .selectFrom('notifications')
        .select(sql<number>`count(*)::int`.as('n'))
        .where('user_id', '=', userId)
        .where('shown', '=', true)
        .where('read_at', 'is', null)
        .executeTakeFirstOrThrow();
      return { count: r.n };
    },

    async markRead(userId: string, id: string) {
      const r = await db
        .updateTable('notifications')
        .set({ read_at: sql`coalesce(read_at, now())` })
        .where('id', '=', id)
        .where('user_id', '=', userId)
        .where('shown', '=', true)
        .returning(['id', 'type', 'title', 'body', 'link', 'read_at', 'created_at'])
        .executeTakeFirst();
      if (!r) throw new AppError('NOT_FOUND');
      return dto(r);
    },

    async readAll(userId: string) {
      const r = await db
        .updateTable('notifications')
        .set({ read_at: new Date() })
        .where('user_id', '=', userId)
        .where('shown', '=', true)
        .where('read_at', 'is', null)
        .executeTakeFirst();
      return { marked: Number(r.numUpdatedRows) };
    },

    async putPreferences(userId: string, b: z.infer<typeof NotificationPreferencesPut>) {
      await db.transaction().execute(async (trx) => {
        for (const i of b.items)
          await trx
            .insertInto('notification_preferences')
            .values({ user_id: userId, type: i.type, in_app: i.inApp, email: i.email })
            .onConflict((oc) =>
              oc.columns(['user_id', 'type']).doUpdateSet({ in_app: i.inApp, email: i.email, updated_at: new Date() })
            )
            .execute();
      });
      return preferences(userId);
    },

    /**
     * Notifies about automatic tasks that are due today or overdue in the creator's time zone: follow-ups, deadlines
     * and invoices. Each (task, due date) is notified once.
     */
    async notifyDueTasks(now: Date = new Date()): Promise<number> {
      const rows = await db
        .selectFrom('tasks as t')
        .innerJoin('creators as c', 'c.id', 't.creator_id')
        .innerJoin('users as u', 'u.id', 'c.user_id')
        .select(['t.id', 't.kind', 't.title', 't.sub', 't.due_on', 't.source_type', 't.source_id', 'u.id as user_id'])
        .where('t.status', '=', 'OPEN')
        .where('t.is_auto', '=', true)
        .where('t.kind', 'in', Object.keys(TASK_TYPE))
        .where('t.due_on', 'is not', null)
        .where('u.status', '=', 'ACTIVE')
        .where(sql<boolean>`t.due_on <= (${now}::timestamptz AT TIME ZONE u.timezone)::date`)
        .where(
          sql<boolean>`NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = u.id
                         AND n.dedupe_key = 'task:' || t.id::text || ':' || t.due_on::text)`
        )
        .orderBy('t.due_on')
        .limit(500)
        .execute();
      let n = 0;
      for (const r of rows) {
        const type = TASK_TYPE[r.kind];
        if (!type) continue;
        const created = await db.transaction().execute((trx) =>
          notify(trx, nd, {
            userId: r.user_id,
            type,
            title: r.title,
            body: r.sub,
            link: taskLink(r.source_type, r.source_id),
            dedupeKey: `task:${r.id}:${r.due_on}`,
          })
        );
        if (created) n++;
      }
      return n;
    },
  };
}
export type NotificationService = ReturnType<typeof createNotificationService>;

export const notificationsDueHandler =
  (s: Pick<NotificationService, 'notifyDueTasks'>): JobHandler =>
  async (_p, ctx) => {
    const n = await s.notifyDueTasks();
    if (n) ctx.logger.info({ notifications: n }, 'due-task notifications created');
  };
