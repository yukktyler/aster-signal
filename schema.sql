-- ASTER SIGNAL additive schema. Safe to run repeatedly; never drops existing data.
CREATE TABLE IF NOT EXISTS aster_users (
 id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'user', status TEXT NOT NULL DEFAULT 'active',
 membership_status TEXT NOT NULL DEFAULT 'trial', membership_expires_at TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS aster_sessions (
 token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(user_id) REFERENCES aster_users(id)
);
CREATE TABLE IF NOT EXISTS aster_signals (
 id TEXT PRIMARY KEY, symbol TEXT NOT NULL, direction TEXT NOT NULL CHECK(direction IN ('BUY','SELL')),
 timeframe TEXT NOT NULL, entry REAL NOT NULL, stop_loss REAL NOT NULL,
 tp1 REAL NOT NULL, tp2 REAL NOT NULL, tp3 REAL NOT NULL, tp4 REAL, tp5 REAL,
 status TEXT NOT NULL DEFAULT 'ACTIVE', grade TEXT NOT NULL, confidence REAL NOT NULL,
 rationale TEXT NOT NULL, analysis_json TEXT, entry_price REAL, last_price REAL,
 tp1_hit_at TEXT, tp2_hit_at TEXT, tp3_hit_at TEXT, tp4_hit_at TEXT, tp5_hit_at TEXT, closed_at TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS aster_signal_events (
 id TEXT PRIMARY KEY, signal_id TEXT NOT NULL, event_type TEXT NOT NULL, price REAL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(signal_id) REFERENCES aster_signals(id)
);
CREATE TABLE IF NOT EXISTS aster_market_cache (
 symbol TEXT PRIMARY KEY, price REAL NOT NULL, change_pct REAL, source TEXT NOT NULL,
 fetched_at TEXT NOT NULL, candles_json TEXT
);
CREATE TABLE IF NOT EXISTS aster_scan_runs (
 id TEXT PRIMARY KEY, source TEXT NOT NULL, status TEXT NOT NULL, summary TEXT,
 started_at TEXT NOT NULL, finished_at TEXT
);
CREATE TABLE IF NOT EXISTS aster_settings (
 setting_key TEXT PRIMARY KEY, setting_value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS aster_audit (
 id TEXT PRIMARY KEY, actor_id TEXT, action TEXT NOT NULL, details TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS aster_login_attempts (
 email TEXT NOT NULL, attempted_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_aster_sessions_user ON aster_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_aster_signals_status ON aster_signals(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_aster_signal_events_signal ON aster_signal_events(signal_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_aster_login_attempts_time ON aster_login_attempts(email, attempted_at);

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

-- ASTER SIGNAL Package 8: Web Push subscriptions. Additive only.
CREATE TABLE IF NOT EXISTS aster_push_subscriptions (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL, endpoint TEXT NOT NULL UNIQUE,
 p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 FOREIGN KEY(user_id) REFERENCES aster_users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_aster_push_user ON aster_push_subscriptions(user_id);

-- ASTER SIGNAL Package 9: notification preferences and delivery monitoring.
CREATE TABLE IF NOT EXISTS aster_notification_preferences (
 user_id TEXT PRIMARY KEY, new_signal INTEGER NOT NULL DEFAULT 1, target_updates INTEGER NOT NULL DEFAULT 1,
 push_enabled INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL,
 FOREIGN KEY(user_id) REFERENCES aster_users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS aster_delivery_logs (
 id TEXT PRIMARY KEY, user_id TEXT, event_type TEXT NOT NULL, channel TEXT NOT NULL,
 status TEXT NOT NULL, detail TEXT, created_at TEXT NOT NULL,
 FOREIGN KEY(user_id) REFERENCES aster_users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_aster_delivery_created ON aster_delivery_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_aster_delivery_channel_status ON aster_delivery_logs(channel,status,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_aster_delivery_user ON aster_delivery_logs(user_id,created_at DESC);

-- ASTER SIGNAL Package 10: hashed API rate-limit counters. Additive only.
CREATE TABLE IF NOT EXISTS aster_rate_limits (
 key_hash TEXT NOT NULL, route TEXT NOT NULL, window_started_at INTEGER NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
 PRIMARY KEY(key_hash,route)
);
CREATE INDEX IF NOT EXISTS idx_aster_rate_limits_updated ON aster_rate_limits(updated_at);
