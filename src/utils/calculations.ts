import polyline from '@mapbox/polyline';
import type {
  EfficiencyUnit,
  ExpenseLog,
  FuelLog,
  GeoPoint,
  Reminder,
  TripRecord,
  TripTelemetryPoint,
  Vehicle,
  VehicleType,
} from '../types/models';

export interface ComputedFuelLog extends FuelLog {
  tripDistanceKm: number | null;
  kmPerLiter: number | null;
  lPer100Km: number | null;
  costPerKm: number | null;
}

export interface VehicleStatsSummary {
  totalFuelCost: number;
  totalOtherCost: number;
  totalCost: number;
  totalLiters: number;
  totalDistanceKm: number;
  avgKmPerLiter: number | null;
  bestKmPerLiter: number | null;
  worstKmPerLiter: number | null;
  lastKmPerLiter: number | null;
  avgPricePerLiter: number | null;
  lastPricePerLiter: number | null;
  costPerKmFuel: number | null;
  costPerKmTotal: number | null;
  currentOdometer: number;
  tripsAddedToOdometerKm: number;
  thisMonthFuelCost: number;
  thisMonthOtherCost: number;
  thisMonthDistanceKm: number;
  fillUpCount: number;
  tripCount: number;
  totalTripDistanceKm: number;
}

export function formatIDR(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
}

export function formatIDRCompact(amount: number): string {
  if (amount >= 1_000_000) {
    return `Rp ${(amount / 1_000_000).toFixed(1).replace('.', ',')} jt`;
  }
  if (amount >= 1_000) {
    return `Rp ${Math.round(amount / 1_000)} rb`;
  }
  return formatIDR(amount);
}

export function formatNumber(num: number, decimals = 1): string {
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(num);
}

/**
 * Parse a decimal string that may use either `,` (iPhone ID/EU keyboard) or `.`
 * as the decimal separator.
 */
export function parseDecimalInput(raw: string): number {
  const cleaned = raw.trim().replace(/\s+/g, '').replace(',', '.');
  if (!cleaned || !/^\d*(?:\.\d*)?$/.test(cleaned) || cleaned === '.') {
    return NaN;
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

/**
 * Keep only digits and a single `,` or `.` decimal separator so users on iOS
 * keyboards (which only show `,`) and desktop keyboards can both type decimals naturally.
 */
export function sanitizeDecimalInput(raw: string, maxDecimals = 2): string {
  let result = '';
  let seenSep = false;
  let decimalsCount = 0;

  for (const ch of raw) {
    if (ch >= '0' && ch <= '9') {
      if (seenSep) {
        if (decimalsCount >= maxDecimals) continue;
        decimalsCount++;
      }
      result += ch;
    } else if ((ch === ',' || ch === '.') && !seenSep) {
      seenSep = true;
      result += result.length === 0 ? `0${ch}` : ch;
    }
  }
  return result;
}

export function formatEfficiency(
  kmPerLiter: number | null,
  unit: EfficiencyUnit
): string {
  if (kmPerLiter === null || !Number.isFinite(kmPerLiter) || kmPerLiter <= 0) {
    return '—';
  }
  if (unit === 'L/100km') {
    return `${formatNumber(100 / kmPerLiter, 1)} L/100km`;
  }
  return `${formatNumber(kmPerLiter, 2)} km/L`;
}

export function formatDateShort(iso: string): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatTimeShort(iso: string): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatMonthYear(iso: string): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat('id-ID', {
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function formatDayHeader(iso: string): string {
  const date = new Date(iso);
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  }).format(date);
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}j ${String(mins).padStart(2, '0')}m`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDurationHuman(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return mins > 0 ? `${hrs}j ${mins}m` : `${hrs}j`;
  }
  if (mins > 0) {
    return secs > 0 ? `${mins}m ${secs}d` : `${mins}m`;
  }
  return `${secs}d`;
}

/**
 * Computes Fuelio-style consumption across Full Tank intervals.
 * Partial fill-ups accumulate liters until the next Full Tank entry.
 * Entries marked `isMissedPrevious` reset the interval baseline.
 */
export function computeFuelLogs(logs: FuelLog[]): ComputedFuelLog[] {
  const asc = [...logs].sort((a, b) => {
    if (a.odometer !== b.odometer) return a.odometer - b.odometer;
    return new Date(a.date).getTime() - new Date(b.date).getTime();
  });

  const computedMap = new Map<string, ComputedFuelLog>();
  let lastFullOdometer: number | null = null;
  let accumulatedLiters = 0;
  let accumulatedCost = 0;

  for (let i = 0; i < asc.length; i++) {
    const entry = asc[i];
    const prev = i > 0 ? asc[i - 1] : null;
    const tripDistanceKm =
      prev && !entry.isMissedPrevious && entry.odometer >= prev.odometer
        ? entry.odometer - prev.odometer
        : null;

    if (entry.isMissedPrevious) {
      lastFullOdometer = entry.isFullTank ? entry.odometer : null;
      accumulatedLiters = 0;
      accumulatedCost = 0;
      computedMap.set(entry.id, {
        ...entry,
        tripDistanceKm: null,
        kmPerLiter: null,
        lPer100Km: null,
        costPerKm: null,
      });
      continue;
    }

    if (lastFullOdometer === null) {
      if (entry.isFullTank) {
        lastFullOdometer = entry.odometer;
      }
      accumulatedLiters = 0;
      accumulatedCost = 0;
      computedMap.set(entry.id, {
        ...entry,
        tripDistanceKm,
        kmPerLiter: null,
        lPer100Km: null,
        costPerKm: null,
      });
      continue;
    }

    accumulatedLiters += entry.liters;
    accumulatedCost += entry.totalCost;

    if (entry.isFullTank && entry.odometer > lastFullOdometer && accumulatedLiters > 0) {
      const spanKm = entry.odometer - lastFullOdometer;
      const kmPerLiter = spanKm / accumulatedLiters;
      const lPer100Km = 100 / kmPerLiter;
      const costPerKm = accumulatedCost / spanKm;

      computedMap.set(entry.id, {
        ...entry,
        tripDistanceKm,
        kmPerLiter,
        lPer100Km,
        costPerKm,
      });

      lastFullOdometer = entry.odometer;
      accumulatedLiters = 0;
      accumulatedCost = 0;
    } else {
      computedMap.set(entry.id, {
        ...entry,
        tripDistanceKm,
        kmPerLiter: null,
        lPer100Km: null,
        costPerKm: null,
      });
    }
  }

  // Return newest-first for timeline display
  return [...asc]
    .reverse()
    .map((item) => computedMap.get(item.id)!);
}

export function getTripDistanceAfterMs(
  trip: TripRecord,
  anchorMs: number
): number {
  const tripStartMs = new Date(trip.startedAt).getTime();
  const tripEndMs = new Date(trip.endedAt || trip.startedAt).getTime();
  if (!Number.isFinite(tripEndMs) || tripEndMs <= anchorMs) return 0;
  if (!Number.isFinite(tripStartMs) || tripStartMs >= anchorMs || anchorMs <= 0) {
    return Math.max(0, trip.distanceKm);
  }

  // Trip straddles the odometer/fuel anchor timestamp: only count distance traveled AFTER anchorMs
  if (trip.telemetry && trip.telemetry.length >= 2) {
    const anchorElapsedSec = (anchorMs - tripStartMs) / 1000;
    let distAtAnchor = 0;
    for (let i = 1; i < trip.telemetry.length; i++) {
      const prev = trip.telemetry[i - 1];
      const curr = trip.telemetry[i];
      if (anchorElapsedSec <= curr[0]) {
        const dt = Math.max(0.001, curr[0] - prev[0]);
        const ratio = Math.min(1, Math.max(0, (anchorElapsedSec - prev[0]) / dt));
        distAtAnchor = prev[1] + ratio * (curr[1] - prev[1]);
        break;
      }
      distAtAnchor = curr[1];
    }
    return Math.max(0, trip.distanceKm - distAtAnchor);
  }

  const totalSpan = Math.max(1, tripEndMs - tripStartMs);
  const afterRatio = Math.min(1, Math.max(0, (tripEndMs - anchorMs) / totalSpan));
  return Math.max(0, trip.distanceKm * afterRatio);
}

export function computeVehicleStats(
  vehicle: Vehicle | undefined,
  fuelLogs: FuelLog[],
  expenses: ExpenseLog[],
  trips: TripRecord[]
): VehicleStatsSummary {
  const computed = computeFuelLogs(fuelLogs);
  const now = new Date();
  const thisMonth = now.getMonth();
  const thisYear = now.getFullYear();

  const totalFuelCost = computed.reduce((s, l) => s + l.totalCost, 0);
  const totalOtherCost = expenses.reduce((s, e) => s + e.amount, 0);
  const totalLiters = computed.reduce((s, l) => s + l.liters, 0);

  const asc = [...computed].reverse();
  const maxFuelOdo = asc.length ? asc[asc.length - 1].odometer : 0;
  const maxExpenseOdo = expenses.reduce(
    (max, e) => Math.max(max, e.odometer ?? 0),
    0
  );
  const initialOdo = vehicle?.initialOdometer ?? (asc[0]?.odometer ?? 0);
  const baseOdometer = Math.max(initialOdo, maxFuelOdo, maxExpenseOdo);

  // Anchor timestamp of the latest recorded odometer (fuel log or expense)
  let anchorTime = 0;
  for (const log of asc) {
    if (log.odometer >= baseOdometer) {
      anchorTime = Math.max(anchorTime, new Date(log.date).getTime());
    }
  }
  for (const exp of expenses) {
    if ((exp.odometer ?? 0) >= baseOdometer) {
      anchorTime = Math.max(anchorTime, new Date(exp.date).getTime());
    }
  }

  // Auto-increment odometer using trips recorded after the latest odometer anchor
  const tripsAfterAnchorKm = trips.reduce(
    (sum, t) => sum + getTripDistanceAfterMs(t, anchorTime),
    0
  );

  const currentOdometer = Math.round(baseOdometer + tripsAfterAnchorKm);
  const totalDistanceKm = Math.max(
    0,
    Math.round((maxFuelOdo > 0 ? maxFuelOdo - initialOdo : 0) + tripsAfterAnchorKm)
  );

  const validEff = computed
    .map((l) => l.kmPerLiter)
    .filter((v): v is number => v !== null && v > 0 && Number.isFinite(v));

  const avgKmPerLiter =
    validEff.length > 0
      ? validEff.reduce((a, b) => a + b, 0) / validEff.length
      : null;
  const bestKmPerLiter = validEff.length > 0 ? Math.max(...validEff) : null;
  const worstKmPerLiter = validEff.length > 0 ? Math.min(...validEff) : null;
  const lastKmPerLiter = validEff.length > 0 ? validEff[0] : null;

  const avgPricePerLiter =
    totalLiters > 0 ? totalFuelCost / totalLiters : null;
  const lastPricePerLiter =
    computed.length > 0 ? computed[0].pricePerLiter : null;

  const costPerKmFuel =
    totalDistanceKm > 0 ? totalFuelCost / totalDistanceKm : null;
  const costPerKmTotal =
    totalDistanceKm > 0 ? (totalFuelCost + totalOtherCost) / totalDistanceKm : null;

  const thisMonthFuelLogs = computed.filter((l) => {
    const d = new Date(l.date);
    return d.getMonth() === thisMonth && d.getFullYear() === thisYear;
  });
  const thisMonthFuelCost = thisMonthFuelLogs.reduce((s, l) => s + l.totalCost, 0);
  const thisMonthDistanceKm = thisMonthFuelLogs.reduce(
    (s, l) => s + (l.tripDistanceKm ?? 0),
    0
  );
  const thisMonthOtherCost = expenses
    .filter((e) => {
      const d = new Date(e.date);
      return d.getMonth() === thisMonth && d.getFullYear() === thisYear;
    })
    .reduce((s, e) => s + e.amount, 0);

  const totalTripDistanceKm = trips.reduce((s, t) => s + t.distanceKm, 0);

  return {
    totalFuelCost,
    totalOtherCost,
    totalCost: totalFuelCost + totalOtherCost,
    totalLiters,
    totalDistanceKm,
    avgKmPerLiter,
    bestKmPerLiter,
    worstKmPerLiter,
    lastKmPerLiter,
    avgPricePerLiter,
    lastPricePerLiter,
    costPerKmFuel,
    costPerKmTotal,
    currentOdometer,
    tripsAddedToOdometerKm: Number(tripsAfterAnchorKm.toFixed(1)),
    thisMonthFuelCost,
    thisMonthOtherCost,
    thisMonthDistanceKm,
    fillUpCount: computed.length,
    tripCount: trips.length,
    totalTripDistanceKm,
  };
}

export function getDefaultKmPerLiter(vehicleType?: VehicleType): number {
  return vehicleType === 'motorcycle' ? 45 : 12;
}

export interface EstimatedFuelLevel {
  tankCapacityLiters: number;
  remainingLiters: number;
  remainingPct: number;
  estimatedRangeKm: number;
  distanceSinceLastFuelKm: number;
  fuelUsedSinceLastFuelLiters: number;
  kmPerLiterUsed: number;
  efficiencySource: 'measured' | 'default';
  hasFuelHistory: boolean;
  lastFillDate: string | null;
  lastFillWasFullTank: boolean;
  status: 'ok' | 'low' | 'critical' | 'unknown';
}

export function estimateRemainingFuel(params: {
  vehicle: Vehicle | undefined;
  fuelLogs: FuelLog[];
  expenses: ExpenseLog[];
  trips: TripRecord[];
  avgKmPerLiter: number | null;
  liveTripDistanceKm?: number;
}): EstimatedFuelLevel | null {
  const {
    vehicle,
    fuelLogs,
    expenses,
    trips,
    avgKmPerLiter,
    liveTripDistanceKm = 0,
  } = params;

  if (!vehicle || !Number.isFinite(vehicle.tankCapacity) || vehicle.tankCapacity <= 0) {
    return null;
  }

  const tankCapacityLiters = vehicle.tankCapacity;
  const hasMeasuredEff =
    typeof avgKmPerLiter === 'number' &&
    Number.isFinite(avgKmPerLiter) &&
    avgKmPerLiter > 0;
  const kmPerLiterUsed = hasMeasuredEff
    ? avgKmPerLiter
    : getDefaultKmPerLiter(vehicle.type);
  const efficiencySource: 'measured' | 'default' = hasMeasuredEff
    ? 'measured'
    : 'default';

  const asc = [...fuelLogs].sort((a, b) => {
    if (a.odometer !== b.odometer) return a.odometer - b.odometer;
    return new Date(a.date).getTime() - new Date(b.date).getTime();
  });

  if (asc.length === 0) {
    return {
      tankCapacityLiters,
      remainingLiters: 0,
      remainingPct: 0,
      estimatedRangeKm: 0,
      distanceSinceLastFuelKm: 0,
      fuelUsedSinceLastFuelLiters: 0,
      kmPerLiterUsed,
      efficiencySource,
      hasFuelHistory: false,
      lastFillDate: null,
      lastFillWasFullTank: false,
      status: 'unknown',
    };
  }

  // Start walking forward from the latest Full Tank entry (or first fuel entry if none was Full Tank)
  let startIdx = 0;
  for (let i = asc.length - 1; i >= 0; i--) {
    if (asc[i].isFullTank) {
      startIdx = i;
      break;
    }
  }

  let tankLiters = asc[startIdx].isFullTank
    ? tankCapacityLiters
    : Math.min(tankCapacityLiters, Math.max(0, asc[startIdx].liters));

  for (let i = startIdx + 1; i < asc.length; i++) {
    const prev = asc[i - 1];
    const curr = asc[i];
    const deltaKm = Math.max(0, curr.odometer - prev.odometer);
    tankLiters = Math.max(0, tankLiters - deltaKm / kmPerLiterUsed);
    if (curr.isFullTank) {
      tankLiters = tankCapacityLiters;
    } else {
      tankLiters = Math.min(tankCapacityLiters, tankLiters + Math.max(0, curr.liters));
    }
  }

  const lastLog = asc[asc.length - 1];
  const lastLogMs = new Date(lastLog.date).getTime();

  let postFuelBaseOdo = lastLog.odometer;
  let postFuelAnchorMs = Number.isFinite(lastLogMs) ? lastLogMs : 0;

  for (const exp of expenses) {
    if (typeof exp.odometer === 'number' && exp.odometer > postFuelBaseOdo) {
      const expMs = new Date(exp.date).getTime();
      if (!Number.isFinite(lastLogMs) || expMs >= lastLogMs) {
        postFuelBaseOdo = exp.odometer;
        postFuelAnchorMs = Math.max(postFuelAnchorMs, Number.isFinite(expMs) ? expMs : 0);
      }
    }
  }

  const tripsAfterPostFuelAnchorKm = trips.reduce(
    (sum, t) => sum + getTripDistanceAfterMs(t, postFuelAnchorMs),
    0
  );
  const safeLiveKm =
    typeof liveTripDistanceKm === 'number' &&
    Number.isFinite(liveTripDistanceKm) &&
    liveTripDistanceKm > 0
      ? liveTripDistanceKm
      : 0;

  const distanceSinceLastFuelKm = Math.max(
    0,
    (postFuelBaseOdo - lastLog.odometer) + tripsAfterPostFuelAnchorKm + safeLiveKm
  );
  const fuelUsedSinceLastFuelLiters = distanceSinceLastFuelKm / kmPerLiterUsed;
  const remainingLiters = Math.max(
    0,
    Math.min(tankCapacityLiters, tankLiters - fuelUsedSinceLastFuelLiters)
  );
  const remainingPct = Math.round((remainingLiters / tankCapacityLiters) * 100);
  const estimatedRangeKm = Math.round(remainingLiters * kmPerLiterUsed);

  const status: 'ok' | 'low' | 'critical' =
    remainingPct <= 20 ? 'critical' : remainingPct <= 40 ? 'low' : 'ok';

  return {
    tankCapacityLiters,
    remainingLiters: Number(remainingLiters.toFixed(2)),
    remainingPct,
    estimatedRangeKm,
    distanceSinceLastFuelKm: Number(distanceSinceLastFuelKm.toFixed(1)),
    fuelUsedSinceLastFuelLiters: Number(fuelUsedSinceLastFuelLiters.toFixed(2)),
    kmPerLiterUsed: Number(kmPerLiterUsed.toFixed(1)),
    efficiencySource,
    hasFuelHistory: true,
    lastFillDate: lastLog.date,
    lastFillWasFullTank: lastLog.isFullTank,
    status,
  };
}

const EQUIVALENT_KM_PER_DAY = 35;

export function getReminderBaseOdometer(
  editingReminder: Reminder | null | undefined,
  currentOdometer: number
): number {
  if (
    editingReminder &&
    typeof editingReminder.lastCompletedOdometer === 'number' &&
    Number.isFinite(editingReminder.lastCompletedOdometer) &&
    editingReminder.lastCompletedOdometer >= 0
  ) {
    return Math.round(editingReminder.lastCompletedOdometer);
  }
  if (
    editingReminder &&
    typeof editingReminder.dueOdometer === 'number' &&
    typeof editingReminder.intervalKm === 'number' &&
    Number.isFinite(editingReminder.dueOdometer) &&
    Number.isFinite(editingReminder.intervalKm)
  ) {
    return Math.max(0, Math.round(editingReminder.dueOdometer - editingReminder.intervalKm));
  }
  return Math.max(0, Math.round(currentOdometer));
}

export function computeReminderDueOdometer(
  baseOdometer: number,
  intervalKm: number
): number | null {
  if (!Number.isFinite(baseOdometer) || !Number.isFinite(intervalKm) || intervalKm <= 0) {
    return null;
  }
  return Math.max(0, Math.round(baseOdometer + intervalKm));
}

export function getReminderUrgencyScoreKm(
  rem: Reminder,
  currentOdometer: number,
  nowMs: number = Date.now()
): number {
  const candidates: number[] = [];
  if (
    (rem.type === 'odometer' || rem.type === 'both') &&
    typeof rem.dueOdometer === 'number' &&
    Number.isFinite(rem.dueOdometer)
  ) {
    candidates.push(rem.dueOdometer - currentOdometer);
  }
  if ((rem.type === 'date' || rem.type === 'both') && rem.dueDate) {
    const dueMs = new Date(rem.dueDate).getTime();
    if (Number.isFinite(dueMs)) {
      const daysLeft = (dueMs - nowMs) / 86400_000;
      candidates.push(daysLeft * EQUIVALENT_KM_PER_DAY);
    }
  }
  return candidates.length > 0 ? Math.min(...candidates) : Number.POSITIVE_INFINITY;
}

export function sortRemindersByNearest(
  reminders: Reminder[],
  currentOdometer: number,
  nowMs: number = Date.now()
): Reminder[] {
  return [...reminders].sort((a, b) => {
    if (a.isCompleted !== b.isCompleted) {
      return a.isCompleted ? 1 : -1;
    }
    const scoreA = getReminderUrgencyScoreKm(a, currentOdometer, nowMs);
    const scoreB = getReminderUrgencyScoreKm(b, currentOdometer, nowMs);
    if (scoreA !== scoreB) return scoreA - scoreB;
    return a.title.localeCompare(b.title, 'id');
  });
}

export function estimateTripFuelAndCost(params: {
  distanceKm: number;
  avgKmPerLiter: number | null;
  lastPricePerLiter: number | null;
  vehicleType?: VehicleType;
}): {
  estimatedFuelLiters: number;
  estimatedCost: number;
  kmPerLiterUsed: number;
  pricePerLiterUsed: number;
  isFallbackEfficiency: boolean;
} {
  const safeDist =
    typeof params.distanceKm === 'number' && Number.isFinite(params.distanceKm) && params.distanceKm > 0
      ? params.distanceKm
      : 0;
  const hasMeasuredEff =
    typeof params.avgKmPerLiter === 'number' &&
    Number.isFinite(params.avgKmPerLiter) &&
    params.avgKmPerLiter > 0;
  const kmPerLiterUsed = hasMeasuredEff
    ? params.avgKmPerLiter!
    : getDefaultKmPerLiter(params.vehicleType);
  const pricePerLiterUsed =
    typeof params.lastPricePerLiter === 'number' &&
    Number.isFinite(params.lastPricePerLiter) &&
    params.lastPricePerLiter > 0
      ? params.lastPricePerLiter
      : 12950;
  const rawLiters = safeDist / kmPerLiterUsed;

  return {
    estimatedFuelLiters: Number(rawLiters.toFixed(2)),
    estimatedCost: Math.round(rawLiters * pricePerLiterUsed),
    kmPerLiterUsed,
    pricePerLiterUsed,
    isFallbackEfficiency: !hasMeasuredEff,
  };
}

export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function encodeGeoPoints(points: GeoPoint[]): string {
  if (points.length === 0) return '';
  return polyline.encode(points.map((p) => [p.lat, p.lng]));
}

export function decodePolyline(encoded: string): [number, number][] {
  if (!encoded) return [];
  return polyline.decode(encoded);
}

export function toMonthKey(value: string | Date): string {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function formatMonthKeyLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return monthKey;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const d = new Date(year, monthIdx, 1);
  return new Intl.DateTimeFormat('id-ID', {
    month: 'long',
    year: 'numeric',
  }).format(d);
}

export interface StatsMonthOption {
  key: string;
  label: string;
  hasData: boolean;
}

export function getAvailableStatsMonths(
  fuelLogs: FuelLog[],
  expenses: ExpenseLog[],
  trips: TripRecord[],
  now: Date = new Date()
): StatsMonthOption[] {
  const withData = new Set<string>();

  for (const log of fuelLogs) {
    const key = toMonthKey(log.date);
    if (key) withData.add(key);
  }
  for (const exp of expenses) {
    const key = toMonthKey(exp.date);
    if (key) withData.add(key);
  }
  for (const trip of trips) {
    const key = toMonthKey(trip.startedAt || trip.endedAt);
    if (key) withData.add(key);
  }

  const allKeys = new Set<string>(withData);
  for (let i = 0; i < 6; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = toMonthKey(d);
    if (key) allKeys.add(key);
  }

  return Array.from(allKeys)
    .sort((a, b) => b.localeCompare(a))
    .map((key) => ({
      key,
      label: formatMonthKeyLabel(key),
      hasData: withData.has(key),
    }));
}

export interface PeriodStatsSummary {
  monthKey: string | 'all';
  label: string;
  totalCost: number;
  totalFuelCost: number;
  totalOtherCost: number;
  totalLiters: number;
  fillUpCount: number;
  expenseCount: number;
  totalDistanceKm: number;
  tripCount: number;
  tripDistanceKm: number;
  avgPricePerLiter: number | null;
  avgKmPerLiter: number | null;
  bestKmPerLiter: number | null;
  worstKmPerLiter: number | null;
  costPerKmFuel: number | null;
  costPerKmTotal: number | null;
  fuelLogs: ComputedFuelLog[];
  expenses: ExpenseLog[];
  trips: TripRecord[];
}

export function computePeriodStatsSummary(params: {
  monthKey: string | 'all';
  overallStats: VehicleStatsSummary;
  computedFuelLogs: ComputedFuelLog[];
  expenses: ExpenseLog[];
  trips: TripRecord[];
}): PeriodStatsSummary {
  const { monthKey, overallStats, computedFuelLogs, expenses, trips } = params;

  if (monthKey === 'all') {
    const tripDistanceKm = Number(
      trips.reduce((sum, t) => sum + t.distanceKm, 0).toFixed(1)
    );
    return {
      monthKey: 'all',
      label: 'Keseluruhan',
      totalCost: overallStats.totalCost,
      totalFuelCost: overallStats.totalFuelCost,
      totalOtherCost: overallStats.totalOtherCost,
      totalLiters: overallStats.totalLiters,
      fillUpCount: overallStats.fillUpCount,
      expenseCount: expenses.length,
      totalDistanceKm: overallStats.totalDistanceKm,
      tripCount: trips.length,
      tripDistanceKm,
      avgPricePerLiter: overallStats.avgPricePerLiter,
      avgKmPerLiter: overallStats.avgKmPerLiter,
      bestKmPerLiter: overallStats.bestKmPerLiter,
      worstKmPerLiter: overallStats.worstKmPerLiter,
      costPerKmFuel: overallStats.costPerKmFuel,
      costPerKmTotal: overallStats.costPerKmTotal,
      fuelLogs: computedFuelLogs,
      expenses,
      trips,
    };
  }

  const monthLogs = computedFuelLogs.filter((l) => toMonthKey(l.date) === monthKey);
  const monthExpenses = expenses.filter((e) => toMonthKey(e.date) === monthKey);
  const monthTrips = trips.filter(
    (t) => toMonthKey(t.startedAt || t.endedAt) === monthKey
  );

  const totalFuelCost = monthLogs.reduce((sum, l) => sum + l.totalCost, 0);
  const totalOtherCost = monthExpenses.reduce((sum, e) => sum + e.amount, 0);
  const totalCost = totalFuelCost + totalOtherCost;
  const totalLiters = monthLogs.reduce((sum, l) => sum + l.liters, 0);

  const fuelIntervalKm = monthLogs.reduce(
    (sum, l) => sum + (l.tripDistanceKm ?? 0),
    0
  );
  const latestFuelMs = monthLogs.reduce(
    (max, l) => Math.max(max, new Date(l.date).getTime()),
    0
  );
  const tripsAfterLatestFuelKm = monthTrips.reduce((sum, t) => {
    const endMs = new Date(t.endedAt || t.startedAt).getTime();
    return endMs > latestFuelMs ? sum + t.distanceKm : sum;
  }, 0);
  const rawTripDistanceKm = monthTrips.reduce((sum, t) => sum + t.distanceKm, 0);
  const tripDistanceKm = Number(rawTripDistanceKm.toFixed(1));
  const totalDistanceKm = Math.max(
    0,
    Math.round(Math.max(fuelIntervalKm + tripsAfterLatestFuelKm, rawTripDistanceKm))
  );

  const validEff = monthLogs
    .map((l) => l.kmPerLiter)
    .filter((v): v is number => v !== null && v > 0 && Number.isFinite(v));

  const avgKmPerLiter =
    validEff.length > 0
      ? validEff.reduce((a, b) => a + b, 0) / validEff.length
      : null;
  const bestKmPerLiter = validEff.length > 0 ? Math.max(...validEff) : null;
  const worstKmPerLiter = validEff.length > 0 ? Math.min(...validEff) : null;
  const avgPricePerLiter = totalLiters > 0 ? totalFuelCost / totalLiters : null;
  const costPerKmFuel = totalDistanceKm > 0 ? totalFuelCost / totalDistanceKm : null;
  const costPerKmTotal = totalDistanceKm > 0 ? totalCost / totalDistanceKm : null;

  return {
    monthKey,
    label: formatMonthKeyLabel(monthKey),
    totalCost,
    totalFuelCost,
    totalOtherCost,
    totalLiters,
    fillUpCount: monthLogs.length,
    expenseCount: monthExpenses.length,
    totalDistanceKm,
    tripCount: monthTrips.length,
    tripDistanceKm,
    avgPricePerLiter,
    avgKmPerLiter,
    bestKmPerLiter,
    worstKmPerLiter,
    costPerKmFuel,
    costPerKmTotal,
    fuelLogs: monthLogs,
    expenses: monthExpenses,
    trips: monthTrips,
  };
}

export interface MonthlyBucket {
  key: string;
  label: string;
  fuelCost: number;
  otherCost: number;
  liters: number;
  distanceKm: number;
}

export function computeMonthlyBuckets(
  fuelLogs: FuelLog[],
  expenses: ExpenseLog[],
  monthsCount = 6
): MonthlyBucket[] {
  const computed = computeFuelLogs(fuelLogs);
  const now = new Date();
  const buckets: MonthlyBucket[] = [];
  const map = new Map<string, MonthlyBucket>();

  for (let i = monthsCount - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = toMonthKey(d);
    const label = new Intl.DateTimeFormat('id-ID', { month: 'short' }).format(d);
    const bucket: MonthlyBucket = {
      key,
      label,
      fuelCost: 0,
      otherCost: 0,
      liters: 0,
      distanceKm: 0,
    };
    buckets.push(bucket);
    map.set(key, bucket);
  }

  for (const log of computed) {
    const key = toMonthKey(log.date);
    const b = map.get(key);
    if (b) {
      b.fuelCost += log.totalCost;
      b.liters += log.liters;
      b.distanceKm += log.tripDistanceKm ?? 0;
    }
  }

  for (const exp of expenses) {
    const key = toMonthKey(exp.date);
    const b = map.get(key);
    if (b) {
      b.otherCost += exp.amount;
    }
  }

  return buckets;
}

export function exportLogsToCSV(
  vehicles: Vehicle[],
  fuelLogs: FuelLog[],
  expenses: ExpenseLog[],
  trips: TripRecord[]
): string {
  const vehicleMap = new Map(vehicles.map((v) => [v.id, v.name]));
  const lines: string[] = [
    'Tipe,Kendaraan,Tanggal,Judul/SPBU,Odometer(km),Liter,Harga/Liter,Total(IDR),FullTank,JarakTrip(km),Catatan',
  ];

  const escapeCsv = (val: string | number | boolean | undefined) => {
    const s = String(val ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  for (const f of fuelLogs) {
    lines.push(
      [
        'BBM',
        vehicleMap.get(f.vehicleId) ?? f.vehicleId,
        f.date,
        f.stationName || f.fuelType,
        f.odometer,
        f.liters,
        f.pricePerLiter,
        f.totalCost,
        f.isFullTank ? 'Ya' : 'Tidak',
        '',
        f.notes ?? '',
      ]
        .map(escapeCsv)
        .join(',')
    );
  }

  for (const e of expenses) {
    lines.push(
      [
        `Biaya:${e.category}`,
        vehicleMap.get(e.vehicleId) ?? e.vehicleId,
        e.date,
        e.title,
        e.odometer ?? '',
        '',
        '',
        e.amount,
        '',
        '',
        e.notes ?? '',
      ]
        .map(escapeCsv)
        .join(',')
    );
  }

  for (const t of trips) {
    lines.push(
      [
        `Trip:${t.category}`,
        vehicleMap.get(t.vehicleId) ?? t.vehicleId,
        t.startedAt,
        t.title,
        '',
        t.estimatedFuelLiters.toFixed(2),
        '',
        Math.round(t.estimatedCost),
        '',
        t.distanceKm.toFixed(2),
        t.notes ?? '',
      ]
        .map(escapeCsv)
        .join(',')
    );
  }

  return lines.join('\n');
}

export type SpeedZoneId = 'stopped' | 'city' | 'road' | 'highway';

export interface SpeedZoneBreakdown {
  id: SpeedZoneId;
  label: string;
  rangeLabel: string;
  color: string;
  durationSec: number;
  distanceKm: number;
  pct: number;
}

export interface SpeedProfileSummary {
  totalSec: number;
  totalKm: number;
  stoppedCount: number;
  zones: SpeedZoneBreakdown[];
}

export function classifySpeedZone(speedKmh: number): SpeedZoneId {
  if (speedKmh < 3) return 'stopped';
  if (speedKmh <= 50) return 'city';
  if (speedKmh <= 90) return 'road';
  return 'highway';
}

export function getSpeedZoneColor(speedKmh: number): string {
  switch (classifySpeedZone(speedKmh)) {
    case 'stopped':
      return '#94a3b8';
    case 'city':
      return '#10b981';
    case 'road':
      return '#3b82f6';
    case 'highway':
      return '#6366f1';
  }
}

export function buildTripTelemetry(
  points: GeoPoint[],
  startedAtMs: number,
  resolvedTotalDistanceKm?: number
): TripTelemetryPoint[] {
  if (points.length === 0) return [];

  const raw: TripTelemetryPoint[] = [];
  let cumDistKm = 0;

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const prev = i > 0 ? points[i - 1] : null;
    let speedKmh =
      typeof p.speed === 'number' && Number.isFinite(p.speed) && p.speed >= 0
        ? p.speed * 3.6
        : 0;

    if (prev) {
      const segKm = haversineKm(prev.lat, prev.lng, p.lat, p.lng);
      cumDistKm += segKm;
      if (p.speed === null || p.speed === undefined || p.speed < 0 || !Number.isFinite(p.speed)) {
        const dtSec = (p.timestamp - prev.timestamp) / 1000;
        if (dtSec >= 0.8 && segKm >= 0.003) {
          speedKmh = Math.min(180, (segKm / dtSec) * 3600);
        }
      }
    }

    const elapsedSec = Math.max(0, Math.round((p.timestamp - startedAtMs) / 1000));
    const altM =
      typeof p.altitude === 'number' && Number.isFinite(p.altitude)
        ? Math.round(p.altitude)
        : null;

    raw.push([
      elapsedSec,
      Number(cumDistKm.toFixed(2)),
      Number(speedKmh.toFixed(1)),
      altM,
    ]);
  }

  // Scale cumulative distance axis proportionally when road-matched distance differs from chord sum
  if (
    typeof resolvedTotalDistanceKm === 'number' &&
    resolvedTotalDistanceKm > 0 &&
    cumDistKm > 0 &&
    Math.abs(resolvedTotalDistanceKm - cumDistKm) > 0.02
  ) {
    const scale = resolvedTotalDistanceKm / cumDistKm;
    for (const pt of raw) {
      pt[1] = Number((pt[1] * scale).toFixed(2));
    }
  }

  // Downsample to <= 320 samples to keep D1 JSON compact
  const maxSamples = 320;
  if (raw.length <= maxSamples) return raw;

  const step = (raw.length - 1) / (maxSamples - 1);
  const sampled: TripTelemetryPoint[] = [];
  for (let i = 0; i < maxSamples - 1; i++) {
    sampled.push(raw[Math.round(i * step)]);
  }
  sampled.push(raw[raw.length - 1]);
  return sampled;
}

export function computeSpeedProfile(
  telemetry: TripTelemetryPoint[]
): SpeedProfileSummary {
  const durations: Record<SpeedZoneId, number> = {
    stopped: 0,
    city: 0,
    road: 0,
    highway: 0,
  };
  const distances: Record<SpeedZoneId, number> = {
    stopped: 0,
    city: 0,
    road: 0,
    highway: 0,
  };
  let stoppedCount = 0;
  let wasStopped = false;

  for (let i = 1; i < telemetry.length; i++) {
    const prev = telemetry[i - 1];
    const curr = telemetry[i];
    const dt = Math.max(0, curr[0] - prev[0]);
    const dd = Math.max(0, curr[1] - prev[1]);
    const avgSpd = (prev[2] + curr[2]) / 2;
    const zone = classifySpeedZone(avgSpd);

    durations[zone] += dt;
    distances[zone] += dd;

    if (zone === 'stopped') {
      if (!wasStopped) {
        stoppedCount += 1;
        wasStopped = true;
      }
    } else {
      wasStopped = false;
    }
  }

  const totalSec =
    durations.stopped + durations.city + durations.road + durations.highway;
  const totalKm =
    distances.stopped + distances.city + distances.road + distances.highway;
  const safeTotal = Math.max(1, totalSec);

  const zones: SpeedZoneBreakdown[] = [
    {
      id: 'stopped',
      label: 'Berhenti',
      rangeLabel: '< 3 km/j',
      color: '#94a3b8',
      durationSec: durations.stopped,
      distanceKm: Number(distances.stopped.toFixed(1)),
      pct: (durations.stopped / safeTotal) * 100,
    },
    {
      id: 'city',
      label: 'Dalam Kota',
      rangeLabel: 'Sampai 50 km/j',
      color: '#10b981',
      durationSec: durations.city,
      distanceKm: Number(distances.city.toFixed(1)),
      pct: (durations.city / safeTotal) * 100,
    },
    {
      id: 'road',
      label: 'Jalan Raya',
      rangeLabel: '50–90 km/j',
      color: '#3b82f6',
      durationSec: durations.road,
      distanceKm: Number(distances.road.toFixed(1)),
      pct: (durations.road / safeTotal) * 100,
    },
    {
      id: 'highway',
      label: 'Jalan Tol',
      rangeLabel: '> 90 km/j',
      color: '#6366f1',
      durationSec: durations.highway,
      distanceKm: Number(distances.highway.toFixed(1)),
      pct: (durations.highway / safeTotal) * 100,
    },
  ];

  return {
    totalSec,
    totalKm: Number(totalKm.toFixed(1)),
    stoppedCount,
    zones,
  };
}

export function buildColoredRouteSegments(
  coords: [number, number][],
  telemetry?: TripTelemetryPoint[]
): { coords: [number, number][]; color: string }[] {
  if (coords.length < 2 || !telemetry || telemetry.length < 2) return [];

  const segments: { coords: [number, number][]; color: string }[] = [];

  for (let i = 0; i < coords.length - 1; i++) {
    const ratio = i / Math.max(1, coords.length - 1);
    const tIdx = Math.min(
      telemetry.length - 1,
      Math.round(ratio * (telemetry.length - 1))
    );
    const color = getSpeedZoneColor(telemetry[tIdx][2]);
    const lastSeg = segments[segments.length - 1];
    if (lastSeg && lastSeg.color === color) {
      lastSeg.coords.push(coords[i + 1]);
    } else {
      segments.push({ coords: [coords[i], coords[i + 1]], color });
    }
  }

  return segments;
}
