import { Capacitor, registerPlugin } from '@capacitor/core';
import type { BackgroundGeolocationPlugin } from '@capacitor-community/background-geolocation';

const BackgroundGeolocation =
  registerPlugin<BackgroundGeolocationPlugin>('BackgroundGeolocation');

export interface LocationSample {
  latitude: number;
  longitude: number;
  accuracy: number;
  speed: number | null;
  altitude: number | null;
  timestamp: number;
}

export interface WatchHandle {
  stop: () => Promise<void>;
}

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

function sanitizeSpeed(speed: unknown): number | null {
  return typeof speed === 'number' && Number.isFinite(speed) && speed >= 0
    ? speed
    : null;
}

export async function getCurrentPositionSample(
  timeoutMs = 10000
): Promise<LocationSample | null> {
  if (Capacitor.isNativePlatform()) {
    return new Promise((resolve) => {
      let settled = false;
      let watcherId: string | null = null;
      const finish = (sample: LocationSample | null) => {
        if (settled) return;
        settled = true;
        if (watcherId) {
          void BackgroundGeolocation.removeWatcher({ id: watcherId });
        }
        resolve(sample);
      };

      const timer = window.setTimeout(() => finish(null), timeoutMs);

      void BackgroundGeolocation.addWatcher(
        {
          requestPermissions: true,
          stale: true,
          distanceFilter: 0,
        },
        (location, error) => {
          window.clearTimeout(timer);
          if (error || !location) {
            finish(null);
            return;
          }
          finish({
            latitude: location.latitude,
            longitude: location.longitude,
            accuracy: location.accuracy ?? 20,
            speed: sanitizeSpeed(location.speed),
            altitude:
              typeof location.altitude === 'number' ? location.altitude : null,
            timestamp: location.time ?? Date.now(),
          });
        }
      )
        .then((id) => {
          watcherId = id;
          if (settled) {
            void BackgroundGeolocation.removeWatcher({ id });
          }
        })
        .catch(() => {
          window.clearTimeout(timer);
          finish(null);
        });
    });
  }

  if (!('geolocation' in navigator)) return null;

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          speed: sanitizeSpeed(pos.coords.speed),
          altitude: pos.coords.altitude,
          timestamp: pos.timestamp || Date.now(),
        });
      },
      () => resolve(null),
      { enableHighAccuracy: true, maximumAge: 0, timeout: timeoutMs }
    );
  });
}

export async function startLocationWatcher(
  options: {
    maximumAgeMs: number;
    distanceFilterMeters?: number;
  },
  onSample: (sample: LocationSample) => void,
  onError: (message: string) => void
): Promise<WatchHandle> {
  if (Capacitor.isNativePlatform()) {
    const watcherId = await BackgroundGeolocation.addWatcher(
      {
        backgroundTitle: 'Beatchis merekam trip GPS',
        backgroundMessage:
          'Pelacakan kecepatan & rute berjalan di latar belakang meski layar mati.',
        requestPermissions: true,
        stale: false,
        // Use 0 (kCLDistanceFilterNone on iOS) so CLLocation.speed streams in real time
        distanceFilter: options.distanceFilterMeters ?? 0,
      },
      (location, error) => {
        if (error) {
          if (error.code === 'NOT_AUTHORIZED') {
            onError(
              'Izin lokasi latar belakang ditolak. Aktifkan "Selalu" di Pengaturan iOS > Beatchis.'
            );
          } else {
            onError(error.message || 'Gangguan pembacaan GPS native.');
          }
          return;
        }
        if (!location) return;
        onSample({
          latitude: location.latitude,
          longitude: location.longitude,
          accuracy: location.accuracy ?? 15,
          speed: sanitizeSpeed(location.speed),
          altitude:
            typeof location.altitude === 'number' ? location.altitude : null,
          timestamp: location.time ?? Date.now(),
        });
      }
    );

    return {
      stop: async () => {
        await BackgroundGeolocation.removeWatcher({ id: watcherId });
      },
    };
  }

  if (!('geolocation' in navigator)) {
    onError('Browser tidak mendukung GPS / Geolocation.');
    return { stop: async () => {} };
  }

  const watchId = navigator.geolocation.watchPosition(
    (pos) => {
      onSample({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        speed: sanitizeSpeed(pos.coords.speed),
        altitude: pos.coords.altitude,
        timestamp: pos.timestamp || Date.now(),
      });
    },
    (err) => {
      if (err.code === err.PERMISSION_DENIED) {
        onError('Izin lokasi ditolak. Aktifkan lokasi di pengaturan Safari/Chrome.');
      } else if (err.code === err.POSITION_UNAVAILABLE) {
        onError('Sinyal GPS belum tersedia. Coba bergerak ke area terbuka.');
      } else {
        onError('Waktu tunggu sinyal GPS habis, mencoba ulang...');
      }
    },
    {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 15000,
    }
  );

  return {
    stop: async () => {
      navigator.geolocation.clearWatch(watchId);
    },
  };
}
