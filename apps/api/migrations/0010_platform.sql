-- Up Migration
-- P7 platform (BUILD_SPEC §3I, §3L–P, §8 Notifications/Settings/privacy/Opportunities/Admin, §19 flags): brand
-- enquiries from the public form and their routing, notifications, feature flags and kill switches, privacy
-- requests, feedback and interest, opportunities, the trust-and-safety desk and the admin settings lists.

-- ---------------------------------------------------------------------------------------------------------------
-- Brand enquiries (FRONTEND_CONTRACT §1.3, §3.6, §4.4 Leads; Q22, Q30). P4 created the table for the routed inbox.
-- The landing form's submissionId is crypto.randomUUID() or 'id-<ms>-<hex>' (as for applications), so it is text.
ALTER TABLE brand_enquiries ALTER COLUMN submission_id TYPE text USING submission_id::text;
ALTER TABLE brand_enquiries ADD CONSTRAINT brand_enquiries_submission_id_check CHECK (submission_id ~ '^[A-Za-z0-9-]{8,100}$');
ALTER TABLE brand_enquiries
  ADD COLUMN reference        text,
  ADD COLUMN source           text NOT NULL DEFAULT 'landing' CHECK (source IN ('landing', 'directory', 'staff')),
  ADD COLUMN consent_version  text,
  ADD COLUMN close_reason     text CHECK (close_reason IN ('NO_RESPONSE', 'NOT_A_FIT', 'BUDGET', 'DUPLICATE', 'SPAM')),
  ADD COLUMN contacted_at     timestamptz,
  ADD COLUMN closed_at        timestamptz,
  ADD COLUMN blocked          boolean NOT NULL DEFAULT false;
UPDATE brand_enquiries SET reference = 'GRV-B-' || upper(substr(replace(id::text, '-', ''), 1, 8)) WHERE reference IS NULL;
UPDATE brand_enquiries SET close_reason = 'NOT_A_FIT', closed_at = updated_at WHERE status IN ('CLOSED', 'NOT_QUALIFIED');
ALTER TABLE brand_enquiries ALTER COLUMN reference SET NOT NULL;
ALTER TABLE brand_enquiries ALTER COLUMN reference
  SET DEFAULT 'GRV-B-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
ALTER TABLE brand_enquiries ADD CONSTRAINT brand_enquiries_reference_key UNIQUE (reference);
ALTER TABLE brand_enquiries ADD CONSTRAINT brand_enquiries_close_check
  CHECK ((status IN ('CLOSED', 'NOT_QUALIFIED')) = (close_reason IS NOT NULL AND closed_at IS NOT NULL));
CREATE INDEX brand_enquiries_domain_idx ON brand_enquiries (lower(split_part(email::text, '@', 2)));
CREATE INDEX brand_enquiries_follow_up_idx ON brand_enquiries (follow_up_on) WHERE status NOT IN ('CONVERTED', 'CLOSED', 'NOT_QUALIFIED');

-- Creators the brand picked on the directory shortlist (creatorSlugs[]). Staff still decide whom to route it to.
CREATE TABLE brand_enquiry_requested_creators (
  enquiry_id  uuid NOT NULL REFERENCES brand_enquiries (id) ON DELETE CASCADE,
  creator_id  uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  PRIMARY KEY (enquiry_id, creator_id)
);
CREATE INDEX brand_enquiry_requested_creators_creator_idx ON brand_enquiry_requested_creators (creator_id);

CREATE TABLE brand_enquiry_events (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_id     uuid NOT NULL REFERENCES brand_enquiries (id) ON DELETE CASCADE,
  at             timestamptz NOT NULL DEFAULT now(),
  action         text NOT NULL CHECK (length(action) BETWEEN 1 AND 40),
  from_status    text,
  to_status      text,
  actor_user_id  uuid REFERENCES users (id) ON DELETE SET NULL,
  note           text CHECK (length(note) <= 2000)
);
CREATE INDEX brand_enquiry_events_enquiry_idx ON brand_enquiry_events (enquiry_id, at DESC);
CREATE INDEX brand_enquiry_events_actor_idx ON brand_enquiry_events (actor_user_id);

CREATE TABLE brand_enquiry_notes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_id      uuid NOT NULL REFERENCES brand_enquiries (id) ON DELETE CASCADE,
  author_user_id  uuid REFERENCES users (id) ON DELETE SET NULL,
  body            text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX brand_enquiry_notes_enquiry_idx ON brand_enquiry_notes (enquiry_id, created_at DESC);
CREATE INDEX brand_enquiry_notes_author_idx ON brand_enquiry_notes (author_user_id);

-- "Block brand" (safety decision): later enquiries from this address are stored as NOT_QUALIFIED and never routed.
CREATE TABLE blocked_enquiry_emails (
  email       citext PRIMARY KEY CHECK (length(email) <= 254),
  reason      text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
  blocked_by  uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX blocked_enquiry_emails_by_idx ON blocked_enquiry_emails (blocked_by);

-- ---------------------------------------------------------------------------------------------------------------
-- Notifications (BUILD_SPEC §3L): five types, each with in-app and email preferences (ADR-009.4).
CREATE TABLE notifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  type        text NOT NULL CHECK (type IN ('BRAND_ENQUIRY', 'NETWORK_REQUEST', 'FOLLOW_UP', 'DEADLINE', 'INVOICE_DUE')),
  title       text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 160),
  body        text CHECK (length(body) <= 600),
  link        text CHECK (link ~ '^/app(/|$)' AND length(link) <= 300),
  dedupe_key  text CHECK (length(dedupe_key) <= 200),
  -- false when the creator had in-app notifications of this type off: the row still records the event (and dedupes
  -- the email), but the list does not show it.
  shown       boolean NOT NULL DEFAULT true,
  emailed     boolean NOT NULL DEFAULT false,
  read_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC, id DESC) WHERE shown;
CREATE INDEX notifications_unread_idx ON notifications (user_id) WHERE read_at IS NULL AND shown;
CREATE UNIQUE INDEX notifications_dedupe_idx ON notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

CREATE TABLE notification_preferences (
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  type        text NOT NULL CHECK (type IN ('BRAND_ENQUIRY', 'NETWORK_REQUEST', 'FOLLOW_UP', 'DEADLINE', 'INVOICE_DUE')),
  in_app      boolean NOT NULL,
  email       boolean NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, type)
);

-- ---------------------------------------------------------------------------------------------------------------
-- Feature flags and kill switches (BUILD_SPEC §19). A kill switch is on unless staff turn it off; a feature is off
-- unless staff turn it on for everyone or for listed users.
CREATE TABLE feature_flags (
  key          text PRIMARY KEY CHECK (key ~ '^[a-z][a-z_]{1,40}$'),
  kind         text NOT NULL CHECK (kind IN ('KILL_SWITCH', 'FEATURE')),
  description  text NOT NULL CHECK (length(description) BETWEEN 1 AND 300),
  enabled      boolean NOT NULL,
  user_ids     uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(user_ids) <= 500),
  version      integer NOT NULL DEFAULT 1,
  updated_by   uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (kind = 'FEATURE' OR cardinality(user_ids) = 0)
);
CREATE INDEX feature_flags_updated_by_idx ON feature_flags (updated_by);
CREATE TRIGGER feature_flags_updated_at BEFORE UPDATE ON feature_flags FOR EACH ROW EXECUTE FUNCTION set_updated_at();
INSERT INTO feature_flags (key, kind, description, enabled) VALUES
  ('directory', 'KILL_SWITCH', 'Creator directory, search, suggestions and Discover.', true),
  ('connection_requests', 'KILL_SWITCH', 'Sending new connection requests.', true),
  ('collab_requests', 'KILL_SWITCH', 'Sending new collaboration requests.', true),
  ('brand_enquiries', 'KILL_SWITCH', 'The public brand enquiry form.', true),
  ('uploads', 'KILL_SWITCH', 'Photo and file uploads.', true),
  ('outgoing_email', 'KILL_SWITCH', 'Sending email. Paused emails stay queued and go out when this is on again.', true),
  ('opportunities', 'FEATURE', 'Opportunities from brands (listings, apply, My applications).', false);

-- ---------------------------------------------------------------------------------------------------------------
-- Platform rules edited in admin Settings › Rules and retention (FRONTEND_CONTRACT §4.4) and Guidelines.
CREATE TABLE platform_settings (
  id                   boolean PRIMARY KEY DEFAULT true CHECK (id),
  profile_review       boolean NOT NULL DEFAULT true,
  guidelines           text NOT NULL CHECK (length(btrim(guidelines)) BETWEEN 1 AND 10000),
  deletion_grace_days  integer NOT NULL DEFAULT 14 CHECK (deletion_grace_days BETWEEN 0 AND 90),
  export_link_days     integer NOT NULL DEFAULT 7 CHECK (export_link_days BETWEEN 1 AND 30),
  privacy_target_days  integer NOT NULL DEFAULT 15 CHECK (privacy_target_days BETWEEN 1 AND 90),
  version              integer NOT NULL DEFAULT 1,
  updated_by           uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX platform_settings_updated_by_idx ON platform_settings (updated_by);
CREATE TRIGGER platform_settings_updated_at BEFORE UPDATE ON platform_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();
-- Founder-authored text (legacy admin initialData.ts), with "verification" reworded (ADR-006).
INSERT INTO platform_settings (guidelines) VALUES (
  'Grovyn welcomes creators of every size. Profiles must show your own work, use accurate information and respect others. No hate, harassment, sexual content involving minors, or misleading claims about checks by Grovyn or about results.'
);

-- Rejection messages and information-request starters (admin Settings › Templates; founder-authored).
CREATE TABLE message_templates (
  kind        text NOT NULL CHECK (kind IN ('REJECTION', 'INFO_REQUEST')),
  key         text NOT NULL CHECK (key ~ '^[A-Z0-9_]{1,40}$'),
  label       text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 80),
  body        text NOT NULL CHECK (length(body) <= 2000),
  sort_order  integer NOT NULL DEFAULT 0,
  updated_by  uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, key)
);
CREATE INDEX message_templates_updated_by_idx ON message_templates (updated_by);
CREATE TRIGGER message_templates_updated_at BEFORE UPDATE ON message_templates FOR EACH ROW EXECUTE FUNCTION set_updated_at();
INSERT INTO message_templates (kind, key, label, body, sort_order) VALUES
  ('REJECTION', 'INSUFFICIENT_PORTFOLIO', 'Insufficient portfolio', 'We would love to see more of your recent work. Please reapply with links to at least 3 recent pieces.', 1),
  ('REJECTION', 'IDENTITY_NOT_CONFIRMED', 'Identity not confirmed', 'We could not confirm that the links you shared belong to you. You can reapply with links we can check.', 2),
  ('REJECTION', 'INAPPROPRIATE_CONTENT', 'Inappropriate content', 'Your content does not fit our community guidelines.', 3),
  ('REJECTION', 'DUPLICATE', 'Duplicate', 'You already have another application or profile with us.', 4),
  ('REJECTION', 'OUT_OF_SCOPE', 'Out of scope', 'Your work does not fit the creator categories we support right now.', 5),
  ('REJECTION', 'UNDER_AGE', 'Under age', 'Grovyn is currently open to creators aged 18 and over.', 6),
  ('REJECTION', 'OTHER', 'Other', '', 7),
  ('INFO_REQUEST', 'WORK_SAMPLES', 'Work samples', 'Please share 3 recent pieces of your work: links to posts, videos or a portfolio.', 1),
  ('INFO_REQUEST', 'ACCOUNT_OWNERSHIP', 'Account ownership', 'Could you confirm the account is yours? Add the code we sent to your Instagram bio for a day.', 2),
  ('INFO_REQUEST', 'LOCATION', 'Location', 'Which city or district are you based in? The location on your application is unclear.', 3);

-- Staff notes on creators (admin Creators › Notes).
CREATE TABLE creator_notes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id      uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  author_user_id  uuid REFERENCES users (id) ON DELETE SET NULL,
  body            text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX creator_notes_creator_idx ON creator_notes (creator_id, created_at DESC);
CREATE INDEX creator_notes_author_idx ON creator_notes (author_user_id);

-- Account suspension (Q29): reason and who, next to users.status = SUSPENDED.
ALTER TABLE users
  ADD COLUMN suspended_at      timestamptz,
  ADD COLUMN suspended_by      uuid REFERENCES users (id) ON DELETE SET NULL,
  ADD COLUMN suspended_reason  text CHECK (length(suspended_reason) <= 1000);
UPDATE users SET suspended_at = updated_at WHERE status = 'SUSPENDED';
ALTER TABLE users ADD CONSTRAINT users_suspended_check CHECK ((status = 'SUSPENDED') = (suspended_at IS NOT NULL));
CREATE INDEX users_suspended_by_idx ON users (suspended_by);

-- Admin Settings › Rules "Check profiles before they go public" can be switched off (ADR-017). A profile that went
-- public without a check has no reviewed_by_grovyn_at, so PUBLISHED now needs only published_at.
DO $$
DECLARE n text;
BEGIN
  SELECT conname INTO n FROM pg_constraint
   WHERE conrelid = 'creators'::regclass AND pg_get_constraintdef(oid) LIKE '%reviewed_by_grovyn_at IS NOT NULL%';
  EXECUTE format('ALTER TABLE creators DROP CONSTRAINT %I', n);
END $$;
ALTER TABLE creators ADD CONSTRAINT creators_published_check CHECK (profile_status <> 'PUBLISHED' OR published_at IS NOT NULL);

-- Ownership checks carry the staff member's note of what proof they saw (admin "Record ownership check").
ALTER TABLE social_accounts ADD COLUMN ownership_note text CHECK (length(ownership_note) <= 300);

-- ---------------------------------------------------------------------------------------------------------------
-- Privacy requests (BUILD_SPEC §9, admin Privacy requests). Export = JSON + CSV zip via the worker; deletion runs after
-- the grace period unless staff put the request on hold; corrections are handled by staff.
CREATE SEQUENCE privacy_request_seq;
CREATE TABLE privacy_requests (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference            text NOT NULL UNIQUE DEFAULT 'PR-' || lpad(nextval('privacy_request_seq')::text, 4, '0'),
  user_id              uuid REFERENCES users (id) ON DELETE SET NULL,
  email_masked         text NOT NULL CHECK (length(email_masked) <= 254),
  kind                 text NOT NULL CHECK (kind IN ('EXPORT', 'DELETE', 'CORRECTION')),
  status               text NOT NULL DEFAULT 'OPEN'
                       CHECK (status IN ('OPEN', 'IN_PROGRESS', 'ON_HOLD', 'COMPLETED', 'CANCELLED')),
  id_check             text NOT NULL DEFAULT 'PENDING'
                       CHECK (id_check IN ('PENDING', 'SIGNED_IN', 'EMAIL_LINK', 'SUPPORT_CALL')),
  details              text CHECK (length(details) <= 2000),
  owner_user_id        uuid REFERENCES users (id) ON DELETE SET NULL,
  hold_reason          text CHECK (length(hold_reason) <= 1000),
  resolution           text CHECK (length(resolution) <= 2000),
  due_by               date NOT NULL,
  scheduled_for        timestamptz,
  artifact_key         text CHECK (length(artifact_key) <= 300),
  artifact_bytes       integer,
  artifact_expires_at  timestamptz,
  completed_at         timestamptz,
  version              integer NOT NULL DEFAULT 1,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'ON_HOLD') = (hold_reason IS NOT NULL)),
  CHECK ((status = 'COMPLETED') = (completed_at IS NOT NULL)),
  CHECK (kind = 'DELETE' OR scheduled_for IS NULL),
  CHECK (kind = 'EXPORT' OR artifact_key IS NULL)
);
CREATE INDEX privacy_requests_user_idx ON privacy_requests (user_id, created_at DESC);
CREATE INDEX privacy_requests_status_idx ON privacy_requests (status, created_at DESC);
CREATE INDEX privacy_requests_owner_idx ON privacy_requests (owner_user_id);
CREATE INDEX privacy_requests_due_delete_idx ON privacy_requests (scheduled_for) WHERE kind = 'DELETE' AND status = 'OPEN';
CREATE UNIQUE INDEX privacy_requests_one_open_idx ON privacy_requests (user_id, kind)
  WHERE status IN ('OPEN', 'IN_PROGRESS', 'ON_HOLD') AND user_id IS NOT NULL;
CREATE TRIGGER privacy_requests_updated_at BEFORE UPDATE ON privacy_requests FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------------------------------------------
-- Feedback, feature interest ("notify me", automations survey).
CREATE TABLE feedback (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('IDEA', 'BROKEN', 'CONFUSING', 'LOVE')),
  message      text NOT NULL CHECK (length(btrim(message)) BETWEEN 5 AND 1500),
  contact_ok   boolean NOT NULL,
  route        text CHECK (length(route) <= 200),
  app_version  text CHECK (length(app_version) <= 40),
  user_agent   text CHECK (length(user_agent) <= 300),
  seen_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX feedback_created_idx ON feedback (created_at DESC, id DESC);
CREATE INDEX feedback_user_idx ON feedback (user_id);

CREATE TABLE feature_interest (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  feature     text NOT NULL CHECK (feature IN ('OPPORTUNITIES', 'INSTAGRAM_AUTOMATIONS', 'CONNECTED_INSTAGRAM')),
  options     text[] NOT NULL DEFAULT '{}' CHECK (cardinality(options) <= 10),
  note        text CHECK (length(note) <= 500),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, feature)
);
CREATE INDEX feature_interest_feature_idx ON feature_interest (feature, created_at DESC);
CREATE TRIGGER feature_interest_updated_at BEFORE UPDATE ON feature_interest FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE setup_call_requests ADD COLUMN seen_at timestamptz;

-- Accepting a new privacy policy version (D10).
ALTER TABLE consents DROP CONSTRAINT consents_purpose_check;
ALTER TABLE consents ADD CONSTRAINT consents_purpose_check
  CHECK (purpose IN ('APPLICATION_PRIVACY', 'AGE_18_PLUS', 'PROFILE_PUBLICATION', 'PRIVACY_POLICY'));

-- ---------------------------------------------------------------------------------------------------------------
-- Opportunities (BUILD_SPEC §3I, Q10, Q35): real listings created by staff; behind the `opportunities` flag.
CREATE TABLE opportunities (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by          uuid REFERENCES users (id) ON DELETE SET NULL,
  brand_display_name  text NOT NULL CHECK (length(btrim(brand_display_name)) BETWEEN 1 AND 120),
  title               text NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 140),
  description         text NOT NULL CHECK (length(btrim(description)) BETWEEN 20 AND 5000),
  category_slugs      text[] NOT NULL DEFAULT '{}' CHECK (cardinality(category_slugs) <= 18),
  cities              text[] NOT NULL DEFAULT '{}' CHECK (cardinality(cities) <= 20),
  format_slugs        text[] NOT NULL DEFAULT '{}' CHECK (cardinality(format_slugs) <= 20),
  budget_min_paise    bigint CHECK (budget_min_paise BETWEEN 0 AND 100000000000),
  budget_max_paise    bigint CHECK (budget_max_paise BETWEEN 0 AND 100000000000),
  apply_by            date NOT NULL,
  status              text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'OPEN', 'CLOSED')),
  published_at        timestamptz,
  closed_at           timestamptz,
  version             integer NOT NULL DEFAULT 1,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (budget_min_paise IS NULL OR budget_max_paise IS NULL OR budget_min_paise <= budget_max_paise),
  CHECK (status = 'DRAFT' OR published_at IS NOT NULL),
  CHECK ((status = 'CLOSED') = (closed_at IS NOT NULL))
);
CREATE INDEX opportunities_open_idx ON opportunities (published_at DESC, id DESC) WHERE status = 'OPEN';
CREATE INDEX opportunities_status_idx ON opportunities (status, created_at DESC);
CREATE INDEX opportunities_created_by_idx ON opportunities (created_by);
CREATE TRIGGER opportunities_updated_at BEFORE UPDATE ON opportunities FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE opportunity_applications (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id  uuid NOT NULL REFERENCES opportunities (id) ON DELETE CASCADE,
  creator_id      uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  pitch           text NOT NULL CHECK (length(btrim(pitch)) BETWEEN 20 AND 1500),
  status          text NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN ('SUBMITTED', 'SHORTLISTED', 'NOT_SELECTED', 'WITHDRAWN')),
  decided_by      uuid REFERENCES users (id) ON DELETE SET NULL,
  submitted_at    timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (opportunity_id, creator_id)
);
CREATE INDEX opportunity_applications_creator_idx ON opportunity_applications (creator_id, submitted_at DESC, id DESC);
CREATE INDEX opportunity_applications_decided_by_idx ON opportunity_applications (decided_by);
CREATE TRIGGER opportunity_applications_updated_at BEFORE UPDATE ON opportunity_applications FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------------------------------------------
-- Trust and safety (admin Trust and safety; BUILD_SPEC §6 safety_cases): cases group reports; decisions need a
-- recorded reason and some apply real effects (hide profile, suspend account, block a brand's email).
CREATE SEQUENCE safety_case_seq;
CREATE TABLE safety_cases (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference      text NOT NULL UNIQUE DEFAULT 'TS-' || lpad(nextval('safety_case_seq')::text, 4, '0'),
  type           text NOT NULL CHECK (type IN ('IMPERSONATION', 'STOLEN_CONTENT', 'FAKE_PORTFOLIO_CLAIM',
                                               'INAPPROPRIATE_CONTENT', 'HARASSMENT', 'SUSPICIOUS_ENQUIRY', 'OTHER')),
  severity       text NOT NULL DEFAULT 'MEDIUM' CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH')),
  status         text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'INVESTIGATING', 'ACTION_TAKEN', 'DISMISSED', 'APPEALED')),
  subject_type   text NOT NULL CHECK (subject_type IN ('CREATOR', 'BRAND_ENQUIRY', 'OTHER')),
  subject_id     uuid,
  subject_label  text NOT NULL CHECK (length(btrim(subject_label)) BETWEEN 1 AND 200),
  reporter_label text CHECK (length(reporter_label) <= 200),
  owner_user_id  uuid REFERENCES users (id) ON DELETE SET NULL,
  evidence       jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(evidence) = 'array' AND jsonb_array_length(evidence) <= 50),
  decision       jsonb CHECK (decision IS NULL OR jsonb_typeof(decision) = 'object'),
  created_by     uuid REFERENCES users (id) ON DELETE SET NULL,
  version        integer NOT NULL DEFAULT 1,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CHECK ((subject_type = 'OTHER') = (subject_id IS NULL)),
  CHECK (status NOT IN ('ACTION_TAKEN', 'DISMISSED') OR decision IS NOT NULL)
);
CREATE INDEX safety_cases_status_idx ON safety_cases (status, created_at DESC, id DESC);
CREATE INDEX safety_cases_subject_idx ON safety_cases (subject_type, subject_id);
CREATE INDEX safety_cases_owner_idx ON safety_cases (owner_user_id);
CREATE INDEX safety_cases_created_by_idx ON safety_cases (created_by);
CREATE TRIGGER safety_cases_updated_at BEFORE UPDATE ON safety_cases FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE safety_case_reports (
  case_id    uuid NOT NULL REFERENCES safety_cases (id) ON DELETE CASCADE,
  report_id  uuid NOT NULL UNIQUE REFERENCES reports (id) ON DELETE CASCADE,
  PRIMARY KEY (case_id, report_id)
);
ALTER TABLE reports ADD COLUMN resolution_note text CHECK (length(resolution_note) <= 1000);
ALTER TABLE reports ADD COLUMN resolved_by uuid REFERENCES users (id) ON DELETE SET NULL;
CREATE INDEX reports_resolved_by_idx ON reports (resolved_by);

-- Down Migration
DROP INDEX reports_resolved_by_idx;
ALTER TABLE reports DROP COLUMN resolved_by, DROP COLUMN resolution_note;
DROP TABLE safety_case_reports;
DROP TABLE safety_cases;
DROP SEQUENCE safety_case_seq;
DROP TABLE opportunity_applications;
DROP TABLE opportunities;
DELETE FROM consents WHERE purpose = 'PRIVACY_POLICY';
ALTER TABLE consents DROP CONSTRAINT consents_purpose_check;
ALTER TABLE consents ADD CONSTRAINT consents_purpose_check
  CHECK (purpose IN ('APPLICATION_PRIVACY', 'AGE_18_PLUS', 'PROFILE_PUBLICATION'));
ALTER TABLE setup_call_requests DROP COLUMN seen_at;
DROP TABLE feature_interest;
DROP TABLE feedback;
DROP TABLE privacy_requests;
DROP SEQUENCE privacy_request_seq;
ALTER TABLE social_accounts DROP COLUMN ownership_note;
ALTER TABLE creators DROP CONSTRAINT creators_published_check;
ALTER TABLE creators ADD CONSTRAINT creators_check1
  CHECK (profile_status <> 'PUBLISHED' OR (reviewed_by_grovyn_at IS NOT NULL AND published_at IS NOT NULL));
DROP INDEX users_suspended_by_idx;
ALTER TABLE users DROP CONSTRAINT users_suspended_check;
ALTER TABLE users DROP COLUMN suspended_reason, DROP COLUMN suspended_by, DROP COLUMN suspended_at;
DROP TABLE creator_notes;
DROP TABLE message_templates;
DROP TABLE platform_settings;
DROP TABLE feature_flags;
DROP TABLE notification_preferences;
DROP TABLE notifications;
DROP TABLE blocked_enquiry_emails;
DROP TABLE brand_enquiry_notes;
DROP TABLE brand_enquiry_events;
DROP TABLE brand_enquiry_requested_creators;
DROP INDEX brand_enquiries_follow_up_idx;
DROP INDEX brand_enquiries_domain_idx;
ALTER TABLE brand_enquiries DROP CONSTRAINT brand_enquiries_close_check;
ALTER TABLE brand_enquiries DROP CONSTRAINT brand_enquiries_reference_key;
ALTER TABLE brand_enquiries
  DROP COLUMN blocked, DROP COLUMN closed_at, DROP COLUMN contacted_at, DROP COLUMN close_reason,
  DROP COLUMN consent_version, DROP COLUMN source, DROP COLUMN reference;
ALTER TABLE brand_enquiries DROP CONSTRAINT brand_enquiries_submission_id_check;
DELETE FROM brand_enquiries WHERE submission_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
ALTER TABLE brand_enquiries ALTER COLUMN submission_id TYPE uuid USING submission_id::uuid;
