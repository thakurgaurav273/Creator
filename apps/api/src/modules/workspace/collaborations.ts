import {
  addMonths,
  canCollabStatus,
  collabStatusAfterDeliverable,
  deliverableStatusProblem,
  type BarterPutRequest,
  type CampaignMetricCreateRequest,
  type CampaignMetricUpdateRequest,
  type CollabStatusCode,
  type CollaborationUpdateRequest,
  type DeliverableCreateRequest,
  type DeliverableStatusCode,
  type DeliverableUpdateRequest,
  type ExclusivityPutRequest,
  type UsageRightsPutRequest,
} from '@grovyn/contracts';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ServiceDeps } from '../../deps';
import { AppError, fieldError } from '../../lib/errors';
import { decodeCursor, encodeCursor } from '../../lib/pagination';
import { listCollabs, loadCollab, loadDeliverable, metricDto } from './collab-load';
import { checkVersion, creatorCtx, jsonb, type CreatorCtx, type Trx } from './common';
import { syncTasks } from './tasks';

// Collaborations (BUILD_SPEC §3F): the work after a deal is won. The creator can set any status (the UI's select);
// what a status needs is enforced here: PUBLISHED needs the live link (422 LIVE_URL_REQUIRED), COMPLETED and
// CANCELLED record when. A deliverable change can move the collaboration along (collabStatusAfterDeliverable).

type In<T extends z.ZodType> = z.infer<T>;

export function createCollaborationService(d: ServiceDeps) {
  const { db } = d;
  const tx = <T>(fn: (trx: Trx) => Promise<T>) => db.transaction().execute(fn);

  /** Locks this creator's collaboration; every child write goes through it so concurrent edits serialise. */
  async function lockCollab(trx: Trx, c: CreatorCtx, id: string) {
    const r = await trx
      .selectFrom('collaborations')
      .select(['id', 'status', 'version', 'default_revision_limit'])
      .where('id', '=', id)
      .where('creator_id', '=', c.id)
      .forUpdate()
      .executeTakeFirst();
    if (!r) throw new AppError('NOT_FOUND');
    return { ...r, status: r.status as CollabStatusCode };
  }
  /** Locks the deliverable's collaboration, then reads the deliverable. */
  async function lockDeliverable(trx: Trx, c: CreatorCtx, id: string) {
    const owner = await trx
      .selectFrom('deliverables')
      .select('collaboration_id')
      .where('id', '=', id)
      .where('creator_id', '=', c.id)
      .executeTakeFirst();
    if (!owner) throw new AppError('NOT_FOUND');
    const collab = await lockCollab(trx, c, owner.collaboration_id);
    const del = await trx
      .selectFrom('deliverables')
      .select(['id', 'collaboration_id', 'status', 'live_url'])
      .where('id', '=', id)
      .executeTakeFirst();
    if (!del) throw new AppError('NOT_FOUND');
    return { del: { ...del, status: del.status as DeliverableStatusCode }, collab };
  }
  const touch = (trx: Trx, id: string) =>
    trx
      .updateTable('collaborations')
      .set({ updated_at: sql`now()` })
      .where('id', '=', id)
      .execute();
  const bump = { version: sql<number>`version + 1` };

  async function detail(trx: Trx, c: CreatorCtx, id: string) {
    await syncTasks(trx, c.id);
    return loadCollab(trx, c.id, id, c.today);
  }
  async function setStatus(trx: Trx, id: string, to: CollabStatusCode) {
    await trx
      .updateTable('collaborations')
      .set({
        status: to,
        completed_at: to === 'COMPLETED' ? new Date() : null,
        cancelled_at: to === 'CANCELLED' ? new Date() : null,
        ...bump,
      })
      .where('id', '=', id)
      .execute();
  }
  async function assertDeliverableIn(trx: Trx, collabId: string, deliverableId: string | null) {
    if (!deliverableId) return;
    const ok = await trx
      .selectFrom('deliverables')
      .select('id')
      .where('id', '=', deliverableId)
      .where('collaboration_id', '=', collabId)
      .executeTakeFirst();
    if (!ok) throw fieldError('deliverableId', 'Pick a deliverable of this collaboration.');
  }

  return {
    async list(
      userId: string,
      q: { filter: 'active' | 'done' | 'all'; brandId?: string | undefined; limit: number; cursor?: string | undefined }
    ) {
      const c = await creatorCtx(db, userId);
      const cursor = q.cursor ? (decodeCursor(q.cursor, ['timestamp', 'uuid']) as [string, string]) : undefined;
      const rows = await listCollabs(db, c.id, c.today, { ...q, cursor });
      const items = rows.slice(0, q.limit);
      const last = items[items.length - 1];
      return {
        items: items.map((r) => r.dto),
        nextCursor: rows.length > q.limit && last ? encodeCursor(last.key) : null,
      };
    },
    async get(userId: string, id: string) {
      const c = await creatorCtx(db, userId);
      return loadCollab(db, c.id, id, c.today);
    },
    async patch(userId: string, id: string, b: In<typeof CollaborationUpdateRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const cur = await lockCollab(trx, c, id);
        checkVersion(cur.version, b.version);
        const set: Record<string, unknown> = {};
        if (b.title !== undefined) set.title = b.title;
        if (b.brief !== undefined) set.brief = b.brief;
        if (b.references !== undefined) set.references = jsonb(b.references);
        if (b.contractStatus !== undefined) set.contract_status = b.contractStatus;
        if (b.contractLink !== undefined) set.contract_link = b.contractLink;
        if (b.agreedFeePaise !== undefined) set.agreed_fee_paise = b.agreedFeePaise;
        if (b.defaultRevisionLimit !== undefined) set.default_revision_limit = b.defaultRevisionLimit;
        if (b.startOn !== undefined) set.start_on = b.startOn;
        if (b.endOn !== undefined) set.end_on = b.endOn;
        await trx
          .updateTable('collaborations')
          .set({ ...set, ...bump })
          .where('id', '=', id)
          .execute();
        return detail(trx, c, id);
      });
    },
    async status(userId: string, id: string, version: number, to: CollabStatusCode) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const cur = await lockCollab(trx, c, id);
        checkVersion(cur.version, version);
        if (!canCollabStatus(cur.status, to)) throw new AppError('INVALID_TRANSITION');
        await setStatus(trx, id, to);
        return detail(trx, c, id);
      });
    },
    async terms(userId: string, id: string, b: { version: number; advancePct: number; payWithinDays: number }) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const cur = await lockCollab(trx, c, id);
        checkVersion(cur.version, b.version);
        await trx
          .updateTable('collaborations')
          .set({ advance_pct: b.advancePct, pay_within_days: b.payWithinDays, ...bump })
          .where('id', '=', id)
          .execute();
        return detail(trx, c, id);
      });
    },
    async putUsageRights(userId: string, id: string, b: In<typeof UsageRightsPutRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        await lockCollab(trx, c, id);
        const values = {
          scope_text: b.scopeText,
          starts_on: b.startsOn,
          months: b.months,
          ends_on: addMonths(b.startsOn, b.months),
          channels: b.channels,
          paid_usage: b.paidUsage,
          territory: b.territory ?? null,
          notes: b.notes ?? null,
        };
        await trx
          .insertInto('usage_rights')
          .values({ collaboration_id: id, creator_id: c.id, ...values })
          .onConflict((oc) => oc.column('collaboration_id').doUpdateSet(values))
          .execute();
        await touch(trx, id);
        return detail(trx, c, id);
      });
    },
    async putExclusivity(userId: string, id: string, b: In<typeof ExclusivityPutRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        await lockCollab(trx, c, id);
        if (b.startsOn && b.endsOn && b.endsOn < b.startsOn)
          throw fieldError('endsOn', 'End date must be on or after the start date.');
        const values = {
          text: b.text,
          category: b.category ?? null,
          starts_on: b.startsOn ?? null,
          ends_on: b.endsOn ?? null,
        };
        const has = await trx
          .selectFrom('exclusivities')
          .select('id')
          .where('collaboration_id', '=', id)
          .executeTakeFirst();
        if (has) await trx.updateTable('exclusivities').set(values).where('id', '=', has.id).execute();
        else
          await trx
            .insertInto('exclusivities')
            .values({ collaboration_id: id, creator_id: c.id, ...values })
            .execute();
        await touch(trx, id);
        return detail(trx, c, id);
      });
    },
    async deleteExclusivity(userId: string, id: string) {
      await tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        await lockCollab(trx, c, id);
        await trx.deleteFrom('exclusivities').where('collaboration_id', '=', id).execute();
        await touch(trx, id);
        await syncTasks(trx, c.id);
      });
    },
    async putBarter(userId: string, id: string, b: In<typeof BarterPutRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        await lockCollab(trx, c, id);
        const values = {
          item: b.item,
          value_paise: b.valuePaise,
          received: b.received,
          received_on: b.received ? (b.receivedOn ?? c.today) : null,
        };
        await trx
          .insertInto('barter_items')
          .values({ collaboration_id: id, creator_id: c.id, ...values })
          .onConflict((oc) => oc.column('collaboration_id').doUpdateSet(values))
          .execute();
        await touch(trx, id);
        return detail(trx, c, id);
      });
    },
    async deleteBarter(userId: string, id: string) {
      await tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        await lockCollab(trx, c, id);
        await trx.deleteFrom('barter_items').where('collaboration_id', '=', id).execute();
        await touch(trx, id);
      });
    },

    deliverables: {
      async list(userId: string, collabId: string) {
        const c = await creatorCtx(db, userId);
        const col = await loadCollab(db, c.id, collabId, c.today);
        return { items: col.deliverables };
      },
      async create(userId: string, collabId: string, b: In<typeof DeliverableCreateRequest>) {
        return tx(async (trx) => {
          const c = await creatorCtx(trx, userId);
          const col = await lockCollab(trx, c, collabId);
          const order = await trx
            .selectFrom('deliverables')
            .select(sql<number>`coalesce(max(sort_order) + 1, 0)::int`.as('n'))
            .where('collaboration_id', '=', collabId)
            .executeTakeFirstOrThrow();
          const r = await trx
            .insertInto('deliverables')
            .values({
              collaboration_id: collabId,
              creator_id: c.id,
              title: b.title,
              quantity: b.quantity,
              due_on: b.dueOn ?? null,
              publish_by_on: b.publishByOn ?? null,
              platform: b.platform,
              revision_limit: b.revisionLimit ?? col.default_revision_limit,
              notes: b.notes ?? null,
              sort_order: order.n,
            })
            .returning('id')
            .executeTakeFirstOrThrow();
          await touch(trx, collabId);
          await syncTasks(trx, c.id);
          return loadDeliverable(trx, c.id, r.id);
        });
      },
      async patch(userId: string, id: string, b: In<typeof DeliverableUpdateRequest>) {
        return tx(async (trx) => {
          const c = await creatorCtx(trx, userId);
          const { del } = await lockDeliverable(trx, c, id);
          if (b.liveUrl === null && del.status === 'PUBLISHED') throw new AppError('LIVE_URL_REQUIRED');
          const set: Record<string, unknown> = {};
          if (b.title !== undefined) set.title = b.title;
          if (b.quantity !== undefined) set.quantity = b.quantity;
          if (b.dueOn !== undefined) set.due_on = b.dueOn;
          if (b.publishByOn !== undefined) set.publish_by_on = b.publishByOn;
          if (b.platform !== undefined) set.platform = b.platform;
          if (b.revisionLimit !== undefined) set.revision_limit = b.revisionLimit;
          if (b.liveUrl !== undefined) set.live_url = b.liveUrl;
          if (b.notes !== undefined) set.notes = b.notes;
          if (Object.keys(set).length) await trx.updateTable('deliverables').set(set).where('id', '=', id).execute();
          await touch(trx, del.collaboration_id);
          await syncTasks(trx, c.id);
          return loadDeliverable(trx, c.id, id);
        });
      },
      async remove(userId: string, id: string) {
        await tx(async (trx) => {
          const c = await creatorCtx(trx, userId);
          const { del } = await lockDeliverable(trx, c, id);
          await trx.deleteFrom('deliverables').where('id', '=', id).execute();
          await touch(trx, del.collaboration_id);
          await syncTasks(trx, c.id);
        });
      },
      /** Status with its consequences: published needs the link; the collaboration may move along. */
      async status(userId: string, id: string, to: DeliverableStatusCode, liveUrl?: string) {
        return tx(async (trx) => {
          const c = await creatorCtx(trx, userId);
          const { del, collab } = await lockDeliverable(trx, c, id);
          const link = liveUrl ?? del.live_url;
          const problem = deliverableStatusProblem(to, link);
          if (problem) throw new AppError(problem);
          if (del.status !== to || liveUrl !== undefined)
            await trx
              .updateTable('deliverables')
              .set({
                status: to,
                live_url: link,
                ...(to === 'PUBLISHED' && del.status !== 'PUBLISHED' ? { published_at: new Date() } : {}),
              })
              .where('id', '=', id)
              .execute();
          let collabStatus = collab.status;
          const implied = del.status !== to ? collabStatusAfterDeliverable(collab.status, to) : null;
          if (implied && implied !== collab.status) {
            await setStatus(trx, collab.id, implied);
            collabStatus = implied;
          } else await touch(trx, collab.id);
          const left = await trx
            .selectFrom('deliverables')
            .select(sql<number>`(count(*) FILTER (WHERE status <> 'PUBLISHED'))::int`.as('n'))
            .where('collaboration_id', '=', collab.id)
            .executeTakeFirstOrThrow();
          await syncTasks(trx, c.id);
          return {
            deliverable: await loadDeliverable(trx, c.id, id),
            collaborationStatus: collabStatus,
            allPublished: left.n === 0,
          };
        });
      },
      /** A change request: recorded, and the deliverable goes to Changes requested. Over the limit warns only. */
      async addRevision(userId: string, id: string, note: string) {
        return tx(async (trx) => {
          const c = await creatorCtx(trx, userId);
          const { del, collab } = await lockDeliverable(trx, c, id);
          if (del.status === 'PUBLISHED') throw new AppError('INVALID_TRANSITION');
          await trx
            .insertInto('deliverable_revisions')
            .values({ deliverable_id: id, creator_id: c.id, note })
            .execute();
          await trx.updateTable('deliverables').set({ status: 'CHANGES_REQUESTED' }).where('id', '=', id).execute();
          const implied = collabStatusAfterDeliverable(collab.status, 'CHANGES_REQUESTED');
          if (implied && implied !== collab.status) await setStatus(trx, collab.id, implied);
          else await touch(trx, collab.id);
          await syncTasks(trx, c.id);
          return loadDeliverable(trx, c.id, id);
        });
      },
    },

    metrics: {
      async list(userId: string, collabId: string) {
        const c = await creatorCtx(db, userId);
        const col = await loadCollab(db, c.id, collabId, c.today);
        return { items: col.metrics };
      },
      async create(userId: string, collabId: string, b: In<typeof CampaignMetricCreateRequest>) {
        return tx(async (trx) => {
          const c = await creatorCtx(trx, userId);
          await lockCollab(trx, c, collabId);
          await assertDeliverableIn(trx, collabId, b.deliverableId ?? null);
          const r = await trx
            .insertInto('campaign_metrics')
            .values({
              collaboration_id: collabId,
              creator_id: c.id,
              deliverable_id: b.deliverableId ?? null,
              metric: b.metric,
              value: b.value,
              recorded_on: b.recordedOn,
            })
            .returningAll()
            .executeTakeFirstOrThrow();
          await touch(trx, collabId);
          return metricDto(r);
        });
      },
      async patch(userId: string, id: string, b: In<typeof CampaignMetricUpdateRequest>) {
        return tx(async (trx) => {
          const c = await creatorCtx(trx, userId);
          const cur = await trx
            .selectFrom('campaign_metrics')
            .select(['collaboration_id'])
            .where('id', '=', id)
            .where('creator_id', '=', c.id)
            .executeTakeFirst();
          if (!cur) throw new AppError('NOT_FOUND');
          await lockCollab(trx, c, cur.collaboration_id);
          if (b.deliverableId !== undefined) await assertDeliverableIn(trx, cur.collaboration_id, b.deliverableId);
          const set: Record<string, unknown> = {};
          if (b.deliverableId !== undefined) set.deliverable_id = b.deliverableId;
          if (b.metric !== undefined) set.metric = b.metric;
          if (b.value !== undefined) set.value = b.value;
          if (b.recordedOn !== undefined) set.recorded_on = b.recordedOn;
          const r = Object.keys(set).length
            ? await trx
                .updateTable('campaign_metrics')
                .set(set)
                .where('id', '=', id)
                .returningAll()
                .executeTakeFirstOrThrow()
            : await trx.selectFrom('campaign_metrics').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
          await touch(trx, cur.collaboration_id);
          return metricDto(r);
        });
      },
      async remove(userId: string, id: string) {
        const c = await creatorCtx(db, userId);
        const r = await db
          .deleteFrom('campaign_metrics')
          .where('id', '=', id)
          .where('creator_id', '=', c.id)
          .executeTakeFirst();
        if (!r.numDeletedRows) throw new AppError('NOT_FOUND');
      },
    },
  };
}

export type CollaborationService = ReturnType<typeof createCollaborationService>;
