-- Security hardening: token revocation list & composite (user_id, id) primary/foreign keys
PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS revoked_tokens (
  jti TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_revoked_tokens_exp ON revoked_tokens(expires_at);

-- Rebuild vehicles with composite PRIMARY KEY (user_id, id)
CREATE TABLE vehicles_new (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL DEFAULT 'admin-owner',
  name TEXT NOT NULL,
  brand_model TEXT NOT NULL DEFAULT '',
  plate_number TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL CHECK (type IN ('car', 'motorcycle')),
  fuel_type TEXT NOT NULL,
  tank_capacity REAL NOT NULL,
  initial_odometer REAL NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id)
);

INSERT INTO vehicles_new (id, user_id, name, brand_model, plate_number, type, fuel_type, tank_capacity, initial_odometer, created_at, updated_at)
SELECT id, user_id, name, brand_model, plate_number, type, fuel_type, tank_capacity, initial_odometer, created_at, updated_at
FROM vehicles;

-- Rebuild fuel_logs with composite PK + composite FK scoped by user_id
CREATE TABLE fuel_logs_new (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL DEFAULT 'admin-owner',
  vehicle_id TEXT NOT NULL,
  date TEXT NOT NULL,
  odometer REAL NOT NULL,
  liters REAL NOT NULL,
  price_per_liter REAL NOT NULL,
  total_cost REAL NOT NULL,
  fuel_type TEXT NOT NULL,
  station_name TEXT NOT NULL DEFAULT '',
  is_full_tank INTEGER NOT NULL DEFAULT 1,
  is_missed_previous INTEGER NOT NULL DEFAULT 0,
  lat REAL,
  lng REAL,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id, vehicle_id) REFERENCES vehicles_new(user_id, id) ON DELETE CASCADE
);

INSERT INTO fuel_logs_new (id, user_id, vehicle_id, date, odometer, liters, price_per_liter, total_cost, fuel_type, station_name, is_full_tank, is_missed_previous, lat, lng, notes, created_at, updated_at)
SELECT f.id, f.user_id, f.vehicle_id, f.date, f.odometer, f.liters, f.price_per_liter, f.total_cost, f.fuel_type, f.station_name, f.is_full_tank, f.is_missed_previous, f.lat, f.lng, f.notes, f.created_at, f.updated_at
FROM fuel_logs f
WHERE EXISTS (SELECT 1 FROM vehicles_new v WHERE v.user_id = f.user_id AND v.id = f.vehicle_id);

-- Rebuild expenses with composite PK + composite FK scoped by user_id
CREATE TABLE expenses_new (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL DEFAULT 'admin-owner',
  vehicle_id TEXT NOT NULL,
  date TEXT NOT NULL,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  amount REAL NOT NULL,
  odometer REAL,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id, vehicle_id) REFERENCES vehicles_new(user_id, id) ON DELETE CASCADE
);

INSERT INTO expenses_new (id, user_id, vehicle_id, date, category, title, amount, odometer, notes, created_at, updated_at)
SELECT e.id, e.user_id, e.vehicle_id, e.date, e.category, e.title, e.amount, e.odometer, e.notes, e.created_at, e.updated_at
FROM expenses e
WHERE EXISTS (SELECT 1 FROM vehicles_new v WHERE v.user_id = e.user_id AND v.id = e.vehicle_id);

-- Rebuild trips with composite PK + composite FK scoped by user_id
CREATE TABLE trips_new (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL DEFAULT 'admin-owner',
  vehicle_id TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT NOT NULL,
  duration_sec INTEGER NOT NULL,
  distance_km REAL NOT NULL,
  avg_speed_kmh REAL NOT NULL,
  max_speed_kmh REAL NOT NULL,
  estimated_fuel_liters REAL NOT NULL,
  estimated_cost REAL NOT NULL,
  encoded_polyline TEXT NOT NULL,
  start_lat REAL NOT NULL,
  start_lng REAL NOT NULL,
  end_lat REAL NOT NULL,
  end_lng REAL NOT NULL,
  start_address TEXT,
  end_address TEXT,
  telemetry_json TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id, vehicle_id) REFERENCES vehicles_new(user_id, id) ON DELETE CASCADE
);

INSERT INTO trips_new (id, user_id, vehicle_id, title, category, started_at, ended_at, duration_sec, distance_km, avg_speed_kmh, max_speed_kmh, estimated_fuel_liters, estimated_cost, encoded_polyline, start_lat, start_lng, end_lat, end_lng, start_address, end_address, telemetry_json, notes, created_at, updated_at)
SELECT t.id, t.user_id, t.vehicle_id, t.title, t.category, t.started_at, t.ended_at, t.duration_sec, t.distance_km, t.avg_speed_kmh, t.max_speed_kmh, t.estimated_fuel_liters, t.estimated_cost, t.encoded_polyline, t.start_lat, t.start_lng, t.end_lat, t.end_lng, t.start_address, t.end_address, t.telemetry_json, t.notes, t.created_at, t.updated_at
FROM trips t
WHERE EXISTS (SELECT 1 FROM vehicles_new v WHERE v.user_id = t.user_id AND v.id = t.vehicle_id);

-- Rebuild reminders with composite PK + composite FK scoped by user_id
CREATE TABLE reminders_new (
  id TEXT NOT NULL,
  user_id TEXT NOT NULL DEFAULT 'admin-owner',
  vehicle_id TEXT NOT NULL,
  title TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('odometer', 'date', 'both')),
  due_odometer REAL,
  interval_km REAL,
  due_date TEXT,
  interval_days INTEGER,
  last_completed_odometer REAL,
  last_completed_date TEXT,
  is_completed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, id),
  FOREIGN KEY (user_id, vehicle_id) REFERENCES vehicles_new(user_id, id) ON DELETE CASCADE
);

INSERT INTO reminders_new (id, user_id, vehicle_id, title, type, due_odometer, interval_km, due_date, interval_days, last_completed_odometer, last_completed_date, is_completed, created_at, updated_at)
SELECT r.id, r.user_id, r.vehicle_id, r.title, r.type, r.due_odometer, r.interval_km, r.due_date, r.interval_days, r.last_completed_odometer, r.last_completed_date, r.is_completed, r.created_at, r.updated_at
FROM reminders r
WHERE EXISTS (SELECT 1 FROM vehicles_new v WHERE v.user_id = r.user_id AND v.id = r.vehicle_id);

DROP TABLE reminders;
DROP TABLE trips;
DROP TABLE expenses;
DROP TABLE fuel_logs;
DROP TABLE vehicles;

ALTER TABLE vehicles_new RENAME TO vehicles;
ALTER TABLE fuel_logs_new RENAME TO fuel_logs;
ALTER TABLE expenses_new RENAME TO expenses;
ALTER TABLE trips_new RENAME TO trips;
ALTER TABLE reminders_new RENAME TO reminders;

CREATE INDEX IF NOT EXISTS idx_vehicles_user ON vehicles(user_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_fuel_logs_vehicle ON fuel_logs(vehicle_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_fuel_logs_user ON fuel_logs(user_id, vehicle_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_vehicle ON expenses(vehicle_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_user ON expenses(user_id, vehicle_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_trips_vehicle ON trips(vehicle_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_trips_user ON trips(user_id, vehicle_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_reminders_vehicle ON reminders(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_reminders_user ON reminders(user_id, vehicle_id);

PRAGMA foreign_keys = ON;
