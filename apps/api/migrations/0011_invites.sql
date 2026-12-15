-- Up Migration
-- P10 closed beta (BUILD_SPEC §19): invite codes. Single use, stored only as a SHA-256 hash, with an expiry. A valid
-- code lets an applicant apply while public applications are paused, and marks the application as part of a cohort
-- (BETA). The plain code is shown once to the staff member who creates it and is never stored.
CREATE TABLE invite_codes (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code_hash                bytea NOT NULL UNIQUE,
  code_hint                text NOT NULL CHECK (length(code_hint) = 4),
  label                    text NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  cohort                   text NOT NULL DEFAULT 'BETA' CHECK (cohort ~ '^[A-Z][A-Z_]{1,19}$'),
  expires_at               timestamptz NOT NULL,
  revoked_at               timestamptz,
  revoked_by               uuid REFERENCES users (id) ON DELETE SET NULL,
  used_at                  timestamptz,
  used_by_application_id   uuid REFERENCES applications (id) ON DELETE SET NULL,
  created_by               uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invite_codes_created_by_idx ON invite_codes (created_by);
CREATE INDEX invite_codes_revoked_by_idx ON invite_codes (revoked_by);
CREATE INDEX invite_codes_used_by_application_idx ON invite_codes (used_by_application_id);
CREATE INDEX invite_codes_created_at_idx ON invite_codes (created_at DESC, id DESC);
CREATE TRIGGER invite_codes_updated_at BEFORE UPDATE ON invite_codes FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Down Migration
DROP TABLE invite_codes;
