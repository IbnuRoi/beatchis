import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { MapPin, Navigation, Settings2, Trash2 } from 'lucide-react';
import type { FuelLog, Vehicle } from '../types/models';
import { formatNumber, parseDecimalInput, sanitizeDecimalInput } from '../utils/calculations';
import { getFuelPrice } from '../utils/fuelPrices';
import { getCurrentPositionSample } from '../utils/locationProvider';
import { TRACKING_CONFIG } from '../tracking/config';
import { ConfirmActionDialog } from './ConfirmActionDialog';
import { FuelTypeSelect } from './FuelTypeSelect';
import { IosSheetDialog } from './IosSheetDialog';
import { ThemedDateTimeField } from './ThemedDateTimeField';

interface AddFuelSheetProps {
  open: boolean;
  onClose: () => void;
  vehicle: Vehicle | undefined;
  lastOdometer: number;
  tripsAddedKm?: number;
  activeTripInfo?: {
    distanceKm: number;
    lastCoords: { lat: number; lng: number } | null;
  } | null;
  fuelPrices?: Record<string, number>;
  editingLog?: FuelLog | null;
  onOpenFuelPrices?: () => void;
  onSave: (log: FuelLog) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}

function toLocalDateAndTime(iso?: string): { date: string; time: string } {
  const d = iso ? new Date(iso) : new Date();
  const offset = d.getTimezoneOffset();
  const local = new Date(d.getTime() - offset * 60_000).toISOString();
  return {
    date: local.slice(0, 10),
    time: local.slice(11, 16),
  };
}

export function AddFuelSheet({
  open,
  onClose,
  vehicle,
  lastOdometer,
  tripsAddedKm = 0,
  activeTripInfo = null,
  fuelPrices,
  editingLog,
  onOpenFuelPrices,
  onSave,
  onDelete,
}: AddFuelSheetProps) {
  const formId = useId();
  const initialDT = toLocalDateAndTime();
  const [datePart, setDatePart] = useState(initialDT.date);
  const [timePart, setTimePart] = useState(initialDT.time);
  const [odometer, setOdometer] = useState('');
  const [pricePerLiter, setPricePerLiter] = useState('');
  const [liters, setLiters] = useState('');
  const [totalCost, setTotalCost] = useState('');
  const [fuelType, setFuelType] = useState(vehicle?.fuelType ?? 'Pertamax (RON 92)');
  const [stationName, setStationName] = useState('');
  const [isFullTank, setIsFullTank] = useState(true);
  const [isMissedPrevious, setIsMissedPrevious] = useState(false);
  const [coords, setCoords] = useState<{ lat: number; lng: number; accuracy?: number } | null>(null);
  const [locLoading, setLocLoading] = useState(false);
  const [locWarning, setLocWarning] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const litersInputRef = useRef<HTMLInputElement>(null);
  const initializedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!open) {
      initializedKeyRef.current = null;
      return;
    }
    const initKey = `${editingLog?.id ?? 'new'}:${vehicle?.id ?? 'none'}`;
    if (initializedKeyRef.current === initKey) {
      return;
    }
    initializedKeyRef.current = initKey;

    litersInputRef.current?.setCustomValidity('');
    if (editingLog) {
      const dt = toLocalDateAndTime(editingLog.date);
      setDatePart(dt.date);
      setTimePart(dt.time);
      setOdometer(String(editingLog.odometer));
      setPricePerLiter(String(editingLog.pricePerLiter));
      setLiters(String(editingLog.liters));
      setTotalCost(String(editingLog.totalCost));
      setFuelType(editingLog.fuelType);
      setStationName(editingLog.stationName);
      setIsFullTank(editingLog.isFullTank);
      setIsMissedPrevious(editingLog.isMissedPrevious);
      setCoords(
        typeof editingLog.lat === 'number' && typeof editingLog.lng === 'number'
          ? { lat: editingLog.lat, lng: editingLog.lng }
          : null
      );
      setLocWarning(null);
      setNotes(editingLog.notes ?? '');
    } else {
      const dt = toLocalDateAndTime();
      const defaultFuel = vehicle?.fuelType ?? 'Pertamax (RON 92)';
      const fixedPrice = getFuelPrice(defaultFuel, fuelPrices);
      setDatePart(dt.date);
      setTimePart(dt.time);
      setOdometer(lastOdometer > 0 ? String(lastOdometer) : '');
      setPricePerLiter(String(fixedPrice));
      setLiters('');
      setTotalCost('');
      setFuelType(defaultFuel);
      setStationName('');
      setIsFullTank(true);
      setIsMissedPrevious(false);
      setCoords(activeTripInfo?.lastCoords ?? null);
      setLocWarning(null);
      setNotes('');
    }
  }, [open, editingLog, vehicle, lastOdometer, fuelPrices, activeTripInfo]);

  const applyNewPrice = (nextPrice: number) => {
    setPricePerLiter(String(nextPrice));
    const l = parseDecimalInput(liters);
    const t = parseDecimalInput(totalCost);
    if (Number.isFinite(l) && l > 0) {
      setTotalCost(String(Math.round(l * nextPrice)));
    } else if (Number.isFinite(t) && t > 0) {
      litersInputRef.current?.setCustomValidity('');
      setLiters((t / nextPrice).toFixed(2));
    }
  };

  // Refresh auto-filled price if user updates fixed fuel prices while adding a new log
  useEffect(() => {
    if (!open || editingLog) return;
    applyNewPrice(getFuelPrice(fuelType, fuelPrices));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fuelPrices]);

  const handleFuelTypeChange = (nextFuelType: string) => {
    setFuelType(nextFuelType);
    applyNewPrice(getFuelPrice(nextFuelType, fuelPrices));
  };

  const handleLitersChange = (val: string) => {
    const sanitized = sanitizeDecimalInput(val, 2);
    litersInputRef.current?.setCustomValidity('');
    setLiters(sanitized);
    const l = parseDecimalInput(sanitized);
    const p = parseDecimalInput(pricePerLiter);
    if (Number.isFinite(l) && Number.isFinite(p) && l > 0 && p > 0) {
      setTotalCost(String(Math.round(l * p)));
    }
  };

  const handleTotalChange = (val: string) => {
    setTotalCost(val);
    const t = parseDecimalInput(val);
    const p = parseDecimalInput(pricePerLiter);
    if (Number.isFinite(t) && Number.isFinite(p) && t > 0 && p > 0) {
      litersInputRef.current?.setCustomValidity('');
      setLiters((t / p).toFixed(2));
    }
  };

  const handlePriceChange = (val: string) => {
    setPricePerLiter(val);
    const p = parseDecimalInput(val);
    const l = parseDecimalInput(liters);
    const t = parseDecimalInput(totalCost);
    if (Number.isFinite(p) && p > 0) {
      if (Number.isFinite(l) && l > 0) {
        setTotalCost(String(Math.round(l * p)));
      } else if (Number.isFinite(t) && t > 0) {
        litersInputRef.current?.setCustomValidity('');
        setLiters((t / p).toFixed(2));
      }
    }
  };

  const handleDetectLocation = () => {
    setLocLoading(true);
    setLocWarning(null);
    void getCurrentPositionSample(TRACKING_CONFIG.positionTimeoutMs).then((sample) => {
      if (sample) {
        const roundedAcc = Math.round(sample.accuracy);
        if (sample.accuracy > 50) {
          setLocWarning(
            `Sinyal GPS kurang akurat (±${roundedAcc} m). Coba ulangi di area terbuka agar titik SPBU tidak melenceng.`
          );
        } else {
          setCoords({
            lat: Number(sample.latitude.toFixed(6)),
            lng: Number(sample.longitude.toFixed(6)),
            accuracy: roundedAcc,
          });
          if (!stationName) {
            setStationName('SPBU Terdekat (GPS)');
          }
        }
      } else {
        setLocWarning('Gagal mendapatkan lokasi GPS. Pastikan izin Lokasi Tepat aktif.');
      }
      setLocLoading(false);
    });
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const parsedLiters = parseDecimalInput(liters);
    if (litersInputRef.current) {
      litersInputRef.current.setCustomValidity(
        Number.isNaN(parsedLiters) || parsedLiters < 0.1 ? 'Isi jumlah liter minimal 0,1 L.' : ''
      );
    }
    if (!form.checkValidity()) {
      const firstInvalid = form.querySelector(':invalid') as HTMLElement | null;
      firstInvalid?.focus();
      form.reportValidity();
      return;
    }
    if (!vehicle || !Number.isFinite(parsedLiters)) return;

    setSubmitting(true);
    try {
      const now = new Date().toISOString();
      const combined = new Date(`${datePart}T${timePart || '00:00'}`);
      const record: FuelLog = {
        id: editingLog?.id ?? `fuel-${Date.now()}`,
        vehicleId: vehicle.id,
        date: Number.isNaN(combined.getTime()) ? now : combined.toISOString(),
        odometer: Number(odometer),
        liters: Number(parsedLiters.toFixed(2)),
        pricePerLiter: Number(pricePerLiter),
        totalCost: Number(totalCost),
        fuelType,
        stationName: stationName.trim() || 'SPBU',
        isFullTank,
        isMissedPrevious,
        lat: coords?.lat,
        lng: coords?.lng,
        notes: notes.trim() || undefined,
        createdAt: editingLog?.createdAt ?? now,
        updatedAt: now,
      };
      await onSave(record);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <IosSheetDialog
      open={open}
      onClose={onClose}
      title={editingLog ? 'Edit Pengisian BBM' : 'Catat Isi BBM'}
      rightAction={
        <button
          type="submit"
          form={formId}
          disabled={submitting}
          className="text-[17px] font-semibold px-1 py-1 rounded-lg active:opacity-60 disabled:opacity-40"
          style={{ color: 'var(--ios-blue)' }}
        >
          Simpan
        </button>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        {!editingLog && activeTripInfo && (
          <div
            role="status"
            className="ios-card p-3 flex items-start gap-2.5 text-[12px] leading-relaxed"
            style={{ borderColor: 'var(--ios-blue)' }}
          >
            <Navigation
              size={15}
              className="shrink-0 mt-0.5"
              style={{ color: 'var(--ios-blue)' }}
            />
            <div style={{ color: 'var(--ios-secondary)' }}>
              <strong style={{ color: 'var(--ios-label)' }}>Trip GPS sedang berjalan</strong>{' '}
              ({formatNumber(activeTripInfo.distanceKm, 2)} km). Saat disimpan, segmen sebelum isi BBM otomatis tersimpan dan posisi SPBU ini langsung menjadi <strong>titik awal lanjutan trip</strong> tanpa mengakhiri perjalanan.
            </div>
          </div>
        )}

        {/* 1. Tanggal & Waktu -> Jenis BBM -> Lokasi SPBU */}
        <div className="ios-card p-3.5 space-y-3">
          <ThemedDateTimeField
            dateValue={datePart}
            timeValue={timePart}
            onChangeDate={setDatePart}
            onChangeTime={setTimePart}
            showTime
          />

          <div>
            <label htmlFor={`${formId}-fuelType`} className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--ios-secondary)' }}>
              Jenis BBM
            </label>
            <FuelTypeSelect
              id={`${formId}-fuelType`}
              value={fuelType}
              onChange={handleFuelTypeChange}
            />
          </div>

          <div>
            <label htmlFor={`${formId}-station`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
              Nama SPBU & Lokasi GPS
            </label>
            <div className="flex gap-2">
              <input
                id={`${formId}-station`}
                name="stationName"
                type="text"
                value={stationName}
                onChange={(e) => setStationName(e.target.value)}
                className="ios-input"
                placeholder="Contoh: Shell Antasari"
              />
              <button
                type="button"
                onClick={handleDetectLocation}
                disabled={locLoading}
                className="px-3 rounded-xl shrink-0 flex items-center gap-1.5 text-[13px] font-medium active:opacity-70"
                style={{
                  backgroundColor: 'var(--ios-fill)',
                  color: coords ? 'var(--ios-green)' : 'var(--ios-blue)',
                }}
              >
                <MapPin size={16} />
                {locLoading ? '...' : coords ? 'Terkunci' : 'GPS'}
              </button>
            </div>
            {coords && (
              <p className="text-[11px] mt-1 tabular-nums" style={{ color: 'var(--ios-secondary)' }}>
                Koordinat: {coords.lat}, {coords.lng}
                {typeof coords.accuracy === 'number' ? ` (±${coords.accuracy} m)` : ''}
              </p>
            )}
            {locWarning && (
              <p className="text-[11px] mt-1" style={{ color: 'var(--ios-orange)' }}>
                {locWarning}
              </p>
            )}
          </div>
        </div>

        {/* 2. Odometer */}
        <div className="ios-card p-3.5 space-y-1.5">
          <label htmlFor={`${formId}-odo`} className="block text-[13px] font-medium" style={{ color: 'var(--ios-secondary)' }}>
            Odometer (km) * {lastOdometer > 0 ? `(Saat ini: ${lastOdometer.toLocaleString('id-ID')} km)` : ''}
          </label>
          <input
            id={`${formId}-odo`}
            name="odometer"
            type="number"
            inputMode="numeric"
            min={0}
            step="1"
            required
            value={odometer}
            onChange={(e) => setOdometer(e.target.value)}
            data-error={`${formId}-odo-err`}
            className="ios-input tabular-nums"
            placeholder="Contoh: 16240"
          />
          {!editingLog && tripsAddedKm > 0 && (
            <p className="text-[11px]" style={{ color: 'var(--ios-green)' }}>
              Otomatis bertambah +{tripsAddedKm.toLocaleString('id-ID')} km dari trip GPS terbaru.
            </p>
          )}
          <div id={`${formId}-odo-err`} className="error-msg">
            <span role="img" aria-label="Error">⚠️</span> Masukkan angka odometer yang valid (minimal 0).
          </div>
        </div>

        {/* 3. Harga / Liter (otomatis terisi), Liter & Total Bayar */}
        <div className="ios-card p-3.5 space-y-3">
          <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between gap-1 mb-1">
                <label htmlFor={`${formId}-price`} className="block text-[13px] font-medium truncate" style={{ color: 'var(--ios-secondary)' }}>
                  Harga / L (Rp) *
                </label>
                {onOpenFuelPrices && (
                  <button
                    type="button"
                    onClick={onOpenFuelPrices}
                    className="text-[11px] font-semibold inline-flex items-center gap-0.5 shrink-0"
                    style={{ color: 'var(--ios-blue)' }}
                  >
                    <Settings2 size={11} />
                    Atur
                  </button>
                )}
              </div>
              <input
                id={`${formId}-price`}
                name="pricePerLiter"
                type="number"
                inputMode="numeric"
                min={100}
                step="any"
                required
                value={pricePerLiter}
                onChange={(e) => handlePriceChange(e.target.value)}
                data-error={`${formId}-price-err`}
                className="ios-input tabular-nums"
                placeholder="12950"
              />
              <div id={`${formId}-price-err`} className="error-msg">
                <span role="img" aria-label="Error">⚠️</span> Isi harga per liter.
              </div>
            </div>

            <div>
              <label htmlFor={`${formId}-liters`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                Jumlah (Liter) *
              </label>
              <input
                ref={litersInputRef}
                id={`${formId}-liters`}
                name="liters"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                required
                value={liters}
                onChange={(e) => handleLitersChange(e.target.value)}
                data-error={`${formId}-liters-err`}
                className="ios-input tabular-nums"
                placeholder="20,00"
              />
              <div id={`${formId}-liters-err`} className="error-msg">
                <span role="img" aria-label="Error">⚠️</span> Isi jumlah liter minimal 0,1 L.
              </div>
            </div>
          </div>

          <div>
            <label htmlFor={`${formId}-total`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
              Total Bayar (Rp) *
            </label>
            <input
              id={`${formId}-total`}
              name="totalCost"
              type="number"
              inputMode="numeric"
              min={1000}
              step="any"
              required
              value={totalCost}
              onChange={(e) => handleTotalChange(e.target.value)}
              data-error={`${formId}-total-err`}
              className="ios-input tabular-nums font-semibold"
              placeholder="259000"
            />
            <div id={`${formId}-total-err`} className="error-msg">
              <span role="img" aria-label="Error">⚠️</span> Isi total pembayaran BBM.
            </div>
          </div>

          {/* Quick nominal chips */}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {[50000, 100000, 150000, 200000, 300000, 400000].map((nom) => (
              <button
                key={nom}
                type="button"
                onClick={() => handleTotalChange(String(nom))}
                className="px-2.5 py-1 rounded-full text-[12px] font-medium tabular-nums active:opacity-70"
                style={{
                  backgroundColor: 'var(--ios-fill)',
                  color: 'var(--ios-blue)',
                }}
              >
                Rp {(nom / 1000).toLocaleString('id-ID')}rb
              </button>
            ))}
          </div>
        </div>

        {/* 4. Options */}
        <div className="ios-card divide-y">
          <label className="flex items-center justify-between p-3.5 cursor-pointer">
            <div>
              <div className="text-[15px] font-medium">Isi Penuh (Full Tank)</div>
              <div className="text-[12px]" style={{ color: 'var(--ios-secondary)' }}>
                Diperlukan untuk menghitung konsumsi km/L akurat
              </div>
            </div>
            <input
              type="checkbox"
              checked={isFullTank}
              onChange={(e) => setIsFullTank(e.target.checked)}
              className="w-5 h-5"
            />
          </label>

          <label className="flex items-center justify-between p-3.5 cursor-pointer">
            <div>
              <div className="text-[15px] font-medium">Lupa Catat Pengisian Sebelumnya</div>
              <div className="text-[12px]" style={{ color: 'var(--ios-secondary)' }}>
                Reset perhitungan interval agar rata-rata km/L tetap valid
              </div>
            </div>
            <input
              type="checkbox"
              checked={isMissedPrevious}
              onChange={(e) => setIsMissedPrevious(e.target.checked)}
              className="w-5 h-5"
            />
          </label>
        </div>

        {/* 5. Catatan */}
        <div className="ios-card p-3.5 space-y-3">
          <div>
            <label htmlFor={`${formId}-notes`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
              Catatan
            </label>
            <textarea
              id={`${formId}-notes`}
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="ios-textarea"
              placeholder="Contoh: Rute tol lancar, AC penuh"
            />
          </div>
        </div>

        {editingLog && onDelete && (
          <button
            type="button"
            onClick={() => setConfirmDeleteOpen(true)}
            className="w-full py-3 rounded-xl font-semibold text-[15px] flex items-center justify-center gap-2 ios-card active:opacity-70"
            style={{ color: 'var(--ios-red)' }}
          >
            <Trash2 size={17} />
            Hapus Catatan BBM
          </button>
        )}
      </form>

      {editingLog && onDelete && (
        <ConfirmActionDialog
          open={confirmDeleteOpen}
          onClose={() => setConfirmDeleteOpen(false)}
          title="Hapus Catatan BBM?"
          description={
            <>
              Catatan pengisian <strong>{editingLog.stationName || editingLog.fuelType}</strong> ({editingLog.liters} L) akan dihapus permanen.
            </>
          }
          confirmLabel="Ya, Hapus BBM"
          onConfirm={async () => {
            await onDelete(editingLog.id);
            onClose();
          }}
        />
      )}
    </IosSheetDialog>
  );
}
