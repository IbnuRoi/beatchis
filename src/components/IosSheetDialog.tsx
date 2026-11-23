import { useEffect, useId, useRef, type ReactNode } from 'react';
import { attachFormValidationSync } from '../utils/validation';

interface IosSheetDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  leftAction?: ReactNode;
  rightAction?: ReactNode;
  children: ReactNode;
}

export function IosSheetDialog({
  open,
  onClose,
  title,
  leftAction,
  rightAction,
  children,
}: IosSheetDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Attach validation ARIA sync inside dialog subtree
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return;
    return attachFormValidationSync(dialog);
  }, [open]);

  // Fallback light-dismiss for Safari/browsers without native <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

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
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);
    return () => dialog.removeEventListener('close', handleClose);
  }, [onClose]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="ios-sheet"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="flex flex-col items-center pt-2 pb-1 shrink-0">
        <div
          aria-hidden="true"
          className="w-9 h-1 rounded-full"
          style={{ backgroundColor: 'var(--ios-separator)' }}
        />
      </div>
      <header className="flex items-center justify-between px-4 py-2.5 ios-hairline-b shrink-0">
        <div className="min-w-[68px] flex justify-start">
          {leftAction ?? (
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="text-[17px] font-normal px-1 py-1 rounded-lg active:opacity-60"
              style={{ color: 'var(--ios-blue)' }}
            >
              Batal
            </button>
          )}
        </div>
        <h2
          id={titleId}
          className="text-[17px] font-semibold tracking-tight text-center truncate px-2"
        >
          {title}
        </h2>
        <div className="min-w-[68px] flex justify-end">{rightAction}</div>
      </header>
      <div className="overflow-y-auto px-4 py-4 safe-bottom flex-1">
        {children}
      </div>
    </dialog>
  );
}
