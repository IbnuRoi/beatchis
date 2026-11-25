import { Preferences } from '@capacitor/preferences';
import type { ActiveTripState } from '../types/models.ts';
import { TRACKING_CONFIG } from './config.ts';

export interface NativeStorageAdapter {
  get: (key: string) => Promise<string | null>;
  set: (key: string, value: string) => Promise<void>;
  remove: (key: string) => Promise<void>;
}

const capacitorPreferencesAdapter: NativeStorageAdapter = {
  async get(key: string) {
    const { value } = await Preferences.get({ key });
    return value ?? null;
  },
  async set(key: string, value: string) {
    await Preferences.set({ key, value });
  },
  async remove(key: string) {
    await Preferences.remove({ key });
  },
};

export function trimActiveTripForPersistence(trip: ActiveTripState): ActiveTripState {
  return {
    ...trip,
    points:
      trip.points.length > TRACKING_CONFIG.maxPersistedFilteredPoints
        ? trip.points.slice(-TRACKING_CONFIG.maxPersistedFilteredPoints)
        : trip.points,
    rawPoints:
      trip.rawPoints && trip.rawPoints.length > TRACKING_CONFIG.maxPersistedRawPoints
        ? trip.rawPoints.slice(-TRACKING_CONFIG.maxPersistedRawPoints)
        : trip.rawPoints,
  };
}

/**
 * Antrean serial penulisan native agar titik GPS yang masuk beruntun cepat
 * tidak saling menimpa secara out-of-order.
 */
export function createSerializedActiveTripStore(
  adapter: NativeStorageAdapter = capacitorPreferencesAdapter,
  storageKey: string = TRACKING_CONFIG.nativeActiveTripStorageKey
) {
  let writeChain: Promise<void> = Promise.resolve();

  const save = (trip: ActiveTripState | null): Promise<void> => {
    const task = writeChain.then(async () => {
      try {
        if (trip === null) {
          await adapter.remove(storageKey);
        } else {
          const payload = JSON.stringify(trimActiveTripForPersistence(trip));
          await adapter.set(storageKey, payload);
        }
      } catch {
        // Non-fatal fallback: IndexedDB still stores activeTrip
      }
    });
    writeChain = task.catch(() => {});
    return task;
  };

  const load = async (): Promise<ActiveTripState | null> => {
    try {
      await writeChain;
      const raw = await adapter.get(storageKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as ActiveTripState;
      if (!parsed || typeof parsed.id !== 'string' || !Array.isArray(parsed.points)) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  };

  return { save, load };
}

const defaultNativeStore = createSerializedActiveTripStore();

export const saveNativeActiveTrip = defaultNativeStore.save;
export const loadNativeActiveTrip = defaultNativeStore.load;

/**
 * Pilih snapshot activeTrip paling mutakhir antara IndexedDB dan native Preferences
 * saat aplikasi dibuka kembali, dengan menghormati flag penghapusan/dismissed.
 */
export function pickNewestRecoverableTrip(
  indexedDbTrip: ActiveTripState | null | undefined,
  nativeTrip: ActiveTripState | null | undefined,
  dismissedIds: string[],
  pendingClear: boolean
): ActiveTripState | null {
  if (pendingClear) return null;

  const isValid = (t: ActiveTripState | null | undefined): t is ActiveTripState =>
    Boolean(t && typeof t.id === 'string' && !dismissedIds.includes(t.id));

  const a = isValid(indexedDbTrip) ? indexedDbTrip : null;
  const b = isValid(nativeTrip) ? nativeTrip : null;

  if (a && b) {
    if ((b.updatedAt ?? 0) > (a.updatedAt ?? 0)) return b;
    if ((b.updatedAt ?? 0) === (a.updatedAt ?? 0) && b.points.length > a.points.length) {
      return b;
    }
    return a;
  }
  return a ?? b ?? null;
}
