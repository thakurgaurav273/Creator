-- Up Migration
-- Foundation: extensions, the shared updated_at trigger function, and privileges for the runtime role.
-- Runs as app_migrator (the database owner). citext, pg_trgm and unaccent are trusted extensions, so the
-- database owner can create them without superuser.

CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- app_runtime gets DML on everything the migrator creates from here on (BUILD_SPEC §6 DB roles), and read-only
-- access to the migrations table so the API can check the schema is current. Skipped when the role does not
-- exist (e.g. a single-role local database); docs/DECISIONS.md ADR-011.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA public TO app_runtime';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_runtime';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO app_runtime';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO app_runtime';
    EXECUTE 'GRANT EXECUTE ON FUNCTION set_updated_at() TO app_runtime';
    EXECUTE 'GRANT SELECT ON pgmigrations TO app_runtime';
  END IF;
END
$$;

-- Down Migration
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
    EXECUTE 'REVOKE SELECT ON pgmigrations FROM app_runtime';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM app_runtime';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE USAGE, SELECT ON SEQUENCES FROM app_runtime';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM app_runtime';
    EXECUTE 'REVOKE USAGE ON SCHEMA public FROM app_runtime';
  END IF;
END
$$;

DROP FUNCTION set_updated_at();
DROP EXTENSION IF EXISTS unaccent;
DROP EXTENSION IF EXISTS pg_trgm;
DROP EXTENSION IF EXISTS citext;
