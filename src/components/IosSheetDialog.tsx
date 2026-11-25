import { useCallback, useEffect, useId, useRef, type ReactNode } from 'react';
import { attachFormValidationSync } from '../utils/validation';

interface IosSheetDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  leftAction?: ReactNode;
  rightAction?: ReactNode;
  dismissible?: boolean;
  children: ReactNode;
}

let cachedSupportsDisplayTransition: boolean | undefined;

function canTransitionDisplay(): boolean {
  if (cachedSupportsDisplayTransition !== undefined) {
    return cachedSupportsDisplayTransition;
  }
  if (
    typeof window === 'undefined' ||
    !window.CSS?.supports?.('transition-behavior', 'allow-discrete') ||
    !document.body
  ) {
    return false;
  }
  const probe = document.createElement('div');
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;';
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = 'none';
  cachedSupportsDisplayTransition = getComputedStyle(probe).display === 'block';
  probe.remove();
  return cachedSupportsDisplayTransition;
}

function supportsTopLayerExit(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay();
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function IosSheetDialog({
  open,
  onClose,
  title,
  leftAction,
  rightAction,
  dismissible = true,
  children,
}: IosSheetDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const handleRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const closingRef = useRef(false);
  const dismissibleRef = useRef(dismissible);
  dismissibleRef.current = dismissible;
  const titleId = useId();

  const clearInlineDragStyles = (dialog: HTMLDialogElement) => {
    dialog.removeAttribute('data-dragging');
    dialog.style.transform = '';
    dialog.style.transition = '';
    dialog.style.removeProperty('--sheet-backdrop-progress');
  };

  const closeAnimated = useCallback(async (fromDragY = 0) => {
    const dialog = dialogRef.current;
    if (!dialog || !dialog.open || closingRef.current) return;

    closingRef.current = true;
    const reduced = prefersReducedMotion();

    try {
      if (fromDragY > 0 && !reduced && typeof dialog.animate === 'function') {
        dialog.setAttribute('data-closing', '');
        const rect = dialog.getBoundingClientRect();
        const travelPx = Math.max(240, rect.height || window.innerHeight * 0.7);
        const remainingRatio = Math.max(0.25, Math.min(1, 1 - fromDragY / travelPx));
        const duration = Math.round(240 * remainingRatio);

        const slideAnim = dialog.animate(
          [
            { transform: `translate3d(0, ${fromDragY}px, 0)` },
            { transform: 'translate3d(0, 100%, 0)' },
          ],
          {
            duration,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'forwards',
          }
        );

        await Promise.race([
          slideAnim.finished.catch(() => {}),
          new Promise((r) => window.setTimeout(r, 450)),
        ]);
        slideAnim.cancel();
      } else if (!supportsTopLayerExit()) {
        dialog.setAttribute('data-closing', '');
        const animations =
          typeof dialog.getAnimations === 'function'
            ? dialog.getAnimations({ subtree: true })
            : [];
        if (animations.length > 0) {
          await Promise.race([
            Promise.allSettled(animations.map((a) => a.finished)),
            new Promise((r) => window.setTimeout(r, 600)),
          ]);
        }
      }
    } finally {
      clearInlineDragStyles(dialog);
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
      clearInlineDragStyles(dialog);
      dialog.removeAttribute('data-closing');
      dialog.showModal();
      if (bodyRef.current) {
        bodyRef.current.scrollTop = 0;
      }
    } else if (!open && dialog.open && !closingRef.current) {
      void closeAnimated(0);
    }
  }, [open, closeAnimated]);

  // Attach validation ARIA sync inside dialog subtree
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return;
    return attachFormValidationSync(dialog);
  }, [open]);

  // Intercept native cancel (Esc / platform close request) so exit animates smoothly
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onCancel = (e: Event) => {
      e.preventDefault();
      if (!dismissibleRef.current) return;
      void closeAnimated(0);
    };
    dialog.addEventListener('cancel', onCancel);
    return () => dialog.removeEventListener('cancel', onCancel);
  }, [closeAnimated]);

  // Animated light-dismiss outside sheet bounds (and fallback when closedby="any" is unsupported)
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
      if (pressedOutside && isOutside(e) && dismissibleRef.current) {
        void closeAnimated(0);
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

  // Vertical pull-down-to-dismiss gesture (handle bar anytime + scrollable body when at top)
  useEffect(() => {
    const dialog = dialogRef.current;
    const handle = handleRef.current;
    const body = bodyRef.current;
    if (!dialog || !handle || !body) return;

    const state = {
      active: false,
      dragging: false,
      fromBody: false,
      startX: 0,
      startY: 0,
      lastY: 0,
      lastTime: 0,
      velocityY: 0,
      dragY: 0,
    };

    const isInteractiveElement = (target: EventTarget | null) => {
      if (!(target instanceof Element)) return false;
      return Boolean(
        target.closest('.leaflet-container, input[type="range"], [data-no-sheet-drag="true"]')
      );
    };

    const isButtonOrInput = (target: EventTarget | null) => {
      if (!(target instanceof Element)) return false;
      return Boolean(target.closest('button, a, input, select, textarea, label'));
    };

    const startDrag = (clientX: number, clientY: number, fromBody: boolean) => {
      state.active = true;
      state.dragging = false;
      state.fromBody = fromBody;
      state.startX = clientX;
      state.startY = clientY;
      state.lastY = clientY;
      state.lastTime = performance.now();
      state.velocityY = 0;
      state.dragY = 0;
    };

    const applyDragY = (dy: number) => {
      // Slight upward rubber-band resistance; if non-dismissible, limit downward pull cleanly
      const rawOffset = dy >= 0 ? dy : dy * 0.18;
      const offset = dismissibleRef.current ? rawOffset : Math.min(20, rawOffset * 0.18);
      state.dragY = Math.max(0, offset);
      dialog.style.transform = `translate3d(0, ${Math.max(0, offset).toFixed(1)}px, 0)`;
      const progress = Math.max(0, Math.min(1, 1 - state.dragY / 360));
      dialog.style.setProperty('--sheet-backdrop-progress', progress.toFixed(3));
    };

    const moveDrag = (clientX: number, clientY: number, cancelableEvent?: TouchEvent) => {
      if (!state.active || closingRef.current) return;
      const dx = clientX - state.startX;
      const dy = clientY - state.startY;

      if (!state.dragging) {
        const threshold = state.fromBody ? 10 : 6;
        if (Math.abs(dy) < threshold && Math.abs(dx) < threshold) return;

        // Abort if horizontal gesture or upward scroll inside body
        if (Math.abs(dx) > Math.abs(dy) * 1.1 || dy <= 0) {
          state.active = false;
          return;
        }
        if (state.fromBody && body.scrollTop > 1) {
          state.active = false;
          return;
        }

        state.dragging = true;
        dialog.setAttribute('data-dragging', 'true');
      }

      if (cancelableEvent?.cancelable) {
        cancelableEvent.preventDefault();
      }

      const now = performance.now();
      const dt = Math.max(1, now - state.lastTime);
      state.velocityY = (clientY - state.lastY) / dt;
      state.lastY = clientY;
      state.lastTime = now;

      applyDragY(dy);
    };

    const endDrag = (cancelled: boolean) => {
      if (!state.active) return;
      const wasDragging = state.dragging;
      const currentY = state.dragY;
      const velocityY = state.velocityY;
      state.active = false;
      state.dragging = false;

      if (!wasDragging) return;

      const shouldDismiss =
        dismissibleRef.current &&
        !cancelled &&
        (currentY > 105 || (currentY > 28 && velocityY > 0.55));
      if (shouldDismiss) {
        dialog.removeAttribute('data-dragging');
        void closeAnimated(currentY);
        return;
      }

      // Spring smoothly back to resting position
      dialog.removeAttribute('data-dragging');
      dialog.style.removeProperty('--sheet-backdrop-progress');
      if (prefersReducedMotion()) {
        clearInlineDragStyles(dialog);
        return;
      }
      dialog.style.transition = 'transform 0.3s cubic-bezier(0.22, 1, 0.36, 1)';
      dialog.style.transform = 'translate3d(0, 0, 0)';
      window.setTimeout(() => {
        if (!state.dragging && !closingRef.current) {
          dialog.style.transition = '';
          dialog.style.transform = '';
        }
      }, 320);
    };

    // Touch listeners (passive: false on touchmove avoids iOS WebKit scroll-stealing)
    const onHandleTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || closingRef.current) return;
      const t = e.touches[0];
      if (isInteractiveElement(e.target)) return;
      startDrag(t.clientX, t.clientY, isButtonOrInput(e.target));
    };

    const onBodyTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || closingRef.current) return;
      if (body.scrollTop > 1 || isInteractiveElement(e.target)) return;
      const t = e.touches[0];
      startDrag(t.clientX, t.clientY, true);
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!state.active || e.touches.length !== 1) return;
      const t = e.touches[0];
      moveDrag(t.clientX, t.clientY, e);
    };

    const onTouchEnd = () => endDrag(false);
    const onTouchCancel = () => endDrag(true);

    // Mouse drag support on header handle for desktop testing
    let mousePointerId = -1;
    const onHandlePointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.button !== 0 || closingRef.current) return;
      if (isButtonOrInput(e.target) || isInteractiveElement(e.target)) return;
      mousePointerId = e.pointerId;
      startDrag(e.clientX, e.clientY, false);
      try {
        handle.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    };
    const onHandlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.pointerId !== mousePointerId) return;
      moveDrag(e.clientX, e.clientY);
    };
    const onHandlePointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.pointerId !== mousePointerId) return;
      mousePointerId = -1;
      endDrag(false);
    };
    const onHandlePointerCancel = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.pointerId !== mousePointerId) return;
      mousePointerId = -1;
      endDrag(true);
    };

    handle.addEventListener('touchstart', onHandleTouchStart, { passive: true });
    body.addEventListener('touchstart', onBodyTouchStart, { passive: true });
    dialog.addEventListener('touchmove', onTouchMove, { passive: false });
    dialog.addEventListener('touchend', onTouchEnd, { passive: true });
    dialog.addEventListener('touchcancel', onTouchCancel, { passive: true });

    handle.addEventListener('pointerdown', onHandlePointerDown);
    handle.addEventListener('pointermove', onHandlePointerMove);
    handle.addEventListener('pointerup', onHandlePointerUp);
    handle.addEventListener('pointercancel', onHandlePointerCancel);

    return () => {
      handle.removeEventListener('touchstart', onHandleTouchStart);
      body.removeEventListener('touchstart', onBodyTouchStart);
      dialog.removeEventListener('touchmove', onTouchMove);
      dialog.removeEventListener('touchend', onTouchEnd);
      dialog.removeEventListener('touchcancel', onTouchCancel);

      handle.removeEventListener('pointerdown', onHandlePointerDown);
      handle.removeEventListener('pointermove', onHandlePointerMove);
      handle.removeEventListener('pointerup', onHandlePointerUp);
      handle.removeEventListener('pointercancel', onHandlePointerCancel);
    };
  }, [closeAnimated]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleClose = () => {
      dialog.returnValue = '';
      clearInlineDragStyles(dialog);
      dialog.removeAttribute('data-closing');
      closingRef.current = false;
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
    >
      <div ref={handleRef} className="ios-sheet-handle shrink-0">
        <div className="flex flex-col items-center pt-2.5 pb-1">
          <div
            aria-hidden="true"
            className="w-10 h-1 rounded-full"
            style={{ backgroundColor: 'var(--ios-separator)' }}
          />
        </div>
        <header className="flex items-center justify-between px-4 py-2.5 ios-hairline-b">
          <div className="min-w-[68px] flex justify-start">
            {leftAction ?? (
              <button
                type="button"
                onClick={() => void closeAnimated(0)}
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
      </div>
      <div ref={bodyRef} className="overflow-y-auto px-4 py-4 safe-bottom flex-1">
        {children}
      </div>
    </dialog>
  );
}
