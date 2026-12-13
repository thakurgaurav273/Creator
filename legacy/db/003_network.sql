BEGIN;

-- Directory fields on the single creator profile (one identity for public network + workspace)
ALTER TABLE creator_profiles
  ADD COLUMN IF NOT EXISTS directory_listed        boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS allow_enquiries         boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS allow_connections       boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS allow_collab_requests   boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS show_past_collabs       boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS availability            text NOT NULL DEFAULT 'OPEN' CHECK (availability IN ('OPEN','LIMITED','NOT_AVAILABLE')),
  ADD COLUMN IF NOT EXISTS public_rate_from_inr    integer CHECK (public_rate_from_inr IS NULL OR public_rate_from_inr >= 0),
  ADD COLUMN IF NOT EXISTS search_vector           tsvector;

CREATE TABLE IF NOT EXISTS creator_profile_categories (
  profile_id uuid NOT NULL REFERENCES creator_profiles(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES categories(id),
  is_primary boolean NOT NULL DEFAULT false,
  PRIMARY KEY (profile_id, category_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_primary_category ON creator_profile_categories(profile_id) WHERE is_primary;

CREATE TABLE IF NOT EXISTS creator_profile_languages (profile_id uuid REFERENCES creator_profiles(id) ON DELETE CASCADE, language_code text NOT NULL, PRIMARY KEY (profile_id, language_code));
CREATE TABLE IF NOT EXISTS creator_profile_formats   (profile_id uuid REFERENCES creator_profiles(id) ON DELETE CASCADE, format text NOT NULL, PRIMARY KEY (profile_id, format));
CREATE TABLE IF NOT EXISTS creator_profile_collab_types (profile_id uuid REFERENCES creator_profiles(id) ON DELETE CASCADE, collab_type text NOT NULL, PRIMARY KEY (profile_id, collab_type));

-- Creator-to-creator connections (one row per pair)
CREATE TABLE IF NOT EXISTS connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid NOT NULL REFERENCES creator_profiles(id) ON DELETE CASCADE,
  addressee_id uuid NOT NULL REFERENCES creator_profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACCEPTED','DECLINED','CANCELLED','REMOVED')),
  note text CHECK (char_length(note) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  CHECK (requester_id <> addressee_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS connections_pair_active ON connections (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id)) WHERE status IN ('PENDING','ACCEPTED');
CREATE INDEX IF NOT EXISTS connections_addressee ON connections (addressee_id, status);

CREATE TABLE IF NOT EXISTS saved_creators (
  owner_profile_id uuid NOT NULL REFERENCES creator_profiles(id) ON DELETE CASCADE,
  saved_profile_id uuid NOT NULL REFERENCES creator_profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_profile_id, saved_profile_id)
);

CREATE TABLE IF NOT EXISTS collaboration_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_profile_id uuid NOT NULL REFERENCES creator_profiles(id) ON DELETE CASCADE,
  to_profile_id uuid NOT NULL REFERENCES creator_profiles(id) ON DELETE CASCADE,
  collab_type text NOT NULL,
  idea text NOT NULL CHECK (char_length(idea) BETWEEN 10 AND 600),
  timing text,
  budget_note text,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACCEPTED','DECLINED','CANCELLED')),
  collaboration_id uuid,  -- set when tracked in the workspace
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  CHECK (from_profile_id <> to_profile_id)
);
CREATE INDEX IF NOT EXISTS collab_requests_to ON collaboration_requests (to_profile_id, status);

CREATE TABLE IF NOT EXISTS blocks (
  blocker_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_user_id, blocked_user_id)
);

-- Reports feed the admin Trust and safety queue
CREATE TABLE IF NOT EXISTS reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_user_id uuid REFERENCES users(id) ON DELETE SET NULL,   -- null for logged-out visitors
  reporter_ip_hash text,
  subject_type text NOT NULL CHECK (subject_type IN ('PROFILE','CONNECTION_REQUEST','COLLAB_REQUEST','BRAND_ENQUIRY','PORTFOLIO_ITEM')),
  subject_id uuid NOT NULL,
  reason text NOT NULL,
  details text CHECK (char_length(details) <= 2000),
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_CASE','DISMISSED','ACTIONED')),
  case_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reports_open ON reports (status, created_at);

-- Editorial featuring only; never paid, never automatic
CREATE TABLE IF NOT EXISTS featured_creators (
  profile_id uuid PRIMARY KEY REFERENCES creator_profiles(id) ON DELETE CASCADE,
  featured_by uuid NOT NULL REFERENCES users(id),
  reason text NOT NULL,
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz
);

-- Brand enquiries can name the creators they are about
CREATE TABLE IF NOT EXISTS brand_enquiry_creators (
  enquiry_id uuid NOT NULL REFERENCES brand_enquiries(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES creator_profiles(id) ON DELETE CASCADE,
  PRIMARY KEY (enquiry_id, profile_id)
);

-- Search and filter indexes
CREATE INDEX IF NOT EXISTS creator_profiles_search ON creator_profiles USING GIN (search_vector);
CREATE INDEX IF NOT EXISTS creator_profiles_listing ON creator_profiles (status, directory_listed, availability);
CREATE INDEX IF NOT EXISTS creator_profiles_rate ON creator_profiles (public_rate_from_inr) WHERE public_rate_from_inr IS NOT NULL;
CREATE INDEX IF NOT EXISTS cpc_category ON creator_profile_categories (category_id);
CREATE INDEX IF NOT EXISTS cpl_language ON creator_profile_languages (language_code);

COMMIT;
