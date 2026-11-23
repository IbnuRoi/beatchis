import { useMemo } from 'react';
import { ChevronDown, Fuel } from 'lucide-react';
import { FUEL_OPTIONS } from '../utils/fuelPrices';

interface FuelTypeSelectProps {
  id: string;
  value: string;
  onChange: (next: string) => void;
}

export function FuelTypeSelect({ id, value, onChange }: FuelTypeSelectProps) {
  const supportsBaseSelect = useMemo(
    () =>
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('appearance', 'base-select'),
    []
  );

  // Include custom vehicle fuelType if not in standard list
  const options = useMemo(() => {
    if (!value || FUEL_OPTIONS.some((o) => o.value === value)) {
      return FUEL_OPTIONS;
    }
    return [
      { value, brand: 'Kustom', spec: 'BBM', accent: '#4f46e5' },
      ...FUEL_OPTIONS,
    ];
  }, [value]);

  if (!supportsBaseSelect) {
    return (
      <div className="relative flex items-center">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-3 flex items-center"
          style={{ color: 'var(--ios-blue)' }}
        >
          <Fuel size={16} />
        </span>
        <select
          id={id}
          name="fuelType"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="ios-select appearance-none pl-9 pr-9 cursor-pointer"
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.value}
            </option>
          ))}
        </select>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-3 flex items-center"
          style={{ color: 'var(--ios-secondary)' }}
        >
          <ChevronDown size={16} />
        </span>
      </div>
    );
  }

  return (
    <select
      id={id}
      name="fuelType"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="fuel-select"
    >
      <button type="button" className="fuel-select-trigger">
        <selectedcontent />
      </button>

      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          <span
            aria-hidden="true"
            className="fuel-opt-badge"
            style={{ backgroundColor: `${opt.accent}1a`, color: opt.accent }}
          >
            <Fuel size={15} />
          </span>
          <span className="fuel-opt-main">
            <span className="fuel-opt-name">
              {opt.value}
              <span className="visually-hidden">. </span>
            </span>
            <span className="fuel-opt-sub">
              {opt.brand} • {opt.spec}
            </span>
          </span>
        </option>
      ))}
    </select>
  );
}
