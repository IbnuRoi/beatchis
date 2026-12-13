import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { TRACKING_CONFIG } from '../tracking/config';
import type {
  ActiveTripState,
  AppSettings,
  AuthState,
  ExpenseLog,
  FuelLog,
  Reminder,
  SyncMutation,
  TripRecord,
  Vehicle,
} from '../types/models';
import {
  ApiHttpError,
  clearAllCloudData,
  clearLogsCloudData,
  fetchAuthMe,
  fetchCloudSnapshot,
  hasStoredBearerToken,
  loginWithPassword,
  logoutSession,
  pushMetaValue,
  pushSyncMutations,
  replaceAllCloudData,
} from '../utils/apiSync';
import {
  computeFuelLogs,
  computeVehicleStats,
} from '../utils/calculations';
import {
  clearAllData,
  clearLogsOnly,
  clearPendingSyncMutations,
  DEFAULT_SETTINGS,
  deleteExpense,
  deleteFuelLog,
  deleteReminder,
  deleteTrip,
  deleteVehicle,
  enqueueSyncMutation,
  getDismissedActiveTripIds,
  getLocalAuthUnlocked,
  getPendingClearActiveTrip,
  getPendingSyncMutations,
  getSessionProfile,
  getSessionUserId,
  loadAllData,
  removePendingSyncMutations,
  replaceAllData,
  resetToSampleData,
  saveActiveTrip,
  saveExpense,
  saveFuelLog,
  saveReminder,
  saveSettings,
  saveTrip,
  saveVehicle,
  setActiveVehicleId,
  setLocalAuthUnlocked,
  setPendingClearActiveTrip,
  setSessionProfile,
  setSessionUserId,
  syncChannel,
} from '../utils/db';

const INITIAL_AUTH: AuthState = {
  checked: false,
  authenticated: false,
  offlineUnlocked: false,
  configured: true,
};

export function useFuelioStore() {
  const [loading, setLoading] = useState(true);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [fuelLogs, setFuelLogs] = useState<FuelLog[]>([]);
  const [expenses, setExpenses] = useState<ExpenseLog[]>([]);
  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [activeVehicleId, setActiveVehicleIdState] = useState<string | null>(null);
  const [initialActiveTrip, setInitialActiveTrip] = useState<ActiveTripState | null>(null);
  const [settings, setSettingsState] = useState<AppSettings>(DEFAULT_SETTINGS);

  const [auth, setAuth] = useState<AuthState>(INITIAL_AUTH);
  const authRef = useRef<AuthState>(auth);
  authRef.current = auth;
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [cloudError, setCloudError] = useState<string | null>(null);

  const syncingRef = useRef(false);
  const resyncRequestedRef = useRef(false);
  const lastLiveSyncAtRef = useRef(0);

  const refreshPendingCount = useCallback(async () => {
    const queue = await getPendingSyncMutations();
    setPendingSyncCount(queue.length);
  }, []);

  const refreshFromLocal = useCallback(async () => {
    const snap = await loadAllData();
    setVehicles(snap.vehicles);
    setFuelLogs(snap.fuelLogs);
    setExpenses(snap.expenses);
    setTrips(snap.trips);
    setReminders(snap.reminders);
    setActiveVehicleIdState(snap.activeVehicleId);
    setInitialActiveTrip(snap.activeTrip);
    setSettingsState(snap.settings);
    await refreshPendingCount();
    setLoading(false);
    return snap;
  }, [refreshPendingCount]);

  const updateSettings = useCallback(async (next: Partial<AppSettings>, syncRemote = true) => {
    let mergedSnapshot: AppSettings | null = null;
    setSettingsState((prev) => {
      const merged = { ...prev, ...next };
      mergedSnapshot = merged;
      void saveSettings(merged);
      return merged;
    });
    const currentAuth = authRef.current;
    if (syncRemote && mergedSnapshot && currentAuth.authenticated && !currentAuth.offlineUnlocked) {
      try {
        await pushMetaValue('settings', mergedSnapshot);
      } catch {
        // Ignore transient offline meta errors
      }
    }
  }, []);

  const flushSyncQueue = useCallback(async (): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return false;
    if (syncingRef.current) {
      resyncRequestedRef.current = true;
      return false;
    }

    syncingRef.current = true;
    setIsSyncing(true);
    try {
      const pending = await getPendingSyncMutations();
      if (pending.length > 0) {
        const res = await pushSyncMutations(pending);
        await removePendingSyncMutations(pending.map((m) => m.id));
        setPendingSyncCount(0);
        setCloudError(null);
        await updateSettings({ lastSyncedAt: res.serverTime }, false);
      }
      return true;
    } catch (err) {
      if (err instanceof ApiHttpError && err.status === 401) {
        await setLocalAuthUnlocked(false);
        await setSessionProfile(null);
        setAuth((prev) => ({
          ...prev,
          authenticated: false,
          offlineUnlocked: false,
        }));
      }
      setCloudError(err instanceof Error ? err.message : 'Gagal sinkronisasi ke Cloudflare D1');
      return false;
    } finally {
      syncingRef.current = false;
      setIsSyncing(false);
      await refreshPendingCount();
      if (resyncRequestedRef.current) {
        resyncRequestedRef.current = false;
        void flushSyncQueue();
      }
    }
  }, [refreshPendingCount, updateSettings]);

  const syncWithCloud = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    await flushSyncQueue();
    setIsSyncing(true);
    try {
      if (await getPendingClearActiveTrip()) {
        try {
          await pushMetaValue('activeTrip', null);
          await setPendingClearActiveTrip(false);
        } catch {
          // Will keep respecting local clear via stillPendingClear check below
        }
      }

      const [cloud, localSnap, dismissedIds, stillPendingClear] = await Promise.all([
        fetchCloudSnapshot(),
        loadAllData(),
        getDismissedActiveTripIds(),
        getPendingClearActiveTrip(),
      ]);

      if (cloud.vehicles.length > 0) {
        await replaceAllData({
          vehicles: cloud.vehicles,
          fuelLogs: cloud.fuelLogs,
          expenses: cloud.expenses,
          trips: cloud.trips,
          reminders: cloud.reminders,
          activeVehicleId: cloud.activeVehicleId ?? cloud.vehicles[0]?.id ?? null,
        });
        const cloudActive = cloud.activeTrip;
        const alreadyCompleted =
          Boolean(cloudActive) && cloud.trips.some((t) => t.id === cloudActive!.id);
        const shouldSuppressActiveTrip =
          Boolean(cloudActive) &&
          (stillPendingClear ||
            alreadyCompleted ||
            dismissedIds.includes(cloudActive!.id));

        if (shouldSuppressActiveTrip) {
          await saveActiveTrip(null);
          void pushMetaValue('activeTrip', null)
            .then(() => setPendingClearActiveTrip(false))
            .catch(() => {});
        } else if (cloudActive !== undefined) {
          await saveActiveTrip(cloudActive);
        }
        if (cloud.settings) {
          await saveSettings({ ...DEFAULT_SETTINGS, ...cloud.settings });
        }
        await refreshFromLocal();
      } else if (localSnap.vehicles.length > 0) {
        await replaceAllCloudData({
          vehicles: localSnap.vehicles,
          fuelLogs: localSnap.fuelLogs,
          expenses: localSnap.expenses,
          trips: localSnap.trips,
          reminders: localSnap.reminders,
        });
        if (localSnap.activeVehicleId) {
          await pushMetaValue('activeVehicleId', localSnap.activeVehicleId);
        }
      } else {
        await replaceAllData({
          vehicles: [],
          fuelLogs: [],
          expenses: [],
          trips: [],
          reminders: [],
          activeVehicleId: null,
        });
        await saveActiveTrip(null);
        await refreshFromLocal();
      }

      setCloudError(null);
      await updateSettings({ lastSyncedAt: cloud.serverTime }, false);
    } catch (err) {
      if (err instanceof ApiHttpError && err.status === 401) {
        await setLocalAuthUnlocked(false);
        await setSessionProfile(null);
        setAuth((prev) => ({
          ...prev,
          authenticated: false,
          offlineUnlocked: false,
        }));
      }
      setCloudError(err instanceof Error ? err.message : 'Gagal mengambil data cloud');
    } finally {
      setIsSyncing(false);
    }
  }, [flushSyncQueue, refreshFromLocal, updateSettings]);

  const checkAuthAndSync = useCallback(async () => {
    try {
      const me = await fetchAuthMe();
      if (me.authenticated && me.userId) {
        const prevUserId = await getSessionUserId();
        if (prevUserId && prevUserId !== me.userId) {
          await clearPendingSyncMutations();
          await clearAllData();
          await refreshFromLocal();
        }
        await setSessionUserId(me.userId);
        await setSessionProfile({
          displayName: me.displayName,
          username: me.username,
        });
        await setLocalAuthUnlocked(true);
        setAuth({
          checked: true,
          authenticated: true,
          offlineUnlocked: false,
          method: me.method,
          userId: me.userId,
          username: me.username,
          displayName: me.displayName,
          role: me.role,
          subject: me.subject,
          configured: me.configured,
        });
        void syncWithCloud();
      } else {
        await setLocalAuthUnlocked(false);
        await setSessionProfile(null);
        setAuth({
          checked: true,
          authenticated: false,
          offlineUnlocked: false,
          configured: me.configured,
        });
      }
    } catch (err) {
      if (err instanceof ApiHttpError) {
        setAuth({
          checked: true,
          authenticated: false,
          offlineUnlocked: false,
          configured: true,
        });
        return;
      }
      // Network error (offline) — allow offline access only if previously authenticated
      const [unlocked, savedUserId, savedProfile] = await Promise.all([
        getLocalAuthUnlocked(),
        getSessionUserId(),
        getSessionProfile(),
      ]);
      setAuth({
        checked: true,
        authenticated: unlocked,
        offlineUnlocked: unlocked,
        userId: savedUserId ?? undefined,
        username: savedProfile?.username,
        displayName: savedProfile?.displayName,
        configured: true,
      });
    }
  }, [refreshFromLocal, syncWithCloud]);

  useEffect(() => {
    let cancelled = false;

    const bootstrap = async () => {
      const [, unlocked, savedUserId, savedProfile, hasNativeToken] = await Promise.all([
        refreshFromLocal(),
        getLocalAuthUnlocked(),
        getSessionUserId(),
        getSessionProfile(),
        hasStoredBearerToken(),
      ]);

      if (cancelled) return;

      // Instant local-first startup: unlock UI immediately from IndexedDB (~15 ms)
      // when previously authenticated, then verify & sync with Cloudflare in background.
      if (unlocked) {
        setAuth((prev) =>
          prev.checked
            ? prev
            : {
                checked: true,
                authenticated: true,
                offlineUnlocked: true,
                userId: savedUserId ?? undefined,
                username: savedProfile?.username,
                displayName: savedProfile?.displayName,
                configured: true,
              }
        );
      } else if (Capacitor.isNativePlatform() && !hasNativeToken) {
        // Fresh native iOS install with no stored Bearer token: show login immediately
        setAuth({
          checked: true,
          authenticated: false,
          offlineUnlocked: false,
          configured: true,
        });
        return;
      }

      void checkAuthAndSync();
    };

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [refreshFromLocal, checkAuthAndSync]);

  // Instant cross-tab local realtime sync via BroadcastChannel
  useEffect(() => {
    const channel = syncChannel;
    if (!channel) return;
    const handler = () => {
      void refreshFromLocal();
    };
    channel.addEventListener('message', handler);
    return () => channel.removeEventListener('message', handler);
  }, [refreshFromLocal]);

  // Online / offline listeners to auto-flush queued changes
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void checkAuthAndSync();
    };
    const onOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [checkAuthAndSync]);

  const queueMutation = useCallback(
    async (mutation: SyncMutation) => {
      await enqueueSyncMutation(mutation);
      await refreshPendingCount();
      if (authRef.current.authenticated && (typeof navigator === 'undefined' || navigator.onLine)) {
        void flushSyncQueue();
      }
    },
    [flushSyncQueue, refreshPendingCount]
  );

  const login = useCallback(
    async (username: string, password: string) => {
      const res = await loginWithPassword(username, password);
      const prevUserId = await getSessionUserId();
      if (prevUserId && prevUserId !== res.userId) {
        await clearPendingSyncMutations();
        await clearAllData();
        await refreshFromLocal();
      }
      await setSessionUserId(res.userId);
      await setSessionProfile({
        displayName: res.displayName,
        username: res.username,
      });
      await setLocalAuthUnlocked(true);
      setAuth({
        checked: true,
        authenticated: res.authenticated,
        offlineUnlocked: false,
        method: res.method,
        userId: res.userId,
        username: res.username,
        displayName: res.displayName,
        role: res.role,
        subject: res.subject,
        configured: true,
      });
      await syncWithCloud();
    },
    [refreshFromLocal, syncWithCloud]
  );

  const logout = useCallback(async () => {
    try {
      await logoutSession();
    } catch {
      // ignore if offline
    }
    await setLocalAuthUnlocked(false);
    await setSessionProfile(null);
    await saveActiveTrip(null);
    setInitialActiveTrip(null);
    setAuth({
      checked: true,
      authenticated: false,
      offlineUnlocked: false,
      configured: true,
    });
  }, []);

  const activeVehicle = useMemo(
    () => vehicles.find((v) => v.id === activeVehicleId) ?? vehicles[0],
    [vehicles, activeVehicleId]
  );

  const vehicleFuelLogs = useMemo(() => {
    if (!activeVehicle) return [];
    return fuelLogs.filter((f) => f.vehicleId === activeVehicle.id);
  }, [fuelLogs, activeVehicle]);

  const computedFuelLogs = useMemo(
    () => computeFuelLogs(vehicleFuelLogs),
    [vehicleFuelLogs]
  );

  const vehicleExpenses = useMemo(() => {
    if (!activeVehicle) return [];
    return [...expenses]
      .filter((e) => e.vehicleId === activeVehicle.id)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [expenses, activeVehicle]);

  const vehicleTrips = useMemo(() => {
    if (!activeVehicle) return [];
    return [...trips]
      .filter((t) => t.vehicleId === activeVehicle.id)
      .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
  }, [trips, activeVehicle]);

  const vehicleReminders = useMemo(() => {
    if (!activeVehicle) return [];
    return reminders.filter((r) => r.vehicleId === activeVehicle.id);
  }, [reminders, activeVehicle]);

  const stats = useMemo(
    () =>
      computeVehicleStats(
        activeVehicle,
        vehicleFuelLogs,
        vehicleExpenses,
        vehicleTrips
      ),
    [activeVehicle, vehicleFuelLogs, vehicleExpenses, vehicleTrips]
  );

  const selectVehicle = useCallback(
    async (id: string) => {
      setActiveVehicleIdState(id);
      await setActiveVehicleId(id);
      if (auth.authenticated && (typeof navigator === 'undefined' || navigator.onLine)) {
        void pushMetaValue('activeVehicleId', id).catch(() => {});
      }
    },
    [auth.authenticated]
  );

  const upsertVehicle = useCallback(
    async (vehicle: Vehicle) => {
      await saveVehicle(vehicle);
      setVehicles((prev) => {
        const idx = prev.findIndex((v) => v.id === vehicle.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = vehicle;
          return copy;
        }
        return [...prev, vehicle];
      });
      if (!activeVehicleId) {
        setActiveVehicleIdState(vehicle.id);
        await setActiveVehicleId(vehicle.id);
      }
      await queueMutation({
        id: `vehicles:${vehicle.id}`,
        entity: 'vehicles',
        action: 'upsert',
        payload: vehicle,
        queuedAt: Date.now(),
      });
    },
    [activeVehicleId, queueMutation]
  );

  const removeVehicle = useCallback(
    async (id: string) => {
      await deleteVehicle(id);
      setVehicles((prev) => {
        const next = prev.filter((v) => v.id !== id);
        if (activeVehicleId === id) {
          const fallback = next[0]?.id ?? null;
          setActiveVehicleIdState(fallback);
          if (fallback) void setActiveVehicleId(fallback);
        }
        return next;
      });
      setFuelLogs((prev) => prev.filter((f) => f.vehicleId !== id));
      setExpenses((prev) => prev.filter((e) => e.vehicleId !== id));
      setTrips((prev) => prev.filter((t) => t.vehicleId !== id));
      setReminders((prev) => prev.filter((r) => r.vehicleId !== id));
      await queueMutation({
        id: `vehicles:${id}`,
        entity: 'vehicles',
        action: 'delete',
        targetId: id,
        queuedAt: Date.now(),
      });
    },
    [activeVehicleId, queueMutation]
  );

  const upsertFuelLog = useCallback(
    async (log: FuelLog) => {
      await saveFuelLog(log);
      setFuelLogs((prev) => {
        const idx = prev.findIndex((l) => l.id === log.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = log;
          return copy;
        }
        return [log, ...prev];
      });
      await queueMutation({
        id: `fuelLogs:${log.id}`,
        entity: 'fuelLogs',
        action: 'upsert',
        payload: log,
        queuedAt: Date.now(),
      });
    },
    [queueMutation]
  );

  const removeFuelLog = useCallback(
    async (id: string) => {
      await deleteFuelLog(id);
      setFuelLogs((prev) => prev.filter((l) => l.id !== id));
      await queueMutation({
        id: `fuelLogs:${id}`,
        entity: 'fuelLogs',
        action: 'delete',
        targetId: id,
        queuedAt: Date.now(),
      });
    },
    [queueMutation]
  );

  const upsertExpense = useCallback(
    async (exp: ExpenseLog) => {
      await saveExpense(exp);
      setExpenses((prev) => {
        const idx = prev.findIndex((e) => e.id === exp.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = exp;
          return copy;
        }
        return [exp, ...prev];
      });
      await queueMutation({
        id: `expenses:${exp.id}`,
        entity: 'expenses',
        action: 'upsert',
        payload: exp,
        queuedAt: Date.now(),
      });
    },
    [queueMutation]
  );

  const removeExpense = useCallback(
    async (id: string) => {
      await deleteExpense(id);
      setExpenses((prev) => prev.filter((e) => e.id !== id));
      await queueMutation({
        id: `expenses:${id}`,
        entity: 'expenses',
        action: 'delete',
        targetId: id,
        queuedAt: Date.now(),
      });
    },
    [queueMutation]
  );

  const upsertTrip = useCallback(
    async (trip: TripRecord) => {
      await saveTrip(trip);
      setTrips((prev) => {
        const idx = prev.findIndex((t) => t.id === trip.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = trip;
          return copy;
        }
        return [trip, ...prev];
      });
      await queueMutation({
        id: `trips:${trip.id}`,
        entity: 'trips',
        action: 'upsert',
        payload: trip,
        queuedAt: Date.now(),
      });
    },
    [queueMutation]
  );

  const removeTrip = useCallback(
    async (id: string) => {
      await deleteTrip(id);
      setTrips((prev) => prev.filter((t) => t.id !== id));
      await queueMutation({
        id: `trips:${id}`,
        entity: 'trips',
        action: 'delete',
        targetId: id,
        queuedAt: Date.now(),
      });
    },
    [queueMutation]
  );

  const upsertReminder = useCallback(
    async (rem: Reminder) => {
      await saveReminder(rem);
      setReminders((prev) => {
        const idx = prev.findIndex((r) => r.id === rem.id);
        if (idx >= 0) {
          const copy = [...prev];
          copy[idx] = rem;
          return copy;
        }
        return [rem, ...prev];
      });
      await queueMutation({
        id: `reminders:${rem.id}`,
        entity: 'reminders',
        action: 'upsert',
        payload: rem,
        queuedAt: Date.now(),
      });
    },
    [queueMutation]
  );

  const removeReminder = useCallback(
    async (id: string) => {
      await deleteReminder(id);
      setReminders((prev) => prev.filter((r) => r.id !== id));
      await queueMutation({
        id: `reminders:${id}`,
        entity: 'reminders',
        action: 'delete',
        targetId: id,
        queuedAt: Date.now(),
      });
    },
    [queueMutation]
  );

  const persistActiveTrip = useCallback(
    async (trip: ActiveTripState | null) => {
      setInitialActiveTrip(trip);
      if (trip === null) {
        await setPendingClearActiveTrip(true);
        await saveActiveTrip(null);
        if (auth.authenticated && (typeof navigator === 'undefined' || navigator.onLine)) {
          lastLiveSyncAtRef.current = Date.now();
          void pushMetaValue('activeTrip', null)
            .then(() => setPendingClearActiveTrip(false))
            .catch(() => {
              // Keep pendingClearActiveTrip true so next online sync clears cloud activeTrip
            });
        }
        return;
      }

      await setPendingClearActiveTrip(false);
      await saveActiveTrip(trip);
      const now = Date.now();
      if (
        auth.authenticated &&
        (typeof navigator === 'undefined' || navigator.onLine) &&
        now - lastLiveSyncAtRef.current > TRACKING_CONFIG.cloudActiveTripSyncIntervalMs
      ) {
        lastLiveSyncAtRef.current = now;
        const trimmed = {
          ...trip,
          points: trip.points.slice(-120),
          rawPoints: trip.rawPoints?.slice(-120),
        };
        void pushMetaValue('activeTrip', trimmed).catch(() => {});
      }
    },
    [auth.authenticated]
  );

  const importSnapshot = useCallback(
    async (data: {
      vehicles: Vehicle[];
      fuelLogs: FuelLog[];
      expenses: ExpenseLog[];
      trips: TripRecord[];
      reminders: Reminder[];
    }) => {
      await clearPendingSyncMutations();
      await replaceAllData(data);
      await refreshFromLocal();
      if (auth.authenticated && (typeof navigator === 'undefined' || navigator.onLine)) {
        await replaceAllCloudData(data);
      }
    },
    [auth.authenticated, refreshFromLocal]
  );

  const loadSampleData = useCallback(async () => {
    await clearPendingSyncMutations();
    await resetToSampleData();
    const snap = await refreshFromLocal();
    if (auth.authenticated && (typeof navigator === 'undefined' || navigator.onLine)) {
      await replaceAllCloudData({
        vehicles: snap.vehicles,
        fuelLogs: snap.fuelLogs,
        expenses: snap.expenses,
        trips: snap.trips,
        reminders: snap.reminders,
      });
    }
  }, [auth.authenticated, refreshFromLocal]);

  const wipeLogsOnly = useCallback(async () => {
    await clearPendingSyncMutations();
    await setPendingClearActiveTrip(false);
    await clearLogsOnly();
    setInitialActiveTrip(null);
    await refreshFromLocal();
    if (auth.authenticated && (typeof navigator === 'undefined' || navigator.onLine)) {
      await clearLogsCloudData();
    }
  }, [auth.authenticated, refreshFromLocal]);

  const wipeAllData = useCallback(async () => {
    await clearPendingSyncMutations();
    await setPendingClearActiveTrip(false);
    await clearAllData();
    setInitialActiveTrip(null);
    await refreshFromLocal();
    if (auth.authenticated && (typeof navigator === 'undefined' || navigator.onLine)) {
      await clearAllCloudData();
    }
  }, [auth.authenticated, refreshFromLocal]);

  return {
    loading,
    auth,
    isOnline,
    isSyncing,
    pendingSyncCount,
    cloudError,
    vehicles,
    activeVehicle,
    fuelLogs,
    vehicleFuelLogs,
    computedFuelLogs,
    expenses,
    vehicleExpenses,
    trips,
    vehicleTrips,
    reminders,
    vehicleReminders,
    stats,
    initialActiveTrip,
    settings,
    login,
    logout,
    syncNow: syncWithCloud,
    selectVehicle,
    upsertVehicle,
    removeVehicle,
    upsertFuelLog,
    removeFuelLog,
    upsertExpense,
    removeExpense,
    upsertTrip,
    removeTrip,
    upsertReminder,
    removeReminder,
    persistActiveTrip,
    updateSettings,
    importSnapshot,
    loadSampleData,
    wipeLogsOnly,
    wipeAllData,
  };
}
