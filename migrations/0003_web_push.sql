-- ASTER SIGNAL Package 8: Web Push subscriptions. Additive only; preserves existing data.
CREATE TABLE IF NOT EXISTS aster_push_subscriptions (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL,
 endpoint TEXT NOT NULL UNIQUE,
 p256dh TEXT NOT NULL,
 auth TEXT NOT NULL,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 FOREIGN KEY(user_id) REFERENCES aster_users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_aster_push_user ON aster_push_subscriptions(user_id);
