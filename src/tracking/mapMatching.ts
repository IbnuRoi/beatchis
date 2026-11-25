import polyline from '@mapbox/polyline';
import type { GeoPoint } from '../types/models.ts';
import { TRACKING_CONFIG } from './config.ts';
import { haversineMeters } from './filter.ts';

export type TrackLayerMode = 'snapped' | 'filtered' | 'raw';

export interface RoadRouteResult {
  distanceKm: number;
  encodedPolyline: string;
  coords: [number, number][];
  snappedToRoad: boolean;
  fromCache?: boolean;
  batchesCount?: number;
}

export interface MapMatchCacheEntry {
  key: string;
  distanceKm: number;
  encodedPolyline: string;
  snappedToRoad: boolean;
  cachedAt: number;
}

export interface MapMatchCacheAdapter {
  get: (key: string) => Promise<MapMatchCacheEntry | null>;
  set: (entry: MapMatchCacheEntry) => Promise<void>;
}

const memoryCache = new Map<string, RoadRouteResult>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function haversineKmLocal(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  return haversineMeters(lat1, lng1, lat2, lng2) / 1000;
}

export function sumCoordsKm(coords: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += haversineKmLocal(
      coords[i - 1][0],
      coords[i - 1][1],
      coords[i][0],
      coords[i][1]
    );
  }
  return total;
}

export function deduplicateClosePoints(
  points: GeoPoint[],
  minMeters = 3
): GeoPoint[] {
  if (points.length <= 1) return [...points];
  const minKm = minMeters / 1000;
  const out: GeoPoint[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = out[out.length - 1];
    const p = points[i];
    if (
      haversineKmLocal(prev.lat, prev.lng, p.lat, p.lng) >= minKm ||
      i === points.length - 1
    ) {
      out.push(p);
    }
  }
  return out;
}

/**
 * Bagi array titik terfilter menjadi batch berurutan dengan ukuran maksimal `batchSize`
 * dan overlap `overlap` titik agar sambungan antar segmen mulus.
 */
export function splitIntoBatches<T>(
  items: T[],
  batchSize: number = TRACKING_CONFIG.mapMatchBatchSize,
  overlap: number = TRACKING_CONFIG.mapMatchBatchOverlap
): T[][] {
  if (items.length === 0) return [];
  if (items.length <= batchSize) return [items];

  const safeBatchSize = Math.max(4, Math.min(100, batchSize));
  const safeOverlap = Math.max(0, Math.min(safeBatchSize - 2, overlap));
  const step = Math.max(1, safeBatchSize - safeOverlap);

  const batches: T[][] = [];
  for (let start = 0; start < items.length; start += step) {
    const end = Math.min(items.length, start + safeBatchSize);
    batches.push(items.slice(start, end));
    if (end >= items.length) break;
  }
  return batches;
}

/**
 * Hasilkan timestamp integer detik yang monoton naik (syarat HMM OSRM /match).
 */
export function buildMonotonicTimestampsSec(points: GeoPoint[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const rawSec = Math.floor((points[i].timestamp || Date.now()) / 1000);
    const prevSec = i > 0 ? out[i - 1] : rawSec - 1;
    out.push(Math.max(rawSec, prevSec + 1));
  }
  return out;
}

export function computeTrackCacheKey(
  points: GeoPoint[],
  provider: 'osrm' | 'valhalla' = TRACKING_CONFIG.mapMatchingProvider
): string {
  let hash = 2166136261;
  const step = Math.max(1, Math.floor(points.length / 120));
  for (let i = 0; i < points.length; i += step) {
    const p = points[i];
    const token = `${p.lat.toFixed(5)},${p.lng.toFixed(5)},${Math.round((p.timestamp || 0) / 1000)}|`;
    for (let j = 0; j < token.length; j++) {
      hash ^= token.charCodeAt(j);
      hash = Math.imul(hash, 16777619);
    }
  }
  const last = points[points.length - 1];
  const tail = `${points.length}:${last.lat.toFixed(5)},${last.lng.toFixed(5)}`;
  for (let j = 0; j < tail.length; j++) {
    hash ^= tail.charCodeAt(j);
    hash = Math.imul(hash, 16777619);
  }
  return `${provider}:${points.length}:${(hash >>> 0).toString(16)}`;
}

function mergeBatchCoords(
  accumulated: [number, number][],
  incoming: [number, number][]
): void {
  if (incoming.length === 0) return;
  if (accumulated.length === 0) {
    accumulated.push(...incoming);
    return;
  }

  const tail = accumulated[accumulated.length - 1];
  let startIdx = 0;
  let closestIdx = 0;
  let closestKm = Infinity;
  const scanLimit = Math.min(incoming.length, 30);
  for (let i = 0; i < scanLimit; i++) {
    const d = haversineKmLocal(tail[0], tail[1], incoming[i][0], incoming[i][1]);
    if (d < closestKm) {
      closestKm = d;
      closestIdx = i;
    }
  }
  if (closestKm < 0.03) {
    startIdx = closestIdx + 1;
  }

  for (let i = startIdx; i < incoming.length; i++) {
    const c = incoming[i];
    const last = accumulated[accumulated.length - 1];
    if (!last || last[0] !== c[0] || last[1] !== c[1]) {
      accumulated.push(c);
    }
  }
}

async function matchBatchWithOsrm(
  batch: GeoPoint[],
  timeoutMs: number
): Promise<{ coords: [number, number][]; distanceKm: number; confidence: number } | null> {
  const coordStr = batch.map((p) => `${p.lng},${p.lat}`).join(';');
  const radiuses = batch
    .map((p) =>
      Math.min(
        TRACKING_CONFIG.mapMatchRadiusMaxMeters,
        Math.max(TRACKING_CONFIG.mapMatchRadiusMinMeters, Math.round(p.accuracy ?? 25))
      )
    )
    .join(';');
  const timestamps = buildMonotonicTimestampsSec(batch).join(';');

  const url = `${TRACKING_CONFIG.osrmMatchBaseUrl}/${coordStr}?overview=full&geometries=polyline&gaps=ignore&tidy=true&radiuses=${radiuses}&timestamps=${timestamps}`;
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return null;

  const data = (await res.json()) as {
    code?: string;
    matchings?: { distance?: number; geometry?: string; confidence?: number }[];
  };

  if (data.code !== 'Ok' || !data.matchings || data.matchings.length === 0) {
    return null;
  }

  let totalDistM = 0;
  let minConfidence = 1;
  const merged: [number, number][] = [];

  for (const m of data.matchings) {
    if (typeof m.distance === 'number') totalDistM += m.distance;
    if (typeof m.confidence === 'number') {
      minConfidence = Math.min(minConfidence, m.confidence);
    }
    if (m.geometry) {
      const dec = polyline.decode(m.geometry);
      mergeBatchCoords(merged, dec);
    }
  }

  if (merged.length < 2 || totalDistM <= 0) return null;
  if (minConfidence < TRACKING_CONFIG.mapMatchMinConfidence) return null;

  return {
    coords: merged,
    distanceKm: totalDistM / 1000,
    confidence: minConfidence,
  };
}

async function matchBatchWithValhalla(
  batch: GeoPoint[],
  timeoutMs: number
): Promise<{ coords: [number, number][]; distanceKm: number } | null> {
  const shape = batch.map((p) => ({
    lat: p.lat,
    lon: p.lng,
    time: Math.floor((p.timestamp || Date.now()) / 1000),
    radius: Math.min(
      TRACKING_CONFIG.mapMatchRadiusMaxMeters,
      Math.max(TRACKING_CONFIG.mapMatchRadiusMinMeters, Math.round(p.accuracy ?? 25))
    ),
  }));

  const res = await fetch(TRACKING_CONFIG.valhallaTraceBaseUrl, {
    method: 'POST',
    signal: AbortSignal.timeout(timeoutMs),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      shape,
      costing: 'auto',
      shape_match: 'map_snap',
      filters: { attributes: ['edge.length', 'shape'], action: 'include' },
    }),
  });
  if (!res.ok) return null;

  const data = (await res.json()) as {
    trip?: {
      summary?: { length?: number };
      legs?: { shape?: string }[];
    };
  };
  const encoded = data.trip?.legs?.[0]?.shape;
  const distKm = data.trip?.summary?.length;
  if (!encoded || typeof distKm !== 'number' || distKm <= 0) return null;

  const coords = polyline.decode(encoded, 6);
  if (coords.length < 2) return null;
  return { coords, distanceKm: distKm };
}

export async function matchFilteredTrack(
  filteredPoints: GeoPoint[],
  timeoutMs: number = TRACKING_CONFIG.mapMatchTimeoutMs,
  options?: {
    skipCache?: boolean;
    rateLimitDelayMs?: number;
    batchSize?: number;
    cacheAdapter?: MapMatchCacheAdapter;
  }
): Promise<RoadRouteResult> {
  const deduped = deduplicateClosePoints(filteredPoints, 3);
  const fallbackCoords: [number, number][] = deduped.map((p) => [p.lat, p.lng]);
  const fallbackDist = Number(sumCoordsKm(fallbackCoords).toFixed(2));
  const fallbackEncoded = polyline.encode(fallbackCoords);

  if (deduped.length < TRACKING_CONFIG.mapMatchMinPoints) {
    return {
      distanceKm: fallbackDist,
      encodedPolyline: fallbackEncoded,
      coords: fallbackCoords,
      snappedToRoad: false,
    };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      distanceKm: fallbackDist,
      encodedPolyline: fallbackEncoded,
      coords: fallbackCoords,
      snappedToRoad: false,
    };
  }

  const cacheKey = computeTrackCacheKey(deduped);
  if (!options?.skipCache) {
    const inMem = memoryCache.get(cacheKey);
    if (inMem) {
      return { ...inMem, fromCache: true };
    }
    if (options?.cacheAdapter) {
      const persisted = await options.cacheAdapter.get(cacheKey);
      if (persisted && persisted.encodedPolyline) {
        const decoded = polyline.decode(persisted.encodedPolyline);
        if (decoded.length >= 2) {
          const restored: RoadRouteResult = {
            distanceKm: persisted.distanceKm,
            encodedPolyline: persisted.encodedPolyline,
            coords: decoded,
            snappedToRoad: persisted.snappedToRoad,
            fromCache: true,
          };
          memoryCache.set(cacheKey, restored);
          return restored;
        }
      }
    }
  }

  const batches = splitIntoBatches(
    deduped,
    options?.batchSize ?? TRACKING_CONFIG.mapMatchBatchSize,
    TRACKING_CONFIG.mapMatchBatchOverlap
  );
  const delayMs = options?.rateLimitDelayMs ?? TRACKING_CONFIG.mapMatchRateLimitDelayMs;

  const stitchedCoords: [number, number][] = [];
  let snappedBatchCount = 0;

  for (let i = 0; i < batches.length; i++) {
    if (i > 0 && delayMs > 0) {
      await sleep(delayMs);
    }

    const batch = batches[i];
    let matched: { coords: [number, number][]; distanceKm: number } | null = null;
    try {
      if (TRACKING_CONFIG.mapMatchingProvider === 'valhalla') {
        matched = await matchBatchWithValhalla(batch, timeoutMs);
      } else {
        matched = await matchBatchWithOsrm(batch, timeoutMs);
      }
    } catch {
      matched = null;
    }

    if (matched) {
      const batchRawKm = sumCoordsKm(batch.map((p) => [p.lat, p.lng]));
      if (
        batchRawKm <= 0.05 ||
        matched.distanceKm <= batchRawKm * TRACKING_CONFIG.mapMatchMaxDistanceRatio
      ) {
        snappedBatchCount++;
        mergeBatchCoords(stitchedCoords, matched.coords);
        continue;
      }
    }

    const batchFallbackCoords: [number, number][] = batch.map((p) => [p.lat, p.lng]);
    mergeBatchCoords(stitchedCoords, batchFallbackCoords);
  }

  if (snappedBatchCount === 0 || stitchedCoords.length < 2) {
    return {
      distanceKm: fallbackDist,
      encodedPolyline: fallbackEncoded,
      coords: fallbackCoords,
      snappedToRoad: false,
      batchesCount: batches.length,
    };
  }

  const finalDistanceKm = Number(sumCoordsKm(stitchedCoords).toFixed(2));
  const finalEncoded = polyline.encode(stitchedCoords);
  const result: RoadRouteResult = {
    distanceKm: finalDistanceKm > 0 ? finalDistanceKm : fallbackDist,
    encodedPolyline: finalEncoded || fallbackEncoded,
    coords: stitchedCoords,
    snappedToRoad: true,
    batchesCount: batches.length,
  };

  memoryCache.set(cacheKey, result);
  if (options?.cacheAdapter) {
    void options.cacheAdapter.set({
      key: cacheKey,
      distanceKm: result.distanceKm,
      encodedPolyline: result.encodedPolyline,
      snappedToRoad: true,
      cachedAt: Date.now(),
    });
  }

  return result;
}
