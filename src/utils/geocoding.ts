interface NominatimResponse {
  display_name?: string;
  address?: {
    road?: string;
    pedestrian?: string;
    suburb?: string;
    neighbourhood?: string;
    village?: string;
    town?: string;
    city_district?: string;
    city?: string;
    county?: string;
    state_district?: string;
  };
}

export function formatCoordFallback(lat: number, lng: number): string {
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
}

/**
 * Resolves a concise "Area, Street Name" label via OpenStreetMap Nominatim.
 * Falls back cleanly to coordinates when offline or rate-limited.
 */
export async function reverseGeocodeStreet(
  lat: number,
  lng: number,
  timeoutMs = 3500
): Promise<string> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return formatCoordFallback(lat, lng);
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
      lat
    )}&lon=${encodeURIComponent(lng)}&zoom=17&addressdetails=1&accept-language=id`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return formatCoordFallback(lat, lng);

    const data = (await res.json()) as NominatimResponse;
    const addr = data.address;
    if (addr) {
      const area =
        addr.city ||
        addr.town ||
        addr.city_district ||
        addr.county ||
        addr.state_district ||
        addr.suburb;
      const street =
        addr.road || addr.pedestrian || addr.neighbourhood || addr.village;
      const formatted = [area, street].filter(Boolean).join(', ');
      if (formatted) return formatted;
    }

    if (data.display_name) {
      const shortParts = data.display_name
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean)
        .slice(0, 2);
      if (shortParts.length > 0) return shortParts.join(', ');
    }
  } catch {
    // Offline or timeout — return coordinate fallback
  }

  return formatCoordFallback(lat, lng);
}

export function suggestTripTitle(date = new Date()): string {
  const hour = date.getHours();
  if (hour >= 5 && hour < 11) return 'Perjalanan Pagi';
  if (hour >= 11 && hour < 15) return 'Perjalanan Siang';
  if (hour >= 15 && hour < 19) return 'Perjalanan Sore';
  return 'Perjalanan Malam';
}
