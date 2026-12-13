import { useMemo } from 'react';
import { ChevronDown, Fuel } from 'lucide-react';
import { FUEL_OPTIONS } from '../utils/fuelPrices';
import { supportsCustomBaseSelect } from '../utils/selectSupport';

interface FuelTypeSelectProps {
  id: string;
  value: string;
  onChange: (next: string) => void;
}

export function FuelTypeSelect({ id, value, onChange }: FuelTypeSelectProps) {
  const supportsBaseSelect = useMemo(() => supportsCustomBaseSelect(), []);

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

  const activeOption = useMemo(
    () => options.find((o) => o.value === value) ?? options[0],
    [options, value]
  );

  if (!supportsBaseSelect) {
    return (
      <div className="relative flex items-center">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-2.5 w-7 h-7 rounded-lg flex items-center justify-center"
          style={{
            backgroundColor: `${activeOption?.accent ?? '#4f46e5'}1f`,
            color: activeOption?.accent ?? 'var(--ios-blue)',
          }}
        >
          <Fuel size={15} />
        </span>
        <select
          id={id}
          name="fuelType"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="ios-select appearance-none cursor-pointer font-semibold"
          style={{
            paddingLeft: '46px',
            paddingRight: '36px',
            color: 'var(--ios-label)',
            WebkitTextFillColor: 'var(--ios-label)',
            opacity: 1,
          }}
        >
          {options.map((opt) => (
            <option
              key={opt.value}
              value={opt.value}
              style={{
                backgroundColor: 'var(--ios-card)',
                color: 'var(--ios-label)',
              }}
            >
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
