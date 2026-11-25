import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import type { Vehicle, VehicleType } from '../types/models';
import { parseDecimalInput, sanitizeDecimalInput } from '../utils/calculations';
import { ConfirmActionDialog } from './ConfirmActionDialog';
import { IosSheetDialog } from './IosSheetDialog';

interface VehicleSheetProps {
  open: boolean;
  onClose: () => void;
  editingVehicle?: Vehicle | null;
  canDelete: boolean;
  onSave: (vehicle: Vehicle) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}

export function VehicleSheet({
  open,
  onClose,
  editingVehicle,
  canDelete,
  onSave,
  onDelete,
}: VehicleSheetProps) {
  const formId = useId();
  const [name, setName] = useState('');
  const [brandModel, setBrandModel] = useState('');
  const [plateNumber, setPlateNumber] = useState('');
  const [type, setType] = useState<VehicleType>('car');
  const [fuelType, setFuelType] = useState('Pertamax (RON 92)');
  const [tankCapacity, setTankCapacity] = useState('40');
  const [initialOdometer, setInitialOdometer] = useState('0');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const tankInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    tankInputRef.current?.setCustomValidity('');
    if (editingVehicle) {
      setName(editingVehicle.name);
      setBrandModel(editingVehicle.brandModel);
      setPlateNumber(editingVehicle.plateNumber);
      setType(editingVehicle.type);
      setFuelType(editingVehicle.fuelType);
      setTankCapacity(String(editingVehicle.tankCapacity));
      setInitialOdometer(String(editingVehicle.initialOdometer));
    } else {
      setName('');
      setBrandModel('');
      setPlateNumber('');
      setType('car');
      setFuelType('Pertamax (RON 92)');
      setTankCapacity('40');
      setInitialOdometer('0');
    }
  }, [open, editingVehicle]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const parsedTank = parseDecimalInput(tankCapacity);
    if (tankInputRef.current) {
      tankInputRef.current.setCustomValidity(
        Number.isNaN(parsedTank) || parsedTank < 1 ? 'Kapasitas tangki minimal 1 liter.' : ''
      );
    }
    if (!form.checkValidity()) {
      const firstInvalid = form.querySelector(':invalid') as HTMLElement | null;
      firstInvalid?.focus();
      form.reportValidity();
      return;
    }

    const now = new Date().toISOString();
    await onSave({
      id: editingVehicle?.id ?? `veh-${Date.now()}`,
      name: name.trim(),
      brandModel: brandModel.trim() || name.trim(),
      plateNumber: plateNumber.trim().toUpperCase(),
      type,
      fuelType,
      tankCapacity: Number.isFinite(parsedTank) && parsedTank >= 1 ? Number(parsedTank.toFixed(2)) : 40,
      initialOdometer: Number(initialOdometer) || 0,
      createdAt: editingVehicle?.createdAt ?? now,
      updatedAt: now,
    });
    onClose();
  };

  return (
    <IosSheetDialog
      open={open}
      onClose={onClose}
      title={editingVehicle ? 'Edit Kendaraan' : 'Tambah Kendaraan'}
      rightAction={
        <button
          type="submit"
          form={formId}
          className="text-[17px] font-semibold px-1 py-1 rounded-lg active:opacity-60"
          style={{ color: 'var(--ios-blue)' }}
        >
          Simpan
        </button>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        <div className="ios-card p-3.5 space-y-3">
          <div>
            <label htmlFor={`${formId}-name`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
              Nama Panggilan Kendaraan *
            </label>
            <input
              id={`${formId}-name`}
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              data-error={`${formId}-name-err`}
              className="ios-input"
              placeholder="Contoh: Honda HR-V / Vario 160"
            />
            <div id={`${formId}-name-err`} className="error-msg">
              <span role="img" aria-label="Error">⚠️</span> Masukkan nama kendaraan.
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${formId}-type`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                Jenis
              </label>
              <select
                id={`${formId}-type`}
                value={type}
                onChange={(e) => setType(e.target.value as VehicleType)}
                className="ios-select"
              >
                <option value="car">Mobil</option>
                <option value="motorcycle">Motor</option>
              </select>
            </div>
            <div>
              <label htmlFor={`${formId}-plate`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                Plat Nomor
              </label>
              <input
                id={`${formId}-plate`}
                type="text"
                value={plateNumber}
                onChange={(e) => setPlateNumber(e.target.value)}
                className="ios-input uppercase"
                placeholder="B 1234 ABC"
              />
            </div>
          </div>

          <div>
            <label htmlFor={`${formId}-brand`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
              Merek & Model
            </label>
            <input
              id={`${formId}-brand`}
              type="text"
              value={brandModel}
              onChange={(e) => setBrandModel(e.target.value)}
              className="ios-input"
              placeholder="Contoh: Honda HR-V RS 2023"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${formId}-tank`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                Kapasitas Tangki (L)
              </label>
              <input
                ref={tankInputRef}
                id={`${formId}-tank`}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={tankCapacity}
                onChange={(e) => {
                  e.currentTarget.setCustomValidity('');
                  setTankCapacity(sanitizeDecimalInput(e.target.value, 2));
                }}
                placeholder="4,2 atau 40"
                className="ios-input tabular-nums"
              />
            </div>

            <div>
              <label htmlFor={`${formId}-odo`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                Odometer Awal (km)
              </label>
              <input
                id={`${formId}-odo`}
                type="number"
                inputMode="numeric"
                min={0}
                value={initialOdometer}
                onChange={(e) => setInitialOdometer(e.target.value)}
                className="ios-input tabular-nums"
              />
            </div>
          </div>

          <div>
            <label htmlFor={`${formId}-fuel`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
              BBM Default
            </label>
            <select
              id={`${formId}-fuel`}
              value={fuelType}
              onChange={(e) => setFuelType(e.target.value)}
              className="ios-select"
            >
              <option value="Pertalite (RON 90)">Pertalite (RON 90)</option>
              <option value="Pertamax (RON 92)">Pertamax (RON 92)</option>
              <option value="Pertamax Green 95">Pertamax Green 95</option>
              <option value="Pertamax Turbo (RON 98)">Pertamax Turbo (RON 98)</option>
              <option value="Shell Super">Shell Super</option>
              <option value="Shell V-Power">Shell V-Power</option>
              <option value="BP 92">BP 92</option>
              <option value="Bio Solar">Bio Solar</option>
              <option value="Pertamina Dex">Pertamina Dex</option>
            </select>
          </div>
        </div>

        {editingVehicle && canDelete && onDelete && (
          <button
            type="button"
            onClick={() => setConfirmDeleteOpen(true)}
            className="w-full py-3 rounded-xl font-semibold text-[15px] flex items-center justify-center gap-2 ios-card active:opacity-70"
            style={{ color: 'var(--ios-red)' }}
          >
            <Trash2 size={17} />
            Hapus Kendaraan
          </button>
        )}
      </form>

      {editingVehicle && canDelete && onDelete && (
        <ConfirmActionDialog
          open={confirmDeleteOpen}
          onClose={() => setConfirmDeleteOpen(false)}
          title="Hapus Kendaraan?"
          description={
            <>
              Menghapus <strong>{editingVehicle.name}</strong> juga akan menghapus seluruh log BBM, trip GPS, biaya, dan pengingat untuk kendaraan ini.
            </>
          }
          confirmLabel="Ya, Hapus Unit"
          onConfirm={async () => {
            await onDelete(editingVehicle.id);
            onClose();
          }}
        />
      )}
    </IosSheetDialog>
  );
}
