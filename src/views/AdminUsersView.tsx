import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
import {
  Check,
  ChevronLeft,
  Copy,
  Database,
  KeyRound,
  LogOut,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Trash2,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import type {
  AdminOverviewData,
  AdminUserSummary,
  RetentionPolicy,
} from '../types/models';
import {
  createAdminUser,
  deleteAdminUser,
  fetchAdminOverview,
  runAdminRetentionCleanupNow,
  updateAdminRetentionPolicy,
  updateAdminUser,
} from '../utils/apiSync';
import { formatDateShort, formatNumber } from '../utils/calculations';
import { useEdgeSwipeBack } from '../utils/edgeSwipeBack';
import { ConfirmActionDialog } from '../components/ConfirmActionDialog';
import { IosSheetDialog } from '../components/IosSheetDialog';

interface AdminUsersViewProps {
  onBack: () => void;
  onWipeMyLogs: () => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AdminUsersView({ onBack, onWipeMyLogs }: AdminUsersViewProps) {
  useEdgeSwipeBack(onBack);
  const createFormId = useId();
  const resetFormId = useId();

  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Add User Modal
  const [addOpen, setAddOpen] = useState(false);
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [creating, setCreating] = useState(false);
  const [createdShareInfo, setCreatedShareInfo] = useState<{
    username: string;
    displayName: string;
    password: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Reset Password Modal
  const [resetTarget, setResetTarget] = useState<AdminUserSummary | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [resetSaving, setResetSaving] = useState(false);

  // Retention Policy Form
  const [policyDraft, setPolicyDraft] = useState<RetentionPolicy | null>(null);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [runningCleanup, setRunningCleanup] = useState(false);
  const [confirmWipeMine, setConfirmWipeMine] = useState(false);
  const [wipingMine, setWipingMine] = useState(false);
  const [confirmAdminAction, setConfirmAdminAction] = useState<
    | { kind: 'deleteUser'; user: AdminUserSummary }
    | { kind: 'blockUser'; user: AdminUserSummary }
    | { kind: 'revokeSessions'; user: AdminUserSummary }
    | { kind: 'runRetention' }
    | null
  >(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminOverview();
      setOverview(data);
      setPolicyDraft(data.retentionPolicy);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data admin.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleCreateUser = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const { user } = await createAdminUser({
        username: newUsername,
        displayName: newDisplayName,
        password: newPassword,
      });
      setCreatedShareInfo({
        username: user.username,
        displayName: user.displayName,
        password: newPassword,
      });
      setCopiedCreds(false);
      setAddOpen(false);
      setNewUsername('');
      setNewDisplayName('');
      setNewPassword('');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambah user.');
    } finally {
      setCreating(false);
    }
  };

  const handleCopyShareInfo = async () => {
    if (!createdShareInfo) return;
    const origin =
      typeof window !== 'undefined' && window.location.origin.startsWith('http')
        ? window.location.origin
        : 'https://beatchis.beatchis.workers.dev';
    const text = `Akun Beatchis Anda sudah aktif!\nLink / App: ${origin}\nUsername: ${createdShareInfo.username}\nPassword: ${createdShareInfo.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleToggleActive = async (u: AdminUserSummary) => {
    try {
      await updateAdminUser(u.id, { isActive: !u.isActive });
      setStatusMsg(
        u.isActive
          ? `Akun ${u.displayName} dinonaktifkan & sesinya dicabut.`
          : `Akun ${u.displayName} diaktifkan kembali.`
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah status user.');
    }
  };

  const handleRevokeSessions = async (u: AdminUserSummary) => {
    try {
      await updateAdminUser(u.id, { revokeSessions: true });
      setStatusMsg(`Semua sesi login ${u.displayName} telah dikeluarkan.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mencabut sesi.');
    }
  };

  const handleResetPassword = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetSaving(true);
    try {
      await updateAdminUser(resetTarget.id, { password: resetPasswordVal });
      setStatusMsg(`Password ${resetTarget.displayName} berhasil diperbarui.`);
      setResetTarget(null);
      setResetPasswordVal('');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah password.');
    } finally {
      setResetSaving(false);
    }
  };

  const handleDeleteUser = async (u: AdminUserSummary) => {
    try {
      await deleteAdminUser(u.id);
      setStatusMsg(`Akun ${u.displayName} dan seluruh datanya telah dihapus.`);
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus user.');
    }
  };

  const handleSavePolicy = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!policyDraft) return;
    setSavingPolicy(true);
    try {
      const { policy } = await updateAdminRetentionPolicy(policyDraft);
      setPolicyDraft(policy);
      setStatusMsg('Jadwal retensi otomatis harian (02:00 WIB) disimpan.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan kebijakan retensi.');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleRunCleanup = async () => {
    setRunningCleanup(true);
    try {
      const res = await runAdminRetentionCleanupNow();
      setStatusMsg(
        `Retensi selesai: ${res.tripsDeleted} trip, ${res.fuelLogsDeleted} BBM, ${res.expensesDeleted} biaya, ${res.remindersDeleted} pengingat dibersihkan.`
      );
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menjalankan pembersihan retensi.');
    } finally {
      setRunningCleanup(false);
    }
  };

  const handleWipeMyLogsNow = async () => {
    setWipingMine(true);
    try {
      await onWipeMyLogs();
      setConfirmWipeMine(false);
      setStatusMsg('Seluruh log milik Anda (BBM, trip, biaya, pengingat) sudah dibersihkan.');
      await loadOverview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membersihkan log.');
    } finally {
      setWipingMine(false);
    }
  };

  const dbUsagePct = overview
    ? Math.min(100, (overview.totals.approxDbBytes / overview.totals.freeDbLimitBytes) * 100)
    : 0;

  return (
    <div className="space-y-5">
      <header className="flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={onBack}
          aria-label="Kembali ke Lainnya"
          className="w-10 h-10 rounded-full ios-card flex items-center justify-center shrink-0 active:opacity-70"
        >
          <ChevronLeft size={20} />
        </button>

        <div className="min-w-0 text-center">
          <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ios-blue)' }}>
            Admin Control
          </div>
          <h1 className="font-display text-[18px] font-bold truncate">
            Pantau & Kelola User
          </h1>
        </div>

        <button
          type="button"
          onClick={() => void loadOverview()}
          disabled={loading}
          aria-label="Muat ulang data admin"
          className="w-10 h-10 rounded-full ios-card flex items-center justify-center shrink-0 active:opacity-70"
          style={{ color: 'var(--ios-blue)' }}
        >
          <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
        </button>
      </header>

      {error && (
        <div
          role="alert"
          className="ios-card p-3 text-[13px] font-medium flex items-center justify-between gap-2"
          style={{ color: 'var(--ios-red)' }}
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-[12px] underline shrink-0">
            Tutup
          </button>
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          className="ios-card p-3 text-[13px] font-medium flex items-center justify-between gap-2"
          style={{ color: 'var(--ios-green)' }}
        >
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg(null)} className="text-[12px] underline shrink-0">
            Tutup
          </button>
        </div>
      )}

      {createdShareInfo && (
        <section
          className="ios-card p-4 space-y-2.5"
          style={{ borderColor: 'var(--ios-green)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="text-[14px] font-bold" style={{ color: 'var(--ios-green)' }}>
              Akun {createdShareInfo.displayName} Siap Dipakai!
            </div>
            <button
              type="button"
              onClick={() => setCreatedShareInfo(null)}
              className="text-[12px] underline"
              style={{ color: 'var(--ios-secondary)' }}
            >
              Tutup
            </button>
          </div>
          <div
            className="p-2.5 rounded-xl text-[12px] tabular-nums space-y-0.5"
            style={{ backgroundColor: 'var(--ios-fill)' }}
          >
            <div>Username: <strong>{createdShareInfo.username}</strong></div>
            <div>Password: <strong>{createdShareInfo.password}</strong></div>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyShareInfo()}
            className="w-full py-2.5 rounded-xl btn-primary text-[13px] font-semibold flex items-center justify-center gap-2"
          >
            {copiedCreds ? <Check size={15} /> : <Copy size={15} />}
            {copiedCreds ? 'Tersalin! Siap Kirim ke User' : 'Salin Link & Info Login'}
          </button>
        </section>
      )}

      {/* System Summary & D1 Free Storage Card */}
      {overview && (
        <section className="ios-card p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[14px] font-semibold">
              <Database size={17} style={{ color: 'var(--ios-blue)' }} />
              <span>Kesehatan Aplikasi & Kuota D1 Gratis</span>
            </div>
            <span className="text-[11px] font-semibold tabular-nums" style={{ color: 'var(--ios-secondary)' }}>
              {formatBytes(overview.totals.approxDbBytes)} / 500 MB
            </span>
          </div>

          <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--ios-fill)' }}>
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${Math.max(1.5, dbUsagePct)}%`,
                backgroundColor: dbUsagePct > 80 ? 'var(--ios-orange)' : 'var(--ios-green)',
              }}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            <div className="p-2.5 rounded-xl" style={{ backgroundColor: 'var(--ios-fill)' }}>
              <div className="text-[11px]" style={{ color: 'var(--ios-secondary)' }}>User Aktif</div>
              <div className="font-display text-[17px] font-bold tabular-nums">
                {overview.totals.activeUsers} / {overview.totals.totalUsers}
              </div>
            </div>
            <div className="p-2.5 rounded-xl" style={{ backgroundColor: 'var(--ios-fill)' }}>
              <div className="text-[11px]" style={{ color: 'var(--ios-secondary)' }}>Kendaraan</div>
              <div className="font-display text-[17px] font-bold tabular-nums">
                {overview.totals.totalVehicles}
              </div>
            </div>
            <div className="p-2.5 rounded-xl" style={{ backgroundColor: 'var(--ios-fill)' }}>
              <div className="text-[11px]" style={{ color: 'var(--ios-secondary)' }}>Total Trip</div>
              <div className="font-display text-[17px] font-bold tabular-nums">
                {overview.totals.totalTrips}
              </div>
            </div>
            <div className="p-2.5 rounded-xl" style={{ backgroundColor: 'var(--ios-fill)' }}>
              <div className="text-[11px]" style={{ color: 'var(--ios-secondary)' }}>Total Jarak</div>
              <div className="font-display text-[17px] font-bold tabular-nums">
                {formatNumber(overview.totals.totalTripKm, 1)} km
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Users Monitoring List */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-1.5">
            <Users size={15} style={{ color: 'var(--ios-blue)' }} />
            <h2 className="text-[13px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ios-secondary)' }}>
              Daftar User ({overview?.users.length ?? 0})
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="px-3 py-1.5 rounded-full btn-primary text-[12px] font-semibold flex items-center gap-1"
          >
            <Plus size={14} /> Tambah User
          </button>
        </div>

        <div className="space-y-2.5">
          {(overview?.users ?? []).map((u) => (
            <div key={u.id} className="ios-card p-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[15px] font-bold truncate">{u.displayName}</span>
                    {u.role === 'admin' ? (
                      <span
                        className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase inline-flex items-center gap-1"
                        style={{ backgroundColor: 'var(--nav-active-bg)', color: 'var(--ios-blue)' }}
                      >
                        <Shield size={10} /> Admin
                      </span>
                    ) : (
                      <span
                        className="px-2 py-0.5 rounded-full text-[10px] font-semibold"
                        style={{
                          backgroundColor: 'var(--ios-fill)',
                          color: u.isActive ? 'var(--ios-green)' : 'var(--ios-red)',
                        }}
                      >
                        {u.isActive ? 'Aktif' : 'Nonaktif'}
                      </span>
                    )}
                  </div>
                  <div className="text-[12px]" style={{ color: 'var(--ios-secondary)' }}>
                    @{u.username} • Terakhir aktif:{' '}
                    {u.lastSeenAt ? formatDateShort(u.lastSeenAt) : 'Belum pernah login'}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-1.5 text-center text-[11px] tabular-nums">
                <div className="p-1.5 rounded-lg" style={{ backgroundColor: 'var(--ios-fill)' }}>
                  <div style={{ color: 'var(--ios-secondary)' }}>Unit</div>
                  <div className="font-semibold">{u.vehicleCount}</div>
                </div>
                <div className="p-1.5 rounded-lg" style={{ backgroundColor: 'var(--ios-fill)' }}>
                  <div style={{ color: 'var(--ios-secondary)' }}>BBM</div>
                  <div className="font-semibold">{u.fuelLogCount}</div>
                </div>
                <div className="p-1.5 rounded-lg" style={{ backgroundColor: 'var(--ios-fill)' }}>
                  <div style={{ color: 'var(--ios-secondary)' }}>Biaya</div>
                  <div className="font-semibold">{u.expenseCount}</div>
                </div>
                <div className="p-1.5 rounded-lg" style={{ backgroundColor: 'var(--ios-fill)' }}>
                  <div style={{ color: 'var(--ios-secondary)' }}>Trip</div>
                  <div className="font-semibold">{u.tripCount} ({u.totalTripKm} km)</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-1 ios-hairline-t">
                <button
                  type="button"
                  onClick={() => {
                    setResetTarget(u);
                    setResetPasswordVal('');
                  }}
                  className="px-2.5 py-1 rounded-lg text-[12px] font-medium flex items-center gap-1"
                  style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-blue)' }}
                >
                  <KeyRound size={12} /> Ganti Password
                </button>

                {u.role !== 'admin' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        if (u.isActive) {
                          setConfirmAdminAction({ kind: 'blockUser', user: u });
                        } else {
                          void handleToggleActive(u);
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg text-[12px] font-medium flex items-center gap-1"
                      style={{
                        backgroundColor: 'var(--ios-fill)',
                        color: u.isActive ? 'var(--ios-orange)' : 'var(--ios-green)',
                      }}
                    >
                      {u.isActive ? <UserX size={12} /> : <UserCheck size={12} />}
                      {u.isActive ? 'Blokir' : 'Aktifkan'}
                    </button>

                    <button
                      type="button"
                      onClick={() => setConfirmAdminAction({ kind: 'revokeSessions', user: u })}
                      className="px-2.5 py-1 rounded-lg text-[12px] font-medium flex items-center gap-1"
                      style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-secondary)' }}
                    >
                      <LogOut size={12} /> Paksa Logout
                    </button>

                    <button
                      type="button"
                      onClick={() => setConfirmAdminAction({ kind: 'deleteUser', user: u })}
                      className="px-2.5 py-1 rounded-lg text-[12px] font-medium flex items-center gap-1 ml-auto"
                      style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-red)' }}
                    >
                      <Trash2 size={12} /> Hapus
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Auto-Retention Policy & Cleanup Card */}
      {policyDraft && (
        <section className="ios-card p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[14px] font-semibold">
              <Sparkles size={17} style={{ color: 'var(--ios-green)' }} />
              <span>Penghapusan Log Otomatis (Cron 02:00 WIB)</span>
            </div>
          </div>

          <form onSubmit={handleSavePolicy} className="space-y-3">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-[14px] font-medium">Aktifkan Pembersihan Otomatis</div>
                <div className="text-[11px]" style={{ color: 'var(--ios-secondary)' }}>
                  Menjaga database gratis tetap ringan secara otomatis tiap malam.
                </div>
              </div>
              <input
                type="checkbox"
                checked={policyDraft.enabled}
                onChange={(e) =>
                  setPolicyDraft({ ...policyDraft, enabled: e.target.checked })
                }
                className="w-5 h-5 accent-[var(--ios-blue)]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                  Trip GPS (Hari)
                </label>
                <input
                  type="number"
                  min={7}
                  max={3650}
                  value={policyDraft.tripsDays}
                  onChange={(e) =>
                    setPolicyDraft({
                      ...policyDraft,
                      tripsDays: Number(e.target.value) || 180,
                    })
                  }
                  className="ios-input tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                  Log BBM (Hari)
                </label>
                <input
                  type="number"
                  min={30}
                  max={3650}
                  value={policyDraft.fuelLogsDays}
                  onChange={(e) =>
                    setPolicyDraft({
                      ...policyDraft,
                      fuelLogsDays: Number(e.target.value) || 365,
                    })
                  }
                  className="ios-input tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                  Biaya Lain (Hari)
                </label>
                <input
                  type="number"
                  min={30}
                  max={3650}
                  value={policyDraft.expensesDays}
                  onChange={(e) =>
                    setPolicyDraft({
                      ...policyDraft,
                      expensesDays: Number(e.target.value) || 365,
                    })
                  }
                  className="ios-input tabular-nums"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                  Pengingat Selesai (Hari)
                </label>
                <input
                  type="number"
                  min={7}
                  max={3650}
                  value={policyDraft.completedRemindersDays}
                  onChange={(e) =>
                    setPolicyDraft({
                      ...policyDraft,
                      completedRemindersDays: Number(e.target.value) || 90,
                    })
                  }
                  className="ios-input tabular-nums"
                />
              </div>
            </div>

            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--ios-secondary)' }}>
              Pengaman aktif: sistem selalu menyisakan minimal <strong>{policyDraft.minFullTanksPerVehicle} log Full Tank terakhir</strong> per kendaraan dan menjaga trip sesudah isi BBM terakhir agar odometer &amp; km/L tetap akurat.
            </p>

            {policyDraft.lastRunAt && (
              <div className="text-[11px] tabular-nums" style={{ color: 'var(--ios-secondary)' }}>
                Terakhir dijalankan: {new Date(policyDraft.lastRunAt).toLocaleString('id-ID')}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button
                type="submit"
                disabled={savingPolicy}
                className="py-2.5 rounded-xl btn-primary text-[13px] font-semibold"
              >
                {savingPolicy ? 'Menyimpan...' : 'Simpan Aturan Retensi'}
              </button>

              <button
                type="button"
                onClick={() => setConfirmAdminAction({ kind: 'runRetention' })}
                disabled={runningCleanup}
                className="py-2.5 rounded-xl text-[13px] font-semibold"
                style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-blue)' }}
              >
                {runningCleanup ? 'Membersihkan...' : 'Jalankan Retensi Sekarang'}
              </button>
            </div>
          </form>

          <div className="pt-2 ios-hairline-t space-y-2">
            {!confirmWipeMine ? (
              <button
                type="button"
                onClick={() => setConfirmWipeMine(true)}
                className="w-full py-2.5 rounded-xl text-[13px] font-semibold flex items-center justify-center gap-1.5"
                style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-red)' }}
              >
                <Trash2 size={14} /> Bersihkan Seluruh Log Saya Sekarang
              </button>
            ) : (
              <div className="p-3 rounded-xl space-y-2" style={{ backgroundColor: 'var(--ios-fill)' }}>
                <div className="text-[12px] font-semibold" style={{ color: 'var(--ios-red)' }}>
                  Hapus seluruh log BBM, trip, biaya &amp; pengingat milik Anda (daftar kendaraan tetap disimpan)?
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmWipeMine(false)}
                    className="py-2 rounded-lg text-[12px] font-semibold"
                    style={{ backgroundColor: 'var(--ios-card)' }}
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={wipingMine}
                    onClick={() => void handleWipeMyLogsNow()}
                    className="py-2 rounded-lg text-[12px] font-semibold text-white"
                    style={{ backgroundColor: 'var(--ios-red)' }}
                  >
                    {wipingMine ? 'Menghapus...' : 'Ya, Bersihkan Log'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Create User Modal */}
      <IosSheetDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Tambah User Baru"
        rightAction={
          <button
            type="submit"
            form={createFormId}
            disabled={creating}
            className="text-[17px] font-semibold px-1 py-1"
            style={{ color: 'var(--ios-blue)' }}
          >
            Buat
          </button>
        }
      >
        <form id={createFormId} onSubmit={handleCreateUser} className="space-y-3.5">
          <div className="ios-card p-3.5 space-y-3">
            <div>
              <label htmlFor={`${createFormId}-user`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                Username Login *
              </label>
              <input
                id={`${createFormId}-user`}
                type="text"
                required
                autoCapitalize="none"
                autoCorrect="off"
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="Contoh: budi atau andi99"
                className="ios-input"
              />
            </div>

            <div>
              <label htmlFor={`${createFormId}-name`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                Nama Tampilan *
              </label>
              <input
                id={`${createFormId}-name`}
                type="text"
                required
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="Contoh: Budi Santoso"
                className="ios-input"
              />
            </div>

            <div>
              <label htmlFor={`${createFormId}-pass`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                Password Awal *
              </label>
              <input
                id={`${createFormId}-pass`}
                type="text"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimal 8 karakter"
                className="ios-input"
              />
            </div>
          </div>
        </form>
      </IosSheetDialog>

      {/* Reset Password Modal */}
      <IosSheetDialog
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={resetTarget ? `Reset Password (${resetTarget.username})` : 'Reset Password'}
        rightAction={
          <button
            type="submit"
            form={resetFormId}
            disabled={resetSaving}
            className="text-[17px] font-semibold px-1 py-1"
            style={{ color: 'var(--ios-blue)' }}
          >
            Simpan
          </button>
        }
      >
        <form id={resetFormId} onSubmit={handleResetPassword} className="space-y-3.5">
          <div className="ios-card p-3.5 space-y-2">
            <label htmlFor={`${resetFormId}-pw`} className="block text-[13px] font-medium" style={{ color: 'var(--ios-secondary)' }}>
              Password Baru (minimal 8 karakter)
            </label>
            <input
              id={`${resetFormId}-pw`}
              type="text"
              required
              minLength={8}
              value={resetPasswordVal}
              onChange={(e) => setResetPasswordVal(e.target.value)}
              placeholder="Masukkan password baru"
              className="ios-input"
            />
            <p className="text-[11px]" style={{ color: 'var(--ios-secondary)' }}>
              Mengganti password otomatis mengeluarkan sesi login lama di perangkat user tersebut.
            </p>
          </div>
        </form>
      </IosSheetDialog>

      <ConfirmActionDialog
        open={confirmAdminAction !== null}
        onClose={() => setConfirmAdminAction(null)}
        title={
          confirmAdminAction?.kind === 'deleteUser'
            ? 'Hapus Akun User?'
            : confirmAdminAction?.kind === 'blockUser'
            ? 'Blokir Akun User?'
            : confirmAdminAction?.kind === 'revokeSessions'
            ? 'Paksa Logout User?'
            : 'Jalankan Pembersihan Retensi?'
        }
        description={
          confirmAdminAction?.kind === 'deleteUser' ? (
            <>
              Akun <strong>{confirmAdminAction.user.displayName}</strong> (@{confirmAdminAction.user.username}) beserta seluruh kendaraan, BBM, biaya, dan trip miliknya akan dihapus permanen.
            </>
          ) : confirmAdminAction?.kind === 'blockUser' ? (
            <>
              Akun <strong>{confirmAdminAction.user.displayName}</strong> (@{confirmAdminAction.user.username}) akan dinonaktifkan dan seluruh sesi aktifnya dicabut.
            </>
          ) : confirmAdminAction?.kind === 'revokeSessions' ? (
            <>
              Semua perangkat yang sedang login sebagai <strong>{confirmAdminAction.user.displayName}</strong> akan langsung keluar.
            </>
          ) : (
            'Log trip, BBM, biaya, dan pengingat selesai yang melewati batas usia retensi akan dibersihkan sekarang.'
          )
        }
        confirmLabel={
          confirmAdminAction?.kind === 'deleteUser'
            ? 'Ya, Hapus Akun'
            : confirmAdminAction?.kind === 'blockUser'
            ? 'Ya, Blokir'
            : confirmAdminAction?.kind === 'revokeSessions'
            ? 'Ya, Logout'
            : 'Ya, Bersihkan'
        }
        tone={confirmAdminAction?.kind === 'deleteUser' ? 'danger' : 'warning'}
        onConfirm={async () => {
          if (!confirmAdminAction) return;
          if (confirmAdminAction.kind === 'deleteUser') {
            await handleDeleteUser(confirmAdminAction.user);
          } else if (confirmAdminAction.kind === 'blockUser') {
            await handleToggleActive(confirmAdminAction.user);
          } else if (confirmAdminAction.kind === 'revokeSessions') {
            await handleRevokeSessions(confirmAdminAction.user);
          } else if (confirmAdminAction.kind === 'runRetention') {
            await handleRunCleanup();
          }
        }}
      />
    </div>
  );
}
