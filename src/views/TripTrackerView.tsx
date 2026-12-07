import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  BarChart3,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Fuel,
  Lock,
  MapPin,
  Moon,
  Navigation,
  Pause,
  Play,
  RefreshCw,
  Settings2,
  Smartphone,
  Sun,
  Tag,
  Unlock,
  X,
} from 'lucide-react';
import type { TripScreenMode } from '../hooks/useGeoTrip';
import type {
  ActiveTripState,
  FuelLog,
  TripCategory,
  TripRecord,
  VehicleType,
} from '../types/models';
import {
  decodePolyline,
  formatDayHeader,
  formatDuration,
  formatDurationHuman,
  formatIDR,
  formatMonthKeyLabel,
  formatMonthYear,
  formatNumber,
  formatTimeShort,
  getAvailableStatsMonths,
  parseDecimalInput,
  sanitizeDecimalInput,
  toMonthKey,
} from '../utils/calculations';
import {
  formatCoordFallback,
  reverseGeocodeStreet,
  suggestTripTitle,
} from '../utils/geocoding';
import {
  getCurrentPositionSample,
  isNativeApp,
  type LocationPermissionReport,
} from '../utils/locationProvider';
import { TRACKING_CONFIG } from '../tracking/config';
import type { RoadRouteResult, TrackLayerMode } from '../utils/roadRouting';
import { ConfirmActionDialog } from '../components/ConfirmActionDialog';
import { IosSheetDialog } from '../components/IosSheetDialog';
import { TripDebugSheet } from '../components/TripDebugSheet';
import { TripDetailView } from '../components/TripDetailView';
import { TripMap } from '../components/TripMap';

interface TripTrackerViewProps {
  activeTrip: ActiveTripState | null;
  elapsedSec: number;
  gpsError: string | null;
  gpsAccuracy: number | null;
  permissionReport: LocationPermissionReport | null;
  wakeLockActive: boolean;
  screenMode: TripScreenMode;
  estFuelLiters: number;
  estCost: number;
  trips: TripRecord[];
  fuelStations: FuelLog[];
  avgKmPerLiter: number | null;
  lastPricePerLiter: number | null;
  vehicleType?: VehicleType;
  onChangeScreenMode: (mode: TripScreenMode) => Promise<void>;
  onRefreshPermissionStatus: () => Promise<LocationPermissionReport>;
  onOpenLocationSettings: () => Promise<boolean>;
  onStartTrip: (
    title: string,
    category: TripCategory,
    initialPosition?: { lat: number; lng: number; address?: string; accuracy?: number }
  ) => Promise<void>;
  onAddFuelDuringTrip?: () => void;
  onPauseTrip: () => Promise<void>;
  onResumeTrip: () => Promise<void>;
  onStopAndSaveTrip: (
    overrideTitle?: string,
    notes?: string,
    overrideDistanceKm?: number,
    preResolvedRoad?: { distanceKm: number; encodedPolyline: string; snappedToRoad: boolean } | null
  ) => Promise<TripRecord | undefined>;
  onPreviewRoadRoute: () => Promise<RoadRouteResult | null>;
  onDiscardTrip: () => Promise<void>;
  onSimulateMove: () => Promise<void>;
  onUpdateTrip: (trip: TripRecord) => Promise<void>;
  onDeleteTrip: (id: string) => Promise<void>;
  onOpenStats: () => void;
  finishRequestSeq?: number;
}

const CATEGORIES: TripCategory[] = ['Pribadi', 'Kerja', 'Touring', 'Keluarga'];

const SCREEN_MODES: {
  id: TripScreenMode;
  label: string;
  desc: string;
  icon: typeof Moon;
}[] = [
  {
    id: 'allow-off',
    label: 'Layar Boleh Mati',
    desc: 'Hemat baterai maksimal. Di aplikasi iOS, GPS latar belakang & kontrol notifikasi Lock Screen tetap berjalan saat layar dimatikan.',
    icon: Moon,
  },
  {
    id: 'oled-pocket',
    label: 'Layar Hitam OLED',
    desc: 'Layar gelap #000000 + kunci sentuh saku agar OS tetap merekam tikungan GPS terus-menerus tanpa panas berlebih.',
    icon: Smartphone,
  },
  {
    id: 'keep-awake',
    label: 'Layar Tetap Nyala',
    desc: 'Untuk HP yang dipasang di holder stang atau dashboard.',
    icon: Sun,
  },
];

export function TripTrackerView({
  activeTrip,
  elapsedSec,
  gpsError,
  gpsAccuracy,
  permissionReport,
  wakeLockActive,
  screenMode,
  estFuelLiters,
  estCost,
  trips,
  fuelStations,
  avgKmPerLiter,
  lastPricePerLiter,
  vehicleType,
  onChangeScreenMode,
  onRefreshPermissionStatus,
  onOpenLocationSettings,
  onStartTrip,
  onAddFuelDuringTrip,
  onPauseTrip,
  onResumeTrip,
  onStopAndSaveTrip,
  onPreviewRoadRoute,
  onDiscardTrip,
  onSimulateMove,
  onUpdateTrip,
  onDeleteTrip,
  onOpenStats,
  finishRequestSeq,
}: TripTrackerViewProps) {
  const startFormId = useId();
  const saveFormId = useId();

  // Detail view vs List view
  const [detailTripId, setDetailTripId] = useState<string | null>(null);
  const currentMonthKey = useMemo(() => toMonthKey(new Date()), []);
  const [periodFilter, setPeriodFilter] = useState<'all' | 'month' | 'weekly'>('all');
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthKey);
  const [liveLayerMode, setLiveLayerMode] = useState<TrackLayerMode>('snapped');

  // Start Trip Modal + auto-geocoding current road
  const [startModalOpen, setStartModalOpen] = useState(false);
  const [titleInput, setTitleInput] = useState('');
  const [categoryInput, setCategoryInput] = useState<TripCategory>('Pribadi');
  const [detectingLoc, setDetectingLoc] = useState(false);
  const [detectedPos, setDetectedPos] = useState<{
    lat: number;
    lng: number;
    address: string;
    accuracy?: number;
  } | null>(null);
  const [locHint, setLocHint] = useState<string | null>(null);
  const [startingTrip, setStartingTrip] = useState(false);

  // Screen mode & GPS debug sheet state
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [debugSheetOpen, setDebugSheetOpen] = useState(false);
  const [debugInitialTab, setDebugInitialTab] = useState<'map' | 'checklist'>('map');

  // OLED pocket shield state
  const [pocketShieldOpen, setPocketShieldOpen] = useState(false);
  const [unlockGuardActive, setUnlockGuardActive] = useState(false);
  const [unlockProgress, setUnlockProgress] = useState(0);
  const unlockTimerRef = useRef<number | null>(null);
  const unlockGuardTimerRef = useRef<number | null>(null);
  const holdStartedAtRef = useRef<number>(0);
  const emergencyTapRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });

  // Confirm discard active trip modal
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);

  // Save & distance correction modal
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveTitle, setSaveTitle] = useState('');
  const [saveDistance, setSaveDistance] = useState('');
  const [saveNotes, setSaveNotes] = useState('');
  const [savingTrip, setSavingTrip] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [snappingRoad, setSnappingRoad] = useState(false);
  const [resolvedRoad, setResolvedRoad] = useState<RoadRouteResult | null>(null);
  const distanceEditedRef = useRef(false);

  const detailTrip = useMemo(
    () => (detailTripId ? trips.find((t) => t.id === detailTripId) ?? null : null),
    [detailTripId, trips]
  );

  const availableMonths = useMemo(
    () => getAvailableStatsMonths([], [], trips),
    [trips]
  );

  useEffect(() => {
    if (
      availableMonths.length > 0 &&
      !availableMonths.some((m) => m.key === selectedMonth)
    ) {
      setSelectedMonth(availableMonths[0].key);
    }
  }, [availableMonths, selectedMonth]);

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

  const selectedMonthLabel = useMemo(
    () => formatMonthKeyLabel(selectedMonth),
    [selectedMonth]
  );

  const filteredTrips = useMemo(() => {
    if (periodFilter === 'all') return trips;
    if (periodFilter === 'month') {
      return trips.filter((t) => toMonthKey(t.startedAt) === selectedMonth);
    }
    const weekAgo = Date.now() - 7 * 86400_000;
    return trips.filter((t) => new Date(t.startedAt).getTime() >= weekAgo);
  }, [trips, periodFilter, selectedMonth]);

  const summary = useMemo(() => {
    const totalDist = filteredTrips.reduce((s, t) => s + t.distanceKm, 0);
    const totalSec = filteredTrips.reduce((s, t) => s + t.durationSec, 0);
    const totalCost = filteredTrips.reduce((s, t) => s + t.estimatedCost, 0);
    const totalFuelLiters = filteredTrips.reduce((s, t) => s + t.estimatedFuelLiters, 0);
    const avgSpd = totalSec > 0 ? Math.round((totalDist / totalSec) * 3600) : 0;
    return {
      totalDist,
      totalSec,
      totalCost,
      totalFuelLiters,
      avgSpd,
      count: filteredTrips.length,
    };
  }, [filteredTrips]);

  // Group trips by Month -> Day (matching Screenshot 1)
  const groupedByMonth = useMemo(() => {
    const monthMap = new Map<
      string,
      { dayKey: string; dayLabel: string; items: TripRecord[] }[]
    >();

    for (const trip of filteredTrips) {
      const monthLabel = formatMonthYear(trip.startedAt);
      const dayKey = new Date(trip.startedAt).toISOString().slice(0, 10);
      const dayLabel = formatDayHeader(trip.startedAt);

      let days = monthMap.get(monthLabel);
      if (!days) {
        days = [];
        monthMap.set(monthLabel, days);
      }

      let dayBucket = days.find((d) => d.dayKey === dayKey);
      if (!dayBucket) {
        dayBucket = { dayKey, dayLabel, items: [] };
        days.push(dayBucket);
      }
      dayBucket.items.push(trip);
    }

    return Array.from(monthMap.entries());
  }, [filteredTrips]);

  const detectCurrentRoad = () => {
    setDetectingLoc(true);
    setLocHint(null);
    void getCurrentPositionSample(TRACKING_CONFIG.positionTimeoutMs).then(async (sample) => {
      if (!sample) {
        setDetectingLoc(false);
        setLocHint('GPS belum terkunci. Anda tetap bisa mulai dan GPS akan menyusul.');
        void onRefreshPermissionStatus();
        return;
      }
      const address = await reverseGeocodeStreet(sample.latitude, sample.longitude);
      setDetectedPos({
        lat: sample.latitude,
        lng: sample.longitude,
        address,
        accuracy: sample.accuracy,
      });
      if (sample.accuracy > TRACKING_CONFIG.maxAccuracyMeters) {
        setLocHint(
          `Sinyal GPS awal masih ±${Math.round(sample.accuracy)}m. Titik mulai akan otomatis terkunci begitu akurasi ≤${TRACKING_CONFIG.maxAccuracyMeters}m.`
        );
      }
      setDetectingLoc(false);
      void onRefreshPermissionStatus();
    });
  };

  const openStartModal = () => {
    setTitleInput(suggestTripTitle());
    setDetectedPos(null);
    setStartModalOpen(true);
    detectCurrentRoad();
  };

  const handleStartFromModal = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setStartingTrip(true);
    try {
      await onStartTrip(
        titleInput.trim() || suggestTripTitle(),
        categoryInput,
        detectedPos ?? undefined
      );
      setStartModalOpen(false);
      if (screenMode === 'oled-pocket') {
        setPocketShieldOpen(true);
      }
    } finally {
      setStartingTrip(false);
    }
  };

  useEffect(() => {
    if (!activeTrip) {
      setConfirmDiscardOpen(false);
    }
    if (!activeTrip || activeTrip.status !== 'recording' || screenMode !== 'oled-pocket') {
      setPocketShieldOpen(false);
    }
  }, [activeTrip, screenMode]);

  useEffect(() => {
    const clearStuckTimers = () => {
      if (unlockTimerRef.current !== null) {
        window.clearInterval(unlockTimerRef.current);
        unlockTimerRef.current = null;
      }
      holdStartedAtRef.current = 0;
      setUnlockProgress(0);
    };

    const handleVisibilityOrPageHide = () => {
      clearStuckTimers();
      if (document.visibilityState === 'hidden') {
        if (unlockGuardTimerRef.current !== null) {
          window.clearTimeout(unlockGuardTimerRef.current);
          unlockGuardTimerRef.current = null;
        }
        setUnlockGuardActive(false);
        // Auto-exit OLED black shield when device locks/minimizes so waking never gets stuck black
        setPocketShieldOpen(false);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrPageHide);
    window.addEventListener('pagehide', handleVisibilityOrPageHide);
    window.addEventListener('blur', clearStuckTimers);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrPageHide);
      window.removeEventListener('pagehide', handleVisibilityOrPageHide);
      window.removeEventListener('blur', clearStuckTimers);
      clearStuckTimers();
      if (unlockGuardTimerRef.current !== null) {
        window.clearTimeout(unlockGuardTimerRef.current);
        unlockGuardTimerRef.current = null;
      }
    };
  }, []);

  const dismissPocketShieldSafely = () => {
    if (unlockTimerRef.current !== null) {
      window.clearInterval(unlockTimerRef.current);
      unlockTimerRef.current = null;
    }
    holdStartedAtRef.current = 0;
    emergencyTapRef.current = { count: 0, lastAt: 0 };
    setUnlockProgress(0);
    setPocketShieldOpen(false);
    setUnlockGuardActive(true);
    if (unlockGuardTimerRef.current !== null) {
      window.clearTimeout(unlockGuardTimerRef.current);
    }
    unlockGuardTimerRef.current = window.setTimeout(() => {
      unlockGuardTimerRef.current = null;
      setUnlockGuardActive(false);
    }, 550);
  };

  const HOLD_UNLOCK_MS = 700;

  const startUnlockHold = () => {
    if (unlockTimerRef.current !== null) {
      window.clearInterval(unlockTimerRef.current);
      unlockTimerRef.current = null;
    }
    const started = Date.now();
    holdStartedAtRef.current = started;
    unlockTimerRef.current = window.setInterval(() => {
      const pct = Math.min(100, ((Date.now() - started) / HOLD_UNLOCK_MS) * 100);
      setUnlockProgress(pct);
      if (pct >= 100) {
        dismissPocketShieldSafely();
      }
    }, 25);
  };

  const finishOrCancelUnlockHold = () => {
    const heldMs = holdStartedAtRef.current > 0 ? Date.now() - holdStartedAtRef.current : 0;
    if (unlockTimerRef.current !== null) {
      window.clearInterval(unlockTimerRef.current);
      unlockTimerRef.current = null;
    }
    holdStartedAtRef.current = 0;
    if (heldMs >= HOLD_UNLOCK_MS) {
      dismissPocketShieldSafely();
    } else {
      setUnlockProgress(0);
    }
  };

  const handleShieldEmergencyTap = () => {
    const now = Date.now();
    const prev = emergencyTapRef.current;
    const count = now - prev.lastAt <= 1400 ? prev.count + 1 : 1;
    emergencyTapRef.current = { count, lastAt: now };
    if (count >= 3) {
      dismissPocketShieldSafely();
    }
  };

  const openSaveDialog = () => {
    if (!activeTrip) return;
    setSaveTitle(activeTrip.title);
    setSaveDistance(activeTrip.distanceKm.toFixed(2));
    setSaveNotes('');
    setSaveError(null);
    setResolvedRoad(null);
    distanceEditedRef.current = false;
    setSaveDialogOpen(true);

    if (activeTrip.points.length >= 2) {
      setSnappingRoad(true);
      void onPreviewRoadRoute()
        .then((res) => {
          if (!res) return;
          setResolvedRoad(res);
          if (res.snappedToRoad && !distanceEditedRef.current && res.distanceKm > 0) {
            setSaveDistance(res.distanceKm.toFixed(2));
          }
        })
        .finally(() => setSnappingRoad(false));
    }
  };

  const handledFinishSeqRef = useRef(0);
  useEffect(() => {
    if (finishRequestSeq && finishRequestSeq !== handledFinishSeqRef.current && activeTrip) {
      handledFinishSeqRef.current = finishRequestSeq;
      setDetailTripId(null);
      setPocketShieldOpen(false);
      openSaveDialog();
    }
  }, [finishRequestSeq, activeTrip]);

  const handleConfirmSave = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (savingTrip) return;
    setSavingTrip(true);
    setSaveError(null);
    try {
      const parsedDist = parseDecimalInput(saveDistance);
      const manualOverride =
        distanceEditedRef.current && Number.isFinite(parsedDist) && parsedDist >= 0
          ? parsedDist
          : undefined;
      const saved = await onStopAndSaveTrip(
        saveTitle,
        saveNotes,
        manualOverride,
        resolvedRoad
      );
      setSaveDialogOpen(false);
      if (saved) {
        setDetailTripId(saved.id);
      }
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : 'Gagal menyimpan trip. Silakan coba lagi.'
      );
    } finally {
      setSavingTrip(false);
    }
  };

  const permNeedsAttention = Boolean(
    permissionReport &&
      (permissionReport.authorization === 'denied' ||
        permissionReport.authorization === 'restricted' ||
        (permissionReport.platform === 'native-ios' &&
          permissionReport.authorization === 'whenInUse') ||
        permissionReport.precise === false)
  );

  const permissionSummaryText = (() => {
    if (!permissionReport) return 'Memeriksa izin GPS...';
    if (
      permissionReport.authorization === 'denied' ||
      permissionReport.authorization === 'restricted'
    ) {
      return 'Izin Lokasi Ditolak';
    }
    if (permissionReport.precise === false) {
      return 'Lokasi Tepat (Precise) Nonaktif';
    }
    if (permissionReport.platform === 'native-ios') {
      if (permissionReport.authorization === 'always') {
        return 'Selalu (Always) • Lokasi Tepat Aktif';
      }
      if (permissionReport.authorization === 'whenInUse') {
        return 'Hanya "Saat Digunakan" (While Using)';
      }
      return 'Belum Ditentukan';
    }
    return permissionReport.authorization === 'whenInUse'
      ? 'Izin Lokasi Browser Aktif'
      : 'Menunggu Izin Lokasi';
  })();

  if (detailTrip) {
    return (
      <TripDetailView
        trip={detailTrip}
        fuelStations={fuelStations}
        avgKmPerLiter={avgKmPerLiter}
        lastPricePerLiter={lastPricePerLiter}
        vehicleType={vehicleType}
        onBack={() => setDetailTripId(null)}
        onUpdateTrip={onUpdateTrip}
        onDeleteTrip={onDeleteTrip}
      />
    );
  }

  return (
    <div className="space-y-5 pb-20">
      {/* Top Bar */}
      <header className="flex items-center justify-between gap-2 pt-1">
        <div className="min-w-0">
          <p className="text-[12px] font-medium uppercase tracking-wide truncate" style={{ color: 'var(--ios-secondary)' }}>
            Beatchis GPS
          </p>
          <h1 className="text-[28px] sm:text-[34px] font-bold tracking-tight leading-tight">
            Trip Log
          </h1>
        </div>

        <div className="ios-card rounded-full px-1.5 py-1 flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setDebugInitialTab(activeTrip ? 'map' : 'checklist');
              setDebugSheetOpen(true);
            }}
            aria-label="Debug GPS dan checklist uji lapangan"
            className="w-9 h-9 rounded-full flex items-center justify-center active:opacity-70"
            style={{ color: 'var(--ios-blue)' }}
          >
            <Activity size={17} />
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Pengaturan mode layar trip"
            className="w-9 h-9 rounded-full flex items-center justify-center active:opacity-70"
            style={{ color: 'var(--ios-blue)' }}
          >
            <Settings2 size={18} />
          </button>
        </div>
      </header>

      {permNeedsAttention && (
        <div
          role="status"
          className="ios-card p-3.5 space-y-2.5"
          style={{
            borderColor:
              permissionReport?.authorization === 'denied'
                ? 'var(--ios-red)'
                : 'var(--ios-orange)',
          }}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <div
                className="text-[13px] font-semibold flex items-center gap-1.5"
                style={{
                  color:
                    permissionReport?.authorization === 'denied'
                      ? 'var(--ios-red)'
                      : 'var(--ios-orange)',
                }}
              >
                <MapPin size={14} className="shrink-0" />
                <span>{permissionSummaryText}</span>
              </div>
              <p className="text-[12px] leading-relaxed" style={{ color: 'var(--ios-secondary)' }}>
                {permissionReport?.precise === false
                  ? 'Aktifkan "Lokasi Tepat (Precise Location)" di Pengaturan iOS > Beatchis > Lokasi agar jalur GPS tidak melenceng.'
                  : permissionReport?.platform === 'native-ios' &&
                    permissionReport?.authorization === 'whenInUse'
                  ? 'Izin lokasi masih "Saat Digunakan". Untuk tracking akurat saat layar mati / di background, ubah ke "Selalu" dan pastikan "Lokasi Tepat" aktif.'
                  : 'Aktifkan izin lokasi & Lokasi Tepat agar perekaman perjalanan GPS dapat berjalan.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isNativeApp() ? (
              <button
                type="button"
                onClick={() => void onOpenLocationSettings()}
                className="px-3 py-1.5 rounded-xl text-[12px] font-semibold btn-primary active:opacity-80"
              >
                Buka Pengaturan iOS
              </button>
            ) : (
              <span className="text-[11px] font-medium" style={{ color: 'var(--ios-secondary)' }}>
                Buka Pengaturan iPhone &gt; Safari &gt; Lokasi (Lokasi Tepat: ON)
              </span>
            )}
            <button
              type="button"
              onClick={() => void onRefreshPermissionStatus()}
              className="px-3 py-1.5 rounded-xl text-[12px] font-medium flex items-center gap-1 active:opacity-75"
              style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-label)' }}
            >
              <RefreshCw size={12} /> Cek Ulang
            </button>
          </div>
        </div>
      )}

      {gpsError && (
        <div
          role="status"
          className="ios-card p-3 text-[13px] flex items-center gap-2"
          style={{ color: 'var(--ios-orange)' }}
        >
          <Activity size={16} className="shrink-0" />
          <span>{gpsError}</span>
        </div>
      )}

      {/* Active Recording HUD Card (when a trip is running) */}
      {activeTrip && (
        <section className="ios-card p-4 space-y-3.5" style={{ borderColor: 'var(--ios-blue)' }}>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[12px] font-semibold flex items-center gap-1.5" style={{ color: 'var(--ios-green)' }}>
                <span className={activeTrip.status === 'recording' ? 'animate-pulse' : ''}>●</span>
                <span>
                  {activeTrip.status === 'recording' ? 'Merekam GPS' : 'Rekaman Dijeda'}
                  {gpsAccuracy !== null ? ` (±${gpsAccuracy}m)` : ''}
                </span>
              </div>
              <h2 className="text-[18px] font-bold truncate">{activeTrip.title}</h2>
            </div>
            <span
              className="px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0"
              style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-blue)' }}
            >
              {activeTrip.category}
            </span>
          </div>

          {activeTrip.startAddress && (
            <div className="flex items-center gap-2 text-[12px]" style={{ color: 'var(--ios-secondary)' }}>
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: 'var(--ios-green)' }} />
              <span className="truncate">Dari: {activeTrip.startAddress}</span>
            </div>
          )}

          {(activeTrip.points.length > 0 || (activeTrip.rawPoints?.length ?? 0) > 0) && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label="Lapisan jalur live"
                  className="inline-flex rounded-full p-0.5 gap-0.5"
                  style={{ backgroundColor: 'var(--ios-fill)' }}
                >
                  {(
                    [
                      { id: 'snapped', label: 'Snapped' },
                      { id: 'filtered', label: 'Filtered' },
                      { id: 'raw', label: 'Raw' },
                    ] as const
                  ).map((opt) => {
                    const active = liveLayerMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setLiveLayerMode(opt.id)}
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                          active ? 'btn-primary' : ''
                        }`}
                        style={active ? undefined : { color: 'var(--ios-secondary)' }}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <span className="text-[10px] truncate" style={{ color: 'var(--ios-secondary)' }}>
                  {liveLayerMode === 'raw'
                    ? 'Mentah'
                    : liveLayerMode === 'snapped' && activeTrip.liveSnappedPolyline
                    ? 'Snap Jalan (Live)'
                    : liveLayerMode === 'snapped'
                    ? 'Terfilter (Fallback Live)'
                    : 'Terfilter Kalman'}
                </span>
              </div>
              <TripMap
                points={
                  liveLayerMode === 'raw'
                    ? activeTrip.rawPoints ?? activeTrip.points
                    : activeTrip.points
                }
                polylineCoords={
                  liveLayerMode === 'snapped' && activeTrip.liveSnappedPolyline
                    ? decodePolyline(activeTrip.liveSnappedPolyline)
                    : undefined
                }
                routeColor={
                  liveLayerMode === 'raw'
                    ? '#ef4444'
                    : liveLayerMode === 'filtered'
                    ? '#3b82f6'
                    : undefined
                }
                fuelStations={fuelStations.filter((st) => {
                  const t = new Date(st.date).getTime();
                  return Number.isFinite(t) && t >= activeTrip.startedAt;
                })}
                liveMarker={
                  activeTrip.points.length > 0
                    ? {
                        lat: activeTrip.points[activeTrip.points.length - 1].lat,
                        lng: activeTrip.points[activeTrip.points.length - 1].lng,
                      }
                    : null
                }
                heightClass="h-44"
                paused={pocketShieldOpen}
              />
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
            <div className="p-2 rounded-xl min-w-0" style={{ backgroundColor: 'var(--ios-fill)' }}>
              <div className="text-[10px]" style={{ color: 'var(--ios-secondary)' }}>Jarak</div>
              <div className="font-display text-[15px] font-bold tabular-nums truncate">
                {formatNumber(activeTrip.distanceKm, 2)} km
              </div>
            </div>
            <div className="p-2 rounded-xl min-w-0" style={{ backgroundColor: 'var(--ios-fill)' }}>
              <div className="text-[10px]" style={{ color: 'var(--ios-secondary)' }}>Durasi</div>
              <div className="font-display text-[15px] font-bold tabular-nums truncate">
                {formatDuration(elapsedSec)}
              </div>
            </div>
            <div className="p-2 rounded-xl min-w-0" style={{ backgroundColor: 'var(--ios-fill)' }}>
              <div className="text-[10px]" style={{ color: 'var(--ios-secondary)' }}>Speed</div>
              <div className="font-display text-[15px] font-bold tabular-nums truncate">
                {Math.round(activeTrip.currentSpeedKmh)} km/j
              </div>
            </div>
            <div className="p-2 rounded-xl min-w-0" style={{ backgroundColor: 'var(--ios-fill)' }}>
              <div className="text-[10px]" style={{ color: 'var(--ios-secondary)' }}>Ongkos</div>
              <div className="font-display text-[14px] font-bold tabular-nums truncate" style={{ color: 'var(--ios-green)' }}>
                {formatIDR(estCost)}
              </div>
              <div className="text-[9px] tabular-nums truncate" style={{ color: 'var(--ios-secondary)' }}>
                ~{formatNumber(estFuelLiters, 2)} L
              </div>
            </div>
          </div>

          {screenMode === 'oled-pocket' && activeTrip.status === 'recording' && (
            <button
              type="button"
              onClick={() => setPocketShieldOpen(true)}
              className="w-full py-2.5 rounded-xl font-semibold text-[13px] flex items-center justify-center gap-2 active:opacity-80"
              style={{
                backgroundColor: '#090d16',
                color: '#f1f5f9',
                border: '1px solid var(--ios-separator)',
              }}
            >
              <Lock size={15} />
              Aktifkan Layar Hitam Saku (OLED)
            </button>
          )}

          <div className="grid grid-cols-3 gap-2">
            {activeTrip.status === 'recording' ? (
              <button
                type="button"
                onClick={onPauseTrip}
                className="py-2.5 rounded-xl font-semibold text-[13px] flex items-center justify-center gap-1.5 active:opacity-75"
                style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-orange)' }}
              >
                <Pause size={16} /> Jeda
              </button>
            ) : (
              <button
                type="button"
                onClick={onResumeTrip}
                className="py-2.5 rounded-xl font-semibold text-[13px] flex items-center justify-center gap-1.5 btn-primary active:opacity-75"
              >
                <Play size={16} /> Lanjut
              </button>
            )}

            <button
              type="button"
              onClick={openSaveDialog}
              className="py-2.5 rounded-xl font-semibold text-[13px] flex items-center justify-center gap-1.5 btn-success active:opacity-75"
            >
              <Check size={16} /> Simpan
            </button>

            <button
              type="button"
              onClick={() => setConfirmDiscardOpen(true)}
              className="py-2.5 rounded-xl font-semibold text-[13px] flex items-center justify-center gap-1.5 active:opacity-75"
              style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-red)' }}
            >
              <X size={16} /> Batal
            </button>
          </div>

          {onAddFuelDuringTrip && (
            <button
              type="button"
              onClick={onAddFuelDuringTrip}
              className="w-full py-2.5 px-3 rounded-xl font-semibold text-[13px] flex items-center justify-center gap-2 active:opacity-75"
              style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-blue)' }}
            >
              <Fuel size={15} />
              Isi BBM di Tengah Trip (Auto-Reset Titik Awal)
            </button>
          )}

          <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--ios-secondary)' }}>
            <span>
              {activeTrip.points.length} titik •{' '}
              {wakeLockActive
                ? 'Layar terjaga'
                : isNativeApp()
                ? 'GPS latar belakang aktif'
                : 'PWA: gunakan OLED agar GPS tetap aktif'}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setDebugInitialTab('map');
                  setDebugSheetOpen(true);
                }}
                className="font-medium px-2 py-0.5 rounded-md"
                style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-label)' }}
              >
                Debug GPS
              </button>
              <button
                type="button"
                onClick={onSimulateMove}
                className="font-medium px-2 py-0.5 rounded-md"
                style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-blue)' }}
              >
                + Simulasi Gerak
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Period Filter Control (Semua / Bulanan / 7 Hari) */}
      <section aria-label="Filter periode trip" className="space-y-2">
        <div
          role="group"
          aria-label="Pilih periode perjalanan"
          className="grid grid-cols-3 gap-1 p-1 rounded-xl"
          style={{ backgroundColor: 'var(--ios-fill)' }}
        >
          {(
            [
              { id: 'all', label: 'Semua' },
              { id: 'month', label: 'Bulanan' },
              { id: 'weekly', label: '7 Hari' },
            ] as const
          ).map((opt) => {
            const active = periodFilter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setPeriodFilter(opt.id)}
                className="py-2 px-2 rounded-[10px] text-[13px] font-semibold transition-all"
                style={
                  active
                    ? {
                        backgroundColor: 'var(--ios-card)',
                        color: 'var(--ios-label)',
                        boxShadow: '0 1px 4px rgba(15, 23, 42, 0.1)',
                      }
                    : { color: 'var(--ios-secondary)' }
                }
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {periodFilter === 'month' && (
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
                aria-label="Pilih bulan perjalanan"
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
      </section>

      {/* Hero Summary Card */}
      <section className="rounded-[24px] p-4 sm:p-5 btn-primary shadow-md space-y-4">
        <div className="text-center space-y-1">
          <div className="font-display text-[32px] sm:text-[38px] font-bold tracking-tight leading-none tabular-nums">
            {formatNumber(summary.totalDist, summary.totalDist >= 100 ? 0 : 1)} km
          </div>
          <div className="text-[11px] font-semibold uppercase tracking-widest text-white/75">
            {periodFilter === 'month'
              ? `TOTAL JARAK • ${selectedMonthLabel.toUpperCase()}`
              : periodFilter === 'weekly'
              ? 'TOTAL JARAK • 7 HARI TERAKHIR'
              : 'TOTAL JARAK • SEMUA'}
          </div>
        </div>

        <div className="grid grid-cols-3 divide-x divide-white/20 text-center">
          <div className="px-1 min-w-0">
            <div className="font-display text-[15px] sm:text-[17px] font-bold tabular-nums truncate">
              {summary.count}
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-white/75 mt-0.5">
              TOTAL TRIP
            </div>
          </div>
          <div className="px-1 min-w-0">
            <div className="font-display text-[15px] sm:text-[17px] font-bold tabular-nums truncate">
              {formatDurationHuman(summary.totalSec)}
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-white/75 mt-0.5">
              TOTAL WAKTU
            </div>
          </div>
          <div className="px-1 min-w-0">
            <div className="font-display text-[15px] sm:text-[17px] font-bold tabular-nums truncate">
              {summary.avgSpd} km/j
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-white/75 mt-0.5">
              RATA-RATA
            </div>
          </div>
        </div>

        {summary.count > 0 && (
          <div className="rounded-2xl bg-white/14 px-3 py-2 flex items-center justify-between gap-2 text-[12px] text-white/90">
            <span className="flex items-center gap-1.5 font-medium truncate">
              <Fuel size={14} className="shrink-0" />
              Estimasi BBM Trip
            </span>
            <span className="font-semibold tabular-nums shrink-0">
              ~{formatNumber(summary.totalFuelLiters, 2)} L • {formatIDR(summary.totalCost)}
            </span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onOpenStats}
            className="py-2.5 px-3 rounded-full bg-white/18 hover:bg-white/25 text-white text-[13px] font-semibold flex items-center justify-center gap-2 backdrop-blur-sm active:scale-[0.98] transition-all"
          >
            <BarChart3 size={16} />
            <span>Statistik</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (periodFilter === 'month') {
                setPeriodFilter('all');
              } else {
                setSelectedMonth(currentMonthKey);
                setPeriodFilter('month');
              }
            }}
            className="py-2.5 px-3 rounded-full bg-white/18 hover:bg-white/25 text-white text-[13px] font-semibold flex items-center justify-center gap-2 backdrop-blur-sm active:scale-[0.98] transition-all"
          >
            <Calendar size={16} />
            <span>{periodFilter === 'month' ? 'Semua Trip' : 'Bulan Ini'}</span>
          </button>
        </div>
      </section>

      {/* Monthly + Daily Grouped Trip Log List */}
      {groupedByMonth.length === 0 ? (
        <div className="ios-card p-8 text-center space-y-3">
          <Navigation size={30} className="mx-auto opacity-40" />
          <p className="text-[15px] font-semibold">
            {periodFilter === 'month'
              ? `Belum ada trip di ${selectedMonthLabel}`
              : periodFilter === 'weekly'
              ? 'Belum ada trip dalam 7 hari terakhir'
              : 'Belum ada trip tercatat'}
          </p>
          <p className="text-[13px]" style={{ color: 'var(--ios-secondary)' }}>
            Ketuk tombol <strong>Mulai Trip</strong> di kanan bawah untuk merekam perjalanan GPS.
          </p>
          {periodFilter !== 'all' && (
            <button
              type="button"
              onClick={() => setPeriodFilter('all')}
              className="px-4 py-2 rounded-full text-[13px] font-semibold inline-flex items-center gap-1.5 active:opacity-75"
              style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-blue)' }}
            >
              Lihat Semua Trip
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {groupedByMonth.map(([monthLabel, dayGroups]) => (
            <section key={monthLabel} className="space-y-2.5">
              <h2 className="text-[20px] font-bold px-0.5 capitalize">
                {monthLabel}
              </h2>

              <div className="ios-card divide-y" style={{ borderColor: 'var(--ios-separator)' }}>
                {dayGroups.map((day) => (
                  <div key={day.dayKey} className="divide-y" style={{ borderColor: 'var(--ios-separator)' }}>
                    <div
                      className="px-4 py-2.5 text-[14px] font-semibold capitalize"
                      style={{ color: 'var(--ios-label)' }}
                    >
                      {day.dayLabel}
                    </div>

                    {day.items.map((trip) => {
                      const startLabel =
                        trip.startAddress ?? formatCoordFallback(trip.startLat, trip.startLng);
                      const endLabel =
                        trip.endAddress ?? formatCoordFallback(trip.endLat, trip.endLng);

                      return (
                        <button
                          key={trip.id}
                          type="button"
                          onClick={() => setDetailTripId(trip.id)}
                          className="w-full p-4 text-left space-y-2.5 active:opacity-70 transition-opacity"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[12px] tabular-nums" style={{ color: 'var(--ios-secondary)' }}>
                              {formatTimeShort(trip.startedAt)}
                            </span>
                            <span
                              className="px-2.5 py-0.5 rounded-full text-[12px] font-semibold tabular-nums"
                              style={{
                                backgroundColor: 'var(--ios-fill)',
                                color: 'var(--ios-blue)',
                              }}
                            >
                              {formatNumber(trip.distanceKm, 1)} km
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <div className="space-y-1.5 min-w-0 flex-1">
                              <div className="font-display text-[17px] font-bold truncate">
                                {trip.title}
                              </div>

                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium"
                                  style={{
                                    backgroundColor: 'var(--ios-fill)',
                                    color: 'var(--ios-secondary)',
                                  }}
                                >
                                  <Tag size={11} />
                                  {trip.category}
                                </span>
                                <span
                                  className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums"
                                  style={{
                                    backgroundColor: 'var(--ios-fill)',
                                    color: 'var(--ios-green)',
                                  }}
                                >
                                  {formatIDR(trip.estimatedCost)}
                                </span>
                              </div>
                            </div>

                            <ChevronRight
                              size={18}
                              className="shrink-0"
                              style={{ color: 'var(--ios-tertiary)' }}
                            />
                          </div>

                          {/* Route Start -> End dots */}
                          <div className="flex items-stretch gap-2.5 pt-0.5">
                            <div className="flex flex-col items-center py-1">
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: 'var(--ios-green)' }}
                              />
                              <span
                                className="w-px flex-1 my-0.5"
                                style={{ backgroundColor: 'var(--ios-separator)' }}
                              />
                              <span
                                className="w-2 h-2 rounded-full border-[1.5px] shrink-0"
                                style={{ borderColor: 'var(--ios-red)' }}
                              />
                            </div>
                            <div className="min-w-0 flex-1 space-y-1 text-[12px]" style={{ color: 'var(--ios-secondary)' }}>
                              <div className="truncate">{startLabel}</div>
                              <div className="truncate">{endLabel}</div>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Start Trip Modal (Auto-detects street address of current location) */}
      <IosSheetDialog
        open={startModalOpen}
        onClose={() => setStartModalOpen(false)}
        title="Mulai Trip GPS"
        rightAction={
          <button
            type="submit"
            form={startFormId}
            disabled={startingTrip}
            className="text-[17px] font-semibold px-1 py-1 rounded-lg active:opacity-60 disabled:opacity-40"
            style={{ color: 'var(--ios-blue)' }}
          >
            Mulai
          </button>
        }
      >
        <form id={startFormId} onSubmit={handleStartFromModal} className="space-y-4">
          <div className="ios-card p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: 'var(--ios-green)' }}>
                <MapPin size={14} />
                <span>Lokasi Jalan Saat Ini</span>
              </div>
              <button
                type="button"
                onClick={detectCurrentRoad}
                disabled={detectingLoc}
                className="text-[12px] font-medium flex items-center gap-1 px-2 py-1 rounded-lg"
                style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-blue)' }}
              >
                <RefreshCw size={12} className={detectingLoc ? 'animate-spin' : ''} />
                Perbarui
              </button>
            </div>

            <div className="text-[14px] font-semibold">
              {detectingLoc
                ? 'Mengambil koordinat & nama jalan...'
                : detectedPos
                ? detectedPos.address
                : locHint ?? 'Lokasi otomatis diambil saat mulai'}
            </div>
          </div>

          <div className="ios-card p-3.5 space-y-3">
            <div>
              <label htmlFor={`${startFormId}-title`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                Nama Perjalanan
              </label>
              <input
                id={`${startFormId}-title`}
                type="text"
                required
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="Contoh: Perjalanan Pagi"
                className="ios-input"
              />
            </div>

            <div>
              <span className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ios-secondary)' }}>
                Kategori
              </span>
              <div className="flex items-center gap-2 flex-wrap">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryInput(cat)}
                    className={`px-3 py-1.5 rounded-full text-[13px] font-medium transition-colors ${
                      categoryInput === cat ? 'btn-primary' : ''
                    }`}
                    style={
                      categoryInput === cat
                        ? undefined
                        : {
                            backgroundColor: 'var(--ios-fill)',
                            color: 'var(--ios-label)',
                          }
                    }
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {permNeedsAttention && (
            <div
              className="ios-card p-3 space-y-2"
              style={{ borderColor: 'var(--ios-orange)' }}
            >
              <div className="text-[12px] font-semibold" style={{ color: 'var(--ios-orange)' }}>
                ⚠ {permissionSummaryText}
              </div>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--ios-secondary)' }}>
                {permissionReport?.precise === false
                  ? 'Aktifkan "Lokasi Tepat (Precise Location)" agar titik jalan akurat.'
                  : 'Disarankan ubah izin ke "Selalu" & aktifkan "Lokasi Tepat" agar tracking background tetap penuh.'}
              </p>
              {isNativeApp() && (
                <button
                  type="button"
                  onClick={() => void onOpenLocationSettings()}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold btn-primary"
                >
                  Buka Pengaturan iOS
                </button>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={startingTrip}
            className="w-full py-3.5 rounded-2xl btn-success font-semibold text-[16px] flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] transition-transform disabled:opacity-50"
          >
            <Navigation size={19} />
            {startingTrip ? 'Memulai...' : 'Mulai Rekam Trip Sekarang'}
          </button>
        </form>
      </IosSheetDialog>

      {/* Screen & Pocket Mode Settings Sheet */}
      <IosSheetDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="Mode Layar Trip GPS"
      >
        <div className="space-y-3">
          {SCREEN_MODES.map((m) => {
            const Icon = m.icon;
            const active = screenMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                aria-pressed={active}
                onClick={() => void onChangeScreenMode(m.id)}
                className="w-full ios-card p-3.5 text-left flex items-start gap-3 transition-all"
                style={{
                  borderColor: active ? 'var(--ios-blue)' : 'var(--ios-card-border)',
                  backgroundColor: active ? 'var(--ios-fill)' : 'var(--ios-card)',
                }}
              >
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
                  style={{
                    backgroundColor: active ? 'var(--ios-blue)' : 'var(--ios-fill)',
                    color: active ? '#ffffff' : 'var(--ios-secondary)',
                  }}
                >
                  <Icon size={18} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[15px] font-semibold flex items-center justify-between">
                    <span>{m.label}</span>
                    {active && (
                      <span className="text-[11px] font-bold" style={{ color: 'var(--ios-blue)' }}>
                        Aktif
                      </span>
                    )}
                  </div>
                  <p className="text-[12px] mt-1 leading-relaxed" style={{ color: 'var(--ios-secondary)' }}>
                    {m.desc}
                  </p>
                </div>
              </button>
            );
          })}

          <div className="ios-card p-3.5 space-y-2.5 mt-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold">Status Izin &amp; Presisi GPS</span>
              <button
                type="button"
                onClick={() => void onRefreshPermissionStatus()}
                className="text-[11px] font-semibold px-2 py-1 rounded-lg flex items-center gap-1"
                style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-blue)' }}
              >
                <RefreshCw size={11} /> Cek
              </button>
            </div>
            <div
              className="text-[13px] font-semibold"
              style={{
                color: permNeedsAttention
                  ? 'var(--ios-orange)'
                  : permissionReport?.authorization === 'always'
                  ? 'var(--ios-green)'
                  : 'var(--ios-label)',
              }}
            >
              {permissionSummaryText}
            </div>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--ios-secondary)' }}>
              Filter hardware GPS: akurasi tinggi, <code>maximumAge: 0</code>, <code>distanceFilter: {TRACKING_CONFIG.distanceFilterMeters} m</code>.
            </p>
            {isNativeApp() && (
              <button
                type="button"
                onClick={() => void onOpenLocationSettings()}
                className="w-full py-2 rounded-xl text-[12px] font-semibold active:opacity-80"
                style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-blue)' }}
              >
                Buka Pengaturan Lokasi iOS (Selalu &amp; Lokasi Tepat)
              </button>
            )}
          </div>
        </div>
      </IosSheetDialog>

      {/* Pure Black OLED Pocket Shield Overlay */}
      {pocketShieldOpen && activeTrip && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mode Layar Hitam OLED"
          onClick={(e) => {
            e.stopPropagation();
            handleShieldEmergencyTap();
          }}
          className="fixed inset-0 z-50 bg-black text-white/60 flex flex-col items-center justify-between px-6 py-12 select-none touch-none"
        >
          <div className="text-center space-y-1">
            <div className="text-[11px] uppercase tracking-widest text-emerald-400/80 font-semibold">
              ● GPS Aktif (Mode Saku OLED)
            </div>
            <div className="text-[14px] text-white/50 truncate max-w-xs">
              {activeTrip.title}
            </div>
          </div>

          <div className="text-center space-y-2 tabular-nums">
            <div className="font-display text-[42px] font-bold text-white/75 tracking-tight">
              {formatNumber(activeTrip.distanceKm, 2)}{' '}
              <span className="text-[18px] font-normal text-white/40">km</span>
            </div>
            <div className="text-[18px] text-white/50">
              {formatDuration(elapsedSec)} • {activeTrip.points.length} titik
            </div>
          </div>

          <div className="w-full max-w-xs space-y-2 text-center">
            <button
              type="button"
              onPointerDown={(e) => {
                e.stopPropagation();
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {
                  // Ignore if pointer capture unsupported
                }
                startUnlockHold();
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                try {
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                } catch {
                  // Ignore
                }
                finishOrCancelUnlockHold();
              }}
              onPointerCancel={(e) => {
                e.stopPropagation();
                finishOrCancelUnlockHold();
              }}
              onClick={(e) => {
                e.stopPropagation();
                handleShieldEmergencyTap();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  dismissPocketShieldSafely();
                }
              }}
              className="relative w-full py-3.5 rounded-full overflow-hidden border border-white/20 bg-white/5 text-[14px] font-medium text-white/75 flex items-center justify-center gap-2 touch-none"
            >
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 bg-white/15 transition-none"
                style={{ width: `${unlockProgress}%` }}
              />
              <Unlock size={16} className="relative" />
              <span className="relative">Tahan untuk buka layar</span>
            </button>
            <p className="text-[11px] text-white/35">
              Tahan tombol 0,7 detik atau ketuk layar 3× untuk keluar.
            </p>
          </div>
        </div>
      )}

      {/* Absorb iOS Safari PWA ghost clicks for 550ms immediately after exiting OLED shield */}
      {unlockGuardActive && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-50 bg-transparent touch-none"
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        />
      )}

      {/* Confirm Discard Active Trip Dialog */}
      <ConfirmActionDialog
        open={confirmDiscardOpen}
        onClose={() => setConfirmDiscardOpen(false)}
        title="Batalkan Trip Aktif?"
        description={
          <>
            Hapus rekaman perjalanan <strong>{activeTrip?.title}</strong> ({formatNumber(activeTrip?.distanceKm ?? 0, 2)} km)? Titik rute GPS yang sudah terekam tidak akan disimpan.
          </>
        }
        cancelLabel="Lanjut Rekam"
        confirmLabel="Ya, Batalkan"
        onConfirm={async () => {
          await onDiscardTrip();
        }}
      />

      {/* Save Trip Confirmation & Distance Correction Sheet */}
      <IosSheetDialog
        open={saveDialogOpen}
        onClose={() => {
          if (!savingTrip) setSaveDialogOpen(false);
        }}
        dismissible={!savingTrip}
        title="Simpan Trip GPS"
        rightAction={
          <button
            type="submit"
            form={saveFormId}
            disabled={savingTrip}
            className="text-[17px] font-semibold px-1 py-1 rounded-lg active:opacity-60 disabled:opacity-40"
            style={{ color: 'var(--ios-blue)' }}
          >
            {savingTrip ? 'Menyimpan...' : 'Simpan'}
          </button>
        }
      >
        <form id={saveFormId} onSubmit={handleConfirmSave} className="space-y-4">
          {saveError && (
            <div
              role="alert"
              className="p-3 rounded-xl text-[13px] font-medium"
              style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-red)' }}
            >
              {saveError}
            </div>
          )}

          <div className="ios-card p-3.5 space-y-3">
            <div>
              <label htmlFor={`${saveFormId}-title`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                Nama Trip
              </label>
              <input
                id={`${saveFormId}-title`}
                type="text"
                required
                value={saveTitle}
                onChange={(e) => setSaveTitle(e.target.value)}
                className="ios-input"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label htmlFor={`${saveFormId}-dist`} className="block text-[13px] font-medium" style={{ color: 'var(--ios-secondary)' }}>
                  Jarak Tempuh (km)
                </label>
                {snappingRoad ? (
                  <span className="text-[11px] font-medium" style={{ color: 'var(--ios-blue)' }}>
                    Mencocokkan jalan peta...
                  </span>
                ) : resolvedRoad?.snappedToRoad ? (
                  <span className="text-[11px] font-semibold" style={{ color: 'var(--ios-green)' }}>
                    ✓ Sesuai rute jalan peta
                  </span>
                ) : null}
              </div>
              <input
                id={`${saveFormId}-dist`}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                required
                value={saveDistance}
                onChange={(e) => {
                  distanceEditedRef.current = true;
                  setSaveDistance(sanitizeDecimalInput(e.target.value, 2));
                }}
                className="ios-input tabular-nums"
              />
              <p className="text-[11px] mt-1.5 leading-relaxed" style={{ color: 'var(--ios-secondary)' }}>
                Otomatis mengikuti jalan raya di peta (OSRM). Tidak perlu menunggu pencocokan selesai untuk menyimpan — rute &amp; alamat jalan tetap dilengkapi otomatis.
              </p>
            </div>

            <div>
              <label htmlFor={`${saveFormId}-notes`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                Catatan (Opsional)
              </label>
              <textarea
                id={`${saveFormId}-notes`}
                rows={2}
                value={saveNotes}
                onChange={(e) => setSaveNotes(e.target.value)}
                placeholder="Contoh: Lewat jalur alternatif, kondisi lancar"
                className="ios-textarea"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingTrip}
            className="w-full py-3.5 rounded-2xl btn-success font-semibold text-[16px] flex items-center justify-center gap-2 shadow-sm active:scale-[0.99] transition-transform disabled:opacity-50"
          >
            {savingTrip ? 'Menyimpan Trip...' : 'Simpan Trip Sekarang'}
          </button>

          <p className="text-[11px] text-center" style={{ color: 'var(--ios-tertiary)' }}>
            Menarik panel ini ke bawah menutup pratinjau tanpa menghapus trip yang sedang aktif.
          </p>
        </form>
      </IosSheetDialog>

      <TripDebugSheet
        open={debugSheetOpen}
        onClose={() => setDebugSheetOpen(false)}
        title={activeTrip?.title ?? 'Uji Lapangan Beatchis'}
        startedAtIso={
          activeTrip ? new Date(activeTrip.startedAt).toISOString() : new Date().toISOString()
        }
        distanceKm={activeTrip?.distanceKm ?? 0}
        rawPoints={activeTrip?.rawPoints ?? activeTrip?.points ?? []}
        filteredPoints={activeTrip?.points ?? []}
        snappedCoords={
          activeTrip?.liveSnappedPolyline ? decodePolyline(activeTrip.liveSnappedPolyline) : []
        }
        savedFilterStats={activeTrip?.filterStats}
        initialTab={debugInitialTab}
      />

      {/* iOS-Native Floating Bottom-Right Start/Save Trip Button (above floating TabBar) */}
      {typeof document !== 'undefined' &&
        !pocketShieldOpen &&
        createPortal(
          <div className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom,0px)+92px)] z-30 pointer-events-none">
            <div className="w-full max-w-xl md:max-w-3xl lg:max-w-5xl mx-auto px-3.5 sm:px-5 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  if (activeTrip) {
                    openSaveDialog();
                  } else {
                    openStartModal();
                  }
                }}
                aria-label={activeTrip ? 'Simpan trip aktif' : 'Mulai perjalanan baru'}
                className={`pointer-events-auto ios-trip-fab h-[52px] pl-4 pr-5 rounded-full font-semibold text-[15px] tracking-tight flex items-center gap-2.5 active:scale-[0.95] transition-transform ${
                  activeTrip ? 'btn-success' : 'btn-primary'
                }`}
              >
                <span className="w-7 h-7 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                  {activeTrip ? (
                    <Check size={16} strokeWidth={2.7} />
                  ) : (
                    <Navigation size={15} strokeWidth={2.5} />
                  )}
                </span>
                <span>{activeTrip ? 'Simpan Trip' : 'Mulai Trip'}</span>
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
