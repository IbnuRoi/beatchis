export interface FuelOptionMeta {
  value: string;
  brand: string;
  spec: string;
  accent: string;
  defaultPrice: number;
}

export const FUEL_OPTIONS: FuelOptionMeta[] = [
  { value: 'Pertalite (RON 90)', brand: 'Pertamina', spec: 'RON 90', accent: '#10b981', defaultPrice: 10000 },
  { value: 'Pertamax (RON 92)', brand: 'Pertamina', spec: 'RON 92', accent: '#3b82f6', defaultPrice: 12950 },
  { value: 'Pertamax Green 95', brand: 'Pertamina', spec: 'RON 95', accent: '#059669', defaultPrice: 13900 },
  { value: 'Pertamax Turbo (RON 98)', brand: 'Pertamina', spec: 'RON 98', accent: '#dc2626', defaultPrice: 14400 },
  { value: 'Shell Super', brand: 'Shell', spec: 'RON 92', accent: '#eab308', defaultPrice: 13350 },
  { value: 'Shell V-Power', brand: 'Shell', spec: 'RON 95', accent: '#f59e0b', defaultPrice: 14050 },
  { value: 'BP 92', brand: 'BP-AKR', spec: 'RON 92', accent: '#16a34a', defaultPrice: 13200 },
  { value: 'BP Ultimate', brand: 'BP-AKR', spec: 'RON 95', accent: '#0d9488', defaultPrice: 14050 },
  { value: 'Bio Solar', brand: 'Pertamina', spec: 'CN 48', accent: '#64748b', defaultPrice: 6800 },
  { value: 'Pertamina Dex', brand: 'Pertamina', spec: 'CN 53', accent: '#475569', defaultPrice: 14900 },
];

export const DEFAULT_FUEL_PRICES: Record<string, number> = Object.fromEntries(
  FUEL_OPTIONS.map((opt) => [opt.value, opt.defaultPrice])
);

export function getFuelPrice(
  fuelType: string,
  customPrices?: Record<string, number>
): number {
  const custom = customPrices?.[fuelType];
  if (typeof custom === 'number' && Number.isFinite(custom) && custom > 0) {
    return custom;
  }
  return DEFAULT_FUEL_PRICES[fuelType] ?? 12950;
}
