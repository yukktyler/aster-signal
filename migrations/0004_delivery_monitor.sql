-- ASTER SIGNAL Package 9: delivery observability and notification controls. Additive only.
CREATE TABLE IF NOT EXISTS aster_notification_preferences (
 user_id TEXT PRIMARY KEY,
 new_signal INTEGER NOT NULL DEFAULT 1,
 target_updates INTEGER NOT NULL DEFAULT 1,
 push_enabled INTEGER NOT NULL DEFAULT 1,
 updated_at TEXT NOT NULL,
 FOREIGN KEY(user_id) REFERENCES aster_users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS aster_delivery_logs (
 id TEXT PRIMARY KEY,
 user_id TEXT,
 event_type TEXT NOT NULL,
 channel TEXT NOT NULL,
 status TEXT NOT NULL,
 detail TEXT,
 created_at TEXT NOT NULL,
 FOREIGN KEY(user_id) REFERENCES aster_users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_aster_delivery_created ON aster_delivery_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_aster_delivery_channel_status ON aster_delivery_logs(channel,status,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_aster_delivery_user ON aster_delivery_logs(user_id,created_at DESC);
