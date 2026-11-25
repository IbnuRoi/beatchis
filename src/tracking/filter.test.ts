import test from 'node:test';
import assert from 'node:assert/strict';
import type { GeoPoint } from '../types/models.ts';
import { TRACKING_CONFIG } from './config.ts';
import {
  createInitialFilterState,
  evaluateAndFilterPoint,
  filterRawTrack,
  haversineMeters,
} from './filter.ts';

function makePoint(
  overrides: Partial<GeoPoint> & { lat: number; lng: number; timestamp: number }
): GeoPoint {
  return {
    accuracy: 8,
    speed: 10,
    altitude: 25,
    ...overrides,
  };
}

test('1. membuang titik dengan accuracy > maxAccuracyMeters (25 m)', () => {
  const state = createInitialFilterState();
  const noisy = makePoint({ lat: -6.2, lng: 106.8, timestamp: 1000, accuracy: 38 });
  const r1 = evaluateAndFilterPoint(state, noisy);
  assert.equal(r1.accepted, false);
  assert.equal(r1.reason, 'poor_accuracy');
  assert.equal(r1.nextState.stats.rejectedPoorAccuracy, 1);

  const valid = makePoint({ lat: -6.2, lng: 106.8, timestamp: 2000, accuracy: 20 });
  const r2 = evaluateAndFilterPoint(r1.nextState, valid);
  assert.equal(r2.accepted, true);
  assert.equal(r2.nextState.stats.accepted, 1);
});

test('2. membuang jitter berbulu saat kendaraan diam (jarak < accuracy dan speed ~ 0)', () => {
  const baseLat = -6.22;
  const baseLng = 106.82;
  const raw: GeoPoint[] = [
    makePoint({ lat: baseLat, lng: baseLng, timestamp: 10_000, accuracy: 15, speed: 0 }),
    // Bergeser ~10 m ke utara dalam 2 detik saat berhenti (speed ~ 0, < accuracy 15 m)
    makePoint({ lat: baseLat + 0.00009, lng: baseLng, timestamp: 12_000, accuracy: 15, speed: 0.2 }),
    // Bergeser ~12 m ke timur saat berhenti (speed ~ 0, < accuracy 18 m)
    makePoint({ lat: baseLat, lng: baseLng + 0.00011, timestamp: 14_000, accuracy: 18, speed: 0.1 }),
  ];

  const result = filterRawTrack(raw);
  assert.equal(result.filteredPoints.length, 1);
  assert.equal(result.stats.rejectedStationary, 2);
});

test('3. membuang outlier kecepatan implisit (> 60 m/s) dan lompatan mendadak', () => {
  const startLat = -6.22;
  const startLng = 106.82;
  const raw: GeoPoint[] = [
    makePoint({ lat: startLat, lng: startLng, timestamp: 10_000, accuracy: 8, speed: 5 }),
    // Lompat ~1.1 km dalam 2 detik (~550 m/s >> 60 m/s)
    makePoint({ lat: startLat + 0.01, lng: startLng, timestamp: 12_000, accuracy: 10, speed: 12 }),
    // Lompat mendadak ~165 m dalam 3 detik dari 5 m/s (~55 m/s, deltaV/dt ~ 16.7 -> uji batas 180 m / 2.5s = 72 m/s, atau 160 m dalam 2.8 s = 57.1 m/s -> percepatan > 18 m/s2)
    makePoint({ lat: startLat + 0.00145, lng: startLng, timestamp: 12_800, accuracy: 10, speed: 8 }),
    // Gerak normal ~25 m dalam 2 detik (~12.5 m/s = 45 km/j)
    makePoint({ lat: startLat + 0.00022, lng: startLng, timestamp: 14_000, accuracy: 8, speed: 12 }),
  ];

  const result = filterRawTrack(raw);
  assert.equal(result.filteredPoints.length, 2);
  assert.equal(result.stats.rejectedOutlier, 2);
  assert.equal(result.rejected[0].reason, 'speed_outlier');
  assert.equal(result.rejected[1].reason, 'sudden_jump');
});

test('4. Kalman filter 2D menghaluskan penyimpangan lateral zig-zag berbasis accuracy', () => {
  const baseLat = -6.22;
  const baseLng = 106.82;
  const raw: GeoPoint[] = [];

  // Kendaraan melaju lurus ke timur (~11 m/detik), disisipi penyimpangan lateral +-12 m dengan accuracy buruk (24 m)
  for (let i = 0; i < 8; i++) {
    const lateralSign = i % 2 === 0 ? 1 : -1;
    const isNoisy = i > 0 && i < 7;
    raw.push(
      makePoint({
        lat: baseLat + (isNoisy ? lateralSign * 0.00011 : 0),
        lng: baseLng + i * 0.0001,
        timestamp: 10_000 + i * 1000,
        accuracy: isNoisy ? 24 : 4,
        speed: 11,
      })
    );
  }

  const result = filterRawTrack(raw);
  assert.equal(result.filteredPoints.length, 8);

  const rawMaxLateralM = Math.max(
    ...raw.slice(1, -1).map((p) => haversineMeters(baseLat, p.lng, p.lat, p.lng))
  );
  const filteredMaxLateralM = Math.max(
    ...result.filteredPoints
      .slice(1, -1)
      .map((p) => haversineMeters(baseLat, p.lng, p.lat, p.lng))
  );

  assert.ok(
    filteredMaxLateralM < rawMaxLateralM * 0.65,
    `Kalman harus meredam deviasi lateral (raw=${rawMaxLateralM.toFixed(1)}m, filtered=${filteredMaxLateralM.toFixed(1)}m)`
  );
});

test('5. konfigurasi ambang mudah di-tuning melalui parameter config kustom', () => {
  const strict = { ...TRACKING_CONFIG, maxAccuracyMeters: 10 };
  const raw: GeoPoint[] = [
    makePoint({ lat: -6.22, lng: 106.82, timestamp: 1000, accuracy: 15 }),
    makePoint({ lat: -6.2202, lng: 106.82, timestamp: 3000, accuracy: 8 }),
  ];

  const res = filterRawTrack(raw, strict);
  assert.equal(res.filteredPoints.length, 1);
  assert.equal(res.stats.rejectedPoorAccuracy, 1);
});
