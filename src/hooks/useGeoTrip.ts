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
import { addDismissedActiveTripId } from '../utils/db';
import {
  getCurrentPositionSample,
  isNativeApp,
  startLocationWatcher,
  type LocationSample,
  type WatchHandle,
} from '../utils/locationProvider';
import { resolveRoadRouteAndDistance, routeRoadSegment } from '../utils/roadRouting';
import {
  clearTripNotification,
  ensureTripNotificationPermission,
  subscribeTripNotificationActions,
  syncTripNotification,
} from '../utils/tripNotification';

export type TripScreenMode = 'allow-off' | 'oled-pocket' | 'keep-awake';

interface UseGeoTripOptions {
  activeVehicleId: string | null;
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
  const lastHydratedTripIdRef = useRef<string | null>(initialActiveTrip?.id ?? null);
  const dismissedTripIdsRef = useRef<Set<string>>(new Set());
  const avgKmPerLiterRef = useRef(avgKmPerLiter);
  avgKmPerLiterRef.current = avgKmPerLiter;
  const lastPricePerLiterRef = useRef(lastPricePerLiter);
  lastPricePerLiterRef.current = lastPricePerLiter;
  const activeTripRef = useRef<ActiveTripState | null>(activeTrip);
  activeTripRef.current = activeTrip;

  const pushTripNotification = useCallback((trip: ActiveTripState, silentUpdate: boolean) => {
    const now =
      trip.status === 'paused' && trip.lastPauseStartedAt ? trip.lastPauseStartedAt : Date.now();
    const currentElapsed = Math.floor(
      Math.max(0, now - trip.startedAt - trip.pausedAccumulatedMs) / 1000
    );
    const eff =
      avgKmPerLiterRef.current && avgKmPerLiterRef.current > 0 ? avgKmPerLiterRef.current : 12;
    const price =
      lastPricePerLiterRef.current && lastPricePerLiterRef.current > 0
        ? lastPricePerLiterRef.current
        : 12950;
    const liters = trip.distanceKm / eff;

    lastNotifiedAtRef.current = Date.now();
    lastNotifiedStatusRef.current = trip.status;

    void syncTripNotification({
      trip,
      elapsedSec: currentElapsed,
      estFuelLiters: liters,
      estCost: liters * price,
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
    setActiveTrip((prev) => prev ?? initialActiveTrip);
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
      if (accuracy > 80) {
        setGpsError(`Akurasi GPS lemah (±${Math.round(accuracy)}m). Menunggu sinyal lebih akurat...`);
      } else {
        setGpsError(null);
      }

      const currentSnap = activeTripRef.current;
      // Allow very first point even with coarse accuracy; reject > 120m once tracking started
      if (accuracy > 120 && (currentSnap?.points.length ?? 0) > 0) return;

      const now = sample.timestamp || Date.now();
      const rawSpeedKmh =
        speed !== null && Number.isFinite(speed) && speed >= 0 ? speed * 3.6 : null;

      let sparseGapToSnap: {
        tripId: string;
        from: GeoPoint;
        to: GeoPoint;
        straightKm: number;
      } | null = null;

      setActiveTrip((prev) => {
        if (!prev || prev.status !== 'recording') return prev;
        const pts = prev.points;
        const last = pts[pts.length - 1];

        let distKm = 0;
        if (last) {
          distKm = haversineKm(last.lat, last.lng, latitude, longitude);
          const dtHours = Math.max(1 / 3600, (now - last.timestamp) / 3600_000);
          const impliedFromLast = distKm / dtHours;
          // Reject impossible GPS teleport spikes (> 210 km/h)
          if (impliedFromLast > 210 && distKm > 0.05) return prev;
        }

        // Compute real-time speed cleanly using hardware speed or adaptive displacement velocity
        let computedSpeedKmh = prev.currentSpeedKmh;
        if (rawSpeedKmh !== null) {
          computedSpeedKmh = rawSpeedKmh < 1.2 ? 0 : Math.min(180, rawSpeedKmh);
          if (computedSpeedKmh >= 1.5) {
            lastMovedAtRef.current = now;
            velocityAnchorRef.current = { lat: latitude, lng: longitude, timestamp: now };
          }
        } else {
          const anchor = velocityAnchorRef.current ?? last;
          if (!anchor) {
            velocityAnchorRef.current = { lat: latitude, lng: longitude, timestamp: now };
            computedSpeedKmh = 0;
          } else {
            const dtSec = (now - anchor.timestamp) / 1000;
            const noiseKm = Math.max(0.004, Math.min(0.018, (accuracy * 0.45) / 1000));
            const anchorDistKm = haversineKm(anchor.lat, anchor.lng, latitude, longitude);
            if (dtSec >= 1) {
              if (anchorDistKm >= noiseKm) {
                const instantKmh = (anchorDistKm / dtSec) * 3600;
                if (instantKmh <= 210) {
                  computedSpeedKmh =
                    prev.currentSpeedKmh > 1
                      ? 0.65 * instantKmh + 0.35 * prev.currentSpeedKmh
                      : instantKmh;
                  computedSpeedKmh = Math.min(180, computedSpeedKmh);
                  lastMovedAtRef.current = now;
                }
                velocityAnchorRef.current = { lat: latitude, lng: longitude, timestamp: now };
              } else if (now - lastMovedAtRef.current >= 5500) {
                computedSpeedKmh = 0;
                velocityAnchorRef.current = { lat: latitude, lng: longitude, timestamp: now };
              }
            }
          }
        }

        // Sub-8m micro-displacement: still update live speed/maxSpeed without adding duplicate point
        if (last && distKm < 0.008) {
          return {
            ...prev,
            currentSpeedKmh: Number(computedSpeedKmh.toFixed(1)),
            maxSpeedKmh: Math.max(prev.maxSpeedKmh, Number(computedSpeedKmh.toFixed(1))),
            updatedAt: now,
          };
        }

        const effectiveSpeedMs =
          speed !== null && Number.isFinite(speed) && speed >= 0
            ? speed
            : computedSpeedKmh > 0
            ? computedSpeedKmh / 3.6
            : 0;

        const newPoint: GeoPoint = {
          lat: latitude,
          lng: longitude,
          timestamp: now,
          speed: effectiveSpeedMs,
          altitude,
          accuracy,
        };

        if (last && distKm >= 0.08) {
          sparseGapToSnap = {
            tripId: prev.id,
            from: last,
            to: newPoint,
            straightKm: distKm,
          };
        }

        const roundedSpeed = Number(computedSpeedKmh.toFixed(1));
        const updated: ActiveTripState = {
          ...prev,
          distanceKm: prev.distanceKm + (last ? distKm : 0),
          currentSpeedKmh: roundedSpeed,
          maxSpeedKmh: Math.max(prev.maxSpeedKmh, roundedSpeed),
          points: [...pts, newPoint],
          updatedAt: now,
        };

        if (forcePersist || now - lastPersistMsRef.current > 4000) {
          lastPersistMsRef.current = now;
          void onPersistActiveTrip(updated);
        }

        return updated;
      });

      // Asynchronously snap wide GPS gaps (e.g., after waking screen in PWA) to actual streets
      if (sparseGapToSnap) {
        const gap = sparseGapToSnap as {
          tripId: string;
          from: GeoPoint;
          to: GeoPoint;
          straightKm: number;
        };
        void routeRoadSegment(gap.from, gap.to).then((roadSeg) => {
          if (!roadSeg) return;
          setActiveTrip((curr) => {
            if (!curr || curr.id !== gap.tripId || curr.status !== 'recording') return curr;
            const toIdx = curr.points.findIndex(
              (pt) => pt.timestamp === gap.to.timestamp && pt.lat === gap.to.lat
            );
            if (toIdx <= 0) return curr;
            const prevPt = curr.points[toIdx - 1];
            if (prevPt.timestamp !== gap.from.timestamp) return curr;

            const innerCoords = roadSeg.coords.slice(1, -1);
            if (innerCoords.length === 0) return curr;

            const totalSpanMs = Math.max(1, gap.to.timestamp - gap.from.timestamp);
            const interpolated: GeoPoint[] = innerCoords.map((c, idx) => ({
              lat: c[0],
              lng: c[1],
              timestamp: Math.round(
                gap.from.timestamp +
                  ((idx + 1) / (innerCoords.length + 1)) * totalSpanMs
              ),
              speed: gap.to.speed ?? null,
              altitude: gap.to.altitude ?? gap.from.altitude ?? null,
            }));

            const deltaKm = roadSeg.distanceKm - gap.straightKm;
            const nextPts = [
              ...curr.points.slice(0, toIdx),
              ...interpolated,
              ...curr.points.slice(toIdx),
            ];

            const snapped: ActiveTripState = {
              ...curr,
              distanceKm: Math.max(0, curr.distanceKm + deltaKm),
              points: nextPts,
              updatedAt: Date.now(),
            };
            void onPersistActiveTrip(snapped);
            return snapped;
          });
        });
      }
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
        void getCurrentPositionSample(10000).then((sample) => {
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
        maximumAgeMs: 0,
        distanceFilterMeters: 0,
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
      void getCurrentPositionSample(10000).then((sample) => {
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
    return resolveRoadRouteAndDistance(current.points, 5000);
  }, []);

  const stopAndSaveTrip = useCallback(
    async (
      overrideTitle?: string,
      notes?: string,
      overrideDistanceKm?: number,
      preResolvedRoad?: { distanceKm: number; encodedPolyline: string; snappedToRoad: boolean } | null
    ) => {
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

      // Snap GPS trace to real street network & compute road-network distance
      const roadResult =
        preResolvedRoad ??
        (activeTrip.points.length >= 2
          ? await resolveRoadRouteAndDistance(activeTrip.points, 5000)
          : null);

      const roadOrChordDist =
        roadResult && roadResult.distanceKm > 0
          ? roadResult.distanceKm
          : activeTrip.distanceKm;

      const distanceKm =
        typeof overrideDistanceKm === 'number' &&
        Number.isFinite(overrideDistanceKm) &&
        overrideDistanceKm >= 0
          ? Number(overrideDistanceKm.toFixed(2))
          : Number(roadOrChordDist.toFixed(2));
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

      const telemetry = buildTripTelemetry(activeTrip.points, activeTrip.startedAt, distanceKm);
      const finalEncodedPolyline =
        roadResult?.encodedPolyline || encodeGeoPoints(activeTrip.points);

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
        encodedPolyline: finalEncodedPolyline,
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

      dismissedTripIdsRef.current.add(activeTrip.id);
      lastHydratedTripIdRef.current = null;
      setActiveTrip(null);
      lastNotifiedStatusRef.current = null;
      void clearTripNotification();
      await addDismissedActiveTripId(activeTrip.id);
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
    const target = activeTripRef.current;
    if (target) {
      dismissedTripIdsRef.current.add(target.id);
      await addDismissedActiveTripId(target.id);
    }
    lastHydratedTripIdRef.current = null;
    setActiveTrip(null);
    lastNotifiedStatusRef.current = null;
    void clearTripNotification();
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
    wakeLockActive,
    screenMode,
    setScreenMode,
    estFuelLiters,
    estCost,
    startTrip,
    pauseTrip,
    resumeTrip,
    stopAndSaveTrip,
    previewRoadRoute,
    discardTrip,
    simulateDemoMovement,
  };
}
