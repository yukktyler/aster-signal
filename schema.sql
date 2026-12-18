PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('owner','user')),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','deleted')),
  membership_plan TEXT NOT NULL DEFAULT 'trial',
  trial_started_at INTEGER,
  membership_expires_at INTEGER,
  telegram_chat_id TEXT,
  telegram_enabled INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_login_at INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  ip_hash TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS signals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  symbol TEXT NOT NULL,
  direction TEXT NOT NULL CHECK(direction IN ('BUY','SELL')),
  style TEXT NOT NULL CHECK(style IN ('SCALPING','SWING')),
  timeframe TEXT NOT NULL,
  entry_min REAL NOT NULL,
  entry_max REAL NOT NULL,
  stop_loss REAL NOT NULL,
  take_profit_1 REAL NOT NULL,
  take_profit_2 REAL,
  take_profit_3 REAL,
  confidence REAL NOT NULL,
  risk_reward REAL,
  rationale TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','TP1','TP2','TP3','SL','CANCELLED','EXPIRED')),
  outcome TEXT,
  source TEXT NOT NULL DEFAULT 'hybrid',
  created_at INTEGER NOT NULL,
  closed_at INTEGER,
  dedupe_key TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS idx_signals_created ON signals(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_signals_symbol ON signals(symbol, created_at DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  signal_id INTEGER REFERENCES signals(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK(channel IN ('website','telegram')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS scan_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL,
  status TEXT NOT NULL,
  confidence REAL,
  signal_id INTEGER REFERENCES signals(id),
  reason TEXT,
  started_at INTEGER NOT NULL,
  finished_at INTEGER
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO settings(key,value,updated_at) VALUES
 ('scan_interval_seconds','60',unixepoch()),
 ('min_confidence','85',unixepoch()),
 ('markets','XAUUSD,BTCUSD,NAS100,USOIL',unixepoch()),
 ('trading_styles','SCALPING,SWING',unixepoch()),
 ('alerts_only','true',unixepoch()),
 ('registration_trial_days','7',unixepoch()),
 ('registration_enabled','0',unixepoch()),
 ('scanner_enabled','false',unixepoch());
