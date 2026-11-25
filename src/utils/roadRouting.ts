import { TRACKING_CONFIG } from '../tracking/config';
import {
  matchFilteredTrack,
  type MapMatchCacheAdapter,
  type RoadRouteResult,
  type TrackLayerMode,
} from '../tracking/mapMatching';
import type { GeoPoint } from '../types/models';
import { getMapMatchCacheEntry, setMapMatchCacheEntry } from './db';

export type { RoadRouteResult, TrackLayerMode };

const indexedDbCacheAdapter: MapMatchCacheAdapter = {
  get: getMapMatchCacheEntry,
  set: (entry) => setMapMatchCacheEntry(entry, TRACKING_CONFIG.mapMatchCacheMaxEntries),
};

export async function resolveRoadRouteAndDistance(
  filteredPoints: GeoPoint[],
  timeoutMs: number = TRACKING_CONFIG.mapMatchTimeoutMs,
  options?: {
    skipCache?: boolean;
    rateLimitDelayMs?: number;
    batchSize?: number;
  }
): Promise<RoadRouteResult> {
  return matchFilteredTrack(filteredPoints, timeoutMs, {
    ...options,
    cacheAdapter: indexedDbCacheAdapter,
  });
}
