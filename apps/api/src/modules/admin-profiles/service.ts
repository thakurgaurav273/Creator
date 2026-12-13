import type { AdminProfileDecision, AdminProfileListQuery, AdminRequestChanges, ProfileStatus } from '@grovyn/contracts';
import { sql, type Transaction } from 'kysely';
import type { z } from 'zod';
import type { Database } from '../../db/schema';
import type { ServiceDeps } from '../../deps';
import { audit } from '../../lib/audit';
import { AppError } from '../../lib/errors';
import { decodeCursor, page } from '../../lib/pagination';
import type { StaffAuth } from '../../lib/routes';
import { queueEmail } from '../email/queue';
import type { MediaLinks } from '../media/urls';
import { loadProfile, publicUrlOf, toPublicProfile } from '../profiles/load';
import { recordTransition } from '../profiles/service';

// Staff review of profiles before they go public (BUILD_SPEC §7 "Profile publish", D4): approve or ask for
// changes; later edits are listed for review. Hide and restore (safety) arrive in P7.

type Trx = Transaction<Database>;
type Meta = { ipHash: Buffer | null; requestId: string };

export function createAdminProfileService(d: ServiceDeps, links: MediaLinks) {
  const { db } = d;
  // Staff see images of profiles that are not public yet through signed URLs.
  const previewLinks: MediaLinks = { ...links, publicUrl: links.signed };

  async function detail(id: string) {
    const p = await loadProfile(db, id);
    if (!p) throw new AppError('NOT_FOUND');
    const [events, edits] = await Promise.all([
      db
        .selectFrom('profile_events')
        .select(['action', 'from_status', 'to_status', 'actor_type', 'message', 'created_at'])
        .where('creator_id', '=', id)
        .orderBy('created_at', 'desc')
        .limit(100)
        .execute(),
      db
        .selectFrom('profile_edits')
        .select(['id', 'field', 'from_value', 'to_value', 'edited_at', 'reviewed_at'])
        .where('creator_id', '=', id)
        .orderBy('edited_at', 'desc')
        .limit(200)
        .execute(),
    ]);
    return {
      id: p.c.id,
      status: p.c.profile_status,
      version: p.c.version,
      preview: toPublicProfile(p, { appOrigin: d.appOrigin, links: previewLinks }),
      reviewMessage: p.c.review_message,
      hiddenReason: p.c.hidden_reason,
      events: events.map((e) => ({
        action: e.action,
        from: e.from_status,
        to: e.to_status,
        actorType: e.actor_type,
        message: e.message,
        at: e.created_at.toISOString(),
      })),
      edits: edits.map((e) => ({
        id: e.id,
        field: e.field,
        from: e.from_value,
        to: e.to_value,
        editedAt: e.edited_at.toISOString(),
        reviewedAt: e.reviewed_at ? e.reviewed_at.toISOString() : null,
      })),
    };
  }

  /** Locks the creator, checks version and transition, runs `fn`, audits. */
  async function decide(
    id: string,
    version: number,
    staff: StaffAuth,
    meta: Meta,
    action: 'APPROVE' | 'REQUEST_CHANGES',
    to: ProfileStatus,
    fn: (trx: Trx, c: { id: string; user_id: string; display_name: string; slug: string }) => Promise<void>,
    message: string | null
  ) {
    await db.transaction().execute(async (trx) => {
      const c = await trx
        .selectFrom('creators')
        .select(['id', 'user_id', 'profile_status', 'version', 'display_name', 'slug'])
        .where('id', '=', id)
        .forUpdate()
        .executeTakeFirst();
      if (!c) throw new AppError('NOT_FOUND');
      if (c.version !== version) throw new AppError('VERSION_CONFLICT', { details: { currentVersion: c.version } });
      await recordTransition(trx, c, action, to, { type: 'STAFF', userId: staff.userId }, message);
      await fn(trx, c);
      await audit(trx, {
        actorType: 'STAFF',
        actorUserId: staff.userId,
        category: 'PROFILES',
        action: `profile.${action.toLowerCase()}`,
        subjectType: 'creator',
        subjectId: c.id,
        details: { slug: c.slug, from: c.profile_status, to },
        ipHash: meta.ipHash,
        requestId: meta.requestId,
      });
    });
    return detail(id);
  }

  const emailOf = async (trx: Trx, userId: string) =>
    (await trx.selectFrom('users').select('email').where('id', '=', userId).executeTakeFirstOrThrow()).email;

  return {
    detail,

    async list(q: z.infer<typeof AdminProfileListQuery>) {
      // The review queue is oldest first; every other view is most recently changed first.
      const queue = q.status === 'IN_REVIEW';
      const keyExpr = queue ? sql`c.submitted_for_review_at` : sql`c.updated_at`;
      let query = db
        .selectFrom('creators as c')
        .leftJoin('categories as cat', 'cat.id', 'c.primary_category_id')
        .select([
          'c.id',
          'c.slug',
          'c.display_name',
          'c.profile_status',
          'c.city',
          'c.submitted_for_review_at',
          'c.published_at',
          'cat.label as category',
          sql<string>`${keyExpr}::text`.as('sort_key'),
          sql<number>`(SELECT count(*)::int FROM profile_edits e WHERE e.creator_id = c.id AND e.reviewed_at IS NULL)`.as('unreviewed'),
        ]);
      if (q.status) query = query.where('c.profile_status', '=', q.status);
      if (q.cursor) {
        const [k, id] = decodeCursor(q.cursor, ['timestamp', 'uuid']);
        query = query.where(sql<boolean>`(${keyExpr}, c.id) ${sql.raw(queue ? '>' : '<')} (${k}::timestamptz, ${id}::uuid)`);
      }
      const dir = queue ? 'asc' : 'desc';
      const rows = await query
        .orderBy(keyExpr, dir)
        .orderBy('c.id', dir)
        .limit(q.limit + 1)
        .execute();
      const res = page(rows, q.limit, (r) => [r.sort_key, r.id]);
      return {
        items: res.items.map((r) => ({
          id: r.id,
          slug: r.slug,
          displayName: r.display_name,
          status: r.profile_status,
          category: r.category,
          city: r.city,
          submittedForReviewAt: r.submitted_for_review_at ? r.submitted_for_review_at.toISOString() : null,
          publishedAt: r.published_at ? r.published_at.toISOString() : null,
          unreviewedEdits: r.unreviewed,
        })),
        nextCursor: res.nextCursor,
      };
    },

    approve(id: string, b: z.infer<typeof AdminProfileDecision>, staff: StaffAuth, meta: Meta) {
      return decide(
        id,
        b.version,
        staff,
        meta,
        'APPROVE',
        'PUBLISHED',
        async (trx, c) => {
          const now = new Date();
          await trx
            .updateTable('creators')
            .set({
              profile_status: 'PUBLISHED',
              reviewed_by_grovyn_at: now,
              reviewed_by: staff.userId,
              published_at: now,
              first_published_at: sql`coalesce(first_published_at, ${now})`,
              public_updated_at: now,
              review_message: null,
              version: sql`version + 1`,
            })
            .where('id', '=', c.id)
            .execute();
          // What was reviewed now is the baseline for later edits.
          await trx
            .updateTable('profile_edits')
            .set({ reviewed_at: now, reviewed_by: staff.userId })
            .where('creator_id', '=', c.id)
            .where('reviewed_at', 'is', null)
            .execute();
          await queueEmail(trx, d.email, {
            template: 'profile_published',
            to: await emailOf(trx, c.user_id),
            vars: { displayName: c.display_name, profileUrl: publicUrlOf(d.appOrigin, c.slug) },
            related: { type: 'creator', id: c.id },
          });
        },
        b.message ?? null
      );
    },

    requestChanges(id: string, b: z.infer<typeof AdminRequestChanges>, staff: StaffAuth, meta: Meta) {
      return decide(
        id,
        b.version,
        staff,
        meta,
        'REQUEST_CHANGES',
        'CHANGES_REQUESTED',
        async (trx, c) => {
          await trx
            .updateTable('creators')
            .set({ profile_status: 'CHANGES_REQUESTED', review_message: b.message, reviewed_by: staff.userId, version: sql`version + 1` })
            .where('id', '=', c.id)
            .execute();
          await queueEmail(trx, d.email, {
            template: 'profile_changes_requested',
            to: await emailOf(trx, c.user_id),
            vars: { displayName: c.display_name, message: b.message, editUrl: `${d.appOrigin}/app/profile` },
            related: { type: 'creator', id: c.id },
          });
        },
        b.message
      );
    },

    /** Marks every post-publish edit listed so far as reviewed (D4). */
    async reviewEdits(id: string, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const c = await trx.selectFrom('creators').select(['id', 'slug']).where('id', '=', id).executeTakeFirst();
        if (!c) throw new AppError('NOT_FOUND');
        const r = await trx
          .updateTable('profile_edits')
          .set({ reviewed_at: new Date(), reviewed_by: staff.userId })
          .where('creator_id', '=', id)
          .where('reviewed_at', 'is', null)
          .executeTakeFirst();
        await audit(trx, {
          actorType: 'STAFF',
          actorUserId: staff.userId,
          category: 'PROFILES',
          action: 'profile.edits_reviewed',
          subjectType: 'creator',
          subjectId: id,
          details: { slug: c.slug, count: Number(r.numUpdatedRows) },
          ipHash: meta.ipHash,
          requestId: meta.requestId,
        });
      });
      return detail(id);
    },
  };
}
export type AdminProfileService = ReturnType<typeof createAdminProfileService>;
