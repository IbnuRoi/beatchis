import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import type {
  ActiveTripState,
  AppSettings,
  ExpenseLog,
  FuelLog,
  Reminder,
  SyncMutation,
  TripRecord,
  Vehicle,
} from '../types/models';

const TOKEN_PREF_KEY = 'beatchis_bearer_token';
const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

function buildApiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

async function getStoredBearerToken(): Promise<string | null> {
  if (!Capacitor.isNativePlatform() && !API_BASE) return null;
  try {
    const { value } = await Preferences.get({ key: TOKEN_PREF_KEY });
    return value ?? null;
  } catch {
    return null;
  }
}

async function setStoredBearerToken(token: string | null): Promise<void> {
  if (!Capacitor.isNativePlatform() && !API_BASE) return;
  try {
    if (token) {
      await Preferences.set({ key: TOKEN_PREF_KEY, value: token });
    } else {
      await Preferences.remove({ key: TOKEN_PREF_KEY });
    }
  } catch {
    // Ignore storage errors
  }
}

export interface AuthMeResponse {
  authenticated: boolean;
  method?: 'session' | 'bearer' | 'cf-access';
  subject?: string;
  configured: boolean;
}

export interface CloudSnapshotResponse {
  vehicles: Vehicle[];
  fuelLogs: FuelLog[];
  expenses: ExpenseLog[];
  trips: TripRecord[];
  reminders: Reminder[];
  activeVehicleId: string | null;
  activeTrip: ActiveTripState | null;
  settings: Partial<AppSettings> | null;
  serverTime: string;
}

export class ApiHttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const token = await getStoredBearerToken();
  const res = await fetch(buildApiUrl(url), {
    credentials: 'include',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      // ignore non-JSON error
    }
    throw new ApiHttpError(res.status, message);
  }

  return (await res.json()) as T;
}

export function fetchAuthMe(): Promise<AuthMeResponse> {
  return apiFetch<AuthMeResponse>('/api/auth/me', { method: 'GET' });
}

export async function loginWithPassword(password: string): Promise<{
  authenticated: boolean;
  method: 'session' | 'bearer';
  subject: string;
}> {
  const res = await apiFetch<{
    authenticated: boolean;
    method: 'session';
    subject: string;
    token?: string;
  }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });

  if (res.token) {
    await setStoredBearerToken(res.token);
  }

  return {
    authenticated: res.authenticated,
    method: Capacitor.isNativePlatform() ? 'bearer' : res.method,
    subject: res.subject,
  };
}

export async function logoutSession(): Promise<{ ok: boolean }> {
  await setStoredBearerToken(null);
  return apiFetch('/api/auth/logout', { method: 'POST' });
}

export function fetchCloudSnapshot(): Promise<CloudSnapshotResponse> {
  return apiFetch<CloudSnapshotResponse>('/api/snapshot', { method: 'GET' });
}

export function pushSyncMutations(
  mutations: SyncMutation[]
): Promise<{ ok: boolean; applied: number; serverTime: string }> {
  return apiFetch('/api/sync', {
    method: 'POST',
    body: JSON.stringify({ mutations }),
  });
}

export function pushMetaValue(
  key: 'activeVehicleId' | 'activeTrip' | 'settings',
  value: unknown
): Promise<{ ok: boolean; serverTime: string }> {
  return apiFetch('/api/meta', {
    method: 'PUT',
    body: JSON.stringify({ key, value }),
  });
}

export function replaceAllCloudData(data: {
  vehicles: Vehicle[];
  fuelLogs: FuelLog[];
  expenses: ExpenseLog[];
  trips: TripRecord[];
  reminders: Reminder[];
}): Promise<{ ok: boolean; serverTime: string }> {
  return apiFetch('/api/replace-all', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export function clearAllCloudData(): Promise<{ ok: boolean; serverTime: string }> {
  return apiFetch('/api/clear-all', { method: 'DELETE' });
}
