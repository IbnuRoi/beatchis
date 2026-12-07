import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeReminderDueOdometer,
  estimateTripFuelAndCost,
  getDefaultKmPerLiter,
  getReminderBaseOdometer,
  sortRemindersByNearest,
} from './calculations.ts';
import type { Reminder } from '../types/models.ts';

test('getDefaultKmPerLiter memakai 45 km/L untuk motor dan 12 km/L untuk mobil', () => {
  assert.equal(getDefaultKmPerLiter('motorcycle'), 45);
  assert.equal(getDefaultKmPerLiter('car'), 12);
  assert.equal(getDefaultKmPerLiter(undefined), 12);
});

test('estimateTripFuelAndCost memakai default motor 45 km/L saat avgKmPerLiter null', () => {
  const res = estimateTripFuelAndCost({
    distanceKm: 16.69,
    avgKmPerLiter: null,
    lastPricePerLiter: 15950,
    vehicleType: 'motorcycle',
  });
  assert.equal(res.isFallbackEfficiency, true);
  assert.equal(res.kmPerLiterUsed, 45);
  assert.equal(res.estimatedFuelLiters, 0.37);
  assert.equal(res.estimatedCost, 5916);
});

test('estimateTripFuelAndCost memakai avgKmPerLiter aktual bila tersedia dan tidak melebihkan pembulatan liter pada trip pendek', () => {
  const shortTrip = estimateTripFuelAndCost({
    distanceKm: 1.64,
    avgKmPerLiter: null,
    lastPricePerLiter: 10000,
    vehicleType: 'motorcycle',
  });
  assert.equal(shortTrip.estimatedFuelLiters, 0.04);
  assert.equal(shortTrip.estimatedCost, 364);

  const measuredTrip = estimateTripFuelAndCost({
    distanceKm: 30,
    avgKmPerLiter: 50,
    lastPricePerLiter: 10000,
    vehicleType: 'motorcycle',
  });
  assert.equal(measuredTrip.isFallbackEfficiency, false);
  assert.equal(measuredTrip.estimatedFuelLiters, 0.6);
  assert.equal(measuredTrip.estimatedCost, 6000);
});

test('computeReminderDueOdometer & getReminderBaseOdometer menghitung target otomatis dari interval', () => {
  assert.equal(computeReminderDueOdometer(1200, 2000), 3200);
  assert.equal(computeReminderDueOdometer(1200, 0), null);
  assert.equal(getReminderBaseOdometer(null, 1540), 1540);
  const existing: Reminder = {
    id: 'r1',
    vehicleId: 'v1',
    title: 'Ganti Oli',
    type: 'odometer',
    dueOdometer: 3000,
    intervalKm: 2000,
    lastCompletedOdometer: 1000,
    isCompleted: false,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };
  assert.equal(getReminderBaseOdometer(existing, 1800), 1000);
  assert.equal(computeReminderDueOdometer(getReminderBaseOdometer(existing, 1800), 2500), 3500);
});

test('sortRemindersByNearest mengurutkan servis dari yang paling dekat atau sudah lewat jatuh tempo', () => {
  const nowMs = Date.parse('2026-12-07T00:00:00.000Z');
  const makeRem = (patch: Partial<Reminder> & Pick<Reminder, 'id' | 'title' | 'type'>): Reminder => ({
    vehicleId: 'v1',
    isCompleted: false,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...patch,
  });

  const sorted = sortRemindersByNearest(
    [
      makeRem({ id: 'far', title: 'V-Belt', type: 'odometer', dueOdometer: 12000, intervalKm: 10000 }),
      makeRem({ id: 'done', title: 'Sudah Selesai', type: 'odometer', dueOdometer: 1500, isCompleted: true }),
      makeRem({ id: 'near', title: 'Oli Mesin', type: 'odometer', dueOdometer: 2300, intervalKm: 2000 }),
      makeRem({ id: 'dateSoon', title: 'Pajak STNK', type: 'date', dueDate: '2026-12-10T00:00:00.000Z' }),
      makeRem({ id: 'overdue', title: 'Oli Gardan', type: 'odometer', dueOdometer: 1950, intervalKm: 4000 }),
    ],
    2000,
    nowMs
  );

  assert.deepEqual(
    sorted.map((r) => r.id),
    ['overdue', 'dateSoon', 'near', 'far', 'done']
  );
});
