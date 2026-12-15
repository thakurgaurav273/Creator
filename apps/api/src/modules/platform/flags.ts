import { FLAG_KEYS, KILL_SWITCHES, flagOn, type FeatureFlagPatch, type FlagKey } from '@grovyn/contracts';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { Db } from '../../db/pool';
import { audit } from '../../lib/audit';
import { AppError } from '../../lib/errors';
import type { StaffAuth } from '../../lib/routes';

// Feature flags and kill switches (BUILD_SPEC §19, ADR-017). Read from the database on every check (one primary-key
// lookup), so a switch flipped in the console takes effect on the next request in every process.

type Meta = { ipHash: Buffer | null; requestId: string };
type FlagRow = { key: string; kind: 'KILL_SWITCH' | 'FEATURE'; enabled: boolean; user_ids: string[] };

const isKillSwitch = (key: string) => (KILL_SWITCHES as readonly string[]).includes(key);
/** A flag missing from the table (never in a migrated database) counts as on for kill switches, off for features. */
const onFor = (key: string, r: FlagRow | undefined, userId?: string | null) =>
  r ? flagOn({ kind: r.kind, enabled: r.enabled, userIds: r.user_ids }, userId) : isKillSwitch(key);

export function createFlagService(db: Db) {
  const load = (key: FlagKey) =>
    db
      .selectFrom('feature_flags')
      .select(['key', 'kind', 'enabled', 'user_ids'])
      .where('key', '=', key)
      .executeTakeFirst();

  async function list() {
    const rows = await db
      .selectFrom('feature_flags as f')
      .leftJoin('staff_members as s', 's.user_id', 'f.updated_by')
      .select([
        'f.key',
        'f.kind',
        'f.description',
        'f.enabled',
        'f.user_ids',
        'f.version',
        'f.updated_at',
        'f.updated_by',
        's.name',
      ])
      .orderBy('f.kind', 'desc')
      .orderBy('f.key')
      .execute();
    return {
      items: rows.map((r) => ({
        key: r.key,
        kind: r.kind,
        description: r.description,
        enabled: r.enabled,
        userIds: r.user_ids,
        version: r.version,
        updatedAt: r.updated_at.toISOString(),
        updatedBy: r.updated_by ? { id: r.updated_by, name: r.name ?? 'Former staff' } : null,
      })),
    };
  }

  return {
    async isOn(key: FlagKey, userId?: string | null): Promise<boolean> {
      return onFor(key, await load(key), userId);
    },

    /** 503 FEATURE_PAUSED for a kill switch that is off; 404 FEATURE_OFF for a feature this user does not have. */
    async require(key: FlagKey, userId?: string | null): Promise<void> {
      if (!onFor(key, await load(key), userId))
        throw new AppError(isKillSwitch(key) ? 'FEATURE_PAUSED' : 'FEATURE_OFF');
    },

    async forUser(userId: string): Promise<Record<FlagKey, boolean>> {
      const rows = await db.selectFrom('feature_flags').select(['key', 'kind', 'enabled', 'user_ids']).execute();
      const byKey = new Map(rows.map((r) => [r.key, r]));
      return Object.fromEntries(FLAG_KEYS.map((k) => [k, onFor(k, byKey.get(k), userId)])) as Record<FlagKey, boolean>;
    },

    list,

    async patch(key: string, b: z.infer<typeof FeatureFlagPatch>, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const r = await trx
          .selectFrom('feature_flags')
          .select(['kind', 'enabled', 'user_ids', 'version'])
          .where('key', '=', key)
          .forUpdate()
          .executeTakeFirst();
        if (!r) throw new AppError('NOT_FOUND');
        if (r.version !== b.version) throw new AppError('VERSION_CONFLICT', { details: { currentVersion: r.version } });
        if (r.kind === 'KILL_SWITCH' && b.userIds && b.userIds.length > 0)
          throw new AppError('VALIDATION_FAILED', { fields: { userIds: 'Kill switches are on or off for everyone.' } });
        const userIds = r.kind === 'FEATURE' ? (b.userIds ?? r.user_ids) : [];
        await trx
          .updateTable('feature_flags')
          .set({
            enabled: b.enabled,
            user_ids: sql<string[]>`${sql.val(userIds)}::uuid[]`,
            updated_by: staff.userId,
            version: sql`version + 1`,
          })
          .where('key', '=', key)
          .execute();
        await audit(trx, {
          actorType: 'STAFF',
          actorUserId: staff.userId,
          category: 'SETTINGS',
          action: 'flag.update',
          subjectType: 'feature_flag',
          subjectId: key,
          details: { from: r.enabled, to: b.enabled, users: userIds.length, reason: b.reason },
          ipHash: meta.ipHash,
          requestId: meta.requestId,
        });
      });
      const f = (await list()).items.find((i) => i.key === key);
      if (!f) throw new AppError('NOT_FOUND');
      return f;
    },
  };
}
export type FlagService = ReturnType<typeof createFlagService>;
