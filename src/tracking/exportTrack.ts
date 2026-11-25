import type { GeoPoint } from '../types/models.ts';
import type { FilterStats } from './filter.ts';

export interface ExportTrackPayload {
  title: string;
  startedAtIso: string;
  distanceKm: number;
  rawPoints: GeoPoint[];
  filteredPoints: GeoPoint[];
  snappedCoords: [number, number][];
  filterStats?: FilterStats;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatTrackPointsGpx(points: GeoPoint[]): string {
  return points
    .map((p) => {
      const ele =
        typeof p.altitude === 'number' && Number.isFinite(p.altitude)
          ? `<ele>${p.altitude.toFixed(1)}</ele>`
          : '';
      const time = Number.isFinite(p.timestamp)
        ? `<time>${new Date(p.timestamp).toISOString()}</time>`
        : '';
      const acc =
        typeof p.accuracy === 'number' && Number.isFinite(p.accuracy)
          ? `<extensions><accuracy>${p.accuracy.toFixed(1)}</accuracy></extensions>`
          : '';
      return `      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lng.toFixed(6)}">${ele}${time}${acc}</trkpt>`;
    })
    .join('\n');
}

export function buildTripGpx(payload: ExportTrackPayload): string {
  const safeTitle = escapeXml(payload.title || 'Beatchis Trip');
  const tracks: string[] = [];

  if (payload.snappedCoords.length >= 2) {
    const pts = payload.snappedCoords
      .map(
        ([lat, lng]) =>
          `      <trkpt lat="${lat.toFixed(6)}" lon="${lng.toFixed(6)}"></trkpt>`
      )
      .join('\n');
    tracks.push(
      `  <trk>\n    <name>${safeTitle} (Snapped)</name>\n    <trkseg>\n${pts}\n    </trkseg>\n  </trk>`
    );
  }

  if (payload.filteredPoints.length > 0) {
    tracks.push(
      `  <trk>\n    <name>${safeTitle} (Filtered)</name>\n    <trkseg>\n${formatTrackPointsGpx(payload.filteredPoints)}\n    </trkseg>\n  </trk>`
    );
  }

  if (payload.rawPoints.length > 0) {
    tracks.push(
      `  <trk>\n    <name>${safeTitle} (Raw)</name>\n    <trkseg>\n${formatTrackPointsGpx(payload.rawPoints)}\n    </trkseg>\n  </trk>`
    );
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Beatchis GPS Tracker" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${safeTitle}</name>
    <time>${escapeXml(payload.startedAtIso)}</time>
  </metadata>
${tracks.join('\n')}
</gpx>
`;
}

export function buildTripGeoJson(payload: ExportTrackPayload): string {
  const features: unknown[] = [];

  if (payload.snappedCoords.length >= 2) {
    features.push({
      type: 'Feature',
      properties: {
        layer: 'snapped',
        title: payload.title,
        distanceKm: payload.distanceKm,
      },
      geometry: {
        type: 'LineString',
        coordinates: payload.snappedCoords.map(([lat, lng]) => [lng, lat]),
      },
    });
  }

  if (payload.filteredPoints.length >= 2) {
    features.push({
      type: 'Feature',
      properties: {
        layer: 'filtered',
        title: payload.title,
        pointCount: payload.filteredPoints.length,
        filterStats: payload.filterStats ?? null,
      },
      geometry: {
        type: 'LineString',
        coordinates: payload.filteredPoints.map((p) => [p.lng, p.lat]),
      },
    });
  }

  if (payload.rawPoints.length >= 2) {
    features.push({
      type: 'Feature',
      properties: {
        layer: 'raw',
        title: payload.title,
        pointCount: payload.rawPoints.length,
      },
      geometry: {
        type: 'LineString',
        coordinates: payload.rawPoints.map((p) => [p.lng, p.lat]),
      },
    });
  }

  payload.rawPoints.forEach((p, idx) => {
    features.push({
      type: 'Feature',
      properties: {
        layer: 'raw_point',
        index: idx + 1,
        accuracyMeters: p.accuracy ?? null,
        speedMs: p.speed ?? null,
        timestamp: new Date(p.timestamp).toISOString(),
      },
      geometry: {
        type: 'Point',
        coordinates: [p.lng, p.lat],
      },
    });
  });

  payload.filteredPoints.forEach((p, idx) => {
    features.push({
      type: 'Feature',
      properties: {
        layer: 'filtered_point',
        index: idx + 1,
        accuracyMeters: p.accuracy ?? null,
        speedMs: p.speed ?? null,
        timestamp: new Date(p.timestamp).toISOString(),
      },
      geometry: {
        type: 'Point',
        coordinates: [p.lng, p.lat],
      },
    });
  });

  return JSON.stringify(
    {
      type: 'FeatureCollection',
      features,
    },
    null,
    2
  );
}

export async function exportTextFile(
  filename: string,
  content: string,
  mimeType: string
): Promise<'shared' | 'downloaded'> {
  if (typeof navigator !== 'undefined' && typeof File !== 'undefined' && navigator.share) {
    try {
      const file = new File([content], filename, { type: mimeType });
      if (!navigator.canShare || navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: filename,
          files: [file],
        });
        return 'shared';
      }
    } catch {
      // Fall back to anchor download if share sheet cancelled or file share unsupported
    }
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  return 'downloaded';
}
