-- Up Migration
-- Creator workspace core (BUILD_SPEC §3C–F, §3H, §6 Workspace, §7 Deals / Enquiry inbox / Deliverables / Usage
-- rights / Tasks; ADR-014): brands and contacts, deals and their activity, the routed brand-enquiry inbox,
-- collaborations with deliverables, revisions, usage rights, exclusivity, barter and campaign metrics, the content
-- planner, tasks (manual and automatic) and the founding setup checklist. Every row is private to one creator and
-- every query is scoped by creator_id. Money is paise (bigint); calendar days are DATE.

-- Workspace preferences that P4 rules read (edited in Settings, P7).
ALTER TABLE creators
  ADD COLUMN follow_up_days   integer NOT NULL DEFAULT 3 CHECK (follow_up_days BETWEEN 1 AND 30),
  ADD COLUMN pay_within_days  integer NOT NULL DEFAULT 15 CHECK (pay_within_days BETWEEN 0 AND 365),
  -- Founding setup checklist: "Share your profile link" is a stored flag (ADR-009.12); the card can be hidden.
  ADD COLUMN setup_shared_at  timestamptz,
  ADD COLUMN setup_hidden_at  timestamptz;

CREATE TABLE brands (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id        uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  name              text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  website           text CHECK (length(website) <= 300),
  industry          text CHECK (length(industry) <= 80),
  city              text CHECK (length(city) <= 80),
  instagram_handle  text CHECK (length(instagram_handle) <= 80),
  source            text NOT NULL DEFAULT 'OWN_PITCH'
                    CHECK (source IN ('INSTAGRAM_DM', 'WHATSAPP', 'EMAIL', 'PHONE', 'GROVYN_ENQUIRY', 'REFERRAL',
                                      'EVENT', 'OWN_PITCH', 'AGENCY', 'OTHER')),
  relationship      text NOT NULL DEFAULT 'NEW'
                    CHECK (relationship IN ('NEW', 'ACTIVE', 'PAST_CLIENT', 'PAUSED', 'DO_NOT_WORK_WITH')),
  notes             text CHECK (length(notes) <= 5000),
  tags              text[] NOT NULL DEFAULT '{}' CHECK (cardinality(tags) <= 20),
  version           integer NOT NULL DEFAULT 1,
  deleted_at        timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
-- One brand per name per creator, case-insensitive (find-or-create, §3D).
CREATE UNIQUE INDEX brands_creator_name_idx ON brands (creator_id, lower(name)) WHERE deleted_at IS NULL;
CREATE INDEX brands_creator_updated_idx ON brands (creator_id, updated_at DESC, id DESC) WHERE deleted_at IS NULL;

CREATE TABLE brand_contacts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand_id    uuid NOT NULL REFERENCES brands (id) ON DELETE CASCADE,
  creator_id  uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  role        text CHECK (length(role) <= 80),
  channel     text NOT NULL DEFAULT 'WHATSAPP' CHECK (channel IN ('WHATSAPP', 'EMAIL', 'PHONE', 'INSTAGRAM')),
  value       text NOT NULL CHECK (length(btrim(value)) BETWEEN 1 AND 200),
  email       citext CHECK (length(email) <= 254),
  phone       text CHECK (length(phone) <= 20),
  notes       text CHECK (length(notes) <= 1000),
  is_primary  boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX brand_contacts_brand_idx ON brand_contacts (brand_id);
CREATE INDEX brand_contacts_creator_idx ON brand_contacts (creator_id);

-- Brand enquiries from the public form (P7 builds the form and the admin routing; P4 builds the creator's inbox).
CREATE TABLE brand_enquiries (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id        uuid NOT NULL UNIQUE,
  org_name             text NOT NULL CHECK (length(btrim(org_name)) BETWEEN 1 AND 120),
  contact_name         text NOT NULL CHECK (length(btrim(contact_name)) BETWEEN 1 AND 100),
  email                citext NOT NULL CHECK (length(email) <= 254),
  phone_encrypted      text,
  website              text CHECK (length(website) <= 300),
  city                 text CHECK (length(city) <= 80),
  industry_id          uuid REFERENCES industries (id) ON DELETE RESTRICT,
  creator_category_id  uuid REFERENCES categories (id) ON DELETE RESTRICT,
  budget_range_id      uuid REFERENCES budget_ranges (id) ON DELETE RESTRICT,
  timeline_id          uuid REFERENCES timelines (id) ON DELETE RESTRICT,
  brief                text NOT NULL CHECK (length(btrim(brief)) BETWEEN 1 AND 2000),
  status               text NOT NULL DEFAULT 'NEW'
                       CHECK (status IN ('NEW', 'REVIEWING', 'CONTACTED', 'QUALIFIED', 'IN_DISCUSSION', 'CONVERTED',
                                         'CLOSED', 'NOT_QUALIFIED')),
  owner_staff_id       uuid REFERENCES users (id) ON DELETE SET NULL,
  follow_up_on         date,
  routed_at            timestamptz,
  ip_hash              bytea,
  version              integer NOT NULL DEFAULT 1,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX brand_enquiries_email_idx ON brand_enquiries (email, created_at DESC);
CREATE INDEX brand_enquiries_status_idx ON brand_enquiries (status, created_at DESC);
CREATE INDEX brand_enquiries_industry_idx ON brand_enquiries (industry_id);
CREATE INDEX brand_enquiries_category_idx ON brand_enquiries (creator_category_id);
CREATE INDEX brand_enquiries_budget_idx ON brand_enquiries (budget_range_id);
CREATE INDEX brand_enquiries_timeline_idx ON brand_enquiries (timeline_id);
CREATE INDEX brand_enquiries_owner_idx ON brand_enquiries (owner_staff_id);

-- Deals reference collaborations and the other way round; the deal → collaboration FK is added below.
CREATE TABLE deals (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id             uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  brand_id               uuid NOT NULL REFERENCES brands (id) ON DELETE RESTRICT,
  title                  text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  services_text          text CHECK (length(services_text) <= 500),
  stage                  text NOT NULL CHECK (stage IN ('LEAD', 'PITCHED', 'TALKING', 'NEGOTIATING', 'WON', 'LOST')),
  source                 text NOT NULL
                         CHECK (source IN ('INSTAGRAM_DM', 'WHATSAPP', 'EMAIL', 'PHONE', 'GROVYN_ENQUIRY', 'REFERRAL',
                                           'EVENT', 'OWN_PITCH', 'AGENCY', 'OTHER')),
  estimated_value_paise  bigint CHECK (estimated_value_paise BETWEEN 0 AND 100000000000),
  currency               char(3) NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  expected_close_on      date,
  next_follow_up_on      date,
  last_contact_at        timestamptz,
  lost_reason            text CHECK (lost_reason IN ('BUDGET_TOO_LOW', 'NO_REPLY', 'CHOSE_SOMEONE_ELSE', 'TIMING',
                                                     'NOT_RIGHT_FIT', 'OTHER')),
  won_at                 timestamptz,
  lost_at                timestamptz,
  collaboration_id       uuid UNIQUE,
  brand_enquiry_id       uuid REFERENCES brand_enquiries (id) ON DELETE SET NULL,
  notes                  text CHECK (length(notes) <= 5000),
  links                  jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(links) = 'array' AND jsonb_array_length(links) <= 20),
  version                integer NOT NULL DEFAULT 1,
  deleted_at             timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CHECK ((stage = 'WON') = (won_at IS NOT NULL)),
  CHECK ((stage = 'LOST') = (lost_at IS NOT NULL AND lost_reason IS NOT NULL)),
  CHECK (stage = 'WON' OR collaboration_id IS NULL),
  CHECK (stage NOT IN ('WON', 'LOST') OR next_follow_up_on IS NULL)
);
CREATE INDEX deals_creator_stage_idx ON deals (creator_id, stage, updated_at DESC, id DESC) WHERE deleted_at IS NULL;
CREATE INDEX deals_brand_idx ON deals (brand_id);
CREATE INDEX deals_enquiry_idx ON deals (brand_enquiry_id);
CREATE INDEX deals_follow_up_idx ON deals (creator_id, next_follow_up_on) WHERE deleted_at IS NULL AND next_follow_up_on IS NOT NULL;

CREATE TABLE deal_activities (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id     uuid NOT NULL REFERENCES deals (id) ON DELETE CASCADE,
  creator_id  uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  kind        text NOT NULL
              CHECK (kind IN ('MESSAGE', 'CALL', 'EMAIL', 'MEETING', 'PROPOSAL_SENT', 'THEY_REPLIED', 'ENQUIRY_RECEIVED',
                              'ENQUIRY_ACCEPTED', 'FOLLOW_UP', 'STAGE_CHANGED', 'WON', 'LOST', 'REOPENED')),
  body        text CHECK (length(body) <= 2000),
  from_stage  text,
  to_stage    text,
  at          timestamptz NOT NULL DEFAULT now(),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX deal_activities_deal_idx ON deal_activities (deal_id, at DESC, id DESC);
CREATE INDEX deal_activities_creator_idx ON deal_activities (creator_id, at DESC);

-- The routed inbox: one row per (enquiry, creator). REPORTED per ADR-009.2.
CREATE TABLE brand_enquiry_creators (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_id      uuid NOT NULL REFERENCES brand_enquiries (id) ON DELETE CASCADE,
  creator_id      uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  routed_at       timestamptz NOT NULL DEFAULT now(),
  routed_by       uuid REFERENCES users (id) ON DELETE SET NULL,
  creator_status  text NOT NULL DEFAULT 'NEW' CHECK (creator_status IN ('NEW', 'ACCEPTED', 'DECLINED', 'REPORTED')),
  decline_reason  text CHECK (decline_reason IN ('NOT_AVAILABLE_ON_DATES', 'BUDGET_TOO_LOW', 'NOT_RIGHT_FIT', 'OTHER')),
  responded_at    timestamptz,
  deal_id         uuid UNIQUE REFERENCES deals (id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (enquiry_id, creator_id),
  CHECK ((creator_status = 'NEW') = (responded_at IS NULL)),
  CHECK (creator_status = 'DECLINED' OR decline_reason IS NULL)
);
CREATE INDEX brand_enquiry_creators_creator_idx ON brand_enquiry_creators (creator_id, routed_at DESC);
CREATE INDEX brand_enquiry_creators_routed_by_idx ON brand_enquiry_creators (routed_by);

-- Reports from creators and the public (P4 writes enquiry reports; P6/P7 add the rest and the safety desk).
CREATE TABLE reports (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_user_id  uuid REFERENCES users (id) ON DELETE SET NULL,
  reporter_email    citext CHECK (length(reporter_email) <= 254),
  target_type       text NOT NULL CHECK (target_type IN ('CREATOR', 'BRAND_ENQUIRY', 'CONNECTION_REQUEST', 'COLLAB_REQUEST')),
  target_id         uuid NOT NULL,
  reason            text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 80),
  details           text CHECK (length(details) <= 2000),
  status            text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_REVIEW', 'ACTIONED', 'DISMISSED')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (reporter_user_id IS NOT NULL OR reporter_email IS NOT NULL)
);
CREATE INDEX reports_target_idx ON reports (target_type, target_id);
CREATE INDEX reports_status_idx ON reports (status, created_at DESC);
CREATE INDEX reports_reporter_idx ON reports (reporter_user_id);

CREATE TABLE collaborations (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id              uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  deal_id                 uuid UNIQUE REFERENCES deals (id) ON DELETE SET NULL,
  brand_id                uuid REFERENCES brands (id) ON DELETE RESTRICT,
  -- Creator-to-creator collaborations (P6 "track" a collaboration request).
  partner_creator_id      uuid REFERENCES creators (id) ON DELETE SET NULL,
  collab_request_id       uuid UNIQUE,
  title                   text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  status                  text NOT NULL DEFAULT 'NOT_STARTED'
                          CHECK (status IN ('NOT_STARTED', 'IN_PRODUCTION', 'WAITING_ON_BRAND', 'COMPLETED', 'CANCELLED')),
  brief                   text CHECK (length(brief) <= 5000),
  "references"            jsonb NOT NULL DEFAULT '[]'
                          CHECK (jsonb_typeof("references") = 'array' AND jsonb_array_length("references") <= 20),
  agreed_fee_paise        bigint NOT NULL DEFAULT 0 CHECK (agreed_fee_paise BETWEEN 0 AND 100000000000),
  currency                char(3) NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  default_revision_limit  integer NOT NULL DEFAULT 1 CHECK (default_revision_limit BETWEEN 0 AND 20),
  contract_status         text NOT NULL DEFAULT 'NOT_DISCUSSED'
                          CHECK (contract_status IN ('NOT_DISCUSSED', 'AGREED_WHATSAPP', 'AGREED_EMAIL', 'DRAFT_SENT', 'SIGNED')),
  contract_link           text CHECK (length(contract_link) <= 500),
  advance_pct             integer NOT NULL DEFAULT 0 CHECK (advance_pct BETWEEN 0 AND 100),
  pay_within_days         integer NOT NULL DEFAULT 15 CHECK (pay_within_days BETWEEN 0 AND 365),
  start_on                date,
  end_on                  date,
  completed_at            timestamptz,
  cancelled_at            timestamptz,
  version                 integer NOT NULL DEFAULT 1,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CHECK (brand_id IS NOT NULL OR partner_creator_id IS NOT NULL OR collab_request_id IS NOT NULL),
  CHECK (partner_creator_id IS NULL OR partner_creator_id <> creator_id),
  CHECK ((status = 'COMPLETED') = (completed_at IS NOT NULL)),
  CHECK ((status = 'CANCELLED') = (cancelled_at IS NOT NULL))
);
CREATE INDEX collaborations_creator_idx ON collaborations (creator_id, updated_at DESC, id DESC);
CREATE INDEX collaborations_brand_idx ON collaborations (brand_id);
CREATE INDEX collaborations_partner_idx ON collaborations (partner_creator_id);
ALTER TABLE deals ADD CONSTRAINT deals_collaboration_fk FOREIGN KEY (collaboration_id) REFERENCES collaborations (id) ON DELETE SET NULL;
-- P3 left portfolio_items.collaboration_id without a key because collaborations did not exist yet.
ALTER TABLE portfolio_items ADD CONSTRAINT portfolio_items_collaboration_fk
  FOREIGN KEY (collaboration_id) REFERENCES collaborations (id) ON DELETE SET NULL;

CREATE TABLE deliverables (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collaboration_id uuid NOT NULL REFERENCES collaborations (id) ON DELETE CASCADE,
  creator_id       uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  title            text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  platform         text NOT NULL DEFAULT 'INSTAGRAM'
                   CHECK (platform IN ('INSTAGRAM', 'YOUTUBE', 'FACEBOOK', 'DELIVERY_APPS', 'WEBSITE', 'ON_LOCATION', 'OTHER')),
  quantity         integer NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 100),
  due_on           date,
  publish_by_on    date,
  status           text NOT NULL DEFAULT 'TO_DO'
                   CHECK (status IN ('TO_DO', 'IN_PROGRESS', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED', 'PUBLISHED')),
  revision_limit   integer NOT NULL DEFAULT 1 CHECK (revision_limit BETWEEN 0 AND 20),
  live_url         text CHECK (live_url ~ '^https?://' AND length(live_url) <= 500),
  published_at     timestamptz,
  notes            text CHECK (length(notes) <= 2000),
  sort_order       integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  -- PUBLISHED needs the live link (ADR-009.10).
  CHECK (status <> 'PUBLISHED' OR (live_url IS NOT NULL AND published_at IS NOT NULL))
);
CREATE INDEX deliverables_collaboration_idx ON deliverables (collaboration_id, sort_order);
CREATE INDEX deliverables_creator_due_idx ON deliverables (creator_id, due_on);

-- revisions_used = count(*); going past revision_limit is allowed and flagged (overLimit), never blocked (§7).
CREATE TABLE deliverable_revisions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deliverable_id  uuid NOT NULL REFERENCES deliverables (id) ON DELETE CASCADE,
  creator_id      uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  note            text NOT NULL CHECK (length(btrim(note)) BETWEEN 1 AND 2000),
  requested_at    timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX deliverable_revisions_deliverable_idx ON deliverable_revisions (deliverable_id, requested_at);
CREATE INDEX deliverable_revisions_creator_idx ON deliverable_revisions (creator_id);

-- One record per collaboration (PUT semantics). ends_on = starts_on + months in calendar months (§7), computed by
-- the API and stored so "ending soon" queries can use an index.
CREATE TABLE usage_rights (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collaboration_id  uuid NOT NULL UNIQUE REFERENCES collaborations (id) ON DELETE CASCADE,
  creator_id        uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  scope_text        text NOT NULL CHECK (length(btrim(scope_text)) BETWEEN 1 AND 300),
  channels          text[] NOT NULL DEFAULT '{}' CHECK (cardinality(channels) <= 10),
  paid_usage        boolean NOT NULL DEFAULT false,
  territory         text CHECK (length(territory) <= 120),
  starts_on         date NOT NULL,
  months            integer NOT NULL CHECK (months BETWEEN 0 AND 120),
  ends_on           date NOT NULL,
  notes             text CHECK (length(notes) <= 1000),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_on >= starts_on)
);
CREATE INDEX usage_rights_creator_end_idx ON usage_rights (creator_id, ends_on);

CREATE TABLE exclusivities (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collaboration_id  uuid NOT NULL UNIQUE REFERENCES collaborations (id) ON DELETE CASCADE,
  creator_id        uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  text              text NOT NULL CHECK (length(btrim(text)) BETWEEN 1 AND 300),
  category          text CHECK (length(category) <= 80),
  starts_on         date,
  ends_on           date,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (starts_on IS NULL OR ends_on IS NULL OR ends_on >= starts_on)
);
CREATE INDEX exclusivities_creator_end_idx ON exclusivities (creator_id, ends_on);

-- One barter record per collaboration, as the UI has it. Barter can count as income: "Check with your CA".
CREATE TABLE barter_items (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collaboration_id  uuid NOT NULL UNIQUE REFERENCES collaborations (id) ON DELETE CASCADE,
  creator_id        uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  item              text NOT NULL CHECK (length(btrim(item)) BETWEEN 1 AND 200),
  value_paise       bigint NOT NULL DEFAULT 0 CHECK (value_paise BETWEEN 0 AND 100000000000),
  received          boolean NOT NULL DEFAULT false,
  received_on       date,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (received OR received_on IS NULL)
);
CREATE INDEX barter_items_creator_idx ON barter_items (creator_id);

-- Campaign report figures the creator types in: always SELF_REPORTED with the date recorded (§1).
CREATE TABLE campaign_metrics (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collaboration_id  uuid NOT NULL REFERENCES collaborations (id) ON DELETE CASCADE,
  creator_id        uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  deliverable_id    uuid REFERENCES deliverables (id) ON DELETE SET NULL,
  metric            text NOT NULL CHECK (length(btrim(metric)) BETWEEN 1 AND 60),
  value             bigint NOT NULL CHECK (value BETWEEN 0 AND 100000000000),
  recorded_on       date NOT NULL,
  source            text NOT NULL DEFAULT 'SELF_REPORTED' CHECK (source = 'SELF_REPORTED'),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX campaign_metrics_collaboration_idx ON campaign_metrics (collaboration_id, recorded_on);
CREATE INDEX campaign_metrics_creator_idx ON campaign_metrics (creator_id);
CREATE INDEX campaign_metrics_deliverable_idx ON campaign_metrics (deliverable_id);

CREATE TABLE content_plan_items (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id         uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  title              text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 120),
  stage              text NOT NULL DEFAULT 'IDEAS' CHECK (stage IN ('IDEAS', 'DRAFTING', 'SCHEDULED', 'PUBLISHED')),
  platform           text NOT NULL DEFAULT 'INSTAGRAM'
                     CHECK (platform IN ('INSTAGRAM', 'YOUTUBE', 'FACEBOOK', 'DELIVERY_APPS', 'WEBSITE', 'ON_LOCATION', 'OTHER')),
  planned_on         date,
  caption            text CHECK (length(caption) <= 2200),
  reference_url      text CHECK (length(reference_url) <= 500),
  collaboration_id   uuid REFERENCES collaborations (id) ON DELETE SET NULL,
  portfolio_item_id  uuid UNIQUE REFERENCES portfolio_items (id) ON DELETE SET NULL,
  published_at       timestamptz,
  version            integer NOT NULL DEFAULT 1,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX content_plan_items_creator_idx ON content_plan_items (creator_id, stage, planned_on);
CREATE INDEX content_plan_items_collaboration_idx ON content_plan_items (collaboration_id);

-- One task system (§3C). Automatic tasks are kept in step with their source by dedupe_key; `fingerprint` is the
-- source state the task was made for (e.g. the due date): a changed fingerprint reopens a done or dismissed task.
CREATE TABLE tasks (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id     uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  kind           text NOT NULL
                 CHECK (kind IN ('MANUAL', 'ENQUIRY', 'FOLLOW_UP', 'DELIVERABLE', 'REVISION', 'PUBLISH', 'WAITING',
                                 'RIGHTS_ENDING', 'EXCLUSIVITY_ENDING', 'CONTENT')),
  title          text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  sub            text CHECK (length(sub) <= 200),
  due_on         date,
  status         text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'DONE', 'SNOOZED', 'DISMISSED')),
  snoozed_until  date,
  source_type    text CHECK (source_type IN ('BRAND_ENQUIRY', 'DEAL', 'DELIVERABLE', 'COLLABORATION', 'CONTENT_PLAN_ITEM')),
  source_id      uuid,
  dedupe_key     text CHECK (length(dedupe_key) <= 120),
  fingerprint    text CHECK (length(fingerprint) <= 120),
  is_auto        boolean NOT NULL DEFAULT false,
  -- Why a task closed: the creator acted on it, or (automatic tasks) its source no longer needs anything.
  closed_by      text CHECK (closed_by IN ('CREATOR', 'SOURCE')),
  completed_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (creator_id, dedupe_key),
  CHECK (is_auto = (dedupe_key IS NOT NULL)),
  CHECK (is_auto = (kind <> 'MANUAL')),
  CHECK ((status = 'SNOOZED') = (snoozed_until IS NOT NULL)),
  CHECK ((status = 'DONE') = (completed_at IS NOT NULL))
);
CREATE INDEX tasks_creator_open_idx ON tasks (creator_id, status, due_on);
CREATE INDEX tasks_source_idx ON tasks (source_type, source_id);

-- "Book your free setup call" (§3P). The phone is private and encrypted.
CREATE TABLE setup_call_requests (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  creator_id       uuid NOT NULL REFERENCES creators (id) ON DELETE CASCADE,
  mode             text NOT NULL CHECK (mode IN ('PHONE', 'WHATSAPP_VIDEO', 'IN_PERSON_RAIPUR')),
  time_slot        text NOT NULL CHECK (time_slot IN ('MORNING', 'AFTERNOON', 'EVENING')),
  phone_encrypted  text NOT NULL,
  note             text CHECK (length(note) <= 1000),
  status           text NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED', 'SCHEDULED', 'DONE', 'CANCELLED')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX setup_call_requests_creator_idx ON setup_call_requests (creator_id, created_at DESC);
CREATE INDEX setup_call_requests_status_idx ON setup_call_requests (status, created_at);

CREATE TRIGGER brands_updated_at BEFORE UPDATE ON brands FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER brand_contacts_updated_at BEFORE UPDATE ON brand_contacts FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER brand_enquiries_updated_at BEFORE UPDATE ON brand_enquiries FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER brand_enquiry_creators_updated_at BEFORE UPDATE ON brand_enquiry_creators FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER reports_updated_at BEFORE UPDATE ON reports FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER deals_updated_at BEFORE UPDATE ON deals FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER collaborations_updated_at BEFORE UPDATE ON collaborations FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER deliverables_updated_at BEFORE UPDATE ON deliverables FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER usage_rights_updated_at BEFORE UPDATE ON usage_rights FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER exclusivities_updated_at BEFORE UPDATE ON exclusivities FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER barter_items_updated_at BEFORE UPDATE ON barter_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER campaign_metrics_updated_at BEFORE UPDATE ON campaign_metrics FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER content_plan_items_updated_at BEFORE UPDATE ON content_plan_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER tasks_updated_at BEFORE UPDATE ON tasks FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER setup_call_requests_updated_at BEFORE UPDATE ON setup_call_requests FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Down Migration
DROP TABLE setup_call_requests;
DROP TABLE tasks;
DROP TABLE content_plan_items;
DROP TABLE campaign_metrics;
DROP TABLE barter_items;
DROP TABLE exclusivities;
DROP TABLE usage_rights;
DROP TABLE deliverable_revisions;
DROP TABLE deliverables;
ALTER TABLE portfolio_items DROP CONSTRAINT portfolio_items_collaboration_fk;
ALTER TABLE deals DROP CONSTRAINT deals_collaboration_fk;
DROP TABLE collaborations;
DROP TABLE reports;
DROP TABLE brand_enquiry_creators;
DROP TABLE deal_activities;
DROP TABLE deals;
DROP TABLE brand_enquiries;
DROP TABLE brand_contacts;
DROP TABLE brands;
ALTER TABLE creators
  DROP COLUMN setup_hidden_at,
  DROP COLUMN setup_shared_at,
  DROP COLUMN pay_within_days,
  DROP COLUMN follow_up_days;
