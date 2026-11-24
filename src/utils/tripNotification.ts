import { LocalNotifications } from '@capacitor/local-notifications';
import type { ActiveTripState } from '../types/models';
import { formatDuration, formatIDR, formatNumber } from './calculations';
import { isNativeApp } from './locationProvider';

export const TRIP_NOTIFICATION_ID = 1001;
const ACTION_TYPE_RECORDING = 'BEATCHIS_TRIP_RECORDING';
const ACTION_TYPE_PAUSED = 'BEATCHIS_TRIP_PAUSED';

let actionsRegistered = false;

async function ensureActionsRegistered(): Promise<void> {
  if (!isNativeApp() || actionsRegistered) return;
  try {
    await LocalNotifications.registerActionTypes({
      types: [
        {
          id: ACTION_TYPE_RECORDING,
          iosHiddenPreviewsShowTitle: true,
          iosHiddenPreviewsShowSubtitle: true,
          iosHiddenPreviewsBodyPlaceholder: 'Pelacakan trip Beatchis sedang berjalan',
          actions: [
            {
              id: 'pause',
              title: 'Jeda',
              foreground: false,
            },
            {
              id: 'finish',
              title: 'Selesai',
              foreground: true,
              destructive: true,
            },
          ],
        },
        {
          id: ACTION_TYPE_PAUSED,
          iosHiddenPreviewsShowTitle: true,
          iosHiddenPreviewsShowSubtitle: true,
          iosHiddenPreviewsBodyPlaceholder: 'Pelacakan trip Beatchis sedang dijeda',
          actions: [
            {
              id: 'resume',
              title: 'Lanjutkan',
              foreground: false,
            },
            {
              id: 'finish',
              title: 'Selesai',
              foreground: true,
              destructive: true,
            },
          ],
        },
      ],
    });
    actionsRegistered = true;
  } catch {
    // Ignore on platforms where action registration is unavailable
  }
}

export async function ensureTripNotificationPermission(): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    await ensureActionsRegistered();
    const current = await LocalNotifications.checkPermissions();
    if (current.display === 'granted') {
      return true;
    }
    const requested = await LocalNotifications.requestPermissions();
    return requested.display === 'granted';
  } catch {
    return false;
  }
}

export interface SyncTripNotificationOptions {
  trip: ActiveTripState;
  elapsedSec: number;
  estFuelLiters: number;
  estCost: number;
  silentUpdate?: boolean;
}

export async function syncTripNotification({
  trip,
  elapsedSec,
  estFuelLiters,
  estCost,
  silentUpdate = true,
}: SyncTripNotificationOptions): Promise<void> {
  if (!isNativeApp()) return;
  try {
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') return;

    await ensureActionsRegistered();

    const isRecording = trip.status === 'recording';
    const distText = formatNumber(trip.distanceKm, 2);
    const durText = formatDuration(elapsedSec);
    const speedText = Math.round(isRecording ? trip.currentSpeedKmh : 0);
    const fuelText = formatNumber(estFuelLiters, 2);
    const costText = formatIDR(estCost);

    const statusLabel = isRecording ? 'Trip Aktif' : 'Trip Dijeda';
    const title = `${statusLabel} • ${trip.title}`;
    const body = `${distText} km  •  ${durText}  •  ${speedText} km/j\nBBM ~${fuelText} L (${costText})`;

    await LocalNotifications.schedule({
      notifications: [
        {
          id: TRIP_NOTIFICATION_ID,
          title,
          body,
          actionTypeId: isRecording ? ACTION_TYPE_RECORDING : ACTION_TYPE_PAUSED,
          threadIdentifier: 'beatchis-active-trip',
          relevanceScore: 1,
          interruptionLevel: silentUpdate ? 'passive' : 'active',
          ongoing: true,
          autoCancel: false,
          extra: {
            tripId: trip.id,
            status: trip.status,
          },
        },
      ],
    });
  } catch {
    // Non-fatal: trip recording must continue even if OS blocks notifications
  }
}

export async function clearTripNotification(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await LocalNotifications.cancel({
      notifications: [{ id: TRIP_NOTIFICATION_ID }],
    });
  } catch {
    // Ignore
  }
  try {
    await LocalNotifications.removeDeliveredNotificationsById({
      ids: [TRIP_NOTIFICATION_ID],
    });
  } catch {
    // Ignore
  }
}

export interface TripNotificationActionHandlers {
  onPause: () => void;
  onResume: () => void;
  onFinish: () => void;
  onTap: () => void;
}

export async function subscribeTripNotificationActions(
  handlers: TripNotificationActionHandlers
): Promise<() => void> {
  if (!isNativeApp()) return () => {};
  await ensureActionsRegistered();
  const handle = await LocalNotifications.addListener(
    'localNotificationActionPerformed',
    (event) => {
      switch (event.actionId) {
        case 'pause':
          handlers.onPause();
          break;
        case 'resume':
          handlers.onResume();
          break;
        case 'finish':
          handlers.onFinish();
          break;
        case 'tap':
          handlers.onTap();
          break;
        default:
          break;
      }
    }
  );
  return () => {
    void handle.remove();
  };
}
