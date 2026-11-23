import { useEffect, useId, useState, type FormEvent } from 'react';
import { Fuel, RotateCcw } from 'lucide-react';
import { DEFAULT_FUEL_PRICES, FUEL_OPTIONS } from '../utils/fuelPrices';
import { IosSheetDialog } from './IosSheetDialog';

interface FuelPricesSheetProps {
  open: boolean;
  onClose: () => void;
  fuelPrices?: Record<string, number>;
  onSavePrices: (prices: Record<string, number>) => Promise<void>;
}

export function FuelPricesSheet({
  open,
  onClose,
  fuelPrices,
  onSavePrices,
}: FuelPricesSheetProps) {
  const formId = useId();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const next: Record<string, string> = {};
    for (const opt of FUEL_OPTIONS) {
      const val = fuelPrices?.[opt.value] ?? opt.defaultPrice;
      next[opt.value] = String(val);
    }
    setDrafts(next);
  }, [open, fuelPrices]);

  const handleResetDefaults = () => {
    const next: Record<string, string> = {};
    for (const [key, val] of Object.entries(DEFAULT_FUEL_PRICES)) {
      next[key] = String(val);
    }
    setDrafts(next);
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    try {
      const cleaned: Record<string, number> = {};
      for (const opt of FUEL_OPTIONS) {
        const parsed = parseFloat(drafts[opt.value] ?? '');
        cleaned[opt.value] =
          Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : opt.defaultPrice;
      }
      await onSavePrices(cleaned);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <IosSheetDialog
      open={open}
      onClose={onClose}
      title="Atur Harga Pasti BBM"
      rightAction={
        <button
          type="submit"
          form={formId}
          disabled={saving}
          className="text-[17px] font-semibold px-1 py-1 rounded-lg active:opacity-60 disabled:opacity-40"
          style={{ color: 'var(--ios-blue)' }}
        >
          Simpan
        </button>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        <p className="text-[13px] leading-relaxed px-0.5" style={{ color: 'var(--ios-secondary)' }}>
          Harga per liter di bawah ini otomatis terisi saat Anda memilih jenis BBM di form pengisian.
        </p>

        <div className="ios-card divide-y">
          {FUEL_OPTIONS.map((opt) => (
            <div
              key={opt.value}
              className="p-3.5 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span
                  aria-hidden="true"
                  className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                  style={{ backgroundColor: `${opt.accent}1a`, color: opt.accent }}
                >
                  <Fuel size={16} />
                </span>
                <div className="min-w-0">
                  <label
                    htmlFor={`${formId}-${opt.value}`}
                    className="block text-[14px] font-semibold truncate"
                  >
                    {opt.value}
                  </label>
                  <div className="text-[11px]" style={{ color: 'var(--ios-secondary)' }}>
                    {opt.brand} • {opt.spec}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0 w-32">
                <span className="text-[12px] font-medium" style={{ color: 'var(--ios-secondary)' }}>
                  Rp
                </span>
                <input
                  id={`${formId}-${opt.value}`}
                  type="number"
                  inputMode="numeric"
                  min={100}
                  step="1"
                  required
                  value={drafts[opt.value] ?? ''}
                  onChange={(e) =>
                    setDrafts((prev) => ({ ...prev, [opt.value]: e.target.value }))
                  }
                  className="ios-input tabular-nums text-right !py-1.5 !min-h-[38px]"
                />
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={handleResetDefaults}
          className="w-full py-2.5 rounded-xl font-semibold text-[13px] flex items-center justify-center gap-1.5 ios-card active:opacity-70"
          style={{ color: 'var(--ios-secondary)' }}
        >
          <RotateCcw size={14} />
          Kembalikan ke Harga Bawaan
        </button>
      </form>
    </IosSheetDialog>
  );
}
