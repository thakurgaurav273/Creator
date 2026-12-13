-- Up Migration
-- Background job table for the worker (BUILD_SPEC §4 Jobs, §10). Claimed with FOR UPDATE SKIP LOCKED.
-- A failed job goes back to QUEUED with a later run_at (exponential backoff) until max_attempts, then DEAD.
-- A RUNNING job whose lock is older than the worker lock timeout is claimed again (its worker died).

CREATE TABLE jobs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type         text NOT NULL CHECK (type ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$'),
  payload      jsonb NOT NULL DEFAULT '{}'::jsonb,
  status       text NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'RUNNING', 'SUCCEEDED', 'DEAD')),
  run_at       timestamptz NOT NULL DEFAULT now(),
  attempts     integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 8 CHECK (max_attempts BETWEEN 1 AND 50),
  locked_at    timestamptz,
  locked_by    text,
  last_error   text,
  -- Optional: at most one queued or running job per (type, dedupe_key).
  dedupe_key   text,
  finished_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'RUNNING') = (locked_at IS NOT NULL))
);

CREATE TRIGGER jobs_updated_at BEFORE UPDATE ON jobs FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX jobs_ready_idx ON jobs (run_at) WHERE status = 'QUEUED';
CREATE INDEX jobs_running_idx ON jobs (locked_at) WHERE status = 'RUNNING';
CREATE INDEX jobs_dead_idx ON jobs (updated_at) WHERE status = 'DEAD';
CREATE UNIQUE INDEX jobs_dedupe_idx ON jobs (type, dedupe_key)
  WHERE dedupe_key IS NOT NULL AND status IN ('QUEUED', 'RUNNING');

-- Down Migration
DROP TABLE jobs;
