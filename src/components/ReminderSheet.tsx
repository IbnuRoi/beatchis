import { useEffect, useId, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import type { Reminder, Vehicle } from '../types/models';
import {
  computeReminderDueOdometer,
  getReminderBaseOdometer,
} from '../utils/calculations';
import { ConfirmActionDialog } from './ConfirmActionDialog';
import { IosSheetDialog } from './IosSheetDialog';
import { ThemedDateTimeField } from './ThemedDateTimeField';

interface ReminderSheetProps {
  open: boolean;
  onClose: () => void;
  vehicle: Vehicle | undefined;
  currentOdometer: number;
  editingReminder?: Reminder | null;
  onSave: (rem: Reminder) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}

export function ReminderSheet({
  open,
  onClose,
  vehicle,
  currentOdometer,
  editingReminder,
  onSave,
  onDelete,
}: ReminderSheetProps) {
  const formId = useId();
  const [title, setTitle] = useState('');
  const [type, setType] = useState<'odometer' | 'date'>('odometer');
  const [intervalKm, setIntervalKm] = useState('2000');
  const [dueDate, setDueDate] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const baseOdometer = getReminderBaseOdometer(editingReminder, currentOdometer);
  const parsedIntervalKm = Number(intervalKm);
  const computedDueOdometer = computeReminderDueOdometer(baseOdometer, parsedIntervalKm);

  useEffect(() => {
    if (!open) return;
    if (editingReminder) {
      setTitle(editingReminder.title);
      setType(editingReminder.type === 'date' ? 'date' : 'odometer');
      setIntervalKm(String(editingReminder.intervalKm ?? 2000));
      setDueDate(
        editingReminder.dueDate ? editingReminder.dueDate.slice(0, 10) : ''
      );
    } else {
      setTitle('');
      setType('odometer');
      setIntervalKm(vehicle?.type === 'motorcycle' ? '2000' : '5000');
      const d = new Date();
      d.setMonth(d.getMonth() + 3);
      setDueDate(d.toISOString().slice(0, 10));
    }
  }, [open, editingReminder, vehicle?.type]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      const firstInvalid = form.querySelector(':invalid') as HTMLElement | null;
      firstInvalid?.focus();
      form.reportValidity();
      return;
    }
    if (!vehicle) return;
    if (type === 'odometer' && computedDueOdometer === null) return;

    const now = new Date().toISOString();
    const cleanInterval = Math.round(parsedIntervalKm);
    await onSave({
      id: editingReminder?.id ?? `rem-${Date.now()}`,
      vehicleId: vehicle.id,
      title: title.trim(),
      type,
      dueOdometer: type === 'odometer' ? computedDueOdometer! : undefined,
      intervalKm: type === 'odometer' ? cleanInterval : undefined,
      lastCompletedOdometer: type === 'odometer' ? baseOdometer : undefined,
      dueDate:
        type === 'date' && dueDate
          ? new Date(`${dueDate}T09:00:00`).toISOString()
          : undefined,
      isCompleted: editingReminder?.isCompleted ?? false,
      createdAt: editingReminder?.createdAt ?? now,
      updatedAt: now,
    });
    onClose();
  };

  return (
    <IosSheetDialog
      open={open}
      onClose={onClose}
      title={editingReminder ? 'Edit Pengingat' : 'Pengingat Servis'}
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
            <label htmlFor={`${formId}-title`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
              Nama Pengingat *
            </label>
            <input
              id={`${formId}-title`}
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              data-error={`${formId}-title-err`}
              className="ios-input"
              placeholder="Contoh: Ganti Oli Mesin"
            />
            <div id={`${formId}-title-err`} className="error-msg">
              <span role="img" aria-label="Error">⚠️</span> Masukkan judul pengingat.
            </div>
          </div>

          <div>
            <label htmlFor={`${formId}-type`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
              Berdasarkan
            </label>
            <select
              id={`${formId}-type`}
              value={type}
              onChange={(e) => setType(e.target.value as 'odometer' | 'date')}
              className="ios-select"
            >
              <option value="odometer">Jarak Odometer (km)</option>
              <option value="date">Tanggal Jatuh Tempo</option>
            </select>
          </div>

          {type === 'odometer' ? (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor={`${formId}-intkm`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                    Interval (km) *
                  </label>
                  <input
                    id={`${formId}-intkm`}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    step={1}
                    required
                    value={intervalKm}
                    onChange={(e) => setIntervalKm(e.target.value)}
                    data-error={`${formId}-intkm-err`}
                    className="ios-input tabular-nums"
                    placeholder="Contoh: 2000"
                  />
                  <div id={`${formId}-intkm-err`} className="error-msg">
                    <span role="img" aria-label="Error">⚠️</span> Masukkan interval &gt; 0 km.
                  </div>
                </div>
                <div>
                  <label htmlFor={`${formId}-dueodo`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                    Target Odometer (km)
                  </label>
                  <input
                    id={`${formId}-dueodo`}
                    type="text"
                    readOnly
                    disabled
                    value={
                      computedDueOdometer !== null
                        ? computedDueOdometer.toLocaleString('id-ID')
                        : '—'
                    }
                    className="ios-input tabular-nums opacity-65 cursor-not-allowed"
                    aria-describedby={`${formId}-dueodo-hint`}
                  />
                </div>
              </div>
              <p
                id={`${formId}-dueodo-hint`}
                className="text-[11px] tabular-nums"
                style={{ color: 'var(--ios-secondary)' }}
              >
                Otomatis dihitung dari odometer acuan ({baseOdometer.toLocaleString('id-ID')} km) + interval pergantian.
              </p>
            </div>
          ) : (
            <ThemedDateTimeField
              label="Tanggal Jatuh Tempo *"
              dateValue={dueDate}
              onChangeDate={setDueDate}
              showTime={false}
            />
          )}
        </div>

        {editingReminder && onDelete && (
          <button
            type="button"
            onClick={() => setConfirmDeleteOpen(true)}
            className="w-full py-3 rounded-xl font-semibold text-[15px] flex items-center justify-center gap-2 ios-card active:opacity-70"
            style={{ color: 'var(--ios-red)' }}
          >
            <Trash2 size={17} />
            Hapus Pengingat
          </button>
        )}
      </form>

      {editingReminder && onDelete && (
        <ConfirmActionDialog
          open={confirmDeleteOpen}
          onClose={() => setConfirmDeleteOpen(false)}
          title="Hapus Pengingat Servis?"
          description={
            <>
              Pengingat <strong>{editingReminder.title}</strong> akan dihapus permanen.
            </>
          }
          confirmLabel="Ya, Hapus"
          onConfirm={async () => {
            await onDelete(editingReminder.id);
            onClose();
          }}
        />
      )}
    </IosSheetDialog>
  );
}
