import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFuelLogs,
  computePeriodStatsSummary,
  computeReminderDueOdometer,
  computeVehicleStats,
  estimateRemainingFuel,
  estimateTripFuelAndCost,
  getAvailableStatsMonths,
  getDefaultKmPerLiter,
  getReminderBaseOdometer,
  getTripDistanceAfterMs,
  sortRemindersByNearest,
} from './calculations.ts';
import type {
  ExpenseLog,
  FuelLog,
  Reminder,
  TripRecord,
  Vehicle,
} from '../types/models.ts';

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

test('getAvailableStatsMonths menyertakan 6 bulan terakhir + bulan historis yang punya data, urut terbaru dulu', () => {
  const now = new Date(2026, 11, 7); // 7 Des 2026
  const fuelLogs: FuelLog[] = [
    {
      id: 'f-old',
      vehicleId: 'v1',
      date: new Date(2026, 2, 15, 10, 0).toISOString(), // Mar 2026
      odometer: 1000,
      liters: 4,
      pricePerLiter: 12950,
      totalCost: 51800,
      fuelType: 'Pertamax',
      stationName: 'SPBU',
      isFullTank: true,
      isMissedPrevious: false,
      createdAt: '2026-03-15T03:00:00.000Z',
      updatedAt: '2026-03-15T03:00:00.000Z',
    },
  ];
  const expenses: ExpenseLog[] = [
    {
      id: 'e1',
      vehicleId: 'v1',
      date: new Date(2026, 10, 20, 12, 0).toISOString(), // Nov 2026
      category: 'Servis',
      title: 'Ganti Oli',
      amount: 75000,
      createdAt: '2026-11-20T05:00:00.000Z',
      updatedAt: '2026-11-20T05:00:00.000Z',
    },
  ];
  const trips: TripRecord[] = [];

  const options = getAvailableStatsMonths(fuelLogs, expenses, trips, now);
  assert.equal(options[0].key, '2026-12');
  assert.equal(options[0].hasData, false);
  assert.ok(options.some((o) => o.key === '2026-11' && o.hasData));
  assert.equal(options[options.length - 1].key, '2026-03');
  assert.equal(options[options.length - 1].hasData, true);
});

test('computePeriodStatsSummary memfilter statistik bulanan tanpa merusak interval Full Tank lintas bulan', () => {
  const vehicle: Vehicle = {
    id: 'v1',
    name: 'Honda Beat',
    brandModel: 'Honda Beat 2024',
    plateNumber: 'B 1234',
    type: 'motorcycle',
    fuelType: 'Pertamax',
    tankCapacity: 4.2,
    initialOdometer: 1000,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };

  const fuelLogs: FuelLog[] = [
    {
      id: 'f-nov',
      vehicleId: 'v1',
      date: new Date(2026, 10, 25, 9, 0).toISOString(), // Nov 2026
      odometer: 1000,
      liters: 4,
      pricePerLiter: 12000,
      totalCost: 48000,
      fuelType: 'Pertamax',
      stationName: 'SPBU A',
      isFullTank: true,
      isMissedPrevious: false,
      createdAt: '2026-11-25T02:00:00.000Z',
      updatedAt: '2026-11-25T02:00:00.000Z',
    },
    {
      id: 'f-dec',
      vehicleId: 'v1',
      date: new Date(2026, 11, 5, 9, 0).toISOString(), // Des 2026 (200 km / 4 L = 50 km/L)
      odometer: 1200,
      liters: 4,
      pricePerLiter: 13000,
      totalCost: 52000,
      fuelType: 'Pertamax',
      stationName: 'SPBU B',
      isFullTank: true,
      isMissedPrevious: false,
      createdAt: '2026-12-05T02:00:00.000Z',
      updatedAt: '2026-12-05T02:00:00.000Z',
    },
  ];

  const expenses: ExpenseLog[] = [
    {
      id: 'e-nov',
      vehicleId: 'v1',
      date: new Date(2026, 10, 28, 10, 0).toISOString(),
      category: 'Servis',
      title: 'Ganti Oli',
      amount: 80000,
      createdAt: '2026-11-28T03:00:00.000Z',
      updatedAt: '2026-11-28T03:00:00.000Z',
    },
    {
      id: 'e-dec',
      vehicleId: 'v1',
      date: new Date(2026, 11, 6, 10, 0).toISOString(),
      category: 'Cuci',
      title: 'Cuci Motor',
      amount: 20000,
      createdAt: '2026-12-06T03:00:00.000Z',
      updatedAt: '2026-12-06T03:00:00.000Z',
    },
  ];

  const trips: TripRecord[] = [
    {
      id: 't-oct',
      vehicleId: 'v1',
      title: 'Trip Oktober',
      category: 'Pribadi',
      startedAt: new Date(2026, 9, 12, 8, 0).toISOString(),
      endedAt: new Date(2026, 9, 12, 8, 30).toISOString(),
      durationSec: 1800,
      distanceKm: 18.4,
      avgSpeedKmh: 36.8,
      maxSpeedKmh: 55,
      estimatedFuelLiters: 0.41,
      estimatedCost: 5300,
      encodedPolyline: '',
      createdAt: '2026-10-12T01:30:00.000Z',
      updatedAt: '2026-10-12T01:30:00.000Z',
    },
    {
      id: 't-dec',
      vehicleId: 'v1',
      title: 'Trip Setelah Isi BBM',
      category: 'Pribadi',
      startedAt: new Date(2026, 11, 6, 15, 0).toISOString(),
      endedAt: new Date(2026, 11, 6, 15, 30).toISOString(),
      durationSec: 1800,
      distanceKm: 15,
      avgSpeedKmh: 30,
      maxSpeedKmh: 50,
      estimatedFuelLiters: 0.3,
      estimatedCost: 3900,
      encodedPolyline: '',
      createdAt: '2026-12-06T08:30:00.000Z',
      updatedAt: '2026-12-06T08:30:00.000Z',
    },
  ];

  const computedFuelLogs = computeFuelLogs(fuelLogs);
  const overallStats = computeVehicleStats(vehicle, fuelLogs, expenses, trips);

  const allSummary = computePeriodStatsSummary({
    monthKey: 'all',
    overallStats,
    computedFuelLogs,
    expenses,
    trips,
  });
  assert.equal(allSummary.totalCost, 200000);
  assert.equal(allSummary.fillUpCount, 2);
  assert.equal(allSummary.tripCount, 2);

  // December: 52k BBM + 20k Cuci = 72k, 50 km/L preserved from Nov->Dec interval, 200 km + 15 km after-fuel trip = 215 km
  const decSummary = computePeriodStatsSummary({
    monthKey: '2026-12',
    overallStats,
    computedFuelLogs,
    expenses,
    trips,
  });
  assert.equal(decSummary.totalFuelCost, 52000);
  assert.equal(decSummary.totalOtherCost, 20000);
  assert.equal(decSummary.totalCost, 72000);
  assert.equal(decSummary.fillUpCount, 1);
  assert.equal(decSummary.avgKmPerLiter, 50);
  assert.equal(decSummary.bestKmPerLiter, 50);
  assert.equal(decSummary.totalDistanceKm, 215);
  assert.equal(decSummary.tripCount, 1);

  // October: no fuel logs, only 18.4 km GPS trip -> distance falls back to GPS trip km
  const octSummary = computePeriodStatsSummary({
    monthKey: '2026-10',
    overallStats,
    computedFuelLogs,
    expenses,
    trips,
  });
  assert.equal(octSummary.totalCost, 0);
  assert.equal(octSummary.fillUpCount, 0);
  assert.equal(octSummary.tripCount, 1);
  assert.equal(octSummary.tripDistanceKm, 18.4);
  assert.equal(octSummary.totalDistanceKm, 18);
});

test('getTripDistanceAfterMs hanya menghitung jarak setelah waktu isi BBM bila trip melintasi waktu anchor', () => {
  const trip: TripRecord = {
    id: 't-straddle',
    vehicleId: 'v1',
    title: 'Trip Lewat SPBU',
    category: 'Pribadi',
    startedAt: '2026-12-07T07:00:00.000Z',
    endedAt: '2026-12-07T07:30:00.000Z',
    durationSec: 1800,
    distanceKm: 15,
    avgSpeedKmh: 30,
    maxSpeedKmh: 55,
    estimatedFuelLiters: 0.33,
    estimatedCost: 4300,
    encodedPolyline: '',
    telemetry: [
      [0, 0, 20, null],
      [600, 5, 30, null],
      [1800, 15, 30, null],
    ],
    createdAt: '2026-12-07T07:30:00.000Z',
    updatedAt: '2026-12-07T07:30:00.000Z',
  };

  // Refuel at 07:10 (600s -> 5 km traveled before refuel, 10 km after refuel)
  const anchorMs = Date.parse('2026-12-07T07:10:00.000Z');
  assert.equal(getTripDistanceAfterMs(trip, anchorMs), 10);
  // Refuel after trip ended -> 0 km
  assert.equal(getTripDistanceAfterMs(trip, Date.parse('2026-12-07T07:35:00.000Z')), 0);
  // Refuel before trip started -> full 15 km
  assert.equal(getTripDistanceAfterMs(trip, Date.parse('2026-12-07T06:50:00.000Z')), 15);
});

test('estimateRemainingFuel menghitung sisa tangki, estimasi jarak, dan status berdasarkan Full Tank, parsial, dan trip GPS', () => {
  const motor: Vehicle = {
    id: 'v1',
    name: 'Honda Beat',
    brandModel: 'Honda Beat 2024',
    plateNumber: 'B 1234',
    type: 'motorcycle',
    fuelType: 'Pertamax',
    tankCapacity: 4.2,
    initialOdometer: 1000,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  };

  // Empty fuel history returns unknown status gracefully
  const emptyEst = estimateRemainingFuel({
    vehicle: motor,
    fuelLogs: [],
    expenses: [],
    trips: [],
    avgKmPerLiter: null,
  });
  assert.ok(emptyEst);
  assert.equal(emptyEst.hasFuelHistory, false);
  assert.equal(emptyEst.status, 'unknown');

  // Full Tank 4.2 L at odo 1000, followed by 45 km trip + 45 km live trip = 90 km at 45 km/L => 2.0 L used => 2.2 L left (~52%, ok)
  const fullLog: FuelLog = {
    id: 'f1',
    vehicleId: 'v1',
    date: '2026-12-07T01:00:00.000Z',
    odometer: 1000,
    liters: 3.5,
    pricePerLiter: 12950,
    totalCost: 45325,
    fuelType: 'Pertamax',
    stationName: 'SPBU',
    isFullTank: true,
    isMissedPrevious: false,
    createdAt: '2026-12-07T01:00:00.000Z',
    updatedAt: '2026-12-07T01:00:00.000Z',
  };
  const postTrip: TripRecord = {
    id: 't1',
    vehicleId: 'v1',
    title: 'Kerja',
    category: 'Kerja',
    startedAt: '2026-12-07T02:00:00.000Z',
    endedAt: '2026-12-07T03:00:00.000Z',
    durationSec: 3600,
    distanceKm: 45,
    avgSpeedKmh: 45,
    maxSpeedKmh: 65,
    estimatedFuelLiters: 1,
    estimatedCost: 12950,
    encodedPolyline: '',
    createdAt: '2026-12-07T03:00:00.000Z',
    updatedAt: '2026-12-07T03:00:00.000Z',
  };

  const est = estimateRemainingFuel({
    vehicle: motor,
    fuelLogs: [fullLog],
    expenses: [],
    trips: [postTrip],
    avgKmPerLiter: null,
    liveTripDistanceKm: 45,
  });
  assert.ok(est);
  assert.equal(est.hasFuelHistory, true);
  assert.equal(est.efficiencySource, 'default');
  assert.equal(est.kmPerLiterUsed, 45);
  assert.equal(est.distanceSinceLastFuelKm, 90);
  assert.equal(est.fuelUsedSinceLastFuelLiters, 2);
  assert.equal(est.remainingLiters, 2.2);
  assert.equal(est.remainingPct, 52);
  assert.equal(est.estimatedRangeKm, 99);
  assert.equal(est.status, 'ok');

  // High mileage after full tank triggers critical status (<= 20%)
  const criticalEst = estimateRemainingFuel({
    vehicle: motor,
    fuelLogs: [fullLog],
    expenses: [],
    trips: [{ ...postTrip, distanceKm: 162 }], // 162 / 45 = 3.6 L used -> 0.6 L left (14%)
    avgKmPerLiter: 45,
  });
  assert.ok(criticalEst);
  assert.equal(criticalEst.efficiencySource, 'measured');
  assert.equal(criticalEst.remainingLiters, 0.6);
  assert.equal(criticalEst.remainingPct, 14);
  assert.equal(criticalEst.status, 'critical');
});
