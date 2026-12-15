-- Up Migration
-- P10 email deliverability (BUILD_SPEC §21): addresses we must not (or need not) send to. A provider-reported hard
-- bounce or spam complaint suppresses all email to the address; an unsubscribe suppresses only non-essential email.
-- Keyed by the same pseudonymised address hash as email_log, so no plain address is stored here.
CREATE TABLE email_suppressions (
  to_hash               bytea NOT NULL,
  scope                 text NOT NULL CHECK (scope IN ('ALL', 'NON_ESSENTIAL')),
  reason                text NOT NULL CHECK (reason IN ('BOUNCED', 'COMPLAINED', 'UNSUBSCRIBED')),
  source_email_log_id   uuid REFERENCES email_log (id) ON DELETE SET NULL,
  created_at            timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (to_hash, scope)
);
CREATE INDEX email_suppressions_source_idx ON email_suppressions (source_email_log_id);

-- Down Migration
DROP TABLE email_suppressions;
