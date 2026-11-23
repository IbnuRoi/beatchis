import type {
  ExpenseLog,
  FuelLog,
  Reminder,
  SyncMutation,
  TripRecord,
  Vehicle,
} from './types';

interface VehicleRow {
  id: string;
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

export async function fetchSnapshot(db: D1Database) {
  const [vehiclesRes, fuelRes, expensesRes, tripsRes, remindersRes, metaRes] =
    await db.batch([
      db.prepare('SELECT * FROM vehicles ORDER BY created_at ASC'),
      db.prepare('SELECT * FROM fuel_logs ORDER BY date DESC'),
      db.prepare('SELECT * FROM expenses ORDER BY date DESC'),
      db.prepare('SELECT * FROM trips ORDER BY started_at DESC'),
      db.prepare('SELECT * FROM reminders ORDER BY created_at ASC'),
      db.prepare("SELECT key, value_json FROM app_meta WHERE key NOT LIKE '\\_%' ESCAPE '\\'"),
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

function buildUpsertVehicleStmt(db: D1Database, v: Vehicle): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO vehicles (id, name, brand_model, plate_number, type, fuel_type, tank_capacity, initial_odometer, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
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

function buildUpsertFuelLogStmt(db: D1Database, f: FuelLog): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO fuel_logs (id, vehicle_id, date, odometer, liters, price_per_liter, total_cost, fuel_type, station_name, is_full_tank, is_missed_previous, lat, lng, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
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

function buildUpsertExpenseStmt(db: D1Database, e: ExpenseLog): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO expenses (id, vehicle_id, date, category, title, amount, odometer, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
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

function buildUpsertTripStmt(db: D1Database, t: TripRecord): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO trips (id, vehicle_id, title, category, started_at, ended_at, duration_sec, distance_km, avg_speed_kmh, max_speed_kmh, estimated_fuel_liters, estimated_cost, encoded_polyline, start_lat, start_lng, end_lat, end_lng, start_address, end_address, telemetry_json, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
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

function buildUpsertReminderStmt(db: D1Database, r: Reminder): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO reminders (id, vehicle_id, title, type, due_odometer, interval_km, due_date, interval_days, last_completed_odometer, last_completed_date, is_completed, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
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
  mutations: SyncMutation[]
): Promise<number> {
  if (mutations.length === 0) return 0;

  const stmts: D1PreparedStatement[] = [db.prepare('PRAGMA foreign_keys = ON')];

  for (const m of mutations) {
    if (m.action === 'delete') {
      if (m.entity === 'vehicles') {
        stmts.push(
          db.prepare('DELETE FROM fuel_logs WHERE vehicle_id = ?').bind(m.targetId),
          db.prepare('DELETE FROM expenses WHERE vehicle_id = ?').bind(m.targetId),
          db.prepare('DELETE FROM trips WHERE vehicle_id = ?').bind(m.targetId),
          db.prepare('DELETE FROM reminders WHERE vehicle_id = ?').bind(m.targetId),
          db.prepare('DELETE FROM vehicles WHERE id = ?').bind(m.targetId)
        );
      } else {
        const tableMap: Record<Exclude<typeof m.entity, 'vehicles'>, string> = {
          fuelLogs: 'fuel_logs',
          expenses: 'expenses',
          trips: 'trips',
          reminders: 'reminders',
        };
        const table = tableMap[m.entity];
        stmts.push(db.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(m.targetId));
      }
      continue;
    }

    switch (m.entity) {
      case 'vehicles':
        stmts.push(buildUpsertVehicleStmt(db, m.payload));
        break;
      case 'fuelLogs':
        stmts.push(buildUpsertFuelLogStmt(db, m.payload));
        break;
      case 'expenses':
        stmts.push(buildUpsertExpenseStmt(db, m.payload));
        break;
      case 'trips':
        stmts.push(buildUpsertTripStmt(db, m.payload));
        break;
      case 'reminders':
        stmts.push(buildUpsertReminderStmt(db, m.payload));
        break;
    }
  }

  await db.batch(stmts);
  return mutations.length;
}

export async function upsertMetaValue(
  db: D1Database,
  key: 'activeVehicleId' | 'activeTrip' | 'settings',
  value: unknown
): Promise<void> {
  if (value === null || value === undefined) {
    await db.prepare('DELETE FROM app_meta WHERE key = ?').bind(key).run();
    return;
  }
  await db
    .prepare(
      `INSERT INTO app_meta (key, value_json, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value_json = excluded.value_json,
         updated_at = excluded.updated_at`
    )
    .bind(key, JSON.stringify(value), new Date().toISOString())
    .run();
}

export async function replaceAllDataInD1(
  db: D1Database,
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
    db.prepare('DELETE FROM reminders'),
    db.prepare('DELETE FROM trips'),
    db.prepare('DELETE FROM expenses'),
    db.prepare('DELETE FROM fuel_logs'),
    db.prepare('DELETE FROM vehicles'),
    ...data.vehicles.map((v) => buildUpsertVehicleStmt(db, v)),
    ...data.fuelLogs.map((f) => buildUpsertFuelLogStmt(db, f)),
    ...data.expenses.map((e) => buildUpsertExpenseStmt(db, e)),
    ...data.trips.map((t) => buildUpsertTripStmt(db, t)),
    ...data.reminders.map((r) => buildUpsertReminderStmt(db, r)),
  ];

  const firstVehicleId = data.vehicles[0]?.id ?? null;
  if (firstVehicleId) {
    stmts.push(
      db
        .prepare(
          `INSERT INTO app_meta (key, value_json, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
        )
        .bind('activeVehicleId', JSON.stringify(firstVehicleId), new Date().toISOString())
    );
  } else {
    stmts.push(db.prepare('DELETE FROM app_meta WHERE key = ?').bind('activeVehicleId'));
  }

  await db.batch(stmts);
}

export async function clearAllDataInD1(db: D1Database): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM reminders'),
    db.prepare('DELETE FROM trips'),
    db.prepare('DELETE FROM expenses'),
    db.prepare('DELETE FROM fuel_logs'),
    db.prepare('DELETE FROM vehicles'),
    db.prepare("DELETE FROM app_meta WHERE key IN ('activeVehicleId', 'activeTrip')"),
  ]);
}
