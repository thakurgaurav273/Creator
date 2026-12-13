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

/* ---------- Identity and platform (0004) ---------- */

type Created = { created_at: ColumnType<Date, never, never> };
type Json<T = unknown> = ColumnType<T, string | undefined, string>;
/** A nullable jsonb column: insert/update take a JSON string or null. */
type NullableJson<T> = ColumnType<T | null, string | null | undefined, string | null>;

export type UserStatus = 'ACTIVE' | 'LOCKED' | 'SUSPENDED' | 'DELETION_PENDING' | 'DELETED';
export interface UsersTable extends Timestamps {
  id: Generated<string>;
  email: string;
  password_hash: string | null;
  email_verified_at: Date | null;
  status: Generated<UserStatus>;
  timezone: Generated<string>;
  last_login_at: Date | null;
  password_changed_at: Date | null;
  version: Generated<number>;
}

export type SessionKind = 'CREATOR' | 'STAFF';
export interface SessionsTable extends Created {
  id: Generated<string>;
  user_id: string;
  kind: SessionKind;
  token_hash: Buffer;
  last_seen_at: Generated<Date>;
  idle_expires_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
  revoke_reason: string | null;
  ip_hash: Buffer | null;
  user_agent: string | null;
  mfa_verified_at: Date | null;
  step_up_until: Date | null;
}

export type StaffStatus = 'INVITED' | 'ACTIVE' | 'SUSPENDED';
export interface StaffMembersTable extends Timestamps {
  user_id: string;
  name: string;
  roles: string[];
  status: Generated<StaffStatus>;
  totp_secret_encrypted: string | null;
  totp_pending_secret_encrypted: string | null;
  mfa_enabled_at: Date | null;
  totp_last_step: ColumnType<string | null, number | string | null, number | string | null>;
  invited_by: string | null;
}

export interface StaffLoginEventsTable {
  id: Generated<string>;
  user_id: string | null;
  email_hash: Buffer;
  success: boolean;
  step: 'PASSWORD' | 'MFA' | 'INVITE';
  reason: string | null;
  ip_hash: Buffer | null;
  user_agent: string | null;
  at: Generated<Date>;
}

export interface PolicyVersionsTable extends Timestamps {
  version: string;
  kind: 'PRIVACY';
  title: string;
  body: string;
  effective_at: Date;
  is_current: Generated<boolean>;
}

export type AuditCategory = 'AUTH' | 'DECISIONS' | 'ENQUIRIES' | 'PRIVACY' | 'SETTINGS' | 'EXPORTS' | 'TEAM' | 'PROFILES';
export type ActorType = 'STAFF' | 'CREATOR' | 'APPLICANT' | 'SYSTEM';
export interface AuditLogTable {
  id: Generated<string>;
  at: Generated<Date>;
  actor_type: ActorType;
  actor_user_id: string | null;
  category: AuditCategory;
  action: string;
  subject_type: string | null;
  subject_id: string | null;
  details: Json<Record<string, unknown>>;
  ip_hash: Buffer | null;
  request_id: string | null;
}

export interface IdempotencyKeysTable extends Created {
  scope: string;
  key: string;
  request_hash: Buffer;
  response_status: number;
  response_body: Json;
  expires_at: Date;
}

export interface RateLimitBucketsTable {
  key: string;
  window_start: Date;
  count: number;
}

export type EmailStatus = 'QUEUED' | 'SENT' | 'FAILED' | 'BOUNCED' | 'COMPLAINED' | 'SKIPPED';
export interface EmailLogTable extends Timestamps {
  id: Generated<string>;
  template: string;
  template_version: number;
  to_hash: Buffer;
  to_masked: string;
  status: Generated<EmailStatus>;
  attempts: Generated<number>;
  last_error: string | null;
  provider: string | null;
  provider_message_id: string | null;
  related_type: string | null;
  related_id: string | null;
  job_id: string | null;
  sent_at: Date | null;
}

/* ---------- Admission (0005) ---------- */

export interface ReviewRubricItemsTable extends Timestamps {
  key: string;
  label: string;
  sort_order: number;
  active: Generated<boolean>;
}

export type DbApplicationState =
  | 'APPLICATION_SUBMITTED'
  | 'UNDER_REVIEW'
  | 'ADDITIONAL_INFORMATION_REQUIRED'
  | 'WAITING_FOR_CAPACITY'
  | 'APPROVED'
  | 'REJECTED'
  | 'ACTIVATED';
export type LocationKind = 'CG_DISTRICT' | 'ELSEWHERE_IN_INDIA' | 'OUTSIDE_INDIA';
export interface ApplicationsTable extends Timestamps {
  id: Generated<string>;
  reference: string;
  submission_id: string;
  email: string;
  state: Generated<DbApplicationState>;
  full_name: string;
  category_id: string;
  location_kind: LocationKind;
  district_id: string | null;
  city: string | null;
  instagram: string | null;
  other_link: string | null;
  intro: string | null;
  phone_encrypted: string | null;
  age_confirmed: boolean;
  source: Generated<'landing'>;
  ip_hash: Buffer | null;
  submitted_at: Generated<Date>;
  email_confirmed_at: Date | null;
  assignee_user_id: string | null;
  rubric: Json<Record<string, boolean>>;
  duplicate_of: string | null;
  info_request_message: string | null;
  info_requested_at: Date | null;
  info_response: Json<{ displayName: string; city: string; link: string; note: string } | null>;
  info_responded_at: Date | null;
  decided_by: string | null;
  decided_at: Date | null;
  rejection_reason: string | null;
  decision_message: string | null;
  can_reapply: boolean | null;
  resubmit_after: ColumnType<string | null, string | null, string | null>;
  approved_at: Date | null;
  user_id: string | null;
  activated_at: Date | null;
  version: Generated<number>;
}

export interface ApplicationEventsTable {
  id: Generated<string>;
  application_id: string;
  at: Generated<Date>;
  action: string;
  from_state: string | null;
  to_state: string | null;
  actor_type: 'APPLICANT' | 'STAFF' | 'SYSTEM';
  actor_user_id: string | null;
  note: string | null;
}

export interface ApplicationNotesTable extends Created {
  id: Generated<string>;
  application_id: string;
  author_user_id: string | null;
  body: string;
}

export interface AdmissionSettingsTable extends Timestamps {
  id: Generated<boolean>;
  applications_open: boolean;
  onboarding_open: boolean;
  waiting_room_on: boolean;
  max_active_onboarding: number;
  per_minute: number;
  per_hour: number;
  batch: number;
  resubmit_cooldown_days: number;
  version: Generated<number>;
  updated_by: string | null;
}

export interface AdmissionSlotsTable {
  id: Generated<string>;
  application_id: string;
  status: Generated<'ACTIVE' | 'COMPLETED' | 'EXPIRED'>;
  admitted_at: Generated<Date>;
  expires_at: Date;
  ended_at: Date | null;
}

export type TokenPurpose =
  | 'APPLICATION_CONFIRM'
  | 'APPLICATION_STATUS'
  | 'CLAIM'
  | 'PASSWORD_RESET'
  | 'EMAIL_CHANGE'
  | 'STAFF_INVITE';
export interface AuthTokensTable extends Created {
  id: Generated<string>;
  purpose: TokenPurpose;
  token_hash: Buffer;
  user_id: string | null;
  application_id: string | null;
  email: string;
  payload: Json<Record<string, string>>;
  expires_at: Date;
  used_at: Date | null;
}

export interface ConsentsTable {
  id: Generated<string>;
  user_id: string | null;
  application_id: string | null;
  email: string | null;
  purpose: 'APPLICATION_PRIVACY' | 'AGE_18_PLUS' | 'PROFILE_PUBLICATION';
  policy_version: string;
  granted_at: Generated<Date>;
  withdrawn_at: Date | null;
  ip_hash: Buffer | null;
}

export interface Database {
  users: UsersTable;
  sessions: SessionsTable;
  staff_members: StaffMembersTable;
  staff_login_events: StaffLoginEventsTable;
  policy_versions: PolicyVersionsTable;
  audit_log: AuditLogTable;
  idempotency_keys: IdempotencyKeysTable;
  rate_limit_buckets: RateLimitBucketsTable;
  email_log: EmailLogTable;
  review_rubric_items: ReviewRubricItemsTable;
  applications: ApplicationsTable;
  application_events: ApplicationEventsTable;
  application_notes: ApplicationNotesTable;
  admission_settings: AdmissionSettingsTable;
  admission_slots: AdmissionSlotsTable;
  auth_tokens: AuthTokensTable;
  consents: ConsentsTable;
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
  creators: CreatorsTable;
  creator_subcategories: { creator_id: string; subcategory_id: string };
  creator_formats: { creator_id: string; format_id: string };
  creator_collab_types: { creator_id: string; collab_type_id: string };
  creator_languages: { creator_id: string; language_code: string; sort_order: Generated<number> };
  profile_events: ProfileEventsTable;
  profile_edits: ProfileEditsTable;
  media_assets: MediaAssetsTable;
  social_accounts: SocialAccountsTable;
  bio_links: BioLinksTable;
  audience_snapshots: AudienceSnapshotsTable;
  services: ServicesTable;
  portfolio_items: PortfolioItemsTable;
  media_kits: MediaKitsTable;
  profile_view_daily: ProfileViewDailyTable;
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

// ---------------------------------------------------------------------------------------------------------------
// P3 profile and presence (migration 0006).

/** DATE columns are read as 'YYYY-MM-DD' strings (pool.ts type parser), written as strings. */
type DateCol = ColumnType<string, string, string>;
type NullableDateCol = ColumnType<string | null, string | null | undefined, string | null>;
type BigintCol = ColumnType<string, number | string | bigint, number | string | bigint>;
type NullableBigintCol = ColumnType<string | null, number | string | bigint | null | undefined, number | string | bigint | null>;

export type DbProfileStatus = 'DRAFT' | 'IN_REVIEW' | 'CHANGES_REQUESTED' | 'PUBLISHED' | 'HIDDEN_BY_CREATOR' | 'HIDDEN_BY_ADMIN';

export interface CreatorsTable extends Timestamps {
  id: Generated<string>;
  user_id: string;
  application_id: string | null;
  slug: string;
  display_name: string;
  full_name: string | null;
  headline: string | null;
  bio: string | null;
  city: string | null;
  district_id: string | null;
  state_id: string | null;
  country_code: string | null;
  primary_category_id: string | null;
  availability: Generated<'OPEN' | 'LIMITED' | 'NOT_AVAILABLE'>;
  profile_status: Generated<DbProfileStatus>;
  publication_consent_at: Date | null;
  submitted_for_review_at: Date | null;
  reviewed_by_grovyn_at: Date | null;
  reviewed_by: string | null;
  review_message: string | null;
  first_published_at: Date | null;
  published_at: Date | null;
  public_updated_at: Generated<Date>;
  hidden_reason: string | null;
  founding_badge_at: Date | null;
  founding_badge_by: string | null;
  made_with_grovyn: Generated<boolean>;
  show_rates: Generated<boolean>;
  visibility: ColumnType<Record<string, boolean>, string | undefined, string>;
  avatar_media_id: string | null;
  cover_media_id: string | null;
  phone_encrypted: string | null;
  version: Generated<number>;
}

export interface ProfileEventsTable extends Created {
  id: Generated<string>;
  creator_id: string;
  action: string;
  from_status: string;
  to_status: string;
  actor_type: 'CREATOR' | 'STAFF' | 'SYSTEM';
  actor_user_id: string | null;
  message: string | null;
}

export interface ProfileEditsTable {
  id: Generated<string>;
  creator_id: string;
  field: string;
  from_value: Json;
  to_value: Json;
  edited_at: Generated<Date>;
  reviewed_at: Date | null;
  reviewed_by: string | null;
}

export type MediaPurpose = 'AVATAR' | 'COVER' | 'PORTFOLIO';
export type MediaStatus = 'PENDING' | 'PROCESSING' | 'READY' | 'REJECTED';
export interface MediaVariant {
  key: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
}
export interface MediaAssetsTable extends Timestamps {
  id: Generated<string>;
  owner_creator_id: string;
  purpose: MediaPurpose;
  storage_key: string;
  declared_mime: string;
  declared_bytes: number;
  mime: string | null;
  bytes: number | null;
  width: number | null;
  height: number | null;
  sha256: Buffer | null;
  status: Generated<MediaStatus>;
  reject_reason: string | null;
  variants: ColumnType<Record<string, MediaVariant>, string | undefined, string>;
  upload_expires_at: Date;
  confirmed_at: Date | null;
  processed_at: Date | null;
  deleted_at: Date | null;
}

export interface SocialAccountsTable extends Timestamps {
  id: Generated<string>;
  creator_id: string;
  platform_id: string;
  handle: string | null;
  url: string;
  show_on_profile: Generated<boolean>;
  ownership_status: Generated<'ADDED_BY_CREATOR' | 'OWNERSHIP_CHECKED'>;
  ownership_method: string | null;
  ownership_checked_by: string | null;
  ownership_checked_at: Date | null;
  follower_count: NullableBigintCol;
  follower_source: 'SELF_REPORTED' | null;
  follower_as_of: NullableDateCol;
  is_primary: Generated<boolean>;
  sort_order: Generated<number>;
}

export interface BioLinksTable extends Timestamps {
  id: Generated<string>;
  creator_id: string;
  title: string;
  url: string;
  enabled: Generated<boolean>;
  sort_order: Generated<number>;
}

export interface AudienceSnapshotsTable extends Timestamps {
  id: Generated<string>;
  creator_id: string;
  platform_id: string | null;
  source: Generated<'SELF_REPORTED'>;
  source_note: string | null;
  as_of: DateCol;
  rows: Json<{ label: string; value: string }[]>;
  top_cities: NullableJson<{ label: string; value: string }[]>;
  age_bands: NullableJson<{ label: string; value: string }[]>;
  gender_split: NullableJson<{ label: string; value: string }[]>;
}

export interface ServicesTable extends Timestamps {
  id: Generated<string>;
  creator_id: string;
  name: string;
  description: string | null;
  platform_id: string | null;
  format_id: string | null;
  rate_min_paise: NullableBigintCol;
  rate_max_paise: NullableBigintCol;
  currency: Generated<string>;
  rate_visibility: Generated<'PRIVATE' | 'PUBLIC_RANGE'>;
  turnaround_days: number | null;
  includes: Json<string[]>;
  sort_order: Generated<number>;
  active: Generated<boolean>;
}

export interface PortfolioItemsTable extends Timestamps {
  id: Generated<string>;
  creator_id: string;
  kind: 'REEL' | 'YOUTUBE' | 'PHOTO' | 'LINK';
  title: string;
  description: string | null;
  brand_name: string | null;
  url: string | null;
  media_id: string | null;
  views: NullableBigintCol;
  views_recorded_on: NullableDateCol;
  views_source: Generated<'SELF_REPORTED'>;
  is_featured: Generated<boolean>;
  is_case_study: Generated<boolean>;
  collaboration_id: string | null;
  visibility: Generated<'PUBLIC' | 'PRIVATE'>;
  sort_order: Generated<number>;
  published_on: NullableDateCol;
}

export interface MediaKitsTable extends Timestamps {
  creator_id: string;
  sections: ColumnType<Record<string, boolean>, string | undefined, string>;
  theme: Generated<'PAPER'>;
  share_token_hash: Buffer | null;
  share_enabled: Generated<boolean>;
  share_created_at: Date | null;
  last_shared_at: Date | null;
  version: Generated<number>;
}

export interface ProfileViewDailyTable {
  creator_id: string;
  day: DateCol;
  profile_views: Generated<number>;
  portfolio_views: Generated<number>;
  shares: Generated<number>;
  enquiry_clicks: Generated<number>;
  referrers: ColumnType<Record<string, number>, string | undefined, string>;
}

export type { BigintCol, DateCol };
