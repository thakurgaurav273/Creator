import {
  COLLAB_BUDGET_LABELS,
  COLLAB_REQUEST_FOOTER,
  COLLAB_REQUEST_KIND_LABELS,
  COLLAB_REQUEST_STATUS_LABELS,
  COLLAB_TIMING_DEFAULT,
  collabRequestAfter,
  connectionAfter,
  featuredActive,
  trackedCollaboration,
  type BlockCreateRequest,
  type CollabBudget,
  type CollabRequestAction,
  type CollabRequestCreateRequest,
  type CollabRequestKind,
  type CollabRequestListQuery,
  type CollabRequestStatusCode,
  type ConnectionAction,
  type ConnectionRequestCreateRequest,
  type ConnectionRequestListQuery,
  type ConnectionStatus,
  type FeaturedCreateRequest,
  type FeaturedEndRequest,
  type NetworkListQuery,
  type PublicReportRequest,
  type SavedCreateRequest,
} from '@grovyn/contracts';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ServiceDeps } from '../../deps';
import { notify } from '../notifications/service';
import type { FlagService } from '../platform/flags';
import { audit } from '../../lib/audit';
import { addDays, dateIn } from '../../lib/dates';
import { AppError, fieldError } from '../../lib/errors';
import { decodeCursor, page } from '../../lib/pagination';
import { LIMITS } from '../../lib/rate-limit';
import type { StaffAuth } from '../../lib/routes';
import type { MediaLinks } from '../media/urls';
import { iso, type Q, type Trx } from '../workspace/common';
import { syncTasks } from '../workspace/tasks';

// Network (BUILD_SPEC §3J, §5 Network, §8 Network; ADR-016). Connections, saved creators, blocks, collaboration
// requests, reports and featured placements. Rules:
// - Another creator's request or connection is a 404 unless the caller is one of its two sides.
// - Every refused send (yourself, a block either way, a decline cooldown, the other creator's settings) is the same
//   422 NOT_ALLOWED, so a block is never revealed. A creator who is not public is a 404.
// - Daily limits come from network_settings (rolling 24 hours) and answer 429 RATE_LIMITED with Retry-After.
// - Requests waiting for an answer are tasks in "New for you" (workspace/tasks.ts), kept in step in the same
//   transaction as each change.

type In<T extends z.ZodType> = z.infer<T>;
type Meta = { ipHash: Buffer | null; requestId: string };
type Target = { creatorId?: string | undefined; slug?: string | undefined };
type Side = 'REQUESTER' | 'RECIPIENT';

export const NETWORK_EXPIRE_JOB = 'network.expire';
const DAY_MS = 24 * 3600 * 1000;
const TZ = 'Asia/Kolkata';

interface Me {
  id: string;
  published: boolean;
}

export function createNetworkService(d: ServiceDeps, links: MediaLinks, flags?: FlagService) {
  const { db } = d;
  const tx = <T>(fn: (trx: Trx) => Promise<T>) => db.transaction().execute(fn);
  const nd = { email: d.email, appOrigin: d.appOrigin };

  /** Tells the creator who received a new request (NETWORK_REQUEST; in-app and email per their settings). */
  async function notifyRecipient(
    trx: Trx,
    fromId: string,
    toId: string,
    n: { title: (name: string) => string; body: string | null; link: string; dedupeKey: string }
  ) {
    const [from, to] = await Promise.all([
      trx.selectFrom('creators').select('display_name').where('id', '=', fromId).executeTakeFirstOrThrow(),
      trx.selectFrom('creators').select('user_id').where('id', '=', toId).executeTakeFirstOrThrow(),
    ]);
    await notify(trx, nd, {
      userId: to.user_id,
      type: 'NETWORK_REQUEST',
      title: n.title(from.display_name),
      body: n.body,
      link: n.link,
      dedupeKey: n.dedupeKey,
    });
  }

  // ---- shared ---------------------------------------------------------------------------------------------------

  async function meOf(q: Q, userId: string, lock = false): Promise<Me> {
    let s = q
      .selectFrom('creators as c')
      .innerJoin('users as u', 'u.id', 'c.user_id')
      .select(['c.id', 'c.profile_status', 'u.status as user_status'])
      .where('c.user_id', '=', userId);
    if (lock) s = s.forUpdate('c');
    const c = await s.executeTakeFirst();
    if (!c) throw new AppError('NOT_FOUND');
    return { id: c.id, published: c.profile_status === 'PUBLISHED' && c.user_status === 'ACTIVE' };
  }

  /** Another creator by id or link. `publicOnly`: only creators whose profile is public now (else 404). */
  async function targetOf(q: Q, t: Target, publicOnly: boolean) {
    let s = q
      .selectFrom('creators as c')
      .innerJoin('users as u', 'u.id', 'c.user_id')
      .select(['c.id', 'c.display_name', 'c.visibility']);
    s = t.creatorId ? s.where('c.id', '=', t.creatorId) : s.where('c.slug', '=', t.slug ?? '');
    if (publicOnly) s = s.where('c.profile_status', '=', 'PUBLISHED').where('u.status', '=', 'ACTIVE');
    const r = await s.executeTakeFirst();
    if (!r) throw new AppError('NOT_FOUND');
    return r;
  }

  const blockedBetween = async (q: Q, a: string, b: string) =>
    !!(await q
      .selectFrom('blocks')
      .select('blocker_id')
      .where((w) =>
        w.or([
          w.and([w('blocker_id', '=', a), w('blocked_id', '=', b)]),
          w.and([w('blocker_id', '=', b), w('blocked_id', '=', a)]),
        ])
      )
      .executeTakeFirst());

  async function assertAllowed(
    q: Q,
    me: string,
    other: string,
    setting?: 'allowConnections' | 'allowCollabRequests',
    vis?: Record<string, boolean>
  ) {
    if (me === other) throw new AppError('NOT_ALLOWED');
    if (await blockedBetween(q, me, other)) throw new AppError('NOT_ALLOWED');
    if (setting && vis?.[setting] === false) throw new AppError('NOT_ALLOWED');
  }

  const settings = (q: Q) => q.selectFrom('network_settings').selectAll().executeTakeFirstOrThrow();

  /** Rolling 24-hour limit on rows a creator created; Retry-After is when the oldest one leaves the window. */
  async function dailyLimit(q: Q, table: 'connections' | 'collab_requests', me: string, limit: number) {
    const since = new Date(Date.now() - DAY_MS);
    const rows = await q
      .selectFrom(table)
      .select('created_at')
      .where('requester_id', '=', me)
      .where('created_at', '>', since)
      .orderBy('created_at', 'asc')
      .execute();
    if (rows.length < limit) return;
    const oldest = (rows[0] as { created_at: Date }).created_at;
    const retry = Math.max(1, Math.ceil((oldest.getTime() + DAY_MS - Date.now()) / 1000));
    throw new AppError('RATE_LIMITED', {
      headers: { 'Retry-After': String(retry) },
      details: { retryAfterSeconds: retry },
    });
  }

  const requirePublished = (me: Me) => {
    if (!me.published) throw new AppError('PUBLISH_FIRST');
  };

  /** Another creator as the workspace shows them: public fields only; no picture once their profile is not public. */
  async function people(q: Q, ids: string[]) {
    const out = new Map<string, ReturnType<typeof personOf>>();
    if (!ids.length) return out;
    const rows = await q
      .selectFrom('creators as c')
      .innerJoin('users as u', 'u.id', 'c.user_id')
      .leftJoin('categories as cat', 'cat.id', 'c.primary_category_id')
      .leftJoin('districts as di', 'di.id', 'c.district_id')
      .leftJoin('states as st', 'st.id', 'c.state_id')
      .leftJoin('countries as co', 'co.code', 'c.country_code')
      .leftJoin('media_assets as am', (j) =>
        j.onRef('am.id', '=', 'c.avatar_media_id').on('am.status', '=', 'READY').on('am.deleted_at', 'is', null)
      )
      .select([
        'c.id',
        'c.slug',
        'c.display_name',
        'c.headline',
        'c.city',
        'c.availability',
        'c.visibility',
        'c.profile_status',
        'u.status as user_status',
        'cat.slug as category_slug',
        'cat.label as category_label',
        'di.slug as district_slug',
        'di.name as district_name',
        'di.name_hi as district_name_hi',
        'st.gst_state_code as state_code',
        'st.name as state_name',
        'co.code as country_code',
        'co.name as country_name',
        'am.id as avatar_id',
        'am.width as avatar_w',
        'am.height as avatar_h',
      ])
      .where('c.id', 'in', [...new Set(ids)])
      .execute();
    for (const r of rows) out.set(r.id, personOf(r));
    return out;
  }
  function personOf(r: {
    id: string;
    slug: string;
    display_name: string;
    headline: string | null;
    city: string | null;
    availability: 'OPEN' | 'LIMITED' | 'NOT_AVAILABLE';
    visibility: Record<string, boolean>;
    profile_status: string;
    user_status: string;
    category_slug: string | null;
    category_label: string | null;
    district_slug: string | null;
    district_name: string | null;
    district_name_hi: string | null;
    state_code: string | null;
    state_name: string | null;
    country_code: string | null;
    country_name: string | null;
    avatar_id: string | null;
    avatar_w: number | null;
    avatar_h: number | null;
  }) {
    const isPublic = r.profile_status === 'PUBLISHED' && r.user_status === 'ACTIVE';
    return {
      id: r.id,
      slug: r.slug,
      displayName: r.display_name,
      headline: r.headline,
      category: r.category_slug ? { slug: r.category_slug, label: r.category_label as string } : null,
      location: {
        city: r.city,
        district: r.district_slug
          ? { slug: r.district_slug, name: r.district_name as string, nameHi: r.district_name_hi }
          : null,
        state: r.state_code ? { gstStateCode: r.state_code, name: r.state_name as string } : null,
        country: r.country_code ? { code: r.country_code, name: r.country_name as string } : null,
      },
      avatar:
        isPublic && r.avatar_id && r.avatar_w !== null && r.avatar_h !== null
          ? {
              urls: { small: links.publicUrl(r.avatar_id, 'small'), large: links.publicUrl(r.avatar_id, 'large') },
              width: r.avatar_w,
              height: r.avatar_h,
            }
          : null,
      availability: r.availability,
      profilePublic: isPublic,
      allows: {
        connections: isPublic && r.visibility.allowConnections !== false,
        collabRequests: isPublic && r.visibility.allowCollabRequests !== false,
      },
    };
  }
  const personFor = async (q: Q, id: string) => {
    const p = (await people(q, [id])).get(id);
    if (!p) throw new AppError('NOT_FOUND');
    return p;
  };

  // ---- connections ----------------------------------------------------------------------------------------------

  type ConnRow = {
    id: string;
    requester_id: string;
    addressee_id: string;
    status: ConnectionStatus;
    note: string | null;
    responded_at: Date | null;
    created_at: Date;
  };
  const connCols = ['id', 'requester_id', 'addressee_id', 'status', 'note', 'responded_at', 'created_at'] as const;
  const connDto = (r: ConnRow, me: string, person: Awaited<ReturnType<typeof personFor>>) => ({
    id: r.id,
    direction: r.requester_id === me ? ('OUTGOING' as const) : ('INCOMING' as const),
    person,
    note: r.note,
    status: r.status,
    createdAt: r.created_at.toISOString(),
    respondedAt: iso(r.responded_at),
  });
  const otherOf = (r: { requester_id: string; addressee_id: string }, me: string) =>
    r.requester_id === me ? r.addressee_id : r.requester_id;

  const activePair = (q: Q, a: string, b: string) =>
    q
      .selectFrom('connections')
      .select(connCols)
      .where('status', 'in', ['PENDING', 'ACCEPTED'])
      .where((w) =>
        w.or([
          w.and([w('requester_id', '=', a), w('addressee_id', '=', b)]),
          w.and([w('requester_id', '=', b), w('addressee_id', '=', a)]),
        ])
      )
      .forUpdate()
      .executeTakeFirst() as Promise<ConnRow | undefined>;

  async function sendConnection(userId: string, b: In<typeof ConnectionRequestCreateRequest>) {
    await flags?.require('connection_requests');
    return tx(async (trx) => {
      const me = await meOf(trx, userId, true);
      requirePublished(me);
      const t = await targetOf(trx, b, true);
      await assertAllowed(trx, me.id, t.id, 'allowConnections', t.visibility);
      const existing = await activePair(trx, me.id, t.id);
      if (existing) {
        // Sending to someone who already asked you accepts their request; anything else returns what is there.
        if (existing.status === 'PENDING' && existing.addressee_id === me.id) {
          const row = (await trx
            .updateTable('connections')
            .set({ status: 'ACCEPTED', responded_at: new Date() })
            .where('id', '=', existing.id)
            .returning(connCols)
            .executeTakeFirstOrThrow()) as ConnRow;
          await syncTasks(trx, me.id);
          return { created: false, dto: connDto(row, me.id, await personFor(trx, t.id)) };
        }
        return { created: false, dto: connDto(existing, me.id, await personFor(trx, t.id)) };
      }
      const s = await settings(trx);
      const cooldown = await trx
        .selectFrom('connections')
        .select('id')
        .where('requester_id', '=', me.id)
        .where('addressee_id', '=', t.id)
        .where('status', '=', 'DECLINED')
        .where('responded_at', '>', new Date(Date.now() - s.decline_cooldown_days * DAY_MS))
        .executeTakeFirst();
      if (cooldown) throw new AppError('NOT_ALLOWED');
      await dailyLimit(trx, 'connections', me.id, s.connection_requests_per_day);
      const row = (await trx
        .insertInto('connections')
        .values({ requester_id: me.id, addressee_id: t.id, note: b.note ?? null })
        .returning(connCols)
        .executeTakeFirstOrThrow()) as ConnRow;
      await syncTasks(trx, t.id);
      await notifyRecipient(trx, me.id, t.id, {
        title: (name) => `${name} wants to connect`,
        body: b.note ?? null,
        link: '/app/network?tab=requests',
        dedupeKey: `connection:${row.id}`,
      });
      return { created: true, dto: connDto(row, me.id, await personFor(trx, t.id)) };
    });
  }

  /** Accept, decline or withdraw a pending request; remove an accepted connection. */
  async function actOnConnection(userId: string, id: string, action: ConnectionAction) {
    return tx(async (trx) => {
      const me = await meOf(trx, userId);
      const row = (await trx
        .selectFrom('connections')
        .select(connCols)
        .where('id', '=', id)
        .where((w) => w.or([w('requester_id', '=', me.id), w('addressee_id', '=', me.id)]))
        .forUpdate()
        .executeTakeFirst()) as ConnRow | undefined;
      if (!row) throw new AppError('NOT_FOUND');
      const side: Side = row.requester_id === me.id ? 'REQUESTER' : 'RECIPIENT';
      const to = connectionAfter(row.status, action, side);
      if (!to) throw new AppError('INVALID_TRANSITION');
      const now = new Date();
      const updated = (await trx
        .updateTable('connections')
        .set(
          action === 'ACCEPT' || action === 'DECLINE'
            ? { status: to, responded_at: now }
            : { status: to, ended_at: now, ended_by: me.id }
        )
        .where('id', '=', id)
        .returning(connCols)
        .executeTakeFirstOrThrow()) as ConnRow;
      await syncTasks(trx, row.addressee_id);
      return connDto(updated, me.id, await personFor(trx, otherOf(row, me.id)));
    });
  }

  async function listConnections(userId: string, q: In<typeof NetworkListQuery>) {
    const me = await meOf(db, userId);
    let s = db
      .selectFrom('connections')
      .select(['id', 'requester_id', 'addressee_id', 'responded_at'])
      .where('status', '=', 'ACCEPTED')
      .where((w) => w.or([w('requester_id', '=', me.id), w('addressee_id', '=', me.id)]));
    if (q.cursor) {
      const [at, cid] = decodeCursor(q.cursor, ['timestamp', 'uuid']);
      s = s.where(sql<boolean>`(responded_at, id) < (${at}::timestamptz, ${cid}::uuid)`);
    }
    const rows = await s
      .orderBy('responded_at', 'desc')
      .orderBy('id', 'desc')
      .limit(q.limit + 1)
      .execute();
    const res = page(rows, q.limit, (r) => [(r.responded_at as Date).toISOString(), r.id]);
    const ppl = await people(
      db,
      res.items.map((r) => otherOf(r, me.id))
    );
    return {
      items: res.items.flatMap((r) => {
        const p = ppl.get(otherOf(r, me.id));
        return p ? [{ id: r.id, person: p, since: (r.responded_at as Date).toISOString() }] : [];
      }),
      nextCursor: res.nextCursor,
    };
  }

  async function listConnectionRequests(userId: string, q: In<typeof ConnectionRequestListQuery>) {
    const me = await meOf(db, userId);
    let s = db
      .selectFrom('connections')
      .select(connCols)
      .where(q.direction === 'incoming' ? 'addressee_id' : 'requester_id', '=', me.id);
    if (q.status === 'pending') s = s.where('status', '=', 'PENDING');
    if (q.cursor) {
      const [at, cid] = decodeCursor(q.cursor, ['timestamp', 'uuid']);
      s = s.where(sql<boolean>`(created_at, id) < (${at}::timestamptz, ${cid}::uuid)`);
    }
    const rows = (await s
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .limit(q.limit + 1)
      .execute()) as ConnRow[];
    const res = page(rows, q.limit, (r) => [r.created_at.toISOString(), r.id]);
    const ppl = await people(
      db,
      res.items.map((r) => otherOf(r, me.id))
    );
    return {
      items: res.items.flatMap((r) => {
        const p = ppl.get(otherOf(r, me.id));
        return p ? [connDto(r, me.id, p)] : [];
      }),
      nextCursor: res.nextCursor,
    };
  }

  // ---- saved and blocked ----------------------------------------------------------------------------------------

  async function save(userId: string, b: In<typeof SavedCreateRequest>) {
    return tx(async (trx) => {
      const me = await meOf(trx, userId);
      const t = await targetOf(trx, b, true);
      await assertAllowed(trx, me.id, t.id);
      await trx
        .insertInto('saved_creators')
        .values({ creator_id: me.id, saved_creator_id: t.id })
        .onConflict((o) => o.columns(['creator_id', 'saved_creator_id']).doNothing())
        .execute();
      const row = await trx
        .selectFrom('saved_creators')
        .select('created_at')
        .where('creator_id', '=', me.id)
        .where('saved_creator_id', '=', t.id)
        .executeTakeFirstOrThrow();
      return { person: await personFor(trx, t.id), savedAt: row.created_at.toISOString() };
    });
  }

  async function unsave(userId: string, creatorId: string) {
    const me = await meOf(db, userId);
    await db
      .deleteFrom('saved_creators')
      .where('creator_id', '=', me.id)
      .where('saved_creator_id', '=', creatorId)
      .execute();
  }

  async function listSaved(userId: string, q: In<typeof NetworkListQuery>) {
    const me = await meOf(db, userId);
    let s = db.selectFrom('saved_creators').select(['saved_creator_id', 'created_at']).where('creator_id', '=', me.id);
    if (q.cursor) {
      const [at, cid] = decodeCursor(q.cursor, ['timestamp', 'uuid']);
      s = s.where(sql<boolean>`(created_at, saved_creator_id) < (${at}::timestamptz, ${cid}::uuid)`);
    }
    const rows = await s
      .orderBy('created_at', 'desc')
      .orderBy('saved_creator_id', 'desc')
      .limit(q.limit + 1)
      .execute();
    const res = page(rows, q.limit, (r) => [r.created_at.toISOString(), r.saved_creator_id]);
    const ppl = await people(
      db,
      res.items.map((r) => r.saved_creator_id)
    );
    return {
      items: res.items.flatMap((r) => {
        const p = ppl.get(r.saved_creator_id);
        return p ? [{ person: p, savedAt: r.created_at.toISOString() }] : [];
      }),
      nextCursor: res.nextCursor,
    };
  }

  /**
   * Block (§3J): hides both creators from each other's directory and lists, ends the connection, ends pending
   * connection and collaboration requests both ways, and removes saved entries both ways. Idempotent.
   */
  async function block(userId: string, b: In<typeof BlockCreateRequest>) {
    return tx(async (trx) => {
      const me = await meOf(trx, userId);
      const t = await targetOf(trx, b, false);
      if (t.id === me.id) throw new AppError('NOT_ALLOWED');
      await trx
        .insertInto('blocks')
        .values({ blocker_id: me.id, blocked_id: t.id })
        .onConflict((o) => o.columns(['blocker_id', 'blocked_id']).doNothing())
        .execute();
      const now = new Date();
      const pair = await activePair(trx, me.id, t.id);
      if (pair) {
        const set =
          pair.status === 'ACCEPTED'
            ? { status: 'REMOVED' as const, ended_at: now, ended_by: me.id }
            : pair.requester_id === me.id
              ? { status: 'WITHDRAWN' as const, ended_at: now, ended_by: me.id }
              : { status: 'DECLINED' as const, responded_at: now };
        await trx.updateTable('connections').set(set).where('id', '=', pair.id).execute();
      }
      await trx
        .updateTable('collab_requests')
        .set({ status: 'WITHDRAWN' })
        .where('status', '=', 'PENDING')
        .where('requester_id', '=', me.id)
        .where('recipient_id', '=', t.id)
        .execute();
      await trx
        .updateTable('collab_requests')
        .set({ status: 'DECLINED', responded_at: now })
        .where('status', '=', 'PENDING')
        .where('requester_id', '=', t.id)
        .where('recipient_id', '=', me.id)
        .execute();
      await trx
        .deleteFrom('saved_creators')
        .where((w) =>
          w.or([
            w.and([w('creator_id', '=', me.id), w('saved_creator_id', '=', t.id)]),
            w.and([w('creator_id', '=', t.id), w('saved_creator_id', '=', me.id)]),
          ])
        )
        .execute();
      await syncTasks(trx, me.id);
      await syncTasks(trx, t.id);
      const row = await trx
        .selectFrom('blocks')
        .innerJoin('creators as c', 'c.id', 'blocks.blocked_id')
        .select(['c.id', 'c.slug', 'c.display_name', 'blocks.created_at'])
        .where('blocker_id', '=', me.id)
        .where('blocked_id', '=', t.id)
        .executeTakeFirstOrThrow();
      return {
        person: { id: row.id, slug: row.slug, displayName: row.display_name },
        blockedAt: row.created_at.toISOString(),
      };
    });
  }

  async function unblock(userId: string, creatorId: string) {
    const me = await meOf(db, userId);
    await db.deleteFrom('blocks').where('blocker_id', '=', me.id).where('blocked_id', '=', creatorId).execute();
  }

  async function listBlocks(userId: string, q: In<typeof NetworkListQuery>) {
    const me = await meOf(db, userId);
    let s = db
      .selectFrom('blocks')
      .innerJoin('creators as c', 'c.id', 'blocks.blocked_id')
      .select(['c.id', 'c.slug', 'c.display_name', 'blocks.created_at'])
      .where('blocks.blocker_id', '=', me.id);
    if (q.cursor) {
      const [at, cid] = decodeCursor(q.cursor, ['timestamp', 'uuid']);
      s = s.where(sql<boolean>`(blocks.created_at, blocks.blocked_id) < (${at}::timestamptz, ${cid}::uuid)`);
    }
    const rows = await s
      .orderBy('blocks.created_at', 'desc')
      .orderBy('blocks.blocked_id', 'desc')
      .limit(q.limit + 1)
      .execute();
    const res = page(rows, q.limit, (r) => [r.created_at.toISOString(), r.id]);
    return {
      items: res.items.map((r) => ({
        person: { id: r.id, slug: r.slug, displayName: r.display_name },
        blockedAt: r.created_at.toISOString(),
      })),
      nextCursor: res.nextCursor,
    };
  }

  // ---- collaboration requests -----------------------------------------------------------------------------------

  type CreqRow = {
    id: string;
    requester_id: string;
    recipient_id: string;
    kind: string;
    idea: string;
    timing: string;
    budget: string;
    status: CollabRequestStatusCode;
    responded_at: Date | null;
    created_at: Date;
  };
  const creqCols = [
    'id',
    'requester_id',
    'recipient_id',
    'kind',
    'idea',
    'timing',
    'budget',
    'status',
    'responded_at',
    'created_at',
  ] as const;
  const creqOther = (r: CreqRow, me: string) => (r.requester_id === me ? r.recipient_id : r.requester_id);

  async function creqDtos(q: Q, rows: CreqRow[], me: string) {
    const ppl = await people(
      q,
      rows.map((r) => creqOther(r, me))
    );
    const tracked = rows.length
      ? await q
          .selectFrom('collaborations')
          .select(['id', 'collab_request_id'])
          .where('creator_id', '=', me)
          .where(
            'collab_request_id',
            'in',
            rows.map((r) => r.id)
          )
          .execute()
      : [];
    return rows.flatMap((r) => {
      const p = ppl.get(creqOther(r, me));
      if (!p) return [];
      return [
        {
          id: r.id,
          direction: r.requester_id === me ? ('OUTGOING' as const) : ('INCOMING' as const),
          person: p,
          kind: r.kind as CollabRequestKind,
          kindLabel: COLLAB_REQUEST_KIND_LABELS[r.kind as CollabRequestKind],
          idea: r.idea,
          timing: r.timing,
          budget: r.budget as CollabBudget,
          budgetLabel: COLLAB_BUDGET_LABELS[r.budget as CollabBudget],
          status: r.status,
          statusLabel: COLLAB_REQUEST_STATUS_LABELS[r.status],
          createdAt: r.created_at.toISOString(),
          respondedAt: iso(r.responded_at),
          collaborationId: tracked.find((x) => x.collab_request_id === r.id)?.id ?? null,
          footer: COLLAB_REQUEST_FOOTER,
        },
      ];
    });
  }
  const creqDto = async (q: Q, r: CreqRow, me: string) => {
    const [x] = await creqDtos(q, [r], me);
    if (!x) throw new AppError('NOT_FOUND');
    return x;
  };

  async function sendCollabRequest(userId: string, b: In<typeof CollabRequestCreateRequest>) {
    await flags?.require('collab_requests');
    return tx(async (trx) => {
      const me = await meOf(trx, userId, true);
      requirePublished(me);
      const t = await targetOf(trx, b, true);
      await assertAllowed(trx, me.id, t.id, 'allowCollabRequests', t.visibility);
      const pending = (await trx
        .selectFrom('collab_requests')
        .select(creqCols)
        .where('requester_id', '=', me.id)
        .where('recipient_id', '=', t.id)
        .where('status', '=', 'PENDING')
        .executeTakeFirst()) as CreqRow | undefined;
      if (pending) return { created: false, dto: await creqDto(trx, pending, me.id) };
      const s = await settings(trx);
      await dailyLimit(trx, 'collab_requests', me.id, s.collab_requests_per_day);
      const row = (await trx
        .insertInto('collab_requests')
        .values({
          requester_id: me.id,
          recipient_id: t.id,
          kind: b.kind,
          idea: b.idea,
          timing: b.timing ?? COLLAB_TIMING_DEFAULT,
          budget: b.budget,
        })
        .returning(creqCols)
        .executeTakeFirstOrThrow()) as CreqRow;
      await syncTasks(trx, t.id);
      await notifyRecipient(trx, me.id, t.id, {
        title: (name) => `${name} sent you a collaboration request`,
        body: b.idea,
        link: `/app/requests?id=${row.id}`,
        dedupeKey: `collab_request:${row.id}`,
      });
      return { created: true, dto: await creqDto(trx, row, me.id) };
    });
  }

  async function lockCreq(trx: Trx, me: string, id: string) {
    const row = (await trx
      .selectFrom('collab_requests')
      .select(creqCols)
      .where('id', '=', id)
      .where((w) => w.or([w('requester_id', '=', me), w('recipient_id', '=', me)]))
      .forUpdate()
      .executeTakeFirst()) as CreqRow | undefined;
    if (!row) throw new AppError('NOT_FOUND');
    return row;
  }

  /** Creates the caller's collaboration for an accepted request, once (Q24, WS trackCreq). */
  async function trackIn(trx: Trx, me: string, row: CreqRow) {
    const existing = await trx
      .selectFrom('collaborations')
      .select('id')
      .where('creator_id', '=', me)
      .where('collab_request_id', '=', row.id)
      .executeTakeFirst();
    if (existing) return existing.id;
    const tz = await trx
      .selectFrom('creators')
      .innerJoin('users', 'users.id', 'creators.user_id')
      .select('users.timezone')
      .where('creators.id', '=', me)
      .executeTakeFirstOrThrow();
    const today = dateIn(tz.timezone);
    const partner = await trx
      .selectFrom('creators')
      .select('display_name')
      .where('id', '=', creqOther(row, me))
      .executeTakeFirstOrThrow();
    const v = trackedCollaboration({
      kind: row.kind as CollabRequestKind,
      partnerName: partner.display_name,
      idea: row.idea,
      today,
      addDays,
    });
    const collab = await trx
      .insertInto('collaborations')
      .values({
        creator_id: me,
        partner_creator_id: creqOther(row, me),
        collab_request_id: row.id,
        title: v.title,
        brief: v.brief,
        agreed_fee_paise: v.agreedFeePaise,
        default_revision_limit: v.deliverable.revisionLimit,
        advance_pct: v.advancePct,
        pay_within_days: v.payWithinDays,
        start_on: today,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await trx
      .insertInto('deliverables')
      .values({
        collaboration_id: collab.id,
        creator_id: me,
        title: v.deliverable.title,
        quantity: v.deliverable.quantity,
        due_on: v.deliverable.dueOn,
        revision_limit: v.deliverable.revisionLimit,
      })
      .execute();
    return collab.id;
  }

  async function actOnCollabRequest(
    userId: string,
    id: string,
    action: Exclude<CollabRequestAction, 'EXPIRE'>,
    track = false
  ) {
    return tx(async (trx) => {
      const me = await meOf(trx, userId);
      const row = await lockCreq(trx, me.id, id);
      const side: Side = row.requester_id === me.id ? 'REQUESTER' : 'RECIPIENT';
      const to = collabRequestAfter(row.status, action, side);
      if (!to) throw new AppError('INVALID_TRANSITION');
      const now = new Date();
      const updated = (await trx
        .updateTable('collab_requests')
        .set(action === 'WITHDRAW' ? { status: to } : { status: to, responded_at: now })
        .where('id', '=', id)
        .returning(creqCols)
        .executeTakeFirstOrThrow()) as CreqRow;
      if (action === 'ACCEPT') {
        // Accepting a collaboration request also connects the two creators (Q24).
        const pair = await activePair(trx, row.requester_id, row.recipient_id);
        if (!pair)
          await trx
            .insertInto('connections')
            .values({
              requester_id: row.requester_id,
              addressee_id: row.recipient_id,
              status: 'ACCEPTED',
              responded_at: now,
            })
            .execute();
        else if (pair.status === 'PENDING')
          await trx
            .updateTable('connections')
            .set({ status: 'ACCEPTED', responded_at: now })
            .where('id', '=', pair.id)
            .execute();
        if (track) await trackIn(trx, me.id, updated);
        await syncTasks(trx, row.requester_id);
      }
      await syncTasks(trx, row.recipient_id);
      return creqDto(trx, updated, me.id);
    });
  }

  async function track(userId: string, id: string) {
    return tx(async (trx) => {
      const me = await meOf(trx, userId);
      const row = await lockCreq(trx, me.id, id);
      if (row.status !== 'ACCEPTED') throw new AppError('INVALID_TRANSITION');
      await trackIn(trx, me.id, row);
      await syncTasks(trx, me.id);
      return creqDto(trx, row, me.id);
    });
  }

  async function listCollabRequests(userId: string, q: In<typeof CollabRequestListQuery>) {
    const me = await meOf(db, userId);
    let s = db
      .selectFrom('collab_requests')
      .select(creqCols)
      .where(q.direction === 'incoming' ? 'recipient_id' : 'requester_id', '=', me.id);
    if (q.status === 'pending') s = s.where('status', '=', 'PENDING');
    if (q.cursor) {
      const [at, cid] = decodeCursor(q.cursor, ['timestamp', 'uuid']);
      s = s.where(sql<boolean>`(created_at, id) < (${at}::timestamptz, ${cid}::uuid)`);
    }
    const rows = (await s
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .limit(q.limit + 1)
      .execute()) as CreqRow[];
    const res = page(rows, q.limit, (r) => [r.created_at.toISOString(), r.id]);
    return { items: await creqDtos(db, res.items, me.id), nextCursor: res.nextCursor };
  }

  async function getCollabRequest(userId: string, id: string) {
    const me = await meOf(db, userId);
    const row = (await db
      .selectFrom('collab_requests')
      .select(creqCols)
      .where('id', '=', id)
      .where((w) => w.or([w('requester_id', '=', me.id), w('recipient_id', '=', me.id)]))
      .executeTakeFirst()) as CreqRow | undefined;
    if (!row) throw new AppError('NOT_FOUND');
    return creqDto(db, row, me.id);
  }

  /** Job: pending collaboration requests older than the configured expiry become EXPIRED. */
  async function expireRequests(now: Date = new Date()) {
    return tx(async (trx) => {
      const s = await settings(trx);
      const rows = await trx
        .updateTable('collab_requests')
        .set({ status: 'EXPIRED' })
        .where('status', '=', 'PENDING')
        .where('created_at', '<', new Date(now.getTime() - s.collab_request_expiry_days * DAY_MS))
        .returning('recipient_id')
        .execute();
      for (const id of new Set(rows.map((r) => r.recipient_id))) await syncTasks(trx, id);
      return rows.length;
    });
  }

  // ---- reports (Q21) --------------------------------------------------------------------------------------------

  async function report(
    b: In<typeof PublicReportRequest>,
    viewer: { userId: string } | null,
    meta: Meta,
    ipSubject: string
  ) {
    await d.limiter.hit(LIMITS.reportIp, ipSubject);
    if (viewer) await d.limiter.hit(LIMITS.reportUser, viewer.userId);
    // Visitors pass the Turnstile check; signed-in creators are accountable and skip it.
    else await d.captcha.verify(b.turnstileToken);
    return tx(async (trx) => {
      let targetId: string;
      if (b.target.type === 'CREATOR') {
        targetId = (await targetOf(trx, { slug: b.target.slug }, true)).id;
      } else {
        // Requests are reported by the creator who received them; anyone else gets a 404.
        if (!viewer) throw new AppError('NOT_FOUND');
        const me = await meOf(trx, viewer.userId);
        const id = b.target.id;
        if (b.target.type === 'CONNECTION_REQUEST') {
          const r = await trx
            .selectFrom('connections')
            .select(['id', 'status'])
            .where('id', '=', id)
            .where('addressee_id', '=', me.id)
            .forUpdate()
            .executeTakeFirst();
          if (!r) throw new AppError('NOT_FOUND');
          if (r.status === 'PENDING')
            await trx
              .updateTable('connections')
              .set({ status: 'DECLINED', responded_at: new Date() })
              .where('id', '=', id)
              .execute();
        } else {
          const r = await trx
            .selectFrom('collab_requests')
            .select(['id', 'status'])
            .where('id', '=', id)
            .where('recipient_id', '=', me.id)
            .forUpdate()
            .executeTakeFirst();
          if (!r) throw new AppError('NOT_FOUND');
          if (r.status === 'PENDING')
            await trx
              .updateTable('collab_requests')
              .set({ status: 'DECLINED', responded_at: new Date() })
              .where('id', '=', id)
              .execute();
        }
        await syncTasks(trx, me.id);
        targetId = id;
      }
      if (!viewer && !b.email && !meta.ipHash) throw fieldError('email', 'Add your email so the team can follow up.');
      await trx
        .insertInto('reports')
        .values({
          reporter_user_id: viewer?.userId ?? null,
          reporter_email: b.email ?? null,
          reporter_ip_hash: meta.ipHash,
          target_type: b.target.type,
          target_id: targetId,
          reason: b.reason,
          details: b.details ?? null,
        })
        .execute();
      return { received: true as const, message: 'Thank you. The Grovyn team will look at this report.' };
    });
  }

  // ---- featured placements (Q33) --------------------------------------------------------------------------------

  type FeatRow = {
    id: string;
    creator_id: string;
    placement: 'DIRECTORY';
    reason: string;
    starts_on: string;
    ends_on: string | null;
    created_at: Date;
    ended_at: Date | null;
    end_reason: string | null;
  };
  const featCols = [
    'id',
    'creator_id',
    'placement',
    'reason',
    'starts_on',
    'ends_on',
    'created_at',
    'ended_at',
    'end_reason',
  ] as const;
  const featDto = (r: FeatRow) => ({
    id: r.id,
    creatorId: r.creator_id,
    placement: r.placement,
    reason: r.reason,
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    active: featuredActive({ startsOn: r.starts_on, endsOn: r.ends_on, endedAt: r.ended_at }, dateIn(TZ)),
    createdAt: r.created_at.toISOString(),
    endedAt: iso(r.ended_at),
    endReason: r.end_reason,
  });

  async function listFeatured(creatorId: string) {
    const c = await db.selectFrom('creators').select('id').where('id', '=', creatorId).executeTakeFirst();
    if (!c) throw new AppError('NOT_FOUND');
    const rows = (await db
      .selectFrom('featured_creators')
      .select(featCols)
      .where('creator_id', '=', creatorId)
      .orderBy('created_at', 'desc')
      .execute()) as FeatRow[];
    return { items: rows.map(featDto) };
  }

  async function feature(creatorId: string, b: In<typeof FeaturedCreateRequest>, staff: StaffAuth, meta: Meta) {
    return tx(async (trx) => {
      const c = await trx
        .selectFrom('creators')
        .select(['id', 'profile_status'])
        .where('id', '=', creatorId)
        .forUpdate()
        .executeTakeFirst();
      if (!c) throw new AppError('NOT_FOUND');
      // Only a public profile can be featured, and only one placement is open at a time.
      if (c.profile_status !== 'PUBLISHED') throw new AppError('INVALID_TRANSITION');
      const open = await trx
        .selectFrom('featured_creators')
        .select('id')
        .where('creator_id', '=', creatorId)
        .where('ended_at', 'is', null)
        .executeTakeFirst();
      if (open) throw new AppError('INVALID_TRANSITION');
      const startsOn = b.startsOn ?? dateIn(TZ);
      if (b.endsOn && b.endsOn < startsOn)
        throw fieldError('endsOn', 'The end date must be on or after the start date.');
      const row = (await trx
        .insertInto('featured_creators')
        .values({
          creator_id: creatorId,
          reason: b.reason,
          starts_on: startsOn,
          ends_on: b.endsOn ?? null,
          created_by: staff.userId,
        })
        .returning(featCols)
        .executeTakeFirstOrThrow()) as FeatRow;
      await audit(trx, {
        actorType: 'STAFF',
        actorUserId: staff.userId,
        category: 'PROFILES',
        action: 'creator.feature',
        subjectType: 'creator',
        subjectId: creatorId,
        details: { featuredId: row.id, reason: b.reason, startsOn, endsOn: b.endsOn ?? null },
        ...meta,
      });
      return featDto(row);
    });
  }

  async function unfeature(creatorId: string, b: In<typeof FeaturedEndRequest>, staff: StaffAuth, meta: Meta) {
    return tx(async (trx) => {
      const row = (await trx
        .updateTable('featured_creators')
        .set({ ended_at: new Date(), ended_by: staff.userId, end_reason: b.reason })
        .where('creator_id', '=', creatorId)
        .where('ended_at', 'is', null)
        .returning(featCols)
        .executeTakeFirst()) as FeatRow | undefined;
      if (!row) throw new AppError('NOT_FOUND');
      await audit(trx, {
        actorType: 'STAFF',
        actorUserId: staff.userId,
        category: 'PROFILES',
        action: 'creator.unfeature',
        subjectType: 'creator',
        subjectId: creatorId,
        details: { featuredId: row.id, reason: b.reason },
        ...meta,
      });
      return featDto(row);
    });
  }

  /** The signed-in creator's id (discover filters on it). */
  const creatorIdOf = async (userId: string) => (await meOf(db, userId)).id;

  return {
    creatorIdOf,
    sendConnection,
    actOnConnection,
    listConnections,
    listConnectionRequests,
    save,
    unsave,
    listSaved,
    block,
    unblock,
    listBlocks,
    sendCollabRequest,
    actOnCollabRequest,
    track,
    listCollabRequests,
    getCollabRequest,
    expireRequests,
    report,
    listFeatured,
    feature,
    unfeature,
  };
}
export type NetworkService = ReturnType<typeof createNetworkService>;

export function networkExpireHandler(s: Pick<NetworkService, 'expireRequests'>) {
  return async () => {
    await s.expireRequests();
  };
}
