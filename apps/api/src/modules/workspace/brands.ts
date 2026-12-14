import type {
  BrandContactCreateRequest,
  BrandContactUpdateRequest,
  BrandCreateRequest,
  BrandUpdateRequest,
} from '@grovyn/contracts';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ServiceDeps } from '../../deps';
import { AppError } from '../../lib/errors';
import { decodeCursor, page } from '../../lib/pagination';
import { assertOwned, assertStateCode, checkVersion, creatorCtx, iso, isUniqueViolation, paise, type Q, type Trx } from './common';
import { activityDto } from './deals-dto';

// Brands: the creator's private CRM (BUILD_SPEC §3E). Never public. Names are unique per creator, case-insensitive;
// a brand with deals or collaborations cannot be deleted (422 BRAND_IN_USE).

type In<T extends z.ZodType> = z.infer<T>;

const brandSelect = (q: Q, creatorId: string) =>
  q
    .selectFrom('brands as b')
    .selectAll('b')
    .select([
      sql<string>`b.updated_at::text`.as('at_text'),
      sql<number>`(SELECT count(*)::int FROM deals d WHERE d.brand_id = b.id AND d.deleted_at IS NULL
                   AND d.stage IN ('LEAD', 'PITCHED', 'TALKING', 'NEGOTIATING'))`.as('open_deals'),
      sql<number>`(SELECT count(*)::int FROM collaborations c WHERE c.brand_id = b.id)`.as('collabs'),
      sql<Date | null>`(SELECT max(a.at) FROM deal_activities a JOIN deals d ON d.id = a.deal_id
                        WHERE d.brand_id = b.id AND d.deleted_at IS NULL)`.as('last_contact'),
    ])
    .where('b.creator_id', '=', creatorId)
    .where('b.deleted_at', 'is', null);
type BrandRow = Awaited<ReturnType<ReturnType<typeof brandSelect>['executeTakeFirstOrThrow']>>;

type Source =
  | 'INSTAGRAM_DM'
  | 'WHATSAPP'
  | 'EMAIL'
  | 'PHONE'
  | 'GROVYN_ENQUIRY'
  | 'REFERRAL'
  | 'EVENT'
  | 'OWN_PITCH'
  | 'AGENCY'
  | 'OTHER';
type Relationship = 'NEW' | 'ACTIVE' | 'PAST_CLIENT' | 'PAUSED' | 'DO_NOT_WORK_WITH';

const brandDto = (b: BrandRow) => ({
  id: b.id,
  name: b.name,
  website: b.website,
  industry: b.industry,
  city: b.city,
  instagramHandle: b.instagram_handle,
  source: b.source as Source,
  relationship: b.relationship as Relationship,
  notes: b.notes,
  tags: b.tags,
  gstStateCode: b.gst_state_code,
  billingAddress: b.billing_address,
  gstin: b.gstin,
  openDealCount: b.open_deals,
  collaborationCount: b.collabs,
  lastContactAt: iso(b.last_contact),
  version: b.version,
  createdAt: b.created_at.toISOString(),
  updatedAt: b.updated_at.toISOString(),
});

type ContactRow = {
  id: string;
  brand_id: string;
  name: string;
  role: string | null;
  channel: string;
  value: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  is_primary: boolean;
  created_at: Date;
};
export const contactDto = (c: ContactRow) => ({
  id: c.id,
  brandId: c.brand_id,
  name: c.name,
  role: c.role,
  channel: c.channel as 'WHATSAPP' | 'EMAIL' | 'PHONE' | 'INSTAGRAM',
  value: c.value,
  email: c.email,
  phone: c.phone,
  notes: c.notes,
  isPrimary: c.is_primary,
  createdAt: c.created_at.toISOString(),
});

async function duplicate(q: Q, creatorId: string, name: string): Promise<AppError | null> {
  const b = await q
    .selectFrom('brands')
    .select('id')
    .where('creator_id', '=', creatorId)
    .where(sql<boolean>`lower(name) = lower(${name.trim()})`)
    .where('deleted_at', 'is', null)
    .executeTakeFirst();
  return b ? new AppError('BRAND_EXISTS', { details: { brandId: b.id } }) : null;
}

const pick = (b: Record<string, unknown>, map: Record<string, string>) => {
  const set: Record<string, unknown> = {};
  for (const [k, col] of Object.entries(map)) if (b[k] !== undefined) set[col] = b[k];
  return set;
};

export function createBrandService(d: ServiceDeps) {
  const { db } = d;
  const tx = <T>(fn: (trx: Trx) => Promise<T>) => db.transaction().execute(fn);

  async function getBrand(q: Q, creatorId: string, id: string) {
    const b = await brandSelect(q, creatorId).where('b.id', '=', id).executeTakeFirst();
    if (!b) throw new AppError('NOT_FOUND');
    return b;
  }

  return {
    async list(userId: string, q: { q?: string | undefined; limit: number; cursor?: string | undefined }) {
      const c = await creatorCtx(db, userId);
      let query = brandSelect(db, c.id);
      if (q.q) {
        const like = `%${q.q.replace(/[\\%_]/g, (m) => '\\' + m)}%`;
        query = query.where((eb) =>
          eb.or([eb('b.name', 'ilike', like), eb('b.industry', 'ilike', like), eb('b.city', 'ilike', like)])
        );
      }
      if (q.cursor) {
        const [at, id] = decodeCursor(q.cursor, ['timestamp', 'uuid']) as [string, string];
        query = query.where(sql<boolean>`(b.updated_at, b.id) < (${at}::timestamptz, ${id}::uuid)`);
      }
      const rows = await query
        .orderBy('b.updated_at', 'desc')
        .orderBy('b.id', 'desc')
        .limit(q.limit + 1)
        .execute();
      const p = page(rows, q.limit, (r) => [r.at_text, r.id]);
      return { items: p.items.map(brandDto), nextCursor: p.nextCursor };
    },

    async create(userId: string, b: In<typeof BrandCreateRequest>) {
      const c = await creatorCtx(db, userId);
      try {
        return await tx(async (trx) => {
          const dup = await duplicate(trx, c.id, b.name);
          if (dup) throw dup;
          await assertStateCode(trx, 'gstStateCode', b.gstStateCode);
          const r = await trx
            .insertInto('brands')
            .values({
              creator_id: c.id,
              name: b.name,
              industry: b.industry ?? null,
              city: b.city ?? null,
              website: b.website ?? null,
              instagram_handle: b.instagramHandle ?? null,
              source: b.source,
              notes: b.notes ?? null,
              gst_state_code: b.gstStateCode ?? null,
              billing_address: b.billingAddress ?? null,
              gstin: b.gstin ?? null,
            })
            .returning('id')
            .executeTakeFirstOrThrow();
          return brandDto(await getBrand(trx, c.id, r.id));
        });
      } catch (e) {
        // Two creates of one name at once: the loser gets the same answer as a later duplicate.
        if (isUniqueViolation(e, 'brands_creator_name_idx')) throw (await duplicate(db, c.id, b.name)) ?? e;
        throw e;
      }
    },

    async detail(userId: string, id: string) {
      const c = await creatorCtx(db, userId);
      const b = await getBrand(db, c.id, id);
      const [contacts, deals, collabs, history] = await Promise.all([
        db
          .selectFrom('brand_contacts')
          .selectAll()
          .where('brand_id', '=', id)
          .orderBy('is_primary', 'desc')
          .orderBy('created_at')
          .execute(),
        db
          .selectFrom('deals')
          .select(['id', 'title', 'stage', 'estimated_value_paise'])
          .where('brand_id', '=', id)
          .where('deleted_at', 'is', null)
          .orderBy('updated_at', 'desc')
          .execute(),
        db
          .selectFrom('collaborations')
          .select(['id', 'title', 'status'])
          .where('brand_id', '=', id)
          .orderBy('updated_at', 'desc')
          .execute(),
        db
          .selectFrom('deal_activities as a')
          .innerJoin('deals as d', 'd.id', 'a.deal_id')
          .selectAll('a')
          .where('d.brand_id', '=', id)
          .where('d.deleted_at', 'is', null)
          .orderBy('a.at', 'desc')
          .orderBy('a.id', 'desc')
          .limit(50)
          .execute(),
      ]);
      return {
        ...brandDto(b),
        contacts: contacts.map(contactDto),
        deals: deals.map((x) => ({
          id: x.id,
          title: x.title,
          stage: x.stage as 'LEAD' | 'PITCHED' | 'TALKING' | 'NEGOTIATING' | 'WON' | 'LOST',
          valuePaise: paise(x.estimated_value_paise),
        })),
        collaborations: collabs.map((x) => ({
          id: x.id,
          title: x.title,
          status: x.status as 'NOT_STARTED' | 'IN_PRODUCTION' | 'WAITING_ON_BRAND' | 'COMPLETED' | 'CANCELLED',
        })),
        history: history.map(activityDto),
      };
    },

    async summary(userId: string, id: string) {
      const c = await creatorCtx(db, userId);
      const b = await getBrand(db, c.id, id);
      const r = await db
        .selectNoFrom([
          sql<number>`(SELECT count(*)::int FROM deals WHERE brand_id = ${id} AND deleted_at IS NULL AND stage = 'WON')`.as(
            'won'
          ),
          sql<number>`(SELECT count(*)::int FROM deals WHERE brand_id = ${id} AND deleted_at IS NULL AND stage = 'LOST')`.as(
            'lost'
          ),
          sql<string>`(SELECT coalesce(sum(agreed_fee_paise), 0)::text FROM collaborations WHERE brand_id = ${id} AND status <> 'CANCELLED')`.as(
            'fees'
          ),
          sql<string>`(SELECT coalesce(sum(p.amount_paise), 0)::text FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE i.brand_id = ${id} AND i.status <> 'VOID')`.as(
            'paid'
          ),
          sql<string>`(SELECT coalesce(sum(i.total_paise - coalesce((SELECT sum(p.amount_paise + p.tds_deducted_paise) FROM payments p WHERE p.invoice_id = i.id), 0)), 0)::text FROM invoices i WHERE i.brand_id = ${id} AND i.status IN ('ISSUED', 'PARTIALLY_PAID'))`.as(
            'outstanding'
          ),
        ])
        .executeTakeFirstOrThrow();
      return {
        brandId: id,
        openDealCount: b.open_deals,
        wonDealCount: r.won,
        lostDealCount: r.lost,
        collaborationCount: b.collabs,
        agreedFeesPaise: Number(r.fees),
        paidPaise: Number(r.paid),
        outstandingPaise: Number(r.outstanding),
        lastContactAt: iso(b.last_contact),
      };
    },

    async patch(userId: string, id: string, b: In<typeof BrandUpdateRequest>) {
      return tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        const cur = await trx
          .selectFrom('brands')
          .select(['version', 'name'])
          .where('id', '=', id)
          .where('creator_id', '=', c.id)
          .where('deleted_at', 'is', null)
          .forUpdate()
          .executeTakeFirst();
        if (!cur) throw new AppError('NOT_FOUND');
        checkVersion(cur.version, b.version);
        if (b.name !== undefined && b.name.trim().toLowerCase() !== cur.name.toLowerCase()) {
          const dup = await duplicate(trx, c.id, b.name);
          if (dup) throw dup;
        }
        const set = pick(b, {
          name: 'name',
          industry: 'industry',
          city: 'city',
          website: 'website',
          instagramHandle: 'instagram_handle',
          source: 'source',
          relationship: 'relationship',
          notes: 'notes',
          tags: 'tags',
          gstStateCode: 'gst_state_code',
          billingAddress: 'billing_address',
          gstin: 'gstin',
        });
        await assertStateCode(trx, 'gstStateCode', b.gstStateCode);
        await trx
          .updateTable('brands')
          .set({ ...set, version: sql`version + 1` })
          .where('id', '=', id)
          .execute();
        return brandDto(await getBrand(trx, c.id, id));
      });
    },

    async remove(userId: string, id: string) {
      await tx(async (trx) => {
        const c = await creatorCtx(trx, userId);
        await assertOwned(trx, 'brands', id, c.id);
        const used = await trx
          .selectNoFrom([
            sql<boolean>`EXISTS (SELECT 1 FROM deals WHERE brand_id = ${id} AND deleted_at IS NULL)
                      OR EXISTS (SELECT 1 FROM collaborations WHERE brand_id = ${id})`.as('used'),
          ])
          .executeTakeFirstOrThrow();
        if (used.used) throw new AppError('BRAND_IN_USE');
        await trx.updateTable('brands').set({ deleted_at: new Date() }).where('id', '=', id).execute();
      });
    },

    contacts: {
      async list(userId: string, brandId: string) {
        const c = await creatorCtx(db, userId);
        await assertOwned(db, 'brands', brandId, c.id);
        const rows = await db
          .selectFrom('brand_contacts')
          .selectAll()
          .where('brand_id', '=', brandId)
          .orderBy('is_primary', 'desc')
          .orderBy('created_at')
          .execute();
        return { items: rows.map(contactDto) };
      },
      async create(userId: string, brandId: string, b: In<typeof BrandContactCreateRequest>) {
        return tx(async (trx) => {
          const c = await creatorCtx(trx, userId);
          await assertOwned(trx, 'brands', brandId, c.id);
          if (b.isPrimary)
            await trx
              .updateTable('brand_contacts')
              .set({ is_primary: false })
              .where('brand_id', '=', brandId)
              .execute();
          const r = await trx
            .insertInto('brand_contacts')
            .values({
              brand_id: brandId,
              creator_id: c.id,
              name: b.name,
              role: b.role ?? null,
              channel: b.channel,
              value: b.value,
              email: b.email ?? null,
              phone: b.phone ?? null,
              notes: b.notes ?? null,
              is_primary: b.isPrimary ?? false,
            })
            .returningAll()
            .executeTakeFirstOrThrow();
          return contactDto(r);
        });
      },
      async patch(userId: string, id: string, b: In<typeof BrandContactUpdateRequest>) {
        return tx(async (trx) => {
          const c = await creatorCtx(trx, userId);
          const cur = await trx
            .selectFrom('brand_contacts as bc')
            .innerJoin('brands as b', 'b.id', 'bc.brand_id')
            .select(['bc.brand_id'])
            .where('bc.id', '=', id)
            .where('bc.creator_id', '=', c.id)
            .where('b.deleted_at', 'is', null)
            .executeTakeFirst();
          if (!cur) throw new AppError('NOT_FOUND');
          if (b.isPrimary)
            await trx
              .updateTable('brand_contacts')
              .set({ is_primary: false })
              .where('brand_id', '=', cur.brand_id)
              .execute();
          const set = pick(b, {
            name: 'name',
            role: 'role',
            channel: 'channel',
            value: 'value',
            email: 'email',
            phone: 'phone',
            notes: 'notes',
            isPrimary: 'is_primary',
          });
          const r = Object.keys(set).length
            ? await trx
                .updateTable('brand_contacts')
                .set(set)
                .where('id', '=', id)
                .returningAll()
                .executeTakeFirstOrThrow()
            : await trx.selectFrom('brand_contacts').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
          return contactDto(r);
        });
      },
      async remove(userId: string, id: string) {
        const c = await creatorCtx(db, userId);
        const r = await db
          .deleteFrom('brand_contacts')
          .where('id', '=', id)
          .where('creator_id', '=', c.id)
          .executeTakeFirst();
        if (!r.numDeletedRows) throw new AppError('NOT_FOUND');
      },
    },
  };
}

export type BrandService = ReturnType<typeof createBrandService>;
