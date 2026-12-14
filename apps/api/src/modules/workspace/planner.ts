import {
  daysBetween,
  PortfolioItemInput,
  type PlanItemCreateRequest,
  type PlanItemUpdateRequest,
  type PlanToPortfolioRequest,
} from '@grovyn/contracts';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ServiceDeps } from '../../deps';
import { AppError, fieldError } from '../../lib/errors';
import type { PresenceService } from '../presence/service';
import { checkVersion, creatorCtx, iso, type CreatorCtx, type Q, type Trx } from './common';
import { syncTasks } from './tasks';

// Content planner (BUILD_SPEC §3H): ideas → drafting → scheduled → published, a calendar that also shows
// deliverable dates, and "Add to portfolio", which turns a published post into a portfolio item in one transaction.

type In<T extends z.ZodType> = z.infer<T>;
type Platform = 'INSTAGRAM' | 'YOUTUBE' | 'FACEBOOK' | 'DELIVERY_APPS' | 'WEBSITE' | 'ON_LOCATION' | 'OTHER';
type Stage = 'IDEAS' | 'DRAFTING' | 'SCHEDULED' | 'PUBLISHED';

export const MAX_CALENDAR_DAYS = 92;

const planQuery = (q: Q, creatorId: string) =>
  q
    .selectFrom('content_plan_items as p')
    .leftJoin('collaborations as c', 'c.id', 'p.collaboration_id')
    .selectAll('p')
    .select(['c.title as collab_title'])
    .where('p.creator_id', '=', creatorId);
type PlanRow = Awaited<ReturnType<ReturnType<typeof planQuery>['executeTakeFirstOrThrow']>>;

const planDto = (p: PlanRow) => ({
  id: p.id,
  title: p.title,
  stage: p.stage as Stage,
  platform: p.platform as Platform,
  plannedOn: p.planned_on,
  caption: p.caption,
  referenceUrl: p.reference_url,
  collaboration: p.collaboration_id ? { id: p.collaboration_id, title: p.collab_title ?? '' } : null,
  portfolioItemId: p.portfolio_item_id,
  publishedAt: iso(p.published_at),
  version: p.version,
  createdAt: p.created_at.toISOString(),
  updatedAt: p.updated_at.toISOString(),
});

type CalendarEvent = {
  type: 'CONTENT' | 'DELIVERABLE_DUE' | 'DELIVERABLE_PUBLISH';
  date: string;
  title: string;
  planItemId: string | null;
  deliverableId: string | null;
  collaborationId: string | null;
  done: boolean;
};

export function createPlannerService(d: ServiceDeps, presence: () => PresenceService) {
  const { db } = d;
  const tx = <T>(fn: (trx: Trx) => Promise<T>) => db.transaction().execute(fn);

  async function one(q: Q, creatorId: string, id: string) {
    const p = await planQuery(q, creatorId).where('p.id', '=', id).executeTakeFirst();
    if (!p) throw new AppError('NOT_FOUND');
    return planDto(p);
  }
  async function assertCollab(q: Q, c: CreatorCtx, id: string | null | undefined) {
    if (!id) return;
    const ok = await q
      .selectFrom('collaborations')
      .select('id')
      .where('id', '=', id)
      .where('creator_id', '=', c.id)
      .executeTakeFirst();
    if (!ok) throw fieldError('collaborationId', 'Pick one of your collaborations.');
  }
  async function lockItem(trx: Trx, c: CreatorCtx, id: string) {
    const r = await trx
      .selectFrom('content_plan_items')
      .select(['id', 'version', 'stage', 'title', 'platform', 'reference_url', 'collaboration_id', 'portfolio_item_id'])
      .where('id', '=', id)
      .where('creator_id', '=', c.id)
      .forUpdate()
      .executeTakeFirst();
    if (!r) throw new AppError('NOT_FOUND');
    return r;
  }

  return {
    async list(userId: string, q: { from?: string | undefined; to?: string | undefined; stage?: Stage | undefined }) {
      const c = await creatorCtx(db, userId);
      let query = planQuery(db, c.id);
      if (q.from) query = query.where('p.planned_on', '>=', q.from);
      if (q.to) query = query.where('p.planned_on', '<=', q.to);
      if (q.stage) query = query.where('p.stage', '=', q.stage);
      const rows = await query
        .orderBy(sql`p.planned_on asc nulls last`)
        .orderBy('p.created_at', 'asc')
        .limit(500)
        .execute();
      return { items: rows.map(planDto) };
    },

    async calendar(userId: string, from: string, to: string) {
      if (to < from) throw fieldError('to', 'The end date must be on or after the start date.');
      if (daysBetween(from, to) > MAX_CALENDAR_DAYS)
        throw fieldError('to', `Ask for at most ${MAX_CALENDAR_DAYS} days at a time.`);
      const c = await creatorCtx(db, userId);
      const plan = await db
        .selectFrom('content_plan_items')
        .select(['id', 'title', 'planned_on', 'stage', 'collaboration_id'])
        .where('creator_id', '=', c.id)
        .where('planned_on', '>=', from)
        .where('planned_on', '<=', to)
        .execute();
      const dels = await db
        .selectFrom('deliverables as d')
        .innerJoin('collaborations as c', 'c.id', 'd.collaboration_id')
        .select([
          'd.id',
          'd.title',
          'd.status',
          'd.due_on',
          'd.publish_by_on',
          'c.id as collab_id',
          'c.title as collab',
        ])
        .where('d.creator_id', '=', c.id)
        .where('c.status', '<>', 'CANCELLED')
        .where((eb) => eb.or([eb.between('d.due_on', from, to), eb.between('d.publish_by_on', from, to)]))
        .execute();
      const events: CalendarEvent[] = plan.map((p) => ({
        type: 'CONTENT',
        date: p.planned_on as string,
        title: p.title,
        planItemId: p.id,
        deliverableId: null,
        collaborationId: p.collaboration_id,
        done: p.stage === 'PUBLISHED',
      }));
      const inRange = (x: string | null): x is string => !!x && x >= from && x <= to;
      for (const x of dels) {
        const base = {
          planItemId: null,
          deliverableId: x.id,
          collaborationId: x.collab_id,
          title: `${x.collab}: ${x.title}`,
        };
        if (inRange(x.due_on))
          events.push({
            ...base,
            type: 'DELIVERABLE_DUE',
            date: x.due_on,
            done: ['SUBMITTED', 'APPROVED', 'PUBLISHED'].includes(x.status),
          });
        if (inRange(x.publish_by_on))
          events.push({ ...base, type: 'DELIVERABLE_PUBLISH', date: x.publish_by_on, done: x.status === 'PUBLISHED' });
      }
      events.sort((a, b) => (a.date === b.date ? a.title.localeCompare(b.title) : a.date < b.date ? -1 : 1));
      return { events };
    },

    async create(userId: string, b: In<typeof PlanItemCreateRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        await assertCollab(trx, c, b.collaborationId);
        const r = await trx
          .insertInto('content_plan_items')
          .values({
            creator_id: c.id,
            title: b.title,
            stage: b.stage,
            platform: b.platform,
            planned_on: b.plannedOn ?? null,
            caption: b.caption ?? null,
            reference_url: b.referenceUrl ?? null,
            collaboration_id: b.collaborationId ?? null,
            published_at: b.stage === 'PUBLISHED' ? new Date() : null,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await syncTasks(trx, c.id);
        return one(trx, c.id, r.id);
      });
    },

    async patch(userId: string, id: string, b: In<typeof PlanItemUpdateRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const cur = await lockItem(trx, c, id);
        checkVersion(cur.version, b.version);
        if (b.collaborationId !== undefined) await assertCollab(trx, c, b.collaborationId);
        const set: Record<string, unknown> = {};
        if (b.title !== undefined) set.title = b.title;
        if (b.platform !== undefined) set.platform = b.platform;
        if (b.plannedOn !== undefined) set.planned_on = b.plannedOn;
        if (b.caption !== undefined) set.caption = b.caption;
        if (b.referenceUrl !== undefined) set.reference_url = b.referenceUrl;
        if (b.collaborationId !== undefined) set.collaboration_id = b.collaborationId;
        if (b.stage !== undefined && b.stage !== cur.stage) {
          set.stage = b.stage;
          set.published_at = b.stage === 'PUBLISHED' ? new Date() : null;
        }
        await trx
          .updateTable('content_plan_items')
          .set({ ...set, version: sql`version + 1` })
          .where('id', '=', id)
          .execute();
        await syncTasks(trx, c.id);
        return one(trx, c.id, id);
      });
    },

    async remove(userId: string, id: string) {
      await tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        await lockItem(trx, c, id);
        await trx.deleteFrom('content_plan_items').where('id', '=', id).execute();
        await syncTasks(trx, c.id);
      });
    },

    /** "Add to portfolio": one transaction makes the portfolio item and marks the plan item published. */
    async toPortfolio(userId: string, id: string, b: In<typeof PlanToPortfolioRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const cur = await lockItem(trx, c, id);
        if (cur.portfolio_item_id) throw new AppError('INVALID_TRANSITION');
        const ref = cur.reference_url && /^https:\/\/\S+$/.test(cur.reference_url) ? cur.reference_url : undefined;
        const url = b.url || ref;
        if (!url) throw fieldError('url', 'Add the link to the published post, starting with https://');
        let brandName: string | null = null;
        if (cur.collaboration_id) {
          const br = await trx
            .selectFrom('collaborations as col')
            .leftJoin('brands as b', 'b.id', 'col.brand_id')
            .select('b.name')
            .where('col.id', '=', cur.collaboration_id)
            .executeTakeFirst();
          brandName = br?.name ?? null;
        }
        const parsed = PortfolioItemInput.safeParse({
          kind: b.kind ?? (cur.platform === 'YOUTUBE' ? 'YOUTUBE' : 'REEL'),
          title: cur.title,
          url,
          brandName,
          publishedOn: c.today,
        });
        if (!parsed.success)
          throw fieldError('url', parsed.error.issues[0]?.message ?? 'Add a full link starting with https://');
        const item = await presence().portfolio.create(userId, parsed.data, {
          trx,
          collaborationId: cur.collaboration_id,
        });
        await trx
          .updateTable('content_plan_items')
          .set({
            portfolio_item_id: item.id,
            stage: 'PUBLISHED',
            published_at: cur.stage === 'PUBLISHED' ? sql`coalesce(published_at, now())` : new Date(),
            reference_url: url,
            version: sql`version + 1`,
          })
          .where('id', '=', id)
          .execute();
        await syncTasks(trx, c.id);
        return { item: await one(trx, c.id, id), portfolioItem: item };
      });
    },
  };
}

export type PlannerService = ReturnType<typeof createPlannerService>;
