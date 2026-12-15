import {
  ID_CHECK_LABELS,
  PRIVACY_KIND_LABELS,
  PRIVACY_STATUS_LABELS,
  hasPermission,
  privacyMove,
  type AdminPrivacyListQuery,
  type AdminPrivacyPatch,
  type IdCheck,
  type PrivacyKind,
  type PrivacyStatus,
} from '@grovyn/contracts';
import { sql, type Transaction } from 'kysely';
import type { z } from 'zod';
import type { Database, DbPrivacyKind } from '../../db/schema';
import type { Db } from '../../db/pool';
import type { ServiceDeps } from '../../deps';
import { audit } from '../../lib/audit';
import { maskEmail, randomToken } from '../../lib/crypto';
import { DEFAULT_TIMEZONE, addDays, dateIn } from '../../lib/dates';
import { AppError, fieldError } from '../../lib/errors';
import { enqueue, type JobHandler } from '../../jobs/runner';
import { decodeCursor, page } from '../../lib/pagination';
import { LIMITS } from '../../lib/rate-limit';
import type { StaffAuth } from '../../lib/routes';
import type { ObjectStorage } from '../../lib/storage';
import { zip } from '../../lib/zip';
import { verifyPassword } from '../auth/passwords';
import { queueEmail } from '../email/queue';
import { MEDIA_DELETE_JOB } from '../media/service';
import { buildExport } from './export';

// Privacy requests (BUILD_SPEC §9 "Privacy", admin Privacy requests, ADR-017; DPDP-aware, not legal advice).
// - Export: the worker builds a JSON + CSV zip, stores it privately, and emails the creator to sign in and download
//   it. The file is deleted after `export_link_days`.
// - Deletion: needs the password. The account is hidden at once (users.status DELETION_PENDING: public pages and the
//   directory only show ACTIVE accounts) and can still sign in to cancel. After `deletion_grace_days` the worker
//   deletes the creator's data and anonymises the account row, unless staff put the request on hold.
// - Correction: staff handle it and record what they did.

type Trx = Transaction<Database>;
type Meta = { ipHash: Buffer | null; requestId: string };
export const PRIVACY_EXPORT_JOB = 'privacy.export';
export const PRIVACY_PROCESS_JOB = 'privacy.process';
const MAX_EXPORT_BYTES = 500 * 1024 * 1024;
const DAY_MS = 86_400_000;

const reqCols = [
  'id',
  'reference',
  'user_id',
  'email_masked',
  'kind',
  'status',
  'id_check',
  'details',
  'owner_user_id',
  'hold_reason',
  'resolution',
  'due_by',
  'scheduled_for',
  'artifact_key',
  'artifact_bytes',
  'artifact_expires_at',
  'completed_at',
  'version',
  'created_at',
] as const;
interface ReqRow {
  id: string;
  reference: string;
  user_id: string | null;
  email_masked: string;
  kind: DbPrivacyKind;
  status: PrivacyStatus;
  id_check: IdCheck;
  details: string | null;
  owner_user_id: string | null;
  hold_reason: string | null;
  resolution: string | null;
  due_by: string;
  scheduled_for: Date | null;
  artifact_key: string | null;
  artifact_bytes: number | null;
  artifact_expires_at: Date | null;
  completed_at: Date | null;
  version: number;
  created_at: Date;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const fmtDate = (d: Date) =>
  new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: DEFAULT_TIMEZONE,
  }).format(d);
export const deletedEmailOf = (userId: string) => `deleted+${userId}@deleted.invalid`;

function creatorDto(r: ReqRow, now = new Date()) {
  const live = !!r.artifact_key && !!r.artifact_expires_at && r.artifact_expires_at > now;
  return {
    id: r.id,
    reference: r.reference,
    kind: r.kind,
    kindLabel: PRIVACY_KIND_LABELS[r.kind],
    status: r.status,
    statusLabel: PRIVACY_STATUS_LABELS[r.status],
    details: r.details,
    createdAt: r.created_at.toISOString(),
    scheduledFor: iso(r.scheduled_for),
    completedAt: iso(r.completed_at),
    download: live ? { bytes: r.artifact_bytes ?? 0, expiresAt: (r.artifact_expires_at as Date).toISOString() } : null,
  };
}

type AdminRow = ReqRow & { owner_name: string | null };
function adminDto(r: AdminRow) {
  return {
    id: r.id,
    reference: r.reference,
    kind: r.kind,
    kindLabel: PRIVACY_KIND_LABELS[r.kind],
    from: r.email_masked,
    receivedAt: r.created_at.toISOString(),
    idCheck: r.id_check,
    idCheckLabel: ID_CHECK_LABELS[r.id_check],
    owner: r.owner_user_id ? { id: r.owner_user_id, name: r.owner_name ?? 'Former staff' } : null,
    internalTarget: r.due_by,
    status: r.status,
    statusLabel: PRIVACY_STATUS_LABELS[r.status],
    details: r.details,
    holdReason: r.hold_reason,
    resolution: r.resolution,
    scheduledFor: iso(r.scheduled_for),
    completedAt: iso(r.completed_at),
    version: r.version,
  };
}

const settingsOf = (q: Db | Trx) =>
  q
    .selectFrom('platform_settings')
    .select(['deletion_grace_days', 'export_link_days', 'privacy_target_days'])
    .executeTakeFirstOrThrow();

export function createPrivacyService(d: ServiceDeps, storage: ObjectStorage | null) {
  const { db } = d;

  const record = (
    trx: Trx | Db,
    userId: string,
    action: string,
    r: ReqRow,
    meta: Meta | null,
    details: Record<string, unknown> = {}
  ) =>
    audit(trx, {
      actorType: meta ? 'CREATOR' : 'SYSTEM',
      actorUserId: meta ? userId : null,
      category: 'PRIVACY',
      action,
      subjectType: 'privacy_request',
      subjectId: r.id,
      details: { reference: r.reference, ...details },
      ipHash: meta?.ipHash ?? null,
      requestId: meta?.requestId ?? null,
    });

  /** Inserts a request; a second open request of the same kind is 409 REQUEST_OPEN. */
  async function insert(
    trx: Trx,
    userId: string,
    kind: PrivacyKind,
    extra: { details?: string | null; scheduledFor?: Date | null }
  ): Promise<ReqRow> {
    const u = await trx
      .selectFrom('users')
      .select('email')
      .where('id', '=', userId)
      .forUpdate()
      .executeTakeFirstOrThrow();
    const s = await settingsOf(trx);
    const open = await trx
      .selectFrom('privacy_requests')
      .select('id')
      .where('user_id', '=', userId)
      .where('kind', '=', kind)
      .where('status', 'in', ['OPEN', 'IN_PROGRESS', 'ON_HOLD'])
      .executeTakeFirst();
    if (open) throw new AppError('REQUEST_OPEN', { details: { requestId: open.id } });
    return (await trx
      .insertInto('privacy_requests')
      .values({
        user_id: userId,
        email_masked: maskEmail(u.email),
        kind,
        id_check: 'SIGNED_IN',
        details: extra.details ?? null,
        scheduled_for: extra.scheduledFor ?? null,
        due_by: addDays(dateIn(DEFAULT_TIMEZONE), s.privacy_target_days),
      })
      .returning(reqCols)
      .executeTakeFirstOrThrow()) as ReqRow;
  }

  /** Deletes the creator's data and anonymises the account (the worker, after the grace period). */
  async function executeDeletion(trx: Trx, r: ReqRow): Promise<void> {
    const userId = r.user_id as string;
    const u = await trx
      .selectFrom('users')
      .select(['id', 'email'])
      .where('id', '=', userId)
      .forUpdate()
      .executeTakeFirstOrThrow();
    const c = await trx.selectFrom('creators').select('id').where('user_id', '=', userId).executeTakeFirst();
    if (c) {
      const media = await trx
        .selectFrom('media_assets')
        .select(['storage_key', 'variants'])
        .where('owner_creator_id', '=', c.id)
        .execute();
      const keys = media.flatMap((m) => [
        m.storage_key,
        ...Object.values((m.variants ?? {}) as Record<string, { key?: string }>).flatMap((v) => (v.key ? [v.key] : [])),
      ]);
      // Rows behind RESTRICT keys go first; then the creator row cascades to everything else it owns.
      await trx.deleteFrom('payments').where('creator_id', '=', c.id).execute();
      await trx.deleteFrom('reminders').where('creator_id', '=', c.id).execute();
      await trx.deleteFrom('invoices').where('creator_id', '=', c.id).execute();
      await trx.deleteFrom('collaborations').where('creator_id', '=', c.id).execute();
      await trx.deleteFrom('deals').where('creator_id', '=', c.id).execute();
      await trx.deleteFrom('brands').where('creator_id', '=', c.id).execute();
      await trx.deleteFrom('creators').where('id', '=', c.id).execute();
      if (keys.length) await enqueue(trx, { type: MEDIA_DELETE_JOB, payload: { keys }, maxAttempts: 8 });
    }
    const deleted = deletedEmailOf(userId);
    await trx
      .updateTable('applications')
      .set({
        email: deleted,
        full_name: 'Deleted account',
        phone_encrypted: null,
        instagram: null,
        // The row must keep a link (CHECK instagram OR other_link); this marks it as removed.
        other_link: 'deleted',
        intro: null,
        city: null,
        info_response: JSON.stringify(null),
        ip_hash: null,
      })
      .where('user_id', '=', userId)
      .execute();
    for (const t of [
      'sessions',
      'auth_tokens',
      'notifications',
      'notification_preferences',
      'feedback',
      'feature_interest',
    ] as const)
      await trx.deleteFrom(t).where('user_id', '=', userId).execute();
    await trx
      .updateTable('users')
      .set({
        email: deleted,
        password_hash: null,
        email_verified_at: null,
        status: 'DELETED',
        version: sql`version + 1`,
      })
      .where('id', '=', userId)
      .execute();
    await trx
      .updateTable('privacy_requests')
      .set({
        status: 'COMPLETED',
        completed_at: new Date(),
        resolution: 'Account and data deleted.',
        version: sql`version + 1`,
      })
      .where('id', '=', r.id)
      .execute();
    await record(trx, userId, 'privacy.account_deleted', r, null, { hadProfile: !!c });
    await queueEmail(trx, d.email, {
      template: 'privacy_deletion_done',
      to: u.email,
      vars: { reference: r.reference },
      related: { type: 'privacy_request', id: r.id },
    });
  }

  const adminQuery = () =>
    db
      .selectFrom('privacy_requests as p')
      .leftJoin('staff_members as s', 's.user_id', 'p.owner_user_id')
      .selectAll('p')
      .select(['s.name as owner_name', sql<string>`p.created_at::text`.as('k')]);
  async function adminGet(id: string) {
    const r = await adminQuery().where('p.id', '=', id).executeTakeFirst();
    if (!r) throw new AppError('NOT_FOUND');
    return adminDto(r as unknown as AdminRow);
  }

  return {
    // ---- creator ----
    async list(userId: string) {
      const rows = (await db
        .selectFrom('privacy_requests')
        .select(reqCols)
        .where('user_id', '=', userId)
        .orderBy('created_at', 'desc')
        .limit(50)
        .execute()) as ReqRow[];
      return { items: rows.map((r) => creatorDto(r)) };
    },

    async requestExport(userId: string, meta: Meta) {
      await d.limiter.hit(LIMITS.exportUser, userId);
      return db.transaction().execute(async (trx) => {
        const r = await insert(trx, userId, 'EXPORT', {});
        await enqueue(trx, { type: PRIVACY_EXPORT_JOB, payload: { requestId: r.id }, maxAttempts: 5 });
        await record(trx, userId, 'privacy.export_requested', r, meta);
        return creatorDto(r);
      });
    },

    async requestDeletion(userId: string, password: string, meta: Meta) {
      const u = await db
        .selectFrom('users')
        .select(['email', 'password_hash'])
        .where('id', '=', userId)
        .executeTakeFirstOrThrow();
      if (!(await verifyPassword(u.password_hash, password)))
        throw fieldError('password', 'That password is not right.');
      return db.transaction().execute(async (trx) => {
        const s = await settingsOf(trx);
        const scheduledFor = new Date(Date.now() + s.deletion_grace_days * DAY_MS);
        const r = await insert(trx, userId, 'DELETE', { scheduledFor });
        await trx
          .updateTable('users')
          .set({ status: 'DELETION_PENDING', version: sql`version + 1` })
          .where('id', '=', userId)
          .where('status', '=', 'ACTIVE')
          .execute();
        await record(trx, userId, 'privacy.deletion_requested', r, meta, { scheduledFor: scheduledFor.toISOString() });
        await queueEmail(trx, d.email, {
          template: 'privacy_deletion_scheduled',
          to: u.email,
          vars: {
            reference: r.reference,
            deleteOn: fmtDate(scheduledFor),
            cancelUrl: new URL('/app/settings?tab=data', d.appOrigin).toString(),
          },
          related: { type: 'privacy_request', id: r.id },
        });
        return creatorDto(r);
      });
    },

    async requestCorrection(userId: string, details: string, meta: Meta) {
      return db.transaction().execute(async (trx) => {
        const r = await insert(trx, userId, 'CORRECTION', { details });
        await record(trx, userId, 'privacy.correction_requested', r, meta);
        return creatorDto(r);
      });
    },

    /** Cancel a deletion request before it runs: the account is active and visible again. */
    async cancel(userId: string, id: string, meta: Meta) {
      return db.transaction().execute(async (trx) => {
        const r = (await trx
          .selectFrom('privacy_requests')
          .select(reqCols)
          .where('id', '=', id)
          .where('user_id', '=', userId)
          .forUpdate()
          .executeTakeFirst()) as ReqRow | undefined;
        if (!r) throw new AppError('NOT_FOUND');
        if (!privacyMove(r.kind, r.status, 'CANCELLED', 'CREATOR')) throw new AppError('INVALID_TRANSITION');
        const next = (await trx
          .updateTable('privacy_requests')
          .set({ status: 'CANCELLED', hold_reason: null, version: sql`version + 1` })
          .where('id', '=', id)
          .returning(reqCols)
          .executeTakeFirstOrThrow()) as ReqRow;
        await trx
          .updateTable('users')
          .set({ status: 'ACTIVE', version: sql`version + 1` })
          .where('id', '=', userId)
          .where('status', '=', 'DELETION_PENDING')
          .execute();
        await record(trx, userId, 'privacy.deletion_cancelled', r, meta);
        return creatorDto(next);
      });
    },

    /** The export zip, to the signed-in creator only, while it lasts. */
    async download(userId: string, id: string, meta: Meta) {
      const r = (await db
        .selectFrom('privacy_requests')
        .select(reqCols)
        .where('id', '=', id)
        .where('user_id', '=', userId)
        .executeTakeFirst()) as ReqRow | undefined;
      if (!r || r.kind !== 'EXPORT' || r.status !== 'COMPLETED') throw new AppError('NOT_FOUND');
      if (!r.artifact_key || !r.artifact_expires_at || r.artifact_expires_at <= new Date())
        throw new AppError('EXPORT_EXPIRED');
      if (!storage) throw new AppError('STORAGE_UNAVAILABLE');
      const body = await storage.get(r.artifact_key, MAX_EXPORT_BYTES);
      if (!body) throw new AppError('EXPORT_EXPIRED');
      await audit(db, {
        actorType: 'CREATOR',
        actorUserId: userId,
        category: 'EXPORTS',
        action: 'privacy.export_download',
        subjectType: 'privacy_request',
        subjectId: r.id,
        details: { reference: r.reference, bytes: body.length },
        ipHash: meta.ipHash,
        requestId: meta.requestId,
      });
      return { body, filename: `grovyn-export-${r.reference}.zip` };
    },

    // ---- worker ----

    /** Builds and stores the export for one request. Idempotent: a finished request is left alone. */
    async runExport(requestId: string, now: Date = new Date()) {
      if (!storage) throw new Error('object storage is not configured');
      const r = (await db
        .selectFrom('privacy_requests')
        .select(reqCols)
        .where('id', '=', requestId)
        .executeTakeFirst()) as ReqRow | undefined;
      if (!r || r.kind !== 'EXPORT' || (r.status !== 'OPEN' && r.status !== 'IN_PROGRESS') || !r.user_id) return;
      const userId = r.user_id;
      await db.updateTable('privacy_requests').set({ status: 'IN_PROGRESS' }).where('id', '=', r.id).execute();
      const creator = await db.selectFrom('creators').select('id').where('user_id', '=', userId).executeTakeFirst();
      const entries = await buildExport(
        db,
        d.ring,
        { userId, creatorId: creator?.id ?? null, reference: r.reference },
        now
      );
      const file = zip(entries, now);
      const key = `exports/${r.id}/${randomToken(16)}.zip`;
      await storage.put(key, file, 'application/zip');
      await db.transaction().execute(async (trx) => {
        const s = await settingsOf(trx);
        const expires = new Date(now.getTime() + s.export_link_days * DAY_MS);
        const done = await trx
          .updateTable('privacy_requests')
          .set({
            status: 'COMPLETED',
            completed_at: now,
            artifact_key: key,
            artifact_bytes: file.length,
            artifact_expires_at: expires,
            resolution: 'Export built by the worker.',
            version: sql`version + 1`,
          })
          .where('id', '=', r.id)
          .where('status', '=', 'IN_PROGRESS')
          .returning('id')
          .executeTakeFirst();
        if (!done) return;
        const u = await trx.selectFrom('users').select('email').where('id', '=', userId).executeTakeFirstOrThrow();
        await record(trx, userId, 'privacy.export_ready', r, null, { bytes: file.length, files: entries.length });
        await queueEmail(trx, d.email, {
          template: 'privacy_export_ready',
          to: u.email,
          vars: {
            reference: r.reference,
            downloadUrl: new URL('/app/settings?tab=data', d.appOrigin).toString(),
            expiresOn: fmtDate(expires),
          },
          related: { type: 'privacy_request', id: r.id },
        });
      });
    },

    /** Hourly: deletions whose grace period ended (and are not on hold), and export files past their date. */
    async processDue(now: Date = new Date()): Promise<{ deleted: number; exportsRemoved: number }> {
      let deleted = 0;
      for (;;) {
        const did = await db.transaction().execute(async (trx) => {
          const r = (await trx
            .selectFrom('privacy_requests')
            .select(reqCols)
            .where('kind', '=', 'DELETE')
            .where('status', '=', 'OPEN')
            .where('scheduled_for', '<=', now)
            .orderBy('scheduled_for')
            .limit(1)
            .forUpdate()
            .skipLocked()
            .executeTakeFirst()) as ReqRow | undefined;
          if (!r) return false;
          await executeDeletion(trx, r);
          return true;
        });
        if (!did) break;
        deleted++;
      }
      const old = await db
        .selectFrom('privacy_requests')
        .select(['id', 'artifact_key'])
        .where('artifact_key', 'is not', null)
        .where('artifact_expires_at', '<=', now)
        .limit(200)
        .execute();
      for (const o of old) {
        if (storage && o.artifact_key) await storage.delete(o.artifact_key);
        await db.updateTable('privacy_requests').set({ artifact_key: null }).where('id', '=', o.id).execute();
      }
      return { deleted, exportsRemoved: old.length };
    },

    // ---- admin ----
    async adminList(q: z.infer<typeof AdminPrivacyListQuery>) {
      let query = adminQuery();
      if (q.filter === 'open') query = query.where('p.status', 'in', ['OPEN', 'IN_PROGRESS', 'ON_HOLD']);
      if (q.filter === 'closed') query = query.where('p.status', 'in', ['COMPLETED', 'CANCELLED']);
      if (q.cursor) {
        const [k, id] = decodeCursor(q.cursor, ['timestamp', 'uuid']);
        query = query.where(sql<boolean>`(p.created_at, p.id) < (${k}::timestamptz, ${id}::uuid)`);
      }
      const rows = await query
        .orderBy('p.created_at', 'desc')
        .orderBy('p.id', 'desc')
        .limit(q.limit + 1)
        .execute();
      const p = page(rows, q.limit, (r) => [r.k, r.id]);
      return { items: p.items.map((r) => adminDto(r as unknown as AdminRow)), nextCursor: p.nextCursor };
    },

    adminGet,

    async adminPatch(id: string, b: z.infer<typeof AdminPrivacyPatch>, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const r = (await trx
          .selectFrom('privacy_requests')
          .select(reqCols)
          .where('id', '=', id)
          .forUpdate()
          .executeTakeFirst()) as ReqRow | undefined;
        if (!r) throw new AppError('NOT_FOUND');
        if (r.version !== b.version) throw new AppError('VERSION_CONFLICT', { details: { currentVersion: r.version } });
        const set: {
          id_check?: IdCheck;
          owner_user_id?: string | null;
          resolution?: string;
          completed_at?: Date;
          status?: PrivacyStatus;
          hold_reason?: string | null;
        } = {};
        const changes: Record<string, unknown> = {};
        if (b.idCheck && b.idCheck !== r.id_check) {
          set.id_check = b.idCheck;
          changes.idCheck = b.idCheck;
        }
        if (b.ownerId !== undefined && b.ownerId !== r.owner_user_id) {
          if (b.ownerId) {
            const o = await trx
              .selectFrom('staff_members')
              .select(['roles', 'status'])
              .where('user_id', '=', b.ownerId)
              .executeTakeFirst();
            if (!o || o.status !== 'ACTIVE' || !hasPermission(o.roles as StaffAuth['roles'], 'privacy'))
              throw fieldError('ownerId', 'Choose a team member who handles privacy requests.');
          }
          set.owner_user_id = b.ownerId;
          changes.owner = b.ownerId;
        }
        if (b.resolution !== undefined) set.resolution = b.resolution;
        const to = b.status ?? r.status;
        if (to !== r.status) {
          if (!privacyMove(r.kind, r.status, to, 'STAFF')) throw new AppError('INVALID_TRANSITION');
          if (to === 'ON_HOLD' && !b.holdReason) throw fieldError('holdReason', 'Record why the request is on hold.');
          if (to === 'COMPLETED') {
            if ((b.idCheck ?? r.id_check) === 'PENDING')
              throw fieldError('idCheck', "Confirm the requester's identity before completing.");
            if (!(b.resolution ?? r.resolution)) throw fieldError('resolution', 'Record what was done.');
            set.completed_at = new Date();
          }
          set.status = to;
          set.hold_reason = to === 'ON_HOLD' ? (b.holdReason ?? null) : null;
          changes.status = { from: r.status, to, ...(to === 'ON_HOLD' ? { holdReason: b.holdReason } : {}) };
          // A deletion request staff cancel gives the account back.
          if (to === 'CANCELLED' && r.kind === 'DELETE' && r.user_id)
            await trx
              .updateTable('users')
              .set({ status: 'ACTIVE', version: sql`version + 1` })
              .where('id', '=', r.user_id)
              .where('status', '=', 'DELETION_PENDING')
              .execute();
          if (to === 'COMPLETED' && r.user_id) {
            const u = await trx.selectFrom('users').select('email').where('id', '=', r.user_id).executeTakeFirst();
            if (u)
              await queueEmail(trx, d.email, {
                template: 'privacy_request_completed',
                to: u.email,
                vars: {
                  reference: r.reference,
                  kindLabel: PRIVACY_KIND_LABELS[r.kind],
                  resolution: (b.resolution ?? r.resolution) as string,
                },
                related: { type: 'privacy_request', id: r.id },
              });
          }
        } else if (b.holdReason !== undefined) {
          if (r.status !== 'ON_HOLD')
            throw fieldError('holdReason', 'A hold reason is only recorded with the On hold status.');
          set.hold_reason = b.holdReason;
        }
        if (!Object.keys(set).length) return;
        await trx
          .updateTable('privacy_requests')
          .set({ ...set, version: sql`version + 1` })
          .where('id', '=', id)
          .execute();
        await audit(trx, {
          actorType: 'STAFF',
          actorUserId: staff.userId,
          category: 'PRIVACY',
          action: 'privacy.update',
          subjectType: 'privacy_request',
          subjectId: id,
          details: { reference: r.reference, ...changes },
          ipHash: meta.ipHash,
          requestId: meta.requestId,
        });
      });
      return adminGet(id);
    },
  };
}
export type PrivacyService = ReturnType<typeof createPrivacyService>;

export const privacyExportHandler =
  (s: Pick<PrivacyService, 'runExport'>): JobHandler =>
  async (payload) => {
    await s.runExport((payload as { requestId: string }).requestId);
  };
export const privacyProcessHandler =
  (s: Pick<PrivacyService, 'processDue'>): JobHandler =>
  async (_p, ctx) => {
    const r = await s.processDue();
    if (r.deleted || r.exportsRemoved) ctx.logger.info(r, 'privacy requests processed');
  };
