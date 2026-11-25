import { Capacitor, registerPlugin } from '@capacitor/core';
import type { BackgroundGeolocationPlugin } from '@capacitor-community/background-geolocation';
import { TRACKING_CONFIG } from '../tracking/config';

type ExtendedBackgroundGeolocationPlugin = BackgroundGeolocationPlugin & {
  getPermissionStatus?: () => Promise<{
    authorization: 'always' | 'whenInUse' | 'denied' | 'restricted' | 'notDetermined';
    precise: boolean;
  }>;
};

const BackgroundGeolocation =
  registerPlugin<ExtendedBackgroundGeolocationPlugin>('BackgroundGeolocation');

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

export type LocationAuthStatus =
  | 'always'
  | 'whenInUse'
  | 'denied'
  | 'restricted'
  | 'notDetermined'
  | 'unsupported';

export interface LocationPermissionReport {
  authorization: LocationAuthStatus;
  precise: boolean | null;
  platform: 'native-ios' | 'web';
}

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

function sanitizeSpeed(speed: unknown): number | null {
  return typeof speed === 'number' && Number.isFinite(speed) && speed >= 0
    ? speed
    : null;
}

export async function checkLocationPermissionStatus(
  lastAccuracyMeters?: number | null
): Promise<LocationPermissionReport> {
  if (Capacitor.isNativePlatform()) {
    try {
      if (typeof BackgroundGeolocation.getPermissionStatus === 'function') {
        const res = await BackgroundGeolocation.getPermissionStatus();
        return {
          authorization: res.authorization,
          precise: typeof res.precise === 'boolean' ? res.precise : null,
          platform: 'native-ios',
        };
      }
    } catch {
      // Fallback if native helper method is unavailable
    }

    const inferredPrecise =
      typeof lastAccuracyMeters === 'number'
        ? lastAccuracyMeters <= TRACKING_CONFIG.preciseLocationThresholdMeters
        : null;
    return {
      authorization: 'notDetermined',
      precise: inferredPrecise,
      platform: 'native-ios',
    };
  }

  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    return {
      authorization: 'unsupported',
      precise: null,
      platform: 'web',
    };
  }

  let auth: LocationAuthStatus = 'notDetermined';
  try {
    if ('permissions' in navigator && typeof navigator.permissions.query === 'function') {
      const status = await navigator.permissions.query({
        name: 'geolocation' as PermissionName,
      });
      if (status.state === 'granted') auth = 'whenInUse';
      else if (status.state === 'denied') auth = 'denied';
      else auth = 'notDetermined';
    }
  } catch {
    auth = 'notDetermined';
  }

  const inferredPrecise =
    typeof lastAccuracyMeters === 'number'
      ? lastAccuracyMeters <= TRACKING_CONFIG.preciseLocationThresholdMeters
      : null;

  return {
    authorization: auth,
    precise: inferredPrecise,
    platform: 'web',
  };
}

export async function openLocationSettings(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    await BackgroundGeolocation.openSettings();
    return true;
  } catch {
    return false;
  }
}

export async function getCurrentPositionSample(
  timeoutMs = TRACKING_CONFIG.positionTimeoutMs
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
          requestPermissions: TRACKING_CONFIG.requestPermissions,
          stale: TRACKING_CONFIG.staleSamples,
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
            accuracy: location.accuracy ?? 25,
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
      {
        enableHighAccuracy: TRACKING_CONFIG.enableHighAccuracy,
        maximumAge: TRACKING_CONFIG.maximumAgeMs,
        timeout: timeoutMs,
      }
    );
  });
}

export async function startLocationWatcher(
  options: {
    maximumAgeMs?: number;
    distanceFilterMeters?: number;
    timeoutMs?: number;
  },
  onSample: (sample: LocationSample) => void,
  onError: (message: string) => void
): Promise<WatchHandle> {
  if (Capacitor.isNativePlatform()) {
    const watcherId = await BackgroundGeolocation.addWatcher(
      {
        backgroundTitle: TRACKING_CONFIG.backgroundTitle,
        backgroundMessage: TRACKING_CONFIG.backgroundMessage,
        requestPermissions: TRACKING_CONFIG.requestPermissions,
        stale: TRACKING_CONFIG.staleSamples,
        distanceFilter:
          options.distanceFilterMeters ?? TRACKING_CONFIG.distanceFilterMeters,
      },
      (location, error) => {
        if (error) {
          if (error.code === 'NOT_AUTHORIZED') {
            onError(
              'Izin lokasi ditolak. Buka Pengaturan iOS > Beatchis > Lokasi lalu pilih "Selalu" dan aktifkan "Lokasi Tepat".'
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
          accuracy: location.accuracy ?? 20,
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
        onError('Izin lokasi ditolak. Aktifkan lokasi & Lokasi Tepat di pengaturan Safari/Chrome.');
      } else if (err.code === err.POSITION_UNAVAILABLE) {
        onError('Sinyal GPS belum tersedia. Coba bergerak ke area terbuka.');
      } else {
        onError('Waktu tunggu sinyal GPS habis, mencoba ulang...');
      }
    },
    {
      enableHighAccuracy: TRACKING_CONFIG.enableHighAccuracy,
      maximumAge: options.maximumAgeMs ?? TRACKING_CONFIG.maximumAgeMs,
      timeout: options.timeoutMs ?? TRACKING_CONFIG.positionTimeoutMs,
    }
  );

  return {
    stop: async () => {
      navigator.geolocation.clearWatch(watchId);
    },
  };
}
