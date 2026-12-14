-- Up Migration
-- P6 network and directory (BUILD_SPEC §3J, §3N, §7 Network/Featured): directory search, featured placements,
-- connections, saved creators, blocks, collaboration requests and network limits.

-- ---------------------------------------------------------------------------------------------------------------
-- Directory search (ADR-016). The API builds a folded, transliterated search document per creator (search_text),
-- a phonetic key per word (search_keys, " k1 k2 ") and the folded name and handles (search_name, for ranking).
-- Triggers mark a creator stale when anything searchable changes; the API refreshes stale rows before it searches
-- and the worker refreshes them every minute, so search never shows old text for long.
ALTER TABLE creators
  ADD COLUMN search_text  text NOT NULL DEFAULT '',
  ADD COLUMN search_keys  text NOT NULL DEFAULT '',
  ADD COLUMN search_name  text NOT NULL DEFAULT '',
  ADD COLUMN search_stale boolean NOT NULL DEFAULT true;
CREATE INDEX creators_search_text_trgm_idx ON creators USING gin (search_text gin_trgm_ops);
CREATE INDEX creators_search_keys_trgm_idx ON creators USING gin (search_keys gin_trgm_ops);
CREATE INDEX creators_search_stale_idx ON creators (id) WHERE search_stale;

CREATE FUNCTION creators_mark_search_stale() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.display_name, NEW.slug, NEW.headline, NEW.city, NEW.district_id, NEW.state_id, NEW.country_code,
      NEW.primary_category_id, NEW.visibility)
     IS DISTINCT FROM
     (OLD.display_name, OLD.slug, OLD.headline, OLD.city, OLD.district_id, OLD.state_id, OLD.country_code,
      OLD.primary_category_id, OLD.visibility) THEN
    NEW.search_stale := true;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER creators_search_stale BEFORE UPDATE ON creators FOR EACH ROW EXECUTE FUNCTION creators_mark_search_stale();

CREATE FUNCTION creator_child_mark_search_stale() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cid uuid;
BEGIN
  IF TG_OP = 'DELETE' THEN cid := OLD.creator_id; ELSE cid := NEW.creator_id; END IF;
  UPDATE creators SET search_stale = true WHERE id = cid AND NOT search_stale;
  IF TG_OP = 'UPDATE' AND OLD.creator_id IS DISTINCT FROM NEW.creator_id THEN
    UPDATE creators SET search_stale = true WHERE id = OLD.creator_id AND NOT search_stale;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER creator_subcategories_search_stale AFTER INSERT OR UPDATE OR DELETE ON creator_subcategories
  FOR EACH ROW EXECUTE FUNCTION creator_child_mark_search_stale();
CREATE TRIGGER creator_languages_search_stale AFTER INSERT OR UPDATE OR DELETE ON creator_languages
  FOR EACH ROW EXECUTE FUNCTION creator_child_mark_search_stale();
CREATE TRIGGER creator_formats_search_stale AFTER INSERT OR UPDATE OR DELETE ON creator_formats
  FOR EACH ROW EXECUTE FUNCTION creator_child_mark_search_stale();
CREATE TRIGGER social_accounts_search_stale AFTER INSERT OR UPDATE OR DELETE ON social_accounts
  FOR EACH ROW EXECUTE FUNCTION creator_child_mark_search_stale();

-- Renaming a category, subcategory, district, state or language changes the documents that use it.
CREATE FUNCTION reference_mark_search_stale() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'categories' THEN
    UPDATE creators SET search_stale = true WHERE primary_category_id = NEW.id AND NOT search_stale;
  ELSIF TG_TABLE_NAME = 'subcategories' THEN
    UPDATE creators SET search_stale = true
     WHERE id IN (SELECT creator_id FROM creator_subcategories WHERE subcategory_id = NEW.id) AND NOT search_stale;
  ELSIF TG_TABLE_NAME = 'districts' THEN
    UPDATE creators SET search_stale = true WHERE district_id = NEW.id AND NOT search_stale;
  ELSIF TG_TABLE_NAME = 'states' THEN
    UPDATE creators SET search_stale = true WHERE state_id = NEW.id AND NOT search_stale;
  ELSIF TG_TABLE_NAME = 'languages' THEN
    UPDATE creators SET search_stale = true
     WHERE id IN (SELECT creator_id FROM creator_languages WHERE language_code = NEW.code) AND NOT search_stale;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER categories_search_stale AFTER UPDATE ON categories FOR EACH ROW EXECUTE FUNCTION reference_mark_search_stale();
CREATE TRIGGER subcategories_search_stale AFTER UPDATE ON subcategories FOR EACH ROW EXECUTE FUNCTION reference_mark_search_stale();
CREATE TRIGGER districts_search_stale AFTER UPDATE ON districts FOR EACH ROW EXECUTE FUNCTION reference_mark_search_stale();
CREATE TRIGGER states_search_stale AFTER UPDATE ON states FOR EACH ROW EXECUTE FUNCTION reference_mark_search_stale();
CREATE TRIGGER languages_search_stale AFTER UPDATE ON languages FOR EACH ROW EXECUTE FUNCTION reference_mark_search_stale();

-- ---------------------------------------------------------------------------------------------------------------
-- Featured placements (Q33): staff only, with a reason, a start and an optional end. One open placement per creator.
CREATE TABLE featured_creators (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id  uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  placement   text NOT NULL DEFAULT 'DIRECTORY' CHECK (placement IN ('DIRECTORY')),
  reason      text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 500),
  starts_on   date NOT NULL,
  ends_on     date,
  created_by  uuid REFERENCES users (id) ON DELETE SET NULL,
  ended_at    timestamptz,
  ended_by    uuid REFERENCES users (id) ON DELETE SET NULL,
  end_reason  text CHECK (length(end_reason) <= 500),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on IS NULL OR ends_on >= starts_on),
  CHECK (ended_at IS NOT NULL OR (ended_by IS NULL AND end_reason IS NULL))
);
CREATE UNIQUE INDEX featured_creators_open_idx ON featured_creators (creator_id, placement) WHERE ended_at IS NULL;
CREATE INDEX featured_creators_active_idx ON featured_creators (placement, starts_on, ends_on) WHERE ended_at IS NULL;
CREATE INDEX featured_creators_created_by_idx ON featured_creators (created_by);
CREATE INDEX featured_creators_ended_by_idx ON featured_creators (ended_by);
CREATE TRIGGER featured_creators_updated_at BEFORE UPDATE ON featured_creators FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------------------------------------------
-- Network limits (§7 Network: "configurable"). Exactly one row; staff edit it in the ops view (P7).
CREATE TABLE network_settings (
  id                          boolean PRIMARY KEY DEFAULT true CHECK (id),
  connection_requests_per_day integer NOT NULL DEFAULT 20 CHECK (connection_requests_per_day BETWEEN 1 AND 1000),
  collab_requests_per_day     integer NOT NULL DEFAULT 10 CHECK (collab_requests_per_day BETWEEN 1 AND 1000),
  decline_cooldown_days       integer NOT NULL DEFAULT 30 CHECK (decline_cooldown_days BETWEEN 0 AND 365),
  collab_request_expiry_days  integer NOT NULL DEFAULT 30 CHECK (collab_request_expiry_days BETWEEN 1 AND 365),
  version                     integer NOT NULL DEFAULT 1,
  updated_by                  uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now()
);
INSERT INTO network_settings DEFAULT VALUES;
CREATE TRIGGER network_settings_updated_at BEFORE UPDATE ON network_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------------------------------------------
-- Connections: one active (pending or accepted) row per pair, either direction. Note ≤ 200 (SQL003).
CREATE TABLE connections (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id  uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  addressee_id  uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  status        text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN', 'REMOVED')),
  note          text CHECK (length(note) <= 200),
  responded_at  timestamptz,
  ended_at      timestamptz,
  ended_by      uuid REFERENCES creators (id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (requester_id <> addressee_id),
  CHECK (status NOT IN ('ACCEPTED', 'DECLINED', 'REMOVED') OR responded_at IS NOT NULL),
  CHECK (status NOT IN ('WITHDRAWN', 'REMOVED') OR ended_at IS NOT NULL)
);
CREATE UNIQUE INDEX connections_active_pair_idx ON connections (least(requester_id, addressee_id), greatest(requester_id, addressee_id))
  WHERE status IN ('PENDING', 'ACCEPTED');
CREATE INDEX connections_addressee_idx ON connections (addressee_id, status, created_at DESC, id);
CREATE INDEX connections_requester_idx ON connections (requester_id, status, created_at DESC, id);
CREATE INDEX connections_ended_by_idx ON connections (ended_by);
CREATE TRIGGER connections_updated_at BEFORE UPDATE ON connections FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE saved_creators (
  creator_id        uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  saved_creator_id  uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  created_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (creator_id, saved_creator_id),
  CHECK (creator_id <> saved_creator_id)
);
CREATE INDEX saved_creators_saved_idx ON saved_creators (saved_creator_id);
CREATE INDEX saved_creators_list_idx ON saved_creators (creator_id, created_at DESC);

CREATE TABLE blocks (
  blocker_id  uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  blocked_id  uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX blocks_blocked_idx ON blocks (blocked_id);
CREATE INDEX blocks_list_idx ON blocks (blocker_id, created_at DESC);

-- Collaboration requests between creators (WS collabReqModal; idea 10–600).
CREATE TABLE collab_requests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id  uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  recipient_id  uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('COLLAB_VIDEO', 'JOINT_SHOOT', 'GUEST_APPEARANCE', 'EVENT_OR_MEETUP', 'OTHER')),
  idea          text NOT NULL CHECK (length(btrim(idea)) BETWEEN 10 AND 600),
  timing        text NOT NULL DEFAULT 'Flexible' CHECK (length(btrim(timing)) BETWEEN 1 AND 100),
  budget        text NOT NULL CHECK (budget IN ('NO_BUDGET', 'SPLIT_COSTS', 'BRAND_PAYING', 'REQUESTER_PAYS')),
  status        text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN', 'EXPIRED')),
  responded_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (requester_id <> recipient_id),
  CHECK (status NOT IN ('ACCEPTED', 'DECLINED') OR responded_at IS NOT NULL)
);
CREATE INDEX collab_requests_recipient_idx ON collab_requests (recipient_id, status, created_at DESC, id);
CREATE INDEX collab_requests_requester_idx ON collab_requests (requester_id, created_at DESC, id);
CREATE INDEX collab_requests_pending_idx ON collab_requests (created_at) WHERE status = 'PENDING';
CREATE TRIGGER collab_requests_updated_at BEFORE UPDATE ON collab_requests FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Either side may track an accepted request as a collaboration in their own workspace (one each).
ALTER TABLE collaborations DROP CONSTRAINT collaborations_collab_request_id_key;
ALTER TABLE collaborations ADD CONSTRAINT collaborations_collab_request_fk
  FOREIGN KEY (collab_request_id) REFERENCES collab_requests (id) ON DELETE SET NULL;
CREATE UNIQUE INDEX collaborations_collab_request_idx ON collaborations (creator_id, collab_request_id) WHERE collab_request_id IS NOT NULL;
CREATE INDEX collaborations_collab_request_fk_idx ON collaborations (collab_request_id);

-- Public reports may come from visitors without an email (DIR report form): the hashed IP identifies the source.
ALTER TABLE reports ADD COLUMN reporter_ip_hash bytea;
ALTER TABLE reports DROP CONSTRAINT reports_check;
ALTER TABLE reports ADD CONSTRAINT reports_reporter_check
  CHECK (reporter_user_id IS NOT NULL OR reporter_email IS NOT NULL OR reporter_ip_hash IS NOT NULL);

-- Today: incoming connection and collaboration requests ("New for you").
ALTER TABLE tasks DROP CONSTRAINT tasks_kind_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_kind_check
  CHECK (kind IN ('MANUAL', 'ENQUIRY', 'FOLLOW_UP', 'DELIVERABLE', 'REVISION', 'PUBLISH', 'WAITING', 'RIGHTS_ENDING',
                  'EXCLUSIVITY_ENDING', 'CONTENT', 'INVOICE', 'PAYMENT', 'REMINDER', 'CONNECTION', 'COLLAB_REQUEST'));
ALTER TABLE tasks DROP CONSTRAINT tasks_source_type_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_source_type_check
  CHECK (source_type IN ('BRAND_ENQUIRY', 'DEAL', 'DELIVERABLE', 'COLLABORATION', 'CONTENT_PLAN_ITEM', 'INVOICE',
                         'CONNECTION_REQUEST', 'COLLAB_REQUEST'));

-- Down Migration
DELETE FROM tasks WHERE kind IN ('CONNECTION', 'COLLAB_REQUEST') OR source_type IN ('CONNECTION_REQUEST', 'COLLAB_REQUEST');
ALTER TABLE tasks DROP CONSTRAINT tasks_source_type_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_source_type_check
  CHECK (source_type IN ('BRAND_ENQUIRY', 'DEAL', 'DELIVERABLE', 'COLLABORATION', 'CONTENT_PLAN_ITEM', 'INVOICE'));
ALTER TABLE tasks DROP CONSTRAINT tasks_kind_check;
ALTER TABLE tasks ADD CONSTRAINT tasks_kind_check
  CHECK (kind IN ('MANUAL', 'ENQUIRY', 'FOLLOW_UP', 'DELIVERABLE', 'REVISION', 'PUBLISH', 'WAITING', 'RIGHTS_ENDING',
                  'EXCLUSIVITY_ENDING', 'CONTENT', 'INVOICE', 'PAYMENT', 'REMINDER'));
DELETE FROM reports WHERE reporter_user_id IS NULL AND reporter_email IS NULL;
ALTER TABLE reports DROP CONSTRAINT reports_reporter_check;
ALTER TABLE reports ADD CONSTRAINT reports_check CHECK (reporter_user_id IS NOT NULL OR reporter_email IS NOT NULL);
ALTER TABLE reports DROP COLUMN reporter_ip_hash;
DROP INDEX collaborations_collab_request_fk_idx;
DROP INDEX collaborations_collab_request_idx;
ALTER TABLE collaborations DROP CONSTRAINT collaborations_collab_request_fk;
UPDATE collaborations c SET collab_request_id = NULL
 WHERE collab_request_id IS NOT NULL
   AND EXISTS (SELECT 1 FROM collaborations o WHERE o.collab_request_id = c.collab_request_id AND o.id < c.id);
ALTER TABLE collaborations ADD CONSTRAINT collaborations_collab_request_id_key UNIQUE (collab_request_id);
DROP TABLE collab_requests;
DROP TABLE blocks;
DROP TABLE saved_creators;
DROP TABLE connections;
DROP TABLE network_settings;
DROP TABLE featured_creators;
DROP TRIGGER languages_search_stale ON languages;
DROP TRIGGER states_search_stale ON states;
DROP TRIGGER districts_search_stale ON districts;
DROP TRIGGER subcategories_search_stale ON subcategories;
DROP TRIGGER categories_search_stale ON categories;
DROP FUNCTION reference_mark_search_stale();
DROP TRIGGER social_accounts_search_stale ON social_accounts;
DROP TRIGGER creator_formats_search_stale ON creator_formats;
DROP TRIGGER creator_languages_search_stale ON creator_languages;
DROP TRIGGER creator_subcategories_search_stale ON creator_subcategories;
DROP FUNCTION creator_child_mark_search_stale();
DROP TRIGGER creators_search_stale ON creators;
DROP FUNCTION creators_mark_search_stale();
DROP INDEX creators_search_stale_idx;
DROP INDEX creators_search_keys_trgm_idx;
DROP INDEX creators_search_text_trgm_idx;
ALTER TABLE creators DROP COLUMN search_stale, DROP COLUMN search_name, DROP COLUMN search_keys, DROP COLUMN search_text;
