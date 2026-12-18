-- ASTER SIGNAL 1.2.0: username-based authentication.
-- Additive migration: existing accounts, password hashes, sessions and emails are preserved.
ALTER TABLE aster_users ADD COLUMN username TEXT;
UPDATE aster_users SET username='user_'||substr(replace(id,'-',''),1,12) WHERE username IS NULL OR trim(username)='';
CREATE UNIQUE INDEX IF NOT EXISTS idx_aster_users_username_nocase ON aster_users(username COLLATE NOCASE);
