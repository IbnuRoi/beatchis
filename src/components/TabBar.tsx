import { useEffect, useRef, useState, type CSSProperties } from 'react';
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
  const prevIndexRef = useRef(activeIndex);
  const [isGliding, setIsGliding] = useState(false);

  useEffect(() => {
    if (prevIndexRef.current === activeIndex) return;
    prevIndexRef.current = activeIndex;
    setIsGliding(true);
    const timer = window.setTimeout(() => setIsGliding(false), 210);
    return () => window.clearTimeout(timer);
  }, [activeIndex]);

  return (
    <nav
      aria-label="Navigasi Utama"
      className="fixed bottom-0 inset-x-0 z-30 pointer-events-none px-2.5 sm:px-4 pb-[calc(env(safe-area-inset-bottom,0px)+12px)]"
    >
      <div className="pointer-events-auto max-w-md md:max-w-lg mx-auto rounded-[30px] ios-floating-nav">
        <ul
          className="nav-pill-list"
          data-gliding={isGliding ? 'true' : 'false'}
          style={{ '--active-index': activeIndex } as CSSProperties}
        >
          {ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <li
                key={item.id}
                className={isActive ? 'nav-pill-item is-active' : 'nav-pill-item'}
              >
                <button
                  type="button"
                  onClick={() => onSelect(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className="nav-pill-btn"
                  style={{
                    color: isActive ? 'var(--ios-blue)' : 'var(--ios-secondary)',
                    fontWeight: isActive ? 700 : 500,
                  }}
                >
                  <span className="relative nav-pill-icon">
                    <Icon size={20} strokeWidth={isActive ? 2.4 : 1.85} />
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
