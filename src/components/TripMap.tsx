import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import type { FuelLog, GeoPoint } from '../types/models';

export interface ColoredRouteSegment {
  coords: [number, number][];
  color: string;
}

interface TripMapProps {
  points?: GeoPoint[];
  polylineCoords?: [number, number][];
  coloredSegments?: ColoredRouteSegment[];
  fuelStations?: FuelLog[];
  liveMarker?: { lat: number; lng: number } | null;
  heightClass?: string;
  interactive?: boolean;
  paused?: boolean;
}

const LIGHT_TILE_URL =
  'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
const DARK_TILE_URL =
  'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';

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

    const initialUrl = detectDarkTheme() ? DARK_TILE_URL : LIGHT_TILE_URL;
    const tileLayer = L.tileLayer(initialUrl, {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 20,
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

  // Swap tile theme seamlessly when user switches Light / Dark theme
  useEffect(() => {
    if (!tileLayerRef.current) return;
    tileLayerRef.current.setUrl(isDark ? DARK_TILE_URL : LIGHT_TILE_URL);
  }, [isDark]);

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

    const boundsCoords: [number, number][] = [...coords];

    if (coords.length >= 2) {
      // Soft indigo under-glow to blend route into Beatchis Midnight Indigo & Slate theme
      L.polyline(coords, {
        color: isDark ? '#818cf8' : '#4f46e5',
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
          color: isDark ? '#818cf8' : '#4f46e5',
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

    for (const st of fuelStations) {
      if (typeof st.lat === 'number' && typeof st.lng === 'number') {
        boundsCoords.push([st.lat, st.lng]);
        L.circleMarker([st.lat, st.lng], {
          radius: 6,
          fillColor: '#f59e0b',
          color: '#FFFFFF',
          weight: 2,
          fillOpacity: 1,
        })
          .bindPopup(
            `<b>${st.stationName || st.fuelType}</b><br/>${st.liters.toFixed(1)} L`
          )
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
  }, [points, polylineCoords, coloredSegments, fuelStations, liveMarker, paused, isVisible, isDark]);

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
