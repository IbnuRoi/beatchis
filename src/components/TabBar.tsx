import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  BarChart3,
  Fuel,
  LayoutGrid,
  Navigation,
  SlidersHorizontal,
} from 'lucide-react';
import type { AppTab } from '../types/models';

interface TabBarProps {
  activeTab: AppTab;
  onSelect: (tab: AppTab) => void;
  hasActiveTrip: boolean;
}

const ITEMS: { id: AppTab; label: string; icon: typeof LayoutGrid }[] = [
  { id: 'dashboard', label: 'Ringkasan', icon: LayoutGrid },
  { id: 'fuel', label: 'Log BBM', icon: Fuel },
  { id: 'trips', label: 'Trip GPS', icon: Navigation },
  { id: 'stats', label: 'Statistik', icon: BarChart3 },
  { id: 'more', label: 'Lainnya', icon: SlidersHorizontal },
];

export function TabBar({ activeTab, onSelect, hasActiveTrip }: TabBarProps) {
  const activeIndex = Math.max(
    0,
    ITEMS.findIndex((item) => item.id === activeTab)
  );
  const listRef = useRef<HTMLUListElement>(null);
  const prevIndexRef = useRef(activeIndex);
  const suppressClickRef = useRef(false);
  const dragRef = useRef<{
    active: boolean;
    dragging: boolean;
    pointerId: number;
    startX: number;
    lastHovered: number;
  }>({
    active: false,
    dragging: false,
    pointerId: -1,
    startX: 0,
    lastHovered: activeIndex,
  });

  const [isGliding, setIsGliding] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  useEffect(() => {
    if (prevIndexRef.current === activeIndex) return;
    prevIndexRef.current = activeIndex;
    setIsGliding(true);
    const timer = window.setTimeout(() => setIsGliding(false), 210);
    return () => window.clearTimeout(timer);
  }, [activeIndex]);

  const computeIndexFromClientX = (clientX: number): number => {
    const el = listRef.current;
    if (!el) return activeIndex;
    const rect = el.getBoundingClientRect();
    const innerLeft = rect.left + 5;
    const innerWidth = Math.max(1, rect.width - 10);
    const tabWidth = innerWidth / ITEMS.length;
    const raw = (clientX - innerLeft) / tabWidth - 0.5;
    // Slight rubber-band overshoot at ends (-0.08..4.08) for iOS tactile feel
    return Math.max(-0.08, Math.min(ITEMS.length - 1 + 0.08, raw));
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLUListElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragRef.current = {
      active: true,
      dragging: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      lastHovered: activeIndex,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLUListElement>) => {
    const state = dragRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;

    if (!state.dragging) {
      if (Math.abs(e.clientX - state.startX) < 6) return;
      state.dragging = true;
      try {
        listRef.current?.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }
    }

    const nextFloat = computeIndexFromClientX(e.clientX);
    setDragIndex(nextFloat);

    const snapped = Math.max(0, Math.min(ITEMS.length - 1, Math.round(nextFloat)));
    if (snapped !== state.lastHovered) {
      state.lastHovered = snapped;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(5);
        } catch {
          // Ignore vibration restrictions
        }
      }
    }
  };

  const finishDrag = (e: ReactPointerEvent<HTMLUListElement>, commit: boolean) => {
    const state = dragRef.current;
    if (!state.active || state.pointerId !== e.pointerId) return;

    const wasDragging = state.dragging;
    const targetIndex = state.lastHovered;
    state.active = false;
    state.dragging = false;

    try {
      if (listRef.current?.hasPointerCapture(e.pointerId)) {
        listRef.current.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }

    if (wasDragging) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 90);
      setDragIndex(null);

      if (commit) {
        const nextTab = ITEMS[targetIndex];
        if (nextTab && nextTab.id !== activeTab) {
          onSelect(nextTab.id);
        }
      }
    }
  };

  const isDragging = dragIndex !== null;
  const bubbleIndex = dragIndex ?? activeIndex;
  const highlightedIndex = isDragging
    ? Math.max(0, Math.min(ITEMS.length - 1, Math.round(dragIndex)))
    : activeIndex;

  return (
    <nav
      aria-label="Navigasi Utama"
      className="fixed bottom-0 inset-x-0 z-30 pointer-events-none px-2.5 sm:px-4 pb-[calc(env(safe-area-inset-bottom,0px)+12px)]"
    >
      <div className="pointer-events-auto max-w-md md:max-w-lg mx-auto rounded-[30px] ios-floating-nav">
        <ul
          ref={listRef}
          className="nav-pill-list"
          data-gliding={!isDragging && isGliding ? 'true' : 'false'}
          data-dragging={isDragging ? 'true' : 'false'}
          style={{ '--active-index': bubbleIndex } as CSSProperties}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => finishDrag(e, true)}
          onPointerCancel={(e) => finishDrag(e, false)}
        >
          {ITEMS.map((item, idx) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const isHighlighted = idx === highlightedIndex;
            return (
              <li
                key={item.id}
                className={isHighlighted ? 'nav-pill-item is-active' : 'nav-pill-item'}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (suppressClickRef.current) return;
                    onSelect(item.id);
                  }}
                  aria-current={isActive ? 'page' : undefined}
                  className="nav-pill-btn"
                  style={{
                    color: isHighlighted ? 'var(--ios-blue)' : 'var(--ios-secondary)',
                    fontWeight: isHighlighted ? 700 : 500,
                  }}
                >
                  <span className="relative nav-pill-icon">
                    <Icon size={20} strokeWidth={isHighlighted ? 2.4 : 1.85} />
                    {item.id === 'trips' && hasActiveTrip && (
                      <span
                        aria-label="Trip sedang direkam"
                        className="absolute -top-0.5 -right-1.5 w-2.5 h-2.5 rounded-full animate-pulse"
                        style={{ backgroundColor: 'var(--ios-green)' }}
                      />
                    )}
                  </span>
                  <span className="nav-pill-label">{item.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}
