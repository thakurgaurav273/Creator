-- Up Migration
-- Reference data tables (BUILD_SPEC §6 "Reference data"). Rows come only from the versioned seeds in
-- apps/api/src/db/seeds/reference; staff can switch rows off (active, shown_in_forms) and re-seeding keeps that.
-- Rows are never deleted by the seeds: later tables reference them.

CREATE TABLE categories (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug        text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label       text NOT NULL UNIQUE CHECK (length(label) BETWEEN 1 AND 80),
  sort_order  integer NOT NULL,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE subcategories (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES categories (id) ON DELETE RESTRICT,
  slug        text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label       text NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  sort_order  integer NOT NULL,
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (category_id, slug)
);

-- Simple option lists, one table each so later join tables can reference them with a real foreign key.
CREATE TABLE formats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label text NOT NULL UNIQUE CHECK (length(label) BETWEEN 1 AND 80),
  sort_order integer NOT NULL, active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE collab_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label text NOT NULL UNIQUE CHECK (length(label) BETWEEN 1 AND 80),
  sort_order integer NOT NULL, active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE content_platforms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label text NOT NULL UNIQUE CHECK (length(label) BETWEEN 1 AND 80),
  sort_order integer NOT NULL, active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE social_platforms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label text NOT NULL UNIQUE CHECK (length(label) BETWEEN 1 AND 80),
  sort_order integer NOT NULL, active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE industries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label text NOT NULL UNIQUE CHECK (length(label) BETWEEN 1 AND 80),
  sort_order integer NOT NULL, active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE budget_ranges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label text NOT NULL UNIQUE CHECK (length(label) BETWEEN 1 AND 80),
  sort_order integer NOT NULL, active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE timelines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label text NOT NULL UNIQUE CHECK (length(label) BETWEEN 1 AND 80),
  sort_order integer NOT NULL, active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE languages (
  -- ISO 639-1 or 639-3 code, or 'other'.
  code         text PRIMARY KEY CHECK (code ~ '^([a-z]{2,3}|other)$'),
  label        text NOT NULL UNIQUE,
  native_label text NOT NULL,
  sort_order   integer NOT NULL,
  active       boolean NOT NULL DEFAULT true,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE countries (
  code       char(2) PRIMARY KEY CHECK (code ~ '^[A-Z]{2}$'),
  name       text NOT NULL,
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE states (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  country_code   char(2) NOT NULL REFERENCES countries (code) ON DELETE RESTRICT,
  name           text NOT NULL,
  gst_state_code char(2) UNIQUE CHECK (gst_state_code ~ '^[0-9]{2}$'),
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (country_code, name)
);

CREATE TABLE districts (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  state_id       uuid NOT NULL REFERENCES states (id) ON DELETE RESTRICT,
  slug           text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name           text NOT NULL,
  name_hi        text,
  -- Other spellings seen in the UI or in user input, e.g. 'Koriya' for the official 'Korea'.
  aliases        text[] NOT NULL DEFAULT '{}',
  shown_in_forms boolean NOT NULL DEFAULT true,
  sort_order     integer NOT NULL,
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (state_id, slug)
);

-- Which version of each reference dataset was applied, so re-running the seed is a no-op.
CREATE TABLE reference_seed_runs (
  dataset    text PRIMARY KEY,
  version    text NOT NULL,
  checksum   text NOT NULL CHECK (checksum ~ '^[0-9a-f]{64}$'),
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER categories_updated_at BEFORE UPDATE ON categories FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER subcategories_updated_at BEFORE UPDATE ON subcategories FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER formats_updated_at BEFORE UPDATE ON formats FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER collab_types_updated_at BEFORE UPDATE ON collab_types FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER content_platforms_updated_at BEFORE UPDATE ON content_platforms FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER social_platforms_updated_at BEFORE UPDATE ON social_platforms FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER industries_updated_at BEFORE UPDATE ON industries FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER budget_ranges_updated_at BEFORE UPDATE ON budget_ranges FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER timelines_updated_at BEFORE UPDATE ON timelines FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER languages_updated_at BEFORE UPDATE ON languages FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER countries_updated_at BEFORE UPDATE ON countries FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER states_updated_at BEFORE UPDATE ON states FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER districts_updated_at BEFORE UPDATE ON districts FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Foreign-key indexes not already covered by a unique constraint's leading column.
-- (subcategories.category_id and districts.state_id are covered by their UNIQUE constraints.)
CREATE INDEX states_country_code_idx ON states (country_code);

-- Down Migration
DROP TABLE reference_seed_runs;
DROP TABLE districts;
DROP TABLE states;
DROP TABLE countries;
DROP TABLE languages;
DROP TABLE timelines;
DROP TABLE budget_ranges;
DROP TABLE industries;
DROP TABLE social_platforms;
DROP TABLE content_platforms;
DROP TABLE collab_types;
DROP TABLE formats;
DROP TABLE subcategories;
DROP TABLE categories;
