import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateTripFuelAndCost, getDefaultKmPerLiter } from './calculations.ts';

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
