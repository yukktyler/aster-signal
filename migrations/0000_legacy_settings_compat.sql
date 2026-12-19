-- ASTER SIGNAL legacy-settings compatibility bootstrap.
-- Safe for both a blank Preview D1 and an existing legacy D1:
-- - creates the legacy key/value table only when it does not exist;
-- - leaves any existing settings table and all its rows untouched;
-- - enables 0001_core_legacy_bridge.sql to copy settings into aster_settings.
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT
);
