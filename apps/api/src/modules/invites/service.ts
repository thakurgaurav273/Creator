import { randomInt } from 'node:crypto';
import type { z } from 'zod';
import { normaliseInviteCode, type AdminInviteCodeListQuery, type InviteCodeCreateRequest } from '@grovyn/contracts';
import { sql, type Transaction } from 'kysely';
import type { Database } from '../../db/schema';
import type { ServiceDeps } from '../../deps';
import { audit } from '../../lib/audit';
import { sha256 } from '../../lib/crypto';
import { AppError, fieldError } from '../../lib/errors';
import { decodeCursor, page } from '../../lib/pagination';
import type { StaffAuth } from '../../lib/routes';

// Invite codes for the closed beta (BUILD_SPEC §19; ADR-020). A code is single use, expires, and is stored only as
// a SHA-256 hash: the plain code is returned once, when staff create it. A valid code lets an applicant apply while
// public applications are paused; redeeming happens inside the application's own transaction, so a failed
// submission never burns a code and two applications can never share one.

type Meta = { ipHash: Buffer | null; requestId: string };
type Trx = Transaction<Database>;

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const group = () => Array.from({ length: 5 }, () => CROCKFORD[randomInt(CROCKFORD.length)]).join('');
/** GRV- + two groups of five Crockford base32 characters (50 bits). */
export const newInviteCode = (): string => `GRV-${group()}-${group()}`;
export const hashInviteCode = (code: string): Buffer => sha256(normaliseInviteCode(code));

export const INVALID_CODE_MESSAGE = 'This invite code is not valid, has expired, or has already been used.';

/**
 * Marks the code used by this application, or throws a field error. One UPDATE decides: it matches only an unused,
 * unrevoked, unexpired code, so a race between two applications has exactly one winner.
 */
export async function redeemInviteCode(trx: Trx, code: string, applicationId: string): Promise<string> {
  const row = await trx
    .updateTable('invite_codes')
    .set({ used_at: sql`now()`, used_by_application_id: applicationId })
    .where('code_hash', '=', hashInviteCode(code))
    .where('used_at', 'is', null)
    .where('revoked_at', 'is', null)
    .where('expires_at', '>', sql<Date>`now()`)
    .returning(['id', 'cohort'])
    .executeTakeFirst();
  if (!row) throw fieldError('inviteCode', INVALID_CODE_MESSAGE);
  return row.id;
}

type CreateIn = z.infer<typeof InviteCodeCreateRequest>;
type ListIn = z.infer<typeof AdminInviteCodeListQuery>;

export function createInviteService(d: ServiceDeps) {
  const { db } = d;

  return {
    /** Creates `count` codes. The plain codes are in this response only. */
    async create(b: CreateIn, staff: StaffAuth, meta: Meta) {
      const expiresAt = new Date(Date.now() + b.expiresInDays * 86_400_000);
      const codes = await db.transaction().execute(async (trx) => {
        const made: { id: string; code: string }[] = [];
        for (let i = 0; i < b.count; i++) {
          const code = newInviteCode();
          const row = await trx
            .insertInto('invite_codes')
            .values({
              code_hash: hashInviteCode(code),
              code_hint: code.slice(-4),
              label: b.label,
              cohort: b.cohort,
              expires_at: expiresAt,
              created_by: staff.userId,
            })
            .returning('id')
            .executeTakeFirstOrThrow();
          made.push({ id: row.id, code });
        }
        await audit(trx, {
          actorType: 'STAFF',
          actorUserId: staff.userId,
          category: 'SETTINGS',
          action: 'invite_code.create',
          subjectType: 'invite_codes',
          subjectId: made[0]?.id,
          details: { label: b.label, count: b.count, cohort: b.cohort, expiresInDays: b.expiresInDays },
          ipHash: meta.ipHash,
          requestId: meta.requestId,
        });
        return made;
      });
      return { codes, expiresAt: expiresAt.toISOString() };
    },

    /** Newest first. Status is worked out now: USED, REVOKED, EXPIRED or ACTIVE. Never returns the code. */
    async list(q: ListIn) {
      let query = db
        .selectFrom('invite_codes as c')
        .leftJoin('staff_members as m', 'm.user_id', 'c.created_by')
        .leftJoin('applications as a', 'a.id', 'c.used_by_application_id')
        .select([
          'c.id',
          'c.code_hint',
          'c.label',
          'c.cohort',
          'c.created_by',
          'c.expires_at',
          'c.revoked_at',
          'c.used_at',
          'm.name as creator_name',
          'a.reference as used_reference',
          sql<string>`c.created_at::text`.as('created_text'),
          sql<boolean>`c.expires_at <= now()`.as('is_expired'),
        ])
        .orderBy('c.created_at', 'desc')
        .orderBy('c.id', 'desc')
        .limit(q.limit + 1);
      if (q.status === 'USED') query = query.where('c.used_at', 'is not', null);
      if (q.status === 'REVOKED') query = query.where('c.revoked_at', 'is not', null).where('c.used_at', 'is', null);
      if (q.status === 'EXPIRED')
        query = query.where('c.used_at', 'is', null).where('c.revoked_at', 'is', null).where('c.expires_at', '<=', sql<Date>`now()`);
      if (q.status === 'ACTIVE')
        query = query.where('c.used_at', 'is', null).where('c.revoked_at', 'is', null).where('c.expires_at', '>', sql<Date>`now()`);
      if (q.cursor) {
        const [at, id] = decodeCursor(q.cursor, ['timestamp', 'uuid']) as [string, string];
        query = query.where(sql<boolean>`(c.created_at, c.id) < (${at}::timestamptz, ${id}::uuid)`);
      }
      const rows = await query.execute();
      const p = page(rows, q.limit, (r) => [r.created_text, r.id]);
      return {
        items: p.items.map((r) => ({
          id: r.id,
          hint: r.code_hint,
          label: r.label,
          cohort: r.cohort,
          status: r.used_at ? ('USED' as const) : r.revoked_at ? ('REVOKED' as const) : r.is_expired ? ('EXPIRED' as const) : ('ACTIVE' as const),
          createdAt: r.created_text,
          createdBy: r.created_by && r.creator_name ? { id: r.created_by, name: r.creator_name } : null,
          expiresAt: r.expires_at.toISOString(),
          usedAt: r.used_at?.toISOString() ?? null,
          usedByReference: r.used_reference,
        })),
        nextCursor: p.nextCursor,
      };
    },

    /** Revokes an unused code. A used code cannot be revoked (the application already exists). */
    async revoke(id: string, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const row = await trx
          .updateTable('invite_codes')
          .set({ revoked_at: sql`now()`, revoked_by: staff.userId })
          .where('id', '=', id)
          .where('used_at', 'is', null)
          .where('revoked_at', 'is', null)
          .returning(['id', 'label'])
          .executeTakeFirst();
        if (!row) {
          const exists = await trx.selectFrom('invite_codes').select('id').where('id', '=', id).executeTakeFirst();
          throw exists ? new AppError('INVALID_TRANSITION', { message: 'This code was already used or revoked.' }) : new AppError('NOT_FOUND');
        }
        await audit(trx, {
          actorType: 'STAFF',
          actorUserId: staff.userId,
          category: 'SETTINGS',
          action: 'invite_code.revoke',
          subjectType: 'invite_codes',
          subjectId: id,
          details: { label: row.label },
          ipHash: meta.ipHash,
          requestId: meta.requestId,
        });
      });
      return { revoked: 1 };
    },
  };
}
export type InviteService = ReturnType<typeof createInviteService>;
