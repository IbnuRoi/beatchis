export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  ENVIRONMENT?: string;
  ADMIN_USERNAME?: string;
  ADMIN_PASSWORD?: string;
  AUTH_SECRET?: string;
  CF_ACCESS_TEAM_DOMAIN?: string;
  CF_ACCESS_AUD?: string;
  ALLOWED_EMAIL?: string;
}

export type UserRole = 'admin' | 'user';

export interface UserRow {
  id: string;
  username: string;
  display_name: string;
  role: UserRole;
  password_hash: string;
  password_salt: string;
  is_active: number;
  token_version: number;
  last_seen_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface RetentionPolicy {
  enabled: boolean;
  tripsDays: number;
  fuelLogsDays: number;
  expensesDays: number;
  completedRemindersDays: number;
  minFullTanksPerVehicle: number;
  lastRunAt?: string;
  lastSummary?: {
    tripsDeleted: number;
    fuelLogsDeleted: number;
    expensesDeleted: number;
    remindersDeleted: number;
  };
}

export interface AdminUserSummary {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  isActive: boolean;
  lastSeenAt: string | null;
  createdAt: string;
  vehicleCount: number;
  fuelLogCount: number;
  expenseCount: number;
  tripCount: number;
  totalTripKm: number;
}

export type VehicleType = 'car' | 'motorcycle';

export interface Vehicle {
  id: string;
  name: string;
  brandModel: string;
  plateNumber: string;
  type: VehicleType;
  fuelType: string;
  tankCapacity: number;
  initialOdometer: number;
  createdAt: string;
  updatedAt: string;
}

export interface FuelLog {
  id: string;
  vehicleId: string;
  date: string;
  odometer: number;
  liters: number;
  pricePerLiter: number;
  totalCost: number;
  fuelType: string;
  stationName: string;
  isFullTank: boolean;
  isMissedPrevious: boolean;
  lat?: number;
  lng?: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseLog {
  id: string;
  vehicleId: string;
  date: string;
  category: string;
  title: string;
  amount: number;
  odometer?: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

/** [elapsedSec, distanceKm, speedKmh, altitudeM] */
export type TripTelemetryPoint = [number, number, number, number | null];

export interface TripRecord {
  id: string;
  vehicleId: string;
  title: string;
  category: string;
  startedAt: string;
  endedAt: string;
  durationSec: number;
  distanceKm: number;
  avgSpeedKmh: number;
  maxSpeedKmh: number;
  estimatedFuelLiters: number;
  estimatedCost: number;
  encodedPolyline: string;
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  startAddress?: string;
  endAddress?: string;
  telemetry?: TripTelemetryPoint[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Reminder {
  id: string;
  vehicleId: string;
  title: string;
  type: 'odometer' | 'date' | 'both';
  dueOdometer?: number;
  intervalKm?: number;
  dueDate?: string;
  intervalDays?: number;
  lastCompletedOdometer?: number;
  lastCompletedDate?: string;
  isCompleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export type EntityName = 'vehicles' | 'fuelLogs' | 'expenses' | 'trips' | 'reminders';

export type SyncMutation =
  | {
      id: string;
      entity: 'vehicles';
      action: 'upsert';
      payload: Vehicle;
      queuedAt: number;
    }
  | {
      id: string;
      entity: 'fuelLogs';
      action: 'upsert';
      payload: FuelLog;
      queuedAt: number;
    }
  | {
      id: string;
      entity: 'expenses';
      action: 'upsert';
      payload: ExpenseLog;
      queuedAt: number;
    }
  | {
      id: string;
      entity: 'trips';
      action: 'upsert';
      payload: TripRecord;
      queuedAt: number;
    }
  | {
      id: string;
      entity: 'reminders';
      action: 'upsert';
      payload: Reminder;
      queuedAt: number;
    }
  | {
      id: string;
      entity: EntityName;
      action: 'delete';
      targetId: string;
      queuedAt: number;
    };
