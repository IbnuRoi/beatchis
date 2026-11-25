import { useEffect, useId, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import type { Reminder, Vehicle } from '../types/models';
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
  const [intervalKm, setIntervalKm] = useState('5000');
  const [dueOdometer, setDueOdometer] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingReminder) {
      setTitle(editingReminder.title);
      setType(editingReminder.type === 'date' ? 'date' : 'odometer');
      setIntervalKm(String(editingReminder.intervalKm ?? 5000));
      setDueOdometer(
        editingReminder.dueOdometer ? String(editingReminder.dueOdometer) : ''
      );
      setDueDate(
        editingReminder.dueDate ? editingReminder.dueDate.slice(0, 10) : ''
      );
    } else {
      setTitle('');
      setType('odometer');
      setIntervalKm('5000');
      setDueOdometer(String(currentOdometer + 5000));
      const d = new Date();
      d.setMonth(d.getMonth() + 3);
      setDueDate(d.toISOString().slice(0, 10));
    }
  }, [open, editingReminder, currentOdometer]);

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

    const now = new Date().toISOString();
    await onSave({
      id: editingReminder?.id ?? `rem-${Date.now()}`,
      vehicleId: vehicle.id,
      title: title.trim(),
      type,
      dueOdometer: type === 'odometer' ? Number(dueOdometer) : undefined,
      intervalKm: type === 'odometer' ? Number(intervalKm) : undefined,
      lastCompletedOdometer:
        type === 'odometer'
          ? editingReminder?.lastCompletedOdometer ?? currentOdometer
          : undefined,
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
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor={`${formId}-dueodo`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                  Target Odometer (km) *
                </label>
                <input
                  id={`${formId}-dueodo`}
                  type="number"
                  inputMode="numeric"
                  required
                  value={dueOdometer}
                  onChange={(e) => setDueOdometer(e.target.value)}
                  className="ios-input tabular-nums"
                />
              </div>
              <div>
                <label htmlFor={`${formId}-intkm`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
                  Interval (km)
                </label>
                <input
                  id={`${formId}-intkm`}
                  type="number"
                  inputMode="numeric"
                  value={intervalKm}
                  onChange={(e) => setIntervalKm(e.target.value)}
                  className="ios-input tabular-nums"
                />
              </div>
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
