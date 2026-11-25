import { hashPassword, normalizeUsername, ADMIN_OWNER_ID } from './auth';
import type {
  AdminUserSummary,
  ExpenseLog,
  FuelLog,
  Reminder,
  RetentionPolicy,
  SyncMutation,
  TripRecord,
  UserRole,
  Vehicle,
} from './types';

export const DEFAULT_RETENTION_POLICY: RetentionPolicy = {
  enabled: true,
  tripsDays: 180,
  fuelLogsDays: 365,
  expensesDays: 365,
  completedRemindersDays: 90,
  minFullTanksPerVehicle: 2,
};

interface VehicleRow {
  id: string;
  user_id: string;
  name: string;
  brand_model: string;
  plate_number: string;
  type: 'car' | 'motorcycle';
  fuel_type: string;
  tank_capacity: number;
  initial_odometer: number;
  created_at: string;
  updated_at: string;
}

interface FuelLogRow {
  id: string;
  user_id: string;
  vehicle_id: string;
  date: string;
  odometer: number;
  liters: number;
  price_per_liter: number;
  total_cost: number;
  fuel_type: string;
  station_name: string;
  is_full_tank: number;
  is_missed_previous: number;
  lat: number | null;
  lng: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface ExpenseRow {
  id: string;
  user_id: string;
  vehicle_id: string;
  date: string;
  category: string;
  title: string;
  amount: number;
  odometer: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface TripRow {
  id: string;
  user_id: string;
  vehicle_id: string;
  title: string;
  category: string;
  started_at: string;
  ended_at: string;
  duration_sec: number;
  distance_km: number;
  avg_speed_kmh: number;
  max_speed_kmh: number;
  estimated_fuel_liters: number;
  estimated_cost: number;
  encoded_polyline: string;
  start_lat: number;
  start_lng: number;
  end_lat: number;
  end_lng: number;
  start_address: string | null;
  end_address: string | null;
  telemetry_json: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface ReminderRow {
  id: string;
  user_id: string;
  vehicle_id: string;
  title: string;
  type: 'odometer' | 'date' | 'both';
  due_odometer: number | null;
  interval_km: number | null;
  due_date: string | null;
  interval_days: number | null;
  last_completed_odometer: number | null;
  last_completed_date: string | null;
  is_completed: number;
  created_at: string;
  updated_at: string;
}

interface MetaRow {
  key: string;
  value_json: string;
}

function mapVehicle(r: VehicleRow): Vehicle {
  return {
    id: r.id,
    name: r.name,
    brandModel: r.brand_model,
    plateNumber: r.plate_number,
    type: r.type,
    fuelType: r.fuel_type,
    tankCapacity: r.tank_capacity,
    initialOdometer: r.initial_odometer,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapFuelLog(r: FuelLogRow): FuelLog {
  return {
    id: r.id,
    vehicleId: r.vehicle_id,
    date: r.date,
    odometer: r.odometer,
    liters: r.liters,
    pricePerLiter: r.price_per_liter,
    totalCost: r.total_cost,
    fuelType: r.fuel_type,
    stationName: r.station_name,
    isFullTank: Boolean(r.is_full_tank),
    isMissedPrevious: Boolean(r.is_missed_previous),
    ...(r.lat !== null ? { lat: r.lat } : {}),
    ...(r.lng !== null ? { lng: r.lng } : {}),
    ...(r.notes !== null ? { notes: r.notes } : {}),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapExpense(r: ExpenseRow): ExpenseLog {
  return {
    id: r.id,
    vehicleId: r.vehicle_id,
    date: r.date,
    category: r.category,
    title: r.title,
    amount: r.amount,
    ...(r.odometer !== null ? { odometer: r.odometer } : {}),
    ...(r.notes !== null ? { notes: r.notes } : {}),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function parseTelemetry(json: string | null): TripRecord['telemetry'] {
  if (!json) return undefined;
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? (parsed as TripRecord['telemetry']) : undefined;
  } catch {
    return undefined;
  }
}

function mapTrip(r: TripRow): TripRecord {
  const telemetry = parseTelemetry(r.telemetry_json);
  return {
    id: r.id,
    vehicleId: r.vehicle_id,
    title: r.title,
    category: r.category,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    durationSec: r.duration_sec,
    distanceKm: r.distance_km,
    avgSpeedKmh: r.avg_speed_kmh,
    maxSpeedKmh: r.max_speed_kmh,
    estimatedFuelLiters: r.estimated_fuel_liters,
    estimatedCost: r.estimated_cost,
    encodedPolyline: r.encoded_polyline,
    startLat: r.start_lat,
    startLng: r.start_lng,
    endLat: r.end_lat,
    endLng: r.end_lng,
    ...(r.start_address !== null ? { startAddress: r.start_address } : {}),
    ...(r.end_address !== null ? { endAddress: r.end_address } : {}),
    ...(telemetry ? { telemetry } : {}),
    ...(r.notes !== null ? { notes: r.notes } : {}),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function mapReminder(r: ReminderRow): Reminder {
  return {
    id: r.id,
    vehicleId: r.vehicle_id,
    title: r.title,
    type: r.type,
    ...(r.due_odometer !== null ? { dueOdometer: r.due_odometer } : {}),
    ...(r.interval_km !== null ? { intervalKm: r.interval_km } : {}),
    ...(r.due_date !== null ? { dueDate: r.due_date } : {}),
    ...(r.interval_days !== null ? { intervalDays: r.interval_days } : {}),
    ...(r.last_completed_odometer !== null
      ? { lastCompletedOdometer: r.last_completed_odometer }
      : {}),
    ...(r.last_completed_date !== null ? { lastCompletedDate: r.last_completed_date } : {}),
    isCompleted: Boolean(r.is_completed),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function fetchSnapshot(db: D1Database, userId: string) {
  const [vehiclesRes, fuelRes, expensesRes, tripsRes, remindersRes, metaRes] =
    await db.batch([
      db.prepare('SELECT * FROM vehicles WHERE user_id = ? ORDER BY created_at ASC').bind(userId),
      db.prepare('SELECT * FROM fuel_logs WHERE user_id = ? ORDER BY date DESC').bind(userId),
      db.prepare('SELECT * FROM expenses WHERE user_id = ? ORDER BY date DESC').bind(userId),
      db.prepare('SELECT * FROM trips WHERE user_id = ? ORDER BY started_at DESC').bind(userId),
      db.prepare('SELECT * FROM reminders WHERE user_id = ? ORDER BY created_at ASC').bind(userId),
      db.prepare('SELECT key, value_json FROM user_meta WHERE user_id = ?').bind(userId),
    ]);

  const metaMap = new Map<string, unknown>();
  for (const row of (metaRes.results as MetaRow[]) ?? []) {
    try {
      metaMap.set(row.key, JSON.parse(row.value_json));
    } catch {
      // ignore invalid JSON meta
    }
  }

  return {
    vehicles: ((vehiclesRes.results as VehicleRow[]) ?? []).map(mapVehicle),
    fuelLogs: ((fuelRes.results as FuelLogRow[]) ?? []).map(mapFuelLog),
    expenses: ((expensesRes.results as ExpenseRow[]) ?? []).map(mapExpense),
    trips: ((tripsRes.results as TripRow[]) ?? []).map(mapTrip),
    reminders: ((remindersRes.results as ReminderRow[]) ?? []).map(mapReminder),
    activeVehicleId: (metaMap.get('activeVehicleId') as string | null | undefined) ?? null,
    activeTrip: (metaMap.get('activeTrip') as Record<string, unknown> | null | undefined) ?? null,
    settings: (metaMap.get('settings') as Record<string, unknown> | undefined) ?? null,
    serverTime: new Date().toISOString(),
  };
}

function buildUpsertVehicleStmt(
  db: D1Database,
  userId: string,
  v: Vehicle
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO vehicles (id, user_id, name, brand_model, plate_number, type, fuel_type, tank_capacity, initial_odometer, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, id) DO UPDATE SET
         name = excluded.name,
         brand_model = excluded.brand_model,
         plate_number = excluded.plate_number,
         type = excluded.type,
         fuel_type = excluded.fuel_type,
         tank_capacity = excluded.tank_capacity,
         initial_odometer = excluded.initial_odometer,
         updated_at = excluded.updated_at
       WHERE excluded.updated_at >= vehicles.updated_at`
    )
    .bind(
      v.id,
      userId,
      v.name,
      v.brandModel ?? '',
      v.plateNumber ?? '',
      v.type,
      v.fuelType,
      v.tankCapacity,
      v.initialOdometer,
      v.createdAt,
      v.updatedAt
    );
}

function buildUpsertFuelLogStmt(
  db: D1Database,
  userId: string,
  f: FuelLog
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO fuel_logs (id, user_id, vehicle_id, date, odometer, liters, price_per_liter, total_cost, fuel_type, station_name, is_full_tank, is_missed_previous, lat, lng, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, id) DO UPDATE SET
         vehicle_id = excluded.vehicle_id,
         date = excluded.date,
         odometer = excluded.odometer,
         liters = excluded.liters,
         price_per_liter = excluded.price_per_liter,
         total_cost = excluded.total_cost,
         fuel_type = excluded.fuel_type,
         station_name = excluded.station_name,
         is_full_tank = excluded.is_full_tank,
         is_missed_previous = excluded.is_missed_previous,
         lat = excluded.lat,
         lng = excluded.lng,
         notes = excluded.notes,
         updated_at = excluded.updated_at
       WHERE excluded.updated_at >= fuel_logs.updated_at`
    )
    .bind(
      f.id,
      userId,
      f.vehicleId,
      f.date,
      f.odometer,
      f.liters,
      f.pricePerLiter,
      f.totalCost,
      f.fuelType,
      f.stationName ?? '',
      f.isFullTank ? 1 : 0,
      f.isMissedPrevious ? 1 : 0,
      f.lat ?? null,
      f.lng ?? null,
      f.notes ?? null,
      f.createdAt,
      f.updatedAt
    );
}

function buildUpsertExpenseStmt(
  db: D1Database,
  userId: string,
  e: ExpenseLog
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO expenses (id, user_id, vehicle_id, date, category, title, amount, odometer, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, id) DO UPDATE SET
         vehicle_id = excluded.vehicle_id,
         date = excluded.date,
         category = excluded.category,
         title = excluded.title,
         amount = excluded.amount,
         odometer = excluded.odometer,
         notes = excluded.notes,
         updated_at = excluded.updated_at
       WHERE excluded.updated_at >= expenses.updated_at`
    )
    .bind(
      e.id,
      userId,
      e.vehicleId,
      e.date,
      e.category,
      e.title,
      e.amount,
      e.odometer ?? null,
      e.notes ?? null,
      e.createdAt,
      e.updatedAt
    );
}

function buildUpsertTripStmt(
  db: D1Database,
  userId: string,
  t: TripRecord
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO trips (id, user_id, vehicle_id, title, category, started_at, ended_at, duration_sec, distance_km, avg_speed_kmh, max_speed_kmh, estimated_fuel_liters, estimated_cost, encoded_polyline, start_lat, start_lng, end_lat, end_lng, start_address, end_address, telemetry_json, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, id) DO UPDATE SET
         vehicle_id = excluded.vehicle_id,
         title = excluded.title,
         category = excluded.category,
         started_at = excluded.started_at,
         ended_at = excluded.ended_at,
         duration_sec = excluded.duration_sec,
         distance_km = excluded.distance_km,
         avg_speed_kmh = excluded.avg_speed_kmh,
         max_speed_kmh = excluded.max_speed_kmh,
         estimated_fuel_liters = excluded.estimated_fuel_liters,
         estimated_cost = excluded.estimated_cost,
         encoded_polyline = excluded.encoded_polyline,
         start_lat = excluded.start_lat,
         start_lng = excluded.start_lng,
         end_lat = excluded.end_lat,
         end_lng = excluded.end_lng,
         start_address = excluded.start_address,
         end_address = excluded.end_address,
         telemetry_json = excluded.telemetry_json,
         notes = excluded.notes,
         updated_at = excluded.updated_at
       WHERE excluded.updated_at >= trips.updated_at`
    )
    .bind(
      t.id,
      userId,
      t.vehicleId,
      t.title,
      t.category,
      t.startedAt,
      t.endedAt,
      t.durationSec,
      t.distanceKm,
      t.avgSpeedKmh,
      t.maxSpeedKmh,
      t.estimatedFuelLiters,
      t.estimatedCost,
      t.encodedPolyline,
      t.startLat,
      t.startLng,
      t.endLat,
      t.endLng,
      t.startAddress ?? null,
      t.endAddress ?? null,
      t.telemetry ? JSON.stringify(t.telemetry) : null,
      t.notes ?? null,
      t.createdAt,
      t.updatedAt
    );
}

function buildUpsertReminderStmt(
  db: D1Database,
  userId: string,
  r: Reminder
): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO reminders (id, user_id, vehicle_id, title, type, due_odometer, interval_km, due_date, interval_days, last_completed_odometer, last_completed_date, is_completed, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, id) DO UPDATE SET
         vehicle_id = excluded.vehicle_id,
         title = excluded.title,
         type = excluded.type,
         due_odometer = excluded.due_odometer,
         interval_km = excluded.interval_km,
         due_date = excluded.due_date,
         interval_days = excluded.interval_days,
         last_completed_odometer = excluded.last_completed_odometer,
         last_completed_date = excluded.last_completed_date,
         is_completed = excluded.is_completed,
         updated_at = excluded.updated_at
       WHERE excluded.updated_at >= reminders.updated_at`
    )
    .bind(
      r.id,
      userId,
      r.vehicleId,
      r.title,
      r.type,
      r.dueOdometer ?? null,
      r.intervalKm ?? null,
      r.dueDate ?? null,
      r.intervalDays ?? null,
      r.lastCompletedOdometer ?? null,
      r.lastCompletedDate ?? null,
      r.isCompleted ? 1 : 0,
      r.createdAt,
      r.updatedAt
    );
}

export async function applySyncMutations(
  db: D1Database,
  userId: string,
  mutations: SyncMutation[]
): Promise<number> {
  if (mutations.length === 0) return 0;

  const stmts: D1PreparedStatement[] = [db.prepare('PRAGMA foreign_keys = ON')];

  for (const m of mutations) {
    if (m.action === 'delete') {
      if (m.entity === 'vehicles') {
        stmts.push(
          db.prepare('DELETE FROM fuel_logs WHERE vehicle_id = ? AND user_id = ?').bind(m.targetId, userId),
          db.prepare('DELETE FROM expenses WHERE vehicle_id = ? AND user_id = ?').bind(m.targetId, userId),
          db.prepare('DELETE FROM trips WHERE vehicle_id = ? AND user_id = ?').bind(m.targetId, userId),
          db.prepare('DELETE FROM reminders WHERE vehicle_id = ? AND user_id = ?').bind(m.targetId, userId),
          db.prepare('DELETE FROM vehicles WHERE id = ? AND user_id = ?').bind(m.targetId, userId)
        );
      } else {
        const tableMap: Record<Exclude<typeof m.entity, 'vehicles'>, string> = {
          fuelLogs: 'fuel_logs',
          expenses: 'expenses',
          trips: 'trips',
          reminders: 'reminders',
        };
        const table = tableMap[m.entity];
        stmts.push(
          db.prepare(`DELETE FROM ${table} WHERE id = ? AND user_id = ?`).bind(m.targetId, userId)
        );
      }
      continue;
    }

    switch (m.entity) {
      case 'vehicles':
        stmts.push(buildUpsertVehicleStmt(db, userId, m.payload));
        break;
      case 'fuelLogs':
        stmts.push(buildUpsertFuelLogStmt(db, userId, m.payload));
        break;
      case 'expenses':
        stmts.push(buildUpsertExpenseStmt(db, userId, m.payload));
        break;
      case 'trips':
        stmts.push(buildUpsertTripStmt(db, userId, m.payload));
        break;
      case 'reminders':
        stmts.push(buildUpsertReminderStmt(db, userId, m.payload));
        break;
    }
  }

  await db.batch(stmts);
  return mutations.length;
}

export async function upsertMetaValue(
  db: D1Database,
  userId: string,
  key: 'activeVehicleId' | 'activeTrip' | 'settings',
  value: unknown
): Promise<void> {
  if (value === null || value === undefined) {
    await db
      .prepare('DELETE FROM user_meta WHERE user_id = ? AND key = ?')
      .bind(userId, key)
      .run();
    return;
  }
  await db
    .prepare(
      `INSERT INTO user_meta (user_id, key, value_json, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, key) DO UPDATE SET
         value_json = excluded.value_json,
         updated_at = excluded.updated_at`
    )
    .bind(userId, key, JSON.stringify(value), new Date().toISOString())
    .run();
}

export async function replaceAllDataInD1(
  db: D1Database,
  userId: string,
  data: {
    vehicles: Vehicle[];
    fuelLogs: FuelLog[];
    expenses: ExpenseLog[];
    trips: TripRecord[];
    reminders: Reminder[];
  }
): Promise<void> {
  const stmts: D1PreparedStatement[] = [
    db.prepare('PRAGMA foreign_keys = ON'),
    db.prepare('DELETE FROM reminders WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM trips WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM expenses WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM fuel_logs WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM vehicles WHERE user_id = ?').bind(userId),
    ...data.vehicles.map((v) => buildUpsertVehicleStmt(db, userId, v)),
    ...data.fuelLogs.map((f) => buildUpsertFuelLogStmt(db, userId, f)),
    ...data.expenses.map((e) => buildUpsertExpenseStmt(db, userId, e)),
    ...data.trips.map((t) => buildUpsertTripStmt(db, userId, t)),
    ...data.reminders.map((r) => buildUpsertReminderStmt(db, userId, r)),
  ];

  const firstVehicleId = data.vehicles[0]?.id ?? null;
  if (firstVehicleId) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO user_meta (user_id, key, value_json, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
        )
        .bind(userId, 'activeVehicleId', JSON.stringify(firstVehicleId), new Date().toISOString())
    );
  } else {
    stmts.push(
      db.prepare('DELETE FROM user_meta WHERE user_id = ? AND key = ?').bind(userId, 'activeVehicleId')
    );
  }

  await db.batch(stmts);
}

export async function clearLogsInD1(db: D1Database, userId: string): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM reminders WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM trips WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM expenses WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM fuel_logs WHERE user_id = ?').bind(userId),
    db.prepare("DELETE FROM user_meta WHERE user_id = ? AND key = 'activeTrip'").bind(userId),
  ]);
}

export async function clearAllDataInD1(db: D1Database, userId: string): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM reminders WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM trips WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM expenses WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM fuel_logs WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM vehicles WHERE user_id = ?').bind(userId),
    db
      .prepare("DELETE FROM user_meta WHERE user_id = ? AND key IN ('activeVehicleId', 'activeTrip')")
      .bind(userId),
  ]);
}

// ---------- Retention Policy & Scheduled Cleanup ----------

export async function getRetentionPolicy(db: D1Database): Promise<RetentionPolicy> {
  const row = await db
    .prepare('SELECT value_json FROM system_kv WHERE key = ?')
    .bind('retention_policy')
    .first<{ value_json: string }>();

  if (!row) return { ...DEFAULT_RETENTION_POLICY };
  try {
    const parsed = JSON.parse(row.value_json) as Partial<RetentionPolicy>;
    return {
      ...DEFAULT_RETENTION_POLICY,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_RETENTION_POLICY };
  }
}

export async function saveRetentionPolicy(
  db: D1Database,
  next: Partial<RetentionPolicy>
): Promise<RetentionPolicy> {
  const current = await getRetentionPolicy(db);
  const merged: RetentionPolicy = {
    ...current,
    enabled: typeof next.enabled === 'boolean' ? next.enabled : current.enabled,
    tripsDays: Math.max(7, Math.min(3650, Math.round(next.tripsDays ?? current.tripsDays))),
    fuelLogsDays: Math.max(
      30,
      Math.min(3650, Math.round(next.fuelLogsDays ?? current.fuelLogsDays))
    ),
    expensesDays: Math.max(
      30,
      Math.min(3650, Math.round(next.expensesDays ?? current.expensesDays))
    ),
    completedRemindersDays: Math.max(
      7,
      Math.min(3650, Math.round(next.completedRemindersDays ?? current.completedRemindersDays))
    ),
    minFullTanksPerVehicle: Math.max(
      1,
      Math.min(10, Math.round(next.minFullTanksPerVehicle ?? current.minFullTanksPerVehicle))
    ),
    lastRunAt: next.lastRunAt ?? current.lastRunAt,
    lastSummary: next.lastSummary ?? current.lastSummary,
  };

  await db
    .prepare(
      `INSERT INTO system_kv (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
    )
    .bind('retention_policy', JSON.stringify(merged), new Date().toISOString())
    .run();

  return merged;
}

export async function runRetentionCleanup(
  db: D1Database,
  force = false
): Promise<{
  skipped: boolean;
  tripsDeleted: number;
  fuelLogsDeleted: number;
  expensesDeleted: number;
  remindersDeleted: number;
}> {
  const policy = await getRetentionPolicy(db);
  if (!policy.enabled && !force) {
    return {
      skipped: true,
      tripsDeleted: 0,
      fuelLogsDeleted: 0,
      expensesDeleted: 0,
      remindersDeleted: 0,
    };
  }

  const nowMs = Date.now();
  const cutoffTripsIso = new Date(nowMs - policy.tripsDays * 86400_000).toISOString();
  const cutoffFuelIso = new Date(nowMs - policy.fuelLogsDays * 86400_000).toISOString();
  const cutoffExpIso = new Date(nowMs - policy.expensesDays * 86400_000).toISOString();
  const cutoffRemIso = new Date(
    nowMs - policy.completedRemindersDays * 86400_000
  ).toISOString();

  // 1. Protect latest N Full Tank fuel logs per (user_id, vehicle_id) so km/L & odometer baseline stay intact
  const fuelCandidates = await db
    .prepare(
      `SELECT id, user_id, vehicle_id, date, is_full_tank
       FROM fuel_logs
       ORDER BY date DESC`
    )
    .all<{
      id: string;
      user_id: string;
      vehicle_id: string;
      date: string;
      is_full_tank: number;
    }>();

  const keptFullCountByVehicle = new Map<string, number>();
  const latestAnchorByVehicle = new Map<string, string>();
  const fuelIdsToDelete: { userId: string; id: string }[] = [];

  for (const row of fuelCandidates.results ?? []) {
    const vKey = `${row.user_id}:${row.vehicle_id}`;
    if (!latestAnchorByVehicle.has(vKey)) {
      latestAnchorByVehicle.set(vKey, row.date);
    }
    if (row.is_full_tank === 1) {
      const count = keptFullCountByVehicle.get(vKey) ?? 0;
      if (count < policy.minFullTanksPerVehicle) {
        keptFullCountByVehicle.set(vKey, count + 1);
        continue;
      }
    }
    if (row.date < cutoffFuelIso) {
      fuelIdsToDelete.push({ userId: row.user_id, id: row.id });
    }
  }

  // 2. Protect trips newer than the latest fuel anchor per vehicle so current auto-odometer never recedes
  const tripCandidates = await db
    .prepare('SELECT id, user_id, vehicle_id, ended_at FROM trips WHERE ended_at < ?')
    .bind(cutoffTripsIso)
    .all<{ id: string; user_id: string; vehicle_id: string; ended_at: string }>();

  const tripIdsToDelete: { userId: string; id: string }[] = [];
  for (const row of tripCandidates.results ?? []) {
    const vKey = `${row.user_id}:${row.vehicle_id}`;
    const anchorIso = latestAnchorByVehicle.get(vKey);
    if (!anchorIso || row.ended_at <= anchorIso) {
      tripIdsToDelete.push({ userId: row.user_id, id: row.id });
    }
  }

  const stmts: D1PreparedStatement[] = [];
  for (const item of tripIdsToDelete) {
    stmts.push(db.prepare('DELETE FROM trips WHERE user_id = ? AND id = ?').bind(item.userId, item.id));
  }
  for (const item of fuelIdsToDelete) {
    stmts.push(
      db.prepare('DELETE FROM fuel_logs WHERE user_id = ? AND id = ?').bind(item.userId, item.id)
    );
  }

  if (stmts.length > 0) {
    await db.batch(stmts);
  }

  const nowEpochSec = Math.floor(nowMs / 1000);
  const [expRes, remRes] = await db.batch([
    db.prepare('DELETE FROM expenses WHERE date < ?').bind(cutoffExpIso),
    db
      .prepare('DELETE FROM reminders WHERE is_completed = 1 AND updated_at < ?')
      .bind(cutoffRemIso),
    db.prepare('DELETE FROM revoked_tokens WHERE expires_at < ?').bind(nowEpochSec),
  ]);

  const summary = {
    tripsDeleted: tripIdsToDelete.length,
    fuelLogsDeleted: fuelIdsToDelete.length,
    expensesDeleted: expRes.meta?.changes ?? 0,
    remindersDeleted: remRes.meta?.changes ?? 0,
  };

  await saveRetentionPolicy(db, {
    lastRunAt: new Date().toISOString(),
    lastSummary: summary,
  });

  return {
    skipped: false,
    ...summary,
  };
}

// ---------- Admin Overview & User Management ----------

export async function getAdminOverview(db: D1Database) {
  const [usersRes, vehAggRes, fuelAggRes, expAggRes, tripAggRes, sizeRes, policy] =
    await Promise.all([
      db
        .prepare(
          'SELECT id, username, display_name, role, is_active, last_seen_at, created_at FROM users ORDER BY CASE WHEN role = \'admin\' THEN 0 ELSE 1 END, created_at ASC'
        )
        .all<{
          id: string;
          username: string;
          display_name: string;
          role: UserRole;
          is_active: number;
          last_seen_at: string | null;
          created_at: string;
        }>(),
      db
        .prepare('SELECT user_id, COUNT(*) AS cnt FROM vehicles GROUP BY user_id')
        .all<{ user_id: string; cnt: number }>(),
      db
        .prepare('SELECT user_id, COUNT(*) AS cnt FROM fuel_logs GROUP BY user_id')
        .all<{ user_id: string; cnt: number }>(),
      db
        .prepare('SELECT user_id, COUNT(*) AS cnt FROM expenses GROUP BY user_id')
        .all<{ user_id: string; cnt: number }>(),
      db
        .prepare(
          'SELECT user_id, COUNT(*) AS cnt, COALESCE(SUM(distance_km), 0) AS km FROM trips GROUP BY user_id'
        )
        .all<{ user_id: string; cnt: number; km: number }>(),
      db
        .prepare(
          `SELECT
             (SELECT COALESCE(SUM(LENGTH(encoded_polyline) + COALESCE(LENGTH(telemetry_json), 0) + 180), 0) FROM trips) +
             (SELECT COUNT(*) * 260 FROM fuel_logs) +
             (SELECT COUNT(*) * 220 FROM expenses) +
             (SELECT COUNT(*) * 240 FROM vehicles) +
             (SELECT COUNT(*) * 200 FROM reminders) AS approx_bytes`
        )
        .first<{ approx_bytes: number }>(),
      getRetentionPolicy(db),
    ]);

  const vehMap = new Map((vehAggRes.results ?? []).map((r) => [r.user_id, r.cnt]));
  const fuelMap = new Map((fuelAggRes.results ?? []).map((r) => [r.user_id, r.cnt]));
  const expMap = new Map((expAggRes.results ?? []).map((r) => [r.user_id, r.cnt]));
  const tripMap = new Map((tripAggRes.results ?? []).map((r) => [r.user_id, r]));

  const users: AdminUserSummary[] = (usersRes.results ?? []).map((u) => {
    const t = tripMap.get(u.id);
    return {
      id: u.id,
      username: u.username,
      displayName: u.display_name,
      role: u.role,
      isActive: u.is_active === 1,
      lastSeenAt: u.last_seen_at,
      createdAt: u.created_at,
      vehicleCount: vehMap.get(u.id) ?? 0,
      fuelLogCount: fuelMap.get(u.id) ?? 0,
      expenseCount: expMap.get(u.id) ?? 0,
      tripCount: t?.cnt ?? 0,
      totalTripKm: Number((t?.km ?? 0).toFixed(1)),
    };
  });

  const totals = {
    totalUsers: users.length,
    activeUsers: users.filter((u) => u.isActive).length,
    totalVehicles: users.reduce((s, u) => s + u.vehicleCount, 0),
    totalFuelLogs: users.reduce((s, u) => s + u.fuelLogCount, 0),
    totalExpenses: users.reduce((s, u) => s + u.expenseCount, 0),
    totalTrips: users.reduce((s, u) => s + u.tripCount, 0),
    totalTripKm: Number(users.reduce((s, u) => s + u.totalTripKm, 0).toFixed(1)),
    approxDbBytes: sizeRes?.approx_bytes ?? 0,
    freeDbLimitBytes: 500 * 1024 * 1024,
  };

  return { users, totals, retentionPolicy: policy };
}

export async function createUserInD1(
  db: D1Database,
  input: { username: string; displayName: string; password: string }
): Promise<AdminUserSummary> {
  const username = normalizeUsername(input.username);
  if (username.length < 3) {
    throw new Error('Username minimal 3 karakter (huruf, angka, titik, atau underscore).');
  }
  if (!input.password || input.password.length < 8) {
    throw new Error('Password awal minimal 8 karakter.');
  }
  const existing = await db
    .prepare('SELECT id FROM users WHERE username = ?')
    .bind(username)
    .first<{ id: string }>();
  if (existing) {
    throw new Error(`Username "${username}" sudah digunakan.`);
  }

  const now = new Date().toISOString();
  const id = `usr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const displayName = input.displayName.trim() || username;
  const { hash, salt } = await hashPassword(input.password);

  await db
    .prepare(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_salt, is_active, token_version, last_seen_at, created_at, updated_at)
       VALUES (?, ?, ?, 'user', ?, ?, 1, 1, NULL, ?, ?)`
    )
    .bind(id, username, displayName, hash, salt, now, now)
    .run();

  return {
    id,
    username,
    displayName,
    role: 'user',
    isActive: true,
    lastSeenAt: null,
    createdAt: now,
    vehicleCount: 0,
    fuelLogCount: 0,
    expenseCount: 0,
    tripCount: 0,
    totalTripKm: 0,
  };
}

export async function updateUserInD1(
  db: D1Database,
  targetId: string,
  patch: {
    displayName?: string;
    isActive?: boolean;
    password?: string;
    revokeSessions?: boolean;
  }
): Promise<void> {
  const now = new Date().toISOString();
  const current = await db
    .prepare('SELECT id, role, display_name, is_active, token_version FROM users WHERE id = ?')
    .bind(targetId)
    .first<{
      id: string;
      role: UserRole;
      display_name: string;
      is_active: number;
      token_version: number;
    }>();

  if (!current) {
    throw new Error('User tidak ditemukan.');
  }

  if (current.id === ADMIN_OWNER_ID && patch.isActive === false) {
    throw new Error('Akun Admin utama tidak boleh dinonaktifkan.');
  }

  let nextTokenVer = current.token_version;
  if (patch.revokeSessions || patch.password || patch.isActive === false) {
    nextTokenVer += 1;
  }

  if (patch.password) {
    if (patch.password.length < 8) {
      throw new Error('Password baru minimal 8 karakter.');
    }
    const { hash, salt } = await hashPassword(patch.password);
    await db
      .prepare(
        'UPDATE users SET display_name = ?, is_active = ?, password_hash = ?, password_salt = ?, token_version = ?, updated_at = ? WHERE id = ?'
      )
      .bind(
        patch.displayName?.trim() || current.display_name,
        typeof patch.isActive === 'boolean' ? (patch.isActive ? 1 : 0) : current.is_active,
        hash,
        salt,
        nextTokenVer,
        now,
        targetId
      )
      .run();
    return;
  }

  await db
    .prepare(
      'UPDATE users SET display_name = ?, is_active = ?, token_version = ?, updated_at = ? WHERE id = ?'
    )
    .bind(
      patch.displayName?.trim() || current.display_name,
      typeof patch.isActive === 'boolean' ? (patch.isActive ? 1 : 0) : current.is_active,
      nextTokenVer,
      now,
      targetId
    )
    .run();
}

export async function deleteUserInD1(db: D1Database, targetId: string): Promise<void> {
  if (targetId === ADMIN_OWNER_ID) {
    throw new Error('Akun Admin utama tidak dapat dihapus.');
  }
  await db.batch([
    db.prepare('DELETE FROM reminders WHERE user_id = ?').bind(targetId),
    db.prepare('DELETE FROM trips WHERE user_id = ?').bind(targetId),
    db.prepare('DELETE FROM expenses WHERE user_id = ?').bind(targetId),
    db.prepare('DELETE FROM fuel_logs WHERE user_id = ?').bind(targetId),
    db.prepare('DELETE FROM vehicles WHERE user_id = ?').bind(targetId),
    db.prepare('DELETE FROM user_meta WHERE user_id = ?').bind(targetId),
    db.prepare('DELETE FROM users WHERE id = ?').bind(targetId),
  ]);
}
