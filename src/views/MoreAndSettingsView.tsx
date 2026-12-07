import { useState, type ChangeEvent } from 'react';
import {
  BellRing,
  Car,
  CheckCircle2,
  ChevronRight,
  Cloud,
  DatabaseBackup,
  Download,
  Fuel,
  LogOut,
  Monitor,
  Moon,
  Plus,
  Receipt,
  RefreshCw,
  Share,
  Shield,
  Smartphone,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { AdminUsersView } from './AdminUsersView';
import { ConfirmActionDialog } from '../components/ConfirmActionDialog';
import type { ThemePreference } from '../hooks/useTheme';
import { getFuelPrice } from '../utils/fuelPrices';
import type {
  AppSettings,
  AuthState,
  EfficiencyUnit,
  ExpenseLog,
  FuelLog,
  Reminder,
  TripRecord,
  Vehicle,
} from '../types/models';
import {
  exportLogsToCSV,
  formatDateShort,
  formatIDR,
  sortRemindersByNearest,
} from '../utils/calculations';

interface MoreAndSettingsViewProps {
  vehicles: Vehicle[];
  activeVehicle: Vehicle | undefined;
  expenses: ExpenseLog[];
  reminders: Reminder[];
  allFuelLogs: FuelLog[];
  allExpenses: ExpenseLog[];
  allTrips: TripRecord[];
  allReminders: Reminder[];
  currentOdometer: number;
  settings: AppSettings;
  themePref: ThemePreference;
  systemTheme: 'light' | 'dark';
  auth: AuthState;
  isOnline: boolean;
  isSyncing: boolean;
  pendingSyncCount: number;
  cloudError: string | null;
  onChangeTheme: (pref: ThemePreference) => void;
  onSelectVehicle: (id: string) => void;
  onAddVehicle: () => void;
  onEditVehicle: (v: Vehicle) => void;
  onAddExpense: () => void;
  onEditExpense: (e: ExpenseLog) => void;
  onAddReminder: () => void;
  onEditReminder: (r: Reminder) => void;
  onToggleReminderDone: (r: Reminder) => Promise<void>;
  onUpdateSettings: (next: Partial<AppSettings>) => Promise<void>;
  onOpenFuelPrices: () => void;
  onSyncNow: () => Promise<void>;
  onLogout: () => Promise<void>;
  onImportJson: (data: {
    vehicles: Vehicle[];
    fuelLogs: FuelLog[];
    expenses: ExpenseLog[];
    trips: TripRecord[];
    reminders: Reminder[];
  }) => Promise<void>;
  onLoadSampleData: () => Promise<void>;
  onWipeLogsOnly: () => Promise<void>;
  onWipeAllData: () => Promise<void>;
}

export function MoreAndSettingsView({
  vehicles,
  activeVehicle,
  expenses,
  reminders,
  allFuelLogs,
  allExpenses,
  allTrips,
  allReminders,
  currentOdometer,
  settings,
  themePref,
  systemTheme,
  auth,
  isOnline,
  isSyncing,
  pendingSyncCount,
  cloudError,
  onChangeTheme,
  onSelectVehicle,
  onAddVehicle,
  onEditVehicle,
  onAddExpense,
  onEditExpense,
  onAddReminder,
  onEditReminder,
  onToggleReminderDone,
  onUpdateSettings,
  onOpenFuelPrices,
  onSyncNow,
  onLogout,
  onImportJson,
  onLoadSampleData,
  onWipeLogsOnly,
  onWipeAllData,
}: MoreAndSettingsViewProps) {
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [adminViewOpen, setAdminViewOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<
    | { kind: 'wipeAll' }
    | { kind: 'sampleData' }
    | { kind: 'logout' }
    | {
        kind: 'importBackup';
        data: {
          vehicles: Vehicle[];
          fuelLogs: FuelLog[];
          expenses: ExpenseLog[];
          trips: TripRecord[];
          reminders: Reminder[];
        };
      }
    | null
  >(null);

  const handleDownloadCSV = () => {
    const csv = exportLogsToCSV(vehicles, allFuelLogs, allExpenses, allTrips);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `beatchis-export-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg('File CSV berhasil diunduh.');
  };

  const handleDownloadJSON = () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      vehicles,
      fuelLogs: allFuelLogs,
      expenses: allExpenses,
      trips: allTrips,
      reminders: allReminders,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `beatchis-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg('Backup JSON berhasil diunduh.');
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setStatusMsg('Ukuran file JSON melebihi batas 10 MB.');
      e.target.value = '';
      return;
    }
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const isPlainObj = (v: unknown): v is Record<string, unknown> =>
        typeof v === 'object' && v !== null && !Array.isArray(v);
      const validEntityArr = (arr: unknown, maxLen: number): arr is Record<string, unknown>[] =>
        Array.isArray(arr) &&
        arr.length <= maxLen &&
        arr.every((item) => isPlainObj(item) && typeof item.id === 'string' && item.id.trim().length > 0);

      if (
        !isPlainObj(parsed) ||
        !validEntityArr(parsed.vehicles, 200) ||
        !validEntityArr(parsed.fuelLogs, 5000) ||
        (parsed.expenses !== undefined && !validEntityArr(parsed.expenses, 5000)) ||
        (parsed.trips !== undefined && !validEntityArr(parsed.trips, 2500)) ||
        (parsed.reminders !== undefined && !validEntityArr(parsed.reminders, 1000))
      ) {
        setStatusMsg('Format atau isi file JSON tidak valid.');
        return;
      }

      const safeJsonClone = JSON.parse(JSON.stringify({
        vehicles: parsed.vehicles,
        fuelLogs: parsed.fuelLogs,
        expenses: parsed.expenses ?? [],
        trips: parsed.trips ?? [],
        reminders: parsed.reminders ?? [],
      })) as {
        vehicles: Vehicle[];
        fuelLogs: FuelLog[];
        expenses: ExpenseLog[];
        trips: TripRecord[];
        reminders: Reminder[];
      };

      setConfirmState({ kind: 'importBackup', data: safeJsonClone });
    } catch {
      setStatusMsg('Gagal membaca file backup JSON.');
    } finally {
      e.target.value = '';
    }
  };

  if (adminViewOpen && auth.role === 'admin') {
    return (
      <AdminUsersView
        onBack={() => setAdminViewOpen(false)}
        onWipeMyLogs={onWipeLogsOnly}
      />
    );
  }

  return (
    <div className="space-y-6">
      <header className="pt-1">
        <p className="text-[13px] font-medium uppercase tracking-wide" style={{ color: 'var(--ios-secondary)' }}>
          Biaya, Pengingat & Pengaturan
        </p>
        <h1 className="text-[34px] font-bold tracking-tight leading-tight">
          Lainnya
        </h1>
      </header>

      {/* Admin Exclusive Panel Launcher */}
      {auth.role === 'admin' && (
        <section>
          <button
            type="button"
            onClick={() => setAdminViewOpen(true)}
            className="w-full ios-card p-4 flex items-center justify-between gap-3 text-left active:opacity-80"
            style={{ borderColor: 'var(--ios-blue)' }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl btn-primary flex items-center justify-center shrink-0 shadow-sm">
                <Shield size={20} />
              </div>
              <div className="min-w-0">
                <div className="text-[15px] font-bold truncate">
                  Panel Admin — {auth.displayName ?? 'Haudi'}
                </div>
                <div className="text-[12px] truncate" style={{ color: 'var(--ios-secondary)' }}>
                  Buat akun user, pantau aktivitas, &amp; atur hapus log otomatis
                </div>
              </div>
            </div>
            <ChevronRight size={18} style={{ color: 'var(--ios-blue)' }} className="shrink-0" />
          </button>
        </section>
      )}

      {statusMsg && (
        <div
          role="status"
          className="ios-card p-3 text-[13px] font-medium flex items-center justify-between"
          style={{ color: 'var(--ios-blue)' }}
        >
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg(null)} className="text-[12px] underline">
            Tutup
          </button>
        </div>
      )}

      {/* Vehicles Section */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[13px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ios-secondary)' }}>
            Kendaraan Saya
          </h2>
          <button
            type="button"
            onClick={onAddVehicle}
            className="text-[13px] font-semibold flex items-center gap-1"
            style={{ color: 'var(--ios-blue)' }}
          >
            <Plus size={15} /> Tambah
          </button>
        </div>

        <div className="ios-card divide-y" style={{ borderColor: 'var(--ios-separator)' }}>
          {vehicles.map((v) => {
            const isActive = activeVehicle?.id === v.id;
            return (
              <div key={v.id} className="p-3.5 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSelectVehicle(v.id)}
                  className="flex items-center gap-3 min-w-0 flex-1 text-left"
                >
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                    style={{
                      backgroundColor: isActive ? 'var(--ios-blue)' : 'var(--ios-fill)',
                      color: isActive ? '#FFFFFF' : 'var(--ios-secondary)',
                    }}
                  >
                    <Car size={18} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold truncate">
                      {v.name} {isActive ? '• Aktif' : ''}
                    </div>
                    <div className="text-[12px] truncate" style={{ color: 'var(--ios-secondary)' }}>
                      {v.plateNumber || v.brandModel} • {v.fuelType}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onEditVehicle(v)}
                  className="text-[13px] font-medium px-2.5 py-1 rounded-lg"
                  style={{ color: 'var(--ios-blue)', backgroundColor: 'var(--ios-fill)' }}
                >
                  Edit
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Other Expenses Section */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[13px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ios-secondary)' }}>
            Biaya Lainnya ({expenses.length})
          </h2>
          <button
            type="button"
            onClick={onAddExpense}
            className="text-[13px] font-semibold flex items-center gap-1"
            style={{ color: 'var(--ios-blue)' }}
          >
            <Plus size={15} /> Catat Biaya
          </button>
        </div>

        <div className="ios-card divide-y" style={{ borderColor: 'var(--ios-separator)' }}>
          {expenses.length === 0 ? (
            <div className="p-4 text-center text-[13px]" style={{ color: 'var(--ios-secondary)' }}>
              Belum ada biaya servis, tol, parkir, atau pajak.
            </div>
          ) : (
            expenses.slice(0, 6).map((exp) => (
              <button
                key={exp.id}
                type="button"
                onClick={() => onEditExpense(exp)}
                className="w-full p-3.5 flex items-center justify-between gap-3 text-left active:opacity-70"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-orange)' }}
                  >
                    <Receipt size={17} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[15px] font-medium truncate">{exp.title}</div>
                    <div className="text-[12px]" style={{ color: 'var(--ios-secondary)' }}>
                      {exp.category} • {formatDateShort(exp.date)}
                    </div>
                  </div>
                </div>
                <div className="text-[15px] font-semibold tabular-nums shrink-0">
                  {formatIDR(exp.amount)}
                </div>
              </button>
            ))
          )}
        </div>
      </section>

      {/* Reminders Section */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[13px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ios-secondary)' }}>
            Pengingat Servis ({reminders.length})
          </h2>
          <button
            type="button"
            onClick={onAddReminder}
            className="text-[13px] font-semibold flex items-center gap-1"
            style={{ color: 'var(--ios-blue)' }}
          >
            <Plus size={15} /> Tambah
          </button>
        </div>

        <div className="ios-card divide-y" style={{ borderColor: 'var(--ios-separator)' }}>
          {reminders.length === 0 ? (
            <div className="p-4 text-center text-[13px]" style={{ color: 'var(--ios-secondary)' }}>
              Belum ada pengingat servis.
            </div>
          ) : (
            sortRemindersByNearest(reminders, currentOdometer).map((rem) => {
              const remainKm =
                rem.type === 'odometer' && typeof rem.dueOdometer === 'number'
                  ? rem.dueOdometer - currentOdometer
                  : null;
              return (
                <div key={rem.id} className="p-3.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => void onToggleReminderDone(rem)}
                    aria-label={`Tandai ${rem.title} selesai`}
                    className="p-1 shrink-0"
                    style={{
                      color: rem.isCompleted ? 'var(--ios-green)' : 'var(--ios-tertiary)',
                    }}
                  >
                    <CheckCircle2 size={20} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onEditReminder(rem)}
                    className="flex-1 min-w-0 text-left"
                  >
                    <div
                      className={`text-[15px] font-medium truncate ${
                        rem.isCompleted ? 'line-through opacity-50' : ''
                      }`}
                    >
                      {rem.title}
                    </div>
                    <div className="text-[12px] tabular-nums" style={{ color: 'var(--ios-secondary)' }}>
                      {remainKm !== null
                        ? remainKm <= 0
                          ? `Lewat ${Math.abs(remainKm).toLocaleString('id-ID')} km`
                          : `Sisa ${remainKm.toLocaleString('id-ID')} km`
                        : rem.dueDate
                        ? `Jatuh tempo ${formatDateShort(rem.dueDate)}`
                        : ''}
                    </div>
                  </button>
                  <BellRing size={16} style={{ color: 'var(--ios-orange)' }} />
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Appearance & Units (iOS Settings List) */}
      <section className="space-y-2">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide px-1" style={{ color: 'var(--ios-secondary)' }}>
          Tampilan & Satuan iPhone
        </h2>

        <div className="ios-card p-3.5 space-y-3.5">
          <div>
            <div className="text-[14px] font-medium mb-2">Tema Tampilan</div>
            <div
              className="grid grid-cols-3 gap-1 p-1 rounded-xl"
              style={{ backgroundColor: 'var(--ios-fill)' }}
            >
              {(
                [
                  {
                    id: 'system',
                    label: `Sistem (${systemTheme === 'dark' ? 'Gelap' : 'Terang'})`,
                    icon: Monitor,
                  },
                  { id: 'light', label: 'Terang', icon: Sun },
                  { id: 'dark', label: 'Gelap', icon: Moon },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = themePref === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeTheme(opt.id)}
                    aria-pressed={active}
                    className="py-1.5 px-2 rounded-lg text-[12px] font-semibold flex items-center justify-center gap-1 transition-shadow"
                    style={{
                      backgroundColor: active ? 'var(--ios-card)' : 'transparent',
                      color: active ? 'var(--ios-label)' : 'var(--ios-secondary)',
                      boxShadow: active ? '0 1px 3px rgba(0,0,0,0.12)' : 'none',
                    }}
                  >
                    <Icon size={13} />
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ios-hairline-t pt-3 flex items-center justify-between">
            <span className="text-[14px] font-medium">Satuan Konsumsi</span>
            <div
              className="flex gap-1 p-1 rounded-xl"
              style={{ backgroundColor: 'var(--ios-fill)' }}
            >
              {(['km/L', 'L/100km'] as EfficiencyUnit[]).map((u) => {
                const active = settings.efficiencyUnit === u;
                return (
                  <button
                    key={u}
                    type="button"
                    onClick={() => void onUpdateSettings({ efficiencyUnit: u })}
                    className="px-3 py-1 rounded-lg text-[12px] font-semibold"
                    style={{
                      backgroundColor: active ? 'var(--ios-card)' : 'transparent',
                      color: active ? 'var(--ios-label)' : 'var(--ios-secondary)',
                    }}
                  >
                    {u}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ios-hairline-t pt-3">
            <button
              type="button"
              onClick={onOpenFuelPrices}
              className="w-full flex items-center justify-between gap-2 text-left active:opacity-70"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                  style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-blue)' }}
                >
                  <Fuel size={16} />
                </span>
                <div className="min-w-0">
                  <div className="text-[14px] font-medium">Atur Harga Pasti BBM</div>
                  <div className="text-[12px] truncate" style={{ color: 'var(--ios-secondary)' }}>
                    {activeVehicle
                      ? `${activeVehicle.fuelType}: ${formatIDR(
                          getFuelPrice(activeVehicle.fuelType, settings.fuelPrices)
                        )}/L`
                      : 'Isi otomatis harga per liter tiap jenis BBM'}
                  </div>
                </div>
              </div>
              <ChevronRight size={17} style={{ color: 'var(--ios-tertiary)' }} />
            </button>
          </div>
        </div>
      </section>

      {/* Cloudflare D1 Cloud Sync & Private Access */}
      <section className="space-y-2">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide px-1" style={{ color: 'var(--ios-secondary)' }}>
          Cloudflare D1 Sync & Akses Pribadi
        </h2>
        <div className="ios-card p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <Cloud
                size={20}
                style={{
                  color: !isOnline
                    ? 'var(--ios-orange)'
                    : pendingSyncCount > 0
                    ? 'var(--ios-blue)'
                    : 'var(--ios-green)',
                }}
              />
              <div className="min-w-0">
                <div className="text-[14px] font-semibold truncate">
                  {auth.displayName ? `${auth.displayName} (@${auth.username})` : 'Akun Beatchis'}
                  {auth.role === 'admin' ? ' • Admin' : ''}
                </div>
                <div className="text-[12px]" style={{ color: 'var(--ios-secondary)' }}>
                  {!isOnline
                    ? 'Offline — Antrean Lokal Aktif'
                    : isSyncing
                    ? 'Menyinkronkan ke Cloudflare D1...'
                    : pendingSyncCount > 0
                    ? `${pendingSyncCount} perubahan menunggu koneksi`
                    : settings.lastSyncedAt
                    ? `Terakhir sync: ${new Date(settings.lastSyncedAt).toLocaleString('id-ID')}`
                    : 'Terhubung ke Cloudflare D1'}
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={!isOnline || isSyncing}
              onClick={async () => {
                await onSyncNow();
                setStatusMsg('Sinkronisasi Cloudflare D1 selesai.');
              }}
              className="text-[13px] font-semibold px-3 py-1.5 rounded-xl shrink-0 flex items-center gap-1.5 disabled:opacity-40"
              style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-blue)' }}
            >
              <RefreshCw size={14} className={isSyncing ? 'animate-spin' : ''} />
              Sync
            </button>
          </div>

          {cloudError && (
            <div className="text-[12px]" style={{ color: 'var(--ios-red)' }}>
              {cloudError}
            </div>
          )}

          {auth.method !== 'cf-access' && (
            <div className="pt-2 ios-hairline-t flex items-center justify-between">
              <span className="text-[12px]" style={{ color: 'var(--ios-secondary)' }}>
                Kunci aplikasi jika perangkat dipinjam
              </span>
              <button
                type="button"
                onClick={() => setConfirmState({ kind: 'logout' })}
                className="text-[13px] font-semibold px-3 py-1.5 rounded-xl flex items-center gap-1.5"
                style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-red)' }}
              >
                <LogOut size={14} />
                Kunci / Keluar
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Export / Backup / Sample */}
      <section className="space-y-2">
        <h2 className="text-[13px] font-semibold uppercase tracking-wide px-1" style={{ color: 'var(--ios-secondary)' }}>
          Ekspor & Backup Data
        </h2>
        <div className="ios-card divide-y" style={{ borderColor: 'var(--ios-separator)' }}>
          <button
            type="button"
            onClick={handleDownloadCSV}
            className="w-full p-3.5 flex items-center gap-3 text-left active:opacity-70"
          >
            <Download size={18} style={{ color: 'var(--ios-blue)' }} />
            <span className="text-[15px] font-medium">Ekspor ke CSV (Excel / Sheets)</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadJSON}
            className="w-full p-3.5 flex items-center gap-3 text-left active:opacity-70"
          >
            <DatabaseBackup size={18} style={{ color: 'var(--ios-green)' }} />
            <span className="text-[15px] font-medium">Download Backup Penuh (JSON)</span>
          </button>

          <label className="w-full p-3.5 flex items-center gap-3 cursor-pointer active:opacity-70">
            <Upload size={18} style={{ color: 'var(--ios-indigo)' }} />
            <span className="text-[15px] font-medium">Pulihkan dari Backup JSON</span>
            <input
              type="file"
              accept="application/json"
              onChange={handleImportFile}
              className="visually-hidden"
            />
          </label>

          <button
            type="button"
            onClick={() => setConfirmState({ kind: 'sampleData' })}
            className="w-full p-3.5 flex items-center gap-3 text-left active:opacity-70"
          >
            <RefreshCw size={18} style={{ color: 'var(--ios-orange)' }} />
            <span className="text-[15px] font-medium">Reset ke Data Contoh Beatchis</span>
          </button>

          <button
            type="button"
            onClick={() => setConfirmState({ kind: 'wipeAll' })}
            className="w-full p-3.5 flex items-center gap-3 text-left active:opacity-70"
            style={{ color: 'var(--ios-red)' }}
          >
            <Trash2 size={18} />
            <span className="text-[15px] font-medium">Hapus Semua Data</span>
          </button>
        </div>
      </section>

      {/* Install PWA on iPhone Guide */}
      <section className="ios-card p-4 space-y-2">
        <div className="flex items-center gap-2 text-[14px] font-semibold">
          <Smartphone size={17} style={{ color: 'var(--ios-blue)' }} />
          <span>Pasang di Layar Utama iPhone (PWA)</span>
        </div>
        <ol className="text-[13px] space-y-1.5 list-decimal pl-5" style={{ color: 'var(--ios-secondary)' }}>
          <li>Buka aplikasi ini di <strong>Safari</strong> pada iPhone Anda.</li>
          <li>
            Ketuk tombol <Share size={13} className="inline mx-0.5" /> <strong>Bagikan (Share)</strong> di bar bawah Safari.
          </li>
          <li>
            Pilih <strong>Tambah ke Layar Utama (Add to Home Screen)</strong>, lalu ketuk <strong>Tambah</strong>.
          </li>
        </ol>
      </section>

      <ConfirmActionDialog
        open={confirmState !== null}
        onClose={() => setConfirmState(null)}
        title={
          confirmState?.kind === 'wipeAll'
            ? 'Hapus Semua Data?'
            : confirmState?.kind === 'sampleData'
            ? 'Reset ke Data Contoh?'
            : confirmState?.kind === 'importBackup'
            ? 'Pulihkan Backup JSON?'
            : 'Kunci / Keluar Aplikasi?'
        }
        description={
          confirmState?.kind === 'wipeAll' ? (
            'Seluruh kendaraan, log BBM, trip GPS, biaya, dan pengingat akan dihapus permanen dari perangkat dan Cloudflare D1.'
          ) : confirmState?.kind === 'sampleData' ? (
            'Seluruh data Anda saat ini akan diganti dengan data contoh Beatchis.'
          ) : confirmState?.kind === 'importBackup' ? (
            <>
              Data saat ini akan diganti dengan isi backup (
              <strong>{confirmState.data.vehicles.length}</strong> kendaraan,{' '}
              <strong>{confirmState.data.fuelLogs.length}</strong> BBM,{' '}
              <strong>{confirmState.data.trips.length}</strong> trip,{' '}
              <strong>{confirmState.data.expenses.length}</strong> biaya).
            </>
          ) : (
            'Anda akan keluar dari sesi saat ini. Untuk masuk kembali nanti diperlukan koneksi internet.'
          )
        }
        confirmLabel={
          confirmState?.kind === 'wipeAll'
            ? 'Ya, Hapus Semua'
            : confirmState?.kind === 'sampleData'
            ? 'Ya, Reset Data'
            : confirmState?.kind === 'importBackup'
            ? 'Ya, Pulihkan'
            : 'Ya, Keluar'
        }
        tone={
          confirmState?.kind === 'sampleData' || confirmState?.kind === 'importBackup'
            ? 'warning'
            : 'danger'
        }
        onConfirm={async () => {
          if (!confirmState) return;
          if (confirmState.kind === 'wipeAll') {
            await onWipeAllData();
            setStatusMsg('Semua data berhasil dihapus.');
          } else if (confirmState.kind === 'sampleData') {
            await onLoadSampleData();
            setStatusMsg('Data contoh Beatchis berhasil dimuat ulang.');
          } else if (confirmState.kind === 'importBackup') {
            await onImportJson(confirmState.data);
            setStatusMsg('Data backup berhasil dipulihkan.');
          } else if (confirmState.kind === 'logout') {
            await onLogout();
          }
        }}
      />
    </div>
  );
}
