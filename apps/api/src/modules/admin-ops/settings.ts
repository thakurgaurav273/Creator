import {
  RETENTION_NOTE,
  RETENTION_POLICY,
  slugify,
  type GuidelinesPut,
  type MessageTemplatePut,
  type NetworkSettingsPatch,
  type OptionPatchRequest,
  type PlatformRulesPatch,
  type RubricPutRequest,
} from '@grovyn/contracts';
import { sql, type Transaction } from 'kysely';
import type { z } from 'zod';
import type { Database } from '../../db/schema';
import type { ServiceDeps } from '../../deps';
import { audit } from '../../lib/audit';
import { AppError, fieldError } from '../../lib/errors';
import type { StaffAuth } from '../../lib/routes';

// Admin › Settings (FRONTEND_CONTRACT §4.4 SettingsView; ADR-017): categories and subcategories, locations shown in
// forms, the review checklist, message templates, community guidelines, platform rules and network limits. Every
// change is audited with who and why. The landing forms match categories by label, so renaming one changes what
// the forms show (the admin UI keeps its warning).

type Trx = Transaction<Database>;
type Db = ServiceDeps['db'];
type Meta = { ipHash: Buffer | null; requestId: string };
type In<T extends z.ZodType> = z.infer<T>;
type OptionTable = 'categories' | 'subcategories';
type OptionRowDb = { id: string; slug: string; label: string; active: boolean; sort_order: number };
const optionRow = (r: OptionRowDb) => ({
  id: r.id,
  slug: r.slug,
  label: r.label,
  active: r.active,
  sortOrder: r.sort_order,
});

export function createSettingsService(d: ServiceDeps) {
  const { db } = d;

  const record = (
    q: Trx | Db,
    staff: StaffAuth,
    action: string,
    subjectType: string,
    subjectId: string,
    meta: Meta,
    details: Record<string, unknown>
  ) =>
    audit(q, {
      actorType: 'STAFF',
      actorUserId: staff.userId,
      category: 'SETTINGS',
      action,
      subjectType,
      subjectId,
      details,
      ipHash: meta.ipHash,
      requestId: meta.requestId,
    });

  async function categories() {
    const [cats, subs] = await Promise.all([
      db
        .selectFrom('categories')
        .select(['id', 'slug', 'label', 'active', 'sort_order'])
        .orderBy('sort_order')
        .orderBy('label')
        .execute(),
      db
        .selectFrom('subcategories')
        .select(['id', 'category_id', 'slug', 'label', 'active', 'sort_order'])
        .orderBy('sort_order')
        .orderBy('label')
        .execute(),
    ]);
    return {
      items: cats.map((c) => ({
        ...optionRow(c),
        subcategories: subs.filter((s) => s.category_id === c.id).map(optionRow),
      })),
    };
  }

  /** Category slugs are unique; subcategory slugs are unique within their category. */
  async function freeSlug(trx: Trx, table: OptionTable, label: string, categoryId?: string) {
    const base = slugify(label) || 'item';
    for (let i = 1; i < 100; i++) {
      const slug = i === 1 ? base : `${base}-${i}`;
      const taken =
        table === 'categories'
          ? await trx.selectFrom('categories').select('id').where('slug', '=', slug).executeTakeFirst()
          : await trx
              .selectFrom('subcategories')
              .select('id')
              .where('slug', '=', slug)
              .where('category_id', '=', categoryId as string)
              .executeTakeFirst();
      if (!taken) return slug;
    }
    throw fieldError('label', 'Choose a different name.');
  }

  async function labelTaken(trx: Trx, table: OptionTable, label: string, exceptId: string | null, categoryId?: string) {
    const rows =
      table === 'categories'
        ? await trx.selectFrom('categories').select(['id', 'label']).execute()
        : await trx
            .selectFrom('subcategories')
            .select(['id', 'label'])
            .where('category_id', '=', categoryId as string)
            .execute();
    return rows.some((r) => r.id !== exceptId && r.label.toLowerCase() === label.toLowerCase());
  }

  async function patchOption(
    table: OptionTable,
    id: string,
    b: In<typeof OptionPatchRequest>,
    staff: StaffAuth,
    meta: Meta
  ) {
    await db.transaction().execute(async (trx) => {
      const r =
        table === 'categories'
          ? await trx
              .selectFrom('categories')
              .select(['label', 'active'])
              .select(sql<null>`null`.as('category_id'))
              .where('id', '=', id)
              .forUpdate()
              .executeTakeFirst()
          : await trx
              .selectFrom('subcategories')
              .select(['label', 'active', 'category_id'])
              .where('id', '=', id)
              .forUpdate()
              .executeTakeFirst();
      if (!r) throw new AppError('NOT_FOUND');
      if (b.label && (await labelTaken(trx, table, b.label, id, r.category_id ?? undefined)))
        throw fieldError('label', 'This name is already used.');
      const set: { label?: string; active?: boolean; sort_order?: number } = {};
      if (b.label !== undefined) set.label = b.label;
      if (b.active !== undefined) set.active = b.active;
      if (b.sortOrder !== undefined) set.sort_order = b.sortOrder;
      if (!Object.keys(set).length) return;
      if (table === 'categories') await trx.updateTable('categories').set(set).where('id', '=', id).execute();
      else await trx.updateTable('subcategories').set(set).where('id', '=', id).execute();
      await record(trx, staff, `${table === 'categories' ? 'category' : 'subcategory'}.update`, table, id, meta, {
        from: { label: r.label, active: r.active },
        ...b,
      });
    });
    return categories();
  }

  async function locations() {
    const rows = await db
      .selectFrom('districts as d')
      .innerJoin('states as s', 's.id', 'd.state_id')
      .select(['d.id', 'd.name', 'd.slug', 's.name as state', 'd.shown_in_forms', 'd.active'])
      .orderBy('s.name')
      .orderBy('d.sort_order')
      .orderBy('d.name')
      .execute();
    return {
      items: rows.map((r) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        state: r.state,
        shownInForms: r.shown_in_forms,
        active: r.active,
      })),
    };
  }

  async function rubric() {
    const rows = await db
      .selectFrom('review_rubric_items')
      .select(['key', 'label'])
      .where('active', '=', true)
      .orderBy('sort_order')
      .execute();
    return { items: rows };
  }

  async function templates() {
    const rows = await db
      .selectFrom('message_templates')
      .select(['kind', 'key', 'label', 'body'])
      .orderBy('kind')
      .orderBy('sort_order')
      .execute();
    return { items: rows };
  }

  async function guidelines() {
    const r = await db
      .selectFrom('platform_settings')
      .select(['guidelines', 'version', 'updated_at'])
      .executeTakeFirstOrThrow();
    return { text: r.guidelines, version: r.version, updatedAt: r.updated_at.toISOString() };
  }

  async function rules() {
    const [p, a] = await Promise.all([
      db
        .selectFrom('platform_settings')
        .select(['profile_review', 'deletion_grace_days', 'export_link_days', 'privacy_target_days', 'version'])
        .executeTakeFirstOrThrow(),
      db.selectFrom('admission_settings').select('resubmit_cooldown_days').executeTakeFirstOrThrow(),
    ]);
    return {
      profileReview: p.profile_review,
      ageCheck: true as const,
      resubmitCooldownDays: a.resubmit_cooldown_days,
      deletionGraceDays: p.deletion_grace_days,
      exportLinkDays: p.export_link_days,
      privacyTargetDays: p.privacy_target_days,
      version: p.version,
    };
  }

  async function network() {
    const r = await db
      .selectFrom('network_settings')
      .select([
        'connection_requests_per_day',
        'collab_requests_per_day',
        'decline_cooldown_days',
        'collab_request_expiry_days',
        'version',
      ])
      .executeTakeFirstOrThrow();
    return {
      connectionRequestsPerDay: r.connection_requests_per_day,
      collabRequestsPerDay: r.collab_requests_per_day,
      declineCooldownDays: r.decline_cooldown_days,
      collabRequestExpiryDays: r.collab_request_expiry_days,
      version: r.version,
    };
  }

  return {
    categories,

    async addCategory(label: string, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        if (await labelTaken(trx, 'categories', label, null)) throw fieldError('label', 'This name is already used.');
        const max = await trx
          .selectFrom('categories')
          .select(sql<number>`coalesce(max(sort_order), 0)::int`.as('m'))
          .executeTakeFirstOrThrow();
        const r = await trx
          .insertInto('categories')
          .values({ slug: await freeSlug(trx, 'categories', label), label, sort_order: max.m + 1 })
          .returning('id')
          .executeTakeFirstOrThrow();
        await record(trx, staff, 'category.create', 'categories', r.id, meta, { label });
      });
      return categories();
    },

    patchCategory: (id: string, b: In<typeof OptionPatchRequest>, staff: StaffAuth, meta: Meta) =>
      patchOption('categories', id, b, staff, meta),

    async addSubcategory(categoryId: string, label: string, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const cat = await trx.selectFrom('categories').select('id').where('id', '=', categoryId).executeTakeFirst();
        if (!cat) throw new AppError('NOT_FOUND');
        if (await labelTaken(trx, 'subcategories', label, null, categoryId))
          throw fieldError('label', 'This name is already used.');
        const max = await trx
          .selectFrom('subcategories')
          .select(sql<number>`coalesce(max(sort_order), 0)::int`.as('m'))
          .where('category_id', '=', categoryId)
          .executeTakeFirstOrThrow();
        const r = await trx
          .insertInto('subcategories')
          .values({
            category_id: categoryId,
            slug: await freeSlug(trx, 'subcategories', label, categoryId),
            label,
            sort_order: max.m + 1,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await record(trx, staff, 'subcategory.create', 'subcategories', r.id, meta, { label, categoryId });
      });
      return categories();
    },

    patchSubcategory: (id: string, b: In<typeof OptionPatchRequest>, staff: StaffAuth, meta: Meta) =>
      patchOption('subcategories', id, b, staff, meta),

    locations,

    async patchLocation(id: string, shownInForms: boolean, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const r = await trx
          .updateTable('districts')
          .set({ shown_in_forms: shownInForms })
          .where('id', '=', id)
          .returning('name')
          .executeTakeFirst();
        if (!r) throw new AppError('NOT_FOUND');
        await record(trx, staff, 'location.update', 'districts', id, meta, { name: r.name, shownInForms });
      });
      return locations();
    },

    rubric,

    /** Replaces the review checklist. Kept items keep their key (applications store ticks by key); removed ones retire. */
    async putRubric(b: In<typeof RubricPutRequest>, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const existing = await trx.selectFrom('review_rubric_items').select(['key', 'active']).forUpdate().execute();
        const known = new Set(existing.map((e) => e.key));
        const used = new Set<string>();
        for (const [i, item] of b.items.entries()) {
          if (item.key) {
            if (!known.has(item.key)) throw fieldError(`items.${i}.key`, 'Unknown checklist item.');
            if (used.has(item.key)) throw fieldError(`items.${i}.key`, 'Each item once.');
            used.add(item.key);
            await trx
              .updateTable('review_rubric_items')
              .set({ label: item.label, sort_order: i + 1, active: true })
              .where('key', '=', item.key)
              .execute();
            continue;
          }
          const base = (
            slugify(item.label)
              .replace(/-/g, '_')
              .replace(/^[^a-z]+/, '') || 'item'
          ).slice(0, 30);
          let key = base;
          for (let n = 2; known.has(key) || used.has(key); n++) key = `${base}_${n}`;
          await trx
            .insertInto('review_rubric_items')
            .values({ key, label: item.label, sort_order: i + 1 })
            .execute();
          known.add(key);
          used.add(key);
        }
        const retire = existing.filter((e) => e.active && !used.has(e.key)).map((e) => e.key);
        if (retire.length)
          await trx.updateTable('review_rubric_items').set({ active: false }).where('key', 'in', retire).execute();
        await record(trx, staff, 'rubric.update', 'review_rubric', 'all', meta, {
          items: b.items.length,
          retired: retire,
        });
      });
      return rubric();
    },

    templates,

    async putTemplate(
      kind: 'REJECTION' | 'INFO_REQUEST',
      key: string,
      b: In<typeof MessageTemplatePut>,
      staff: StaffAuth,
      meta: Meta
    ) {
      await db.transaction().execute(async (trx) => {
        const r = await trx
          .updateTable('message_templates')
          .set({ body: b.body, ...(b.label ? { label: b.label } : {}), updated_by: staff.userId })
          .where('kind', '=', kind)
          .where('key', '=', key)
          .returning('key')
          .executeTakeFirst();
        if (!r) throw new AppError('NOT_FOUND');
        await record(trx, staff, 'template.update', 'message_template', `${kind}:${key}`, meta, {});
      });
      return templates();
    },

    guidelines,

    async putGuidelines(b: In<typeof GuidelinesPut>, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const r = await trx.selectFrom('platform_settings').select('version').forUpdate().executeTakeFirstOrThrow();
        if (r.version !== b.version) throw new AppError('VERSION_CONFLICT', { details: { currentVersion: r.version } });
        await trx
          .updateTable('platform_settings')
          .set({ guidelines: b.text, updated_by: staff.userId, version: sql`version + 1` })
          .execute();
        await record(trx, staff, 'guidelines.update', 'platform_settings', 'guidelines', meta, {
          length: b.text.length,
        });
      });
      return guidelines();
    },

    rules,

    async patchRules(b: In<typeof PlatformRulesPatch>, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const before = await trx
          .selectFrom('platform_settings')
          .select('version')
          .forUpdate()
          .executeTakeFirstOrThrow();
        if (before.version !== b.version)
          throw new AppError('VERSION_CONFLICT', { details: { currentVersion: before.version } });
        const set: {
          profile_review?: boolean;
          deletion_grace_days?: number;
          export_link_days?: number;
          privacy_target_days?: number;
        } = {};
        if (b.profileReview !== undefined) set.profile_review = b.profileReview;
        if (b.deletionGraceDays !== undefined) set.deletion_grace_days = b.deletionGraceDays;
        if (b.exportLinkDays !== undefined) set.export_link_days = b.exportLinkDays;
        if (b.privacyTargetDays !== undefined) set.privacy_target_days = b.privacyTargetDays;
        await trx
          .updateTable('platform_settings')
          .set({ ...set, updated_by: staff.userId, version: sql`version + 1` })
          .execute();
        if (b.resubmitCooldownDays !== undefined)
          await trx
            .updateTable('admission_settings')
            .set({
              resubmit_cooldown_days: b.resubmitCooldownDays,
              updated_by: staff.userId,
              version: sql`version + 1`,
            })
            .execute();
        await record(trx, staff, 'rules.update', 'platform_settings', 'rules', meta, {
          reason: b.reason,
          changes: {
            ...set,
            ...(b.resubmitCooldownDays !== undefined ? { resubmit_cooldown_days: b.resubmitCooldownDays } : {}),
          },
        });
      });
      return rules();
    },

    network,

    async patchNetwork(b: In<typeof NetworkSettingsPatch>, staff: StaffAuth, meta: Meta) {
      await db.transaction().execute(async (trx) => {
        const r = await trx.selectFrom('network_settings').select('version').forUpdate().executeTakeFirstOrThrow();
        if (r.version !== b.version) throw new AppError('VERSION_CONFLICT', { details: { currentVersion: r.version } });
        const set: {
          connection_requests_per_day?: number;
          collab_requests_per_day?: number;
          decline_cooldown_days?: number;
          collab_request_expiry_days?: number;
        } = {};
        if (b.connectionRequestsPerDay !== undefined) set.connection_requests_per_day = b.connectionRequestsPerDay;
        if (b.collabRequestsPerDay !== undefined) set.collab_requests_per_day = b.collabRequestsPerDay;
        if (b.declineCooldownDays !== undefined) set.decline_cooldown_days = b.declineCooldownDays;
        if (b.collabRequestExpiryDays !== undefined) set.collab_request_expiry_days = b.collabRequestExpiryDays;
        await trx
          .updateTable('network_settings')
          .set({ ...set, updated_by: staff.userId, version: sql`version + 1` })
          .execute();
        await record(trx, staff, 'network_settings.update', 'network_settings', 'network', meta, {
          reason: b.reason,
          changes: set,
        });
      });
      return network();
    },

    retention() {
      return { note: RETENTION_NOTE, items: RETENTION_POLICY.map((r) => ({ record: r.record, period: r.period })) };
    },
  };
}
export type SettingsService = ReturnType<typeof createSettingsService>;
