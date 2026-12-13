import type { Db } from '../../db/pool';
import { OPTION_TABLES, type OptionTableName } from '../../db/schema';

// SQL for reference data. Only active rows; districts only when staff show them in forms.

export interface ReferenceRows {
  categories: { id: string; slug: string; label: string }[];
  subcategories: { category_id: string; slug: string; label: string }[];
  options: Record<OptionTableName, { slug: string; label: string }[]>;
  languages: { code: string; label: string; native_label: string }[];
  countries: { code: string; name: string }[];
  states: { gst_state_code: string; name: string; country_code: string }[];
  districts: { slug: string; name: string; name_hi: string | null; gst_state_code: string }[];
}

export function createReferenceRepo(db: Db) {
  const option = (table: OptionTableName) =>
    db.selectFrom(table).select(['slug', 'label']).where('active', '=', true).orderBy('sort_order').execute();

  return {
    async load(): Promise<ReferenceRows> {
      const [categories, subcategories, languages, countries, states, districts, ...opts] = await Promise.all([
        db.selectFrom('categories').select(['id', 'slug', 'label']).where('active', '=', true).orderBy('sort_order').execute(),
        db
          .selectFrom('subcategories')
          .select(['category_id', 'slug', 'label'])
          .where('active', '=', true)
          .orderBy('sort_order')
          .execute(),
        db.selectFrom('languages').select(['code', 'label', 'native_label']).where('active', '=', true).orderBy('sort_order').execute(),
        db.selectFrom('countries').select(['code', 'name']).where('active', '=', true).orderBy('name').execute(),
        db
          .selectFrom('states')
          .select(['gst_state_code', 'name', 'country_code'])
          .where('active', '=', true)
          .where('gst_state_code', 'is not', null)
          .orderBy('name')
          .execute(),
        db
          .selectFrom('districts as d')
          .innerJoin('states as s', 's.id', 'd.state_id')
          .select(['d.slug', 'd.name', 'd.name_hi', 's.gst_state_code'])
          .where('d.active', '=', true)
          .where('d.shown_in_forms', '=', true)
          .where('s.gst_state_code', 'is not', null)
          .orderBy('d.sort_order')
          .execute(),
        ...OPTION_TABLES.map(option),
      ]);
      const options = Object.fromEntries(OPTION_TABLES.map((t, i) => [t, opts[i] ?? []])) as ReferenceRows['options'];
      return {
        categories,
        subcategories,
        options,
        languages,
        countries,
        states: states.map((s) => ({ ...s, gst_state_code: s.gst_state_code as string })),
        districts: districts.map((d) => ({ ...d, gst_state_code: d.gst_state_code as string })),
      };
    },
  };
}
export type ReferenceRepo = ReturnType<typeof createReferenceRepo>;
