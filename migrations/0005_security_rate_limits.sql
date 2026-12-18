-- ASTER SIGNAL Package 10: hashed per-IP API rate-limit counters. Additive only.
CREATE TABLE IF NOT EXISTS aster_rate_limits (
 key_hash TEXT NOT NULL,
 route TEXT NOT NULL,
 window_started_at INTEGER NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL,
 PRIMARY KEY(key_hash,route)
);
CREATE INDEX IF NOT EXISTS idx_aster_rate_limits_updated ON aster_rate_limits(updated_at);
