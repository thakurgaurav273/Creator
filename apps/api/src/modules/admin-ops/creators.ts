import {
  csvCell,
  type AdminCreatorListQuery,
  type OwnershipCheckRequest,
  type OwnershipMethod,
  type ProfileStatus,
} from '@grovyn/contracts';
import { sql, type Transaction } from 'kysely';
import type { z } from 'zod';
import type { Database } from '../../db/schema';
import type { ServiceDeps } from '../../deps';
import { audit } from '../../lib/audit';
import { DEFAULT_TIMEZONE, dateIn } from '../../lib/dates';
import { AppError } from '../../lib/errors';
import { decodeCursor, page } from '../../lib/pagination';
import type { StaffAuth } from '../../lib/routes';
import { queueEmail } from '../email/queue';
import { publicUrlOf } from '../profiles/load';
import { recordTransition } from '../profiles/service';

// Admin › Creators (FRONTEND_CONTRACT §4.4 CreatorsView, §7.3; Q4, Q13, Q29; ADR-017): the list and drawer,
// Founding Creator badge, suspend / reinstate (step-up), staff notes, social ownership checks, CSV export (step-up)
// and taking a profile down (HIDDEN_BY_ADMIN) or restoring it.

type Trx = Transaction<Database>;
type Db = ServiceDeps['db'];
type Meta = { ipHash: Buffer | null; requestId: string };
const iso = (d: Date | null) => (d ? d.toISOString() : null);
const likePattern = (q: string) => `%${q.replace(/[\\%_]/g, (m) => '\\' + m)}%`;

/** A featured placement counts while it is open and today (IST) is between its dates. */
const featuredSql = (today: string) =>
  sql<boolean>`EXISTS (SELECT 1 FROM featured_creators f WHERE f.creator_id = c.id AND f.ended_at IS NULL
                AND f.starts_on <= ${today}::date AND (f.ends_on IS NULL OR f.ends_on >= ${today}::date))`;

const listQuery = (q: Db, today: string) =>
  q
    .selectFrom('creators as c')
    .innerJoin('users as u', 'u.id', 'c.user_id')
    .leftJoin('categories as cat', 'cat.id', 'c.primary_category_id')
    .select([
      'c.id',
      'c.display_name',
      'c.slug',
      'c.city',
      'c.profile_status',
      'c.founding_badge_at',
      'c.created_at',
      'u.status as account_status',
      'cat.label as category',
      featuredSql(today).as('featured'),
      sql<boolean>`EXISTS (SELECT 1 FROM profile_edits e WHERE e.creator_id = c.id AND e.reviewed_at IS NULL)`.as(
        'edited'
      ),
      sql<number>`(SELECT count(*)::int FROM social_accounts s
                    WHERE s.creator_id = c.id AND s.ownership_status = 'OWNERSHIP_CHECKED')`.as('checked'),
      sql<number>`(SELECT count(*)::int FROM social_accounts s WHERE s.creator_id = c.id)`.as('socials'),
      sql<string>`c.created_at::text`.as('k'),
    ]);
type ListRow = Awaited<ReturnType<ReturnType<typeof listQuery>['executeTakeFirstOrThrow']>>;
const summary = (r: ListRow) => ({
  id: r.id,
  displayName: r.display_name,
  slug: r.slug,
  category: r.category,
  city: r.city,
  profileStatus: r.profile_status,
  edited: r.edited,
  accountStatus: r.account_status,
  ownershipChecked: { checked: r.checked, total: r.socials },
  featured: r.featured,
  foundingBadge: r.founding_badge_at !== null,
  joinedAt: r.created_at.toISOString(),
});

/** Suspends an account (Q29): sessions end, the profile disappears from public pages, the creator is told why. */
export async function suspendUser(
  trx: Trx,
  d: Pick<ServiceDeps, 'email'>,
  userId: string,
  reason: string,
  staff: StaffAuth
): Promise<void> {
  const u = await trx
    .selectFrom('users')
    .select(['status', 'email'])
    .where('id', '=', userId)
    .forUpdate()
    .executeTakeFirst();
  if (!u) throw new AppError('NOT_FOUND');
  if (u.status !== 'ACTIVE' && u.status !== 'DELETION_PENDING') throw new AppError('INVALID_TRANSITION');
  await trx
    .updateTable('users')
    .set({
      status: 'SUSPENDED',
      suspended_at: new Date(),
      suspended_by: staff.userId,
      suspended_reason: reason,
      version: sql`version + 1`,
    })
    .where('id', '=', userId)
    .execute();
  await trx
    .updateTable('sessions')
    .set({ revoked_at: new Date(), revoke_reason: 'account suspended' })
    .where('user_id', '=', userId)
    .where('revoked_at', 'is', null)
    .execute();
  const c = await trx.selectFrom('creators').select('display_name').where('user_id', '=', userId).executeTakeFirst();
  await queueEmail(trx, d.email, {
    template: 'account_suspended',
    to: u.email,
    vars: { displayName: c?.display_name ?? 'there', reason },
    related: { type: 'user', id: userId },
  });
}

/** Takes a profile down (HIDDEN_BY_ADMIN) with a reason the creator is emailed. Already hidden: no change. */
export async function hideProfile(
  trx: Trx,
  d: Pick<ServiceDeps, 'email'>,
  creatorId: string,
  reason: string,
  staff: StaffAuth,
  version: number | null
): Promise<void> {
  const c = await trx
    .selectFrom('creators as c')
    .innerJoin('users as u', 'u.id', 'c.user_id')
    .select(['c.id', 'c.profile_status', 'c.version', 'c.display_name', 'u.email'])
    .where('c.id', '=', creatorId)
    .forUpdate('c')
    .executeTakeFirst();
  if (!c) throw new AppError('NOT_FOUND');
  if (version !== null && c.version !== version)
    throw new AppError('VERSION_CONFLICT', { details: { currentVersion: c.version } });
  if (c.profile_status === 'HIDDEN_BY_ADMIN') return;
  await recordTransition(
    trx,
    { id: c.id, profile_status: c.profile_status as ProfileStatus },
    'HIDE',
    'HIDDEN_BY_ADMIN',
    { type: 'STAFF', userId: staff.userId },
    reason
  );
  await trx
    .updateTable('creators')
    .set({
      profile_status: 'HIDDEN_BY_ADMIN',
      hidden_reason: reason,
      public_updated_at: new Date(),
      version: sql`version + 1`,
    })
    .where('id', '=', c.id)
    .execute();
  await queueEmail(trx, d.email, {
    template: 'profile_hidden',
    to: c.email,
    vars: { displayName: c.display_name, reason },
    related: { type: 'creator', id: c.id },
  });
}

export function createAdminCreatorService(d: ServiceDeps) {
  const { db } = d;

  const record = (
    q: Trx | Db,
    staff: StaffAuth,
    category: 'PROFILES' | 'DECISIONS' | 'EXPORTS',
    action: string,
    subjectType: string,
    subjectId: string,
    meta: Meta,
    details: Record<string, unknown> = {}
  ) =>
    audit(q, {
      actorType: 'STAFF',
      actorUserId: staff.userId,
      category,
      action,
      subjectType,
      subjectId,
      details,
      ipHash: meta.ipHash,
      requestId: meta.requestId,
    });

  async function staffNames(ids: (string | null)[]) {
    const list = [...new Set(ids.filter((x): x is string => !!x))];
    if (!list.length) return new Map<string, string>();
    const rows = await db
      .selectFrom('staff_members')
      .select(['user_id', 'name'])
      .where('user_id', 'in', list)
      .execute();
    return new Map(rows.map((x) => [x.user_id, x.name]));
  }

  async function detail(id: string) {
    const r = await listQuery(db, dateIn(DEFAULT_TIMEZONE))
      .select([
        'u.id as user_id',
        'u.email',
        'u.email_verified_at',
        'u.suspended_at',
        'u.suspended_by',
        'u.suspended_reason',
        'c.reviewed_by_grovyn_at',
        'c.published_at',
        'c.hidden_reason',
        'c.version',
      ])
      .where('c.id', '=', id)
      .executeTakeFirst();
    if (!r) throw new AppError('NOT_FOUND');
    const [socials, app, notes, events, audits] = await Promise.all([
      db
        .selectFrom('social_accounts as s')
        .innerJoin('social_platforms as p', 'p.id', 's.platform_id')
        .select([
          's.id',
          'p.label as platform',
          's.handle',
          's.url',
          's.ownership_status',
          's.ownership_method',
          's.ownership_note',
          's.ownership_checked_by',
          's.ownership_checked_at',
        ])
        .where('s.creator_id', '=', id)
        .orderBy('s.sort_order')
        .execute(),
      db
        .selectFrom('applications')
        .select(['id', 'reference', 'state', 'submitted_at', 'decided_at', 'decided_by'])
        .where('user_id', '=', r.user_id)
        .orderBy('submitted_at', 'desc')
        .executeTakeFirst(),
      db
        .selectFrom('creator_notes')
        .select(['id', 'body', 'author_user_id', 'created_at'])
        .where('creator_id', '=', id)
        .orderBy('created_at', 'desc')
        .execute(),
      db
        .selectFrom('profile_events')
        .select(['action', 'actor_type', 'actor_user_id', 'message', 'created_at'])
        .where('creator_id', '=', id)
        .orderBy('created_at', 'desc')
        .limit(100)
        .execute(),
      db
        .selectFrom('audit_log')
        .select(['action', 'actor_user_id', 'details', 'at'])
        .where('subject_type', '=', 'creator')
        .where('subject_id', '=', id)
        .where('actor_type', '=', 'STAFF')
        .orderBy('at', 'desc')
        .limit(100)
        .execute(),
    ]);
    const who = await staffNames([
      r.suspended_by,
      app?.decided_by ?? null,
      ...socials.map((s) => s.ownership_checked_by),
      ...notes.map((n) => n.author_user_id),
      ...events.map((e) => e.actor_user_id),
      ...audits.map((a) => a.actor_user_id),
    ]);
    const ref = (uid: string | null) => (uid ? { id: uid, name: who.get(uid) ?? 'Former staff' } : null);
    const reasonOf = (details: unknown) => {
      const v = (details as Record<string, unknown> | null)?.reason;
      return typeof v === 'string' ? v : null;
    };
    const history = [
      ...events.map((e) => ({
        action: `profile.${e.action.toLowerCase()}`,
        by:
          e.actor_type === 'STAFF'
            ? (who.get(e.actor_user_id ?? '') ?? 'Staff')
            : e.actor_type === 'CREATOR'
              ? 'Creator'
              : 'System',
        detail: e.message,
        at: e.created_at,
      })),
      ...audits
        .filter((a) => !a.action.startsWith('profile.'))
        .map((a) => ({
          action: a.action,
          by: who.get(a.actor_user_id ?? '') ?? 'Staff',
          detail: reasonOf(a.details),
          at: a.at,
        })),
    ]
      .sort((x, y) => y.at.getTime() - x.at.getTime())
      .slice(0, 100)
      .map((h) => ({ ...h, at: h.at.toISOString() }));
    return {
      ...summary(r),
      email: r.email,
      emailConfirmedAt: iso(r.email_verified_at),
      publicUrl: publicUrlOf(d.appOrigin, r.slug),
      reviewedAt: iso(r.reviewed_by_grovyn_at),
      publishedAt: iso(r.published_at),
      foundingBadgeAt: iso(r.founding_badge_at),
      hiddenReason: r.hidden_reason,
      version: r.version,
      suspension: r.suspended_at
        ? { at: r.suspended_at.toISOString(), by: ref(r.suspended_by), reason: r.suspended_reason }
        : null,
      socials: socials.map((s) => ({
        id: s.id,
        platform: s.platform,
        handle: s.handle,
        url: s.url,
        ownershipStatus: s.ownership_status,
        ownershipMethod: s.ownership_method as OwnershipMethod | null,
        ownershipNote: s.ownership_note,
        checkedBy: ref(s.ownership_checked_by),
        checkedAt: iso(s.ownership_checked_at),
      })),
      application: app
        ? {
            id: app.id,
            reference: app.reference,
            state: app.state,
            submittedAt: app.submitted_at.toISOString(),
            decidedAt: iso(app.decided_at),
            decidedBy: ref(app.decided_by),
          }
        : null,
      notes: notes.map((n) => ({
        id: n.id,
        body: n.body,
        author: ref(n.author_user_id),
        at: n.created_at.toISOString(),
      })),
      history,
    };
  }

  const userOf = async (q: Trx | Db, creatorId: string) => {
    const c = await q.selectFrom('creators').select(['user_id', 'slug']).where('id', '=', creatorId).executeTakeFirst();
    if (!c) throw new AppError('NOT_FOUND');
    return c;
  };

  return {
    detail,

    async list(q: z.infer<typeof AdminCreatorListQuery>) {
      const today = dateIn(DEFAULT_TIMEZONE);
      let query = listQuery(db, today);
      if (q.filter === 'published')
        query = query.where('c.profile_status', '=', 'PUBLISHED').where('u.status', '=', 'ACTIVE');
      if (q.filter === 'in_review') query = query.where('c.profile_status', '=', 'IN_REVIEW');
      if (q.filter === 'setup_pending') query = query.where('c.profile_status', '=', 'DRAFT');
      if (q.filter === 'featured') query = query.where(featuredSql(today));
      if (q.filter === 'suspended') query = query.where('u.status', '=', 'SUSPENDED');
      if (q.q) {
        const like = likePattern(q.q);
        query = query.where((eb) =>
          eb.or([eb('c.display_name', 'ilike', like), eb('c.slug', 'ilike', like), eb(sql`c.id::text`, 'ilike', like)])
        );
      }
      if (q.cursor) {
        const [k, id] = decodeCursor(q.cursor, ['timestamp', 'uuid']);
        query = query.where(sql<boolean>`(c.created_at, c.id) < (${k}::timestamptz, ${id}::uuid)`);
      }
      const rows = await query
        .orderBy('c.created_at', 'desc')
        .orderBy('c.id', 'desc')
        .limit(q.limit + 1)
        .execute();
      const p = page(rows, q.limit, (r) => [r.k, r.id]);
      return { items: p.items.map(summary), nextCursor: p.nextCursor };
    },

    /** Q13: the Founding Creator badge is a staff decision with a recorded reason; no automatic rule. */
    async foundingBadge(id: string, granted: boolean, reason: string, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        await userOf(trx, id);
        await trx
          .updateTable('creators')
          .set(
            granted
              ? {
                  founding_badge_at: sql`coalesce(founding_badge_at, now())`,
                  founding_badge_by: staff.userId,
                  public_updated_at: new Date(),
                }
              : { founding_badge_at: null, founding_badge_by: null, public_updated_at: new Date() }
          )
          .where('id', '=', id)
          .execute();
        await record(
          trx,
          staff,
          'PROFILES',
          `creator.founding_badge_${granted ? 'grant' : 'remove'}`,
          'creator',
          id,
          meta,
          {
            reason,
          }
        );
      });
      return detail(id);
    },

    async suspend(id: string, reason: string, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const c = await userOf(trx, id);
        await suspendUser(trx, d, c.user_id, reason, staff);
        await record(trx, staff, 'DECISIONS', 'creator.suspend', 'creator', id, meta, { reason });
      });
      return detail(id);
    },

    async reinstate(id: string, reason: string, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const c = await userOf(trx, id);
        const r = await trx
          .updateTable('users')
          .set({
            status: 'ACTIVE',
            suspended_at: null,
            suspended_by: null,
            suspended_reason: null,
            version: sql`version + 1`,
          })
          .where('id', '=', c.user_id)
          .where('status', '=', 'SUSPENDED')
          .executeTakeFirst();
        if (!Number(r.numUpdatedRows)) throw new AppError('INVALID_TRANSITION');
        await record(trx, staff, 'DECISIONS', 'creator.reinstate', 'creator', id, meta, { reason });
      });
      return detail(id);
    },

    async addNote(id: string, body: string, staff: StaffAuth) {
      await userOf(db, id);
      await db.insertInto('creator_notes').values({ creator_id: id, author_user_id: staff.userId, body }).execute();
      return detail(id);
    },

    /** Q4: record a real ownership check (never "verified"); follower counts are not checked by this. */
    async ownershipCheck(socialId: string, b: z.infer<typeof OwnershipCheckRequest>, staff: StaffAuth, meta: Meta) {
      const creatorId = await db.transaction().execute(async (trx) => {
        const s = await trx
          .updateTable('social_accounts')
          .set({
            ownership_status: 'OWNERSHIP_CHECKED',
            ownership_method: b.method,
            ownership_note: b.note,
            ownership_checked_by: staff.userId,
            ownership_checked_at: new Date(),
          })
          .where('id', '=', socialId)
          .returning(['creator_id', 'url'])
          .executeTakeFirst();
        if (!s) throw new AppError('NOT_FOUND');
        await trx
          .updateTable('creators')
          .set({ public_updated_at: new Date() })
          .where('id', '=', s.creator_id)
          .execute();
        await record(trx, staff, 'PROFILES', 'social.ownership_checked', 'creator', s.creator_id, meta, {
          socialAccountId: socialId,
          method: b.method,
          url: s.url,
        });
        return s.creator_id;
      });
      return detail(creatorId);
    },

    async removeOwnershipCheck(socialId: string, staff: StaffAuth, meta: Meta) {
      const creatorId = await db.transaction().execute(async (trx) => {
        const s = await trx
          .updateTable('social_accounts')
          .set({
            ownership_status: 'ADDED_BY_CREATOR',
            ownership_method: null,
            ownership_note: null,
            ownership_checked_by: null,
            ownership_checked_at: null,
          })
          .where('id', '=', socialId)
          .returning(['creator_id', 'url'])
          .executeTakeFirst();
        if (!s) throw new AppError('NOT_FOUND');
        await trx
          .updateTable('creators')
          .set({ public_updated_at: new Date() })
          .where('id', '=', s.creator_id)
          .execute();
        await record(trx, staff, 'PROFILES', 'social.ownership_removed', 'creator', s.creator_id, meta, {
          socialAccountId: socialId,
          url: s.url,
        });
        return s.creator_id;
      });
      return detail(creatorId);
    },

    /** Creators CSV (export permission + step-up). Public and status fields only; audited. */
    async exportCsv(staff: StaffAuth, meta: Meta) {
      const rows = await db
        .selectFrom('creators as c')
        .innerJoin('users as u', 'u.id', 'c.user_id')
        .leftJoin('categories as cat', 'cat.id', 'c.primary_category_id')
        .select(['c.id', 'c.display_name', 'c.slug', 'cat.label as category', 'c.city', 'c.profile_status', 'u.status'])
        .where('u.status', '<>', 'DELETED')
        .orderBy('c.created_at')
        .execute();
      const header = ['creator_id', 'name', 'slug', 'category', 'city', 'profile_status', 'account_status'];
      const lines = rows.map((r) =>
        [r.id, r.display_name, r.slug, r.category, r.city, r.profile_status, r.status].map((v) => csvCell(v)).join(',')
      );
      await record(db, staff, 'EXPORTS', 'creators.export', 'creators', 'all', meta, { rows: rows.length });
      return [header.join(','), ...lines].join('\r\n') + '\r\n';
    },

    async hide(id: string, version: number, reason: string, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        await hideProfile(trx, d, id, reason, staff, version);
        await record(trx, staff, 'PROFILES', 'profile.hide', 'creator', id, meta, { reason });
      });
      return detail(id);
    },

    /** Lifts HIDDEN_BY_ADMIN: back to PUBLISHED if it was ever approved, otherwise to DRAFT. */
    async restore(id: string, version: number, reason: string, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const c = await trx
          .selectFrom('creators')
          .select(['id', 'profile_status', 'version', 'first_published_at'])
          .where('id', '=', id)
          .forUpdate()
          .executeTakeFirst();
        if (!c) throw new AppError('NOT_FOUND');
        if (c.version !== version) throw new AppError('VERSION_CONFLICT', { details: { currentVersion: c.version } });
        const to: ProfileStatus = c.first_published_at ? 'PUBLISHED' : 'DRAFT';
        await recordTransition(
          trx,
          { id: c.id, profile_status: c.profile_status as ProfileStatus },
          'RESTORE',
          to,
          { type: 'STAFF', userId: staff.userId },
          reason
        );
        await trx
          .updateTable('creators')
          .set({ profile_status: to, hidden_reason: null, public_updated_at: new Date(), version: sql`version + 1` })
          .where('id', '=', id)
          .execute();
        await record(trx, staff, 'PROFILES', 'profile.restore', 'creator', id, meta, { reason, to });
      });
      return detail(id);
    },
  };
}
export type AdminCreatorService = ReturnType<typeof createAdminCreatorService>;
