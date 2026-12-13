import { useMemo } from 'react';
import { Bike, Car, ChevronDown } from 'lucide-react';
import type { Vehicle } from '../types/models';
import { supportsCustomBaseSelect } from '../utils/selectSupport';

interface VehicleDropdownProps {
  vehicles: Vehicle[];
  activeVehicleId: string;
  onSelect: (id: string) => void;
}

export function VehicleDropdown({
  vehicles,
  activeVehicleId,
  onSelect,
}: VehicleDropdownProps) {
  const supportsBaseSelect = useMemo(() => supportsCustomBaseSelect(), []);

  if (vehicles.length === 0) return null;

  const activeVehicle =
    vehicles.find((v) => v.id === activeVehicleId) ?? vehicles[0];

  if (!supportsBaseSelect) {
    return (
      <div className="relative inline-flex items-center">
        <label htmlFor="vehicle-switcher" className="visually-hidden">
          Pilih Kendaraan
        </label>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-3 flex items-center"
          style={{ color: 'var(--ios-blue)' }}
        >
          {activeVehicle?.type === 'motorcycle' ? <Bike size={15} /> : <Car size={15} />}
        </span>
        <select
          id="vehicle-switcher"
          name="vehicle"
          value={activeVehicleId}
          onChange={(e) => onSelect(e.target.value)}
          className="appearance-none rounded-full text-[13px] font-semibold cursor-pointer py-1.5 min-h-[36px] max-w-[190px] truncate outline-none transition-colors"
          style={{
            paddingLeft: '34px',
            paddingRight: '28px',
            backgroundColor: 'var(--ios-fill)',
            border: '1px solid var(--nav-border)',
            color: 'var(--ios-blue)',
            WebkitTextFillColor: 'var(--ios-blue)',
            opacity: 1,
          }}
        >
          {vehicles.map((v) => (
            <option
              key={v.id}
              value={v.id}
              style={{
                backgroundColor: 'var(--ios-card)',
                color: 'var(--ios-label)',
              }}
            >
              {v.name}
            </option>
          ))}
        </select>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-2.5 flex items-center"
          style={{ color: 'var(--ios-blue)' }}
        >
          <ChevronDown size={14} />
        </span>
      </div>
    );
  }

  return (
    <div className="relative">
      <label htmlFor="vehicle-switcher" className="visually-hidden">
        Pilih Kendaraan
      </label>
      <select
        id="vehicle-switcher"
        name="vehicle"
        value={activeVehicleId}
        onChange={(e) => onSelect(e.target.value)}
        className="vehicle-select"
      >
        <button type="button" className="vehicle-select-trigger">
          <selectedcontent />
        </button>
        {vehicles.map((v) => (
          <option key={v.id} value={v.id}>
            <span className="vehicle-opt-icon" aria-hidden="true">
              {v.type === 'motorcycle' ? <Bike size={15} /> : <Car size={15} />}
            </span>
            <span className="vehicle-opt-body">
              <span className="vehicle-opt-title">
                {v.name}
                <span className="visually-hidden">. </span>
              </span>
              <span className="vehicle-opt-meta">
                {v.plateNumber || v.brandModel} • {v.fuelType}
              </span>
            </span>
          </option>
        ))}
      </select>
    </div>
  );
}
