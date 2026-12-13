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

export type AuditCategory = 'AUTH' | 'DECISIONS' | 'ENQUIRIES' | 'PRIVACY' | 'SETTINGS' | 'EXPORTS' | 'TEAM';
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
  purpose: 'APPLICATION_PRIVACY' | 'AGE_18_PLUS';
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
