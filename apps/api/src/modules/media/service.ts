import { createHash, randomUUID } from 'node:crypto';
import { UPLOAD_MAX_BYTES, type UploadRequest } from '@grovyn/contracts';
import { sql } from 'kysely';
import sharp, { type OutputInfo } from 'sharp';
import type { z } from 'zod';
import type { Db } from '../../db/pool';
import type { MediaVariant } from '../../db/schema';
import type { ServiceDeps } from '../../deps';
import type { JobHandler } from '../../jobs/runner';
import { enqueue } from '../../jobs/runner';
import { AppError } from '../../lib/errors';
import { LIMITS } from '../../lib/rate-limit';
import { ObjectTooLargeError, type ObjectStorage } from '../../lib/storage';
import { ownerMedia, type MediaRow } from '../profiles/load';
import { creatorIdOf, touchPublic } from '../profiles/service';
import { MEDIA_VARIANTS, type MediaLinks } from './urls';

// Uploads (BUILD_SPEC §9): the browser PUTs straight to the private bucket with a presigned URL, then confirms.
// A worker job checks the real type from the file's first bytes, re-encodes to WebP variants (which drops EXIF and
// GPS), and deletes the original. Only variants are ever served, through the API (ADR-013).

export const MEDIA_PROCESS_JOB = 'media.process';
export const MEDIA_DELETE_JOB = 'media.delete';
export const MEDIA_CLEANUP_JOB = 'media.cleanup';
export const UPLOAD_TTL_SECONDS = 15 * 60;
const MIN_SIDE = 100;
const WIDTHS: Record<(typeof MEDIA_VARIANTS)[number], number> = { small: 400, large: 1600 };

/** The file's real type from its first bytes; null when it is not a JPEG, PNG or WebP. */
export function sniffImage(b: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const assetCols = ['id', 'status', 'width', 'height', 'variants', 'deleted_at', 'purpose', 'storage_key', 'upload_expires_at', 'declared_bytes'] as const;

export function createMediaService(d: ServiceDeps, storage: ObjectStorage | null, links: MediaLinks) {
  const { db } = d;
  const need = (): ObjectStorage => {
    if (!storage) throw new AppError('STORAGE_UNAVAILABLE');
    return storage;
  };
  /** A storage outage is a 503 the client can retry, never a generic 500 (and never a fake success). */
  const io = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw new AppError('STORAGE_UNAVAILABLE');
    }
  };
  const ref = (m: MediaRow) => ownerMedia(links, m) as NonNullable<ReturnType<typeof ownerMedia>>;

  async function owned(userId: string, id: string) {
    const cid = await creatorIdOf(db, userId);
    const m = await db
      .selectFrom('media_assets')
      .select(assetCols)
      .where('id', '=', id)
      .where('owner_creator_id', '=', cid)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
    if (!m) throw new AppError('NOT_FOUND');
    return { cid, m };
  }

  return {
    async createUpload(userId: string, b: z.infer<typeof UploadRequest>) {
      const s = need();
      await d.limiter.hit(LIMITS.uploadsUser, userId);
      const cid = await creatorIdOf(db, userId);
      const key = `media/${cid}/${randomUUID()}`;
      const expiresAt = new Date(Date.now() + UPLOAD_TTL_SECONDS * 1000);
      const put = await io(() => s.presignPut(key, b.contentType, b.bytes, UPLOAD_TTL_SECONDS));
      const r = await db
        .insertInto('media_assets')
        .values({
          owner_creator_id: cid,
          purpose: b.purpose,
          storage_key: key,
          declared_mime: b.contentType,
          declared_bytes: b.bytes,
          upload_expires_at: expiresAt,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      return { id: r.id, uploadUrl: put.url, headers: put.headers, expiresAt: expiresAt.toISOString() };
    },

    /** The browser says the PUT finished. Idempotent: a second call returns the current state. */
    async confirm(userId: string, id: string) {
      const s = need();
      const { m } = await owned(userId, id);
      if (m.status !== 'PENDING') return ref(m as MediaRow);
      const head = await io(() => s.head(m.storage_key));
      if (!head) {
        if (m.upload_expires_at.getTime() < Date.now()) {
          await db.updateTable('media_assets').set({ status: 'REJECTED', reject_reason: 'NOT_UPLOADED' }).where('id', '=', id).execute();
          throw new AppError('UPLOAD_EXPIRED');
        }
        throw new AppError('MEDIA_NOT_READY');
      }
      return db.transaction().execute(async (trx) => {
        const u = await trx
          .updateTable('media_assets')
          .set({ status: 'PROCESSING', confirmed_at: new Date() })
          .where('id', '=', id)
          .where('status', '=', 'PENDING')
          .returning(assetCols)
          .executeTakeFirst();
        if (u) await enqueue(trx, { type: MEDIA_PROCESS_JOB, payload: { id }, dedupeKey: id, maxAttempts: 5 });
        const cur = u ?? (await trx.selectFrom('media_assets').select(assetCols).where('id', '=', id).executeTakeFirstOrThrow());
        return ref(cur as MediaRow);
      });
    },

    async get(userId: string, id: string) {
      return ref((await owned(userId, id)).m as MediaRow);
    },

    /**
     * Removes an image. It is taken off the avatar or cover at once. An image that is the only content of a
     * portfolio item cannot be removed until that item is changed or removed.
     */
    async remove(userId: string, id: string) {
      const { cid, m } = await owned(userId, id);
      await db.transaction().execute(async (trx) => {
        const used = await trx.selectFrom('portfolio_items').select(['id', 'url']).where('creator_id', '=', cid).where('media_id', '=', id).execute();
        const only = used.filter((w) => !w.url).map((w) => w.id);
        if (only.length) throw new AppError('INVALID_TRANSITION', { details: { reason: 'USED_BY_PORTFOLIO', portfolioItemIds: only } });
        if (used.length)
          await trx.updateTable('portfolio_items').set({ media_id: null }).where('creator_id', '=', cid).where('media_id', '=', id).execute();
        const c = await trx
          .selectFrom('creators')
          .select(['avatar_media_id', 'cover_media_id'])
          .where('id', '=', cid)
          .forUpdate()
          .executeTakeFirstOrThrow();
        const set: { avatar_media_id?: null; cover_media_id?: null } = {};
        if (c.avatar_media_id === id) set.avatar_media_id = null;
        if (c.cover_media_id === id) set.cover_media_id = null;
        if (Object.keys(set).length) await trx.updateTable('creators').set(set).where('id', '=', cid).execute();
        await trx.updateTable('media_assets').set({ deleted_at: new Date() }).where('id', '=', id).execute();
        if (used.length || Object.keys(set).length) await touchPublic(trx, cid, [{ field: 'media.remove', from: { id }, to: null }]);
        const keys = [m.storage_key, ...Object.values(m.variants).map((v) => v.key)];
        await enqueue(trx, { type: MEDIA_DELETE_JOB, payload: { keys }, maxAttempts: 8 });
      });
    },

    /**
     * Streams a variant. Allowed with a valid signature (owner and staff previews), or without one while the
     * image is part of a PUBLISHED profile of an active creator: its avatar, cover, or a PUBLIC portfolio item.
     */
    async stream(id: string, variant: string, exp: string | undefined, sig: string | undefined) {
      const s = need();
      if (!/^[0-9a-f-]{36}$/i.test(id) || !(MEDIA_VARIANTS as readonly string[]).includes(variant)) throw new AppError('NOT_FOUND');
      const m = await db
        .selectFrom('media_assets as m')
        .innerJoin('creators as c', 'c.id', 'm.owner_creator_id')
        .innerJoin('users as u', 'u.id', 'c.user_id')
        .select([
          'm.variants',
          'm.status',
          sql<boolean>`(
            c.profile_status = 'PUBLISHED' AND u.status = 'ACTIVE' AND (
              c.avatar_media_id = m.id OR c.cover_media_id = m.id OR EXISTS (
                SELECT 1 FROM portfolio_items w WHERE w.media_id = m.id AND w.creator_id = c.id AND w.visibility = 'PUBLIC')))`.as(
            'is_public'
          ),
        ])
        .where('m.id', '=', id)
        .where('m.deleted_at', 'is', null)
        .executeTakeFirst();
      const v = m?.status === 'READY' ? m.variants[variant] : undefined;
      if (!m || !v) throw new AppError('NOT_FOUND');
      const signed = links.verify(id, variant, exp, sig);
      if (!signed && !m.is_public) throw new AppError('NOT_FOUND');
      const body = await io(() => s.get(v.key, UPLOAD_MAX_BYTES));
      if (!body) throw new AppError('NOT_FOUND');
      return { body, mime: v.mime, cache: m.is_public ? 'public, max-age=86400' : 'private, max-age=3600' };
    },
  };
}
export type MediaService = ReturnType<typeof createMediaService>;

type Reject = 'NOT_UPLOADED' | 'TOO_LARGE' | 'UNSUPPORTED_TYPE' | 'UNREADABLE' | 'TOO_SMALL';

/** Worker job: check, re-encode and store variants, delete the original. Safe to run again. */
export function mediaProcessHandler(db: Db, storage: ObjectStorage | null): JobHandler {
  return async (payload, ctx) => {
    if (!storage) throw new Error('object storage is not configured');
    const id = (payload as { id?: string }).id;
    if (!id) throw new Error('media.process without id');
    const m = await db.selectFrom('media_assets').select(['id', 'status', 'storage_key', 'deleted_at']).where('id', '=', id).executeTakeFirst();
    if (!m || m.status !== 'PROCESSING' || m.deleted_at) return;
    const reject = async (reason: Reject) => {
      await db
        .updateTable('media_assets')
        .set({ status: 'REJECTED', reject_reason: reason, processed_at: new Date() })
        .where('id', '=', id)
        .where('status', '=', 'PROCESSING')
        .execute();
      await storage.delete(m.storage_key);
      ctx.logger.info({ mediaId: id, reason }, 'upload rejected');
    };
    let original: Buffer | null;
    try {
      original = await storage.get(m.storage_key, UPLOAD_MAX_BYTES);
    } catch (e) {
      if (e instanceof ObjectTooLargeError) return reject('TOO_LARGE');
      throw e;
    }
    if (!original) return reject('NOT_UPLOADED');
    const mime = sniffImage(original);
    if (!mime) return reject('UNSUPPORTED_TYPE');
    let width: number | undefined;
    let height: number | undefined;
    try {
      ({ width, height } = await sharp(original, { failOn: 'error' }).metadata());
    } catch {
      return reject('UNREADABLE');
    }
    if (!width || !height) return reject('UNREADABLE');
    if (Math.min(width, height) < MIN_SIDE) return reject('TOO_SMALL');

    const variants: Record<string, MediaVariant> = {};
    const outputs: { key: string; data: Buffer; info: OutputInfo }[] = [];
    try {
      for (const name of MEDIA_VARIANTS) {
        // rotate() applies the EXIF orientation; sharp writes no metadata unless asked, so EXIF and GPS are gone.
        const out = await sharp(original, { failOn: 'error' })
          .rotate()
          .resize({ width: WIDTHS[name], withoutEnlargement: true })
          .webp({ quality: 82 })
          .toBuffer({ resolveWithObject: true });
        const key = `${m.storage_key}/${name}.webp`;
        outputs.push({ key, ...out });
        variants[name] = { key, mime: 'image/webp', width: out.info.width, height: out.info.height, bytes: out.info.size };
      }
    } catch {
      return reject('UNREADABLE');
    }
    for (const o of outputs) await storage.put(o.key, o.data, 'image/webp');
    const large = variants.large as MediaVariant;
    await db
      .updateTable('media_assets')
      .set({
        status: 'READY',
        mime,
        bytes: original.length,
        width: large.width,
        height: large.height,
        sha256: createHash('sha256').update(original).digest(),
        variants: JSON.stringify(variants),
        processed_at: new Date(),
      })
      .where('id', '=', id)
      .where('status', '=', 'PROCESSING')
      .execute();
    await storage.delete(m.storage_key);
  };
}

export function mediaDeleteHandler(storage: ObjectStorage | null): JobHandler {
  return async (payload) => {
    if (!storage) throw new Error('object storage is not configured');
    for (const k of (payload as { keys?: string[] }).keys ?? []) await storage.delete(k);
  };
}

/** Hourly: uploads still unconfirmed an hour after their slot expired are rejected and their object deleted. */
export function mediaCleanupHandler(db: Db, storage: ObjectStorage | null): JobHandler {
  return async (_payload, ctx) => {
    const rows = await db
      .updateTable('media_assets')
      .set({ status: 'REJECTED', reject_reason: 'NOT_UPLOADED' })
      .where('status', '=', 'PENDING')
      .where('confirmed_at', 'is', null)
      .where('upload_expires_at', '<', sql<Date>`now() - interval '1 hour'`)
      .returning('storage_key')
      .execute();
    if (storage) for (const r of rows) await storage.delete(r.storage_key);
    if (rows.length) ctx.logger.info({ abandoned: rows.length }, 'media cleanup done');
  };
}
