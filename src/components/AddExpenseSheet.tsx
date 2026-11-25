import { useEffect, useId, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import type { ExpenseCategory, ExpenseLog, Vehicle } from '../types/models';
import { ConfirmActionDialog } from './ConfirmActionDialog';
import { IosSheetDialog } from './IosSheetDialog';
import { ThemedDateTimeField } from './ThemedDateTimeField';

interface AddExpenseSheetProps {
  open: boolean;
  onClose: () => void;
  vehicle: Vehicle | undefined;
  lastOdometer: number;
  editingExpense?: ExpenseLog | null;
  onSave: (expense: ExpenseLog) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}

const CATEGORIES: ExpenseCategory[] = [
  'Servis',
  'Ganti Oli',
  'Tol',
  'Parkir',
  'Cuci',
  'Pajak',
  'Asuransi',
  'Ban & Parts',
  'Lainnya',
];

export function AddExpenseSheet({
  open,
  onClose,
  vehicle,
  lastOdometer,
  editingExpense,
  onSave,
  onDelete,
}: AddExpenseSheetProps) {
  const formId = useId();
  const [dateVal, setDateVal] = useState(new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState<ExpenseCategory>('Servis');
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [odometer, setOdometer] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (editingExpense) {
      setDateVal(editingExpense.date.slice(0, 10));
      setCategory(editingExpense.category);
      setTitle(editingExpense.title);
      setAmount(String(editingExpense.amount));
      setOdometer(editingExpense.odometer ? String(editingExpense.odometer) : '');
      setNotes(editingExpense.notes ?? '');
    } else {
      setDateVal(new Date().toISOString().slice(0, 10));
      setCategory('Servis');
      setTitle('');
      setAmount('');
      setOdometer(lastOdometer > 0 ? String(lastOdometer) : '');
      setNotes('');
    }
  }, [open, editingExpense, lastOdometer]);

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
      id: editingExpense?.id ?? `exp-${Date.now()}`,
      vehicleId: vehicle.id,
      date: new Date(`${dateVal}T12:00:00`).toISOString(),
      category,
      title: title.trim(),
      amount: Number(amount),
      odometer: odometer ? Number(odometer) : undefined,
      notes: notes.trim() || undefined,
      createdAt: editingExpense?.createdAt ?? now,
      updatedAt: now,
    });
    onClose();
  };

  return (
    <IosSheetDialog
      open={open}
      onClose={onClose}
      title={editingExpense ? 'Edit Biaya Kendaraan' : 'Catat Biaya Lain'}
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
            <label htmlFor={`${formId}-cat`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
              Kategori
            </label>
            <select
              id={`${formId}-cat`}
              value={category}
              onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
              className="ios-select"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor={`${formId}-title`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
              Keterangan Biaya *
            </label>
            <input
              id={`${formId}-title`}
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              data-error={`${formId}-title-err`}
              className="ios-input"
              placeholder="Contoh: Ganti Oli + Filter"
            />
            <div id={`${formId}-title-err`} className="error-msg">
              <span role="img" aria-label="Error">⚠️</span> Masukkan keterangan biaya.
            </div>
          </div>

          <div>
            <label htmlFor={`${formId}-amt`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
              Nominal (Rp) *
            </label>
            <input
              id={`${formId}-amt`}
              type="number"
              inputMode="numeric"
              min={500}
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              data-error={`${formId}-amt-err`}
              className="ios-input tabular-nums"
              placeholder="250000"
            />
            <div id={`${formId}-amt-err`} className="error-msg">
              <span role="img" aria-label="Error">⚠️</span> Nominal minimal Rp 500.
            </div>
          </div>

          <ThemedDateTimeField
            label="Tanggal Pengeluaran *"
            dateValue={dateVal}
            onChangeDate={setDateVal}
            showTime={false}
          />

          <div>
            <label htmlFor={`${formId}-odo`} className="block text-[13px] font-medium mb-1" style={{ color: 'var(--ios-secondary)' }}>
              Odometer (Opsional)
            </label>
            <input
              id={`${formId}-odo`}
              type="number"
              inputMode="numeric"
              min={0}
              value={odometer}
              onChange={(e) => setOdometer(e.target.value)}
              className="ios-input tabular-nums"
            />
          </div>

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
              placeholder="Bengkel / lokasi / rincian"
            />
          </div>
        </div>

        {editingExpense && onDelete && (
          <button
            type="button"
            onClick={() => setConfirmDeleteOpen(true)}
            className="w-full py-3 rounded-xl font-semibold text-[15px] flex items-center justify-center gap-2 ios-card active:opacity-70"
            style={{ color: 'var(--ios-red)' }}
          >
            <Trash2 size={17} />
            Hapus Catatan Biaya
          </button>
        )}
      </form>

      {editingExpense && onDelete && (
        <ConfirmActionDialog
          open={confirmDeleteOpen}
          onClose={() => setConfirmDeleteOpen(false)}
          title="Hapus Catatan Biaya?"
          description={
            <>
              Catatan biaya <strong>{editingExpense.title}</strong> akan dihapus permanen.
            </>
          }
          confirmLabel="Ya, Hapus Biaya"
          onConfirm={async () => {
            await onDelete(editingExpense.id);
            onClose();
          }}
        />
      )}
    </IosSheetDialog>
  );
}
