-- Up Migration
-- Admission (BUILD_SPEC §3B, §6 Admission, §7): applications and their history, the review rubric, the waiting
-- room (settings + onboarding slots), one-time tokens and consents.

CREATE TABLE review_rubric_items (
  key        text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_]*$'),
  label      text NOT NULL CHECK (length(label) BETWEEN 1 AND 200),
  sort_order integer NOT NULL,
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE applications (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference             text NOT NULL UNIQUE CHECK (reference ~ '^GRV-A-[0-9A-HJKMNP-TV-Z]{8}$'),
  -- The landing form's submissionId (also the Idempotency-Key).
  submission_id         text NOT NULL UNIQUE CHECK (length(submission_id) BETWEEN 8 AND 100),
  email                 citext NOT NULL CHECK (length(email) BETWEEN 3 AND 254),
  state                 text NOT NULL DEFAULT 'APPLICATION_SUBMITTED'
                        CHECK (state IN ('APPLICATION_SUBMITTED', 'UNDER_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED',
                                         'WAITING_FOR_CAPACITY', 'APPROVED', 'REJECTED', 'ACTIVATED')),
  full_name             text NOT NULL CHECK (length(full_name) BETWEEN 2 AND 100),
  category_id           uuid NOT NULL REFERENCES categories (id) ON DELETE RESTRICT,
  -- Landing "Where are you based?" (Q11): a Chhattisgarh district, elsewhere in India, or outside India.
  location_kind         text NOT NULL CHECK (location_kind IN ('CG_DISTRICT', 'ELSEWHERE_IN_INDIA', 'OUTSIDE_INDIA')),
  district_id           uuid REFERENCES districts (id) ON DELETE RESTRICT,
  city                  text CHECK (length(city) <= 80),
  instagram             text CHECK (instagram ~ '^[a-z0-9._]{1,30}$'),
  other_link            text CHECK (length(other_link) <= 500),
  intro                 text CHECK (length(intro) <= 300),
  -- AES-256-GCM (lib/crypto); never returned by any endpoint in P2.
  phone_encrypted       text,
  age_confirmed         boolean NOT NULL CHECK (age_confirmed),
  source                text NOT NULL DEFAULT 'landing' CHECK (source IN ('landing')),
  ip_hash               bytea,
  submitted_at          timestamptz NOT NULL DEFAULT now(),
  email_confirmed_at    timestamptz,
  assignee_user_id      uuid REFERENCES staff_members (user_id) ON DELETE SET NULL,
  -- rubric item key → checked
  rubric                jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(rubric) = 'object'),
  -- Another application from the same network within 24 h. A flag for the reviewer, never a reason on its own.
  duplicate_of          uuid REFERENCES applications (id) ON DELETE SET NULL,
  info_request_message  text,
  info_requested_at     timestamptz,
  info_response         jsonb,
  info_responded_at     timestamptz,
  decided_by            uuid REFERENCES users (id) ON DELETE SET NULL,
  decided_at            timestamptz,
  rejection_reason      text CHECK (rejection_reason IN ('INSUFFICIENT_PORTFOLIO', 'IDENTITY_NOT_CONFIRMED',
                                    'INAPPROPRIATE_CONTENT', 'DUPLICATE', 'OUT_OF_SCOPE', 'UNDER_AGE', 'OTHER')),
  decision_message      text CHECK (length(decision_message) <= 2000),
  -- After REJECTED: may they apply again, and from which calendar date (creator timezone, D9).
  can_reapply           boolean,
  resubmit_after        date,
  approved_at           timestamptz,
  user_id               uuid REFERENCES users (id) ON DELETE SET NULL,
  activated_at          timestamptz,
  version               integer NOT NULL DEFAULT 1,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CHECK ((location_kind = 'CG_DISTRICT') = (district_id IS NOT NULL)),
  CHECK (instagram IS NOT NULL OR other_link IS NOT NULL),
  CHECK (state <> 'REJECTED' OR (rejection_reason IS NOT NULL AND decision_message IS NOT NULL AND can_reapply IS NOT NULL)),
  CHECK (state <> 'ADDITIONAL_INFORMATION_REQUIRED' OR info_request_message IS NOT NULL),
  CHECK (state NOT IN ('APPROVED', 'WAITING_FOR_CAPACITY', 'ACTIVATED') OR (approved_at IS NOT NULL AND email_confirmed_at IS NOT NULL)),
  CHECK (state <> 'ACTIVATED' OR (user_id IS NOT NULL AND activated_at IS NOT NULL))
);
-- One active application per email (BUILD_SPEC §3B). REJECTED and ACTIVATED do not count.
CREATE UNIQUE INDEX applications_one_active_per_email_idx ON applications (email)
  WHERE state IN ('APPLICATION_SUBMITTED', 'UNDER_REVIEW', 'ADDITIONAL_INFORMATION_REQUIRED', 'WAITING_FOR_CAPACITY', 'APPROVED');
CREATE INDEX applications_email_idx ON applications (email, submitted_at);
CREATE INDEX applications_state_idx ON applications (state, submitted_at);
CREATE INDEX applications_category_idx ON applications (category_id);
CREATE INDEX applications_district_idx ON applications (district_id);
CREATE INDEX applications_assignee_idx ON applications (assignee_user_id);
CREATE INDEX applications_duplicate_idx ON applications (duplicate_of);
CREATE INDEX applications_decided_by_idx ON applications (decided_by);
CREATE INDEX applications_user_idx ON applications (user_id);
CREATE INDEX applications_ip_idx ON applications (ip_hash, submitted_at);
CREATE INDEX applications_waiting_idx ON applications (approved_at) WHERE state = 'WAITING_FOR_CAPACITY';

CREATE TABLE application_events (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  application_id uuid NOT NULL REFERENCES applications (id) ON DELETE CASCADE,
  at             timestamptz NOT NULL DEFAULT now(),
  action         text NOT NULL,
  from_state     text,
  to_state       text,
  actor_type     text NOT NULL CHECK (actor_type IN ('APPLICANT', 'STAFF', 'SYSTEM')),
  actor_user_id  uuid REFERENCES users (id) ON DELETE SET NULL,
  note           text CHECK (length(note) <= 2000)
);
CREATE INDEX application_events_app_idx ON application_events (application_id, at);
CREATE INDEX application_events_actor_idx ON application_events (actor_user_id);

CREATE TABLE application_notes (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES applications (id) ON DELETE CASCADE,
  author_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  body           text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX application_notes_app_idx ON application_notes (application_id, created_at);
CREATE INDEX application_notes_author_idx ON application_notes (author_user_id);

-- Waiting room settings: exactly one row (admin "Waiting room" view). Defaults are the BUILD_SPEC §11
-- placeholders, to be tuned from load tests.
CREATE TABLE admission_settings (
  id                      boolean PRIMARY KEY DEFAULT true CHECK (id),
  applications_open       boolean NOT NULL DEFAULT true,
  onboarding_open         boolean NOT NULL DEFAULT true,
  waiting_room_on         boolean NOT NULL DEFAULT true,
  max_active_onboarding   integer NOT NULL DEFAULT 50 CHECK (max_active_onboarding >= 0),
  per_minute              integer NOT NULL DEFAULT 20 CHECK (per_minute >= 0),
  per_hour                integer NOT NULL DEFAULT 400 CHECK (per_hour >= 0),
  batch                   integer NOT NULL DEFAULT 10 CHECK (batch >= 1),
  resubmit_cooldown_days  integer NOT NULL DEFAULT 30 CHECK (resubmit_cooldown_days BETWEEN 0 AND 365),
  version                 integer NOT NULL DEFAULT 1,
  updated_by              uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);
INSERT INTO admission_settings DEFAULT VALUES;

-- An onboarding place given to an approved applicant. ACTIVE from admission until the account is claimed
-- (COMPLETED) or the claim link expires (EXPIRED; the application goes back to the waiting room).
CREATE TABLE admission_slots (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES applications (id) ON DELETE CASCADE,
  status         text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'COMPLETED', 'EXPIRED')),
  admitted_at    timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL,
  ended_at       timestamptz,
  CHECK ((status = 'ACTIVE') = (ended_at IS NULL))
);
CREATE UNIQUE INDEX admission_slots_one_active_idx ON admission_slots (application_id) WHERE status = 'ACTIVE';
CREATE INDEX admission_slots_active_idx ON admission_slots (expires_at) WHERE status = 'ACTIVE';
CREATE INDEX admission_slots_admitted_idx ON admission_slots (admitted_at);
CREATE INDEX admission_slots_ended_idx ON admission_slots (ended_at) WHERE status = 'EXPIRED';

-- One-time links (BUILD_SPEC §6 auth_tokens). Only the SHA-256 is stored.
-- Lifetimes: CLAIM 72 h, PASSWORD_RESET 30 min, STAFF_INVITE 24 h, EMAIL_CHANGE 24 h, APPLICATION_CONFIRM 24 h,
-- APPLICATION_STATUS 24 h (Q18; may be used repeatedly until it expires). All others are single use.
CREATE TABLE auth_tokens (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose        text NOT NULL CHECK (purpose IN ('APPLICATION_CONFIRM', 'APPLICATION_STATUS', 'CLAIM', 'PASSWORD_RESET',
                                                 'EMAIL_CHANGE', 'STAFF_INVITE')),
  token_hash     bytea NOT NULL UNIQUE CHECK (length(token_hash) = 32),
  user_id        uuid REFERENCES users (id) ON DELETE CASCADE,
  application_id uuid REFERENCES applications (id) ON DELETE CASCADE,
  email          citext NOT NULL,
  -- EMAIL_CHANGE: { "newEmail": … }. Never secrets.
  payload        jsonb NOT NULL DEFAULT '{}'::jsonb,
  expires_at     timestamptz NOT NULL,
  used_at        timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at),
  CHECK (purpose NOT IN ('APPLICATION_CONFIRM', 'APPLICATION_STATUS', 'CLAIM') OR application_id IS NOT NULL),
  CHECK (purpose NOT IN ('PASSWORD_RESET', 'EMAIL_CHANGE', 'STAFF_INVITE') OR user_id IS NOT NULL)
);
CREATE INDEX auth_tokens_user_idx ON auth_tokens (user_id, purpose);
CREATE INDEX auth_tokens_application_idx ON auth_tokens (application_id, purpose);
CREATE INDEX auth_tokens_expires_idx ON auth_tokens (expires_at);

-- Consents with the policy version accepted (D3: the 18+ confirmation is a consent record; D10).
CREATE TABLE consents (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid REFERENCES users (id) ON DELETE SET NULL,
  application_id uuid REFERENCES applications (id) ON DELETE SET NULL,
  email          citext,
  purpose        text NOT NULL CHECK (purpose IN ('APPLICATION_PRIVACY', 'AGE_18_PLUS')),
  policy_version text NOT NULL REFERENCES policy_versions (version) ON DELETE RESTRICT,
  granted_at     timestamptz NOT NULL DEFAULT now(),
  withdrawn_at   timestamptz,
  ip_hash        bytea
);
CREATE INDEX consents_user_idx ON consents (user_id);
CREATE INDEX consents_application_idx ON consents (application_id);
CREATE INDEX consents_policy_idx ON consents (policy_version);

CREATE TRIGGER review_rubric_items_updated_at BEFORE UPDATE ON review_rubric_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER applications_updated_at BEFORE UPDATE ON applications FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER admission_settings_updated_at BEFORE UPDATE ON admission_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Down Migration
DROP TABLE consents;
DROP TABLE auth_tokens;
DROP TABLE admission_slots;
DROP TABLE admission_settings;
DROP TABLE application_notes;
DROP TABLE application_events;
DROP TABLE applications;
DROP TABLE review_rubric_items;
