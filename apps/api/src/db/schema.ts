import type { ColumnType, Generated } from 'kysely';

// Kysely table types, written to match apps/api/migrations. Integration tests query every table through these
// types, so a column that is missing or renamed in the database fails there.

type Timestamps = {
  created_at: ColumnType<Date, never, never>;
  updated_at: ColumnType<Date, never, never>;
};

type OptionTable = Timestamps & {
  id: Generated<string>;
  slug: string;
  label: string;
  sort_order: number;
  active: Generated<boolean>;
};

export type CategoriesTable = OptionTable;
export interface SubcategoriesTable extends OptionTable {
  category_id: string;
}
export type FormatsTable = OptionTable;
export type CollabTypesTable = OptionTable;
export type ContentPlatformsTable = OptionTable;
export type SocialPlatformsTable = OptionTable;
export type IndustriesTable = OptionTable;
export type BudgetRangesTable = OptionTable;
export type TimelinesTable = OptionTable;

export interface LanguagesTable extends Timestamps {
  code: string;
  label: string;
  native_label: string;
  sort_order: number;
  active: Generated<boolean>;
}

export interface CountriesTable extends Timestamps {
  code: string;
  name: string;
  active: Generated<boolean>;
}

export interface StatesTable extends Timestamps {
  id: Generated<string>;
  country_code: string;
  name: string;
  gst_state_code: string | null;
  active: Generated<boolean>;
}

export interface DistrictsTable extends Timestamps {
  id: Generated<string>;
  state_id: string;
  slug: string;
  name: string;
  name_hi: string | null;
  aliases: Generated<string[]>;
  shown_in_forms: Generated<boolean>;
  sort_order: number;
  active: Generated<boolean>;
}

export interface ReferenceSeedRunsTable {
  dataset: string;
  version: string;
  checksum: string;
  applied_at: Generated<Date>;
}

export type JobStatus = 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'DEAD';
export interface JobsTable extends Timestamps {
  id: Generated<string>;
  type: string;
  payload: ColumnType<unknown, string | undefined, string>;
  status: Generated<JobStatus>;
  run_at: Generated<Date>;
  attempts: Generated<number>;
  max_attempts: Generated<number>;
  locked_at: Date | null;
  locked_by: string | null;
  last_error: string | null;
  dedupe_key: string | null;
  finished_at: Date | null;
}

export interface Database {
  categories: CategoriesTable;
  subcategories: SubcategoriesTable;
  formats: FormatsTable;
  collab_types: CollabTypesTable;
  content_platforms: ContentPlatformsTable;
  social_platforms: SocialPlatformsTable;
  industries: IndustriesTable;
  budget_ranges: BudgetRangesTable;
  timelines: TimelinesTable;
  languages: LanguagesTable;
  countries: CountriesTable;
  states: StatesTable;
  districts: DistrictsTable;
  reference_seed_runs: ReferenceSeedRunsTable;
  jobs: JobsTable;
}

/** The simple option lists share one shape and one seeding/serialising path. */
export const OPTION_TABLES = [
  'formats',
  'collab_types',
  'content_platforms',
  'social_platforms',
  'industries',
  'budget_ranges',
  'timelines',
] as const satisfies readonly (keyof Database)[];
export type OptionTableName = (typeof OPTION_TABLES)[number];
