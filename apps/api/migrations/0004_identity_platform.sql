-- Up Migration
-- Identity (BUILD_SPEC §6 Identity) and the platform tables P2 needs: audit log, idempotency keys,
-- rate-limit buckets, email log. Emails and other side effects are queued as `jobs` rows in the same
-- transaction as the write that causes them (transactional outbox, ADR-012).

CREATE TABLE users (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email               citext NOT NULL UNIQUE CHECK (length(email) BETWEEN 3 AND 254),
  password_hash       text,
  email_verified_at   timestamptz,
  -- SUSPENDED added for the admin "Suspend account" action (Q29).
  status              text NOT NULL DEFAULT 'ACTIVE'
                      CHECK (status IN ('ACTIVE', 'LOCKED', 'SUSPENDED', 'DELETION_PENDING', 'DELETED')),
  timezone            text NOT NULL DEFAULT 'Asia/Kolkata',
  last_login_at       timestamptz,
  password_changed_at timestamptz,
  version             integer NOT NULL DEFAULT 1,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- CREATOR: web app cookie. STAFF: admin cookie; usable only after the second factor (mfa_verified_at).
  kind            text NOT NULL CHECK (kind IN ('CREATOR', 'STAFF')),
  -- SHA-256 of the cookie value; the raw token is never stored.
  token_hash      bytea NOT NULL UNIQUE CHECK (length(token_hash) = 32),
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_seen_at    timestamptz NOT NULL DEFAULT now(),
  idle_expires_at timestamptz NOT NULL,
  expires_at      timestamptz NOT NULL,
  revoked_at      timestamptz,
  revoke_reason   text,
  ip_hash         bytea,
  user_agent      text CHECK (length(user_agent) <= 300),
  mfa_verified_at timestamptz,
  step_up_until   timestamptz,
  CHECK (kind = 'STAFF' OR (mfa_verified_at IS NULL AND step_up_until IS NULL)),
  CHECK (idle_expires_at <= expires_at)
);
CREATE INDEX sessions_user_active_idx ON sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

CREATE TABLE staff_members (
  user_id                       uuid PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  name                          text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  roles                         text[] NOT NULL
                                CHECK (cardinality(roles) >= 1
                                       AND roles <@ ARRAY['SUPER_ADMIN', 'ADMIN', 'REVIEWER', 'LEAD_MANAGER', 'SUPPORT']),
  -- INVITED until the authenticator app is set up.
  status                        text NOT NULL DEFAULT 'INVITED' CHECK (status IN ('INVITED', 'ACTIVE', 'SUSPENDED')),
  totp_secret_encrypted         text,
  totp_pending_secret_encrypted text,
  mfa_enabled_at                timestamptz,
  -- Last TOTP time step accepted, so a code cannot be used twice.
  totp_last_step                bigint,
  invited_by                    uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at                    timestamptz NOT NULL DEFAULT now(),
  updated_at                    timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'ACTIVE' OR (mfa_enabled_at IS NOT NULL AND totp_secret_encrypted IS NOT NULL))
);
CREATE INDEX staff_members_invited_by_idx ON staff_members (invited_by);

CREATE TABLE staff_login_events (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    uuid REFERENCES users (id) ON DELETE SET NULL,
  email_hash bytea NOT NULL,
  success    boolean NOT NULL,
  -- Which step: PASSWORD, MFA, INVITE.
  step       text NOT NULL CHECK (step IN ('PASSWORD', 'MFA', 'INVITE')),
  reason     text,
  ip_hash    bytea,
  user_agent text CHECK (length(user_agent) <= 300),
  at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX staff_login_events_user_idx ON staff_login_events (user_id, at);
CREATE INDEX staff_login_events_at_idx ON staff_login_events (at);

-- Versioned policy texts (D10). Consents point at the version the person accepted.
CREATE TABLE policy_versions (
  version      text PRIMARY KEY CHECK (version ~ '^[0-9]{4}-[0-9]{2}-v[0-9]+$'),
  kind         text NOT NULL CHECK (kind IN ('PRIVACY')),
  title        text NOT NULL,
  body         text NOT NULL,
  effective_at timestamptz NOT NULL,
  is_current   boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX policy_versions_current_idx ON policy_versions (kind) WHERE is_current;

CREATE TABLE audit_log (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at            timestamptz NOT NULL DEFAULT now(),
  actor_type    text NOT NULL CHECK (actor_type IN ('STAFF', 'CREATOR', 'APPLICANT', 'SYSTEM')),
  actor_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  -- Admin audit view categories.
  category      text NOT NULL CHECK (category IN ('AUTH', 'DECISIONS', 'ENQUIRIES', 'PRIVACY', 'SETTINGS', 'EXPORTS', 'TEAM')),
  action        text NOT NULL CHECK (action ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$'),
  subject_type  text,
  subject_id    text,
  -- Never passwords, tokens or document contents.
  details       jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_hash       bytea,
  request_id    text
);
CREATE INDEX audit_log_at_idx ON audit_log (at);
CREATE INDEX audit_log_actor_idx ON audit_log (actor_user_id, at);
CREATE INDEX audit_log_subject_idx ON audit_log (subject_type, subject_id);

-- Idempotency-Key replay store (BUILD_SPEC §8).
CREATE TABLE idempotency_keys (
  scope           text NOT NULL,
  key             text NOT NULL CHECK (length(key) BETWEEN 8 AND 100),
  request_hash    bytea NOT NULL,
  response_status integer NOT NULL,
  response_body   jsonb NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  PRIMARY KEY (scope, key)
);
CREATE INDEX idempotency_keys_expires_idx ON idempotency_keys (expires_at);

-- Fixed-window counters for rate limits and login lockout (behind an interface; no Redis at launch).
CREATE TABLE rate_limit_buckets (
  key          text NOT NULL,
  window_start timestamptz NOT NULL,
  count        integer NOT NULL CHECK (count >= 0),
  PRIMARY KEY (key, window_start)
);
CREATE INDEX rate_limit_buckets_window_idx ON rate_limit_buckets (window_start);

CREATE TABLE email_log (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template            text NOT NULL,
  template_version    integer NOT NULL CHECK (template_version >= 1),
  -- HMAC of the address, and a masked form for the admin view; the full address is only in the encrypted job.
  to_hash             bytea NOT NULL,
  to_masked           text NOT NULL,
  status              text NOT NULL DEFAULT 'QUEUED'
                      CHECK (status IN ('QUEUED', 'SENT', 'FAILED', 'BOUNCED', 'COMPLAINED', 'SKIPPED')),
  attempts            integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error          text,
  provider            text,
  provider_message_id text,
  related_type        text,
  related_id          text,
  job_id              uuid REFERENCES jobs (id) ON DELETE SET NULL,
  sent_at             timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX email_log_created_idx ON email_log (created_at);
CREATE INDEX email_log_problems_idx ON email_log (created_at) WHERE status IN ('FAILED', 'BOUNCED', 'COMPLAINED');
CREATE INDEX email_log_job_idx ON email_log (job_id);
CREATE INDEX email_log_related_idx ON email_log (related_type, related_id);

-- Recurring jobs look up (type, dedupe_key) whatever the status (jobs/recurring.ts).
CREATE INDEX jobs_type_dedupe_idx ON jobs (type, dedupe_key) WHERE dedupe_key IS NOT NULL;

CREATE TRIGGER users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER staff_members_updated_at BEFORE UPDATE ON staff_members FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER policy_versions_updated_at BEFORE UPDATE ON policy_versions FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER email_log_updated_at BEFORE UPDATE ON email_log FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The audit log is append-only for the application (BUILD_SPEC §6 DB roles).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    EXECUTE 'REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM app_runtime';
  END IF;
END
$$;

-- Down Migration
DROP INDEX jobs_type_dedupe_idx;
DROP TABLE email_log;
DROP TABLE rate_limit_buckets;
DROP TABLE idempotency_keys;
DROP TABLE audit_log;
DROP TABLE policy_versions;
DROP TABLE staff_login_events;
DROP TABLE staff_members;
DROP TABLE sessions;
DROP TABLE users;
