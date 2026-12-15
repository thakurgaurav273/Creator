-- Up Migration
-- P10 maintenance mode (BUILD_SPEC §21): a kill switch for all changes. On normally; staff turn it off in Settings ›
-- Rules and retention to put the site in maintenance mode (reads stay up, changes answer 503 with Retry-After).
INSERT INTO feature_flags (key, kind, description, enabled) VALUES
  ('writes', 'KILL_SWITCH', 'All changes by creators and visitors. Turn off for maintenance mode: browsing keeps working, changes wait. Staff are not affected.', true);

-- Down Migration
DELETE FROM feature_flags WHERE key = 'writes';
