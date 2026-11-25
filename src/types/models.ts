import type { FilterStats } from '../tracking/filter';

export type VehicleType = 'car' | 'motorcycle';

export interface Vehicle {
  id: string;
  name: string;
  brandModel: string;
  plateNumber: string;
  type: VehicleType;
  fuelType: string;
  tankCapacity: number; // Liters
  initialOdometer: number; // km
  createdAt: string;
  updatedAt: string;
}

export interface GeoPoint {
  lat: number;
  lng: number;
  timestamp: number;
  speed?: number | null; // m/s
  altitude?: number | null; // meters
  accuracy?: number;
}

/** [elapsedSec, distanceKm, speedKmh, altitudeM] */
export type TripTelemetryPoint = [number, number, number, number | null];

export interface FuelLog {
  id: string;
  vehicleId: string;
  date: string; // ISO string
  odometer: number; // km
  liters: number;
  pricePerLiter: number; // IDR
  totalCost: number; // IDR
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

export type ExpenseCategory =
  | 'Servis'
  | 'Ganti Oli'
  | 'Tol'
  | 'Parkir'
  | 'Cuci'
  | 'Pajak'
  | 'Asuransi'
  | 'Ban & Parts'
  | 'Lainnya';

export interface ExpenseLog {
  id: string;
  vehicleId: string;
  date: string;
  category: ExpenseCategory;
  title: string;
  amount: number; // IDR
  odometer?: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type TripCategory = 'Pribadi' | 'Kerja' | 'Touring' | 'Keluarga';

export interface TripRecord {
  id: string;
  vehicleId: string;
  title: string;
  category: TripCategory;
  startedAt: string;
  endedAt: string;
  durationSec: number;
  distanceKm: number;
  avgSpeedKmh: number;
  maxSpeedKmh: number;
  estimatedFuelLiters: number;
  estimatedCost: number;
  encodedPolyline: string;
  rawPolyline?: string;
  filteredPolyline?: string;
  snappedPolyline?: string;
  snappedToRoad?: boolean;
  rawPoints?: GeoPoint[];
  filteredPoints?: GeoPoint[];
  filterStats?: FilterStats;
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

export interface ActiveTripState {
  id: string;
  vehicleId: string;
  title: string;
  category: TripCategory;
  status: 'recording' | 'paused';
  startedAt: number;
  pausedAccumulatedMs: number;
  lastPauseStartedAt?: number;
  distanceKm: number;
  currentSpeedKmh: number;
  maxSpeedKmh: number;
  startAddress?: string;
  points: GeoPoint[];
  rawPoints?: GeoPoint[];
  liveSnappedPolyline?: string;
  filterStats?: FilterStats;
  updatedAt: number;
}

export type EfficiencyUnit = 'km/L' | 'L/100km';

export interface AppSettings {
  efficiencyUnit: EfficiencyUnit;
  currency: string;
  fuelPrices?: Record<string, number>;
  cloudSyncEnabled: boolean;
  lastSyncedAt?: string;
}

export type SyncEntityName = 'vehicles' | 'fuelLogs' | 'expenses' | 'trips' | 'reminders';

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
      entity: SyncEntityName;
      action: 'delete';
      targetId: string;
      queuedAt: number;
    };

export type UserRole = 'admin' | 'user';

export interface AuthState {
  checked: boolean;
  authenticated: boolean;
  offlineUnlocked: boolean;
  method?: 'session' | 'bearer' | 'cf-access';
  userId?: string;
  username?: string;
  displayName?: string;
  role?: UserRole;
  subject?: string;
  configured: boolean;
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

export interface AdminOverviewData {
  users: AdminUserSummary[];
  totals: {
    totalUsers: number;
    activeUsers: number;
    totalVehicles: number;
    totalFuelLogs: number;
    totalExpenses: number;
    totalTrips: number;
    totalTripKm: number;
    approxDbBytes: number;
    freeDbLimitBytes: number;
  };
  retentionPolicy: RetentionPolicy;
}

export interface RetentionCleanupResult {
  skipped: boolean;
  tripsDeleted: number;
  fuelLogsDeleted: number;
  expensesDeleted: number;
  remindersDeleted: number;
}

export type AppTab = 'dashboard' | 'fuel' | 'trips' | 'stats' | 'more';
