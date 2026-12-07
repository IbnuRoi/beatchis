import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ActiveTripState,
  FuelLog,
  GeoPoint,
  TripCategory,
  TripRecord,
  VehicleType,
} from '../types/models';
import {
  buildTripTelemetry,
  encodeGeoPoints,
  estimateTripFuelAndCost,
  haversineKm,
} from '../utils/calculations';
import { formatCoordFallback, reverseGeocodeStreet } from '../utils/geocoding';
import { addDismissedActiveTripId, getDB } from '../utils/db';
import {
  checkLocationPermissionStatus,
  getCurrentPositionSample,
  isNativeApp,
  openLocationSettings,
  startLocationWatcher,
  type LocationPermissionReport,
  type LocationSample,
  type WatchHandle,
} from '../utils/locationProvider';
import { TRACKING_CONFIG } from '../tracking/config';
import {
  computeFilteredDistanceKm,
  computeFilteredSegmentSpeedKmh,
  createInitialFilterState,
  evaluateAndFilterPoint,
  type TrackingFilterState,
} from '../tracking/filter';
import { resolveRoadRouteAndDistance, type RoadRouteResult } from '../utils/roadRouting';
import {
  clearTripNotification,
  ensureTripNotificationPermission,
  subscribeTripNotificationActions,
  syncTripNotification,
} from '../utils/tripNotification';

export type TripScreenMode = 'allow-off' | 'oled-pocket' | 'keep-awake';

interface UseGeoTripOptions {
  activeVehicleId: string | null;
  vehicleType?: VehicleType;
  avgKmPerLiter: number | null;
  lastPricePerLiter: number | null;
  initialActiveTrip: ActiveTripState | null;
  onPersistActiveTrip: (trip: ActiveTripState | null) => Promise<void>;
  onCompleteTrip: (trip: TripRecord) => Promise<void>;
  onNotificationFinish?: () => void;
  onNotificationOpenTrip?: () => void;
}

export function useGeoTrip({
  activeVehicleId,
  vehicleType,
  avgKmPerLiter,
  lastPricePerLiter,
  initialActiveTrip,
  onPersistActiveTrip,
  onCompleteTrip,
  onNotificationFinish,
  onNotificationOpenTrip,
}: UseGeoTripOptions) {
  const [activeTrip, setActiveTrip] = useState<ActiveTripState | null>(
    initialActiveTrip
  );
  const [elapsedSec, setElapsedSec] = useState(0);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [permissionReport, setPermissionReport] = useState<LocationPermissionReport | null>(null);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [screenMode, setScreenModeState] = useState<TripScreenMode>('allow-off');
  const [watchRestartSeq, setWatchRestartSeq] = useState(0);

  const watchHandleRef = useRef<WatchHandle | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const lastPersistMsRef = useRef<number>(0);
  const velocityAnchorRef = useRef<{ lat: number; lng: number; timestamp: number } | null>(null);
  const lastMovedAtRef = useRef<number>(0);
  const lastNotifiedAtRef = useRef<number>(0);
  const lastNotifiedStatusRef = useRef<string | null>(null);
  const lastLiveMatchAtRef = useRef<number>(0);
  const inFlightRoadPreviewRef = useRef<{
    tripId: string;
    promise: Promise<RoadRouteResult>;
  } | null>(null);
  const resolvedRoadPreviewRef = useRef<{
    tripId: string;
    result: RoadRouteResult;
  } | null>(null);
  const gpsAccuracyRef = useRef<number | null>(null);
  gpsAccuracyRef.current = gpsAccuracy;

  const refreshPermissionStatus = useCallback(async () => {
    const report = await checkLocationPermissionStatus(gpsAccuracyRef.current);
    setPermissionReport(report);
    return report;
  }, []);

  const openAppLocationSettings = useCallback(async () => {
    return openLocationSettings();
  }, []);

  useEffect(() => {
    void refreshPermissionStatus();
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void refreshPermissionStatus();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [refreshPermissionStatus]);
  const lastHydratedTripIdRef = useRef<string | null>(initialActiveTrip?.id ?? null);
  const dismissedTripIdsRef = useRef<Set<string>>(new Set());
  const filterStateRef = useRef<TrackingFilterState>(
    createInitialFilterState(initialActiveTrip?.points)
  );
  const avgKmPerLiterRef = useRef(avgKmPerLiter);
  avgKmPerLiterRef.current = avgKmPerLiter;
  const lastPricePerLiterRef = useRef(lastPricePerLiter);
  lastPricePerLiterRef.current = lastPricePerLiter;
  const vehicleTypeRef = useRef(vehicleType);
  vehicleTypeRef.current = vehicleType;
  const activeTripRef = useRef<ActiveTripState | null>(activeTrip);
  activeTripRef.current = activeTrip;

  const pushTripNotification = useCallback((trip: ActiveTripState, silentUpdate: boolean) => {
    const now =
      trip.status === 'paused' && trip.lastPauseStartedAt ? trip.lastPauseStartedAt : Date.now();
    const currentElapsed = Math.floor(
      Math.max(0, now - trip.startedAt - trip.pausedAccumulatedMs) / 1000
    );
    const { estimatedFuelLiters: liters, estimatedCost } = estimateTripFuelAndCost({
      distanceKm: trip.distanceKm,
      avgKmPerLiter: avgKmPerLiterRef.current,
      lastPricePerLiter: lastPricePerLiterRef.current,
      vehicleType: vehicleTypeRef.current,
    });

    lastNotifiedAtRef.current = Date.now();
    lastNotifiedStatusRef.current = trip.status;

    void syncTripNotification({
      trip,
      elapsedSec: currentElapsed,
      estFuelLiters: liters,
      estCost: estimatedCost,
      silentUpdate,
    });
  }, []);

  // Hydrate initial/remote activeTrip once per ID without ever resurrecting dismissed trips
  useEffect(() => {
    if (!initialActiveTrip) {
      if (
        lastHydratedTripIdRef.current !== null &&
        activeTripRef.current?.id === lastHydratedTripIdRef.current
      ) {
        filterStateRef.current = createInitialFilterState();
        setActiveTrip(null);
      }
      lastHydratedTripIdRef.current = null;
      return;
    }
    if (
      dismissedTripIdsRef.current.has(initialActiveTrip.id) ||
      lastHydratedTripIdRef.current === initialActiveTrip.id
    ) {
      return;
    }
    lastHydratedTripIdRef.current = initialActiveTrip.id;
    filterStateRef.current = createInitialFilterState(initialActiveTrip.points);
    const recoveredLast = initialActiveTrip.points[initialActiveTrip.points.length - 1];
    if (recoveredLast) {
      velocityAnchorRef.current = {
        lat: recoveredLast.lat,
        lng: recoveredLast.lng,
        timestamp: recoveredLast.timestamp,
      };
      lastMovedAtRef.current = recoveredLast.timestamp;
    }
    const normalizedDistanceKm =
      initialActiveTrip.points.length >= 2
        ? computeFilteredDistanceKm(initialActiveTrip.points)
        : initialActiveTrip.distanceKm;
    setActiveTrip((prev) =>
      prev ?? {
        ...initialActiveTrip,
        distanceKm: normalizedDistanceKm,
      }
    );
  }, [initialActiveTrip]);

  const acquireWakeLock = useCallback(async () => {
    try {
      if ('wakeLock' in navigator && !wakeLockRef.current) {
        const sentinel = await navigator.wakeLock.request('screen');
        wakeLockRef.current = sentinel;
        setWakeLockActive(true);
        sentinel.addEventListener('release', () => {
          wakeLockRef.current = null;
          setWakeLockActive(false);
        });
      }
    } catch {
      setWakeLockActive(false);
    }
  }, []);

  const releaseWakeLock = useCallback(async () => {
    try {
      if (wakeLockRef.current) {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
        setWakeLockActive(false);
      }
    } catch {
      // Ignore
    }
  }, []);

  const setScreenMode = useCallback(
    async (mode: TripScreenMode) => {
      setScreenModeState(mode);
      if (mode === 'allow-off') {
        await releaseWakeLock();
      } else if (activeTripRef.current?.status === 'recording') {
        await acquireWakeLock();
      }
    },
    [acquireWakeLock, releaseWakeLock]
  );

  const appendPositionSample = useCallback(
    (sample: LocationSample, forcePersist = false) => {
      const { latitude, longitude, accuracy, speed, altitude } = sample;
      setGpsAccuracy(Math.round(accuracy));
      if (accuracy > TRACKING_CONFIG.maxAccuracyMeters) {
        setGpsError(
          `Akurasi GPS ±${Math.round(accuracy)}m (ambang filter ≤${TRACKING_CONFIG.maxAccuracyMeters}m). Titik berakurasi rendah disaring.`
        );
      } else {
        setGpsError(null);
      }

      const rawNow = Date.now();
      const now = sample.timestamp && Number.isFinite(sample.timestamp) ? sample.timestamp : rawNow;

      // Reject stale cached OS fixes (> maxLiveSampleAgeMs old) so random old locations never pollute live routes
      if (rawNow - now > TRACKING_CONFIG.maxLiveSampleAgeMs) {
        return;
      }

      setActiveTrip((prev) => {
        if (!prev || prev.status !== 'recording') return prev;
        const pts = prev.points;
        const lastFiltered = pts[pts.length - 1];

        const rawPoint: GeoPoint = {
          lat: latitude,
          lng: longitude,
          timestamp: now,
          speed: speed !== null && Number.isFinite(speed) && speed >= 0 ? speed : null,
          altitude,
          accuracy,
        };
        const nextRawPoints = [...(prev.rawPoints ?? prev.points), rawPoint];

        const evalResult = evaluateAndFilterPoint(filterStateRef.current, rawPoint);
        filterStateRef.current = evalResult.nextState;

        if (!evalResult.accepted || !evalResult.filteredPoint) {
          const stoppedSpeed = evalResult.reason === 'stationary_noise' ? 0 : prev.currentSpeedKmh;
          const updatedRejected: ActiveTripState = {
            ...prev,
            rawPoints: nextRawPoints,
            filterStats: evalResult.nextState.stats,
            currentSpeedKmh: stoppedSpeed,
            updatedAt: now,
          };
          if (
            TRACKING_CONFIG.persistEverySample ||
            forcePersist ||
            now - lastPersistMsRef.current > 4000
          ) {
            lastPersistMsRef.current = now;
            void onPersistActiveTrip(updatedRejected);
          }
          return updatedRejected;
        }

        const filteredPt = evalResult.filteredPoint;
        // Hitung kecepatan murni dari jalur terfilter (bukan kecepatan mentah)
        let computedSpeedKmh = 0;
        if (lastFiltered) {
          const segKmh = computeFilteredSegmentSpeedKmh(lastFiltered, filteredPt);
          computedSpeedKmh =
            prev.currentSpeedKmh > 1 && segKmh > 0
              ? Math.min(180, 0.65 * segKmh + 0.35 * prev.currentSpeedKmh)
              : segKmh;
          if (computedSpeedKmh >= 1.5) {
            lastMovedAtRef.current = now;
            velocityAnchorRef.current = {
              lat: filteredPt.lat,
              lng: filteredPt.lng,
              timestamp: filteredPt.timestamp,
            };
          }
        }

        const roundedSpeed = Number(computedSpeedKmh.toFixed(1));
        const storedFilteredPt: GeoPoint = {
          ...filteredPt,
          speed: roundedSpeed / 3.6,
        };

        const nextFilteredPoints = [...pts, storedFilteredPt];
        // Hitung jarak total murni dari jalur terfilter
        const nextDistanceKm = computeFilteredDistanceKm(nextFilteredPoints);

        const updated: ActiveTripState = {
          ...prev,
          distanceKm: nextDistanceKm,
          currentSpeedKmh: roundedSpeed,
          maxSpeedKmh: Math.max(prev.maxSpeedKmh, roundedSpeed),
          points: nextFilteredPoints,
          rawPoints: nextRawPoints,
          filterStats: evalResult.nextState.stats,
          updatedAt: now,
        };

        if (
          TRACKING_CONFIG.persistEverySample ||
          forcePersist ||
          now - lastPersistMsRef.current > 4000
        ) {
          lastPersistMsRef.current = now;
          void onPersistActiveTrip(updated);
        }

        // Throttled live map-matching every N filtered points & >= liveMatchMinIntervalMs (never per point)
        if (
          updated.points.length >= TRACKING_CONFIG.liveMatchEveryNPoints &&
          updated.points.length % TRACKING_CONFIG.liveMatchEveryNPoints === 0 &&
          now - lastLiveMatchAtRef.current >= TRACKING_CONFIG.liveMatchMinIntervalMs
        ) {
          lastLiveMatchAtRef.current = now;
          const snapshotPoints = updated.points;
          const snapshotTripId = updated.id;
          void resolveRoadRouteAndDistance(snapshotPoints, TRACKING_CONFIG.mapMatchTimeoutMs).then(
            (res) => {
              if (!res.snappedToRoad || !res.encodedPolyline) return;
              setActiveTrip((curr) => {
                if (!curr || curr.id !== snapshotTripId || curr.status !== 'recording') {
                  return curr;
                }
                return {
                  ...curr,
                  liveSnappedPolyline: res.encodedPolyline,
                };
              });
            }
          );
        }

        return updated;
      });
    },
    [onPersistActiveTrip]
  );

  // Save checkpoint before screen off / backgrounding and recapture GPS immediately upon waking
  useEffect(() => {
    const flushCheckpoint = () => {
      const current = activeTripRef.current;
      if (current) {
        lastPersistMsRef.current = Date.now();
        void onPersistActiveTrip(current);
      }
    };

    const handleWake = () => {
      const current = activeTripRef.current;
      if (!current || current.status !== 'recording') return;

      if (screenMode !== 'allow-off') {
        void acquireWakeLock();
      }

      if (!isNativeApp()) {
        void getCurrentPositionSample(TRACKING_CONFIG.positionTimeoutMs).then((sample) => {
          if (sample) appendPositionSample(sample, true);
        });
        setWatchRestartSeq((s) => s + 1);
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushCheckpoint();
      } else if (document.visibilityState === 'visible') {
        handleWake();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', flushCheckpoint);
    window.addEventListener('pageshow', handleWake);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', flushCheckpoint);
      window.removeEventListener('pageshow', handleWake);
    };
  }, [screenMode, acquireWakeLock, appendPositionSample, onPersistActiveTrip]);

  // Update elapsed duration ticker & zero out stale speedometer when stationary
  useEffect(() => {
    if (!activeTrip) {
      setElapsedSec(0);
      return;
    }

    const computeElapsed = () => {
      const now =
        activeTrip.status === 'paused' && activeTrip.lastPauseStartedAt
          ? activeTrip.lastPauseStartedAt
          : Date.now();
      const ms = Math.max(
        0,
        now - activeTrip.startedAt - activeTrip.pausedAccumulatedMs
      );
      setElapsedSec(Math.floor(ms / 1000));

      if (
        activeTrip.status === 'recording' &&
        activeTrip.currentSpeedKmh > 0 &&
        lastMovedAtRef.current > 0 &&
        Date.now() - lastMovedAtRef.current >= 6000
      ) {
        setActiveTrip((prev) =>
          prev && prev.status === 'recording' && prev.currentSpeedKmh > 0
            ? { ...prev, currentSpeedKmh: 0 }
            : prev
        );
      }
    };

    computeElapsed();
    if (activeTrip.status !== 'recording') return;

    let timer: number | undefined;
    const syncTimer = () => {
      if (timer !== undefined) {
        window.clearInterval(timer);
        timer = undefined;
      }
      if (document.visibilityState === 'visible') {
        computeElapsed();
        timer = window.setInterval(computeElapsed, 1000);
      }
    };

    syncTimer();
    document.addEventListener('visibilitychange', syncTimer);
    return () => {
      if (timer !== undefined) window.clearInterval(timer);
      document.removeEventListener('visibilitychange', syncTimer);
    };
  }, [activeTrip]);

  // Geolocation watcher (Capacitor Background Geolocation on iOS native, Web Geolocation on PWA)
  useEffect(() => {
    if (!activeTrip || activeTrip.status !== 'recording') {
      if (watchHandleRef.current) {
        void watchHandleRef.current.stop();
        watchHandleRef.current = null;
      }
      return;
    }

    let cancelled = false;
    setGpsError(null);

    void startLocationWatcher(
      {
        maximumAgeMs: TRACKING_CONFIG.maximumAgeMs,
        distanceFilterMeters: TRACKING_CONFIG.distanceFilterMeters,
        timeoutMs: TRACKING_CONFIG.positionTimeoutMs,
      },
      (sample) => {
        if (!cancelled) appendPositionSample(sample, false);
      },
      (message) => {
        if (!cancelled) setGpsError(message);
      }
    ).then((handle) => {
      if (cancelled) {
        void handle.stop();
      } else {
        watchHandleRef.current = handle;
        void refreshPermissionStatus();
      }
    });

    return () => {
      cancelled = true;
      if (watchHandleRef.current) {
        void watchHandleRef.current.stop();
        watchHandleRef.current = null;
      }
    };
  }, [
    activeTrip?.status,
    activeTrip?.id,
    watchRestartSeq,
    appendPositionSample,
  ]);

  const startTrip = useCallback(
    async (
      title: string,
      category: TripCategory,
      initialPosition?: { lat: number; lng: number; address?: string; accuracy?: number }
    ) => {
      if (!activeVehicleId) return;
      const now = Date.now();
      let nextFilterState = createInitialFilterState();
      const initialPoints: GeoPoint[] = [];
      const initialRawPoints: GeoPoint[] = [];
      if (initialPosition) {
        const seedAccuracy =
          typeof initialPosition.accuracy === 'number' &&
          Number.isFinite(initialPosition.accuracy) &&
          initialPosition.accuracy > 0
            ? initialPosition.accuracy
            : TRACKING_CONFIG.maxAccuracyMeters;
        const seedRaw: GeoPoint = {
          lat: initialPosition.lat,
          lng: initialPosition.lng,
          timestamp: now,
          accuracy: seedAccuracy,
        };
        initialRawPoints.push(seedRaw);
        const evalSeed = evaluateAndFilterPoint(nextFilterState, seedRaw);
        nextFilterState = evalSeed.nextState;
        if (evalSeed.accepted && evalSeed.filteredPoint) {
          initialPoints.push(evalSeed.filteredPoint);
        }
      }
      filterStateRef.current = nextFilterState;

      const newTrip: ActiveTripState = {
        id: `trip-${now}`,
        vehicleId: activeVehicleId,
        title: title.trim() || 'Perjalanan Baru',
        category,
        status: 'recording',
        startedAt: now,
        pausedAccumulatedMs: 0,
        distanceKm: 0,
        currentSpeedKmh: 0,
        maxSpeedKmh: 0,
        startAddress: initialPosition?.address,
        points: initialPoints,
        rawPoints: initialRawPoints,
        filterStats: nextFilterState.stats,
        updatedAt: now,
      };
      velocityAnchorRef.current = initialPosition
        ? { lat: initialPosition.lat, lng: initialPosition.lng, timestamp: now }
        : null;
      lastMovedAtRef.current = now;
      lastHydratedTripIdRef.current = newTrip.id;
      setActiveTrip(newTrip);
      if (screenMode !== 'allow-off') {
        await acquireWakeLock();
      } else {
        await releaseWakeLock();
      }
      await onPersistActiveTrip(newTrip);

      // Request notification permission & show initial Lock Screen trip card on native iOS
      void ensureTripNotificationPermission().then((granted) => {
        if (!granted) return;
        const latest = activeTripRef.current;
        if (!latest || latest.id !== newTrip.id) return;
        pushTripNotification(latest, false);
      });

      if (initialPosition) {
        if (!initialPosition.address) {
          void reverseGeocodeStreet(initialPosition.lat, initialPosition.lng).then((addr) => {
            setActiveTrip((prev) => {
              if (!prev || prev.id !== newTrip.id || prev.startAddress) return prev;
              const updated = { ...prev, startAddress: addr, updatedAt: Date.now() };
              void onPersistActiveTrip(updated);
              return updated;
            });
          });
        }
        return;
      }

      // Auto-grab immediate initial position & street name (works on both native iOS & PWA)
      void getCurrentPositionSample(TRACKING_CONFIG.positionTimeoutMs).then((sample) => {
        if (!sample) return;
        const p: GeoPoint = {
          lat: sample.latitude,
          lng: sample.longitude,
          timestamp: sample.timestamp || Date.now(),
          speed: sample.speed,
          altitude: sample.altitude,
          accuracy: sample.accuracy,
        };
        setGpsAccuracy(Math.round(sample.accuracy));
        if (!velocityAnchorRef.current) {
          velocityAnchorRef.current = { lat: p.lat, lng: p.lng, timestamp: p.timestamp };
        }
        setActiveTrip((prev) => {
          if (!prev || prev.id !== newTrip.id || prev.points.length > 0) {
            return prev;
          }
          const evalSeed = evaluateAndFilterPoint(filterStateRef.current, p);
          filterStateRef.current = evalSeed.nextState;
          const nextRaw = [...(prev.rawPoints ?? []), p];
          const nextFiltered =
            evalSeed.accepted && evalSeed.filteredPoint ? [evalSeed.filteredPoint] : prev.points;
          const withStart: ActiveTripState = {
            ...prev,
            points: nextFiltered,
            rawPoints: nextRaw,
            filterStats: evalSeed.nextState.stats,
            updatedAt: Date.now(),
          };
          void onPersistActiveTrip(withStart);
          return withStart;
        });
        void reverseGeocodeStreet(p.lat, p.lng).then((addr) => {
          setActiveTrip((prev) => {
            if (!prev || prev.id !== newTrip.id || prev.startAddress) return prev;
            const updated = { ...prev, startAddress: addr, updatedAt: Date.now() };
            void onPersistActiveTrip(updated);
            return updated;
          });
        });
      });
    },
    [activeVehicleId, screenMode, acquireWakeLock, releaseWakeLock, onPersistActiveTrip, pushTripNotification]
  );

  const pauseTrip = useCallback(async () => {
    await releaseWakeLock();
    setActiveTrip((prev) => {
      if (!prev || prev.status !== 'recording') return prev;
      const now = Date.now();
      const updated: ActiveTripState = {
        ...prev,
        status: 'paused',
        lastPauseStartedAt: now,
        currentSpeedKmh: 0,
        updatedAt: now,
      };
      void onPersistActiveTrip(updated);
      pushTripNotification(updated, false);
      return updated;
    });
  }, [releaseWakeLock, onPersistActiveTrip, pushTripNotification]);

  const resumeTrip = useCallback(async () => {
    if (screenMode !== 'allow-off') {
      await acquireWakeLock();
    }
    setActiveTrip((prev) => {
      if (!prev || prev.status !== 'paused') return prev;
      const now = Date.now();
      const extraPause = prev.lastPauseStartedAt
        ? now - prev.lastPauseStartedAt
        : 0;
      const updated: ActiveTripState = {
        ...prev,
        status: 'recording',
        pausedAccumulatedMs: prev.pausedAccumulatedMs + extraPause,
        lastPauseStartedAt: undefined,
        updatedAt: now,
      };
      void onPersistActiveTrip(updated);
      pushTripNotification(updated, false);
      return updated;
    });
  }, [screenMode, acquireWakeLock, onPersistActiveTrip, pushTripNotification]);

  const previewRoadRoute = useCallback(async () => {
    const current = activeTripRef.current;
    if (!current) return null;
    if (resolvedRoadPreviewRef.current?.tripId === current.id) {
      return resolvedRoadPreviewRef.current.result;
    }
    if (inFlightRoadPreviewRef.current?.tripId === current.id) {
      return inFlightRoadPreviewRef.current.promise;
    }
    const tripId = current.id;
    const promise = resolveRoadRouteAndDistance(
      current.points,
      TRACKING_CONFIG.mapMatchTimeoutMs
    )
      .then((res) => {
        resolvedRoadPreviewRef.current = { tripId, result: res };
        return res;
      })
      .finally(() => {
        if (inFlightRoadPreviewRef.current?.tripId === tripId) {
          inFlightRoadPreviewRef.current = null;
        }
      });
    inFlightRoadPreviewRef.current = { tripId, promise };
    return promise;
  }, []);

  const stopAndSaveTrip = useCallback(
    async (
      overrideTitle?: string,
      notes?: string,
      overrideDistanceKm?: number,
      preResolvedRoad?: { distanceKm: number; encodedPolyline: string; snappedToRoad: boolean } | null
    ) => {
      const current = activeTripRef.current ?? activeTrip;
      if (!current) return;

      // Stop GPS watcher & wake lock immediately without blocking local persistence
      const activeWatch = watchHandleRef.current;
      watchHandleRef.current = null;
      if (activeWatch) {
        void activeWatch.stop().catch(() => {});
      }
      void releaseWakeLock();

      const now = Date.now();
      const extraPause =
        current.status === 'paused' && current.lastPauseStartedAt
          ? now - current.lastPauseStartedAt
          : 0;
      const totalMs = Math.max(
        1000,
        now - current.startedAt - current.pausedAccumulatedMs - extraPause
      );
      const durationSec = Math.round(totalMs / 1000);

      const cachedRoad =
        preResolvedRoad ??
        (resolvedRoadPreviewRef.current?.tripId === current.id
          ? resolvedRoadPreviewRef.current.result
          : null);
      const pendingRoadPromise =
        !cachedRoad && current.points.length >= 2
          ? inFlightRoadPreviewRef.current?.tripId === current.id
            ? inFlightRoadPreviewRef.current.promise
            : resolveRoadRouteAndDistance(current.points, TRACKING_CONFIG.mapMatchTimeoutMs)
          : null;

      const filteredFallbackDistKm = computeFilteredDistanceKm(current.points);
      const roadOrChordDist =
        cachedRoad && cachedRoad.snappedToRoad && cachedRoad.distanceKm > 0
          ? cachedRoad.distanceKm
          : filteredFallbackDistKm;

      const hasManualDistance =
        typeof overrideDistanceKm === 'number' &&
        Number.isFinite(overrideDistanceKm) &&
        overrideDistanceKm >= 0;

      const distanceKm = hasManualDistance
        ? Number(overrideDistanceKm.toFixed(2))
        : Number(roadOrChordDist.toFixed(2));
      const avgSpeedKmh =
        durationSec > 0 ? Number(((distanceKm / durationSec) * 3600).toFixed(1)) : 0;

      const { estimatedFuelLiters, estimatedCost } = estimateTripFuelAndCost({
        distanceKm,
        avgKmPerLiter,
        lastPricePerLiter,
        vehicleType,
      });

      const first = current.points[0];
      const last = current.points[current.points.length - 1];
      const startLat = first?.lat ?? -6.2088;
      const startLng = first?.lng ?? 106.8456;
      const endLat = last?.lat ?? startLat;
      const endLng = last?.lng ?? startLng;

      const initialStartAddr = current.startAddress || formatCoordFallback(startLat, startLng);
      const initialEndAddr = last ? formatCoordFallback(endLat, endLng) : initialStartAddr;

      const telemetry = buildTripTelemetry(current.points, current.startedAt, distanceKm);
      const filteredPolyline = encodeGeoPoints(current.points);
      const rawPolyline = encodeGeoPoints(current.rawPoints ?? current.points);
      const initialSnappedPolyline =
        cachedRoad?.snappedToRoad && cachedRoad.encodedPolyline
          ? cachedRoad.encodedPolyline
          : current.liveSnappedPolyline || undefined;
      const finalEncodedPolyline = initialSnappedPolyline || filteredPolyline;

      const maxPts = TRACKING_CONFIG.maxTripStoredGeoPoints;
      const storedRawPoints = (current.rawPoints ?? current.points).slice(-maxPts);
      const storedFilteredPoints = current.points.slice(-maxPts);

      const record: TripRecord = {
        id: current.id,
        vehicleId: current.vehicleId,
        title: (overrideTitle ?? current.title).trim() || 'Perjalanan GPS',
        category: current.category,
        startedAt: new Date(current.startedAt).toISOString(),
        endedAt: new Date(now).toISOString(),
        durationSec,
        distanceKm,
        avgSpeedKmh,
        maxSpeedKmh: Number(current.maxSpeedKmh.toFixed(1)),
        estimatedFuelLiters,
        estimatedCost,
        encodedPolyline: finalEncodedPolyline,
        rawPolyline: rawPolyline || undefined,
        filteredPolyline: filteredPolyline || undefined,
        snappedPolyline: initialSnappedPolyline,
        snappedToRoad: Boolean(
          cachedRoad?.snappedToRoad || current.liveSnappedPolyline
        ),
        rawPoints: storedRawPoints.length > 0 ? storedRawPoints : undefined,
        filteredPoints: storedFilteredPoints.length > 0 ? storedFilteredPoints : undefined,
        filterStats: current.filterStats,
        startLat,
        startLng,
        endLat,
        endLng,
        startAddress: initialStartAddr,
        endAddress: initialEndAddr,
        telemetry: telemetry.length >= 2 ? telemetry : undefined,
        notes: notes?.trim() || undefined,
        createdAt: new Date(now).toISOString(),
        updatedAt: new Date(now).toISOString(),
      };

      dismissedTripIdsRef.current.add(current.id);
      lastHydratedTripIdRef.current = null;
      filterStateRef.current = createInitialFilterState();
      inFlightRoadPreviewRef.current = null;
      resolvedRoadPreviewRef.current = null;
      setActiveTrip(null);
      lastNotifiedStatusRef.current = null;
      void clearTripNotification();

      // Persist finished trip FIRST so it is never lost even if activeTrip cleanup fails
      await addDismissedActiveTripId(current.id);
      await onCompleteTrip(record);
      await onPersistActiveTrip(null);

      // Enrich snapped road route & street addresses in the background without blocking save
      const needsStartGeocode = !current.startAddress && Boolean(first);
      const needsEndGeocode = Boolean(last);
      if (pendingRoadPromise || needsStartGeocode || needsEndGeocode) {
        void Promise.all([
          pendingRoadPromise ? pendingRoadPromise.catch(() => null) : Promise.resolve(null),
          needsStartGeocode
            ? reverseGeocodeStreet(startLat, startLng, 3000).catch(() => initialStartAddr)
            : Promise.resolve(initialStartAddr),
          needsEndGeocode
            ? reverseGeocodeStreet(endLat, endLng, 3000).catch(() => initialEndAddr)
            : Promise.resolve(initialEndAddr),
        ]).then(async ([resolvedRoad, startAddr, endAddr]) => {
          const nextSnapped =
            resolvedRoad?.snappedToRoad && resolvedRoad.encodedPolyline
              ? resolvedRoad.encodedPolyline
              : record.snappedPolyline;
          const nextDistanceKm =
            !hasManualDistance && resolvedRoad?.snappedToRoad && resolvedRoad.distanceKm > 0
              ? Number(resolvedRoad.distanceKm.toFixed(2))
              : record.distanceKm;

          const changed =
            nextSnapped !== record.snappedPolyline ||
            nextDistanceKm !== record.distanceKm ||
            startAddr !== record.startAddress ||
            endAddr !== record.endAddress;
          if (!changed) return;

          const nextAvgSpeed =
            durationSec > 0 ? Number(((nextDistanceKm / durationSec) * 3600).toFixed(1)) : 0;
          const {
            estimatedFuelLiters: nextFuelLiters,
            estimatedCost: nextCost,
          } = estimateTripFuelAndCost({
            distanceKm: nextDistanceKm,
            avgKmPerLiter,
            lastPricePerLiter,
            vehicleType,
          });

          const latestStored = await (await getDB()).get('trips', record.id).catch(() => undefined);
          if (!latestStored) return;

          await onCompleteTrip({
            ...latestStored,
            distanceKm: hasManualDistance ? latestStored.distanceKm : nextDistanceKm,
            avgSpeedKmh: hasManualDistance ? latestStored.avgSpeedKmh : nextAvgSpeed,
            estimatedFuelLiters: hasManualDistance
              ? latestStored.estimatedFuelLiters
              : nextFuelLiters,
            estimatedCost: hasManualDistance ? latestStored.estimatedCost : nextCost,
            encodedPolyline: nextSnapped || latestStored.encodedPolyline,
            snappedPolyline: nextSnapped,
            snappedToRoad: Boolean(resolvedRoad?.snappedToRoad || latestStored.snappedToRoad),
            startAddress: startAddr,
            endAddress: endAddr,
            updatedAt: new Date().toISOString(),
          }).catch(() => {});
        });
      }

      return record;
    },
    [
      activeTrip,
      avgKmPerLiter,
      lastPricePerLiter,
      vehicleType,
      onCompleteTrip,
      onPersistActiveTrip,
      releaseWakeLock,
    ]
  );

  const discardTrip = useCallback(async () => {
    await releaseWakeLock();
    const target = activeTripRef.current;
    if (target) {
      dismissedTripIdsRef.current.add(target.id);
      await addDismissedActiveTripId(target.id);
    }
    lastHydratedTripIdRef.current = null;
    filterStateRef.current = createInitialFilterState();
    setActiveTrip(null);
    lastNotifiedStatusRef.current = null;
    void clearTripNotification();
    await onPersistActiveTrip(null);
  }, [releaseWakeLock, onPersistActiveTrip]);

  /**
   * Dipanggil otomatis ketika pengguna menyimpan catatan isi BBM saat trip GPS masih aktif.
   * Segmen sebelum isi BBM disimpan otomatis (berakhir tepat sebelum waktu isi BBM agar odometer & sisa tangki akurat),
   * lalu titik awal trip aktif langsung diulang di posisi SPBU tanpa menghentikan perekaman GPS.
   */
  const reanchorTripOnFuelRefill = useCallback(
    async (
      fuelLog: FuelLog
    ): Promise<{ archivedLeg?: TripRecord; reanchored: boolean }> => {
      const current = activeTripRef.current;
      if (!current || current.vehicleId !== fuelLog.vehicleId) {
        return { reanchored: false };
      }

      const now = Date.now();
      const parsedFuelMs = new Date(fuelLog.date).getTime();
      const refuelMs = Number.isFinite(parsedFuelMs) ? parsedFuelMs : now;
      const preEndMs = Math.max(current.startedAt + 1000, Math.min(now, refuelMs) - 1000);
      const nextStartMs = Math.max(now, refuelMs + 1000);

      const lastFiltered = current.points[current.points.length - 1];
      const anchorLat =
        typeof fuelLog.lat === 'number' && Number.isFinite(fuelLog.lat)
          ? fuelLog.lat
          : lastFiltered?.lat;
      const anchorLng =
        typeof fuelLog.lng === 'number' && Number.isFinite(fuelLog.lng)
          ? fuelLog.lng
          : lastFiltered?.lng;
      const stationLabel = fuelLog.stationName?.trim() || 'SPBU';

      let archivedLeg: TripRecord | undefined;
      const filteredDistKm = computeFilteredDistanceKm(current.points);
      const preDistKm = Number(Math.max(current.distanceKm, filteredDistKm).toFixed(2));

      if (preDistKm >= 0.05 || current.points.length >= 2) {
        const extraPause =
          current.status === 'paused' && current.lastPauseStartedAt
            ? Math.max(0, preEndMs - current.lastPauseStartedAt)
            : 0;
        const durationSec = Math.max(
          1,
          Math.round(
            (preEndMs - current.startedAt - current.pausedAccumulatedMs - extraPause) / 1000
          )
        );
        const avgSpeedKmh =
          durationSec > 0 ? Number(((preDistKm / durationSec) * 3600).toFixed(1)) : 0;
        const { estimatedFuelLiters, estimatedCost } = estimateTripFuelAndCost({
          distanceKm: preDistKm,
          avgKmPerLiter: avgKmPerLiterRef.current,
          lastPricePerLiter: lastPricePerLiterRef.current,
          vehicleType: vehicleTypeRef.current,
        });

        const first = current.points[0];
        const startLat = first?.lat ?? anchorLat ?? -6.2088;
        const startLng = first?.lng ?? anchorLng ?? 106.8456;
        const endLat = lastFiltered?.lat ?? anchorLat ?? startLat;
        const endLng = lastFiltered?.lng ?? anchorLng ?? startLng;

        const telemetry = buildTripTelemetry(current.points, current.startedAt, preDistKm);
        const filteredPolyline = encodeGeoPoints(current.points);
        const rawPolyline = encodeGeoPoints(current.rawPoints ?? current.points);
        const maxPts = TRACKING_CONFIG.maxTripStoredGeoPoints;
        const storedRawPoints = (current.rawPoints ?? current.points).slice(-maxPts);
        const storedFilteredPoints = current.points.slice(-maxPts);

        archivedLeg = {
          id: `${current.id}-refuel-${preEndMs}`,
          vehicleId: current.vehicleId,
          title: `${current.title} (Sebelum Isi BBM)`,
          category: current.category,
          startedAt: new Date(current.startedAt).toISOString(),
          endedAt: new Date(preEndMs).toISOString(),
          durationSec,
          distanceKm: preDistKm,
          avgSpeedKmh,
          maxSpeedKmh: Number(current.maxSpeedKmh.toFixed(1)),
          estimatedFuelLiters,
          estimatedCost,
          encodedPolyline: current.liveSnappedPolyline || filteredPolyline,
          rawPolyline: rawPolyline || undefined,
          filteredPolyline: filteredPolyline || undefined,
          snappedPolyline: current.liveSnappedPolyline || undefined,
          snappedToRoad: Boolean(current.liveSnappedPolyline),
          rawPoints: storedRawPoints.length > 0 ? storedRawPoints : undefined,
          filteredPoints: storedFilteredPoints.length > 0 ? storedFilteredPoints : undefined,
          filterStats: current.filterStats,
          startLat,
          startLng,
          endLat,
          endLng,
          startAddress: current.startAddress || formatCoordFallback(startLat, startLng),
          endAddress: stationLabel,
          telemetry: telemetry.length >= 2 ? telemetry : undefined,
          notes: `Segmen otomatis sebelum isi BBM di ${stationLabel} (${fuelLog.liters} L).`,
          createdAt: new Date(now).toISOString(),
          updatedAt: new Date(now).toISOString(),
        };

        await onCompleteTrip(archivedLeg);

        if (current.points.length >= 2) {
          const legPoints = current.points;
          const legId = archivedLeg.id;
          void resolveRoadRouteAndDistance(legPoints, TRACKING_CONFIG.mapMatchTimeoutMs)
            .then(async (res) => {
              if (!res.snappedToRoad || !res.encodedPolyline || res.distanceKm <= 0) return;
              const latestStored = await (await getDB()).get('trips', legId).catch(() => undefined);
              if (!latestStored) return;
              const snappedDist = Number(res.distanceKm.toFixed(2));
              const snappedAvg =
                latestStored.durationSec > 0
                  ? Number(((snappedDist / latestStored.durationSec) * 3600).toFixed(1))
                  : 0;
              const est = estimateTripFuelAndCost({
                distanceKm: snappedDist,
                avgKmPerLiter: avgKmPerLiterRef.current,
                lastPricePerLiter: lastPricePerLiterRef.current,
                vehicleType: vehicleTypeRef.current,
              });
              await onCompleteTrip({
                ...latestStored,
                distanceKm: snappedDist,
                avgSpeedKmh: snappedAvg,
                estimatedFuelLiters: est.estimatedFuelLiters,
                estimatedCost: est.estimatedCost,
                encodedPolyline: res.encodedPolyline,
                snappedPolyline: res.encodedPolyline,
                snappedToRoad: true,
                updatedAt: new Date().toISOString(),
              }).catch(() => {});
            })
            .catch(() => {});
        }
      }

      const anchorPoint: GeoPoint | null =
        typeof anchorLat === 'number' && typeof anchorLng === 'number'
          ? {
              lat: anchorLat,
              lng: anchorLng,
              timestamp: nextStartMs,
              speed: 0,
              altitude: lastFiltered?.altitude ?? null,
              accuracy: lastFiltered?.accuracy ?? 10,
            }
          : null;

      const nextPoints = anchorPoint ? [anchorPoint] : [];
      filterStateRef.current = createInitialFilterState(nextPoints);
      velocityAnchorRef.current = anchorPoint
        ? { lat: anchorPoint.lat, lng: anchorPoint.lng, timestamp: nextStartMs }
        : null;
      lastMovedAtRef.current = nextStartMs;
      inFlightRoadPreviewRef.current = null;
      resolvedRoadPreviewRef.current = null;

      const reanchoredTrip: ActiveTripState = {
        ...current,
        startedAt: nextStartMs,
        pausedAccumulatedMs: 0,
        lastPauseStartedAt: current.status === 'paused' ? nextStartMs : undefined,
        distanceKm: 0,
        currentSpeedKmh: 0,
        maxSpeedKmh: 0,
        startAddress: stationLabel,
        points: nextPoints,
        rawPoints: nextPoints,
        liveSnappedPolyline: undefined,
        filterStats: filterStateRef.current.stats,
        updatedAt: nextStartMs,
      };

      setActiveTrip(reanchoredTrip);
      await onPersistActiveTrip(reanchoredTrip);
      pushTripNotification(reanchoredTrip, false);

      return { archivedLeg, reanchored: true };
    },
    [onCompleteTrip, onPersistActiveTrip, pushTripNotification]
  );

  const simulateDemoMovement = useCallback(async () => {
    setActiveTrip((prev) => {
      if (!prev) return prev;
      const pts = prev.points;
      const last = pts[pts.length - 1] ?? {
        lat: -6.2297,
        lng: 106.8195,
        timestamp: Date.now() - 5000,
      };
      const angle = pts.length * 0.28;
      const dLat = 0.0011 * Math.cos(angle * 0.3);
      const dLng = 0.0014 * (0.7 + 0.3 * Math.sin(angle));
      const nextLat = last.lat + dLat;
      const nextLng = last.lng + dLng;
      const dist = haversineKm(last.lat, last.lng, nextLat, nextLng);
      const speedKmh = 38 + Math.round(Math.sin(angle) * 18);
      const speedMs = speedKmh / 3.6;
      const altitudeM = Math.round(28 + Math.cos(angle * 0.5) * 10);
      const now = Date.now();

      const updated: ActiveTripState = {
        ...prev,
        distanceKm: prev.distanceKm + (pts.length === 0 ? 0 : dist),
        currentSpeedKmh: speedKmh,
        maxSpeedKmh: Math.max(prev.maxSpeedKmh, speedKmh),
        points: [
          ...pts,
          {
            lat: nextLat,
            lng: nextLng,
            timestamp: now,
            speed: speedMs,
            altitude: altitudeM,
            accuracy: 8,
          },
        ],
        updatedAt: now,
      };
      void onPersistActiveTrip(updated);
      return updated;
    });
  }, [onPersistActiveTrip]);

  const liveFuelEstimate = activeTrip
    ? estimateTripFuelAndCost({
        distanceKm: activeTrip.distanceKm,
        avgKmPerLiter,
        lastPricePerLiter,
        vehicleType,
      })
    : { estimatedFuelLiters: 0, estimatedCost: 0 };
  const estFuelLiters = liveFuelEstimate.estimatedFuelLiters;
  const estCost = liveFuelEstimate.estimatedCost;

  const pauseTripRef = useRef(pauseTrip);
  pauseTripRef.current = pauseTrip;
  const resumeTripRef = useRef(resumeTrip);
  resumeTripRef.current = resumeTrip;
  const onNotificationFinishRef = useRef(onNotificationFinish);
  onNotificationFinishRef.current = onNotificationFinish;
  const onNotificationOpenTripRef = useRef(onNotificationOpenTrip);
  onNotificationOpenTripRef.current = onNotificationOpenTrip;

  // Listen for iOS Lock Screen / Notification Center interactive buttons (Jeda / Lanjutkan / Selesai)
  useEffect(() => {
    let cleanup = () => {};
    let disposed = false;

    void subscribeTripNotificationActions({
      onPause: () => void pauseTripRef.current(),
      onResume: () => void resumeTripRef.current(),
      onFinish: () => onNotificationFinishRef.current?.(),
      onTap: () => onNotificationOpenTripRef.current?.(),
    }).then((unsub) => {
      if (disposed) {
        unsub();
      } else {
        cleanup = unsub;
      }
    });

    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  // Keep native Lock Screen / Notification Center trip card updated with distance, duration, speed & controls
  useEffect(() => {
    if (!activeTrip) {
      if (lastNotifiedStatusRef.current !== null) {
        lastNotifiedStatusRef.current = null;
        void clearTripNotification();
      }
      return;
    }

    const now = Date.now();
    const statusChanged = lastNotifiedStatusRef.current !== activeTrip.status;
    const staleThrottle = now - lastNotifiedAtRef.current >= 12000;

    if (!statusChanged && !staleThrottle) return;
    // Let startTrip's initial permission prompt fire first before posting on fresh trip launch
    if (lastNotifiedStatusRef.current === null && now - activeTrip.startedAt < 2500) {
      return;
    }

    pushTripNotification(activeTrip, !statusChanged);
  }, [
    activeTrip,
    activeTrip?.id,
    activeTrip?.status,
    activeTrip?.distanceKm,
    activeTrip?.updatedAt,
    elapsedSec,
    pushTripNotification,
  ]);

  return {
    activeTrip,
    elapsedSec,
    gpsError,
    gpsAccuracy,
    permissionReport,
    wakeLockActive,
    screenMode,
    setScreenMode,
    refreshPermissionStatus,
    openAppLocationSettings,
    estFuelLiters,
    estCost,
    startTrip,
    pauseTrip,
    resumeTrip,
    stopAndSaveTrip,
    reanchorTripOnFuelRefill,
    previewRoadRoute,
    discardTrip,
    simulateDemoMovement,
  };
}
