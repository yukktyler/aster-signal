-- ASTER SIGNAL Packages 4-6 additive migration. Preserves all existing data.
CREATE TABLE IF NOT EXISTS aster_market_frames (
 symbol TEXT NOT NULL, interval TEXT NOT NULL, candles_json TEXT NOT NULL, price REAL NOT NULL,
 source TEXT NOT NULL, fetched_at TEXT NOT NULL, PRIMARY KEY(symbol,interval)
);
CREATE TABLE IF NOT EXISTS aster_notifications (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL, type TEXT NOT NULL, title TEXT NOT NULL,
 message TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT,
 FOREIGN KEY(user_id) REFERENCES aster_users(id)
);
CREATE INDEX IF NOT EXISTS idx_aster_notifications_user ON aster_notifications(user_id,created_at DESC);
