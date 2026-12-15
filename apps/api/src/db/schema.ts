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
  suspended_at: Date | null;
  suspended_by: string | null;
  suspended_reason: string | null;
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

export type AuditCategory =
  | 'AUTH'
  | 'DECISIONS'
  | 'ENQUIRIES'
  | 'PRIVACY'
  | 'SETTINGS'
  | 'EXPORTS'
  | 'TEAM'
  | 'PROFILES'
  | 'MONEY';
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

export interface EmailSuppressionsTable {
  to_hash: Buffer;
  scope: 'ALL' | 'NON_ESSENTIAL';
  reason: 'BOUNCED' | 'COMPLAINED' | 'UNSUBSCRIBED';
  source_email_log_id: string | null;
  created_at: Generated<Date>;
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
  purpose: 'APPLICATION_PRIVACY' | 'AGE_18_PLUS' | 'PROFILE_PUBLICATION' | 'PRIVACY_POLICY';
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
  brands: BrandsTable;
  brand_contacts: BrandContactsTable;
  brand_enquiries: BrandEnquiriesTable;
  brand_enquiry_creators: BrandEnquiryCreatorsTable;
  reports: ReportsTable;
  deals: DealsTable;
  deal_activities: DealActivitiesTable;
  collaborations: CollaborationsTable;
  deliverables: DeliverablesTable;
  deliverable_revisions: DeliverableRevisionsTable;
  usage_rights: UsageRightsTable;
  exclusivities: ExclusivitiesTable;
  barter_items: BarterItemsTable;
  campaign_metrics: CampaignMetricsTable;
  content_plan_items: ContentPlanItemsTable;
  tasks: TasksTable;
  setup_call_requests: SetupCallRequestsTable;
  creator_payment_details: CreatorPaymentDetailsTable;
  invoice_number_counters: InvoiceNumberCountersTable;
  invoices: InvoicesTable;
  invoice_line_items: InvoiceLineItemsTable;
  payments: PaymentsTable;
  expenses: ExpensesTable;
  reminders: RemindersTable;
  featured_creators: FeaturedCreatorsTable;
  network_settings: NetworkSettingsTable;
  connections: ConnectionsTable;
  saved_creators: SavedCreatorsTable;
  blocks: BlocksTable;
  collab_requests: CollabRequestsTable;
  brand_enquiry_requested_creators: { enquiry_id: string; creator_id: string };
  brand_enquiry_events: BrandEnquiryEventsTable;
  brand_enquiry_notes: BrandEnquiryNotesTable;
  blocked_enquiry_emails: BlockedEnquiryEmailsTable;
  notifications: NotificationsTable;
  notification_preferences: NotificationPreferencesTable;
  feature_flags: FeatureFlagsTable;
  invite_codes: InviteCodesTable;
  email_suppressions: EmailSuppressionsTable;
  platform_settings: PlatformSettingsTable;
  message_templates: MessageTemplatesTable;
  creator_notes: CreatorNotesTable;
  privacy_requests: PrivacyRequestsTable;
  feedback: FeedbackTable;
  feature_interest: FeatureInterestTable;
  opportunities: OpportunitiesTable;
  opportunity_applications: OpportunityApplicationsTable;
  safety_cases: SafetyCasesTable;
  safety_case_reports: { case_id: string; report_id: string };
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
  follow_up_days: Generated<number>;
  pay_within_days: Generated<number>;
  setup_shared_at: Date | null;
  setup_hidden_at: Date | null;
  invoice_prefix: Generated<string>;
  gst_registered: Generated<boolean>;
  gst_state_code: string | null;
  business_name: string | null;
  billing_address: string | null;
  pan_encrypted: string | null;
  gstin_encrypted: string | null;
  search_text: Generated<string>;
  search_keys: Generated<string>;
  search_name: Generated<string>;
  search_stale: Generated<boolean>;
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
  ownership_note: string | null;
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

// ---------------------------------------------------------------------------------------------------------------
// P4 workspace core (migration 0007).

type Link = { name: string; url: string };

export interface BrandsTable extends Timestamps {
  id: Generated<string>;
  creator_id: string;
  name: string;
  website: string | null;
  industry: string | null;
  city: string | null;
  instagram_handle: string | null;
  source: Generated<string>;
  relationship: Generated<string>;
  notes: string | null;
  tags: Generated<string[]>;
  gst_state_code: string | null;
  billing_address: string | null;
  gstin: string | null;
  version: Generated<number>;
  deleted_at: Date | null;
}

export interface BrandContactsTable extends Timestamps {
  id: Generated<string>;
  brand_id: string;
  creator_id: string;
  name: string;
  role: string | null;
  channel: Generated<string>;
  value: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  is_primary: Generated<boolean>;
}

export interface BrandEnquiriesTable extends Timestamps {
  id: Generated<string>;
  submission_id: string;
  org_name: string;
  contact_name: string;
  email: string;
  phone_encrypted: string | null;
  website: string | null;
  city: string | null;
  industry_id: string | null;
  creator_category_id: string | null;
  budget_range_id: string | null;
  timeline_id: string | null;
  brief: string;
  status: Generated<string>;
  owner_staff_id: string | null;
  follow_up_on: NullableDateCol;
  routed_at: Date | null;
  ip_hash: Buffer | null;
  version: Generated<number>;
  reference: Generated<string>;
  source: Generated<'landing' | 'directory' | 'staff'>;
  consent_version: string | null;
  close_reason: string | null;
  contacted_at: Date | null;
  closed_at: Date | null;
  blocked: Generated<boolean>;
}

export interface BrandEnquiryCreatorsTable extends Timestamps {
  id: Generated<string>;
  enquiry_id: string;
  creator_id: string;
  routed_at: Generated<Date>;
  routed_by: string | null;
  creator_status: Generated<string>;
  decline_reason: string | null;
  responded_at: Date | null;
  deal_id: string | null;
}

export interface ReportsTable extends Timestamps {
  id: Generated<string>;
  reporter_user_id: string | null;
  reporter_email: string | null;
  target_type: string;
  target_id: string;
  reason: string;
  details: string | null;
  status: Generated<string>;
  reporter_ip_hash: Buffer | null;
  resolution_note: string | null;
  resolved_by: string | null;
}

export interface DealsTable extends Timestamps {
  id: Generated<string>;
  creator_id: string;
  brand_id: string;
  title: string;
  services_text: string | null;
  stage: string;
  source: string;
  estimated_value_paise: NullableBigintCol;
  currency: Generated<string>;
  expected_close_on: NullableDateCol;
  next_follow_up_on: NullableDateCol;
  last_contact_at: Date | null;
  lost_reason: string | null;
  won_at: Date | null;
  lost_at: Date | null;
  collaboration_id: string | null;
  brand_enquiry_id: string | null;
  notes: string | null;
  links: ColumnType<Link[], string | undefined, string>;
  version: Generated<number>;
  deleted_at: Date | null;
}

export interface DealActivitiesTable extends Created {
  id: Generated<string>;
  deal_id: string;
  creator_id: string;
  kind: string;
  body: string | null;
  from_stage: string | null;
  to_stage: string | null;
  at: Generated<Date>;
}

export interface CollaborationsTable extends Timestamps {
  id: Generated<string>;
  creator_id: string;
  deal_id: string | null;
  brand_id: string | null;
  partner_creator_id: string | null;
  collab_request_id: string | null;
  title: string;
  status: Generated<string>;
  brief: string | null;
  references: ColumnType<Link[], string | undefined, string>;
  agreed_fee_paise: ColumnType<string, number | string | bigint | undefined, number | string | bigint>;
  currency: Generated<string>;
  default_revision_limit: Generated<number>;
  contract_status: Generated<string>;
  contract_link: string | null;
  advance_pct: Generated<number>;
  pay_within_days: Generated<number>;
  start_on: NullableDateCol;
  end_on: NullableDateCol;
  completed_at: Date | null;
  cancelled_at: Date | null;
  version: Generated<number>;
}

export interface DeliverablesTable extends Timestamps {
  id: Generated<string>;
  collaboration_id: string;
  creator_id: string;
  title: string;
  platform: Generated<string>;
  quantity: Generated<number>;
  due_on: NullableDateCol;
  publish_by_on: NullableDateCol;
  status: Generated<string>;
  revision_limit: Generated<number>;
  live_url: string | null;
  published_at: Date | null;
  notes: string | null;
  sort_order: Generated<number>;
}

export interface DeliverableRevisionsTable extends Created {
  id: Generated<string>;
  deliverable_id: string;
  creator_id: string;
  note: string;
  requested_at: Generated<Date>;
}

export interface UsageRightsTable extends Timestamps {
  id: Generated<string>;
  collaboration_id: string;
  creator_id: string;
  scope_text: string;
  channels: Generated<string[]>;
  paid_usage: Generated<boolean>;
  territory: string | null;
  starts_on: DateCol;
  months: number;
  ends_on: DateCol;
  notes: string | null;
}

export interface ExclusivitiesTable extends Timestamps {
  id: Generated<string>;
  collaboration_id: string;
  creator_id: string;
  text: string;
  category: string | null;
  starts_on: NullableDateCol;
  ends_on: NullableDateCol;
}

export interface BarterItemsTable extends Timestamps {
  id: Generated<string>;
  collaboration_id: string;
  creator_id: string;
  item: string;
  value_paise: ColumnType<string, number | string | bigint | undefined, number | string | bigint>;
  received: Generated<boolean>;
  received_on: NullableDateCol;
}

export interface CampaignMetricsTable extends Timestamps {
  id: Generated<string>;
  collaboration_id: string;
  creator_id: string;
  deliverable_id: string | null;
  metric: string;
  value: BigintCol;
  recorded_on: DateCol;
  source: Generated<string>;
}

export interface ContentPlanItemsTable extends Timestamps {
  id: Generated<string>;
  creator_id: string;
  title: string;
  stage: Generated<string>;
  platform: Generated<string>;
  planned_on: NullableDateCol;
  caption: string | null;
  reference_url: string | null;
  collaboration_id: string | null;
  portfolio_item_id: string | null;
  published_at: Date | null;
  version: Generated<number>;
}

export interface TasksTable extends Timestamps {
  id: Generated<string>;
  creator_id: string;
  kind: string;
  title: string;
  sub: string | null;
  due_on: NullableDateCol;
  status: Generated<string>;
  snoozed_until: NullableDateCol;
  source_type: string | null;
  source_id: string | null;
  dedupe_key: string | null;
  fingerprint: string | null;
  is_auto: Generated<boolean>;
  closed_by: string | null;
  completed_at: Date | null;
}

export interface SetupCallRequestsTable extends Timestamps {
  id: Generated<string>;
  creator_id: string;
  mode: string;
  time_slot: string;
  phone_encrypted: string;
  note: string | null;
  status: Generated<string>;
  seen_at: Date | null;
}

// ---- 0008 money ----
type PaiseCol = ColumnType<string, number | string | bigint | undefined, number | string | bigint>;

export interface CreatorPaymentDetailsTable extends Timestamps {
  creator_id: string;
  upi_id: string | null;
  account_holder: string | null;
  bank_name: string | null;
  account_number_encrypted: string | null;
  account_last4: string | null;
  ifsc: string | null;
  version: Generated<number>;
}

export interface InvoiceNumberCountersTable {
  creator_id: string;
  fy: string;
  next_value: number;
}

export interface InvoicesTable extends Timestamps {
  id: Generated<string>;
  creator_id: string;
  collaboration_id: string | null;
  brand_id: string | null;
  kind: Generated<string>;
  client_name: string;
  client_address: string | null;
  client_gstin: string | null;
  client_state_code: string | null;
  number: string | null;
  fy: string | null;
  seq: number | null;
  issue_date: NullableDateCol;
  due_date: DateCol;
  currency: Generated<string>;
  subtotal_paise: PaiseCol;
  gst_rate_bp: Generated<number>;
  gst_type: Generated<string>;
  cgst_paise: PaiseCol;
  sgst_paise: PaiseCol;
  igst_paise: PaiseCol;
  total_paise: PaiseCol;
  tds_rate_bp: Generated<number>;
  tds_section: string | null;
  status: Generated<string>;
  issued_at: Date | null;
  voided_at: Date | null;
  void_reason: string | null;
  notes: string | null;
  version: Generated<number>;
}

export interface InvoiceLineItemsTable extends Created {
  id: Generated<string>;
  invoice_id: string;
  position: number;
  description: string;
  quantity: Generated<number>;
  unit_price_paise: BigintCol;
  amount_paise: BigintCol;
}

export interface PaymentsTable extends Created {
  id: Generated<string>;
  creator_id: string;
  invoice_id: string;
  amount_paise: BigintCol;
  tds_deducted_paise: PaiseCol;
  received_on: DateCol;
  method: Generated<string>;
  reference: string | null;
  notes: string | null;
}

export interface ExpensesTable extends Timestamps {
  id: Generated<string>;
  creator_id: string;
  spent_on: DateCol;
  description: string;
  amount_paise: BigintCol;
  collaboration_id: string | null;
}

export interface RemindersTable extends Timestamps {
  id: Generated<string>;
  creator_id: string;
  target_type: Generated<string>;
  target_id: string;
  channel: string;
  remind_at: Date;
  sent_at: Date | null;
  note: string | null;
}

export type { BigintCol, DateCol };

// ---- 0009 network ---------------------------------------------------------------------------------------------

export interface FeaturedCreatorsTable extends Timestamps {
  id: Generated<string>;
  creator_id: string;
  placement: Generated<'DIRECTORY'>;
  reason: string;
  /** DATE: read as 'YYYY-MM-DD'. */
  starts_on: string;
  ends_on: string | null;
  created_by: string | null;
  ended_at: Date | null;
  ended_by: string | null;
  end_reason: string | null;
}

export interface NetworkSettingsTable extends Timestamps {
  id: Generated<boolean>;
  connection_requests_per_day: Generated<number>;
  collab_requests_per_day: Generated<number>;
  decline_cooldown_days: Generated<number>;
  collab_request_expiry_days: Generated<number>;
  version: Generated<number>;
  updated_by: string | null;
}

export interface ConnectionsTable extends Timestamps {
  id: Generated<string>;
  requester_id: string;
  addressee_id: string;
  status: Generated<'PENDING' | 'ACCEPTED' | 'DECLINED' | 'WITHDRAWN' | 'REMOVED'>;
  note: string | null;
  responded_at: Date | null;
  ended_at: Date | null;
  ended_by: string | null;
}

export interface SavedCreatorsTable {
  creator_id: string;
  saved_creator_id: string;
  created_at: ColumnType<Date, never, never>;
}

export interface BlocksTable {
  blocker_id: string;
  blocked_id: string;
  created_at: ColumnType<Date, never, never>;
}

export interface CollabRequestsTable extends Timestamps {
  id: Generated<string>;
  requester_id: string;
  recipient_id: string;
  kind: string;
  idea: string;
  timing: Generated<string>;
  budget: string;
  status: Generated<'PENDING' | 'ACCEPTED' | 'DECLINED' | 'WITHDRAWN' | 'EXPIRED'>;
  responded_at: Date | null;
}

// ---------------------------------------------------------------------------------------------------------------
// P7 platform (migration 0010).

export interface BrandEnquiryEventsTable {
  id: Generated<string>;
  enquiry_id: string;
  at: Generated<Date>;
  action: string;
  from_status: string | null;
  to_status: string | null;
  actor_user_id: string | null;
  note: string | null;
}

export interface BrandEnquiryNotesTable extends Created {
  id: Generated<string>;
  enquiry_id: string;
  author_user_id: string | null;
  body: string;
}

export interface BlockedEnquiryEmailsTable extends Created {
  email: string;
  reason: string;
  blocked_by: string | null;
}

export type DbNotificationType = 'BRAND_ENQUIRY' | 'NETWORK_REQUEST' | 'FOLLOW_UP' | 'DEADLINE' | 'INVOICE_DUE';
export interface NotificationsTable extends Created {
  id: Generated<string>;
  user_id: string;
  type: DbNotificationType;
  title: string;
  body: string | null;
  link: string | null;
  dedupe_key: string | null;
  shown: Generated<boolean>;
  emailed: Generated<boolean>;
  read_at: Date | null;
}

export interface NotificationPreferencesTable {
  user_id: string;
  type: DbNotificationType;
  in_app: boolean;
  email: boolean;
  updated_at: Generated<Date>;
}

export interface FeatureFlagsTable extends Timestamps {
  key: string;
  kind: 'KILL_SWITCH' | 'FEATURE';
  description: string;
  enabled: boolean;
  user_ids: Generated<string[]>;
  version: Generated<number>;
  updated_by: string | null;
}

export interface InviteCodesTable extends Timestamps {
  id: Generated<string>;
  code_hash: Buffer;
  code_hint: string;
  label: string;
  cohort: Generated<string>;
  expires_at: Date;
  revoked_at: Date | null;
  revoked_by: string | null;
  used_at: Date | null;
  used_by_application_id: string | null;
  created_by: string | null;
}

export interface PlatformSettingsTable extends Timestamps {
  id: Generated<boolean>;
  profile_review: Generated<boolean>;
  guidelines: string;
  deletion_grace_days: Generated<number>;
  export_link_days: Generated<number>;
  privacy_target_days: Generated<number>;
  version: Generated<number>;
  updated_by: string | null;
}

export interface MessageTemplatesTable extends Timestamps {
  kind: 'REJECTION' | 'INFO_REQUEST';
  key: string;
  label: string;
  body: string;
  sort_order: Generated<number>;
  updated_by: string | null;
}

export interface CreatorNotesTable extends Created {
  id: Generated<string>;
  creator_id: string;
  author_user_id: string | null;
  body: string;
}

export type DbPrivacyKind = 'EXPORT' | 'DELETE' | 'CORRECTION';
export type DbPrivacyStatus = 'OPEN' | 'IN_PROGRESS' | 'ON_HOLD' | 'COMPLETED' | 'CANCELLED';
export type DbIdCheck = 'PENDING' | 'SIGNED_IN' | 'EMAIL_LINK' | 'SUPPORT_CALL';
export interface PrivacyRequestsTable extends Timestamps {
  id: Generated<string>;
  reference: Generated<string>;
  user_id: string | null;
  email_masked: string;
  kind: DbPrivacyKind;
  status: Generated<DbPrivacyStatus>;
  id_check: Generated<DbIdCheck>;
  details: string | null;
  owner_user_id: string | null;
  hold_reason: string | null;
  resolution: string | null;
  due_by: DateCol;
  scheduled_for: Date | null;
  artifact_key: string | null;
  artifact_bytes: number | null;
  artifact_expires_at: Date | null;
  completed_at: Date | null;
  version: Generated<number>;
}

export interface FeedbackTable extends Created {
  id: Generated<string>;
  user_id: string;
  kind: 'IDEA' | 'BROKEN' | 'CONFUSING' | 'LOVE';
  message: string;
  contact_ok: boolean;
  route: string | null;
  app_version: string | null;
  user_agent: string | null;
  seen_at: Date | null;
}

export interface FeatureInterestTable extends Timestamps {
  id: Generated<string>;
  user_id: string;
  feature: 'OPPORTUNITIES' | 'INSTAGRAM_AUTOMATIONS' | 'CONNECTED_INSTAGRAM';
  options: Generated<string[]>;
  note: string | null;
}

export interface OpportunitiesTable extends Timestamps {
  id: Generated<string>;
  created_by: string | null;
  brand_display_name: string;
  title: string;
  description: string;
  category_slugs: Generated<string[]>;
  cities: Generated<string[]>;
  format_slugs: Generated<string[]>;
  budget_min_paise: NullableBigintCol;
  budget_max_paise: NullableBigintCol;
  apply_by: DateCol;
  status: Generated<'DRAFT' | 'OPEN' | 'CLOSED'>;
  published_at: Date | null;
  closed_at: Date | null;
  version: Generated<number>;
}

export interface OpportunityApplicationsTable extends Timestamps {
  id: Generated<string>;
  opportunity_id: string;
  creator_id: string;
  pitch: string;
  status: Generated<'SUBMITTED' | 'SHORTLISTED' | 'NOT_SELECTED' | 'WITHDRAWN'>;
  decided_by: string | null;
  submitted_at: Generated<Date>;
}

export interface SafetyCasesTable extends Timestamps {
  id: Generated<string>;
  reference: Generated<string>;
  type: string;
  severity: Generated<'LOW' | 'MEDIUM' | 'HIGH'>;
  status: Generated<'OPEN' | 'INVESTIGATING' | 'ACTION_TAKEN' | 'DISMISSED' | 'APPEALED'>;
  subject_type: 'CREATOR' | 'BRAND_ENQUIRY' | 'OTHER';
  subject_id: string | null;
  subject_label: string;
  reporter_label: string | null;
  owner_user_id: string | null;
  evidence: Json<string[]>;
  decision: NullableJson<Record<string, unknown>>;
  created_by: string | null;
  version: Generated<number>;
}
