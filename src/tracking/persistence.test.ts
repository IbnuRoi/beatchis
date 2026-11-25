import test from 'node:test';
import assert from 'node:assert/strict';
import type { ActiveTripState, GeoPoint } from '../types/models.ts';
import {
  computeFilteredDistanceKm,
  computeFilteredSegmentSpeedKmh,
  filterRawTrack,
} from './filter.ts';
import {
  createSerializedActiveTripStore,
  pickNewestRecoverableTrip,
  type NativeStorageAdapter,
} from './persistence.ts';

function makeTrip(id: string, updatedAt: number, count: number): ActiveTripState {
  const points: GeoPoint[] = [];
  for (let i = 0; i < count; i++) {
    points.push({
      lat: -6.22 + i * 0.0001,
      lng: 106.82,
      timestamp: 1_700_000_000_000 + i * 2000,
    });
  }
  return {
    id,
    vehicleId: 'veh-1',
    title: 'Uji Ketahanan',
    category: 'Pribadi',
    status: 'recording',
    startedAt: 1_700_000_000_000,
    pausedAccumulatedMs: 0,
    distanceKm: 0,
    currentSpeedKmh: 0,
    maxSpeedKmh: 0,
    points,
    updatedAt,
  };
}

test('serialized native store menjaga urutan penulisan tiap titik & pembersihan null', async () => {
  const backing = new Map<string, string>();
  const adapter: NativeStorageAdapter = {
    async get(key) {
      return backing.get(key) ?? null;
    },
    async set(key, value) {
      await new Promise((r) => setTimeout(r, 3));
      backing.set(key, value);
    },
    async remove(key) {
      await new Promise((r) => setTimeout(r, 1));
      backing.delete(key);
    },
  };

  const store = createSerializedActiveTripStore(adapter, 'test_active_trip');
  const t1 = makeTrip('trip-1', 1000, 1);
  const t2 = makeTrip('trip-1', 2000, 2);

  // Fire sequential incoming points back-to-back without awaiting individually
  const p1 = store.save(t1);
  const p2 = store.save(t2);
  await Promise.all([p1, p2]);

  const loaded = await store.load();
  assert.equal(loaded?.points.length, 2);
  assert.equal(loaded?.updatedAt, 2000);

  // Clear after concurrent write
  const p3 = store.save(makeTrip('trip-1', 3000, 3));
  const pClear = store.save(null);
  await Promise.all([p3, pClear]);
  assert.equal(await store.load(), null);
});

test('pickNewestRecoverableTrip memulihkan snapshot terbaru & menekan trip yang sudah dibatalkan', () => {
  const oldIdb = makeTrip('trip-1', 1000, 2);
  const newerNative = makeTrip('trip-1', 2500, 5);

  const recovered = pickNewestRecoverableTrip(oldIdb, newerNative, [], false);
  assert.equal(recovered?.points.length, 5);

  // Suppressed if dismissed or pendingClear
  assert.equal(pickNewestRecoverableTrip(oldIdb, newerNative, ['trip-1'], false), null);
  assert.equal(pickNewestRecoverableTrip(oldIdb, newerNative, [], true), null);
});

test('jarak dan kecepatan dihitung dari jalur terfilter, bukan titik mentah ber-noise', () => {
  const raw: GeoPoint[] = [
    { lat: -6.22, lng: 106.82, timestamp: 10_000, accuracy: 8, speed: 0 },
    // Titik liar accuracy buruk (45m) melompat 120m (harus dibuang filter!)
    { lat: -6.2211, lng: 106.82, timestamp: 12_000, accuracy: 45, speed: 50 },
    // Titik valid berjarak ~22 m setelah 2 detik
    { lat: -6.2202, lng: 106.82, timestamp: 14_000, accuracy: 6, speed: 5.5 },
  ];

  const { filteredPoints } = filterRawTrack(raw);
  assert.equal(filteredPoints.length, 2);

  const rawDistKm = computeFilteredDistanceKm(raw);
  const filteredDistKm = computeFilteredDistanceKm(filteredPoints);
  assert.ok(filteredDistKm < rawDistKm * 0.35, 'Jarak terfilter tidak boleh ikut menggelembung oleh outlier mentah');

  const speedKmh = computeFilteredSegmentSpeedKmh(filteredPoints[0], filteredPoints[1]);
  assert.ok(speedKmh > 10 && speedKmh < 40, `Kecepatan terfilter wajar (~20 km/j), dapat ${speedKmh}`);
});
