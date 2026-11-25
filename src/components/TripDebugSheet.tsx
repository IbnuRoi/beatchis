import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Circle, Download, RotateCcw } from 'lucide-react';
import { TRACKING_CONFIG } from '../tracking/config';
import {
  buildTripGeoJson,
  buildTripGpx,
  exportTextFile,
} from '../tracking/exportTrack';
import {
  filterRawTrack,
  type FilterRejectionReason,
  type FilterStats,
} from '../tracking/filter';
import type { GeoPoint } from '../types/models';
import { formatNumber } from '../utils/calculations';
import { IosSheetDialog } from './IosSheetDialog';
import { TripMap } from './TripMap';

interface TripDebugSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  startedAtIso: string;
  distanceKm: number;
  rawPoints: GeoPoint[];
  filteredPoints: GeoPoint[];
  snappedCoords: [number, number][];
  savedFilterStats?: FilterStats;
  initialTab?: 'map' | 'checklist';
}

interface FieldTestItem {
  id: string;
  title: string;
  hint: string;
}

const FIELD_TEST_ITEMS: FieldTestItem[] = [
  {
    id: 'open-sky',
    title: 'Area terbuka (langit lepas)',
    hint: 'Pastikan accuracy <= 10 m, titik biru (terfilter) & hijau (snapped) menempel tepat di jalan.',
  },
  {
    id: 'urban-canyon',
    title: 'Jalan dengan gedung tinggi',
    hint: 'Pantulan multipath accuracy > 25 m terbuang ke statistik, tidak menarik garis masuk gedung.',
  },
  {
    id: 'tunnel-underpass',
    title: 'Terowongan / underpass',
    hint: 'Saat sinyal hilang dan muncul lagi, lompatan outlier dibuang lalu jalur tersambung normal.',
  },
  {
    id: 'screen-off-10m',
    title: 'Layar mati 10 menit (iOS native)',
    hint: 'Dengan izin "Selalu" & Precise ON, tikungan tetap terekam & notifikasi Lock Screen update.',
  },
  {
    id: 'background-app',
    title: 'App di background',
    hint: 'Buka aplikasi lain selama 5-10 menit; batched CLLocation tetap menyimpan seluruh belokan.',
  },
  {
    id: 'red-light-stop',
    title: 'Berhenti di lampu merah 60-90 detik',
    hint: 'Titik jitter diam dibuang (stationary_noise), kecepatan turun 0 km/j & jalur tidak berbulu.',
  },
];

const CHECKLIST_STORAGE_KEY = 'beatchis_field_test_checklist_v1';

function loadChecklistState(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(CHECKLIST_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, boolean>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function rejectionLabel(reason: FilterRejectionReason): string {
  switch (reason) {
    case 'poor_accuracy':
      return `Accuracy > ${TRACKING_CONFIG.maxAccuracyMeters}m`;
    case 'stationary_noise':
      return 'Diam / berbulu';
    case 'speed_outlier':
      return `Outlier > ${TRACKING_CONFIG.maxSpeedMs} m/s`;
    case 'sudden_jump':
      return 'Lompatan mendadak';
    case 'invalid_coords':
      return 'Koordinat invalid';
  }
}

export function TripDebugSheet({
  open,
  onClose,
  title,
  startedAtIso,
  distanceKm,
  rawPoints,
  filteredPoints,
  snappedCoords,
  savedFilterStats,
  initialTab = 'map',
}: TripDebugSheetProps) {
  const [tab, setTab] = useState<'map' | 'checklist'>(initialTab);
  const [showRaw, setShowRaw] = useState(true);
  const [showFiltered, setShowFiltered] = useState(true);
  const [showSnapped, setShowSnapped] = useState(true);
  const [visibleRows, setVisibleRows] = useState<number>(TRACKING_CONFIG.debugTablePageSize);
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<Record<string, boolean>>(() =>
    loadChecklistState()
  );

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setVisibleRows(TRACKING_CONFIG.debugTablePageSize);
      setExportMsg(null);
    }
  }, [open, initialTab]);

  const toggleChecklistItem = (id: string) => {
    setChecklist((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const resetChecklist = () => {
    setChecklist({});
    try {
      localStorage.removeItem(CHECKLIST_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  // Re-evaluasi rawPoints bila tersedia untuk menampilkan alasan buang & nilai accuracy tiap titik
  const replayResult = useMemo(() => {
    if (rawPoints.length === 0) return null;
    return filterRawTrack(rawPoints);
  }, [rawPoints]);

  const rejectedLookup = useMemo(() => {
    const map = new Map<number, FilterRejectionReason>();
    if (!replayResult) return map;
    for (const item of replayResult.rejected) {
      map.set(item.point.timestamp, item.reason);
    }
    return map;
  }, [replayResult]);

  const stats: FilterStats = savedFilterStats ??
    replayResult?.stats ?? {
      totalRaw: rawPoints.length,
      accepted: filteredPoints.length,
      rejectedPoorAccuracy: 0,
      rejectedStationary: 0,
      rejectedOutlier: 0,
    };

  const totalRejected =
    stats.rejectedPoorAccuracy + stats.rejectedStationary + stats.rejectedOutlier;

  const accuracySummary = useMemo(() => {
    const vals = rawPoints
      .map((p) => p.accuracy)
      .filter((a): a is number => typeof a === 'number' && Number.isFinite(a) && a > 0);
    if (vals.length === 0) return { avg: null, max: null };
    const sum = vals.reduce((s, v) => s + v, 0);
    return {
      avg: sum / vals.length,
      max: Math.max(...vals),
    };
  }, [rawPoints]);

  const handleExport = async (format: 'gpx' | 'geojson') => {
    const slug = (title || 'beatchis-trip')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'beatchis-trip';
    const payload = {
      title,
      startedAtIso,
      distanceKm,
      rawPoints,
      filteredPoints,
      snappedCoords,
      filterStats: stats,
    };
    if (format === 'gpx') {
      const content = buildTripGpx(payload);
      const mode = await exportTextFile(`${slug}.gpx`, content, 'application/gpx+xml');
      setExportMsg(
        mode === 'shared' ? 'File GPX siap dibagikan.' : 'File GPX berhasil diunduh.'
      );
    } else {
      const content = buildTripGeoJson(payload);
      const mode = await exportTextFile(`${slug}.geojson`, content, 'application/geo+json');
      setExportMsg(
        mode === 'shared'
          ? 'File GeoJSON siap dibagikan.'
          : 'File GeoJSON berhasil diunduh.'
      );
    }
  };

  const completedCount = FIELD_TEST_ITEMS.filter((i) => checklist[i.id]).length;

  return (
    <IosSheetDialog open={open} onClose={onClose} title="Debug & Validasi GPS">
      <div className="space-y-4">
        {/* Sub-tab switch */}
        <div
          role="tablist"
          className="grid grid-cols-2 p-1 rounded-2xl gap-1"
          style={{ backgroundColor: 'var(--ios-fill)' }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'map'}
            onClick={() => setTab('map')}
            className={`py-2 rounded-xl text-[13px] font-semibold ${
              tab === 'map' ? 'btn-primary' : ''
            }`}
            style={tab === 'map' ? undefined : { color: 'var(--ios-secondary)' }}
          >
            Peta, Filter &amp; Ekspor
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'checklist'}
            onClick={() => setTab('checklist')}
            className={`py-2 rounded-xl text-[13px] font-semibold ${
              tab === 'checklist' ? 'btn-primary' : ''
            }`}
            style={tab === 'checklist' ? undefined : { color: 'var(--ios-secondary)' }}
          >
            Checklist Uji ({completedCount}/{FIELD_TEST_ITEMS.length})
          </button>
        </div>

        {tab === 'map' ? (
          <div className="space-y-3.5">
            {/* Layer overlay checkboxes */}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-pressed={showRaw}
                onClick={() => setShowRaw((v) => !v)}
                className="px-3 py-1.5 rounded-full text-[12px] font-semibold flex items-center gap-1.5 border"
                style={{
                  borderColor: showRaw ? '#ef4444' : 'var(--ios-separator)',
                  backgroundColor: showRaw ? 'rgba(239,68,68,0.12)' : 'var(--ios-fill)',
                  color: showRaw ? '#ef4444' : 'var(--ios-secondary)',
                }}
              >
                <span className="w-2.5 h-2.5 rounded-full bg-red-500" />
                Mentah ({rawPoints.length})
              </button>

              <button
                type="button"
                aria-pressed={showFiltered}
                onClick={() => setShowFiltered((v) => !v)}
                className="px-3 py-1.5 rounded-full text-[12px] font-semibold flex items-center gap-1.5 border"
                style={{
                  borderColor: showFiltered ? '#3b82f6' : 'var(--ios-separator)',
                  backgroundColor: showFiltered ? 'rgba(59,130,246,0.12)' : 'var(--ios-fill)',
                  color: showFiltered ? '#3b82f6' : 'var(--ios-secondary)',
                }}
              >
                <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
                Terfilter ({filteredPoints.length})
              </button>

              <button
                type="button"
                aria-pressed={showSnapped}
                onClick={() => setShowSnapped((v) => !v)}
                className="px-3 py-1.5 rounded-full text-[12px] font-semibold flex items-center gap-1.5 border"
                style={{
                  borderColor: showSnapped ? '#10b981' : 'var(--ios-separator)',
                  backgroundColor: showSnapped ? 'rgba(16,185,129,0.12)' : 'var(--ios-fill)',
                  color: showSnapped ? '#10b981' : 'var(--ios-secondary)',
                }}
              >
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                Snapped ({snappedCoords.length})
              </button>
            </div>

            {rawPoints.length > 0 || filteredPoints.length > 0 || snappedCoords.length >= 2 ? (
              <TripMap
                debugOverlay={{
                  showRaw,
                  showFiltered,
                  showSnapped,
                  rawPoints,
                  filteredPoints,
                  snappedCoords,
                }}
                heightClass="h-60"
              />
            ) : (
              <div className="ios-card p-4 text-center text-[13px]" style={{ color: 'var(--ios-secondary)' }}>
                Belum ada titik GPS pada trip ini.
              </div>
            )}

            {/* Filter drop summary */}
            <div className="ios-card p-3.5 space-y-2">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2 rounded-xl" style={{ backgroundColor: 'var(--ios-fill)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--ios-secondary)' }}>Mentah</div>
                  <div className="font-display text-[17px] font-bold tabular-nums">{stats.totalRaw}</div>
                </div>
                <div className="p-2 rounded-xl" style={{ backgroundColor: 'var(--ios-fill)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--ios-secondary)' }}>Diterima</div>
                  <div className="font-display text-[17px] font-bold tabular-nums" style={{ color: 'var(--ios-blue)' }}>
                    {stats.accepted}
                  </div>
                </div>
                <div className="p-2 rounded-xl" style={{ backgroundColor: 'var(--ios-fill)' }}>
                  <div className="text-[11px]" style={{ color: 'var(--ios-secondary)' }}>Dibuang</div>
                  <div className="font-display text-[17px] font-bold tabular-nums" style={{ color: 'var(--ios-red)' }}>
                    {totalRejected}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-[11px]" style={{ color: 'var(--ios-secondary)' }}>
                <div>Acc &gt;{TRACKING_CONFIG.maxAccuracyMeters}m: <b>{stats.rejectedPoorAccuracy}</b></div>
                <div>Diam: <b>{stats.rejectedStationary}</b></div>
                <div>Outlier: <b>{stats.rejectedOutlier}</b></div>
              </div>

              {accuracySummary.avg !== null && (
                <div className="text-[11px] pt-1 ios-hairline-t flex justify-between" style={{ color: 'var(--ios-secondary)' }}>
                  <span>Rata-rata accuracy: <b>±{formatNumber(accuracySummary.avg, 1)} m</b></span>
                  <span>Maks: <b>±{formatNumber(accuracySummary.max ?? 0, 1)} m</b></span>
                </div>
              )}
            </div>

            {/* Export GPX / GeoJSON */}
            <div className="ios-card p-3.5 space-y-2">
              <div className="text-[13px] font-semibold">Ekspor Jalur untuk Pembandingan</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleExport('gpx')}
                  disabled={rawPoints.length === 0 && filteredPoints.length === 0 && snappedCoords.length < 2}
                  className="py-2.5 rounded-xl font-semibold text-[13px] flex items-center justify-center gap-1.5 btn-primary disabled:opacity-40"
                >
                  <Download size={14} /> Ekspor GPX
                </button>
                <button
                  type="button"
                  onClick={() => void handleExport('geojson')}
                  disabled={rawPoints.length === 0 && filteredPoints.length === 0 && snappedCoords.length < 2}
                  className="py-2.5 rounded-xl font-semibold text-[13px] flex items-center justify-center gap-1.5 active:opacity-80 disabled:opacity-40"
                  style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-label)' }}
                >
                  <Download size={14} /> Ekspor GeoJSON
                </button>
              </div>
              {exportMsg && (
                <p className="text-[11px] font-medium" style={{ color: 'var(--ios-green)' }}>
                  {exportMsg}
                </p>
              )}
            </div>

            {/* Per-point accuracy & status list */}
            {rawPoints.length > 0 && (
              <div className="ios-card p-3.5 space-y-2">
                <div className="text-[13px] font-semibold flex items-center justify-between">
                  <span>Accuracy Per Titik Mentah</span>
                  <span className="text-[11px] font-normal" style={{ color: 'var(--ios-secondary)' }}>
                    {Math.min(visibleRows, rawPoints.length)} / {rawPoints.length}
                  </span>
                </div>
                <div className="max-h-56 overflow-y-auto divide-y text-[11px] tabular-nums" style={{ borderColor: 'var(--ios-separator)' }}>
                  {rawPoints.slice(0, visibleRows).map((p, i) => {
                    const reason = rejectedLookup.get(p.timestamp);
                    return (
                      <div key={`${p.timestamp}-${i}`} className="py-1.5 flex items-center justify-between gap-2">
                        <span style={{ color: 'var(--ios-secondary)' }}>
                          #{i + 1} • {new Date(p.timestamp).toLocaleTimeString('id-ID')}
                        </span>
                        <span className="font-semibold">
                          ±{typeof p.accuracy === 'number' ? Math.round(p.accuracy) : '—'} m
                        </span>
                        <span
                          className="font-medium truncate max-w-[130px]"
                          style={{ color: reason ? 'var(--ios-red)' : 'var(--ios-green)' }}
                        >
                          {reason ? rejectionLabel(reason) : 'Lolos'}
                        </span>
                      </div>
                    );
                  })}
                </div>
                {visibleRows < rawPoints.length && (
                  <button
                    type="button"
                    onClick={() => setVisibleRows((v) => v + TRACKING_CONFIG.debugTablePageSize)}
                    className="w-full py-2 rounded-xl text-[12px] font-semibold"
                    style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-blue)' }}
                  >
                    Tampilkan {Math.min(TRACKING_CONFIG.debugTablePageSize, rawPoints.length - visibleRows)} titik berikutnya
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between px-0.5">
              <p className="text-[12px]" style={{ color: 'var(--ios-secondary)' }}>
                Tandai skenario setelah Anda menguji langsung di jalan.
              </p>
              <button
                type="button"
                onClick={resetChecklist}
                className="text-[11px] font-semibold px-2 py-1 rounded-lg flex items-center gap-1"
                style={{ backgroundColor: 'var(--ios-fill)', color: 'var(--ios-secondary)' }}
              >
                <RotateCcw size={11} /> Reset
              </button>
            </div>

            <div className="ios-card divide-y" style={{ borderColor: 'var(--ios-separator)' }}>
              {FIELD_TEST_ITEMS.map((item) => {
                const done = Boolean(checklist[item.id]);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => toggleChecklistItem(item.id)}
                    className="w-full p-3.5 text-left flex items-start gap-3 active:opacity-75"
                  >
                    {done ? (
                      <CheckCircle2
                        size={19}
                        className="shrink-0 mt-0.5"
                        style={{ color: 'var(--ios-green)' }}
                      />
                    ) : (
                      <Circle
                        size={19}
                        className="shrink-0 mt-0.5"
                        style={{ color: 'var(--ios-secondary)' }}
                      />
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <div className={`text-[14px] font-semibold ${done ? 'line-through opacity-65' : ''}`}>
                        {item.title}
                      </div>
                      <p className="text-[12px] leading-relaxed" style={{ color: 'var(--ios-secondary)' }}>
                        {item.hint}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </IosSheetDialog>
  );
}
