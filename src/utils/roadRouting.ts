import polyline from '@mapbox/polyline';
import type { GeoPoint } from '../types/models';
import { encodeGeoPoints, haversineKm } from './calculations';

export interface RoadRouteResult {
  distanceKm: number;
  encodedPolyline: string;
  coords: [number, number][];
  snappedToRoad: boolean;
}

function sumHaversineKm(coords: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += haversineKm(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]);
  }
  return total;
}

function downsampleWaypoints(points: GeoPoint[], maxPoints: number): GeoPoint[] {
  if (points.length <= maxPoints) return points;
  const out: GeoPoint[] = [points[0]];
  const step = (points.length - 1) / (maxPoints - 1);
  let lastIdx = 0;
  for (let i = 1; i < maxPoints - 1; i++) {
    const idx = Math.round(i * step);
    if (idx > lastIdx && idx < points.length - 1) {
      out.push(points[idx]);
      lastIdx = idx;
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/**
 * Routes a single sparse gap [from -> to] along OpenStreetMap drivable streets via OSRM.
 * Returns null if offline or unreachable so caller can retain raw GPS points safely.
 */
export async function routeRoadSegment(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  timeoutMs = 3500
): Promise<{ distanceKm: number; coords: [number, number][] } | null> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;

  try {
    const coordStr = `${from.lng},${from.lat};${to.lng},${to.lat}`;
    const url = `https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=full&geometries=polyline&continue_straight=true`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;

    const data = (await res.json()) as {
      code?: string;
      routes?: { distance?: number; geometry?: string }[];
    };
    const route = data.routes?.[0];
    if (data.code !== 'Ok' || !route || typeof route.distance !== 'number' || !route.geometry) {
      return null;
    }

    const decoded = polyline.decode(route.geometry);
    if (decoded.length < 2) return null;

    return {
      distanceKm: route.distance / 1000,
      coords: decoded,
    };
  } catch {
    return null;
  }
}

/**
 * Resolves the true street-network distance & road-snapped polyline for a completed trip.
 * 1. Tries OSRM Map-Matching (`/match/v1/driving`) for dense GPS traces.
 * 2. Falls back to OSRM Street Routing (`/route/v1/driving`) for sparse traces (e.g. start->end).
 * 3. Falls back cleanly to local Haversine segment distance if offline.
 */
export async function resolveRoadRouteAndDistance(
  points: GeoPoint[],
  timeoutMs = 5000
): Promise<RoadRouteResult> {
  const rawCoords: [number, number][] = points.map((p) => [p.lat, p.lng]);
  const fallbackDist = Number(sumHaversineKm(rawCoords).toFixed(2));
  const fallbackEncoded = encodeGeoPoints(points);

  if (points.length < 2) {
    return {
      distanceKm: fallbackDist,
      encodedPolyline: fallbackEncoded,
      coords: rawCoords,
      snappedToRoad: false,
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      distanceKm: fallbackDist,
      encodedPolyline: fallbackEncoded,
      coords: rawCoords,
      snappedToRoad: false,
    };
  }

  // Deduplicate virtually identical consecutive points (< 3m) before OSRM query
  const filtered: GeoPoint[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const prev = filtered[filtered.length - 1];
    const p = points[i];
    if (haversineKm(prev.lat, prev.lng, p.lat, p.lng) >= 0.003 || i === points.length - 1) {
      filtered.push(p);
    }
  }

  if (filtered.length < 2) {
    return {
      distanceKm: fallbackDist,
      encodedPolyline: fallbackEncoded,
      coords: rawCoords,
      snappedToRoad: false,
    };
  }

  // Check average spacing to decide between map-matching vs street routing
  let maxGapKm = 0;
  for (let i = 1; i < filtered.length; i++) {
    const g = haversineKm(
      filtered[i - 1].lat,
      filtered[i - 1].lng,
      filtered[i].lat,
      filtered[i].lng
    );
    if (g > maxGapKm) maxGapKm = g;
  }

  const sampled = downsampleWaypoints(filtered, 80);
  const coordStr = sampled.map((p) => `${p.lng},${p.lat}`).join(';');

  // 1) Try OSRM map-matching when we have at least 4 dense points
  if (sampled.length >= 4 && maxGapKm < 0.8) {
    try {
      const radiuses = sampled
        .map((p) => Math.min(45, Math.max(15, Math.round(p.accuracy ?? 25))))
        .join(';');
      const matchUrl = `https://router.project-osrm.org/match/v1/driving/${coordStr}?overview=full&geometries=polyline&gaps=ignore&tidy=true&radiuses=${radiuses}`;
      const res = await fetch(matchUrl, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const data = (await res.json()) as {
          code?: string;
          matchings?: { distance?: number; geometry?: string }[];
        };
        if (data.code === 'Ok' && data.matchings && data.matchings.length > 0) {
          let totalDistM = 0;
          const mergedCoords: [number, number][] = [];
          for (const m of data.matchings) {
            if (typeof m.distance === 'number') totalDistM += m.distance;
            if (m.geometry) {
              const dec = polyline.decode(m.geometry);
              for (const c of dec) {
                const last = mergedCoords[mergedCoords.length - 1];
                if (!last || last[0] !== c[0] || last[1] !== c[1]) {
                  mergedCoords.push(c);
                }
              }
            }
          }
          if (mergedCoords.length >= 2 && totalDistM > 0) {
            return {
              distanceKm: Number((totalDistM / 1000).toFixed(2)),
              encodedPolyline: polyline.encode(mergedCoords),
              coords: mergedCoords,
              snappedToRoad: true,
            };
          }
        }
      }
    } catch {
      // Fall through to OSRM /route
    }
  }

  // 2) Fallback: OSRM street routing across waypoints (handles sparse/start-end traces cleanly)
  try {
    const routePts = downsampleWaypoints(filtered, 25);
    const routeCoordStr = routePts.map((p) => `${p.lng},${p.lat}`).join(';');
    const routeUrl = `https://router.project-osrm.org/route/v1/driving/${routeCoordStr}?overview=full&geometries=polyline&continue_straight=false`;
    const res = await fetch(routeUrl, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const data = (await res.json()) as {
        code?: string;
        routes?: { distance?: number; geometry?: string }[];
      };
      const route = data.routes?.[0];
      if (data.code === 'Ok' && route && typeof route.distance === 'number' && route.geometry) {
        const decoded = polyline.decode(route.geometry);
        if (decoded.length >= 2) {
          return {
            distanceKm: Number((route.distance / 1000).toFixed(2)),
            encodedPolyline: route.geometry,
            coords: decoded,
            snappedToRoad: true,
          };
        }
      }
    }
  } catch {
    // Offline or timeout — keep local Haversine fallback
  }

  return {
    distanceKm: fallbackDist,
    encodedPolyline: fallbackEncoded,
    coords: rawCoords,
    snappedToRoad: false,
  };
}
