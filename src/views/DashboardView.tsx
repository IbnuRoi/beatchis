import {
  BellRing,
  Car,
  ChevronRight,
  Droplets,
  Fuel,
  Gauge,
  Navigation,
  Plus,
  Receipt,
  Route,
  Wrench,
} from 'lucide-react';
import { VehicleDropdown } from '../components/VehicleDropdown';
import type {
  AppTab,
  EfficiencyUnit,
  ExpenseLog,
  Reminder,
  TripRecord,
  Vehicle,
} from '../types/models';
import {
  type ComputedFuelLog,
  type EstimatedFuelLevel,
  type VehicleStatsSummary,
  formatDateShort,
  formatEfficiency,
  formatIDR,
  formatIDRCompact,
  formatNumber,
  sortRemindersByNearest,
} from '../utils/calculations';

interface DashboardViewProps {
  userDisplayName?: string;
  vehicles: Vehicle[];
  activeVehicle: Vehicle | undefined;
  stats: VehicleStatsSummary;
  estimatedFuel: EstimatedFuelLevel | null;
  efficiencyUnit: EfficiencyUnit;
  recentFuelLogs: ComputedFuelLog[];
  recentTrips: TripRecord[];
  reminders: Reminder[];
  recentExpenses: ExpenseLog[];
  onSelectVehicle: (id: string) => void;
  onAddVehicle: () => void;
  onAddFuel: () => void;
  onAddExpense: () => void;
  onOpenTrips: () => void;
  onNavigateTab: (tab: AppTab) => void;
  onEditFuel: (log: ComputedFuelLog) => void;
}

export function DashboardView({
  userDisplayName,
  vehicles,
  activeVehicle,
  stats,
  estimatedFuel,
  efficiencyUnit,
  recentFuelLogs,
  recentTrips,
  reminders,
  onSelectVehicle,
  onAddVehicle,
  onAddFuel,
  onAddExpense,
  onOpenTrips,
  onNavigateTab,
  onEditFuel,
}: DashboardViewProps) {
  const activeReminders = sortRemindersByNearest(
    reminders.filter((r) => !r.isCompleted),
    stats.currentOdometer
  ).slice(0, 3);

  return (
    <div className="space-y-5">
      {/* iOS Large Title + Vehicle Selector */}
      <header className="flex flex-wrap items-end justify-between gap-2.5 sm:gap-3 pt-1">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] sm:text-[13px] font-medium uppercase tracking-wide truncate" style={{ color: 'var(--ios-secondary)' }}>
            Beatchis Tracker
          </p>
          <h1 className="text-[28px] sm:text-[34px] font-bold tracking-tight leading-tight">
            Ringkasan
          </h1>
          {userDisplayName && (
            <p className="text-[14px] sm:text-[15px] font-medium mt-0.5 truncate" style={{ color: 'var(--ios-secondary)' }}>
              Halo, <span className="font-semibold" style={{ color: 'var(--ios-text)' }}>{userDisplayName}</span>
            </p>
          )}
        </div>

        {vehicles.length > 0 && (
          <div className="shrink-0 max-w-full">
            <VehicleDropdown
              vehicles={vehicles}
              activeVehicleId={activeVehicle?.id ?? vehicles[0].id}
              onSelect={onSelectVehicle}
            />
          </div>
        )}
      </header>

      {/* First-time Onboarding Prompt for Fresh Users */}
      {vehicles.length === 0 && (
        <section className="ios-card p-4 space-y-3" style={{ borderColor: 'var(--ios-blue)' }}>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl btn-primary flex items-center justify-center shrink-0">
              <Car size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold">Tambahkan Kendaraan Pertama</h2>
              <p className="text-[12px]" style={{ color: 'var(--ios-secondary)' }}>
                Buat profil motor atau mobil Anda terlebih dahulu untuk mulai mencatat BBM dan Trip GPS.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onAddVehicle}
            className="w-full py-2.5 rounded-xl btn-primary text-[14px] font-semibold flex items-center justify-center gap-1.5"
          >
            <Plus size={16} /> Tambah Kendaraan Sekarang
          </button>
        </section>
      )}

      {/* Quick Action Buttons (iPhone Style) */}
      <section aria-label="Aksi Cepat" className="grid grid-cols-3 gap-2 sm:gap-3">
        <button
          type="button"
          onClick={onAddFuel}
          className="flex flex-col items-center justify-center gap-1.5 py-3 px-1.5 sm:px-2 rounded-2xl btn-primary font-semibold text-[12px] sm:text-[13px] shadow-sm active:scale-[0.98] transition-transform min-w-0"
        >
          <Plus size={20} strokeWidth={2.5} />
          <span className="truncate max-w-full">Isi BBM</span>
        </button>

        <button
          type="button"
          onClick={onOpenTrips}
          className="flex flex-col items-center justify-center gap-1.5 py-3 px-1.5 sm:px-2 rounded-2xl btn-success font-semibold text-[12px] sm:text-[13px] shadow-sm active:scale-[0.98] transition-transform min-w-0"
        >
          <Navigation size={20} strokeWidth={2.3} />
          <span className="truncate max-w-full">Trip GPS</span>
        </button>

        <button
          type="button"
          onClick={onAddExpense}
          className="flex flex-col items-center justify-center gap-1.5 py-3 px-1.5 sm:px-2 rounded-2xl font-semibold text-[12px] sm:text-[13px] ios-card active:scale-[0.98] transition-transform min-w-0"
          style={{ color: 'var(--ios-orange)' }}
        >
          <Receipt size={20} strokeWidth={2.2} />
          <span className="truncate max-w-full">Biaya Lain</span>
        </button>
      </section>

      {/* Hero Efficiency Card (Fuelio style) */}
      <section className="ios-card p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[13px] font-medium" style={{ color: 'var(--ios-secondary)' }}>
              <Gauge size={15} className="shrink-0" style={{ color: 'var(--ios-blue)' }} />
              <span>Konsumsi BBM Rata-rata</span>
            </div>
            <div className="text-[26px] sm:text-[32px] font-bold tracking-tight tabular-nums mt-0.5">
              {formatEfficiency(stats.avgKmPerLiter, efficiencyUnit)}
            </div>
          </div>

          <div className="text-left sm:text-right min-w-0">
            <div className="text-[12px]" style={{ color: 'var(--ios-secondary)' }}>
              Odometer
            </div>
            <div className="text-[15px] sm:text-[16px] font-semibold tabular-nums">
              {stats.currentOdometer.toLocaleString('id-ID')} km
            </div>
          </div>
        </div>

        <div
          className="grid grid-cols-3 gap-2 pt-3 ios-hairline-t text-center"
        >
          <div>
            <div className="text-[11px]" style={{ color: 'var(--ios-secondary)' }}>
              Terakhir
            </div>
            <div className="text-[14px] font-semibold tabular-nums mt-0.5" style={{ color: 'var(--ios-blue)' }}>
              {formatEfficiency(stats.lastKmPerLiter, efficiencyUnit)}
            </div>
          </div>
          <div>
            <div className="text-[11px]" style={{ color: 'var(--ios-secondary)' }}>
              Terbaik
            </div>
            <div className="text-[14px] font-semibold tabular-nums mt-0.5" style={{ color: 'var(--ios-green)' }}>
              {formatEfficiency(stats.bestKmPerLiter, efficiencyUnit)}
            </div>
          </div>
          <div>
            <div className="text-[11px]" style={{ color: 'var(--ios-secondary)' }}>
              Harga/L
            </div>
            <div className="text-[14px] font-semibold tabular-nums mt-0.5">
              {stats.lastPricePerLiter ? formatIDR(stats.lastPricePerLiter) : '—'}
            </div>
          </div>
        </div>
      </section>

      {/* Estimated Remaining Fuel Tank Gauge */}
      {estimatedFuel && (
        <section aria-label="Perkiraan Sisa BBM" className="ios-card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Fuel
                size={16}
                className="shrink-0"
                style={{
                  color:
                    estimatedFuel.status === 'critical'
                      ? 'var(--ios-red)'
                      : estimatedFuel.status === 'low'
                      ? 'var(--ios-orange)'
                      : estimatedFuel.status === 'ok'
                      ? 'var(--ios-green)'
                      : 'var(--ios-blue)',
                }}
              />
              <h2 className="text-[14px] font-semibold truncate">
                Perkiraan Sisa BBM
              </h2>
            </div>

            <span
              className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full shrink-0"
              style={{
                backgroundColor: 'var(--ios-fill)',
                color:
                  estimatedFuel.status === 'critical'
                    ? 'var(--ios-red)'
                    : estimatedFuel.status === 'low'
                    ? 'var(--ios-orange)'
                    : estimatedFuel.status === 'ok'
                    ? 'var(--ios-green)'
                    : 'var(--ios-secondary)',
              }}
            >
              {estimatedFuel.status === 'critical'
                ? 'Segera Isi BBM'
                : estimatedFuel.status === 'low'
                ? 'Mulai Menipis'
                : estimatedFuel.status === 'ok'
                ? 'Aman'
                : 'Belum Ada Log'}
            </span>
          </div>

          {!estimatedFuel.hasFuelHistory ? (
            <div className="flex items-center justify-between gap-3">
              <p className="text-[12px] leading-relaxed" style={{ color: 'var(--ios-secondary)' }}>
                Catat pengisian BBM pertama untuk memantau perkiraan sisa tangki ({formatNumber(estimatedFuel.tankCapacityLiters, 1)} L).
              </p>
              <button
                type="button"
                onClick={onAddFuel}
                className="px-3 py-1.5 rounded-xl btn-primary text-[12px] font-semibold shrink-0 active:opacity-80"
              >
                Isi BBM
              </button>
            </div>
          ) : (
            <>
              <div className="flex items-end justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-baseline gap-1.5 flex-wrap">
                    <span className="font-display text-[24px] sm:text-[28px] font-bold tracking-tight leading-none tabular-nums">
                      ~{formatNumber(estimatedFuel.remainingLiters, 1)} L
                    </span>
                    <span className="text-[12px] font-medium tabular-nums" style={{ color: 'var(--ios-secondary)' }}>
                      / {formatNumber(estimatedFuel.tankCapacityLiters, 1)} L ({estimatedFuel.remainingPct}%)
                    </span>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="text-[11px]" style={{ color: 'var(--ios-secondary)' }}>
                    Estimasi Jarak
                  </div>
                  <div className="text-[15px] font-bold tabular-nums">
                    ±{estimatedFuel.estimatedRangeKm.toLocaleString('id-ID')} km
                  </div>
                </div>
              </div>

              {/* Visual Fuel Gauge Bar (E - 1/2 - F) */}
              <div className="space-y-1">
                <div
                  className="h-3 rounded-full overflow-hidden relative"
                  style={{ backgroundColor: 'var(--ios-fill)' }}
                  role="progressbar"
                  aria-label="Perkiraan persentase sisa BBM di tangki"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={estimatedFuel.remainingPct}
                >
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.max(estimatedFuel.remainingPct > 0 ? 4 : 0, estimatedFuel.remainingPct)}%`,
                      backgroundColor:
                        estimatedFuel.status === 'critical'
                          ? 'var(--ios-red)'
                          : estimatedFuel.status === 'low'
                          ? 'var(--ios-orange)'
                          : 'var(--ios-green)',
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] font-semibold tabular-nums px-0.5" style={{ color: 'var(--ios-tertiary)' }}>
                  <span>E</span>
                  <span>¼</span>
                  <span>½</span>
                  <span>¾</span>
                  <span>F</span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 text-[11px]" style={{ color: 'var(--ios-secondary)' }}>
                <span className="truncate">
                  Terpakai ~{formatNumber(estimatedFuel.fuelUsedSinceLastFuelLiters, 2)} L ({formatNumber(estimatedFuel.distanceSinceLastFuelKm, 1)} km) • Acuan {formatNumber(estimatedFuel.kmPerLiterUsed, 1)} km/L
                  {estimatedFuel.efficiencySource === 'default' ? ' (default)' : ''}
                </span>
                {estimatedFuel.status === 'critical' && (
                  <button
                    type="button"
                    onClick={onAddFuel}
                    className="text-[11px] font-semibold shrink-0 active:opacity-70"
                    style={{ color: 'var(--ios-blue)' }}
                  >
                    Catat Isi →
                  </button>
                )}
              </div>
            </>
          )}
        </section>
      )}

      {/* This Month Responsive Summary Cards */}
      <section aria-label="Ringkasan Bulan Ini" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="ios-card p-3.5 min-w-0">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[12px] font-medium truncate" style={{ color: 'var(--ios-secondary)' }}>
              BBM Bulan Ini
            </span>
            <Fuel size={16} className="shrink-0" style={{ color: 'var(--ios-blue)' }} />
          </div>
          <div className="text-[17px] sm:text-[20px] font-bold tabular-nums mt-1.5 truncate">
            {formatIDRCompact(stats.thisMonthFuelCost)}
          </div>
          <div className="text-[11px] mt-0.5 tabular-nums truncate" style={{ color: 'var(--ios-secondary)' }}>
            Total: {formatIDRCompact(stats.totalFuelCost)}
          </div>
        </div>

        <div className="ios-card p-3.5 min-w-0">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[12px] font-medium truncate" style={{ color: 'var(--ios-secondary)' }}>
              Biaya Lain
            </span>
            <Wrench size={16} className="shrink-0" style={{ color: 'var(--ios-orange)' }} />
          </div>
          <div className="text-[17px] sm:text-[20px] font-bold tabular-nums mt-1.5 truncate">
            {formatIDRCompact(stats.thisMonthOtherCost)}
          </div>
          <div className="text-[11px] mt-0.5 tabular-nums truncate" style={{ color: 'var(--ios-secondary)' }}>
            Total: {formatIDRCompact(stats.totalOtherCost)}
          </div>
        </div>

        <div className="ios-card p-3.5 min-w-0">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[12px] font-medium truncate" style={{ color: 'var(--ios-secondary)' }}>
              Biaya per km
            </span>
            <Droplets size={16} className="shrink-0" style={{ color: 'var(--ios-indigo)' }} />
          </div>
          <div className="text-[17px] sm:text-[20px] font-bold tabular-nums mt-1.5 truncate">
            {stats.costPerKmFuel ? `${formatIDR(stats.costPerKmFuel)}/km` : '—'}
          </div>
          <div className="text-[11px] mt-0.5 tabular-nums truncate" style={{ color: 'var(--ios-secondary)' }}>
            +Servis: {stats.costPerKmTotal ? `${formatIDR(stats.costPerKmTotal)}/km` : '—'}
          </div>
        </div>

        <div className="ios-card p-3.5 min-w-0">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[12px] font-medium truncate" style={{ color: 'var(--ios-secondary)' }}>
              Trip GPS Tercatat
            </span>
            <Route size={16} className="shrink-0" style={{ color: 'var(--ios-green)' }} />
          </div>
          <div className="text-[17px] sm:text-[20px] font-bold tabular-nums mt-1.5 truncate">
            {formatNumber(stats.totalTripDistanceKm, 1)} km
          </div>
          <div className="text-[11px] mt-0.5 tabular-nums truncate" style={{ color: 'var(--ios-secondary)' }}>
            {stats.tripCount} perjalanan tersimpan
          </div>
        </div>
      </section>

      {/* Reminders Preview */}
      {activeReminders.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[13px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ios-secondary)' }}>
              Pengingat Servis
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('more')}
              className="text-[13px] font-medium flex items-center"
              style={{ color: 'var(--ios-blue)' }}
            >
              Lihat Semua <ChevronRight size={15} />
            </button>
          </div>
          <div className="ios-card divide-y" style={{ borderColor: 'var(--ios-separator)' }}>
            {activeReminders.map((rem) => {
              let subtitle = '';
              let progress = 0;
              let urgent = false;

              if (rem.type === 'odometer' && typeof rem.dueOdometer === 'number') {
                const remain = rem.dueOdometer - stats.currentOdometer;
                subtitle =
                  remain <= 0
                    ? `Lewat ${Math.abs(remain).toLocaleString('id-ID')} km`
                    : `Sisa ${remain.toLocaleString('id-ID')} km (target ${rem.dueOdometer.toLocaleString('id-ID')} km)`;
                const span = rem.intervalKm || 5000;
                progress = Math.min(100, Math.max(0, ((span - remain) / span) * 100));
                urgent = remain <= 500;
              } else if (rem.dueDate) {
                const daysLeft = Math.ceil(
                  (new Date(rem.dueDate).getTime() - Date.now()) / 86400_000
                );
                subtitle =
                  daysLeft <= 0
                    ? `Jatuh tempo (${formatDateShort(rem.dueDate)})`
                    : `${daysLeft} hari lagi (${formatDateShort(rem.dueDate)})`;
                progress = Math.min(100, Math.max(10, 100 - daysLeft));
                urgent = daysLeft <= 14;
              }

              return (
                <div key={rem.id} className="p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <BellRing
                        size={16}
                        style={{
                          color: urgent ? 'var(--ios-red)' : 'var(--ios-orange)',
                        }}
                      />
                      <span className="text-[15px] font-medium truncate">
                        {rem.title}
                      </span>
                    </div>
                  </div>
                  <div className="text-[12px] tabular-nums" style={{ color: urgent ? 'var(--ios-red)' : 'var(--ios-secondary)' }}>
                    {subtitle}
                  </div>
                  <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--ios-fill)' }}>
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${progress}%`,
                        backgroundColor: urgent ? 'var(--ios-red)' : 'var(--ios-blue)',
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className={`grid grid-cols-1 gap-4 items-start ${recentTrips.length > 0 ? 'md:grid-cols-2' : ''}`}>
        {/* Recent Fuel Logs */}
        <section className="space-y-2 min-w-0">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[13px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ios-secondary)' }}>
              Pengisian BBM Terakhir
            </h2>
            <button
              type="button"
              onClick={() => onNavigateTab('fuel')}
              className="text-[13px] font-medium flex items-center"
              style={{ color: 'var(--ios-blue)' }}
            >
              Semua Log <ChevronRight size={15} />
            </button>
          </div>

          <div className="ios-card divide-y" style={{ borderColor: 'var(--ios-separator)' }}>
            {recentFuelLogs.length === 0 ? (
              <div className="p-6 text-center text-[14px]" style={{ color: 'var(--ios-secondary)' }}>
                Belum ada catatan isi bensin. Ketuk <strong>Isi BBM</strong> di atas.
              </div>
            ) : (
              recentFuelLogs.slice(0, 3).map((log) => (
                <button
                  key={log.id}
                  type="button"
                  onClick={() => onEditFuel(log)}
                  className="w-full p-3.5 flex items-center justify-between gap-3 text-left active:opacity-70"
                >
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold truncate">
                      {log.stationName || log.fuelType}
                    </div>
                    <div className="text-[12px] tabular-nums mt-0.5 truncate" style={{ color: 'var(--ios-secondary)' }}>
                      {formatDateShort(log.date)} • {log.odometer.toLocaleString('id-ID')} km • {formatNumber(log.liters, 2)} L
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[15px] font-semibold tabular-nums">
                      {formatIDR(log.totalCost)}
                    </div>
                    <div
                      className="text-[12px] font-medium tabular-nums"
                      style={{
                        color: log.kmPerLiter ? 'var(--ios-green)' : 'var(--ios-secondary)',
                      }}
                    >
                      {log.kmPerLiter
                        ? formatEfficiency(log.kmPerLiter, efficiencyUnit)
                        : log.isFullTank
                        ? 'Baseline'
                        : 'Parsial'}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </section>

        {/* Recent Trips Preview */}
        {recentTrips.length > 0 && (
          <section className="space-y-2 min-w-0">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-[13px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ios-secondary)' }}>
                Trip GPS Terbaru
              </h2>
              <button
                type="button"
                onClick={() => onNavigateTab('trips')}
                className="text-[13px] font-medium flex items-center"
                style={{ color: 'var(--ios-blue)' }}
              >
                Buka Peta <ChevronRight size={15} />
              </button>
            </div>
            <div className="ios-card divide-y" style={{ borderColor: 'var(--ios-separator)' }}>
              {recentTrips.slice(0, 2).map((trip) => (
                <button
                  key={trip.id}
                  type="button"
                  onClick={() => onNavigateTab('trips')}
                  className="w-full p-3.5 flex items-center justify-between gap-3 text-left active:opacity-70"
                >
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold truncate">
                      {trip.title}
                    </div>
                    <div className="text-[12px] tabular-nums mt-0.5 truncate" style={{ color: 'var(--ios-secondary)' }}>
                      {formatDateShort(trip.startedAt)} • {formatNumber(trip.distanceKm, 1)} km • {trip.category}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-[14px] font-semibold tabular-nums" style={{ color: 'var(--ios-green)' }}>
                      ~{formatIDR(trip.estimatedCost)}
                    </div>
                    <div className="text-[11px] tabular-nums" style={{ color: 'var(--ios-secondary)' }}>
                      ~{formatNumber(trip.estimatedFuelLiters, 2)} L
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
