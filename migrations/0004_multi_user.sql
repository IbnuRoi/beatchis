-- Multi-user support (admin-managed accounts), per-user isolation, and system retention metadata
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  token_version INTEGER NOT NULL DEFAULT 1,
  last_seen_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);

CREATE TABLE IF NOT EXISTS system_kv (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_meta (
  user_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
);

-- Migrate existing single-owner app_meta entries to admin-owner user_meta
INSERT OR IGNORE INTO user_meta (user_id, key, value_json, updated_at)
SELECT 'admin-owner', key, value_json, updated_at
FROM app_meta
WHERE key NOT LIKE '\_%' ESCAPE '\';

-- Add user_id ownership column to all domain tables (existing rows belong to admin-owner)
ALTER TABLE vehicles ADD COLUMN user_id TEXT NOT NULL DEFAULT 'admin-owner';
ALTER TABLE fuel_logs ADD COLUMN user_id TEXT NOT NULL DEFAULT 'admin-owner';
ALTER TABLE expenses ADD COLUMN user_id TEXT NOT NULL DEFAULT 'admin-owner';
ALTER TABLE trips ADD COLUMN user_id TEXT NOT NULL DEFAULT 'admin-owner';
ALTER TABLE reminders ADD COLUMN user_id TEXT NOT NULL DEFAULT 'admin-owner';

-- Composite indexes scoped by user_id to avoid full-table scans on D1 free tier
CREATE INDEX IF NOT EXISTS idx_vehicles_user ON vehicles(user_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_fuel_logs_user ON fuel_logs(user_id, vehicle_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_user ON expenses(user_id, vehicle_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_trips_user ON trips(user_id, vehicle_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_reminders_user ON reminders(user_id, vehicle_id);
