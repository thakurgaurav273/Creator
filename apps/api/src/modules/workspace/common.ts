import { sql, type Transaction } from 'kysely';
import type { ServiceDeps } from '../../deps';
import type { Database } from '../../db/schema';
import { dateIn } from '../../lib/dates';
import { AppError, fieldError } from '../../lib/errors';

// Shared by the workspace services (BUILD_SPEC §3C–F, §3H). Everything is scoped by the creator id of the session's
// user: a row that belongs to another creator is a 404, never a 403 (§5).

export type Trx = Transaction<Database>;
export type Q = Trx | ServiceDeps['db'];

export const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);
export const paise = (v: string | number | bigint | null | undefined): number | null =>
  v === null || v === undefined ? null : Number(v);
export const jsonb = (v: unknown): string => JSON.stringify(v);

/** The creator behind a session, with what workspace rules read: timezone, follow-up and payment defaults. */
export interface CreatorCtx {
  id: string;
  userId: string;
  displayName: string;
  timezone: string;
  followUpDays: number;
  payWithinDays: number;
  /** The creator's calendar date now. */
  today: string;
}

export async function creatorCtx(q: Q, userId: string, now: Date = new Date()): Promise<CreatorCtx> {
  const c = await q
    .selectFrom('creators')
    .innerJoin('users', 'users.id', 'creators.user_id')
    .select([
      'creators.id',
      'creators.display_name',
      'creators.follow_up_days',
      'creators.pay_within_days',
      'users.timezone',
    ])
    .where('creators.user_id', '=', userId)
    .executeTakeFirst();
  if (!c) throw new AppError('NOT_FOUND');
  return {
    id: c.id,
    userId,
    displayName: c.display_name,
    timezone: c.timezone,
    followUpDays: c.follow_up_days,
    payWithinDays: c.pay_within_days,
    today: dateIn(c.timezone, now),
  };
}

/** Optimistic concurrency (§8): a stale version is 409 with the current version. */
export function checkVersion(current: number, sent: number): void {
  if (current !== sent) throw new AppError('VERSION_CONFLICT', { details: { currentVersion: current } });
}

type Owned =
  | 'brands'
  | 'deals'
  | 'collaborations'
  | 'deliverables'
  | 'content_plan_items'
  | 'tasks'
  | 'brand_contacts'
  | 'campaign_metrics';

/** Throws 404 unless the row exists and belongs to this creator (and, for soft-deleted tables, is not deleted). */
export async function assertOwned(q: Q, table: Owned, id: string, creatorId: string): Promise<void> {
  let query = q.selectFrom(table).select('id').where('id', '=', id).where('creator_id', '=', creatorId);
  if (table === 'brands' || table === 'deals') query = query.where('deleted_at', 'is', null);
  if (!(await query.executeTakeFirst())) throw new AppError('NOT_FOUND');
}

/**
 * Finds a live brand by name (case-insensitive) or creates it (§3D "find-or-create"). Two requests at once cannot
 * make two brands: the insert relies on the partial unique index and falls back to reading the winner.
 */
export async function findOrCreateBrand(
  trx: Trx,
  creatorId: string,
  name: string,
  fill: { source: string; industry?: string | null; city?: string | null }
): Promise<{ id: string; created: boolean }> {
  const clean = name.trim();
  const find = () =>
    trx
      .selectFrom('brands')
      .select('id')
      .where('creator_id', '=', creatorId)
      .where(sql<boolean>`lower(name) = lower(${clean})`)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
  const existing = await find();
  if (existing) return { id: existing.id, created: false };
  const inserted = await sql<{ id: string }>`
    INSERT INTO brands (creator_id, name, source, industry, city)
    VALUES (${creatorId}, ${clean}, ${fill.source}, ${fill.industry ?? null}, ${fill.city ?? null})
    ON CONFLICT (creator_id, lower(name)) WHERE deleted_at IS NULL DO NOTHING
    RETURNING id
  `.execute(trx);
  if (inserted.rows[0]) return { id: inserted.rows[0].id, created: true };
  const winner = await find();
  if (!winner) throw new AppError('INTERNAL_ERROR');
  return { id: winner.id, created: false };
}

export async function addActivity(
  trx: Trx,
  a: {
    dealId: string;
    creatorId: string;
    kind: string;
    body?: string | null;
    fromStage?: string | null;
    toStage?: string | null;
  }
): Promise<void> {
  await trx
    .insertInto('deal_activities')
    .values({
      deal_id: a.dealId,
      creator_id: a.creatorId,
      kind: a.kind,
      body: a.body ?? null,
      from_stage: a.fromStage ?? null,
      to_stage: a.toStage ?? null,
      // Several activities in one transaction (accept, win) keep their order: now() is fixed per transaction.
      at: sql<Date>`clock_timestamp()`,
    })
    .execute();
}

/** Indian-rupee text for activity entries, from paise ("₹12,500"). */
export const rupees = (p: number): string => '₹' + Math.round(p / 100).toLocaleString('en-IN');

/** A GST state code must be one of the seeded Indian states (else a 400 on the field, not a foreign-key error). */
export async function assertStateCode(q: Q, field: string, code: string | null | undefined): Promise<void> {
  if (!code) return;
  const hit = await q.selectFrom('states').select('id').where('gst_state_code', '=', code).executeTakeFirst();
  if (!hit) throw fieldError(field, 'Choose a state.');
}

export const isUniqueViolation = (e: unknown, constraint?: string): boolean =>
  typeof e === 'object' &&
  e !== null &&
  (e as { code?: string }).code === '23505' &&
  (!constraint || (e as { constraint?: string }).constraint === constraint);
