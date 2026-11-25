import type { GeoPoint } from '../types/models.ts';
import { TRACKING_CONFIG, type TrackingConfig } from './config.ts';

export type FilterRejectionReason =
  | 'invalid_coords'
  | 'poor_accuracy'
  | 'stationary_noise'
  | 'speed_outlier'
  | 'sudden_jump';

export interface FilterStats {
  totalRaw: number;
  accepted: number;
  rejectedPoorAccuracy: number;
  rejectedStationary: number;
  rejectedOutlier: number;
}

export interface Kalman2DState {
  lat: number;
  lng: number;
  varianceM2: number;
  timestamp: number;
}

export interface TrackingFilterState {
  kalman: Kalman2DState | null;
  lastAcceptedFiltered: GeoPoint | null;
  lastAcceptedRaw: GeoPoint | null;
  stats: FilterStats;
}

export interface FilterEvaluationResult {
  accepted: boolean;
  reason?: FilterRejectionReason;
  filteredPoint?: GeoPoint;
  nextState: TrackingFilterState;
}

export interface TrackFilterBatchResult {
  rawPoints: GeoPoint[];
  filteredPoints: GeoPoint[];
  stats: FilterStats;
  rejected: Array<{ point: GeoPoint; reason: FilterRejectionReason }>;
}

const EARTH_RADIUS_M = 6_371_000;

export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function createInitialFilterState(
  seedFilteredPoints?: GeoPoint[]
): TrackingFilterState {
  const emptyStats: FilterStats = {
    totalRaw: seedFilteredPoints?.length ?? 0,
    accepted: seedFilteredPoints?.length ?? 0,
    rejectedPoorAccuracy: 0,
    rejectedStationary: 0,
    rejectedOutlier: 0,
  };

  if (!seedFilteredPoints || seedFilteredPoints.length === 0) {
    return {
      kalman: null,
      lastAcceptedFiltered: null,
      lastAcceptedRaw: null,
      stats: emptyStats,
    };
  }

  const last = seedFilteredPoints[seedFilteredPoints.length - 1];
  const acc = Math.max(
    TRACKING_CONFIG.kalmanMinAccuracyMeters,
    typeof last.accuracy === 'number' && Number.isFinite(last.accuracy)
      ? last.accuracy
      : 10
  );

  return {
    kalman: {
      lat: last.lat,
      lng: last.lng,
      varianceM2: acc * acc,
      timestamp: last.timestamp,
    },
    lastAcceptedFiltered: last,
    lastAcceptedRaw: last,
    stats: emptyStats,
  };
}

/**
 * Kalman filter 2D ringan berbasis horizontal accuracy (R = accuracy^2).
 */
export function stepKalman2D(
  state: Kalman2DState | null,
  measurement: {
    lat: number;
    lng: number;
    accuracyMeters: number;
    timestamp: number;
  },
  config: TrackingConfig = TRACKING_CONFIG
): Kalman2DState {
  const accuracy = Math.max(config.kalmanMinAccuracyMeters, measurement.accuracyMeters);
  const measurementVariance = accuracy * accuracy;

  if (!state) {
    return {
      lat: measurement.lat,
      lng: measurement.lng,
      varianceM2: measurementVariance,
      timestamp: measurement.timestamp,
    };
  }

  const dtSec = Math.max(
    0,
    Math.min(config.kalmanMaxDtSec, (measurement.timestamp - state.timestamp) / 1000)
  );
  const predictedVariance =
    state.varianceM2 + dtSec * config.kalmanProcessNoiseMetersPerSec ** 2;

  const gain = predictedVariance / (predictedVariance + measurementVariance);
  const lat = state.lat + gain * (measurement.lat - state.lat);
  const lng = state.lng + gain * (measurement.lng - state.lng);
  const nextVariance = (1 - gain) * predictedVariance;

  return {
    lat,
    lng,
    varianceM2: nextVariance,
    timestamp: Math.max(state.timestamp, measurement.timestamp),
  };
}

function isValidCoordinate(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

/**
 * Pipeline filter titik GPS mentah:
 * 1. Buang titik invalid / accuracy > maxAccuracyMeters (default 25 m).
 * 2. Buang duplikat & osilasi saat diam (jarak < accuracy dan kecepatan ~0).
 * 3. Buang outlier kecepatan implisit (> maxSpeedMs) atau lompatan mendadak.
 * 4. Haluskan posisi memakai Kalman filter 2D berbobot nilai accuracy.
 */
export function evaluateAndFilterPoint(
  state: TrackingFilterState,
  rawPoint: GeoPoint,
  config: TrackingConfig = TRACKING_CONFIG
): FilterEvaluationResult {
  const baseStats: FilterStats = {
    ...state.stats,
    totalRaw: state.stats.totalRaw + 1,
  };

  if (!isValidCoordinate(rawPoint.lat, rawPoint.lng)) {
    return {
      accepted: false,
      reason: 'invalid_coords',
      nextState: { ...state, stats: baseStats },
    };
  }

  const accuracy =
    typeof rawPoint.accuracy === 'number' && Number.isFinite(rawPoint.accuracy) && rawPoint.accuracy > 0
      ? rawPoint.accuracy
      : config.maxAccuracyMeters;

  // 1. Ambang accuracy
  if (accuracy > config.maxAccuracyMeters) {
    return {
      accepted: false,
      reason: 'poor_accuracy',
      nextState: {
        ...state,
        stats: {
          ...baseStats,
          rejectedPoorAccuracy: baseStats.rejectedPoorAccuracy + 1,
        },
      },
    };
  }

  const prevFiltered = state.lastAcceptedFiltered;
  const prevRaw = state.lastAcceptedRaw;

  if (prevFiltered && prevRaw) {
    const dtSec = (rawPoint.timestamp - prevRaw.timestamp) / 1000;
    if (dtSec <= 0) {
      return {
        accepted: false,
        reason: 'stationary_noise',
        nextState: {
          ...state,
          stats: {
            ...baseStats,
            rejectedStationary: baseStats.rejectedStationary + 1,
          },
        },
      };
    }

    const distFromFilteredM = haversineMeters(
      prevFiltered.lat,
      prevFiltered.lng,
      rawPoint.lat,
      rawPoint.lng
    );
    const distFromRawM = haversineMeters(
      prevRaw.lat,
      prevRaw.lng,
      rawPoint.lat,
      rawPoint.lng
    );
    const implicitSpeedMs = distFromRawM / dtSec;

    // 2. Anti-"berbulu" / duplikat saat diam
    const reportedSpeed =
      typeof rawPoint.speed === 'number' && Number.isFinite(rawPoint.speed) && rawPoint.speed >= 0
        ? rawPoint.speed
        : null;
    const isNearZeroSpeed =
      reportedSpeed !== null
        ? reportedSpeed <= config.stationarySpeedThresholdMs
        : implicitSpeedMs <= config.stationarySpeedThresholdMs;
    const stationaryRadiusM = Math.max(
      config.minDuplicateDistanceMeters,
      accuracy * config.minStationaryAccuracyMultiplier
    );

    if (
      distFromFilteredM < config.minDuplicateDistanceMeters ||
      (isNearZeroSpeed && distFromFilteredM < stationaryRadiusM)
    ) {
      return {
        accepted: false,
        reason: 'stationary_noise',
        nextState: {
          ...state,
          stats: {
            ...baseStats,
            rejectedStationary: baseStats.rejectedStationary + 1,
          },
        },
      };
    }

    // 3. Outlier kecepatan implisit / lompatan mendadak
    if (implicitSpeedMs > config.maxSpeedMs) {
      return {
        accepted: false,
        reason: 'speed_outlier',
        nextState: {
          ...state,
          stats: {
            ...baseStats,
            rejectedOutlier: baseStats.rejectedOutlier + 1,
          },
        },
      };
    }

    const prevSpeedMs =
      typeof prevRaw.speed === 'number' && Number.isFinite(prevRaw.speed) && prevRaw.speed >= 0
        ? prevRaw.speed
        : 0;
    const impliedAccelMs2 = Math.abs(implicitSpeedMs - prevSpeedMs) / dtSec;
    if (
      dtSec <= config.suddenJumpWindowSec &&
      distFromRawM >= config.maxSuddenJumpMeters &&
      impliedAccelMs2 > config.maxAccelerationMs2
    ) {
      return {
        accepted: false,
        reason: 'sudden_jump',
        nextState: {
          ...state,
          stats: {
            ...baseStats,
            rejectedOutlier: baseStats.rejectedOutlier + 1,
          },
        },
      };
    }
  }

  // 4. Kalman smoothing 2D
  const nextKalman = stepKalman2D(
    state.kalman,
    {
      lat: rawPoint.lat,
      lng: rawPoint.lng,
      accuracyMeters: accuracy,
      timestamp: rawPoint.timestamp,
    },
    config
  );

  const filteredPoint: GeoPoint = {
    ...rawPoint,
    lat: nextKalman.lat,
    lng: nextKalman.lng,
    accuracy: Number(Math.sqrt(nextKalman.varianceM2).toFixed(1)),
  };

  return {
    accepted: true,
    filteredPoint,
    nextState: {
      kalman: nextKalman,
      lastAcceptedFiltered: filteredPoint,
      lastAcceptedRaw: rawPoint,
      stats: {
        ...baseStats,
        accepted: baseStats.accepted + 1,
      },
    },
  };
}

/**
 * Jalankan ulang pipeline filter terhadap kumpulan rawPoints untuk perbandingan / tuning parameter.
 */
export function filterRawTrack(
  rawPoints: GeoPoint[],
  config: TrackingConfig = TRACKING_CONFIG
): TrackFilterBatchResult {
  let state = createInitialFilterState();
  const filteredPoints: GeoPoint[] = [];
  const rejected: Array<{ point: GeoPoint; reason: FilterRejectionReason }> = [];

  for (const pt of rawPoints) {
    const res = evaluateAndFilterPoint(state, pt, config);
    state = res.nextState;
    if (res.accepted && res.filteredPoint) {
      filteredPoints.push(res.filteredPoint);
    } else if (res.reason) {
      rejected.push({ point: pt, reason: res.reason });
    }
  }

  return {
    rawPoints,
    filteredPoints,
    stats: state.stats,
    rejected,
  };
}

/** Hitung total jarak (km) murni dari rangkaian titik terfilter, bukan titik mentah. */
export function computeFilteredDistanceKm(filteredPoints: GeoPoint[]): number {
  if (filteredPoints.length < 2) return 0;
  let totalMeters = 0;
  for (let i = 1; i < filteredPoints.length; i++) {
    const a = filteredPoints[i - 1];
    const b = filteredPoints[i];
    totalMeters += haversineMeters(a.lat, a.lng, b.lat, b.lng);
  }
  return totalMeters / 1000;
}

/** Hitung kecepatan segmen (km/j) murni dari dua titik berurutan yang sudah terfilter. */
export function computeFilteredSegmentSpeedKmh(
  prev: GeoPoint,
  curr: GeoPoint,
  maxSpeedMs: number = TRACKING_CONFIG.maxSpeedMs
): number {
  const dtSec = (curr.timestamp - prev.timestamp) / 1000;
  if (dtSec <= 0) return 0;
  const distM = haversineMeters(prev.lat, prev.lng, curr.lat, curr.lng);
  const speedMs = Math.min(maxSpeedMs, distM / dtSec);
  const kmh = speedMs * 3.6;
  return kmh < 1.2 ? 0 : Math.min(180, kmh);
}
