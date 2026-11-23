import { useMemo } from 'react';
import { BarChart3, Fuel, Gauge, TrendingUp } from 'lucide-react';
import type { EfficiencyUnit, ExpenseLog, FuelLog } from '../types/models';
import {
  type ComputedFuelLog,
  type VehicleStatsSummary,
  computeMonthlyBuckets,
  formatDateShort,
  formatEfficiency,
  formatIDR,
  formatIDRCompact,
  formatNumber,
} from '../utils/calculations';

interface StatsViewProps {
  stats: VehicleStatsSummary;
  computedFuelLogs: ComputedFuelLog[];
  rawFuelLogs: FuelLog[];
  expenses: ExpenseLog[];
  efficiencyUnit: EfficiencyUnit;
}

export function StatsView({
  stats,
  computedFuelLogs,
  rawFuelLogs,
  expenses,
  efficiencyUnit,
}: StatsViewProps) {
  const monthly = useMemo(
    () => computeMonthlyBuckets(rawFuelLogs, expenses, 6),
    [rawFuelLogs, expenses]
  );

  const maxMonthlySpend = useMemo(
    () => Math.max(1, ...monthly.map((m) => m.fuelCost + m.otherCost)),
    [monthly]
  );

  const effSeries = useMemo(() => {
    return [...computedFuelLogs]
      .reverse()
      .filter((l) => l.kmPerLiter !== null && l.kmPerLiter > 0)
      .slice(-10);
  }, [computedFuelLogs]);

  const priceSeries = useMemo(() => {
    return [...computedFuelLogs].reverse().slice(-10);
  }, [computedFuelLogs]);

  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, number>();
    if (stats.totalFuelCost > 0) {
      map.set('BBM', stats.totalFuelCost);
    }
    for (const e of expenses) {
      map.set(e.category, (map.get(e.category) ?? 0) + e.amount);
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [stats.totalFuelCost, expenses]);

  return (
    <div className="space-y-5">
      <header className="pt-1">
        <p className="text-[13px] font-medium uppercase tracking-wide" style={{ color: 'var(--ios-secondary)' }}>
          Analitik Kendaraan
        </p>
        <h1 className="text-[28px] sm:text-[34px] font-bold tracking-tight leading-tight">
          Statistik
        </h1>
      </header>

      {/* Fuelio Key Numbers Grid */}
      <section className="ios-card p-4 space-y-3">
        <div className="flex items-center gap-2 text-[14px] font-semibold">
          <BarChart3 size={17} style={{ color: 'var(--ios-blue)' }} />
          <span>Ringkasan Keseluruhan</span>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 gap-y-3 gap-x-4 text-[13px]">
          <div>
            <div style={{ color: 'var(--ios-secondary)' }}>Total Pengeluaran</div>
            <div className="text-[17px] font-bold tabular-nums">
              {formatIDR(stats.totalCost)}
            </div>
          </div>
          <div>
            <div style={{ color: 'var(--ios-secondary)' }}>Total BBM Terisi</div>
            <div className="text-[17px] font-bold tabular-nums">
              {formatNumber(stats.totalLiters, 1)} L ({stats.fillUpCount}x)
            </div>
          </div>
          <div>
            <div style={{ color: 'var(--ios-secondary)' }}>Jarak Tercatat</div>
            <div className="text-[17px] font-bold tabular-nums">
              {stats.totalDistanceKm.toLocaleString('id-ID')} km
            </div>
          </div>
          <div>
            <div style={{ color: 'var(--ios-secondary)' }}>Rata-rata Harga/L</div>
            <div className="text-[17px] font-bold tabular-nums">
              {stats.avgPricePerLiter ? formatIDR(stats.avgPricePerLiter) : '—'}
            </div>
          </div>
          <div>
            <div style={{ color: 'var(--ios-secondary)' }}>Efisiensi Terbaik</div>
            <div className="text-[16px] font-semibold tabular-nums" style={{ color: 'var(--ios-green)' }}>
              {formatEfficiency(stats.bestKmPerLiter, efficiencyUnit)}
            </div>
          </div>
          <div>
            <div style={{ color: 'var(--ios-secondary)' }}>Efisiensi Terboros</div>
            <div className="text-[16px] font-semibold tabular-nums" style={{ color: 'var(--ios-orange)' }}>
              {formatEfficiency(stats.worstKmPerLiter, efficiencyUnit)}
            </div>
          </div>
        </div>
      </section>

      {/* Monthly Spending Bar Chart (Apple Health Style) */}
      <section className="ios-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-[14px] font-semibold">
            <Fuel size={17} style={{ color: 'var(--ios-blue)' }} />
            <span>Pengeluaran 6 Bulan Terakhir</span>
          </div>
          <div className="flex items-center gap-3 text-[11px]" style={{ color: 'var(--ios-secondary)' }}>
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

        <div className="grid grid-cols-6 gap-2 items-end h-40 pt-4">
          {monthly.map((m) => {
            const total = m.fuelCost + m.otherCost;
            const fuelPct = Math.round((m.fuelCost / maxMonthlySpend) * 100);
            const otherPct = Math.round((m.otherCost / maxMonthlySpend) * 100);
            return (
              <div key={m.key} className="flex flex-col items-center h-full justify-end gap-1.5">
                <div className="text-[10px] tabular-nums truncate max-w-full" style={{ color: 'var(--ios-secondary)' }}>
                  {total > 0 ? formatIDRCompact(total).replace('Rp ', '') : '0'}
                </div>
                <div
                  className="w-full max-w-[30px] flex flex-col justify-end rounded-lg overflow-hidden"
                  style={{ height: '92px', backgroundColor: 'var(--ios-fill)' }}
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
                <div className="text-[11px] font-medium" style={{ color: 'var(--ios-secondary)' }}>
                  {m.label}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Fuel Efficiency Trend SVG Line Chart */}
      <section className="ios-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-[14px] font-semibold">
            <Gauge size={17} style={{ color: 'var(--ios-green)' }} />
            <span>Tren Konsumsi BBM</span>
          </div>
          <span className="text-[12px] font-semibold tabular-nums" style={{ color: 'var(--ios-green)' }}>
            Avg: {formatEfficiency(stats.avgKmPerLiter, efficiencyUnit)}
          </span>
        </div>

        {effSeries.length < 2 ? (
          <p className="text-[13px] py-4 text-center" style={{ color: 'var(--ios-secondary)' }}>
            Butuh minimal 2 interval Full Tank untuk menampilkan grafik tren konsumsi.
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
            Catat minimal 2 pengisian untuk melihat grafik harga.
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
        <h2 className="text-[14px] font-semibold">Komposisi Biaya Kendaraan</h2>
        {categoryBreakdown.length === 0 ? (
          <p className="text-[13px]" style={{ color: 'var(--ios-secondary)' }}>
            Belum ada data biaya.
          </p>
        ) : (
          <div className="space-y-2.5">
            {categoryBreakdown.map(([cat, amount]) => {
              const pct = stats.totalCost > 0 ? (amount / stats.totalCost) * 100 : 0;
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
