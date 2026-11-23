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
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const [isVisible, setIsVisible] = useState(
    () => typeof document === 'undefined' || document.visibilityState === 'visible'
  );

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

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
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

    const boundsCoords: [number, number][] = [...coords];

    if (coords.length >= 2) {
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
          color: '#4f46e5',
          weight: 5,
          opacity: 0.92,
          lineJoin: 'round',
        }).addTo(group);
      }

      // Start marker
      L.circleMarker(coords[0], {
        radius: 7,
        fillColor: '#047857',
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
          fillColor: '#dc2626',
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
        fillColor: '#4f46e5',
        color: 'transparent',
        fillOpacity: 0.22,
      }).addTo(group);
      L.circleMarker([liveMarker.lat, liveMarker.lng], {
        radius: 8,
        fillColor: '#4f46e5',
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
          fillColor: '#d97706',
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
  }, [points, polylineCoords, coloredSegments, fuelStations, liveMarker, paused, isVisible]);

  return (
    <div
      ref={containerRef}
      className={`w-full ${heightClass} rounded-2xl overflow-hidden border`}
      style={{
        borderColor: 'var(--ios-card-border)',
        contentVisibility: 'auto',
        containIntrinsicSize: 'auto none auto 256px',
      }}
    />
  );
}
