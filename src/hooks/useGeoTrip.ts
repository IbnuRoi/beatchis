import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ActiveTripState,
  GeoPoint,
  TripCategory,
  TripRecord,
} from '../types/models';
import {
  buildTripTelemetry,
  encodeGeoPoints,
  haversineKm,
} from '../utils/calculations';
import { formatCoordFallback, reverseGeocodeStreet } from '../utils/geocoding';
import {
  isNativeApp,
  startLocationWatcher,
  type LocationSample,
  type WatchHandle,
} from '../utils/locationProvider';

export type TripScreenMode = 'allow-off' | 'oled-pocket' | 'keep-awake';

interface UseGeoTripOptions {
  activeVehicleId: string | null;
  avgKmPerLiter: number | null;
  lastPricePerLiter: number | null;
  initialActiveTrip: ActiveTripState | null;
  onPersistActiveTrip: (trip: ActiveTripState | null) => Promise<void>;
  onCompleteTrip: (trip: TripRecord) => Promise<void>;
}

export function useGeoTrip({
  activeVehicleId,
  avgKmPerLiter,
  lastPricePerLiter,
  initialActiveTrip,
  onPersistActiveTrip,
  onCompleteTrip,
}: UseGeoTripOptions) {
  const [activeTrip, setActiveTrip] = useState<ActiveTripState | null>(
    initialActiveTrip
  );
  const [elapsedSec, setElapsedSec] = useState(0);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [screenMode, setScreenModeState] = useState<TripScreenMode>('allow-off');
  const [watchRestartSeq, setWatchRestartSeq] = useState(0);

  const watchHandleRef = useRef<WatchHandle | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const lastPersistMsRef = useRef<number>(0);
  const activeTripRef = useRef<ActiveTripState | null>(activeTrip);
  activeTripRef.current = activeTrip;

  // Sync external initial/remote activeTrip if changed
  useEffect(() => {
    if (!activeTrip && initialActiveTrip) {
      setActiveTrip(initialActiveTrip);
    }
  }, [initialActiveTrip, activeTrip]);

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
      setGpsError(null);

      // Filter noisy GPS readings (> 65m accuracy)
      if (accuracy > 65) return;

      const now = sample.timestamp || Date.now();
      const rawSpeedKmh = speed !== null && speed >= 0 ? speed * 3.6 : null;

      setActiveTrip((prev) => {
        if (!prev || prev.status !== 'recording') return prev;
        const pts = prev.points;
        const last = pts[pts.length - 1];
        let addedKm = 0;
        let computedSpeedKmh = rawSpeedKmh ?? prev.currentSpeedKmh;

        if (last) {
          const distKm = haversineKm(last.lat, last.lng, latitude, longitude);
          const dtHours = Math.max(0.0001, (now - last.timestamp) / 3600_000);
          const impliedSpeed = distKm / dtHours;

          // Reject impossible GPS teleport spikes (> 210 km/h)
          if (impliedSpeed > 210) return prev;

          // Ignore micro-jitter under 12 meters
          if (distKm < 0.012 && pts.length > 0) {
            return {
              ...prev,
              currentSpeedKmh: rawSpeedKmh ?? 0,
              updatedAt: now,
            };
          }

          addedKm = distKm;
          if (rawSpeedKmh === null) {
            computedSpeedKmh = Math.min(180, impliedSpeed);
          }
        }

        const newPoint: GeoPoint = {
          lat: latitude,
          lng: longitude,
          timestamp: now,
          speed,
          altitude,
          accuracy,
        };

        const updated: ActiveTripState = {
          ...prev,
          distanceKm: prev.distanceKm + addedKm,
          currentSpeedKmh: computedSpeedKmh,
          maxSpeedKmh: Math.max(prev.maxSpeedKmh, computedSpeedKmh),
          points: [...pts, newPoint],
          updatedAt: now,
        };

        if (forcePersist || now - lastPersistMsRef.current > 4000) {
          lastPersistMsRef.current = now;
          void onPersistActiveTrip(updated);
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

      if (!isNativeApp() && 'geolocation' in navigator) {
        navigator.geolocation.getCurrentPosition(
          (pos) =>
            appendPositionSample(
              {
                latitude: pos.coords.latitude,
                longitude: pos.coords.longitude,
                accuracy: pos.coords.accuracy,
                speed: pos.coords.speed,
                altitude: pos.coords.altitude,
                timestamp: pos.timestamp || Date.now(),
              },
              true
            ),
          () => {
            // watchPosition handles retry
          },
          { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 }
        );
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

  // Update elapsed duration ticker (automatically pauses interval while screen/tab is hidden)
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
        maximumAgeMs: screenMode === 'allow-off' ? 5000 : 3000,
        distanceFilterMeters: 8,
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
    screenMode,
    watchRestartSeq,
    appendPositionSample,
  ]);

  const startTrip = useCallback(
    async (
      title: string,
      category: TripCategory,
      initialPosition?: { lat: number; lng: number; address?: string }
    ) => {
      if (!activeVehicleId) return;
      const now = Date.now();
      const initialPoints: GeoPoint[] = initialPosition
        ? [{ lat: initialPosition.lat, lng: initialPosition.lng, timestamp: now }]
        : [];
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
        updatedAt: now,
      };
      setActiveTrip(newTrip);
      if (screenMode !== 'allow-off') {
        await acquireWakeLock();
      } else {
        await releaseWakeLock();
      }
      await onPersistActiveTrip(newTrip);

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

      // Auto-grab immediate initial position & street name
      if ('geolocation' in navigator) {
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const p: GeoPoint = {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              timestamp: pos.timestamp || Date.now(),
              speed: pos.coords.speed,
              altitude: pos.coords.altitude,
              accuracy: pos.coords.accuracy,
            };
            setGpsAccuracy(Math.round(pos.coords.accuracy));
            setActiveTrip((prev) => {
              if (!prev || prev.id !== newTrip.id || prev.points.length > 0) {
                return prev;
              }
              const withStart = { ...prev, points: [p], updatedAt: Date.now() };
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
          },
          () => {
            // watchPosition handles fallback errors
          },
          { enableHighAccuracy: true, timeout: 10000 }
        );
      }
    },
    [activeVehicleId, screenMode, acquireWakeLock, releaseWakeLock, onPersistActiveTrip]
  );

  const pauseTrip = useCallback(async () => {
    await releaseWakeLock();
    setActiveTrip((prev) => {
      if (!prev || prev.status !== 'recording') return prev;
      const updated: ActiveTripState = {
        ...prev,
        status: 'paused',
        lastPauseStartedAt: Date.now(),
        currentSpeedKmh: 0,
        updatedAt: Date.now(),
      };
      void onPersistActiveTrip(updated);
      return updated;
    });
  }, [releaseWakeLock, onPersistActiveTrip]);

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
      return updated;
    });
  }, [screenMode, acquireWakeLock, onPersistActiveTrip]);

  const stopAndSaveTrip = useCallback(
    async (overrideTitle?: string, notes?: string, overrideDistanceKm?: number) => {
      if (!activeTrip) return;
      await releaseWakeLock();
      const now = Date.now();
      const extraPause =
        activeTrip.status === 'paused' && activeTrip.lastPauseStartedAt
          ? now - activeTrip.lastPauseStartedAt
          : 0;
      const totalMs = Math.max(
        1000,
        now - activeTrip.startedAt - activeTrip.pausedAccumulatedMs - extraPause
      );
      const durationSec = Math.round(totalMs / 1000);
      const distanceKm =
        typeof overrideDistanceKm === 'number' &&
        Number.isFinite(overrideDistanceKm) &&
        overrideDistanceKm >= 0
          ? Number(overrideDistanceKm.toFixed(2))
          : Number(activeTrip.distanceKm.toFixed(2));
      const avgSpeedKmh =
        durationSec > 0 ? Number(((distanceKm / durationSec) * 3600).toFixed(1)) : 0;

      const effKmPerL = avgKmPerLiter && avgKmPerLiter > 0 ? avgKmPerLiter : 12;
      const pricePerL = lastPricePerLiter && lastPricePerLiter > 0 ? lastPricePerLiter : 12950;
      const estimatedFuelLiters = Number((distanceKm / effKmPerL).toFixed(2));
      const estimatedCost = Math.round(estimatedFuelLiters * pricePerL);

      const first = activeTrip.points[0];
      const last = activeTrip.points[activeTrip.points.length - 1];
      const startLat = first?.lat ?? -6.2088;
      const startLng = first?.lng ?? 106.8456;
      const endLat = last?.lat ?? startLat;
      const endLng = last?.lng ?? startLng;

      const [resolvedStartAddr, resolvedEndAddr] = await Promise.all([
        activeTrip.startAddress
          ? Promise.resolve(activeTrip.startAddress)
          : first
          ? reverseGeocodeStreet(startLat, startLng, 3000)
          : Promise.resolve(formatCoordFallback(startLat, startLng)),
        last
          ? reverseGeocodeStreet(endLat, endLng, 3000)
          : Promise.resolve(activeTrip.startAddress ?? formatCoordFallback(endLat, endLng)),
      ]);

      const telemetry = buildTripTelemetry(activeTrip.points, activeTrip.startedAt);

      const record: TripRecord = {
        id: activeTrip.id,
        vehicleId: activeTrip.vehicleId,
        title: (overrideTitle ?? activeTrip.title).trim() || 'Perjalanan GPS',
        category: activeTrip.category,
        startedAt: new Date(activeTrip.startedAt).toISOString(),
        endedAt: new Date(now).toISOString(),
        durationSec,
        distanceKm,
        avgSpeedKmh,
        maxSpeedKmh: Number(activeTrip.maxSpeedKmh.toFixed(1)),
        estimatedFuelLiters,
        estimatedCost,
        encodedPolyline: encodeGeoPoints(activeTrip.points),
        startLat,
        startLng,
        endLat,
        endLng,
        startAddress: resolvedStartAddr,
        endAddress: resolvedEndAddr,
        telemetry: telemetry.length >= 2 ? telemetry : undefined,
        notes: notes?.trim() || undefined,
        createdAt: new Date(now).toISOString(),
        updatedAt: new Date(now).toISOString(),
      };

      setActiveTrip(null);
      await onPersistActiveTrip(null);
      await onCompleteTrip(record);
      return record;
    },
    [
      activeTrip,
      avgKmPerLiter,
      lastPricePerLiter,
      onCompleteTrip,
      onPersistActiveTrip,
      releaseWakeLock,
    ]
  );

  const discardTrip = useCallback(async () => {
    await releaseWakeLock();
    setActiveTrip(null);
    await onPersistActiveTrip(null);
  }, [releaseWakeLock, onPersistActiveTrip]);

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

  const estFuelLiters = activeTrip
    ? activeTrip.distanceKm / (avgKmPerLiter && avgKmPerLiter > 0 ? avgKmPerLiter : 12)
    : 0;
  const estCost =
    estFuelLiters * (lastPricePerLiter && lastPricePerLiter > 0 ? lastPricePerLiter : 12950);

  return {
    activeTrip,
    elapsedSec,
    gpsError,
    gpsAccuracy,
    wakeLockActive,
    screenMode,
    setScreenMode,
    estFuelLiters,
    estCost,
    startTrip,
    pauseTrip,
    resumeTrip,
    stopAndSaveTrip,
    discardTrip,
    simulateDemoMovement,
  };
}
