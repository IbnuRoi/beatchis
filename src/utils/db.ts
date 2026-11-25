import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  loadNativeActiveTrip,
  pickNewestRecoverableTrip,
  saveNativeActiveTrip,
} from '../tracking/persistence';
import type {
  ActiveTripState,
  AppSettings,
  ExpenseLog,
  FuelLog,
  Reminder,
  SyncMutation,
  TripRecord,
  Vehicle,
} from '../types/models';
import { createSeedData } from './seedData';

interface FuelioDB extends DBSchema {
  vehicles: { key: string; value: Vehicle };
  fuelLogs: { key: string; value: FuelLog; indexes: { 'by-vehicle': string } };
  expenses: { key: string; value: ExpenseLog; indexes: { 'by-vehicle': string } };
  trips: { key: string; value: TripRecord; indexes: { 'by-vehicle': string } };
  reminders: { key: string; value: Reminder; indexes: { 'by-vehicle': string } };
  syncQueue: { key: string; value: SyncMutation; indexes: { 'by-queued-at': number } };
  meta: { key: string; value: unknown };
}

const DB_NAME = 'fuelio-ios-pwa-db';
const DB_VERSION = 2;

let dbPromise: Promise<IDBPDatabase<FuelioDB>> | null = null;

export function getDB(): Promise<IDBPDatabase<FuelioDB>> {
  if (!dbPromise) {
    dbPromise = openDB<FuelioDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('vehicles')) {
          db.createObjectStore('vehicles', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('fuelLogs')) {
          const store = db.createObjectStore('fuelLogs', { keyPath: 'id' });
          store.createIndex('by-vehicle', 'vehicleId');
        }
        if (!db.objectStoreNames.contains('expenses')) {
          const store = db.createObjectStore('expenses', { keyPath: 'id' });
          store.createIndex('by-vehicle', 'vehicleId');
        }
        if (!db.objectStoreNames.contains('trips')) {
          const store = db.createObjectStore('trips', { keyPath: 'id' });
          store.createIndex('by-vehicle', 'vehicleId');
        }
        if (!db.objectStoreNames.contains('reminders')) {
          const store = db.createObjectStore('reminders', { keyPath: 'id' });
          store.createIndex('by-vehicle', 'vehicleId');
        }
        if (!db.objectStoreNames.contains('syncQueue')) {
          const store = db.createObjectStore('syncQueue', { keyPath: 'id' });
          store.createIndex('by-queued-at', 'queuedAt');
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta');
        }
      },
    });
  }
  return dbPromise;
}

export const DEFAULT_SETTINGS: AppSettings = {
  efficiencyUnit: 'km/L',
  currency: 'IDR',
  cloudSyncEnabled: true,
};

export interface FullSnapshot {
  vehicles: Vehicle[];
  fuelLogs: FuelLog[];
  expenses: ExpenseLog[];
  trips: TripRecord[];
  reminders: Reminder[];
  activeVehicleId: string | null;
  activeTrip: ActiveTripState | null;
  settings: AppSettings;
}

export const syncChannel =
  typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel('fuelio-ios-realtime')
    : null;

export function notifyLocalChange(reason = 'updated'): void {
  try {
    syncChannel?.postMessage({ type: 'db-updated', reason, at: Date.now() });
  } catch {
    // Ignore channel errors
  }
}

export async function ensureSeededIfEmpty(): Promise<void> {
  const db = await getDB();
  const initialized = await db.get('meta', 'initialized');
  if (initialized) return;
  // Multi-user clean start: do not auto-inject fake demo logs on fresh accounts
  await db.put('meta', true, 'initialized');
}

export async function loadAllData(): Promise<FullSnapshot> {
  await ensureSeededIfEmpty();
  const db = await getDB();
  const [
    vehicles,
    fuelLogs,
    expenses,
    trips,
    reminders,
    activeVehicleId,
    indexedActiveTrip,
    nativeActiveTrip,
    dismissedIds,
    pendingClear,
    settings,
  ] = await Promise.all([
    db.getAll('vehicles'),
    db.getAll('fuelLogs'),
    db.getAll('expenses'),
    db.getAll('trips'),
    db.getAll('reminders'),
    db.get('meta', 'activeVehicleId') as Promise<string | undefined>,
    db.get('meta', 'activeTrip') as Promise<ActiveTripState | undefined>,
    loadNativeActiveTrip(),
    getDismissedActiveTripIds(),
    getPendingClearActiveTrip(),
    db.get('meta', 'settings') as Promise<AppSettings | undefined>,
  ]);

  const recoveredActiveTrip = pickNewestRecoverableTrip(
    indexedActiveTrip,
    nativeActiveTrip,
    dismissedIds,
    pendingClear
  );

  return {
    vehicles,
    fuelLogs,
    expenses,
    trips,
    reminders,
    activeVehicleId: activeVehicleId ?? vehicles[0]?.id ?? null,
    activeTrip: recoveredActiveTrip,
    settings: { ...DEFAULT_SETTINGS, ...(settings ?? {}) },
  };
}

export async function saveVehicle(vehicle: Vehicle): Promise<void> {
  const db = await getDB();
  await db.put('vehicles', vehicle);
  notifyLocalChange('vehicle');
}

export async function deleteVehicle(vehicleId: string): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(
    ['vehicles', 'fuelLogs', 'expenses', 'trips', 'reminders'],
    'readwrite'
  );
  await tx.objectStore('vehicles').delete(vehicleId);

  const deleteByVehicle = async (
    storeName: 'fuelLogs' | 'expenses' | 'trips' | 'reminders'
  ) => {
    const idx = tx.objectStore(storeName).index('by-vehicle');
    const keys = await idx.getAllKeys(vehicleId);
    await Promise.all(keys.map((k) => tx.objectStore(storeName).delete(k)));
  };

  await Promise.all([
    deleteByVehicle('fuelLogs'),
    deleteByVehicle('expenses'),
    deleteByVehicle('trips'),
    deleteByVehicle('reminders'),
  ]);
  await tx.done;
  notifyLocalChange('vehicle-delete');
}

export async function saveFuelLog(log: FuelLog): Promise<void> {
  const db = await getDB();
  await db.put('fuelLogs', log);
  notifyLocalChange('fuel');
}

export async function deleteFuelLog(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('fuelLogs', id);
  notifyLocalChange('fuel-delete');
}

export async function saveExpense(expense: ExpenseLog): Promise<void> {
  const db = await getDB();
  await db.put('expenses', expense);
  notifyLocalChange('expense');
}

export async function deleteExpense(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('expenses', id);
  notifyLocalChange('expense-delete');
}

export async function saveTrip(trip: TripRecord): Promise<void> {
  const db = await getDB();
  await db.put('trips', trip);
  notifyLocalChange('trip');
}

export async function deleteTrip(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('trips', id);
  notifyLocalChange('trip-delete');
}

export async function saveReminder(reminder: Reminder): Promise<void> {
  const db = await getDB();
  await db.put('reminders', reminder);
  notifyLocalChange('reminder');
}

export async function deleteReminder(id: string): Promise<void> {
  const db = await getDB();
  await db.delete('reminders', id);
  notifyLocalChange('reminder-delete');
}

export async function setActiveVehicleId(id: string): Promise<void> {
  const db = await getDB();
  await db.put('meta', id, 'activeVehicleId');
  notifyLocalChange('activeVehicle');
}

export async function saveActiveTrip(trip: ActiveTripState | null): Promise<void> {
  const db = await getDB();
  await Promise.all([
    trip === null
      ? db.delete('meta', 'activeTrip')
      : db.put('meta', trip, 'activeTrip'),
    saveNativeActiveTrip(trip),
  ]);
  notifyLocalChange('activeTrip');
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await getDB();
  await db.put('meta', settings, 'settings');
  notifyLocalChange('settings');
}

export async function replaceAllData(data: {
  vehicles: Vehicle[];
  fuelLogs: FuelLog[];
  expenses: ExpenseLog[];
  trips: TripRecord[];
  reminders: Reminder[];
  activeVehicleId?: string | null;
}): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(
    ['vehicles', 'fuelLogs', 'expenses', 'trips', 'reminders', 'meta'],
    'readwrite'
  );
  await Promise.all([
    tx.objectStore('vehicles').clear(),
    tx.objectStore('fuelLogs').clear(),
    tx.objectStore('expenses').clear(),
    tx.objectStore('trips').clear(),
    tx.objectStore('reminders').clear(),
  ]);
  await Promise.all([
    ...data.vehicles.map((v) => tx.objectStore('vehicles').put(v)),
    ...data.fuelLogs.map((f) => tx.objectStore('fuelLogs').put(f)),
    ...data.expenses.map((e) => tx.objectStore('expenses').put(e)),
    ...data.trips.map((t) => tx.objectStore('trips').put(t)),
    ...data.reminders.map((r) => tx.objectStore('reminders').put(r)),
    tx.objectStore('meta').put(
      data.activeVehicleId ?? data.vehicles[0]?.id ?? null,
      'activeVehicleId'
    ),
    tx.objectStore('meta').put(true, 'initialized'),
  ]);
  await tx.done;
  notifyLocalChange('replace-all');
}

export async function resetToSampleData(): Promise<void> {
  const seed = createSeedData();
  await replaceAllData(seed);
}

export async function clearLogsOnly(): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(
    ['fuelLogs', 'expenses', 'trips', 'reminders', 'meta'],
    'readwrite'
  );
  await Promise.all([
    tx.objectStore('fuelLogs').clear(),
    tx.objectStore('expenses').clear(),
    tx.objectStore('trips').clear(),
    tx.objectStore('reminders').clear(),
    tx.objectStore('meta').delete('activeTrip'),
  ]);
  await tx.done;
  await saveNativeActiveTrip(null);
  notifyLocalChange('clear-logs');
}

export async function clearAllData(): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(
    ['vehicles', 'fuelLogs', 'expenses', 'trips', 'reminders', 'meta'],
    'readwrite'
  );
  await Promise.all([
    tx.objectStore('vehicles').clear(),
    tx.objectStore('fuelLogs').clear(),
    tx.objectStore('expenses').clear(),
    tx.objectStore('trips').clear(),
    tx.objectStore('reminders').clear(),
    tx.objectStore('meta').delete('activeTrip'),
    tx.objectStore('meta').delete('activeVehicleId'),
    tx.objectStore('meta').put(true, 'initialized'),
  ]);
  await tx.done;
  await saveNativeActiveTrip(null);
  notifyLocalChange('clear-all');
}

export async function getSessionUserId(): Promise<string | null> {
  const db = await getDB();
  const val = await db.get('meta', 'sessionUserId');
  return typeof val === 'string' && val ? val : null;
}

export async function setSessionUserId(userId: string | null): Promise<void> {
  const db = await getDB();
  if (userId) {
    await db.put('meta', userId, 'sessionUserId');
  } else {
    await db.delete('meta', 'sessionUserId');
  }
}

export interface CachedSessionProfile {
  displayName?: string;
  username?: string;
}

export async function getSessionProfile(): Promise<CachedSessionProfile | null> {
  const db = await getDB();
  const val = await db.get('meta', 'sessionProfile');
  if (!val || typeof val !== 'object') return null;
  return val as CachedSessionProfile;
}

export async function setSessionProfile(profile: CachedSessionProfile | null): Promise<void> {
  const db = await getDB();
  if (profile && (profile.displayName || profile.username)) {
    await db.put('meta', profile, 'sessionProfile');
  } else {
    await db.delete('meta', 'sessionProfile');
  }
}

export async function enqueueSyncMutation(mutation: SyncMutation): Promise<void> {
  const db = await getDB();
  await db.put('syncQueue', mutation);
}

export async function getPendingSyncMutations(): Promise<SyncMutation[]> {
  const db = await getDB();
  const items = await db.getAllFromIndex('syncQueue', 'by-queued-at');
  return items.sort((a, b) => a.queuedAt - b.queuedAt);
}

export async function removePendingSyncMutations(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getDB();
  const tx = db.transaction('syncQueue', 'readwrite');
  await Promise.all(ids.map((id) => tx.store.delete(id)));
  await tx.done;
}

export async function clearPendingSyncMutations(): Promise<void> {
  const db = await getDB();
  await db.clear('syncQueue');
}

export async function getLocalAuthUnlocked(): Promise<boolean> {
  const db = await getDB();
  const val = await db.get('meta', 'authUnlocked');
  return val === true;
}

export async function setLocalAuthUnlocked(unlocked: boolean): Promise<void> {
  const db = await getDB();
  await db.put('meta', unlocked, 'authUnlocked');
}

export async function getPendingClearActiveTrip(): Promise<boolean> {
  const db = await getDB();
  return (await db.get('meta', 'pendingClearActiveTrip')) === true;
}

export async function setPendingClearActiveTrip(pending: boolean): Promise<void> {
  const db = await getDB();
  if (pending) {
    await db.put('meta', true, 'pendingClearActiveTrip');
  } else {
    await db.delete('meta', 'pendingClearActiveTrip');
  }
}

export async function getDismissedActiveTripIds(): Promise<string[]> {
  const db = await getDB();
  const val = await db.get('meta', 'dismissedActiveTripIds');
  return Array.isArray(val) ? (val.filter((x): x is string => typeof x === 'string')) : [];
}

export async function addDismissedActiveTripId(tripId: string): Promise<void> {
  if (!tripId) return;
  const db = await getDB();
  const current = await getDismissedActiveTripIds();
  const next = [tripId, ...current.filter((id) => id !== tripId)].slice(0, 30);
  await db.put('meta', next, 'dismissedActiveTripIds');
}

export interface MapMatchCacheRecord {
  key: string;
  distanceKm: number;
  encodedPolyline: string;
  snappedToRoad: boolean;
  cachedAt: number;
}

export async function getMapMatchCacheEntry(
  key: string
): Promise<MapMatchCacheRecord | null> {
  try {
    const db = await getDB();
    const map = (await db.get('meta', 'mapMatchCache')) as
      | Record<string, MapMatchCacheRecord>
      | undefined;
    return map?.[key] ?? null;
  } catch {
    return null;
  }
}

export async function setMapMatchCacheEntry(
  entry: MapMatchCacheRecord,
  maxEntries = 40
): Promise<void> {
  try {
    const db = await getDB();
    const existing =
      ((await db.get('meta', 'mapMatchCache')) as Record<string, MapMatchCacheRecord> | undefined) ??
      {};
    const merged: Record<string, MapMatchCacheRecord> = {
      ...existing,
      [entry.key]: entry,
    };
    const entries = Object.values(merged).sort((a, b) => b.cachedAt - a.cachedAt);
    const trimmed: Record<string, MapMatchCacheRecord> = {};
    for (const item of entries.slice(0, maxEntries)) {
      trimmed[item.key] = item;
    }
    await db.put('meta', trimmed, 'mapMatchCache');
  } catch {
    // Non-fatal cache write error
  }
}
