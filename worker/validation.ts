import type {
  ExpenseLog,
  FuelLog,
  Reminder,
  SyncMutation,
  TripRecord,
  Vehicle,
} from './types';

const LIMITS = {
  maxMutations: 500,
  maxVehicles: 200,
  maxFuelLogs: 5000,
  maxExpenses: 5000,
  maxTrips: 2500,
  maxReminders: 1000,
  maxIdLength: 128,
  maxShortString: 500,
  maxLongString: 4000,
  maxPolylineLength: 500_000,
  maxTelemetryPoints: 5000,
  maxMetaJsonBytes: 512_000,
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyStr(value: unknown, maxLen: number = LIMITS.maxShortString): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLen;
}

function isOptionalStr(value: unknown, maxLen: number = LIMITS.maxShortString): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.length <= maxLen);
}

function isFiniteNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isOptionalNum(value: unknown): boolean {
  return value === undefined || value === null || isFiniteNum(value);
}

export function validateVehicle(v: unknown): v is Vehicle {
  if (!isRecord(v)) return false;
  return (
    isNonEmptyStr(v.id, LIMITS.maxIdLength) &&
    isNonEmptyStr(v.name) &&
    isOptionalStr(v.brandModel) &&
    isOptionalStr(v.plateNumber, 64) &&
    (v.type === 'car' || v.type === 'motorcycle') &&
    isNonEmptyStr(v.fuelType, 128) &&
    isFiniteNum(v.tankCapacity) &&
    v.tankCapacity >= 0 &&
    v.tankCapacity <= 5000 &&
    isFiniteNum(v.initialOdometer) &&
    v.initialOdometer >= 0 &&
    isNonEmptyStr(v.createdAt, 64) &&
    isNonEmptyStr(v.updatedAt, 64)
  );
}

export function validateFuelLog(f: unknown): f is FuelLog {
  if (!isRecord(f)) return false;
  return (
    isNonEmptyStr(f.id, LIMITS.maxIdLength) &&
    isNonEmptyStr(f.vehicleId, LIMITS.maxIdLength) &&
    isNonEmptyStr(f.date, 64) &&
    isFiniteNum(f.odometer) &&
    f.odometer >= 0 &&
    isFiniteNum(f.liters) &&
    f.liters > 0 &&
    f.liters <= 5000 &&
    isFiniteNum(f.pricePerLiter) &&
    f.pricePerLiter >= 0 &&
    isFiniteNum(f.totalCost) &&
    f.totalCost >= 0 &&
    isNonEmptyStr(f.fuelType, 128) &&
    isOptionalStr(f.stationName) &&
    typeof f.isFullTank === 'boolean' &&
    typeof f.isMissedPrevious === 'boolean' &&
    isOptionalNum(f.lat) &&
    isOptionalNum(f.lng) &&
    isOptionalStr(f.notes, LIMITS.maxLongString) &&
    isNonEmptyStr(f.createdAt, 64) &&
    isNonEmptyStr(f.updatedAt, 64)
  );
}

export function validateExpenseLog(e: unknown): e is ExpenseLog {
  if (!isRecord(e)) return false;
  return (
    isNonEmptyStr(e.id, LIMITS.maxIdLength) &&
    isNonEmptyStr(e.vehicleId, LIMITS.maxIdLength) &&
    isNonEmptyStr(e.date, 64) &&
    isNonEmptyStr(e.category, 128) &&
    isNonEmptyStr(e.title) &&
    isFiniteNum(e.amount) &&
    e.amount >= 0 &&
    isOptionalNum(e.odometer) &&
    isOptionalStr(e.notes, LIMITS.maxLongString) &&
    isNonEmptyStr(e.createdAt, 64) &&
    isNonEmptyStr(e.updatedAt, 64)
  );
}

export function validateTripRecord(t: unknown): t is TripRecord {
  if (!isRecord(t)) return false;
  if (
    t.telemetry !== undefined &&
    (!Array.isArray(t.telemetry) || t.telemetry.length > LIMITS.maxTelemetryPoints)
  ) {
    return false;
  }
  return (
    isNonEmptyStr(t.id, LIMITS.maxIdLength) &&
    isNonEmptyStr(t.vehicleId, LIMITS.maxIdLength) &&
    typeof t.title === 'string' &&
    t.title.length <= LIMITS.maxShortString &&
    isNonEmptyStr(t.category, 128) &&
    isNonEmptyStr(t.startedAt, 64) &&
    isNonEmptyStr(t.endedAt, 64) &&
    isFiniteNum(t.durationSec) &&
    t.durationSec >= 0 &&
    isFiniteNum(t.distanceKm) &&
    t.distanceKm >= 0 &&
    isFiniteNum(t.avgSpeedKmh) &&
    t.avgSpeedKmh >= 0 &&
    isFiniteNum(t.maxSpeedKmh) &&
    t.maxSpeedKmh >= 0 &&
    isFiniteNum(t.estimatedFuelLiters) &&
    t.estimatedFuelLiters >= 0 &&
    isFiniteNum(t.estimatedCost) &&
    t.estimatedCost >= 0 &&
    typeof t.encodedPolyline === 'string' &&
    t.encodedPolyline.length <= LIMITS.maxPolylineLength &&
    isFiniteNum(t.startLat) &&
    isFiniteNum(t.startLng) &&
    isFiniteNum(t.endLat) &&
    isFiniteNum(t.endLng) &&
    isOptionalStr(t.startAddress) &&
    isOptionalStr(t.endAddress) &&
    isOptionalStr(t.notes, LIMITS.maxLongString) &&
    isNonEmptyStr(t.createdAt, 64) &&
    isNonEmptyStr(t.updatedAt, 64)
  );
}

export function validateReminder(r: unknown): r is Reminder {
  if (!isRecord(r)) return false;
  return (
    isNonEmptyStr(r.id, LIMITS.maxIdLength) &&
    isNonEmptyStr(r.vehicleId, LIMITS.maxIdLength) &&
    isNonEmptyStr(r.title) &&
    (r.type === 'odometer' || r.type === 'date' || r.type === 'both') &&
    isOptionalNum(r.dueOdometer) &&
    isOptionalNum(r.intervalKm) &&
    isOptionalStr(r.dueDate, 64) &&
    isOptionalNum(r.intervalDays) &&
    isOptionalNum(r.lastCompletedOdometer) &&
    isOptionalStr(r.lastCompletedDate, 64) &&
    typeof r.isCompleted === 'boolean' &&
    isNonEmptyStr(r.createdAt, 64) &&
    isNonEmptyStr(r.updatedAt, 64)
  );
}

export function validateSyncMutations(raw: unknown): { ok: true; mutations: SyncMutation[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) {
    return { ok: false, error: 'Field mutations harus berupa array.' };
  }
  if (raw.length > LIMITS.maxMutations) {
    return { ok: false, error: `Maksimum ${LIMITS.maxMutations} mutasi per sinkronisasi.` };
  }

  for (const m of raw) {
    if (!isRecord(m) || !isNonEmptyStr(m.id, LIMITS.maxIdLength)) {
      return { ok: false, error: 'Mutasi tidak memiliki ID yang valid.' };
    }
    if (m.action === 'delete') {
      if (
        (m.entity !== 'vehicles' &&
          m.entity !== 'fuelLogs' &&
          m.entity !== 'expenses' &&
          m.entity !== 'trips' &&
          m.entity !== 'reminders') ||
        !isNonEmptyStr(m.targetId, LIMITS.maxIdLength)
      ) {
        return { ok: false, error: 'Target penghapusan mutasi tidak valid.' };
      }
      continue;
    }

    if (m.action !== 'upsert') {
      return { ok: false, error: 'Aksi mutasi tidak dikenal.' };
    }

    let validPayload = false;
    switch (m.entity) {
      case 'vehicles':
        validPayload = validateVehicle(m.payload);
        break;
      case 'fuelLogs':
        validPayload = validateFuelLog(m.payload);
        break;
      case 'expenses':
        validPayload = validateExpenseLog(m.payload);
        break;
      case 'trips':
        validPayload = validateTripRecord(m.payload);
        break;
      case 'reminders':
        validPayload = validateReminder(m.payload);
        break;
    }
    if (!validPayload) {
      return { ok: false, error: `Payload mutasi "${String(m.entity)}" tidak valid.` };
    }
  }

  return { ok: true, mutations: raw as SyncMutation[] };
}

export function validateReplaceAllBody(raw: unknown): {
  ok: true;
  data: {
    vehicles: Vehicle[];
    fuelLogs: FuelLog[];
    expenses: ExpenseLog[];
    trips: TripRecord[];
    reminders: Reminder[];
  };
} | { ok: false; error: string } {
  if (!isRecord(raw)) {
    return { ok: false, error: 'Body JSON harus berupa objek.' };
  }
  const vehicles = raw.vehicles ?? [];
  const fuelLogs = raw.fuelLogs ?? [];
  const expenses = raw.expenses ?? [];
  const trips = raw.trips ?? [];
  const reminders = raw.reminders ?? [];

  if (
    !Array.isArray(vehicles) ||
    !Array.isArray(fuelLogs) ||
    !Array.isArray(expenses) ||
    !Array.isArray(trips) ||
    !Array.isArray(reminders)
  ) {
    return { ok: false, error: 'Seluruh koleksi data harus berupa array.' };
  }

  if (
    vehicles.length > LIMITS.maxVehicles ||
    fuelLogs.length > LIMITS.maxFuelLogs ||
    expenses.length > LIMITS.maxExpenses ||
    trips.length > LIMITS.maxTrips ||
    reminders.length > LIMITS.maxReminders
  ) {
    return { ok: false, error: 'Jumlah data melebihi batas aman impor.' };
  }

  if (
    !vehicles.every(validateVehicle) ||
    !fuelLogs.every(validateFuelLog) ||
    !expenses.every(validateExpenseLog) ||
    !trips.every(validateTripRecord) ||
    !reminders.every(validateReminder)
  ) {
    return { ok: false, error: 'Terdapat item data yang tidak valid pada payload replace-all.' };
  }

  return {
    ok: true,
    data: {
      vehicles,
      fuelLogs,
      expenses,
      trips,
      reminders,
    },
  };
}

export function validateMetaValueSize(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  try {
    return JSON.stringify(value).length <= LIMITS.maxMetaJsonBytes;
  } catch {
    return false;
  }
}
