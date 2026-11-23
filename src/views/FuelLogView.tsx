import { useMemo, useState } from 'react';
import { Fuel, MapPin, Plus, Search } from 'lucide-react';
import type { EfficiencyUnit } from '../types/models';
import {
  type ComputedFuelLog,
  formatDateShort,
  formatEfficiency,
  formatIDR,
  formatMonthYear,
  formatNumber,
  formatTimeShort,
} from '../utils/calculations';

interface FuelLogViewProps {
  logs: ComputedFuelLog[];
  efficiencyUnit: EfficiencyUnit;
  onAdd: () => void;
  onEdit: (log: ComputedFuelLog) => void;
}

export function FuelLogView({
  logs,
  efficiencyUnit,
  onAdd,
  onEdit,
}: FuelLogViewProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) =>
        l.stationName.toLowerCase().includes(q) ||
        l.fuelType.toLowerCase().includes(q) ||
        (l.notes ?? '').toLowerCase().includes(q) ||
        String(l.odometer).includes(q)
    );
  }, [logs, query]);

  const grouped = useMemo(() => {
    const map = new Map<string, ComputedFuelLog[]>();
    for (const log of filtered) {
      const label = formatMonthYear(log.date);
      const list = map.get(label) ?? [];
      list.push(log);
      map.set(label, list);
    }
    return Array.from(map.entries());
  }, [filtered]);

  return (
    <div className="space-y-4">
      <header className="flex items-end justify-between pt-1">
        <div>
          <p className="text-[13px] font-medium uppercase tracking-wide" style={{ color: 'var(--ios-secondary)' }}>
            Timeline Pengisian
          </p>
          <h1 className="text-[34px] font-bold tracking-tight leading-tight">
            Log BBM
          </h1>
        </div>
        <button
          type="button"
          onClick={onAdd}
          aria-label="Tambah pengisian BBM"
          className="w-9 h-9 rounded-full flex items-center justify-center btn-primary shadow-sm active:opacity-75"
        >
          <Plus size={20} strokeWidth={2.5} />
        </button>
      </header>

      {/* iOS Search Bar inside <search> semantic wrapper */}
      <search>
        <div
          className="flex items-center gap-2 px-3 py-2 rounded-xl"
          style={{ backgroundColor: 'var(--ios-fill)' }}
        >
          <Search size={17} style={{ color: 'var(--ios-secondary)' }} />
          <label htmlFor="fuel-search" className="visually-hidden">
            Cari SPBU, jenis BBM, atau odometer
          </label>
          <input
            id="fuel-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari SPBU, Pertamax, odometer..."
            className="w-full bg-transparent outline-none text-[16px]"
          />
        </div>
      </search>

      {grouped.length === 0 ? (
        <div className="ios-card p-8 text-center space-y-2">
          <Fuel size={32} className="mx-auto opacity-40" />
          <p className="text-[15px] font-medium">Tidak ada catatan BBM</p>
          <p className="text-[13px]" style={{ color: 'var(--ios-secondary)' }}>
            Tambahkan pengisian pertama untuk mulai memantau konsumsi km/L.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {grouped.map(([monthLabel, items]) => {
            const monthTotal = items.reduce((s, i) => s + i.totalCost, 0);
            const monthLiters = items.reduce((s, i) => s + i.liters, 0);
            return (
              <section key={monthLabel} className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-[13px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ios-secondary)' }}>
                    {monthLabel}
                  </h2>
                  <span className="text-[12px] font-medium tabular-nums" style={{ color: 'var(--ios-secondary)' }}>
                    {formatNumber(monthLiters, 1)} L • {formatIDR(monthTotal)}
                  </span>
                </div>

                <div className="ios-card divide-y" style={{ borderColor: 'var(--ios-separator)' }}>
                  {items.map((log) => (
                    <button
                      key={log.id}
                      type="button"
                      onClick={() => onEdit(log)}
                      className="w-full p-3.5 text-left flex items-start justify-between gap-3 active:opacity-70"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                          style={{
                            backgroundColor: 'var(--ios-fill)',
                            color: 'var(--ios-blue)',
                          }}
                        >
                          <Fuel size={19} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[15px] font-semibold truncate">
                              {log.stationName || log.fuelType}
                            </span>
                            {!log.isFullTank && (
                              <span
                                className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                                style={{
                                  backgroundColor: 'var(--ios-fill)',
                                  color: 'var(--ios-orange)',
                                }}
                              >
                                Parsial
                              </span>
                            )}
                            {log.isMissedPrevious && (
                              <span
                                className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                                style={{
                                  backgroundColor: 'var(--ios-fill)',
                                  color: 'var(--ios-red)',
                                }}
                              >
                                Terlewat
                              </span>
                            )}
                          </div>

                          <div className="text-[12px] tabular-nums mt-0.5" style={{ color: 'var(--ios-secondary)' }}>
                            {formatDateShort(log.date)} • {formatTimeShort(log.date)}
                          </div>

                          <div className="text-[12px] tabular-nums mt-1 flex items-center gap-2 flex-wrap" style={{ color: 'var(--ios-secondary)' }}>
                            <span>{log.odometer.toLocaleString('id-ID')} km</span>
                            {log.tripDistanceKm !== null && (
                              <span style={{ color: 'var(--ios-blue)' }}>
                                +{log.tripDistanceKm.toLocaleString('id-ID')} km
                              </span>
                            )}
                            <span>• {formatNumber(log.liters, 2)} L</span>
                            <span>@ {formatIDR(log.pricePerLiter)}</span>
                          </div>

                          {log.lat !== undefined && (
                            <div className="flex items-center gap-2.5 mt-1.5 text-[11px]" style={{ color: 'var(--ios-secondary)' }}>
                              <span className="inline-flex items-center gap-0.5">
                                <MapPin size={12} style={{ color: 'var(--ios-green)' }} /> GPS
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-[15px] font-semibold tabular-nums">
                          {formatIDR(log.totalCost)}
                        </div>
                        {log.kmPerLiter !== null ? (
                          <div
                            className="inline-block mt-1 px-2 py-0.5 rounded-full text-[12px] font-semibold tabular-nums"
                            style={{
                              backgroundColor: 'rgba(52, 199, 89, 0.14)',
                              color: 'var(--ios-green)',
                            }}
                          >
                            {formatEfficiency(log.kmPerLiter, efficiencyUnit)}
                          </div>
                        ) : (
                          <div className="text-[11px] mt-1" style={{ color: 'var(--ios-tertiary)' }}>
                            {log.isFullTank ? 'Titik awal' : 'Menunggu penuh'}
                          </div>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
