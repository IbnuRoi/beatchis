import { useId, useMemo, useState, type FormEvent } from 'react';
import {
  ChevronLeft,
  Clock,
  DollarSign,
  Gauge,
  Maximize2,
  Minimize2,
  Pencil,
  Route,
  Share2,
  SlidersHorizontal,
  Tag,
  Trash2,
} from 'lucide-react';
import type { FuelLog, TripCategory, TripRecord, VehicleType } from '../types/models';
import {
  buildColoredRouteSegments,
  decodePolyline,
  estimateTripFuelAndCost,
  formatDateShort,
  formatDurationHuman,
  formatIDR,
  formatNumber,
  formatTimeShort,
  parseDecimalInput,
  sanitizeDecimalInput,
} from '../utils/calculations';
import { formatCoordFallback } from '../utils/geocoding';
import { useEdgeSwipeBack } from '../utils/edgeSwipeBack';
import type { TrackLayerMode } from '../utils/roadRouting';
import { ConfirmActionDialog } from './ConfirmActionDialog';
import { IosSheetDialog } from './IosSheetDialog';
import { TripDebugSheet } from './TripDebugSheet';
import { TripMap } from './TripMap';
import { TripTelemetryCharts } from './TripTelemetryCharts';

interface TripDetailViewProps {
  trip: TripRecord;
  fuelStations: FuelLog[];
  avgKmPerLiter: number | null;
  lastPricePerLiter: number | null;
  vehicleType?: VehicleType;
  onBack: () => void;
  onUpdateTrip: (trip: TripRecord) => Promise<void>;
  onDeleteTrip: (id: string) => Promise<void>;
}

const CATEGORIES: TripCategory[] = ['Pribadi', 'Kerja', 'Touring', 'Keluarga'];

export function TripDetailView({
  trip,
  fuelStations,
  avgKmPerLiter,
  lastPricePerLiter,
  vehicleType,
  onBack,
  onUpdateTrip,
  onDeleteTrip,
}: TripDetailViewProps) {
  useEdgeSwipeBack(onBack);
  const editFormId = useId();
  const [mapExpanded, setMapExpanded] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [layerMode, setLayerMode] = useState<TrackLayerMode>(() =>
    trip.snappedToRoad === false && !trip.snappedPolyline ? 'filtered' : 'snapped'
  );

  const [editTitle, setEditTitle] = useState(trip.title);
  const [editCategory, setEditCategory] = useState<TripCategory>(trip.category);
  const [editDistance, setEditDistance] = useState(String(trip.distanceKm));
  const [editStartAddress, setEditStartAddress] = useState(
    trip.startAddress ?? formatCoordFallback(trip.startLat, trip.startLng)
  );
  const [editEndAddress, setEditEndAddress] = useState(
    trip.endAddress ?? formatCoordFallback(trip.endLat, trip.endLng)
  );
  const [editNotes, setEditNotes] = useState(trip.notes ?? '');
  const [saving, setSaving] = useState(false);

  const snappedCoords = useMemo(
    () => decodePolyline(trip.snappedPolyline ?? trip.encodedPolyline),
    [trip.snappedPolyline, trip.encodedPolyline]
  );

  const filteredCoords = useMemo(
    () => decodePolyline(trip.filteredPolyline ?? trip.encodedPolyline),
    [trip.filteredPolyline, trip.encodedPolyline]
  );

  const rawCoords = useMemo(
    () => decodePolyline(trip.rawPolyline ?? trip.filteredPolyline ?? trip.encodedPolyline),
    [trip.rawPolyline, trip.filteredPolyline, trip.encodedPolyline]
  );

  const activePolylineCoords = useMemo(() => {
    if (layerMode === 'raw') return rawCoords;
    if (layerMode === 'filtered') return filteredCoords;
    // Snapped utama; jatuh bersih ke filtered jika gagal snap/offroad
    return trip.snappedToRoad !== false && snappedCoords.length >= 2
      ? snappedCoords
      : filteredCoords;
  }, [layerMode, rawCoords, filteredCoords, snappedCoords, trip.snappedToRoad]);

  const coloredSegments = useMemo(
    () =>
      layerMode === 'snapped' || layerMode === 'filtered'
        ? buildColoredRouteSegments(activePolylineCoords, trip.telemetry)
        : undefined,
    [layerMode, activePolylineCoords, trip.telemetry]
  );

  // Only show fuel station markers logged during this specific trip window (+- 5 min)
  const tripFuelStations = useMemo(() => {
    const startMs = new Date(trip.startedAt).getTime() - 5 * 60_000;
    const endMs = new Date(trip.endedAt).getTime() + 5 * 60_000;
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return [];
    return fuelStations.filter((st) => {
      if (typeof st.lat !== 'number' || typeof st.lng !== 'number') return false;
      const t = new Date(st.date).getTime();
      return Number.isFinite(t) && t >= startMs && t <= endMs;
    });
  }, [fuelStations, trip.startedAt, trip.endedAt]);

  const openEdit = () => {
    setEditTitle(trip.title);
    setEditCategory(trip.category);
    setEditDistance(String(trip.distanceKm));
    setEditStartAddress(
      trip.startAddress ?? formatCoordFallback(trip.startLat, trip.startLng)
    );
    setEditEndAddress(
      trip.endAddress ?? formatCoordFallback(trip.endLat, trip.endLng)
    );
    setEditNotes(trip.notes ?? '');
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    try {
      const parsedDist = parseDecimalInput(editDistance);
      const dist =
        Number.isFinite(parsedDist) && parsedDist >= 0
          ? Number(parsedDist.toFixed(2))
          : trip.distanceKm;
      const { estimatedFuelLiters, estimatedCost } = estimateTripFuelAndCost({
        distanceKm: dist,
        avgKmPerLiter,
        lastPricePerLiter,
        vehicleType,
      });
      const avgSpeedKmh =
        trip.durationSec > 0
          ? Number(((dist / trip.durationSec) * 3600).toFixed(1))
          : trip.avgSpeedKmh;

      await onUpdateTrip({
        ...trip,
        title: editTitle.trim() || trip.title,
        category: editCategory,
        distanceKm: dist,
        avgSpeedKmh,
        estimatedFuelLiters,
        estimatedCost,
        startAddress: editStartAddress.trim() || undefined,
        endAddress: editEndAddress.trim() || undefined,
        notes: editNotes.trim() || undefined,
        updatedAt: new Date().toISOString(),
      });
      setEditOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleShare = async () => {
    const startLabel =
      trip.startAddress ?? formatCoordFallback(trip.startLat, trip.startLng);
    const endLabel =
      trip.endAddress ?? formatCoordFallback(trip.endLat, trip.endLng);
    const summary = `${trip.title} (${trip.category})\nJarak: ${formatNumber(trip.distanceKm, 1)} km • Durasi: ${formatDurationHuman(trip.durationSec)}\nOngkos BBM: ${formatIDR(trip.estimatedCost)}\nRute: ${startLabel} → ${endLabel}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: trip.title, text: summary });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(summary);
        setShareMsg('Ringkasan trip disalin ke clipboard.');
        window.setTimeout(() => setShareMsg(null), 2500);
      }
    } catch {
      // User cancelled share
    }
  };

  const startLabel =
    trip.startAddress ?? formatCoordFallback(trip.startLat, trip.startLng);
  const endLabel =
    trip.endAddress ?? formatCoordFallback(trip.endLat, trip.endLng);

  return (
    <div className="space-y-4">
      {/* Top Bar matching reference */}
      <header className="flex items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={onBack}
          aria-label="Kembali ke daftar trip"
          className="w-10 h-10 rounded-full ios-card flex items-center justify-center shrink-0 active:opacity-70"
        >
          <ChevronLeft size={20} />
        </button>

        <span className="font-display text-[17px] font-bold truncate min-w-0">Trip Log</span>

        <div className="ios-card rounded-full px-1.5 py-1 flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setDebugOpen(true)}
            aria-label="Debug GPS dan ekspor GPX/GeoJSON"
            className="w-8 h-8 rounded-full flex items-center justify-center active:opacity-70"
            style={{ color: 'var(--ios-blue)' }}
          >
            <SlidersHorizontal size={16} />
          </button>
          <button
            type="button"
            onClick={openEdit}
            aria-label="Edit trip"
            className="w-8 h-8 rounded-full flex items-center justify-center active:opacity-70"
            style={{ color: 'var(--ios-blue)' }}
          >
            <Pencil size={16} />
          </button>
          <button
            type="button"
            onClick={() => setConfirmDeleteOpen(true)}
            aria-label="Hapus trip"
            className="w-8 h-8 rounded-full flex items-center justify-center active:opacity-70"
            style={{ color: 'var(--ios-red)' }}
          >
            <Trash2 size={16} />
          </button>
          <button
            type="button"
            onClick={() => void handleShare()}
            aria-label="Bagikan ringkasan trip"
            className="w-8 h-8 rounded-full flex items-center justify-center active:opacity-70"
            style={{ color: 'var(--ios-blue)' }}
          >
            <Share2 size={16} />
          </button>
        </div>
      </header>

      {shareMsg && (
        <div
          role="status"
          className="ios-card p-2.5 text-center text-[12px] font-medium"
          style={{ color: 'var(--ios-blue)' }}
        >
          {shareMsg}
        </div>
      )}

      {/* Toggle Layer Raw / Filtered / Snapped */}
      <div className="flex items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Pilih lapisan jalur peta"
          className="inline-flex rounded-full p-1 gap-1"
          style={{ backgroundColor: 'var(--ios-fill)' }}
        >
          {(
            [
              { id: 'snapped', label: 'Snapped' },
              { id: 'filtered', label: 'Filtered' },
              { id: 'raw', label: 'Raw' },
            ] as const
          ).map((opt) => {
            const active = layerMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setLayerMode(opt.id)}
                className={`px-3 py-1 rounded-full text-[12px] font-semibold transition-colors ${
                  active ? 'btn-primary' : ''
                }`}
                style={active ? undefined : { color: 'var(--ios-secondary)' }}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <span
          className="text-[11px] font-medium truncate"
          style={{
            color:
              layerMode === 'snapped' && trip.snappedToRoad === false
                ? 'var(--ios-orange)'
                : 'var(--ios-secondary)',
          }}
        >
          {layerMode === 'raw'
            ? 'Titik mentah GPS'
            : layerMode === 'filtered'
            ? 'Terfilter Kalman'
            : trip.snappedToRoad === false
            ? 'Fallback Terfilter (Offroad/Offline)'
            : 'Snap Jalan Raya'}
        </span>
      </div>

      {/* Map Hero Card */}
      <div className="relative">
        <TripMap
          polylineCoords={activePolylineCoords}
          coloredSegments={coloredSegments}
          routeColor={
            layerMode === 'raw'
              ? '#ef4444'
              : layerMode === 'filtered'
              ? '#3b82f6'
              : undefined
          }
          fuelStations={tripFuelStations}
          heightClass={mapExpanded ? 'h-96' : 'h-56'}
        />
        <button
          type="button"
          onClick={() => setMapExpanded((v) => !v)}
          aria-label={mapExpanded ? 'Perkecil peta' : 'Perbesar peta'}
          className="absolute bottom-3 right-3 z-10 w-9 h-9 rounded-full ios-glass flex items-center justify-center shadow-md active:scale-95"
          style={{
            border: '1px solid var(--nav-border)',
            color: 'var(--ios-label)',
          }}
        >
          {mapExpanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
      </div>

      {/* Trip Title */}
      <h1 className="text-[24px] font-bold tracking-tight px-0.5">
        {trip.title}
      </h1>

      {/* 2x3 Bento Metric Grid (3 cols on sm+ tablet/desktop) */}
      <section aria-label="Detail Metrik Trip" className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="ios-card p-3.5 space-y-1.5 min-w-0">
          <div className="flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--ios-secondary)' }}>
            <DollarSign size={14} className="shrink-0" style={{ color: 'var(--ios-green)' }} />
            <span className="truncate">Ongkos BBM</span>
          </div>
          <div className="font-display text-[17px] sm:text-[19px] font-bold tabular-nums truncate">
            {formatIDR(trip.estimatedCost)}
          </div>
        </div>

        <div className="ios-card p-3.5 space-y-1.5 min-w-0">
          <div className="flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--ios-secondary)' }}>
            <Route size={14} className="shrink-0" style={{ color: 'var(--ios-blue)' }} />
            <span className="truncate">Jarak</span>
          </div>
          <div className="font-display text-[17px] sm:text-[19px] font-bold tabular-nums truncate">
            {formatNumber(trip.distanceKm, 1)} km
          </div>
        </div>

        <div className="ios-card p-3.5 space-y-1.5 min-w-0">
          <div className="flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--ios-secondary)' }}>
            <Tag size={14} className="shrink-0" style={{ color: 'var(--ios-indigo)' }} />
            <span className="truncate">Kategori</span>
          </div>
          <div className="font-display text-[17px] sm:text-[19px] font-bold truncate">
            {trip.category}
          </div>
        </div>

        <div className="ios-card p-3.5 space-y-1.5 min-w-0">
          <div className="flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--ios-secondary)' }}>
            <Clock size={14} className="shrink-0" style={{ color: 'var(--ios-orange)' }} />
            <span className="truncate">Durasi</span>
          </div>
          <div className="font-display text-[17px] sm:text-[19px] font-bold tabular-nums truncate">
            {formatDurationHuman(trip.durationSec)}
          </div>
        </div>

        <div className="ios-card p-3.5 space-y-1.5 min-w-0">
          <div className="flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--ios-secondary)' }}>
            <Gauge size={14} className="shrink-0" style={{ color: 'var(--ios-teal)' }} />
            <span className="truncate">Kec. Rata-rata</span>
          </div>
          <div className="font-display text-[17px] sm:text-[19px] font-bold tabular-nums truncate">
            {Math.round(trip.avgSpeedKmh)} km/j
          </div>
        </div>

        <div className="ios-card p-3.5 space-y-1.5 min-w-0">
          <div className="flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--ios-secondary)' }}>
            <Gauge size={14} className="shrink-0" style={{ color: 'var(--ios-red)' }} />
            <span className="truncate">Kec. Maks</span>
          </div>
          <div className="font-display text-[17px] sm:text-[19px] font-bold tabular-nums truncate">
            {Math.round(trip.maxSpeedKmh)} km/j
          </div>
        </div>
      </section>

      {/* Start -> End Route Timeline Card */}
      <section className="ios-card p-4">
        <div className="flex items-stretch gap-3">
          <div className="flex flex-col items-center pt-1 pb-1">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: 'var(--ios-green)' }}
            />
            <span
              className="w-0.5 flex-1 my-1 rounded-full"
              style={{ backgroundColor: 'var(--ios-separator)' }}
            />
            <span
              className="w-2.5 h-2.5 rounded-full border-2 shrink-0"
              style={{ borderColor: 'var(--ios-red)' }}
            />
          </div>

          <div className="flex-1 min-w-0 space-y-3.5">
            <div>
              <div className="text-[14px] font-semibold leading-snug">
                {startLabel}
              </div>
              <div className="text-[12px] tabular-nums mt-0.5" style={{ color: 'var(--ios-secondary)' }}>
                {formatDateShort(trip.startedAt)} pukul {formatTimeShort(trip.startedAt)}
              </div>
            </div>

            <div>
              <div className="text-[14px] font-semibold leading-snug">
                {endLabel}
              </div>
              <div className="text-[12px] tabular-nums mt-0.5" style={{ color: 'var(--ios-secondary)' }}>
                {formatDateShort(trip.endedAt)} pukul {formatTimeShort(trip.endedAt)}
              </div>
            </div>
          </div>
        </div>
      </section>

      {trip.notes && (
        <section className="ios-card p-3.5">
          <div className="text-[12px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
            Catatan
          </div>
          <p className="text-[14px]">{trip.notes}</p>
        </section>
      )}

      {/* Speed Profile & 3 Telemetry Charts (Speed, Speed over time, Altitude) */}
      <TripTelemetryCharts telemetry={trip.telemetry} />

      {/* Edit Trip Modal */}
      <IosSheetDialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit Detail Trip"
        rightAction={
          <button
            type="submit"
            form={editFormId}
            disabled={saving}
            className="text-[17px] font-semibold px-1 py-1 rounded-lg active:opacity-60 disabled:opacity-40"
            style={{ color: 'var(--ios-blue)' }}
          >
            Simpan
          </button>
        }
      >
        <form id={editFormId} onSubmit={handleSaveEdit} className="space-y-4">
          <div className="ios-card p-3.5 space-y-3">
            <div>
              <label htmlFor={`${editFormId}-title`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                Nama Trip
              </label>
              <input
                id={`${editFormId}-title`}
                type="text"
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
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
                    onClick={() => setEditCategory(cat)}
                    className={`px-3 py-1.5 rounded-full text-[13px] font-medium transition-colors ${
                      editCategory === cat ? 'btn-primary' : ''
                    }`}
                    style={
                      editCategory === cat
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

            <div>
              <label htmlFor={`${editFormId}-dist`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                Jarak (km)
              </label>
              <input
                id={`${editFormId}-dist`}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                required
                value={editDistance}
                onChange={(e) => setEditDistance(sanitizeDecimalInput(e.target.value, 2))}
                className="ios-input tabular-nums"
              />
            </div>

            <div>
              <label htmlFor={`${editFormId}-start`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                Lokasi Berangkat
              </label>
              <input
                id={`${editFormId}-start`}
                type="text"
                value={editStartAddress}
                onChange={(e) => setEditStartAddress(e.target.value)}
                className="ios-input"
              />
            </div>

            <div>
              <label htmlFor={`${editFormId}-end`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                Lokasi Tujuan
              </label>
              <input
                id={`${editFormId}-end`}
                type="text"
                value={editEndAddress}
                onChange={(e) => setEditEndAddress(e.target.value)}
                className="ios-input"
              />
            </div>

            <div>
              <label htmlFor={`${editFormId}-notes`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                Catatan
              </label>
              <textarea
                id={`${editFormId}-notes`}
                rows={2}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="ios-textarea"
              />
            </div>
          </div>
        </form>
      </IosSheetDialog>

      <TripDebugSheet
        open={debugOpen}
        onClose={() => setDebugOpen(false)}
        title={trip.title}
        startedAtIso={trip.startedAt}
        distanceKm={trip.distanceKm}
        rawPoints={
          trip.rawPoints ??
          rawCoords.map(([lat, lng], idx) => ({
            lat,
            lng,
            timestamp: new Date(trip.startedAt).getTime() + idx * 2000,
          }))
        }
        filteredPoints={
          trip.filteredPoints ??
          filteredCoords.map(([lat, lng], idx) => ({
            lat,
            lng,
            timestamp: new Date(trip.startedAt).getTime() + idx * 2000,
          }))
        }
        snappedCoords={trip.snappedToRoad !== false ? snappedCoords : []}
        savedFilterStats={trip.filterStats}
      />

      <ConfirmActionDialog
        open={confirmDeleteOpen}
        onClose={() => setConfirmDeleteOpen(false)}
        title="Hapus Trip GPS?"
        description={
          <>
            Trip <strong>{trip.title}</strong> ({formatNumber(trip.distanceKm, 2)} km) akan dihapus permanen dari perangkat dan Cloudflare D1.
          </>
        }
        confirmLabel="Ya, Hapus Trip"
        onConfirm={async () => {
          await onDeleteTrip(trip.id);
          onBack();
        }}
      />
    </div>
  );
}
