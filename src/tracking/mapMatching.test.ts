import test from 'node:test';
import assert from 'node:assert/strict';
import polyline from '@mapbox/polyline';
import type { GeoPoint } from '../types/models.ts';
import {
  buildMonotonicTimestampsSec,
  matchFilteredTrack,
  splitIntoBatches,
} from './mapMatching.ts';

function generateTrack(count: number, startMs = 1_700_000_000_000): GeoPoint[] {
  const pts: GeoPoint[] = [];
  for (let i = 0; i < count; i++) {
    pts.push({
      lat: -6.22 + i * 0.00012,
      lng: 106.82 + i * 0.0001,
      timestamp: startMs + i * 2000,
      accuracy: 8,
    });
  }
  return pts;
}

test('splitIntoBatches membagi >100 titik menjadi batch <=90 dengan overlap', () => {
  const pts = generateTrack(210);
  const batches = splitIntoBatches(pts, 90, 5);
  assert.ok(batches.length >= 3);
  for (const b of batches) {
    assert.ok(b.length <= 90, `Ukuran batch ${b.length} melebihi 90`);
    assert.ok(b.length >= 4);
  }
  assert.deepEqual(batches[0].slice(-5), batches[1].slice(0, 5));
});

test('buildMonotonicTimestampsSec menjamin timestamp selalu naik monoton', () => {
  const pts: GeoPoint[] = [
    { lat: -6.2, lng: 106.8, timestamp: 1_700_000_005_100 },
    { lat: -6.2001, lng: 106.8, timestamp: 1_700_000_005_300 },
    { lat: -6.2002, lng: 106.8, timestamp: 1_700_000_004_000 },
  ];
  const ts = buildMonotonicTimestampsSec(pts);
  assert.ok(ts[1] > ts[0]);
  assert.ok(ts[2] > ts[1]);
});

test('matchFilteredTrack mem-batch API, memakai cache, & fallback jika gagal', async () => {
  const pts = generateTrack(110);
  let fetchCalls = 0;
  const origFetch = globalThis.fetch;

  globalThis.fetch = (async () => {
    fetchCalls++;
    const encoded = polyline.encode([
      [-6.22, 106.82],
      [-6.225, 106.825],
      [-6.23, 106.83],
    ]);
    return new Response(
      JSON.stringify({
        code: 'Ok',
        matchings: [{ distance: 1200, geometry: encoded, confidence: 0.9 }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const first = await matchFilteredTrack(pts, 3000, {
      rateLimitDelayMs: 0,
      batchSize: 90,
    });
    assert.equal(first.snappedToRoad, true);
    assert.equal(first.batchesCount, 2);
    assert.equal(fetchCalls, 2);

    const second = await matchFilteredTrack(pts, 3000, {
      rateLimitDelayMs: 0,
      batchSize: 90,
    });
    assert.equal(second.fromCache, true);
    assert.equal(fetchCalls, 2);
  } finally {
    globalThis.fetch = origFetch;
  }

  const offroadPts = generateTrack(12, 1_700_001_000_000);
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ code: 'NoMatch' }), { status: 200 })) as typeof fetch;

  try {
    const fallback = await matchFilteredTrack(offroadPts, 3000, {
      skipCache: true,
      rateLimitDelayMs: 0,
    });
    assert.equal(fallback.snappedToRoad, false);
    assert.equal(fallback.coords.length, offroadPts.length);
  } finally {
    globalThis.fetch = origFetch;
  }
});
