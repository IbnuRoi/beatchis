import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import type {
  ActiveTripState,
  AdminOverviewData,
  AdminUserSummary,
  AppSettings,
  ExpenseLog,
  FuelLog,
  Reminder,
  RetentionCleanupResult,
  RetentionPolicy,
  SyncMutation,
  TripRecord,
  UserRole,
  Vehicle,
} from '../types/models';

const TOKEN_PREF_KEY = 'beatchis_bearer_token';
const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

function buildApiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

async function getStoredBearerToken(): Promise<string | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    const { value } = await Preferences.get({ key: TOKEN_PREF_KEY });
    return value ?? null;
  } catch {
    return null;
  }
}

async function setStoredBearerToken(token: string | null): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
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
  userId?: string;
  username?: string;
  displayName?: string;
  role?: UserRole;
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
  const isNative = Capacitor.isNativePlatform();
  const token = isNative ? await getStoredBearerToken() : null;
  const res = await fetch(buildApiUrl(url), {
    credentials: 'include',
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(isNative ? { 'X-Beatchis-Client': 'capacitor' } : {}),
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

export async function loginWithPassword(
  username: string,
  password: string
): Promise<{
  authenticated: boolean;
  method: 'session' | 'bearer';
  userId: string;
  username: string;
  displayName: string;
  role: UserRole;
  subject: string;
}> {
  const res = await apiFetch<{
    authenticated: boolean;
    method: 'session';
    userId: string;
    username: string;
    displayName: string;
    role: UserRole;
    subject: string;
    token?: string;
  }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });

  if (Capacitor.isNativePlatform() && res.token) {
    await setStoredBearerToken(res.token);
  }

  return {
    authenticated: res.authenticated,
    method: Capacitor.isNativePlatform() ? 'bearer' : res.method,
    userId: res.userId,
    username: res.username,
    displayName: res.displayName,
    role: res.role,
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

export function clearLogsCloudData(): Promise<{ ok: boolean; serverTime: string }> {
  return apiFetch('/api/clear-logs', { method: 'DELETE' });
}

export function clearAllCloudData(): Promise<{ ok: boolean; serverTime: string }> {
  return apiFetch('/api/clear-all', { method: 'DELETE' });
}

// ---------- Admin Endpoints ----------

export function fetchAdminOverview(): Promise<AdminOverviewData> {
  return apiFetch<AdminOverviewData>('/api/admin/overview', { method: 'GET' });
}

export function createAdminUser(input: {
  username: string;
  displayName: string;
  password: string;
}): Promise<{ user: AdminUserSummary }> {
  return apiFetch<{ user: AdminUserSummary }>('/api/admin/users', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateAdminUser(
  userId: string,
  patch: {
    displayName?: string;
    isActive?: boolean;
    password?: string;
    revokeSessions?: boolean;
  }
): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function deleteAdminUser(userId: string): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
  });
}

export function updateAdminRetentionPolicy(
  policy: Partial<RetentionPolicy>
): Promise<{ policy: RetentionPolicy }> {
  return apiFetch<{ policy: RetentionPolicy }>('/api/admin/retention', {
    method: 'PUT',
    body: JSON.stringify(policy),
  });
}

export function runAdminRetentionCleanupNow(): Promise<RetentionCleanupResult> {
  return apiFetch<RetentionCleanupResult>('/api/admin/retention/run', {
    method: 'POST',
  });
}
