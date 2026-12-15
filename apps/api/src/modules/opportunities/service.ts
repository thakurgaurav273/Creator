import {
  OPPORTUNITY_APPLICATION_LABELS,
  applyOpen,
  opportunityApplicationMove,
  opportunityMove,
  type AdminOpportunityCreate,
  type AdminOpportunityListQuery,
  type AdminOpportunityPatch,
  type OpportunityApplicationStatus,
  type OpportunityListQuery,
  type OpportunityStatus,
} from '@grovyn/contracts';
import { sql, type Transaction, type Updateable } from 'kysely';
import type { z } from 'zod';
import type { Database, OpportunitiesTable } from '../../db/schema';
import type { ServiceDeps } from '../../deps';
import { audit } from '../../lib/audit';
import { DEFAULT_TIMEZONE, dateIn } from '../../lib/dates';
import { AppError, fieldError } from '../../lib/errors';
import { decodeCursor, page } from '../../lib/pagination';
import type { StaffAuth } from '../../lib/routes';
import type { FlagService } from '../platform/flags';

// Opportunities (BUILD_SPEC §3I, §7 "Opportunities"; Q10, Q35; ADR-017): real listings created by staff, behind the
// `opportunities` feature flag. Only OPEN listings are visible to creators; applying after the apply-by date
// (Asia/Kolkata) is 422 APPLY_CLOSED. Grovyn never invents listings: with none, the list is empty.

type Trx = Transaction<Database>;
type Db = ServiceDeps['db'];
type Meta = { ipHash: Buffer | null; requestId: string };
type In<T extends z.ZodType> = z.infer<T>;

interface OppRow {
  id: string;
  brand_display_name: string;
  title: string;
  description: string;
  category_slugs: string[];
  cities: string[];
  format_slugs: string[];
  budget_min_paise: string | null;
  budget_max_paise: string | null;
  apply_by: string;
  status: OpportunityStatus;
  published_at: Date | null;
  closed_at: Date | null;
  created_by: string | null;
  version: number;
  created_at: Date;
}
type AdminOppRow = OppRow & { creator_name: string | null; applications: number };
interface AppRow {
  id: string;
  pitch: string;
  status: OpportunityApplicationStatus;
  submitted_at: Date;
  updated_at: Date;
  opp_id: string;
  title: string;
  brand_display_name: string;
  apply_by: string;
  opp_status: OpportunityStatus;
}

const rupees = (p: number) => '₹' + Math.round(p / 100).toLocaleString('en-IN');
export function budgetText(min: number | null, max: number | null): string | null {
  if (min !== null && max !== null) return min === max ? rupees(min) : `${rupees(min)} to ${rupees(max)}`;
  if (min !== null) return `From ${rupees(min)}`;
  if (max !== null) return `Up to ${rupees(max)}`;
  return null;
}
const num = (v: string | null) => (v === null ? null : Number(v));
const todayIst = () => dateIn(DEFAULT_TIMEZONE);

const oppQuery = (q: Trx | Db) =>
  q
    .selectFrom('opportunities as o')
    .select([
      'o.id',
      'o.brand_display_name',
      'o.title',
      'o.description',
      'o.category_slugs',
      'o.cities',
      'o.format_slugs',
      'o.budget_min_paise',
      'o.budget_max_paise',
      'o.apply_by',
      'o.status',
      'o.published_at',
      'o.closed_at',
      'o.created_by',
      'o.version',
      'o.created_at',
    ]);
const adminQuery = (q: Trx | Db) =>
  oppQuery(q)
    .leftJoin('staff_members as s', 's.user_id', 'o.created_by')
    .select([
      's.name as creator_name',
      sql<number>`(SELECT count(*)::int FROM opportunity_applications a
                    WHERE a.opportunity_id = o.id AND a.status <> 'WITHDRAWN')`.as('applications'),
      sql<string>`o.created_at::text`.as('k'),
    ]);
const appQuery = (q: Trx | Db) =>
  q
    .selectFrom('opportunity_applications as a')
    .innerJoin('opportunities as o', 'o.id', 'a.opportunity_id')
    .select([
      'a.id',
      'a.pitch',
      'a.status',
      'a.submitted_at',
      'a.updated_at',
      'o.id as opp_id',
      'o.title',
      'o.brand_display_name',
      'o.apply_by',
      'o.status as opp_status',
    ]);

async function labels(q: Trx | Db) {
  const [cats, fmts] = await Promise.all([
    q.selectFrom('categories').select(['slug', 'label']).execute(),
    q.selectFrom('formats').select(['slug', 'label']).execute(),
  ]);
  return { cats: new Map(cats.map((c) => [c.slug, c.label])), fmts: new Map(fmts.map((f) => [f.slug, f.label])) };
}
type Labels = Awaited<ReturnType<typeof labels>>;

function baseDto(r: OppRow, l: Labels, today: string) {
  const min = num(r.budget_min_paise);
  const max = num(r.budget_max_paise);
  return {
    id: r.id,
    brandDisplayName: r.brand_display_name,
    title: r.title,
    description: r.description,
    categories: r.category_slugs.map((s) => ({ slug: s, label: l.cats.get(s) ?? s })),
    cities: r.cities,
    formats: r.format_slugs.map((s) => ({ slug: s, label: l.fmts.get(s) ?? s })),
    budget: { minPaise: min, maxPaise: max, text: budgetText(min, max) },
    applyBy: r.apply_by,
    applyOpen: r.status === 'OPEN' && applyOpen(r.apply_by, today),
    status: r.status,
    publishedAt: r.published_at ? r.published_at.toISOString() : null,
  };
}
const adminDto = (r: AdminOppRow, l: Labels) => ({
  ...baseDto(r, l, todayIst()),
  applications: r.applications,
  createdBy: r.created_by ? { id: r.created_by, name: r.creator_name ?? 'Former staff' } : null,
  closedAt: r.closed_at ? r.closed_at.toISOString() : null,
  version: r.version,
});
const appDto = (r: AppRow) => ({
  id: r.id,
  opportunity: {
    id: r.opp_id,
    title: r.title,
    brandDisplayName: r.brand_display_name,
    applyBy: r.apply_by,
    status: r.opp_status,
  },
  pitch: r.pitch,
  status: r.status,
  statusLabel: OPPORTUNITY_APPLICATION_LABELS[r.status],
  submittedAt: r.submitted_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
});
const textArray = (v: string[]) => sql<string[]>`${sql.val(v)}::text[]`;

export function createOpportunityService(d: ServiceDeps, flags: FlagService) {
  const { db } = d;

  const creatorOf = async (q: Trx | Db, userId: string) => {
    const c = await q
      .selectFrom('creators as c')
      .innerJoin('users as u', 'u.id', 'c.user_id')
      .select(['c.id', 'c.profile_status', 'u.status as user_status'])
      .where('c.user_id', '=', userId)
      .executeTakeFirst();
    if (!c) throw new AppError('NOT_FOUND');
    return { id: c.id, published: c.profile_status === 'PUBLISHED' && c.user_status === 'ACTIVE' };
  };

  async function creatorView(q: Trx | Db, creatorId: string, rows: OppRow[]) {
    const l = await labels(q);
    const apps = rows.length
      ? await q
          .selectFrom('opportunity_applications')
          .select(['id', 'opportunity_id', 'status'])
          .where('creator_id', '=', creatorId)
          .where(
            'opportunity_id',
            'in',
            rows.map((r) => r.id)
          )
          .execute()
      : [];
    const byOpp = new Map(apps.map((a) => [a.opportunity_id, a]));
    const today = todayIst();
    return rows.map((r) => {
      const a = byOpp.get(r.id);
      return {
        ...baseDto(r, l, today),
        myApplication: a ? { id: a.id, status: a.status, statusLabel: OPPORTUNITY_APPLICATION_LABELS[a.status] } : null,
      };
    });
  }

  async function adminOne(q: Trx | Db, id: string) {
    const r = await adminQuery(q).where('o.id', '=', id).executeTakeFirst();
    if (!r) throw new AppError('NOT_FOUND');
    return adminDto(r as AdminOppRow, await labels(q));
  }

  async function checkSlugs(trx: Trx, b: { categorySlugs?: string[] | undefined; formatSlugs?: string[] | undefined }) {
    const l = await labels(trx);
    const badCat = (b.categorySlugs ?? []).find((s) => !l.cats.has(s));
    if (badCat) throw fieldError('categorySlugs', `Unknown category: ${badCat}`);
    const badFmt = (b.formatSlugs ?? []).find((s) => !l.fmts.has(s));
    if (badFmt) throw fieldError('formatSlugs', `Unknown format: ${badFmt}`);
  }

  const record = (
    trx: Trx,
    staff: StaffAuth,
    action: string,
    id: string,
    meta: Meta,
    details: Record<string, unknown>
  ) =>
    audit(trx, {
      actorType: 'STAFF',
      actorUserId: staff.userId,
      category: 'DECISIONS',
      action,
      subjectType: 'opportunity',
      subjectId: id,
      details,
      ipHash: meta.ipHash,
      requestId: meta.requestId,
    });

  async function applications(id: string) {
    const o = await db.selectFrom('opportunities').select('id').where('id', '=', id).executeTakeFirst();
    if (!o) throw new AppError('NOT_FOUND');
    const rows = await db
      .selectFrom('opportunity_applications as a')
      .innerJoin('creators as c', 'c.id', 'a.creator_id')
      .select(['a.id', 'a.pitch', 'a.status', 'a.submitted_at', 'c.id as creator_id', 'c.slug', 'c.display_name'])
      .where('a.opportunity_id', '=', id)
      .orderBy('a.submitted_at')
      .execute();
    return {
      items: rows.map((r) => ({
        id: r.id,
        creator: { id: r.creator_id, slug: r.slug, displayName: r.display_name },
        pitch: r.pitch,
        status: r.status,
        statusLabel: OPPORTUNITY_APPLICATION_LABELS[r.status],
        submittedAt: r.submitted_at.toISOString(),
      })),
    };
  }

  return {
    // ---- creator ----
    async list(userId: string, q: In<typeof OpportunityListQuery>) {
      await flags.require('opportunities', userId);
      const c = await creatorOf(db, userId);
      let query = oppQuery(db)
        .select(sql<string>`o.published_at::text`.as('k'))
        .where('o.status', '=', 'OPEN');
      if (q.cursor) {
        const [k, id] = decodeCursor(q.cursor, ['timestamp', 'uuid']);
        query = query.where(sql<boolean>`(o.published_at, o.id) < (${k}::timestamptz, ${id}::uuid)`);
      }
      const rows = await query
        .orderBy('o.published_at', 'desc')
        .orderBy('o.id', 'desc')
        .limit(q.limit + 1)
        .execute();
      const p = page(rows, q.limit, (r) => [r.k, r.id]);
      return { items: await creatorView(db, c.id, p.items as OppRow[]), nextCursor: p.nextCursor };
    },

    /** An OPEN listing, or a closed one this creator applied to. */
    async get(userId: string, id: string) {
      await flags.require('opportunities', userId);
      const c = await creatorOf(db, userId);
      const r = await oppQuery(db)
        .where('o.id', '=', id)
        .where((eb) =>
          eb.or([
            eb('o.status', '=', 'OPEN'),
            eb.and([
              eb('o.status', '=', 'CLOSED'),
              sql<boolean>`EXISTS (SELECT 1 FROM opportunity_applications a WHERE a.opportunity_id = o.id AND a.creator_id = ${c.id})`,
            ]),
          ])
        )
        .executeTakeFirst();
      if (!r) throw new AppError('NOT_FOUND');
      const [x] = await creatorView(db, c.id, [r as OppRow]);
      return x as NonNullable<typeof x>;
    },

    /** Apply (201), or resubmit after withdrawing. Applying again while an application is active returns it (200). */
    async apply(userId: string, id: string, pitch: string) {
      await flags.require('opportunities', userId);
      return db.transaction().execute(async (trx) => {
        const c = await creatorOf(trx, userId);
        if (!c.published) throw new AppError('PUBLISH_FIRST');
        const o = await trx
          .selectFrom('opportunities')
          .select(['id', 'apply_by'])
          .where('id', '=', id)
          .where('status', '=', 'OPEN')
          .forUpdate()
          .executeTakeFirst();
        if (!o) throw new AppError('NOT_FOUND');
        const existing = await trx
          .selectFrom('opportunity_applications')
          .select(['id', 'status'])
          .where('opportunity_id', '=', id)
          .where('creator_id', '=', c.id)
          .forUpdate()
          .executeTakeFirst();
        const load = async (appId: string) =>
          appDto((await appQuery(trx).where('a.id', '=', appId).executeTakeFirstOrThrow()) as AppRow);
        if (existing && existing.status !== 'WITHDRAWN') return { created: false, dto: await load(existing.id) };
        if (!applyOpen(o.apply_by, todayIst()))
          throw new AppError('APPLY_CLOSED', { details: { applyBy: o.apply_by } });
        if (existing) {
          await trx
            .updateTable('opportunity_applications')
            .set({ status: 'SUBMITTED', pitch, submitted_at: new Date(), decided_by: null })
            .where('id', '=', existing.id)
            .execute();
          return { created: true, dto: await load(existing.id) };
        }
        const r = await trx
          .insertInto('opportunity_applications')
          .values({ opportunity_id: id, creator_id: c.id, pitch })
          .returning('id')
          .executeTakeFirstOrThrow();
        return { created: true, dto: await load(r.id) };
      });
    },

    async myApplications(userId: string, q: In<typeof OpportunityListQuery>) {
      await flags.require('opportunities', userId);
      const c = await creatorOf(db, userId);
      let query = appQuery(db)
        .select(sql<string>`a.submitted_at::text`.as('k'))
        .where('a.creator_id', '=', c.id);
      if (q.cursor) {
        const [k, id] = decodeCursor(q.cursor, ['timestamp', 'uuid']);
        query = query.where(sql<boolean>`(a.submitted_at, a.id) < (${k}::timestamptz, ${id}::uuid)`);
      }
      const rows = await query
        .orderBy('a.submitted_at', 'desc')
        .orderBy('a.id', 'desc')
        .limit(q.limit + 1)
        .execute();
      const p = page(rows, q.limit, (r) => [r.k, r.id]);
      return { items: p.items.map((r) => appDto(r as AppRow)), nextCursor: p.nextCursor };
    },

    async withdraw(userId: string, applicationId: string) {
      await flags.require('opportunities', userId);
      return db.transaction().execute(async (trx) => {
        const c = await creatorOf(trx, userId);
        const a = await trx
          .selectFrom('opportunity_applications')
          .select(['id', 'status'])
          .where('id', '=', applicationId)
          .where('creator_id', '=', c.id)
          .forUpdate()
          .executeTakeFirst();
        if (!a) throw new AppError('NOT_FOUND');
        if (!opportunityApplicationMove(a.status, 'WITHDRAWN', 'CREATOR')) throw new AppError('INVALID_TRANSITION');
        await trx.updateTable('opportunity_applications').set({ status: 'WITHDRAWN' }).where('id', '=', a.id).execute();
        return appDto((await appQuery(trx).where('a.id', '=', a.id).executeTakeFirstOrThrow()) as AppRow);
      });
    },

    // ---- admin ----
    async adminList(q: In<typeof AdminOpportunityListQuery>) {
      let query = adminQuery(db);
      if (q.status) query = query.where('o.status', '=', q.status);
      if (q.cursor) {
        const [k, id] = decodeCursor(q.cursor, ['timestamp', 'uuid']);
        query = query.where(sql<boolean>`(o.created_at, o.id) < (${k}::timestamptz, ${id}::uuid)`);
      }
      const rows = await query
        .orderBy('o.created_at', 'desc')
        .orderBy('o.id', 'desc')
        .limit(q.limit + 1)
        .execute();
      const p = page(rows, q.limit, (r) => [r.k, r.id]);
      const l = await labels(db);
      return { items: p.items.map((r) => adminDto(r as AdminOppRow, l)), nextCursor: p.nextCursor };
    },

    adminGet: (id: string) => adminOne(db, id),

    async create(b: In<typeof AdminOpportunityCreate>, staff: StaffAuth, meta: Meta) {
      const id = await db.transaction().execute(async (trx) => {
        await checkSlugs(trx, b);
        const r = await trx
          .insertInto('opportunities')
          .values({
            created_by: staff.userId,
            brand_display_name: b.brandDisplayName,
            title: b.title,
            description: b.description,
            category_slugs: textArray(b.categorySlugs),
            cities: textArray(b.cities),
            format_slugs: textArray(b.formatSlugs),
            budget_min_paise: b.budgetMinPaise,
            budget_max_paise: b.budgetMaxPaise,
            apply_by: b.applyBy,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await record(trx, staff, 'opportunity.create', r.id, meta, { title: b.title });
        return r.id;
      });
      return adminOne(db, id);
    },

    async patch(id: string, b: In<typeof AdminOpportunityPatch>, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const o = await trx
          .selectFrom('opportunities')
          .select(['version', 'budget_min_paise', 'budget_max_paise'])
          .where('id', '=', id)
          .forUpdate()
          .executeTakeFirst();
        if (!o) throw new AppError('NOT_FOUND');
        if (o.version !== b.version) throw new AppError('VERSION_CONFLICT', { details: { currentVersion: o.version } });
        await checkSlugs(trx, b);
        const min = b.budgetMinPaise !== undefined ? b.budgetMinPaise : num(o.budget_min_paise);
        const max = b.budgetMaxPaise !== undefined ? b.budgetMaxPaise : num(o.budget_max_paise);
        if (min !== null && max !== null && min > max)
          throw fieldError('budgetMaxPaise', 'The maximum must be at least the minimum.');
        const set: Updateable<OpportunitiesTable> = {};
        if (b.brandDisplayName !== undefined) set.brand_display_name = b.brandDisplayName;
        if (b.title !== undefined) set.title = b.title;
        if (b.description !== undefined) set.description = b.description;
        if (b.categorySlugs !== undefined) set.category_slugs = b.categorySlugs;
        if (b.cities !== undefined) set.cities = b.cities;
        if (b.formatSlugs !== undefined) set.format_slugs = b.formatSlugs;
        if (b.budgetMinPaise !== undefined) set.budget_min_paise = b.budgetMinPaise;
        if (b.budgetMaxPaise !== undefined) set.budget_max_paise = b.budgetMaxPaise;
        if (b.applyBy !== undefined) set.apply_by = b.applyBy;
        const fields = Object.keys(set);
        await trx
          .updateTable('opportunities')
          .set({ ...set, version: sql`version + 1` })
          .where('id', '=', id)
          .execute();
        await record(trx, staff, 'opportunity.update', id, meta, { fields });
      });
      return adminOne(db, id);
    },

    /** publish: DRAFT → OPEN; close: OPEN → CLOSED; reopen: CLOSED → OPEN. */
    async move(id: string, to: OpportunityStatus, version: number, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const o = await trx
          .selectFrom('opportunities')
          .select(['status', 'version', 'title'])
          .where('id', '=', id)
          .forUpdate()
          .executeTakeFirst();
        if (!o) throw new AppError('NOT_FOUND');
        if (o.version !== version) throw new AppError('VERSION_CONFLICT', { details: { currentVersion: o.version } });
        if (!opportunityMove(o.status, to)) throw new AppError('INVALID_TRANSITION');
        await trx
          .updateTable('opportunities')
          .set(
            to === 'OPEN'
              ? {
                  status: 'OPEN',
                  published_at: sql`coalesce(published_at, now())`,
                  closed_at: null,
                  version: sql`version + 1`,
                }
              : { status: to, closed_at: new Date(), version: sql`version + 1` }
          )
          .where('id', '=', id)
          .execute();
        const action = to === 'OPEN' ? (o.status === 'DRAFT' ? 'publish' : 'reopen') : 'close';
        await record(trx, staff, `opportunity.${action}`, id, meta, { title: o.title });
      });
      return adminOne(db, id);
    },

    applications,

    async setApplicationStatus(applicationId: string, to: OpportunityApplicationStatus, staff: StaffAuth, meta: Meta) {
      const oppId = await db.transaction().execute(async (trx) => {
        const a = await trx
          .selectFrom('opportunity_applications')
          .select(['id', 'status', 'opportunity_id'])
          .where('id', '=', applicationId)
          .forUpdate()
          .executeTakeFirst();
        if (!a) throw new AppError('NOT_FOUND');
        if (!opportunityApplicationMove(a.status, to, 'STAFF')) throw new AppError('INVALID_TRANSITION');
        await trx
          .updateTable('opportunity_applications')
          .set({ status: to, decided_by: staff.userId })
          .where('id', '=', a.id)
          .execute();
        await record(trx, staff, 'opportunity.application_status', a.opportunity_id, meta, {
          applicationId: a.id,
          from: a.status,
          to,
        });
        return a.opportunity_id;
      });
      return applications(oppId);
    },
  };
}
export type OpportunityService = ReturnType<typeof createOpportunityService>;
