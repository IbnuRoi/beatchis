import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Fuel,
  Gauge,
  TrendingUp,
} from 'lucide-react';
import type {
  EfficiencyUnit,
  ExpenseLog,
  FuelLog,
  TripRecord,
} from '../types/models';
import {
  type ComputedFuelLog,
  type VehicleStatsSummary,
  computeMonthlyBuckets,
  computePeriodStatsSummary,
  formatDateShort,
  formatEfficiency,
  formatIDR,
  formatIDRCompact,
  formatNumber,
  getAvailableStatsMonths,
  toMonthKey,
} from '../utils/calculations';

interface StatsViewProps {
  stats: VehicleStatsSummary;
  computedFuelLogs: ComputedFuelLog[];
  rawFuelLogs: FuelLog[];
  expenses: ExpenseLog[];
  trips: TripRecord[];
  efficiencyUnit: EfficiencyUnit;
}

export function StatsView({
  stats,
  computedFuelLogs,
  rawFuelLogs,
  expenses,
  trips,
  efficiencyUnit,
}: StatsViewProps) {
  const currentMonthKey = useMemo(() => toMonthKey(new Date()), []);
  const [filterMode, setFilterMode] = useState<'all' | 'month'>('all');
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthKey);

  const availableMonths = useMemo(
    () => getAvailableStatsMonths(rawFuelLogs, expenses, trips),
    [rawFuelLogs, expenses, trips]
  );

  // Keep selectedMonth valid if active vehicle changes
  useEffect(() => {
    if (
      availableMonths.length > 0 &&
      !availableMonths.some((m) => m.key === selectedMonth)
    ) {
      setSelectedMonth(availableMonths[0].key);
    }
  }, [availableMonths, selectedMonth]);

  const activeMonthKey: string | 'all' =
    filterMode === 'month' ? selectedMonth : 'all';

  const periodStats = useMemo(
    () =>
      computePeriodStatsSummary({
        monthKey: activeMonthKey,
        overallStats: stats,
        computedFuelLogs,
        expenses,
        trips,
      }),
    [activeMonthKey, stats, computedFuelLogs, expenses, trips]
  );

  const selectedMonthIndex = useMemo(
    () => availableMonths.findIndex((m) => m.key === selectedMonth),
    [availableMonths, selectedMonth]
  );

  const canGoPrevMonth =
    selectedMonthIndex >= 0 && selectedMonthIndex < availableMonths.length - 1;
  const canGoNextMonth = selectedMonthIndex > 0;

  const handlePrevMonth = () => {
    if (canGoPrevMonth) {
      setSelectedMonth(availableMonths[selectedMonthIndex + 1].key);
    }
  };

  const handleNextMonth = () => {
    if (canGoNextMonth) {
      setSelectedMonth(availableMonths[selectedMonthIndex - 1].key);
    }
  };

  const handleSelectMonthBar = (monthKey: string) => {
    if (filterMode === 'month' && selectedMonth === monthKey) {
      setFilterMode('all');
    } else {
      setSelectedMonth(monthKey);
      setFilterMode('month');
    }
  };

  const monthly = useMemo(
    () => computeMonthlyBuckets(rawFuelLogs, expenses, 6),
    [rawFuelLogs, expenses]
  );

  const maxMonthlySpend = useMemo(
    () => Math.max(1, ...monthly.map((m) => m.fuelCost + m.otherCost)),
    [monthly]
  );

  const effSeries = useMemo(() => {
    const asc = [...periodStats.fuelLogs]
      .reverse()
      .filter((l) => l.kmPerLiter !== null && l.kmPerLiter > 0);
    return filterMode === 'all' ? asc.slice(-10) : asc;
  }, [periodStats.fuelLogs, filterMode]);

  const priceSeries = useMemo(() => {
    const asc = [...periodStats.fuelLogs].reverse();
    return filterMode === 'all' ? asc.slice(-10) : asc;
  }, [periodStats.fuelLogs, filterMode]);

  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    if (periodStats.totalFuelCost > 0) {
      map.set('BBM', periodStats.totalFuelCost);
    }
    for (const e of periodStats.expenses) {
      map.set(e.category, (map.get(e.category) ?? 0) + e.amount);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [periodStats.totalFuelCost, periodStats.expenses]);

  const periodActivitySummary = useMemo(() => {
    const parts: string[] = [];
    if (periodStats.fillUpCount > 0) parts.push(`${periodStats.fillUpCount} BBM`);
    if (periodStats.expenseCount > 0) parts.push(`${periodStats.expenseCount} Biaya`);
    if (periodStats.tripCount > 0) parts.push(`${periodStats.tripCount} Trip`);
    return parts.length > 0 ? parts.join(' • ') : 'Belum ada data';
  }, [periodStats.fillUpCount, periodStats.expenseCount, periodStats.tripCount]);

  return (
    <div className="space-y-5">
      <header className="pt-1 space-y-3">
        <div>
          <p className="text-[13px] font-medium uppercase tracking-wide" style={{ color: 'var(--ios-secondary)' }}>
            Analitik Kendaraan
          </p>
          <h1 className="text-[28px] sm:text-[34px] font-bold tracking-tight leading-tight">
            Statistik
          </h1>
        </div>

        {/* Period Filter Control (Keseluruhan vs Bulanan) */}
        <div className="space-y-2">
          <div
            role="group"
            aria-label="Filter periode statistik"
            className="grid grid-cols-2 gap-1 p-1 rounded-xl"
            style={{ backgroundColor: 'var(--ios-fill)' }}
          >
            <button
              type="button"
              aria-pressed={filterMode === 'all'}
              onClick={() => setFilterMode('all')}
              className="py-2 px-3 rounded-[10px] text-[13px] font-semibold transition-all"
              style={
                filterMode === 'all'
                  ? {
                      backgroundColor: 'var(--ios-card)',
                      color: 'var(--ios-label)',
                      boxShadow: '0 1px 4px rgba(15, 23, 42, 0.1)',
                    }
                  : { color: 'var(--ios-secondary)' }
              }
            >
              Keseluruhan
            </button>
            <button
              type="button"
              aria-pressed={filterMode === 'month'}
              onClick={() => setFilterMode('month')}
              className="py-2 px-3 rounded-[10px] text-[13px] font-semibold transition-all"
              style={
                filterMode === 'month'
                  ? {
                      backgroundColor: 'var(--ios-card)',
                      color: 'var(--ios-label)',
                      boxShadow: '0 1px 4px rgba(15, 23, 42, 0.1)',
                    }
                  : { color: 'var(--ios-secondary)' }
              }
            >
              Bulanan
            </button>
          </div>

          {filterMode === 'month' && (
            <div className="ios-card px-2 py-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={handlePrevMonth}
                disabled={!canGoPrevMonth}
                aria-label="Bulan sebelumnya"
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 active:opacity-70 disabled:opacity-30 transition-opacity"
                style={{ backgroundColor: 'var(--ios-fill)' }}
              >
                <ChevronLeft size={18} />
              </button>

              <div className="flex items-center justify-center gap-1.5 min-w-0 flex-1">
                <Calendar
                  size={15}
                  className="shrink-0"
                  style={{ color: 'var(--ios-blue)' }}
                />
                <select
                  aria-label="Pilih bulan statistik"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="bg-transparent text-[14px] font-semibold text-center outline-none cursor-pointer truncate max-w-full"
                  style={{ color: 'var(--ios-label)' }}
                >
                  {availableMonths.map((opt) => (
                    <option
                      key={opt.key}
                      value={opt.key}
                      style={{
                        backgroundColor: 'var(--ios-card)',
                        color: 'var(--ios-label)',
                      }}
                    >
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={handleNextMonth}
                disabled={!canGoNextMonth}
                aria-label="Bulan berikutnya"
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 active:opacity-70 disabled:opacity-30 transition-opacity"
                style={{ backgroundColor: 'var(--ios-fill)' }}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Fuelio Key Numbers Grid */}
      <section className="ios-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[14px] font-semibold min-w-0">
            <BarChart3 size={17} className="shrink-0" style={{ color: 'var(--ios-blue)' }} />
            <span className="truncate">
              {filterMode === 'all'
                ? 'Ringkasan Keseluruhan'
                : `Ringkasan ${periodStats.label}`}
            </span>
          </div>
          {filterMode === 'month' && (
            <span
              className="text-[11px] font-medium px-2 py-0.5 rounded-full shrink-0"
              style={{
                backgroundColor: 'var(--ios-fill)',
                color: 'var(--ios-secondary)',
              }}
            >
              {periodActivitySummary}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 gap-y-3 gap-x-4 text-[13px]">
          <div>
            <div style={{ color: 'var(--ios-secondary)' }}>Total Pengeluaran</div>
            <div className="text-[17px] font-bold tabular-nums">
              {formatIDR(periodStats.totalCost)}
            </div>
          </div>
          <div>
            <div style={{ color: 'var(--ios-secondary)' }}>Total BBM Terisi</div>
            <div className="text-[17px] font-bold tabular-nums">
              {formatNumber(periodStats.totalLiters, 1)} L ({periodStats.fillUpCount}x)
            </div>
          </div>
          <div>
            <div style={{ color: 'var(--ios-secondary)' }}>Jarak Tercatat</div>
            <div className="text-[17px] font-bold tabular-nums">
              {periodStats.totalDistanceKm.toLocaleString('id-ID')} km
            </div>
          </div>
          <div>
            <div style={{ color: 'var(--ios-secondary)' }}>Rata-rata Harga/L</div>
            <div className="text-[17px] font-bold tabular-nums">
              {periodStats.avgPricePerLiter ? formatIDR(periodStats.avgPricePerLiter) : '—'}
            </div>
          </div>
          <div>
            <div style={{ color: 'var(--ios-secondary)' }}>Efisiensi Terbaik</div>
            <div className="text-[16px] font-semibold tabular-nums" style={{ color: 'var(--ios-green)' }}>
              {formatEfficiency(periodStats.bestKmPerLiter, efficiencyUnit)}
            </div>
          </div>
          <div>
            <div style={{ color: 'var(--ios-secondary)' }}>Efisiensi Terboros</div>
            <div className="text-[16px] font-semibold tabular-nums" style={{ color: 'var(--ios-orange)' }}>
              {formatEfficiency(periodStats.worstKmPerLiter, efficiencyUnit)}
            </div>
          </div>
        </div>

        <div className="pt-3 ios-hairline-t grid grid-cols-2 gap-4 text-[12px]">
          <div className="flex items-center justify-between gap-2">
            <span style={{ color: 'var(--ios-secondary)' }}>Biaya / km</span>
            <span className="font-semibold tabular-nums">
              {periodStats.costPerKmTotal
                ? `${formatIDR(periodStats.costPerKmTotal)}/km`
                : '—'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span style={{ color: 'var(--ios-secondary)' }}>Trip GPS</span>
            <span className="font-semibold tabular-nums">
              {periodStats.tripCount > 0
                ? `${periodStats.tripCount}x (${formatNumber(periodStats.tripDistanceKm, 1)} km)`
                : '—'}
            </span>
          </div>
        </div>
      </section>

      {/* Monthly Spending Bar Chart (Apple Health Style) */}
      <section className="ios-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[14px] font-semibold">
            <Fuel size={17} style={{ color: 'var(--ios-blue)' }} />
            <span>Pengeluaran 6 Bulan Terakhir</span>
          </div>
          <div className="flex items-center gap-3 text-[11px] shrink-0" style={{ color: 'var(--ios-secondary)' }}>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: 'var(--ios-blue)' }} />
              BBM
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm inline-block" style={{ backgroundColor: 'var(--ios-orange)' }} />
              Lainnya
            </span>
          </div>
        </div>

        <div className="grid grid-cols-6 gap-1.5 items-end h-44 pt-2">
          {monthly.map((m) => {
            const total = m.fuelCost + m.otherCost;
            const fuelPct = Math.round((m.fuelCost / maxMonthlySpend) * 100);
            const otherPct = Math.round((m.otherCost / maxMonthlySpend) * 100);
            const isSelected = filterMode === 'month' && selectedMonth === m.key;
            const isDimmed = filterMode === 'month' && !isSelected;

            return (
              <button
                key={m.key}
                type="button"
                aria-pressed={isSelected}
                aria-label={`Filter statistik bulan ${m.label}`}
                onClick={() => handleSelectMonthBar(m.key)}
                className="flex flex-col items-center h-full justify-end gap-1.5 rounded-xl py-1.5 px-1 transition-all active:scale-95"
                style={{
                  backgroundColor: isSelected ? 'var(--ios-fill)' : 'transparent',
                  opacity: isDimmed ? 0.55 : 1,
                }}
              >
                <div
                  className="text-[10px] tabular-nums truncate max-w-full"
                  style={{
                    color: isSelected ? 'var(--ios-label)' : 'var(--ios-secondary)',
                    fontWeight: isSelected ? 600 : 400,
                  }}
                >
                  {total > 0 ? formatIDRCompact(total).replace('Rp ', '') : '0'}
                </div>
                <div
                  className="w-full max-w-[30px] flex flex-col justify-end rounded-lg overflow-hidden"
                  style={{
                    height: '92px',
                    backgroundColor: 'var(--ios-fill)',
                    outline: isSelected ? '2px solid var(--ios-blue)' : 'none',
                    outlineOffset: '1px',
                  }}
                >
                  {otherPct > 0 && (
                    <div
                      style={{
                        height: `${Math.max(4, otherPct)}%`,
                        backgroundColor: 'var(--ios-orange)',
                      }}
                    />
                  )}
                  {fuelPct > 0 && (
                    <div
                      style={{
                        height: `${Math.max(4, fuelPct)}%`,
                        backgroundColor: 'var(--ios-blue)',
                      }}
                    />
                  )}
                </div>
                <div
                  className="text-[11px]"
                  style={{
                    color: isSelected ? 'var(--ios-blue)' : 'var(--ios-secondary)',
                    fontWeight: isSelected ? 700 : 500,
                  }}
                >
                  {m.label}
                </div>
              </button>
            );
          })}
        </div>

        <p className="text-[11px] text-center" style={{ color: 'var(--ios-tertiary)' }}>
          {filterMode === 'month'
            ? 'Ketuk bulan lain untuk berpindah, atau ketuk ulang bulan aktif untuk lihat keseluruhan.'
            : 'Ketuk salah satu batang bulan untuk melihat statistik bulan tersebut.'}
        </p>
      </section>

      {/* Fuel Efficiency Trend SVG Line Chart */}
      <section className="ios-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[14px] font-semibold">
            <Gauge size={17} style={{ color: 'var(--ios-green)' }} />
            <span>Tren Konsumsi BBM</span>
          </div>
          <span className="text-[12px] font-semibold tabular-nums" style={{ color: 'var(--ios-green)' }}>
            Avg: {formatEfficiency(periodStats.avgKmPerLiter, efficiencyUnit)}
          </span>
        </div>

        {effSeries.length < 2 ? (
          <p className="text-[13px] py-4 text-center" style={{ color: 'var(--ios-secondary)' }}>
            {filterMode === 'month'
              ? effSeries.length === 1
                ? `Tercatat 1 interval Full Tank di ${periodStats.label} (${formatEfficiency(effSeries[0].kmPerLiter, efficiencyUnit)}). Butuh minimal 2 interval untuk grafik tren.`
                : `Belum ada interval Full Tank di ${periodStats.label}.`
              : 'Butuh minimal 2 interval Full Tank untuk menampilkan grafik tren konsumsi.'}
          </p>
        ) : (
          <MiniLineChart
            values={effSeries.map((l) =>
              efficiencyUnit === 'L/100km'
                ? l.lPer100Km ?? 0
                : l.kmPerLiter ?? 0
            )}
            labels={effSeries.map((l) => formatDateShort(l.date))}
            color="var(--ios-green)"
            formatValue={(v) =>
              `${formatNumber(v, 1)} ${efficiencyUnit === 'L/100km' ? 'L/100' : 'km/L'}`
            }
          />
        )}
      </section>

      {/* Fuel Price Fluctuation */}
      <section className="ios-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-[14px] font-semibold">
            <TrendingUp size={17} style={{ color: 'var(--ios-indigo)' }} />
            <span>Fluktuasi Harga BBM / Liter</span>
          </div>
        </div>

        {priceSeries.length < 2 ? (
          <p className="text-[13px] py-4 text-center" style={{ color: 'var(--ios-secondary)' }}>
            {filterMode === 'month'
              ? priceSeries.length === 1
                ? `Tercatat 1 pengisian di ${periodStats.label} (${formatIDR(priceSeries[0].pricePerLiter)}/L). Butuh minimal 2 pengisian untuk grafik fluktuasi.`
                : `Belum ada pengisian BBM di ${periodStats.label}.`
              : 'Catat minimal 2 pengisian untuk melihat grafik harga.'}
          </p>
        ) : (
          <MiniLineChart
            values={priceSeries.map((l) => l.pricePerLiter)}
            labels={priceSeries.map((l) => formatDateShort(l.date))}
            color="var(--ios-indigo)"
            formatValue={(v) => formatIDR(v)}
          />
        )}
      </section>

      {/* Cost Breakdown by Category */}
      <section className="ios-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[14px] font-semibold">Komposisi Biaya Kendaraan</h2>
          {filterMode === 'month' && (
            <span className="text-[12px] font-medium" style={{ color: 'var(--ios-secondary)' }}>
              {periodStats.label}
            </span>
          )}
        </div>
        {categoryBreakdown.length === 0 ? (
          <p className="text-[13px]" style={{ color: 'var(--ios-secondary)' }}>
            {filterMode === 'month'
              ? `Belum ada data biaya di ${periodStats.label}.`
              : 'Belum ada data biaya.'}
          </p>
        ) : (
          <div className="space-y-2.5">
            {categoryBreakdown.map(([cat, amount]) => {
              const pct =
                periodStats.totalCost > 0
                  ? (amount / periodStats.totalCost) * 100
                  : 0;
              return (
                <div key={cat} className="space-y-1">
                  <div className="flex items-center justify-between text-[13px]">
                    <span className="font-medium">{cat}</span>
                    <span className="tabular-nums" style={{ color: 'var(--ios-secondary)' }}>
                      {formatIDR(amount)} ({Math.round(pct)}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--ios-fill)' }}>
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${pct}%`,
                        backgroundColor:
                          cat === 'BBM' ? 'var(--ios-blue)' : 'var(--ios-orange)',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

interface MiniLineChartProps {
  values: number[];
  labels: string[];
  color: string;
  formatValue: (v: number) => string;
}

function MiniLineChart({
  values,
  labels,
  color,
  formatValue,
}: MiniLineChartProps) {
  const w = 320;
  const h = 110;
  const padX = 14;
  const padY = 16;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;

  const pts = values.map((v, idx) => {
    const x =
      padX + (idx / Math.max(1, values.length - 1)) * (w - padX * 2);
    const y = h - padY - ((v - min) / span) * (h - padY * 2);
    return { x, y, v, label: labels[idx] };
  });

  const pathD = pts
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');

  return (
    <div className="space-y-2">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-28 block"
        role="img"
        aria-label="Grafik tren"
      >
        <path
          d={pathD}
          fill="none"
          stroke={color}
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {pts.map((p, i) => (
          <circle
            key={i}
            cx={p.x}
            cy={p.y}
            r="4"
            fill={color}
            stroke="var(--ios-card)"
            strokeWidth="2"
          />
        ))}
      </svg>
      <div className="flex items-center justify-between text-[11px] tabular-nums" style={{ color: 'var(--ios-secondary)' }}>
        <span>Min: {formatValue(min)}</span>
        <span>Terbaru: {formatValue(values[values.length - 1])}</span>
        <span>Max: {formatValue(max)}</span>
      </div>
    </div>
  );
}
