import {
  addCalendarDays,
  addMonths,
  canDealTransition,
  canInboxTransition,
  DEAL_STAGES,
  isOpenStage,
  parseDeliverableLines,
  percentOf,
  stageAfterActivity,
  type DealActivityCreateRequest,
  type DealCreateRequest,
  type DealQuickRequest,
  type DealStage,
  type DealUpdateRequest,
  type DealWinRequest,
  type InboxReportRequest,
  type InboxStatusCode,
  type OpenDealStage,
} from '@grovyn/contracts';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ServiceDeps } from '../../deps';
import { audit } from '../../lib/audit';
import { decrypt } from '../../lib/crypto';
import { AppError } from '../../lib/errors';
import { withIdempotency } from '../../lib/idempotency';
import { billingOf, insertDraft, loadInvoice, resolveClient } from '../money/invoice-core';
import { decodeCursor, page } from '../../lib/pagination';
import { loadCollab } from './collab-load';
import {
  addActivity,
  checkVersion,
  creatorCtx,
  findOrCreateBrand,
  jsonb,
  rupees,
  type CreatorCtx,
  type Q,
  type Trx,
} from './common';
import { activityDto, dealDto, dealQuery, loadDeal } from './deals-dto';
import { syncTasks } from './tasks';

// Deals pipeline (BUILD_SPEC §3D, §7 Deals) and the routed brand-enquiry inbox (§7 Enquiry inbox). Every stage
// change writes an activity (ADR-009.9). "Win" is one transaction: the deal closes, the brand becomes active and the
// collaboration is created with its deliverables, usage rights and barter. The advance invoice arrives with P5.

type In<T extends z.ZodType> = z.infer<T>;
type Meta = { ipHash: Buffer | null; requestId: string | null };

const clip = (s: string, n: number) => {
  const t = s.trim().replace(/\s+/g, ' ');
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
};

const inboxQuery = (q: Q, creatorId: string) =>
  q
    .selectFrom('brand_enquiry_creators as r')
    .innerJoin('brand_enquiries as e', 'e.id', 'r.enquiry_id')
    .leftJoin('industries as i', 'i.id', 'e.industry_id')
    .leftJoin('budget_ranges as br', 'br.id', 'e.budget_range_id')
    .leftJoin('timelines as t', 't.id', 'e.timeline_id')
    .select([
      'r.id',
      'r.creator_status',
      'r.routed_at',
      'r.responded_at',
      'r.deal_id',
      'e.org_name',
      'e.contact_name',
      'e.email',
      'e.phone_encrypted',
      'e.website',
      'e.city',
      'e.brief',
      'i.label as industry',
      'br.label as budget',
      't.label as timeline',
    ])
    .where('r.creator_id', '=', creatorId);
type InboxRow = Awaited<ReturnType<ReturnType<typeof inboxQuery>['executeTakeFirstOrThrow']>>;

export function createDealService(d: ServiceDeps) {
  const { db } = d;
  const tx = <T>(fn: (trx: Trx) => Promise<T>) => db.transaction().execute(fn);

  /** Locks the deal row (this creator's, not deleted) for a state change. */
  async function lockDeal(trx: Trx, c: CreatorCtx, id: string) {
    const r = await trx
      .selectFrom('deals')
      .select(['id', 'stage', 'version', 'brand_id', 'title'])
      .where('id', '=', id)
      .where('creator_id', '=', c.id)
      .where('deleted_at', 'is', null)
      .forUpdate()
      .executeTakeFirst();
    if (!r) throw new AppError('NOT_FOUND');
    return { ...r, stage: r.stage as DealStage };
  }
  const assertOpen = (stage: DealStage) => {
    if (!isOpenStage(stage)) throw new AppError('DEAL_CLOSED');
  };
  const followUpDefault = (c: CreatorCtx) => addCalendarDays(c.today, c.followUpDays);
  const bump = { version: sql<number>`version + 1` };

  async function finish(trx: Trx, c: CreatorCtx, id: string) {
    await syncTasks(trx, c.id);
    return loadDeal(trx, c.id, id);
  }

  async function changeStage(trx: Trx, c: CreatorCtx, id: string, from: DealStage, to: DealStage) {
    await trx.updateTable('deals').set({ stage: to }).where('id', '=', id).execute();
    await addActivity(trx, { dealId: id, creatorId: c.id, kind: 'STAGE_CHANGED', fromStage: from, toStage: to });
  }

  const deals = {
    async list(
      userId: string,
      q: {
        filter: 'active' | 'won' | 'lost' | 'all';
        brandId?: string | undefined;
        limit: number;
        cursor?: string | undefined;
      }
    ) {
      const c = await creatorCtx(db, userId);
      let query = dealQuery(db, c.id).select(sql<string>`d.updated_at::text`.as('at_text'));
      if (q.filter === 'active') query = query.where('d.stage', 'in', ['LEAD', 'PITCHED', 'TALKING', 'NEGOTIATING']);
      if (q.filter === 'won') query = query.where('d.stage', '=', 'WON');
      if (q.filter === 'lost') query = query.where('d.stage', '=', 'LOST');
      if (q.brandId) query = query.where('d.brand_id', '=', q.brandId);
      if (q.cursor) {
        const [at, id] = decodeCursor(q.cursor, ['timestamp', 'uuid']) as [string, string];
        query = query.where(sql<boolean>`(d.updated_at, d.id) < (${at}::timestamptz, ${id}::uuid)`);
      }
      const rows = await query
        .orderBy('d.updated_at', 'desc')
        .orderBy('d.id', 'desc')
        .limit(q.limit + 1)
        .execute();
      const p = page(rows, q.limit, (r) => [r.at_text, r.id]);
      return { items: p.items.map(dealDto), nextCursor: p.nextCursor };
    },

    async pipeline(userId: string) {
      const c = await creatorCtx(db, userId);
      const rows = await db
        .selectFrom('deals')
        .select([
          'stage',
          sql<number>`count(*)::int`.as('n'),
          sql<string>`coalesce(sum(estimated_value_paise), 0)::text`.as('v'),
        ])
        .where('creator_id', '=', c.id)
        .where('deleted_at', 'is', null)
        .groupBy('stage')
        .execute();
      const by = new Map(rows.map((r) => [r.stage, r]));
      return {
        stages: DEAL_STAGES.map((stage) => ({
          stage,
          count: by.get(stage)?.n ?? 0,
          valuePaise: Number(by.get(stage)?.v ?? 0),
        })),
      };
    },

    async detail(userId: string, id: string) {
      const c = await creatorCtx(db, userId);
      const deal = await loadDeal(db, c.id, id);
      const acts = await db
        .selectFrom('deal_activities')
        .selectAll()
        .where('deal_id', '=', id)
        .orderBy('at', 'desc')
        .orderBy('id', 'desc')
        .execute();
      return { ...deal, activities: acts.map(activityDto) };
    },

    async create(userId: string, b: In<typeof DealCreateRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        let brandId: string;
        let brandName: string;
        if (b.brandId) {
          const br = await trx
            .selectFrom('brands')
            .select(['id', 'name'])
            .where('id', '=', b.brandId)
            .where('creator_id', '=', c.id)
            .where('deleted_at', 'is', null)
            .executeTakeFirst();
          if (!br) throw new AppError('NOT_FOUND');
          brandId = br.id;
          brandName = br.name;
        } else {
          brandName = (b.brandName ?? '').trim();
          brandId = (await findOrCreateBrand(trx, c.id, brandName, { source: b.source })).id;
        }
        const r = await trx
          .insertInto('deals')
          .values({
            creator_id: c.id,
            brand_id: brandId,
            title: b.title || brandName,
            stage: b.stage,
            source: b.source,
            estimated_value_paise: b.valuePaise ?? null,
            services_text: b.servicesText ?? null,
            next_follow_up_on: b.nextFollowUpOn === undefined ? followUpDefault(c) : b.nextFollowUpOn,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        return finish(trx, c, r.id);
      });
    },

    /** "Log an enquiry": brand (find-or-create) + deal at Talking + "Enquiry received", one transaction. */
    async quick(userId: string, b: In<typeof DealQuickRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const brand = await findOrCreateBrand(trx, c.id, b.brandName, { source: b.source });
        const r = await trx
          .insertInto('deals')
          .values({
            creator_id: c.id,
            brand_id: brand.id,
            title: b.ask || b.brandName.trim(),
            stage: 'TALKING',
            source: b.source,
            estimated_value_paise: b.budgetPaise ?? null,
            next_follow_up_on: followUpDefault(c),
            last_contact_at: new Date(),
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await addActivity(trx, {
          dealId: r.id,
          creatorId: c.id,
          kind: 'ENQUIRY_RECEIVED',
          body: b.message ?? null,
          toStage: 'TALKING',
        });
        return finish(trx, c, r.id);
      });
    },

    async patch(userId: string, id: string, b: In<typeof DealUpdateRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const cur = await lockDeal(trx, c, id);
        checkVersion(cur.version, b.version);
        if (b.nextFollowUpOn && !isOpenStage(cur.stage)) throw new AppError('DEAL_CLOSED');
        const set: Record<string, unknown> = {};
        if (b.title !== undefined) set.title = b.title;
        if (b.servicesText !== undefined) set.services_text = b.servicesText;
        if (b.valuePaise !== undefined) set.estimated_value_paise = b.valuePaise;
        if (b.expectedCloseOn !== undefined) set.expected_close_on = b.expectedCloseOn;
        if (b.nextFollowUpOn !== undefined) set.next_follow_up_on = b.nextFollowUpOn;
        if (b.notes !== undefined) set.notes = b.notes;
        if (b.links !== undefined) set.links = jsonb(b.links);
        await trx
          .updateTable('deals')
          .set({ ...set, ...bump })
          .where('id', '=', id)
          .execute();
        return finish(trx, c, id);
      });
    },

    async remove(userId: string, id: string) {
      await tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        await lockDeal(trx, c, id);
        await trx.updateTable('deals').set({ deleted_at: new Date() }).where('id', '=', id).execute();
        await syncTasks(trx, c.id);
      });
    },

    async stage(userId: string, id: string, version: number, to: OpenDealStage) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const cur = await lockDeal(trx, c, id);
        checkVersion(cur.version, version);
        assertOpen(cur.stage);
        if (cur.stage === to) return loadDeal(trx, c.id, id);
        if (!canDealTransition(cur.stage, 'MOVE', to)) throw new AppError('INVALID_TRANSITION');
        await changeStage(trx, c, id, cur.stage, to);
        await trx.updateTable('deals').set(bump).where('id', '=', id).execute();
        return finish(trx, c, id);
      });
    },

    async lose(userId: string, id: string, version: number, reason: string) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const cur = await lockDeal(trx, c, id);
        checkVersion(cur.version, version);
        assertOpen(cur.stage);
        await trx
          .updateTable('deals')
          .set({ stage: 'LOST', lost_at: new Date(), lost_reason: reason, next_follow_up_on: null, ...bump })
          .where('id', '=', id)
          .execute();
        await addActivity(trx, {
          dealId: id,
          creatorId: c.id,
          kind: 'LOST',
          body: reason,
          fromStage: cur.stage,
          toStage: 'LOST',
        });
        return finish(trx, c, id);
      });
    },

    async reopen(userId: string, id: string, version: number, to: OpenDealStage) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const cur = await lockDeal(trx, c, id);
        checkVersion(cur.version, version);
        if (!canDealTransition(cur.stage, 'REOPEN', to))
          throw new AppError(cur.stage === 'WON' ? 'DEAL_CLOSED' : 'INVALID_TRANSITION');
        await trx
          .updateTable('deals')
          .set({ stage: to, lost_at: null, lost_reason: null, next_follow_up_on: followUpDefault(c), ...bump })
          .where('id', '=', id)
          .execute();
        await addActivity(trx, { dealId: id, creatorId: c.id, kind: 'REOPENED', fromStage: 'LOST', toStage: to });
        return finish(trx, c, id);
      });
    },

    /** "Done, remind me in N days" (WS log-fu). */
    async followUpDone(userId: string, id: string, version: number, days: number | undefined) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const cur = await lockDeal(trx, c, id);
        checkVersion(cur.version, version);
        if (!isOpenStage(cur.stage)) throw new AppError('DEAL_CLOSED');
        await addActivity(trx, { dealId: id, creatorId: c.id, kind: 'FOLLOW_UP', body: 'Followed up' });
        const next = stageAfterActivity(cur.stage, 'FOLLOW_UP');
        if (next !== cur.stage) await changeStage(trx, c, id, cur.stage, next);
        await trx
          .updateTable('deals')
          .set({
            next_follow_up_on: addCalendarDays(c.today, days ?? c.followUpDays),
            last_contact_at: new Date(),
            ...bump,
          })
          .where('id', '=', id)
          .execute();
        return finish(trx, c, id);
      });
    },

    async activities(userId: string, id: string) {
      const c = await creatorCtx(db, userId);
      await loadDeal(db, c.id, id);
      const rows = await db
        .selectFrom('deal_activities')
        .selectAll()
        .where('deal_id', '=', id)
        .orderBy('at', 'desc')
        .orderBy('id', 'desc')
        .execute();
      return { items: rows.map(activityDto) };
    },

    /** "Log a conversation". On an open deal it can move the stage and sets the next follow-up. */
    async addActivity(userId: string, id: string, b: In<typeof DealActivityCreateRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const cur = await lockDeal(trx, c, id);
        await addActivity(trx, { dealId: id, creatorId: c.id, kind: b.kind, body: b.body });
        const set: Record<string, unknown> = { last_contact_at: new Date() };
        if (isOpenStage(cur.stage)) {
          const next = stageAfterActivity(cur.stage, b.kind);
          if (next !== cur.stage) await changeStage(trx, c, id, cur.stage, next);
          set.next_follow_up_on = b.nextFollowUpOn === undefined ? followUpDefault(c) : b.nextFollowUpOn;
        }
        await trx
          .updateTable('deals')
          .set({ ...set, ...bump })
          .where('id', '=', id)
          .execute();
        return finish(trx, c, id);
      });
    },

    /** "Confirm the deal" (§7): closes the deal and creates the collaboration in one transaction. */
    async win(userId: string, id: string, b: In<typeof DealWinRequest>, idempotencyKey: string) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        return withIdempotency(trx, `deal.win:${c.id}`, idempotencyKey, { id, ...b }, async () => {
          const cur = await lockDeal(trx, c, id);
          checkVersion(cur.version, b.version);
          assertOpen(cur.stage);
          if (!canDealTransition(cur.stage, 'WIN', 'WON')) throw new AppError('INVALID_TRANSITION');
          const collab = await trx
            .insertInto('collaborations')
            .values({
              creator_id: c.id,
              deal_id: id,
              brand_id: cur.brand_id,
              title: b.collaborationTitle || cur.title,
              agreed_fee_paise: b.agreedFeePaise,
              advance_pct: b.advancePct,
              pay_within_days: b.payWithinDays ?? c.payWithinDays,
              start_on: c.today,
            })
            .returning('id')
            .executeTakeFirstOrThrow();
          const lines = parseDeliverableLines(b.deliverables);
          await trx
            .insertInto('deliverables')
            .values(
              lines.map((l, i) => ({
                collaboration_id: collab.id,
                creator_id: c.id,
                title: l.title,
                quantity: l.quantity,
                due_on: b.firstDueOn ?? null,
                publish_by_on: b.publishByOn ?? null,
                sort_order: i,
              }))
            )
            .execute();
          if (b.usageMonths > 0) {
            const startsOn = b.publishByOn ?? b.firstDueOn ?? c.today;
            await trx
              .insertInto('usage_rights')
              .values({
                collaboration_id: collab.id,
                creator_id: c.id,
                scope_text: b.usageScope || 'Organic on their pages',
                starts_on: startsOn,
                months: b.usageMonths,
                ends_on: addMonths(startsOn, b.usageMonths),
              })
              .execute();
          }
          if (b.barterItem)
            await trx
              .insertInto('barter_items')
              .values({
                collaboration_id: collab.id,
                creator_id: c.id,
                item: b.barterItem,
                value_paise: b.barterValuePaise ?? 0,
              })
              .execute();
          await trx
            .updateTable('deals')
            .set({
              stage: 'WON',
              won_at: new Date(),
              collaboration_id: collab.id,
              estimated_value_paise: b.agreedFeePaise,
              next_follow_up_on: null,
              ...bump,
            })
            .where('id', '=', id)
            .execute();
          await trx.updateTable('brands').set({ relationship: 'ACTIVE' }).where('id', '=', cur.brand_id).execute();
          await addActivity(trx, {
            dealId: id,
            creatorId: c.id,
            kind: 'WON',
            body: b.agreedFeePaise > 0 ? `Agreed ${rupees(b.agreedFeePaise)}` : `Barter: ${b.barterItem ?? ''}`,
            fromStage: cur.stage,
            toStage: 'WON',
          });
          // "Create the advance invoice now" (WS wonModal, Q25): a DRAFT the creator reviews and issues.
          let advanceInvoiceId: string | null = null;
          if (b.createAdvanceInvoice && b.advancePct > 0 && b.agreedFeePaise > 0) {
            const bill = await billingOf(trx, c.id);
            const title = b.collaborationTitle || cur.title;
            advanceInvoiceId = await insertDraft(trx, {
              creatorId: c.id,
              client: await resolveClient(trx, c.id, { brandId: cur.brand_id }),
              collaborationId: collab.id,
              kind: 'ADVANCE',
              lines: [{ description: `${title}: ${b.advancePct}% advance`, quantity: 1, unitPricePaise: percentOf(b.agreedFeePaise, b.advancePct) }],
              gstRateBp: bill.gst_registered ? 1800 : 0,
              tdsRateBp: 0,
              tdsSection: null,
              dueDate: addCalendarDays(c.today, b.payWithinDays ?? c.payWithinDays),
              notes: null,
              creatorStateCode: bill.gst_state_code,
            });
          }
          const deal = await finish(trx, c, id);
          return {
            status: 201,
            body: {
              deal,
              collaboration: await loadCollab(trx, c.id, collab.id, c.today),
              advanceInvoice: advanceInvoiceId ? await loadInvoice(trx, c.id, advanceInvoiceId, c.today) : null,
            },
          };
        });
      });
    },
  };

  // ---- routed enquiry inbox ----

  /** Contact details only once the creator has accepted (§7). */
  const inboxDto = (r: InboxRow) => ({
    id: r.id,
    status: r.creator_status as InboxStatusCode,
    routedAt: r.routed_at.toISOString(),
    respondedAt: r.responded_at ? r.responded_at.toISOString() : null,
    brand: r.org_name,
    industry: r.industry,
    city: r.city,
    ask: r.brief,
    budget: r.budget,
    timeline: r.timeline,
    contact:
      r.creator_status === 'ACCEPTED'
        ? {
            name: r.contact_name,
            email: r.email,
            phone: r.phone_encrypted ? decrypt(d.ring, r.phone_encrypted) : null,
            website: r.website,
          }
        : null,
    dealId: r.creator_status === 'ACCEPTED' ? r.deal_id : null,
  });

  async function oneInbox(q: Q, creatorId: string, id: string) {
    const r = await inboxQuery(q, creatorId).where('r.id', '=', id).executeTakeFirst();
    if (!r) throw new AppError('NOT_FOUND');
    return inboxDto(r);
  }

  async function lockInbox(trx: Trx, c: CreatorCtx, id: string, action: 'ACCEPT' | 'DECLINE' | 'REPORT') {
    const r = await trx
      .selectFrom('brand_enquiry_creators')
      .select(['id', 'enquiry_id', 'creator_status'])
      .where('id', '=', id)
      .where('creator_id', '=', c.id)
      .forUpdate()
      .executeTakeFirst();
    if (!r) throw new AppError('NOT_FOUND');
    const to = ({ ACCEPT: 'ACCEPTED', DECLINE: 'DECLINED', REPORT: 'REPORTED' } as const)[action];
    if (!canInboxTransition(r.creator_status as InboxStatusCode, action, to)) throw new AppError('INVALID_TRANSITION');
    return r;
  }

  const inbox = {
    async list(userId: string, status: InboxStatusCode | undefined) {
      const c = await creatorCtx(db, userId);
      let q = inboxQuery(db, c.id);
      if (status) q = q.where('r.creator_status', '=', status);
      const rows = await q.orderBy('r.routed_at', 'desc').orderBy('r.id', 'desc').limit(200).execute();
      return { items: rows.map(inboxDto) };
    },

    /** Accept: creates the brand, a contact and a deal at Talking (§7). Idempotency-Key required; audited. */
    async accept(userId: string, id: string, idempotencyKey: string, meta: Meta) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        return withIdempotency(trx, `enquiry.accept:${c.id}`, idempotencyKey, { id }, async () => {
          const row = await lockInbox(trx, c, id, 'ACCEPT');
          const e = await trx
            .selectFrom('brand_enquiries as e')
            .leftJoin('industries as i', 'i.id', 'e.industry_id')
            .select([
              'e.id',
              'e.org_name',
              'e.contact_name',
              'e.email',
              'e.website',
              'e.city',
              'e.brief',
              'i.label as industry',
            ])
            .where('e.id', '=', row.enquiry_id)
            .executeTakeFirstOrThrow();
          const brand = await findOrCreateBrand(trx, c.id, e.org_name, {
            source: 'GROVYN_ENQUIRY',
            industry: e.industry,
            city: e.city,
          });
          if (brand.created && e.website)
            await trx
              .updateTable('brands')
              .set({ website: e.website.slice(0, 300) })
              .where('id', '=', brand.id)
              .execute();
          const hasContact = await trx
            .selectFrom('brand_contacts')
            .select('id')
            .where('brand_id', '=', brand.id)
            .where(sql<boolean>`lower(value) = lower(${e.email})`)
            .executeTakeFirst();
          if (!hasContact)
            await trx
              .insertInto('brand_contacts')
              .values({
                brand_id: brand.id,
                creator_id: c.id,
                name: e.contact_name.slice(0, 120),
                channel: 'EMAIL',
                value: e.email,
                email: e.email,
              })
              .execute();
          const deal = await trx
            .insertInto('deals')
            .values({
              creator_id: c.id,
              brand_id: brand.id,
              title: clip(e.brief, 120) || e.org_name,
              stage: 'TALKING',
              source: 'GROVYN_ENQUIRY',
              brand_enquiry_id: e.id,
              next_follow_up_on: followUpDefault(c),
              last_contact_at: new Date(),
            })
            .returning('id')
            .executeTakeFirstOrThrow();
          await addActivity(trx, {
            dealId: deal.id,
            creatorId: c.id,
            kind: 'ENQUIRY_RECEIVED',
            body: clip(e.brief, 2000),
          });
          await addActivity(trx, { dealId: deal.id, creatorId: c.id, kind: 'ENQUIRY_ACCEPTED', toStage: 'TALKING' });
          await trx
            .updateTable('brand_enquiry_creators')
            .set({ creator_status: 'ACCEPTED', responded_at: new Date(), deal_id: deal.id })
            .where('id', '=', id)
            .execute();
          await audit(trx, {
            actorType: 'CREATOR',
            actorUserId: userId,
            category: 'ENQUIRIES',
            action: 'enquiry.accept',
            subjectType: 'brand_enquiry',
            subjectId: e.id,
            details: { routingId: id, dealId: deal.id },
            ...meta,
          });
          await syncTasks(trx, c.id);
          return {
            status: 200,
            body: { enquiry: await oneInbox(trx, c.id, id), deal: await loadDeal(trx, c.id, deal.id) },
          };
        });
      });
    },

    async decline(userId: string, id: string, reason: string, meta: Meta) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const row = await lockInbox(trx, c, id, 'DECLINE');
        await trx
          .updateTable('brand_enquiry_creators')
          .set({ creator_status: 'DECLINED', decline_reason: reason, responded_at: new Date() })
          .where('id', '=', id)
          .execute();
        await audit(trx, {
          actorType: 'CREATOR',
          actorUserId: userId,
          category: 'ENQUIRIES',
          action: 'enquiry.decline',
          subjectType: 'brand_enquiry',
          subjectId: row.enquiry_id,
          details: { routingId: id, reason },
          ...meta,
        });
        await syncTasks(trx, c.id);
        return oneInbox(trx, c.id, id);
      });
    },

    async report(userId: string, id: string, b: In<typeof InboxReportRequest>, meta: Meta) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const row = await lockInbox(trx, c, id, 'REPORT');
        await trx
          .updateTable('brand_enquiry_creators')
          .set({ creator_status: 'REPORTED', responded_at: new Date() })
          .where('id', '=', id)
          .execute();
        const rep = await trx
          .insertInto('reports')
          .values({
            reporter_user_id: userId,
            target_type: 'BRAND_ENQUIRY',
            target_id: row.enquiry_id,
            reason: b.reason,
            details: b.details ?? null,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await audit(trx, {
          actorType: 'CREATOR',
          actorUserId: userId,
          category: 'ENQUIRIES',
          action: 'enquiry.report',
          subjectType: 'brand_enquiry',
          subjectId: row.enquiry_id,
          details: { routingId: id, reportId: rep.id, reason: b.reason },
          ...meta,
        });
        await syncTasks(trx, c.id);
        return oneInbox(trx, c.id, id);
      });
    },
  };

  return { ...deals, inbox };
}

export type DealService = ReturnType<typeof createDealService>;
