import test from 'node:test';
import assert from 'node:assert/strict';
import type { GeoPoint } from '../types/models.ts';
import { buildTripGeoJson, buildTripGpx } from './exportTrack.ts';

const rawPts: GeoPoint[] = [
  { lat: -6.22, lng: 106.82, timestamp: 1_700_000_000_000, accuracy: 9, altitude: 30, speed: 5 },
  { lat: -6.221, lng: 106.821, timestamp: 1_700_000_005_000, accuracy: 40, altitude: 31, speed: 6 },
];
const filteredPts: GeoPoint[] = [
  { lat: -6.22, lng: 106.82, timestamp: 1_700_000_000_000, accuracy: 9, altitude: 30, speed: 5 },
  { lat: -6.2205, lng: 106.8205, timestamp: 1_700_000_005_000, accuracy: 7, altitude: 30, speed: 5 },
];
const snapped: [number, number][] = [
  [-6.22, 106.82],
  [-6.2206, 106.8206],
];

test('buildTripGpx menghasilkan XML GPX 1.1 valid dengan layer Snapped, Filtered, & Raw', () => {
  const gpx = buildTripGpx({
    title: 'Trip Kantor & Tol <Pagi>',
    startedAtIso: '2026-11-25T02:00:00.000Z',
    distanceKm: 1.25,
    rawPoints: rawPts,
    filteredPoints: filteredPts,
    snappedCoords: snapped,
  });

  assert.ok(gpx.includes('<gpx version="1.1"'));
  assert.ok(gpx.includes('Trip Kantor &amp; Tol &lt;Pagi&gt; (Snapped)'));
  assert.ok(gpx.includes('(Filtered)'));
  assert.ok(gpx.includes('(Raw)'));
  assert.ok(gpx.includes('<accuracy>40.0</accuracy>'));
});

test('buildTripGeoJson menghasilkan FeatureCollection dengan koordinat [lng, lat] dan accuracy', () => {
  const jsonStr = buildTripGeoJson({
    title: 'Trip Uji',
    startedAtIso: '2026-11-25T02:00:00.000Z',
    distanceKm: 1.25,
    rawPoints: rawPts,
    filteredPoints: filteredPts,
    snappedCoords: snapped,
  });

  const parsed = JSON.parse(jsonStr) as {
    type: string;
    features: Array<{ properties: Record<string, unknown>; geometry: { type: string; coordinates: unknown } }>;
  };

  assert.equal(parsed.type, 'FeatureCollection');
  const snappedLine = parsed.features.find((f) => f.properties.layer === 'snapped');
  assert.ok(snappedLine);
  assert.deepEqual((snappedLine.geometry.coordinates as number[][])[0], [106.82, -6.22]);

  const rawPoint2 = parsed.features.find(
    (f) => f.properties.layer === 'raw_point' && f.properties.index === 2
  );
  assert.equal(rawPoint2?.properties.accuracyMeters, 40);
});
