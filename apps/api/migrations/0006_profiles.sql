-- Up Migration
-- Creator profile and presence (BUILD_SPEC §3K, §6 Profile, §7 "Profile publish"; ADR-013). A creators row is
-- created when an approved applicant claims the account. Public responses read these tables only through
-- explicit allowlist DTOs; private columns (phone) are encrypted.

CREATE TABLE creators (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                 uuid NOT NULL UNIQUE REFERENCES users (id) ON DELETE CASCADE,
  application_id          uuid UNIQUE REFERENCES applications (id) ON DELETE SET NULL,
  slug                    citext NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$'),
  display_name            text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 1 AND 60),
  full_name               text CHECK (length(full_name) BETWEEN 1 AND 100),
  headline                text CHECK (length(headline) <= 120),
  bio                     text CHECK (length(bio) <= 1500),
  city                    text CHECK (length(city) <= 80),
  district_id             uuid REFERENCES districts (id) ON DELETE RESTRICT,
  state_id                uuid REFERENCES states (id) ON DELETE RESTRICT,
  country_code            text REFERENCES countries (code) ON DELETE RESTRICT,
  primary_category_id     uuid REFERENCES categories (id) ON DELETE RESTRICT,
  availability            text NOT NULL DEFAULT 'OPEN' CHECK (availability IN ('OPEN', 'LIMITED', 'NOT_AVAILABLE')),
  profile_status          text NOT NULL DEFAULT 'DRAFT'
                          CHECK (profile_status IN ('DRAFT', 'IN_REVIEW', 'CHANGES_REQUESTED', 'PUBLISHED',
                                                    'HIDDEN_BY_CREATOR', 'HIDDEN_BY_ADMIN')),
  -- The consent row is in `consents` (purpose PROFILE_PUBLICATION); this is when it was last given.
  publication_consent_at  timestamptz,
  submitted_for_review_at timestamptz,
  -- "Reviewed by the Grovyn team on <date>" (not verification, §1).
  reviewed_by_grovyn_at   timestamptz,
  reviewed_by             uuid REFERENCES users (id) ON DELETE SET NULL,
  -- Message to the creator when changes are requested.
  review_message          text CHECK (length(review_message) <= 2000),
  first_published_at      timestamptz,
  published_at            timestamptz,
  -- Last change to anything shown publicly: "last updated" on the profile and the directory sort.
  public_updated_at       timestamptz NOT NULL DEFAULT now(),
  hidden_reason           text CHECK (length(hidden_reason) <= 2000),
  -- Staff decision only (§1, Q13).
  founding_badge_at       timestamptz,
  founding_badge_by       uuid REFERENCES users (id) ON DELETE SET NULL,
  made_with_grovyn        boolean NOT NULL DEFAULT false,
  -- "Show starting prices publicly" (WS L1412, off by default): rates are private unless the creator opts in (§1).
  show_rates              boolean NOT NULL DEFAULT false,
  visibility              jsonb NOT NULL DEFAULT '{"directoryListed":true,"allowEnquiries":true,"allowConnections":true,
                            "allowCollabRequests":true,"showLanguages":true,"showAudience":true,"showPastCollabs":true,
                            "showFoundingBadge":true}'::jsonb,
  avatar_media_id         uuid,
  cover_media_id          uuid,
  -- AES-256-GCM (lib/crypto). Private: never in a public DTO.
  phone_encrypted         text,
  version                 integer NOT NULL DEFAULT 1,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CHECK (jsonb_typeof(visibility) = 'object'),
  CHECK (profile_status NOT IN ('IN_REVIEW', 'PUBLISHED') OR publication_consent_at IS NOT NULL),
  CHECK (profile_status <> 'PUBLISHED' OR (reviewed_by_grovyn_at IS NOT NULL AND published_at IS NOT NULL)),
  CHECK (profile_status <> 'CHANGES_REQUESTED' OR review_message IS NOT NULL)
);
CREATE INDEX creators_status_idx ON creators (profile_status, published_at DESC, id);
CREATE INDEX creators_updated_idx ON creators (profile_status, public_updated_at DESC, id);
CREATE INDEX creators_category_idx ON creators (primary_category_id);
CREATE INDEX creators_district_idx ON creators (district_id);
CREATE INDEX creators_state_idx ON creators (state_id);
CREATE INDEX creators_country_idx ON creators (country_code);
CREATE INDEX creators_reviewed_by_idx ON creators (reviewed_by);
CREATE INDEX creators_founding_by_idx ON creators (founding_badge_by);
CREATE INDEX creators_review_queue_idx ON creators (submitted_for_review_at) WHERE profile_status = 'IN_REVIEW';

CREATE TABLE creator_subcategories (
  creator_id     uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  subcategory_id uuid NOT NULL REFERENCES subcategories (id) ON DELETE RESTRICT,
  PRIMARY KEY (creator_id, subcategory_id)
);
CREATE INDEX creator_subcategories_sub_idx ON creator_subcategories (subcategory_id);

CREATE TABLE creator_formats (
  creator_id uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  format_id  uuid NOT NULL REFERENCES formats (id) ON DELETE RESTRICT,
  PRIMARY KEY (creator_id, format_id)
);
CREATE INDEX creator_formats_format_idx ON creator_formats (format_id);

-- "Open to" (WS L1427): Paid, Barter, Affiliate, Events, Creator collaborations.
CREATE TABLE creator_collab_types (
  creator_id     uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  collab_type_id uuid NOT NULL REFERENCES collab_types (id) ON DELETE RESTRICT,
  PRIMARY KEY (creator_id, collab_type_id)
);
CREATE INDEX creator_collab_types_type_idx ON creator_collab_types (collab_type_id);

CREATE TABLE creator_languages (
  creator_id    uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  language_code text NOT NULL REFERENCES languages (code) ON DELETE RESTRICT,
  sort_order    smallint NOT NULL DEFAULT 0,
  PRIMARY KEY (creator_id, language_code)
);
CREATE INDEX creator_languages_code_idx ON creator_languages (language_code);

-- Staff and creator actions on the profile status (mirrors application_events).
CREATE TABLE profile_events (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id    uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  action        text NOT NULL CHECK (action IN ('SUBMIT', 'REPUBLISH', 'WITHDRAW', 'UNPUBLISH', 'APPROVE',
                                                'REQUEST_CHANGES', 'HIDE', 'RESTORE')),
  from_status   text NOT NULL,
  to_status     text NOT NULL,
  actor_type    text NOT NULL CHECK (actor_type IN ('CREATOR', 'STAFF', 'SYSTEM')),
  actor_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  message       text CHECK (length(message) <= 2000),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX profile_events_creator_idx ON profile_events (creator_id, created_at);
CREATE INDEX profile_events_actor_idx ON profile_events (actor_user_id);

-- Post-publish edits for staff review (D4): later edits publish immediately and are listed here.
CREATE TABLE profile_edits (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id  uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  field       text NOT NULL CHECK (length(field) <= 60),
  from_value  jsonb,
  to_value    jsonb,
  edited_at   timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES users (id) ON DELETE SET NULL
);
CREATE INDEX profile_edits_creator_idx ON profile_edits (creator_id, edited_at);
CREATE INDEX profile_edits_unreviewed_idx ON profile_edits (edited_at) WHERE reviewed_at IS NULL;
CREATE INDEX profile_edits_reviewed_by_idx ON profile_edits (reviewed_by);

-- Uploaded files (BUILD_SPEC §9 uploads). Private bucket, random keys; only READY assets used by a PUBLISHED
-- profile are served publicly, as re-encoded variants without EXIF.
CREATE TABLE media_assets (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_creator_id  uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  purpose           text NOT NULL CHECK (purpose IN ('AVATAR', 'COVER', 'PORTFOLIO')),
  storage_key       text NOT NULL UNIQUE CHECK (length(storage_key) <= 300),
  declared_mime     text NOT NULL CHECK (declared_mime IN ('image/jpeg', 'image/png', 'image/webp')),
  declared_bytes    integer NOT NULL CHECK (declared_bytes > 0),
  -- Set by processing, from the file itself (magic bytes), never from the client.
  mime              text,
  bytes             integer,
  width             integer,
  height            integer,
  sha256            bytea CHECK (length(sha256) = 32),
  status            text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'READY', 'REJECTED')),
  reject_reason     text CHECK (reject_reason IN ('NOT_UPLOADED', 'TOO_LARGE', 'UNSUPPORTED_TYPE', 'UNREADABLE', 'TOO_SMALL')),
  -- { "<name>": { "key", "mime", "width", "height", "bytes" } }
  variants          jsonb NOT NULL DEFAULT '{}'::jsonb,
  upload_expires_at timestamptz NOT NULL,
  confirmed_at      timestamptz,
  processed_at      timestamptz,
  deleted_at        timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'READY' OR (mime IS NOT NULL AND width IS NOT NULL AND height IS NOT NULL AND sha256 IS NOT NULL)),
  CHECK (status <> 'REJECTED' OR reject_reason IS NOT NULL)
);
CREATE INDEX media_assets_owner_idx ON media_assets (owner_creator_id, created_at);
CREATE INDEX media_assets_abandoned_idx ON media_assets (upload_expires_at) WHERE status = 'PENDING' AND confirmed_at IS NULL;
CREATE INDEX media_assets_deleted_idx ON media_assets (deleted_at) WHERE deleted_at IS NOT NULL;

ALTER TABLE creators ADD CONSTRAINT creators_avatar_fk FOREIGN KEY (avatar_media_id) REFERENCES media_assets (id) ON DELETE SET NULL;
ALTER TABLE creators ADD CONSTRAINT creators_cover_fk FOREIGN KEY (cover_media_id) REFERENCES media_assets (id) ON DELETE SET NULL;
CREATE INDEX creators_avatar_idx ON creators (avatar_media_id);
CREATE INDEX creators_cover_idx ON creators (cover_media_id);

-- Social links (Q23). ADDED_BY_CREATOR unless staff recorded a real ownership check; follower counts are
-- self-reported with a date and never presented as checked (§1).
CREATE TABLE social_accounts (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id           uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  platform_id          uuid NOT NULL REFERENCES social_platforms (id) ON DELETE RESTRICT,
  handle               text CHECK (length(handle) BETWEEN 1 AND 100),
  url                  text NOT NULL CHECK (url ~ '^https://[^\s.]+\.\S+$' AND length(url) <= 500),
  show_on_profile      boolean NOT NULL DEFAULT true,
  ownership_status     text NOT NULL DEFAULT 'ADDED_BY_CREATOR' CHECK (ownership_status IN ('ADDED_BY_CREATOR', 'OWNERSHIP_CHECKED')),
  ownership_method     text CHECK (ownership_method IN ('BIO_CODE', 'DM_FROM_ACCOUNT', 'OTHER')),
  ownership_checked_by uuid REFERENCES users (id) ON DELETE SET NULL,
  ownership_checked_at timestamptz,
  follower_count       bigint CHECK (follower_count >= 0),
  follower_source      text CHECK (follower_source IN ('SELF_REPORTED')),
  follower_as_of       date,
  is_primary           boolean NOT NULL DEFAULT false,
  sort_order           integer NOT NULL DEFAULT 0,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CHECK ((ownership_status = 'OWNERSHIP_CHECKED') = (ownership_checked_at IS NOT NULL AND ownership_method IS NOT NULL)),
  CHECK ((follower_count IS NULL) = (follower_source IS NULL) AND (follower_count IS NULL) = (follower_as_of IS NULL))
);
CREATE UNIQUE INDEX social_accounts_unique_url_idx ON social_accounts (creator_id, lower(url));
CREATE UNIQUE INDEX social_accounts_one_primary_idx ON social_accounts (creator_id) WHERE is_primary;
CREATE INDEX social_accounts_platform_idx ON social_accounts (platform_id);
CREATE INDEX social_accounts_checked_by_idx ON social_accounts (ownership_checked_by);
CREATE INDEX social_accounts_handle_trgm_idx ON social_accounts USING gin (lower(handle) gin_trgm_ops);

-- Links in bio (≤10 per creator, https only, ordered, on/off).
CREATE TABLE bio_links (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  title      text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 60),
  url        text NOT NULL CHECK (url ~ '^https://[^\s.]+\.\S+$' AND length(url) <= 500),
  enabled    boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bio_links_creator_idx ON bio_links (creator_id, sort_order);

-- The service enforces the limit with a clear message; the trigger is the backstop against races (§6).
CREATE FUNCTION bio_links_limit() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM creators WHERE id = NEW.creator_id FOR UPDATE;
  IF (SELECT count(*) FROM bio_links WHERE creator_id = NEW.creator_id) >= 10 THEN
    RAISE EXCEPTION 'bio link limit reached' USING ERRCODE = 'check_violation', CONSTRAINT = 'bio_links_max_10';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER bio_links_limit BEFORE INSERT ON bio_links FOR EACH ROW EXECUTE FUNCTION bio_links_limit();

-- Audience figures: self-reported and dated, never computed or estimated (§6).
CREATE TABLE audience_snapshots (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id   uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  platform_id  uuid REFERENCES social_platforms (id) ON DELETE RESTRICT,
  source       text NOT NULL DEFAULT 'SELF_REPORTED' CHECK (source IN ('SELF_REPORTED')),
  -- "Where these came from" (WS au2), e.g. "Instagram insights".
  source_note  text CHECK (length(source_note) <= 200),
  as_of        date NOT NULL,
  rows         jsonb NOT NULL CHECK (jsonb_typeof(rows) = 'array' AND jsonb_array_length(rows) <= 30),
  top_cities   jsonb CHECK (top_cities IS NULL OR jsonb_typeof(top_cities) = 'array'),
  age_bands    jsonb CHECK (age_bands IS NULL OR jsonb_typeof(age_bands) = 'array'),
  gender_split jsonb CHECK (gender_split IS NULL OR jsonb_typeof(gender_split) = 'array'),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audience_snapshots_creator_idx ON audience_snapshots (creator_id, as_of DESC);
CREATE INDEX audience_snapshots_platform_idx ON audience_snapshots (platform_id);

-- Services and rates. Rates are private unless creators.show_rates is on and the row is PUBLIC_RANGE; the public
-- side only ever sees "from ₹<lowest rate_min>" (§1).
CREATE TABLE services (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id      uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  name            text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  description     text CHECK (length(description) <= 500),
  platform_id     uuid REFERENCES content_platforms (id) ON DELETE RESTRICT,
  format_id       uuid REFERENCES formats (id) ON DELETE RESTRICT,
  rate_min_paise  bigint CHECK (rate_min_paise >= 0),
  rate_max_paise  bigint CHECK (rate_max_paise >= 0),
  currency        char(3) NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  rate_visibility text NOT NULL DEFAULT 'PUBLIC_RANGE' CHECK (rate_visibility IN ('PRIVATE', 'PUBLIC_RANGE')),
  turnaround_days integer CHECK (turnaround_days BETWEEN 0 AND 365),
  includes        jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(includes) = 'array'),
  sort_order      integer NOT NULL DEFAULT 0,
  active          boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (rate_max_paise IS NULL OR (rate_min_paise IS NOT NULL AND rate_max_paise >= rate_min_paise))
);
CREATE INDEX services_creator_idx ON services (creator_id, sort_order);
CREATE INDEX services_platform_idx ON services (platform_id);
CREATE INDEX services_format_idx ON services (format_id);

-- Portfolio. Views are self-reported with the date they were recorded (§1); collaboration_id links to a
-- collaboration from P4 (the foreign key is added there).
CREATE TABLE portfolio_items (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id        uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  kind              text NOT NULL CHECK (kind IN ('REEL', 'YOUTUBE', 'PHOTO', 'LINK')),
  title             text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 100),
  description       text CHECK (length(description) <= 1000),
  brand_name        text CHECK (length(brand_name) <= 100),
  url               text CHECK (url ~ '^https://[^\s.]+\.\S+$' AND length(url) <= 500),
  media_id          uuid REFERENCES media_assets (id) ON DELETE SET NULL,
  views             bigint CHECK (views >= 0),
  views_recorded_on date,
  views_source      text NOT NULL DEFAULT 'SELF_REPORTED' CHECK (views_source IN ('SELF_REPORTED')),
  is_featured       boolean NOT NULL DEFAULT false,
  is_case_study     boolean NOT NULL DEFAULT false,
  collaboration_id  uuid,
  visibility        text NOT NULL DEFAULT 'PUBLIC' CHECK (visibility IN ('PUBLIC', 'PRIVATE')),
  sort_order        integer NOT NULL DEFAULT 0,
  published_on      date,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (url IS NOT NULL OR media_id IS NOT NULL),
  CHECK ((views IS NULL) = (views_recorded_on IS NULL))
);
CREATE INDEX portfolio_items_creator_idx ON portfolio_items (creator_id, sort_order);
CREATE INDEX portfolio_items_media_idx ON portfolio_items (media_id);
CREATE INDEX portfolio_items_collaboration_idx ON portfolio_items (collaboration_id);

-- Media kit: which sections to show and the share link. Private fields can never be part of it (§6); the kit
-- DTO is built from the public allowlist and respects the visibility toggles (Q34).
CREATE TABLE media_kits (
  creator_id       uuid PRIMARY KEY REFERENCES creators (id) ON DELETE CASCADE,
  sections         jsonb NOT NULL DEFAULT '{"about":true,"audience":true,"services":true,"brandWork":true,"selectedWork":true}'::jsonb
                   CHECK (jsonb_typeof(sections) = 'object'),
  theme            text NOT NULL DEFAULT 'PAPER' CHECK (theme IN ('PAPER')),
  share_token_hash bytea UNIQUE CHECK (length(share_token_hash) = 32),
  share_enabled    boolean NOT NULL DEFAULT false,
  share_created_at timestamptz,
  last_shared_at   timestamptz,
  version          integer NOT NULL DEFAULT 1,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT share_enabled OR share_token_hash IS NOT NULL)
);

-- Insights (Q9): daily aggregates per creator, GROVYN_TRACKED. No visitor identifiers, no IPs, no cookies.
CREATE TABLE profile_view_daily (
  creator_id      uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  day             date NOT NULL,
  profile_views   integer NOT NULL DEFAULT 0 CHECK (profile_views >= 0),
  portfolio_views integer NOT NULL DEFAULT 0 CHECK (portfolio_views >= 0),
  shares          integer NOT NULL DEFAULT 0 CHECK (shares >= 0),
  enquiry_clicks  integer NOT NULL DEFAULT 0 CHECK (enquiry_clicks >= 0),
  -- { "<ReferrerBucket>": count }
  referrers       jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(referrers) = 'object'),
  PRIMARY KEY (creator_id, day)
);

-- Publication consent (§7: "publication consent recorded").
ALTER TABLE consents DROP CONSTRAINT consents_purpose_check;
ALTER TABLE consents ADD CONSTRAINT consents_purpose_check
  CHECK (purpose IN ('APPLICATION_PRIVACY', 'AGE_18_PLUS', 'PROFILE_PUBLICATION'));

-- Publish/unpublish and staff profile decisions are audited (§9).
ALTER TABLE audit_log DROP CONSTRAINT audit_log_category_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_category_check
  CHECK (category IN ('AUTH', 'DECISIONS', 'ENQUIRIES', 'PRIVACY', 'SETTINGS', 'EXPORTS', 'TEAM', 'PROFILES'));

CREATE TRIGGER creators_updated_at BEFORE UPDATE ON creators FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER media_assets_updated_at BEFORE UPDATE ON media_assets FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER social_accounts_updated_at BEFORE UPDATE ON social_accounts FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER bio_links_updated_at BEFORE UPDATE ON bio_links FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER audience_snapshots_updated_at BEFORE UPDATE ON audience_snapshots FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER services_updated_at BEFORE UPDATE ON services FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER portfolio_items_updated_at BEFORE UPDATE ON portfolio_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER media_kits_updated_at BEFORE UPDATE ON media_kits FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Down Migration
UPDATE audit_log SET category = 'SETTINGS' WHERE category = 'PROFILES';
ALTER TABLE audit_log DROP CONSTRAINT audit_log_category_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_category_check
  CHECK (category IN ('AUTH', 'DECISIONS', 'ENQUIRIES', 'PRIVACY', 'SETTINGS', 'EXPORTS', 'TEAM'));
DELETE FROM consents WHERE purpose = 'PROFILE_PUBLICATION';
ALTER TABLE consents DROP CONSTRAINT consents_purpose_check;
ALTER TABLE consents ADD CONSTRAINT consents_purpose_check CHECK (purpose IN ('APPLICATION_PRIVACY', 'AGE_18_PLUS'));
DROP TABLE profile_view_daily;
DROP TABLE media_kits;
DROP TABLE portfolio_items;
DROP TABLE services;
DROP TABLE audience_snapshots;
DROP TRIGGER bio_links_limit ON bio_links;
DROP FUNCTION bio_links_limit();
DROP TABLE bio_links;
DROP TABLE social_accounts;
ALTER TABLE creators DROP CONSTRAINT creators_avatar_fk;
ALTER TABLE creators DROP CONSTRAINT creators_cover_fk;
DROP TABLE media_assets;
DROP TABLE profile_edits;
DROP TABLE profile_events;
DROP TABLE creator_languages;
DROP TABLE creator_collab_types;
DROP TABLE creator_formats;
DROP TABLE creator_subcategories;
DROP TABLE creators;
