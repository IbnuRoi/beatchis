import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateMetaValueSize,
  validateReplaceAllBody,
  validateSyncMutations,
} from './validation.ts';

test('validateSyncMutations menolak payload invalid dan menerima mutasi valid', () => {
  const validVehicle = {
    id: 'veh-1',
    name: 'Beat',
    brandModel: 'Honda',
    plateNumber: 'B 1234',
    type: 'motorcycle',
    fuelType: 'Pertamax',
    tankCapacity: 4.2,
    initialOdometer: 1000,
    createdAt: '2026-11-25T00:00:00.000Z',
    updatedAt: '2026-11-25T00:00:00.000Z',
  };

  const okRes = validateSyncMutations([
    {
      id: 'mut-1',
      action: 'upsert',
      entity: 'vehicles',
      targetId: 'veh-1',
      queuedAt: Date.now(),
      payload: validVehicle,
    },
    {
      id: 'mut-2',
      action: 'delete',
      entity: 'trips',
      targetId: 'trip-1',
      queuedAt: Date.now(),
    },
  ]);
  assert.equal(okRes.ok, true);

  const badVehicleRes = validateSyncMutations([
    {
      id: 'mut-bad',
      action: 'upsert',
      entity: 'vehicles',
      targetId: 'veh-1',
      queuedAt: Date.now(),
      payload: { ...validVehicle, type: 'airplane' },
    },
  ]);
  assert.equal(badVehicleRes.ok, false);

  const oversized = Array.from({ length: 501 }, (_, idx) => ({
    id: `m-${idx}`,
    action: 'delete',
    entity: 'trips',
    targetId: `t-${idx}`,
    queuedAt: 1,
  }));
  const tooManyRes = validateSyncMutations(oversized);
  assert.equal(tooManyRes.ok, false);
});

test('validateReplaceAllBody memvalidasi struktur & batas item', () => {
  const badObj = validateReplaceAllBody(null);
  assert.equal(badObj.ok, false);

  const badFuel = validateReplaceAllBody({
    vehicles: [],
    fuelLogs: [{ id: 'f1', liters: -5 }],
  });
  assert.equal(badFuel.ok, false);

  const okEmpty = validateReplaceAllBody({ vehicles: [], fuelLogs: [] });
  assert.equal(okEmpty.ok, true);
});

test('validateMetaValueSize menolak objek meta melebihi 512 KB', () => {
  assert.equal(validateMetaValueSize({ ok: true }), true);
  assert.equal(validateMetaValueSize({ big: 'x'.repeat(520_000) }), false);
});
