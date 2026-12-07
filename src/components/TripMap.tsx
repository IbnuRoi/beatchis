import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { TRACKING_CONFIG } from '../tracking/config';
import { haversineMeters } from '../tracking/filter';
import type { FuelLog, GeoPoint } from '../types/models';

export interface ColoredRouteSegment {
  coords: [number, number][];
  color: string;
}

export interface DebugMapOverlay {
  showRaw: boolean;
  showFiltered: boolean;
  showSnapped: boolean;
  rawPoints: GeoPoint[];
  filteredPoints: GeoPoint[];
  snappedCoords: [number, number][];
}

interface TripMapProps {
  points?: GeoPoint[];
  polylineCoords?: [number, number][];
  coloredSegments?: ColoredRouteSegment[];
  routeColor?: string;
  debugOverlay?: DebugMapOverlay;
  fuelStations?: FuelLog[];
  liveMarker?: { lat: number; lng: number } | null;
  heightClass?: string;
  interactive?: boolean;
  paused?: boolean;
}

const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

function detectDarkTheme(): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  const metaContent =
    document.querySelector('meta[name="color-scheme"]')?.getAttribute('content') ?? '';
  if (metaContent === 'dark') return true;
  if (metaContent === 'light') return false;
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function TripMap({
  points,
  polylineCoords,
  coloredSegments,
  routeColor,
  debugOverlay,
  fuelStations = [],
  liveMarker,
  heightClass = 'h-64',
  interactive = true,
  paused = false,
}: TripMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const [isDark, setIsDark] = useState<boolean>(detectDarkTheme);
  const [isVisible, setIsVisible] = useState(
    () => typeof document === 'undefined' || document.visibilityState === 'visible'
  );

  // Track Beatchis light/dark theme changes dynamically
  useEffect(() => {
    const syncTheme = () => setIsDark(detectDarkTheme());
    syncTheme();

    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', syncTheme);

    const meta = document.querySelector('meta[name="color-scheme"]');
    let observer: MutationObserver | null = null;
    if (meta) {
      observer = new MutationObserver(syncTheme);
      observer.observe(meta, { attributes: true, attributeFilter: ['content'] });
    }

    return () => {
      mq.removeEventListener('change', syncTheme);
      observer?.disconnect();
    };
  }, []);

  // Pause Leaflet redraws when off-screen or tab/screen is hidden to save battery & heat
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let offScreen = false;
    const syncVisibility = () => {
      setIsVisible(!offScreen && document.visibilityState === 'visible');
    };

    const onDocVis = () => syncVisibility();
    document.addEventListener('visibilitychange', onDocVis);

    const onContentVis = (e: Event) => {
      const skipped = (e as Event & { skipped?: boolean }).skipped;
      offScreen = Boolean(skipped);
      syncVisibility();
    };
    el.addEventListener('contentvisibilityautostatechange', onContentVis);

    let observer: IntersectionObserver | null = null;
    if (!('contentVisibility' in document.documentElement.style)) {
      observer = new IntersectionObserver(
        (entries) => {
          offScreen = !entries[0]?.isIntersecting;
          syncVisibility();
        },
        { rootMargin: '150px' }
      );
      observer.observe(el);
    }

    return () => {
      document.removeEventListener('visibilitychange', onDocVis);
      el.removeEventListener('contentvisibilityautostatechange', onContentVis);
      observer?.disconnect();
    };
  }, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: [-6.2297, 106.8295],
      zoom: 13,
      zoomControl: interactive,
      dragging: interactive,
      scrollWheelZoom: interactive,
      attributionControl: true,
    });

    const tileLayer = L.tileLayer(OSM_TILE_URL, {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    tileLayerRef.current = tileLayer;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      layerGroupRef.current = null;
    };
  }, [interactive]);

  useEffect(() => {
    if (paused || !isVisible) return;
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    map.invalidateSize({ pan: false });
    group.clearLayers();

    const coords: [number, number][] =
      polylineCoords && polylineCoords.length > 0
        ? polylineCoords
        : (points ?? []).map((p) => [p.lat, p.lng]);

    const boundsCoords: [number, number][] = [];

    if (debugOverlay) {
      const samplePoints = (pts: GeoPoint[]): GeoPoint[] => {
        const cap = TRACKING_CONFIG.debugMaxRenderedPointMarkers;
        if (pts.length <= cap) return pts;
        const step = (pts.length - 1) / (cap - 1);
        const out: GeoPoint[] = [];
        for (let i = 0; i < cap; i++) {
          out.push(pts[Math.round(i * step)]);
        }
        return out;
      };

      if (debugOverlay.showRaw && debugOverlay.rawPoints.length > 0) {
        const rawLine = debugOverlay.rawPoints.map((p): [number, number] => [p.lat, p.lng]);
        boundsCoords.push(...rawLine);
        if (rawLine.length >= 2) {
          L.polyline(rawLine, {
            color: '#ef4444',
            weight: 2.5,
            opacity: 0.75,
            dashArray: '5, 5',
          }).addTo(group);
        }
        for (const [idx, p] of samplePoints(debugOverlay.rawPoints).entries()) {
          L.circleMarker([p.lat, p.lng], {
            radius: 3.5,
            fillColor: '#ef4444',
            color: '#ffffff',
            weight: 1,
            fillOpacity: 0.9,
          })
            .bindPopup(
              `<b>Raw #${idx + 1}</b><br/>Accuracy: ±${
                typeof p.accuracy === 'number' ? Math.round(p.accuracy) : '—'
              } m`
            )
            .addTo(group);
        }
      }

      if (debugOverlay.showFiltered && debugOverlay.filteredPoints.length > 0) {
        const filtLine = debugOverlay.filteredPoints.map((p): [number, number] => [p.lat, p.lng]);
        boundsCoords.push(...filtLine);
        if (filtLine.length >= 2) {
          L.polyline(filtLine, {
            color: '#3b82f6',
            weight: 4,
            opacity: 0.9,
            lineJoin: 'round',
          }).addTo(group);
        }
        for (const [idx, p] of samplePoints(debugOverlay.filteredPoints).entries()) {
          L.circleMarker([p.lat, p.lng], {
            radius: 4,
            fillColor: '#3b82f6',
            color: '#ffffff',
            weight: 1.5,
            fillOpacity: 0.95,
          })
            .bindPopup(
              `<b>Filtered #${idx + 1}</b><br/>Accuracy: ±${
                typeof p.accuracy === 'number' ? Math.round(p.accuracy) : '—'
              } m`
            )
            .addTo(group);
        }
      }

      if (debugOverlay.showSnapped && debugOverlay.snappedCoords.length >= 2) {
        boundsCoords.push(...debugOverlay.snappedCoords);
        L.polyline(debugOverlay.snappedCoords, {
          color: '#10b981',
          weight: 5,
          opacity: 0.92,
          lineJoin: 'round',
        })
          .bindPopup('Jalur Snapped (Jalan Raya)')
          .addTo(group);
      }
    } else if (coords.length >= 2) {
      boundsCoords.push(...coords);
      // Soft under-glow to blend route into Beatchis Midnight Indigo & Slate theme
      const activePrimaryColor = routeColor ?? (isDark ? '#818cf8' : '#4f46e5');
      L.polyline(coords, {
        color: activePrimaryColor,
        weight: 10,
        opacity: isDark ? 0.28 : 0.18,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(group);

      if (coloredSegments && coloredSegments.length > 0) {
        for (const seg of coloredSegments) {
          if (seg.coords.length >= 2) {
            L.polyline(seg.coords, {
              color: seg.color,
              weight: 5,
              opacity: 0.94,
              lineJoin: 'round',
              lineCap: 'round',
            }).addTo(group);
          }
        }
      } else {
        L.polyline(coords, {
          color: activePrimaryColor,
          weight: 5,
          opacity: 0.94,
          lineJoin: 'round',
          lineCap: 'round',
        }).addTo(group);
      }

      // Start marker
      L.circleMarker(coords[0], {
        radius: 7,
        fillColor: '#10b981',
        color: '#FFFFFF',
        weight: 2.5,
        fillOpacity: 1,
      })
        .bindPopup('Titik Mulai')
        .addTo(group);

      // End marker (if not actively live-tracking with separate marker)
      if (!liveMarker) {
        L.circleMarker(coords[coords.length - 1], {
          radius: 7,
          fillColor: '#ef4444',
          color: '#FFFFFF',
          weight: 2.5,
          fillOpacity: 1,
        })
          .bindPopup('Titik Selesai')
          .addTo(group);
      }
    } else {
      boundsCoords.push(...coords);
    }

    if (liveMarker) {
      boundsCoords.push([liveMarker.lat, liveMarker.lng]);
      L.circleMarker([liveMarker.lat, liveMarker.lng], {
        radius: 16,
        fillColor: isDark ? '#818cf8' : '#4f46e5',
        color: 'transparent',
        fillOpacity: 0.25,
      }).addTo(group);
      L.circleMarker([liveMarker.lat, liveMarker.lng], {
        radius: 8,
        fillColor: isDark ? '#818cf8' : '#4f46e5',
        color: '#FFFFFF',
        weight: 3,
        fillOpacity: 1,
      })
        .bindPopup('Lokasi Real-Time')
        .addTo(group);
    }

    const isNearRoute = (lat: number, lng: number): boolean => {
      if (coords.length === 0) return true;
      const maxDistM = TRACKING_CONFIG.maxMapFuelStationDistanceMeters;
      // Sample route coordinates if very long to keep map render instant on iPhone
      const step = coords.length > 200 ? Math.ceil(coords.length / 200) : 1;
      for (let i = 0; i < coords.length; i += step) {
        if (haversineMeters(coords[i][0], coords[i][1], lat, lng) <= maxDistM) {
          return true;
        }
      }
      const last = coords[coords.length - 1];
      return haversineMeters(last[0], last[1], lat, lng) <= maxDistM;
    };

    for (const st of fuelStations) {
      if (
        typeof st.lat === 'number' &&
        typeof st.lng === 'number' &&
        Number.isFinite(st.lat) &&
        Number.isFinite(st.lng) &&
        isNearRoute(st.lat, st.lng)
      ) {
        // Never expand trip route bounds to distant fuel logs when a route or live marker exists
        if (coords.length === 0 && !liveMarker) {
          boundsCoords.push([st.lat, st.lng]);
        }
        const popupNode = document.createElement('div');
        const stationTitleEl = document.createElement('b');
        stationTitleEl.textContent = st.stationName || st.fuelType;
        popupNode.appendChild(stationTitleEl);
        popupNode.appendChild(document.createElement('br'));
        popupNode.appendChild(document.createTextNode(`${st.liters.toFixed(1)} L`));

        L.circleMarker([st.lat, st.lng], {
          radius: 6,
          fillColor: '#f59e0b',
          color: '#FFFFFF',
          weight: 2,
          fillOpacity: 1,
        })
          .bindPopup(popupNode)
          .addTo(group);
      }
    }

    if (liveMarker && coords.length < 2) {
      map.setView([liveMarker.lat, liveMarker.lng], 16, { animate: true });
    } else if (liveMarker) {
      map.panTo([liveMarker.lat, liveMarker.lng], { animate: true });
    } else if (boundsCoords.length >= 2) {
      map.fitBounds(L.latLngBounds(boundsCoords), { padding: [26, 26], maxZoom: 15 });
    } else if (boundsCoords.length === 1) {
      map.setView(boundsCoords[0], 15);
    }
  }, [points, polylineCoords, coloredSegments, routeColor, debugOverlay, fuelStations, liveMarker, paused, isVisible, isDark]);

  return (
    <div
      ref={containerRef}
      className={`w-full ${heightClass} rounded-2xl overflow-hidden border beatchis-map ${
        isDark ? 'beatchis-map-dark' : 'beatchis-map-light'
      }`}
      style={{
        borderColor: 'var(--ios-card-border)',
        contentVisibility: 'auto',
        containIntrinsicSize: 'auto none auto 256px',
      }}
    />
  );
}
