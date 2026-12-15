import {
  canProfileTransition,
  isValidSlug,
  publishChecklist,
  slugCandidate,
  slugify,
  type ProfileAction,
  type ProfilePatchRequest,
  type ProfileStatus,
  type PublishRequest,
} from '@grovyn/contracts';
import { sql, type Transaction } from 'kysely';
import type { z } from 'zod';
import type { ServiceDeps } from '../../deps';
import type { Database } from '../../db/schema';
import { audit } from '../../lib/audit';
import { AppError, fieldError } from '../../lib/errors';
import type { MediaLinks } from '../media/urls';
import { factsOf, loadProfile, toMyProfile, toPublicProfile, visibilityOf, type LoadedProfile } from './load';

// The creator's own profile (BUILD_SPEC §3K, §7 "Profile publish", D4). The creator id always comes from the
// session's user, never from the request (§5).

type Trx = Transaction<Database>;
type Patch = z.infer<typeof ProfilePatchRequest>;
type Publish = z.infer<typeof PublishRequest>;

export interface Meta {
  ipHash: Buffer | null;
  requestId: string;
}

export const isUniqueViolation = (e: unknown, constraint?: string) =>
  typeof e === 'object' &&
  e !== null &&
  (e as { code?: string }).code === '23505' &&
  (!constraint || (e as { constraint?: string }).constraint === constraint);

/** Statuses after the first staff approval: edits publish immediately and are listed for review (D4). */
const REVIEWED: readonly ProfileStatus[] = ['PUBLISHED', 'HIDDEN_BY_CREATOR'];

/**
 * Records that something public changed: bumps public_updated_at and, for a profile that was already reviewed,
 * writes profile_edits rows so staff can see the diff.
 */
export async function touchPublic(
  trx: Trx,
  creatorId: string,
  edits: { field: string; from: unknown; to: unknown }[]
): Promise<void> {
  const c = await trx
    .updateTable('creators')
    .set({ public_updated_at: sql`now()` })
    .where('id', '=', creatorId)
    .returning('profile_status')
    .executeTakeFirstOrThrow();
  if (REVIEWED.includes(c.profile_status) && edits.length)
    await trx
      .insertInto('profile_edits')
      .values(
        edits.map((e) => ({
          creator_id: creatorId,
          field: e.field,
          from_value: JSON.stringify(e.from ?? null),
          to_value: JSON.stringify(e.to ?? null),
        }))
      )
      .execute();
}

export async function creatorIdOf(db: ServiceDeps['db'] | Trx, userId: string): Promise<string> {
  const c = await db.selectFrom('creators').select('id').where('user_id', '=', userId).executeTakeFirst();
  if (!c) throw new AppError('NOT_FOUND');
  return c.id;
}

/** Locks the creator row of this user for the rest of the transaction. */
export async function lockCreator(trx: Trx, userId: string) {
  const c = await trx.selectFrom('creators').selectAll().where('user_id', '=', userId).forUpdate().executeTakeFirst();
  if (!c) throw new AppError('NOT_FOUND');
  return c;
}

/** Finds a free slug from a name: base, base-2, base-3, … */
export async function freeSlug(trx: Trx, name: string): Promise<string> {
  const base = slugify(name);
  for (let attempt = 1; attempt < 1000; attempt++) {
    const candidate = slugCandidate(base, attempt);
    const taken = await trx.selectFrom('creators').select('id').where('slug', '=', candidate).executeTakeFirst();
    if (!taken) return candidate;
  }
  throw new Error('no free slug');
}

/**
 * Creates the DRAFT profile when an approved applicant claims the account (same transaction as the claim). The
 * landing form gave a name, category and location; nothing else is assumed. A savepoint lets a slug race retry.
 */
export async function createProfileForApplication(
  trx: Trx,
  app: {
    id: string;
    full_name: string;
    category_id: string;
    location_kind: string;
    district_id: string | null;
    city: string | null;
    phone_encrypted: string | null;
  },
  userId: string
): Promise<string> {
  let stateId: string | null = null;
  if (app.district_id) {
    const d = await trx
      .selectFrom('districts')
      .select('state_id')
      .where('id', '=', app.district_id)
      .executeTakeFirstOrThrow();
    stateId = d.state_id;
  }
  const countryCode = app.location_kind === 'OUTSIDE_INDIA' ? null : 'IN';
  const displayName = app.full_name.trim().slice(0, 60);
  for (let i = 0; i < 5; i++) {
    const slug = await freeSlug(trx, displayName);
    await sql`SAVEPOINT creator_slug`.execute(trx);
    try {
      const c = await trx
        .insertInto('creators')
        .values({
          user_id: userId,
          application_id: app.id,
          slug,
          display_name: displayName,
          full_name: app.full_name,
          city: app.city,
          district_id: app.district_id,
          state_id: stateId,
          country_code: countryCode,
          primary_category_id: app.category_id,
          phone_encrypted: app.phone_encrypted,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await sql`RELEASE SAVEPOINT creator_slug`.execute(trx);
      await trx.insertInto('media_kits').values({ creator_id: c.id }).execute();
      return c.id;
    } catch (e) {
      await sql`ROLLBACK TO SAVEPOINT creator_slug`.execute(trx);
      if (!isUniqueViolation(e, 'creators_slug_key')) throw e;
    }
  }
  throw new Error('could not allocate a slug');
}

async function optionIds(
  trx: Trx,
  table: 'formats' | 'collab_types',
  slugs: readonly string[],
  field: string,
  message: string
): Promise<string[]> {
  const unique = [...new Set(slugs)];
  if (!unique.length) return [];
  const rows = await trx
    .selectFrom(table)
    .select('id')
    .where('slug', 'in', unique)
    .where('active', '=', true)
    .execute();
  if (rows.length !== unique.length) throw fieldError(field, message);
  return rows.map((r) => r.id);
}

/** The privacy policy version a consent must name (D10). */
export const currentPolicy = (db: ServiceDeps['db'] | Trx) =>
  db
    .selectFrom('policy_versions')
    .select('version')
    .where('kind', '=', 'PRIVACY')
    .where('is_current', '=', true)
    .executeTakeFirst();

/** Writes a profile_events row after checking the transition table. */
export async function recordTransition(
  trx: Trx,
  c: { id: string; profile_status: ProfileStatus },
  action: ProfileAction,
  to: ProfileStatus,
  actor: { type: 'CREATOR' | 'STAFF' | 'SYSTEM'; userId: string | null },
  message: string | null = null
): Promise<void> {
  if (!canProfileTransition(c.profile_status, action, to)) throw new AppError('INVALID_TRANSITION');
  await trx
    .insertInto('profile_events')
    .values({
      creator_id: c.id,
      action,
      from_status: c.profile_status,
      to_status: to,
      actor_type: actor.type,
      actor_user_id: actor.userId,
      message,
    })
    .execute();
}

export function createProfileService(d: ServiceDeps, links: MediaLinks) {
  const { db } = d;
  const view = { appOrigin: d.appOrigin, links };

  async function load(userId: string): Promise<LoadedProfile> {
    const id = await creatorIdOf(db, userId);
    const p = await loadProfile(db, id);
    if (!p) throw new AppError('NOT_FOUND');
    return p;
  }

  async function assertMedia(trx: Trx, creatorId: string, mediaId: string, purpose: 'AVATAR' | 'COVER') {
    const m = await trx
      .selectFrom('media_assets')
      .select(['status', 'purpose'])
      .where('id', '=', mediaId)
      .where('owner_creator_id', '=', creatorId)
      .where('deleted_at', 'is', null)
      .executeTakeFirst();
    if (!m || m.status !== 'READY' || m.purpose !== purpose) throw new AppError('MEDIA_NOT_READY');
  }

  const get = async (userId: string) => toMyProfile(await load(userId), view);

  return {
    get,

    /** Exactly the public DTO, whatever the status (BUILD_SPEC §8: "exactly the public DTO"). */
    async preview(userId: string) {
      return toPublicProfile(await load(userId), view);
    },

    async onboarding(userId: string) {
      const p = await load(userId);
      const policy = await currentPolicy(db);
      const checklist = publishChecklist(factsOf(p));
      const status = p.c.profile_status;
      return {
        status,
        canPublish:
          checklist.every((c) => c.done) &&
          (status === 'DRAFT' || status === 'CHANGES_REQUESTED' || status === 'HIDDEN_BY_CREATOR'),
        checklist,
        reviewMessage: status === 'CHANGES_REQUESTED' ? p.c.review_message : null,
        consentVersion: policy?.version ?? '',
      };
    },

    async trust(userId: string) {
      const p = await load(userId);
      return {
        emailConfirmedAt: p.c.email_verified_at?.toISOString() ?? null,
        reviewedAt: p.c.reviewed_by_grovyn_at?.toISOString() ?? null,
        socials: p.socials.map((s) => ({
          platform: s.platform,
          url: s.url,
          ownership: s.ownership_status,
          checkedAt: s.ownership_checked_at?.toISOString() ?? null,
        })),
      };
    },

    async patch(userId: string, body: Patch, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const c = await lockCreator(trx, userId);
        if (c.version !== body.version) {
          const current = (await loadProfile(trx, c.id)) as LoadedProfile;
          throw new AppError('VERSION_CONFLICT', { details: { current: toMyProfile(current, view) } });
        }

        const set: Record<string, unknown> = {};
        const edits: { field: string; from: unknown; to: unknown }[] = [];
        const change = <K extends keyof typeof c>(
          field: K,
          value: (typeof c)[K] | undefined,
          publicField: string | null
        ) => {
          if (value === undefined || value === c[field]) return;
          set[field as string] = value;
          if (publicField) edits.push({ field: publicField, from: c[field], to: value });
        };
        change('display_name', body.displayName, 'displayName');
        change('full_name', body.fullName, null);
        change('headline', body.headline, 'headline');
        change('bio', body.about, 'about');
        change('city', body.city, 'city');
        change('availability', body.availability, 'availability');
        change('show_rates', body.showRates, 'showRates');
        change('made_with_grovyn', body.madeWithGrovyn, null);

        if (body.slug !== undefined && body.slug !== c.slug) {
          if (!isValidSlug(body.slug)) throw fieldError('slug', 'This link is reserved. Try another one.');
          set.slug = body.slug;
          edits.push({ field: 'slug', from: c.slug, to: body.slug });
        }

        // Location: a district fixes its state and country; a state fixes its country.
        let districtId = c.district_id;
        let stateId = c.state_id;
        let countryCode = c.country_code;
        if (body.countryCode !== undefined) {
          if (body.countryCode === null) countryCode = null;
          else {
            const co = await trx
              .selectFrom('countries')
              .select('code')
              .where('code', '=', body.countryCode)
              .where('active', '=', true)
              .executeTakeFirst();
            if (!co) throw fieldError('countryCode', 'Choose a country from the list.');
            countryCode = co.code;
          }
        }
        if (body.stateGstCode !== undefined) {
          if (body.stateGstCode === null) stateId = null;
          else {
            const st = await trx
              .selectFrom('states')
              .select(['id', 'country_code'])
              .where('gst_state_code', '=', body.stateGstCode)
              .where('active', '=', true)
              .executeTakeFirst();
            if (!st) throw fieldError('stateGstCode', 'Choose a state from the list.');
            stateId = st.id;
            countryCode = st.country_code;
          }
        }
        if (body.districtSlug !== undefined) {
          if (body.districtSlug === null) districtId = null;
          else {
            const dist = await trx
              .selectFrom('districts as d')
              .innerJoin('states as s', 's.id', 'd.state_id')
              .select(['d.id', 'd.state_id', 's.country_code'])
              .where('d.slug', '=', body.districtSlug)
              .where('d.active', '=', true)
              .executeTakeFirst();
            if (!dist) throw fieldError('districtSlug', 'Choose a district from the list.');
            if (body.stateGstCode && stateId !== dist.state_id)
              throw fieldError('districtSlug', 'This district is in a different state.');
            districtId = dist.id;
            stateId = dist.state_id;
            countryCode = dist.country_code;
          }
        }
        // Drop what no longer fits: a district outside the state, a state outside the country.
        if (districtId && stateId) {
          const dist = await trx
            .selectFrom('districts')
            .select('state_id')
            .where('id', '=', districtId)
            .executeTakeFirstOrThrow();
          if (dist.state_id !== stateId) districtId = null;
        }
        if (!stateId) districtId = null;
        if (stateId && countryCode) {
          const st = await trx
            .selectFrom('states')
            .select('country_code')
            .where('id', '=', stateId)
            .executeTakeFirstOrThrow();
          if (st.country_code !== countryCode) {
            stateId = null;
            districtId = null;
          }
        }
        if (!countryCode) {
          stateId = null;
          districtId = null;
        }
        change('district_id', districtId, 'district');
        change('state_id', stateId, 'state');
        change('country_code', countryCode, 'country');

        let categoryId = c.primary_category_id;
        if (body.primaryCategory !== undefined) {
          if (body.primaryCategory === null) categoryId = null;
          else {
            const cat = await trx
              .selectFrom('categories')
              .select('id')
              .where('slug', '=', body.primaryCategory)
              .where('active', '=', true)
              .executeTakeFirst();
            if (!cat) throw fieldError('primaryCategory', 'Choose a category from the list.');
            categoryId = cat.id;
          }
          change('primary_category_id', categoryId, 'category');
        }

        if (body.avatarMediaId !== undefined && body.avatarMediaId !== c.avatar_media_id) {
          if (body.avatarMediaId) await assertMedia(trx, c.id, body.avatarMediaId, 'AVATAR');
          change('avatar_media_id', body.avatarMediaId, 'avatar');
        }
        if (body.coverMediaId !== undefined && body.coverMediaId !== c.cover_media_id) {
          if (body.coverMediaId) await assertMedia(trx, c.id, body.coverMediaId, 'COVER');
          change('cover_media_id', body.coverMediaId, 'cover');
        }

        if (body.visibility) {
          const current = visibilityOf(c.visibility);
          const next = { ...current, ...body.visibility };
          if (JSON.stringify(next) !== JSON.stringify(current)) {
            set.visibility = JSON.stringify(next);
            edits.push({ field: 'visibility', from: current, to: next });
          }
        }

        // Subcategories must belong to the (new) main category; changing the category drops the others.
        if (body.subcategories !== undefined || categoryId !== c.primary_category_id) {
          let wanted: string[];
          if (body.subcategories !== undefined) {
            const unique = [...new Set(body.subcategories)];
            const rows = unique.length
              ? await trx
                  .selectFrom('subcategories')
                  .select(['id', 'category_id'])
                  .where('slug', 'in', unique)
                  .where('active', '=', true)
                  .execute()
              : [];
            if (rows.length !== unique.length) throw fieldError('subcategories', 'Choose subcategories from the list.');
            if (rows.some((r) => r.category_id !== categoryId))
              throw fieldError('subcategories', 'Choose subcategories of your main category.');
            wanted = rows.map((r) => r.id);
          } else {
            const kept = await trx
              .selectFrom('creator_subcategories as x')
              .innerJoin('subcategories as s', 's.id', 'x.subcategory_id')
              .select('s.id')
              .where('x.creator_id', '=', c.id)
              .where('s.category_id', '=', categoryId ?? '00000000-0000-0000-0000-000000000000')
              .execute();
            wanted = kept.map((r) => r.id);
          }
          await trx.deleteFrom('creator_subcategories').where('creator_id', '=', c.id).execute();
          if (wanted.length)
            await trx
              .insertInto('creator_subcategories')
              .values(wanted.map((id) => ({ creator_id: c.id, subcategory_id: id })))
              .execute();
          if (body.subcategories !== undefined)
            edits.push({ field: 'subcategories', from: null, to: body.subcategories });
        }
        if (body.formats !== undefined) {
          const ids = await optionIds(trx, 'formats', body.formats, 'formats', 'Choose formats from the list.');
          await trx.deleteFrom('creator_formats').where('creator_id', '=', c.id).execute();
          if (ids.length)
            await trx
              .insertInto('creator_formats')
              .values(ids.map((id) => ({ creator_id: c.id, format_id: id })))
              .execute();
          edits.push({ field: 'formats', from: null, to: body.formats });
        }
        if (body.openTo !== undefined) {
          const ids = await optionIds(trx, 'collab_types', body.openTo, 'openTo', 'Choose from the list.');
          await trx.deleteFrom('creator_collab_types').where('creator_id', '=', c.id).execute();
          if (ids.length)
            await trx
              .insertInto('creator_collab_types')
              .values(ids.map((id) => ({ creator_id: c.id, collab_type_id: id })))
              .execute();
          edits.push({ field: 'openTo', from: null, to: body.openTo });
        }
        if (body.languages !== undefined) {
          const unique = [...new Set(body.languages)];
          const found = unique.length
            ? await trx
                .selectFrom('languages')
                .select('code')
                .where('code', 'in', unique)
                .where('active', '=', true)
                .execute()
            : [];
          if (found.length !== unique.length) throw fieldError('languages', 'Choose languages from the list.');
          await trx.deleteFrom('creator_languages').where('creator_id', '=', c.id).execute();
          if (unique.length)
            await trx
              .insertInto('creator_languages')
              .values(unique.map((code, i) => ({ creator_id: c.id, language_code: code, sort_order: i })))
              .execute();
          edits.push({ field: 'languages', from: null, to: unique });
        }

        try {
          await trx
            .updateTable('creators')
            .set({ ...set, version: sql`version + 1` })
            .where('id', '=', c.id)
            .execute();
        } catch (e) {
          if (isUniqueViolation(e, 'creators_slug_key')) throw new AppError('SLUG_TAKEN');
          throw e;
        }
        if (edits.length) await touchPublic(trx, c.id, edits);
        if (set.slug)
          await audit(trx, {
            actorType: 'CREATOR',
            actorUserId: userId,
            category: 'PROFILES',
            action: 'profile.slug_change',
            subjectType: 'creator',
            subjectId: c.id,
            details: { from: c.slug, to: set.slug },
            ipHash: meta.ipHash,
            requestId: meta.requestId,
          });
      });
      return get(userId);
    },

    /**
     * First publish (and after changes were requested) goes to staff review; a reviewed profile the creator had
     * hidden goes live again at once (D4). Requires the checklist and the publication consent (§7).
     */
    async publish(userId: string, body: Publish, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const c = await lockCreator(trx, userId);
        if (c.profile_status === 'IN_REVIEW' || c.profile_status === 'PUBLISHED') return;
        if (c.profile_status === 'HIDDEN_BY_ADMIN') throw new AppError('INVALID_TRANSITION');
        const p = (await loadProfile(trx, c.id)) as LoadedProfile;
        const missing = publishChecklist(factsOf(p))
          .filter((x) => !x.done)
          .map((x) => x.key);
        if (missing.length) throw new AppError('PROFILE_INCOMPLETE', { details: { missing } });
        const policy = await currentPolicy(trx);
        if (!policy || policy.version !== body.consentVersion)
          throw new AppError('CONSENT_VERSION_OUTDATED', { details: { currentVersion: policy?.version ?? null } });

        await trx
          .insertInto('consents')
          .values({
            user_id: userId,
            purpose: 'PROFILE_PUBLICATION',
            policy_version: policy.version,
            ip_hash: meta.ipHash,
          })
          .execute();
        const now = new Date();
        const republish = c.profile_status === 'HIDDEN_BY_CREATOR';
        if (republish) {
          await recordTransition(trx, c, 'REPUBLISH', 'PUBLISHED', { type: 'CREATOR', userId });
          await trx
            .updateTable('creators')
            .set({
              profile_status: 'PUBLISHED',
              publication_consent_at: now,
              published_at: now,
              public_updated_at: now,
              version: sql`version + 1`,
            })
            .where('id', '=', c.id)
            .execute();
        } else {
          await recordTransition(trx, c, 'SUBMIT', 'IN_REVIEW', { type: 'CREATOR', userId });
          await trx
            .updateTable('creators')
            .set({
              profile_status: 'IN_REVIEW',
              publication_consent_at: now,
              submitted_for_review_at: now,
              version: sql`version + 1`,
            })
            .where('id', '=', c.id)
            .execute();
          // Admin Settings › Rules "Check profiles before they go public" (D4, default on). When staff turn it off, the
          // profile goes public at once; it is not marked as reviewed by Grovyn.
          const rules = await trx.selectFrom('platform_settings').select('profile_review').executeTakeFirst();
          if (rules && !rules.profile_review) {
            await recordTransition(
              trx,
              { id: c.id, profile_status: 'IN_REVIEW' },
              'APPROVE',
              'PUBLISHED',
              { type: 'SYSTEM', userId: null },
              'Profile checks are switched off.'
            );
            await trx
              .updateTable('creators')
              .set({
                profile_status: 'PUBLISHED',
                published_at: now,
                first_published_at: sql`coalesce(first_published_at, ${now})`,
                public_updated_at: now,
                version: sql`version + 1`,
              })
              .where('id', '=', c.id)
              .execute();
          }
        }
        await audit(trx, {
          actorType: 'CREATOR',
          actorUserId: userId,
          category: 'PROFILES',
          action: republish ? 'profile.republish' : 'profile.submit',
          subjectType: 'creator',
          subjectId: c.id,
          ipHash: meta.ipHash,
          requestId: meta.requestId,
        });
      });
      return get(userId);
    },

    /** Hides a published profile (HIDDEN_BY_CREATOR) or withdraws one from review (back to DRAFT). */
    async unpublish(userId: string, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const c = await lockCreator(trx, userId);
        let to: ProfileStatus;
        if (c.profile_status === 'PUBLISHED') {
          to = 'HIDDEN_BY_CREATOR';
          await recordTransition(trx, c, 'UNPUBLISH', to, { type: 'CREATOR', userId });
        } else if (c.profile_status === 'IN_REVIEW') {
          to = 'DRAFT';
          await recordTransition(trx, c, 'WITHDRAW', to, { type: 'CREATOR', userId });
        } else if (c.profile_status === 'HIDDEN_BY_CREATOR' || c.profile_status === 'DRAFT') return;
        else throw new AppError('INVALID_TRANSITION');
        await trx
          .updateTable('creators')
          .set({ profile_status: to, public_updated_at: sql`now()`, version: sql`version + 1` })
          .where('id', '=', c.id)
          .execute();
        await audit(trx, {
          actorType: 'CREATOR',
          actorUserId: userId,
          category: 'PROFILES',
          action: to === 'DRAFT' ? 'profile.withdraw' : 'profile.unpublish',
          subjectType: 'creator',
          subjectId: c.id,
          ipHash: meta.ipHash,
          requestId: meta.requestId,
        });
      });
      return get(userId);
    },
  };
}
export type ProfileService = ReturnType<typeof createProfileService>;
