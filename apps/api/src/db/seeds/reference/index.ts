import { createHash } from 'node:crypto';
import { sql, type Transaction } from 'kysely';
import type { Db } from '../../pool';
import type { Database, OptionTableName } from '../../schema';
import { COUNTRIES, COUNTRIES_SOURCE } from './countries';
import { CG_DISTRICTS, CG_DISTRICTS_SOURCE } from './districts-cg';
import { POLICY_VERSIONS, REVIEW_RUBRIC } from './platform';
import { GST_STATES, GST_STATES_SOURCE } from './states-in';
import {
  BUDGET_RANGE_OPTIONS,
  CATEGORY_OPTIONS,
  COLLAB_TYPE_OPTIONS,
  CONTENT_PLATFORM_OPTIONS,
  FORMAT_OPTIONS,
  INDUSTRY_OPTIONS,
  LANGUAGES,
  SOCIAL_PLATFORM_OPTIONS,
  SUBCATEGORIES,
  TIMELINE_OPTIONS,
  slugOf,
  type Option,
} from './ui-lists';

// Reference seeds (BUILD_SPEC §6): idempotent and versioned. Each dataset records its version and a checksum of
// its data in reference_seed_runs; an unchanged dataset is skipped. Upserts update labels and order only, so
// staff choices (active, shown_in_forms) survive a re-seed. Seeds never delete or deactivate rows.

type Trx = Transaction<Database>;

export interface Dataset {
  name: string;
  version: string;
  /** Where the data comes from (recorded for audit; official sources carry a URL and retrieval date). */
  source: string;
  data: unknown;
  apply: (trx: Trx) => Promise<void>;
}

async function upsertOptions(trx: Trx, table: OptionTableName | 'categories', rows: Option[]): Promise<void> {
  const t = sql.table(table);
  await sql`
    INSERT INTO ${t} (slug, label, sort_order)
    SELECT * FROM unnest(${rows.map((r) => r.slug)}::text[], ${rows.map((r) => r.label)}::text[], ${rows.map((_, i) => i + 1)}::int[])
    ON CONFLICT (slug) DO UPDATE SET label = EXCLUDED.label, sort_order = EXCLUDED.sort_order
    WHERE (${t}.label, ${t}.sort_order) IS DISTINCT FROM (EXCLUDED.label, EXCLUDED.sort_order)
  `.execute(trx);
}

const optionDataset = (name: OptionTableName, rows: Option[], source: string): Dataset => ({
  name,
  version: '2026-12-12',
  source,
  data: rows,
  apply: (trx) => upsertOptions(trx, name, rows),
});

const subcategoryRows = Object.entries(SUBCATEGORIES).flatMap(([cat, subs]) =>
  subs.map((label, i) => ({ category: slugOf(cat), slug: slugOf(label), label, order: i + 1 }))
);

const districtRows = CG_DISTRICTS.map((d, i) => ({
  slug: slugOf(d.name),
  name: d.name,
  nameHi: d.nameHi,
  aliases: [...d.aliases],
  order: i + 1,
}));

/** In dependency order: parents before children. */
export const DATASETS: Dataset[] = [
  {
    name: 'categories',
    version: '2026-12-12',
    source: 'UI: legacy/landing.html L675 (FRONTEND_CONTRACT §1.4)',
    data: CATEGORY_OPTIONS,
    apply: (trx) => upsertOptions(trx, 'categories', CATEGORY_OPTIONS),
  },
  {
    name: 'subcategories',
    version: '2026-12-12',
    source: 'UI: admin initialData.ts L526–532 (Q32 default)',
    data: subcategoryRows,
    apply: async (trx) => {
      await sql`
        INSERT INTO subcategories (category_id, slug, label, sort_order)
        SELECT c.id, s.slug, s.label, s.ord
        FROM unnest(${subcategoryRows.map((r) => r.category)}::text[], ${subcategoryRows.map((r) => r.slug)}::text[],
                    ${subcategoryRows.map((r) => r.label)}::text[], ${subcategoryRows.map((r) => r.order)}::int[])
             AS s(category, slug, label, ord)
        JOIN categories c ON c.slug = s.category
        ON CONFLICT (category_id, slug) DO UPDATE SET label = EXCLUDED.label, sort_order = EXCLUDED.sort_order
        WHERE (subcategories.label, subcategories.sort_order) IS DISTINCT FROM (EXCLUDED.label, EXCLUDED.sort_order)
      `.execute(trx);
    },
  },
  optionDataset('formats', FORMAT_OPTIONS, 'UI: WS L1428 + "Editing" (Q32 default)'),
  optionDataset('collab_types', COLLAB_TYPE_OPTIONS, 'UI: WS L1427'),
  optionDataset('content_platforms', CONTENT_PLATFORM_OPTIONS, 'UI: WS PLATFORMS'),
  optionDataset('social_platforms', SOCIAL_PLATFORM_OPTIONS, 'Q23 default'),
  optionDataset('industries', INDUSTRY_OPTIONS, 'UI: legacy/landing.html L678'),
  optionDataset('budget_ranges', BUDGET_RANGE_OPTIONS, 'UI: legacy/landing.html L679'),
  optionDataset('timelines', TIMELINE_OPTIONS, 'UI: legacy/landing.html L680'),
  {
    name: 'languages',
    version: '2026-12-12',
    source: 'Q23 default; ISO 639 codes',
    data: LANGUAGES,
    apply: async (trx) => {
      await sql`
        INSERT INTO languages (code, label, native_label, sort_order)
        SELECT * FROM unnest(${LANGUAGES.map((l) => l.code)}::text[], ${LANGUAGES.map((l) => l.label)}::text[],
                             ${LANGUAGES.map((l) => l.nativeLabel)}::text[], ${LANGUAGES.map((_, i) => i + 1)}::int[])
        ON CONFLICT (code) DO UPDATE SET label = EXCLUDED.label, native_label = EXCLUDED.native_label, sort_order = EXCLUDED.sort_order
        WHERE (languages.label, languages.native_label, languages.sort_order)
              IS DISTINCT FROM (EXCLUDED.label, EXCLUDED.native_label, EXCLUDED.sort_order)
      `.execute(trx);
    },
  },
  {
    name: 'countries',
    version: '2026-12-12',
    source: `${COUNTRIES_SOURCE.url} (retrieved ${COUNTRIES_SOURCE.retrievedOn})`,
    data: COUNTRIES,
    apply: async (trx) => {
      await sql`
        INSERT INTO countries (code, name)
        SELECT * FROM unnest(${COUNTRIES.map((c) => c.code)}::text[], ${COUNTRIES.map((c) => c.name)}::text[])
        ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name WHERE countries.name IS DISTINCT FROM EXCLUDED.name
      `.execute(trx);
    },
  },
  {
    name: 'states-in',
    version: '2026-12-12',
    source: `${GST_STATES_SOURCE.url} (retrieved ${GST_STATES_SOURCE.retrievedOn})`,
    data: GST_STATES,
    apply: async (trx) => {
      await sql`
        INSERT INTO states (country_code, name, gst_state_code)
        SELECT 'IN', * FROM unnest(${GST_STATES.map((s) => s.name)}::text[], ${GST_STATES.map((s) => s.gstStateCode)}::text[])
        ON CONFLICT (gst_state_code) DO UPDATE SET name = EXCLUDED.name WHERE states.name IS DISTINCT FROM EXCLUDED.name
      `.execute(trx);
    },
  },
  {
    name: 'review-rubric',
    version: '2026-12-12',
    source: 'Admin panel: initialData.ts L560–565 (founder-authored review checklist)',
    data: REVIEW_RUBRIC,
    apply: async (trx) => {
      await sql`
        INSERT INTO review_rubric_items (key, label, sort_order)
        SELECT * FROM unnest(${REVIEW_RUBRIC.map((r) => r.key)}::text[], ${REVIEW_RUBRIC.map((r) => r.label)}::text[],
                             ${REVIEW_RUBRIC.map((_, i) => i + 1)}::int[])
        ON CONFLICT (key) DO UPDATE SET label = EXCLUDED.label, sort_order = EXCLUDED.sort_order
        WHERE (review_rubric_items.label, review_rubric_items.sort_order) IS DISTINCT FROM (EXCLUDED.label, EXCLUDED.sort_order)
      `.execute(trx);
    },
  },
  {
    name: 'policy-versions',
    version: '2026-12-12',
    source: 'D10: versioned policy records with placeholder text; version string from the landing form',
    data: POLICY_VERSIONS,
    apply: async (trx) => {
      for (const p of POLICY_VERSIONS) {
        // Texts of a published version never change; only new versions are added.
        await sql`
          INSERT INTO policy_versions (version, kind, title, body, effective_at, is_current)
          VALUES (${p.version}, ${p.kind}, ${p.title}, ${p.body}, ${p.effectiveAt}::timestamptz, false)
          ON CONFLICT (version) DO NOTHING
        `.execute(trx);
      }
      const current = POLICY_VERSIONS.filter((p) => p.current);
      for (const p of current) {
        await sql`UPDATE policy_versions SET is_current = false WHERE kind = ${p.kind} AND version <> ${p.version} AND is_current`.execute(trx);
        await sql`UPDATE policy_versions SET is_current = true WHERE version = ${p.version} AND NOT is_current`.execute(trx);
      }
    },
  },
  {
    name: 'districts-cg',
    version: '2026-12-12',
    source: `${CG_DISTRICTS_SOURCE.urls.join(', ')} (retrieved ${CG_DISTRICTS_SOURCE.retrievedOn})`,
    data: districtRows,
    apply: async (trx) => {
      // aliases are passed as one JSON array per district because unnest() of a 2-D array flattens it.
      await sql`
        INSERT INTO districts (state_id, slug, name, name_hi, aliases, sort_order)
        SELECT st.id, d.slug, d.name, d.name_hi, ARRAY(SELECT jsonb_array_elements_text(d.aliases)), d.ord
        FROM unnest(${districtRows.map((d) => d.slug)}::text[], ${districtRows.map((d) => d.name)}::text[],
                    ${districtRows.map((d) => d.nameHi)}::text[], ${districtRows.map((d) => JSON.stringify(d.aliases))}::jsonb[],
                    ${districtRows.map((d) => d.order)}::int[]) AS d(slug, name, name_hi, aliases, ord)
        JOIN states st ON st.gst_state_code = '22'
        ON CONFLICT (state_id, slug) DO UPDATE
          SET name = EXCLUDED.name, name_hi = EXCLUDED.name_hi, aliases = EXCLUDED.aliases, sort_order = EXCLUDED.sort_order
        WHERE (districts.name, districts.name_hi, districts.aliases, districts.sort_order)
              IS DISTINCT FROM (EXCLUDED.name, EXCLUDED.name_hi, EXCLUDED.aliases, EXCLUDED.sort_order)
      `.execute(trx);
    },
  },
];

export const checksumOf = (d: Pick<Dataset, 'version' | 'data'>): string =>
  createHash('sha256').update(JSON.stringify({ version: d.version, data: d.data })).digest('hex');

export interface SeedReport {
  dataset: string;
  version: string;
  status: 'applied' | 'unchanged';
}

/** Applies every changed dataset in one transaction. Safe to run concurrently and repeatedly. */
export async function seedReference(db: Db, datasets: Dataset[] = DATASETS): Promise<SeedReport[]> {
  return db.transaction().execute(async (trx) => {
    await sql`SELECT pg_advisory_xact_lock(hashtext('grovyn.seed-reference'))`.execute(trx);
    const done = new Map(
      (await trx.selectFrom('reference_seed_runs').select(['dataset', 'checksum']).execute()).map((r) => [
        r.dataset,
        r.checksum,
      ])
    );
    const report: SeedReport[] = [];
    for (const d of datasets) {
      const checksum = checksumOf(d);
      if (done.get(d.name) === checksum) {
        report.push({ dataset: d.name, version: d.version, status: 'unchanged' });
        continue;
      }
      await d.apply(trx);
      await trx
        .insertInto('reference_seed_runs')
        .values({ dataset: d.name, version: d.version, checksum })
        .onConflict((oc) =>
          oc.column('dataset').doUpdateSet({ version: d.version, checksum, applied_at: sql<Date>`now()` })
        )
        .execute();
      report.push({ dataset: d.name, version: d.version, status: 'applied' });
    }
    return report;
  });
}
