import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { waitDialogExitAnimations } from '../utils/dialogAnimation';

export type ConfirmTone = 'danger' | 'warning' | 'primary';

interface ConfirmActionDialogProps {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
}

export function ConfirmActionDialog({
  open,
  title,
  description,
  confirmLabel = 'Ya, Hapus',
  cancelLabel = 'Batal',
  tone = 'danger',
  onConfirm,
  onClose,
}: ConfirmActionDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closingRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  submittingRef.current = submitting;
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const titleId = useId();
  const descId = useId();

  const closeAnimated = useCallback(async () => {
    const dialog = dialogRef.current;
    if (!dialog || !dialog.open || closingRef.current) return;
    closingRef.current = true;
    try {
      await waitDialogExitAnimations(dialog);
    } finally {
      dialog.removeAttribute('data-closing');
      if (dialog.open) {
        dialog.close();
      }
      closingRef.current = false;
    }
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      closingRef.current = false;
      setSubmitting(false);
      setErrorMsg(null);
      dialog.removeAttribute('data-closing');
      dialog.showModal();
    } else if (!open && dialog.open && !closingRef.current) {
      void closeAnimated();
    }
  }, [open, closeAnimated]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onCancel = (e: Event) => {
      e.preventDefault();
      if (!submittingRef.current) {
        void closeAnimated();
      }
    };
    dialog.addEventListener('cancel', onCancel);
    return () => dialog.removeEventListener('cancel', onCancel);
  }, [closeAnimated]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e) && !submittingRef.current) {
        void closeAnimated();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, [closeAnimated]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleClose = () => {
      dialog.returnValue = '';
      dialog.removeAttribute('data-closing');
      closingRef.current = false;
      onClose();
    };
    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, [onClose]);

  const handleConfirmClick = async () => {
    if (submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onConfirm();
      await closeAnimated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menjalankan tindakan.');
    } finally {
      setSubmitting(false);
    }
  };

  const accentColor =
    tone === 'danger'
      ? 'var(--ios-red)'
      : tone === 'warning'
      ? 'var(--ios-orange)'
      : 'var(--ios-blue)';

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      className="ios-confirm-dialog"
    >
      <div className="p-5 text-center space-y-3">
        <div
          className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center"
          style={{ backgroundColor: 'var(--ios-fill)', color: accentColor }}
        >
          {tone === 'danger' ? <Trash2 size={22} /> : <AlertTriangle size={22} />}
        </div>

        <div className="space-y-1.5">
          <h2 id={titleId} className="font-display text-[18px] font-bold tracking-tight">
            {title}
          </h2>
          <div
            id={descId}
            className="text-[13px] leading-relaxed"
            style={{ color: 'var(--ios-secondary)' }}
          >
            {description}
          </div>
        </div>

        {errorMsg && (
          <p role="alert" className="text-[12px] font-medium" style={{ color: 'var(--ios-red)' }}>
            {errorMsg}
          </p>
        )}

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            autoFocus
            disabled={submitting}
            onClick={() => void closeAnimated()}
            className="py-2.5 px-3 rounded-xl font-semibold text-[14px] active:opacity-75 disabled:opacity-50"
            style={{
              backgroundColor: 'var(--ios-fill)',
              color: 'var(--ios-label)',
            }}
          >
            {cancelLabel}
          </button>

          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleConfirmClick()}
            className="py-2.5 px-3 rounded-xl font-semibold text-[14px] text-white active:opacity-80 disabled:opacity-50"
            style={{ backgroundColor: accentColor }}
          >
            {submitting ? 'Memproses...' : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
