import { Hono } from 'hono';
import { cors } from 'hono/cors';
import {
  checkLoginRateLimit,
  clearSessionCookie,
  recordLoginFailure,
  requireAuth,
  resetLoginFailures,
  resolveAuthStatus,
  setSessionCookie,
  signSessionToken,
  verifyAdminPassword,
} from './auth';
import {
  applySyncMutations,
  clearAllDataInD1,
  fetchSnapshot,
  replaceAllDataInD1,
  upsertMetaValue,
} from './db';
import type {
  Env,
  ExpenseLog,
  FuelLog,
  Reminder,
  SyncMutation,
  TripRecord,
  Vehicle,
} from './types';

const app = new Hono<{ Bindings: Env }>();

const ALLOWED_NATIVE_ORIGINS = new Set([
  'capacitor://localhost',
  'ionic://localhost',
  'http://localhost',
  'https://localhost',
  'http://localhost:5173',
  'http://127.0.0.1:8787',
]);

app.use(
  '/api/*',
  cors({
    origin: (origin) => {
      if (!origin) return '*';
      return ALLOWED_NATIVE_ORIGINS.has(origin) ? origin : '';
    },
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
    maxAge: 86400,
  })
);

app.get('/api/health', (c) => {
  return c.json({ ok: true, service: 'beatchis-api', time: new Date().toISOString() });
});

app.get('/api/auth/me', async (c) => {
  const status = await resolveAuthStatus(c);
  return c.json(status);
});

app.post('/api/auth/login', async (c) => {
  if (!c.env.ADMIN_PASSWORD || !c.env.AUTH_SECRET) {
    return c.json(
      { error: 'ADMIN_PASSWORD atau AUTH_SECRET belum dikonfigurasi di server.' },
      500
    );
  }

  const rateLimit = await checkLoginRateLimit(c.env.DB);
  if (rateLimit.blocked) {
    return c.json(
      {
        error: `Terlalu banyak percobaan gagal. Coba lagi dalam ${rateLimit.retryAfterSec} detik.`,
      },
      429
    );
  }

  let body: { password?: string } = {};
  try {
    body = await c.req.json<{ password?: string }>();
  } catch {
    return c.json({ error: 'Body JSON tidak valid.' }, 400);
  }

  const password = typeof body.password === 'string' ? body.password : '';
  const valid = await verifyAdminPassword(password, c.env);
  if (!valid) {
    await recordLoginFailure(c.env.DB);
    return c.json({ error: 'Password salah.' }, 401);
  }

  await resetLoginFailures(c.env.DB);
  const token = await signSessionToken(c.env.AUTH_SECRET, 'owner');
  setSessionCookie(c, token);

  return c.json({
    authenticated: true,
    method: 'session',
    subject: 'owner',
    token,
  });
});

app.post('/api/auth/logout', (c) => {
  clearSessionCookie(c);
  return c.json({ ok: true });
});

// All data routes require valid authentication
app.use('/api/snapshot', requireAuth);
app.use('/api/sync', requireAuth);
app.use('/api/meta', requireAuth);
app.use('/api/replace-all', requireAuth);
app.use('/api/clear-all', requireAuth);

app.get('/api/snapshot', async (c) => {
  const snapshot = await fetchSnapshot(c.env.DB);
  return c.json(snapshot);
});

app.post('/api/sync', async (c) => {
  const body = await c.req.json<{ mutations?: SyncMutation[] }>();
  const mutations = Array.isArray(body.mutations) ? body.mutations : [];
  const applied = await applySyncMutations(c.env.DB, mutations);
  return c.json({ ok: true, applied, serverTime: new Date().toISOString() });
});

app.put('/api/meta', async (c) => {
  const body = await c.req.json<{
    key?: 'activeVehicleId' | 'activeTrip' | 'settings';
    value?: unknown;
  }>();
  if (
    body.key !== 'activeVehicleId' &&
    body.key !== 'activeTrip' &&
    body.key !== 'settings'
  ) {
    return c.json({ error: 'Key meta tidak valid.' }, 400);
  }
  await upsertMetaValue(c.env.DB, body.key, body.value ?? null);
  return c.json({ ok: true, serverTime: new Date().toISOString() });
});

app.post('/api/replace-all', async (c) => {
  const body = await c.req.json<{
    vehicles?: Vehicle[];
    fuelLogs?: FuelLog[];
    expenses?: ExpenseLog[];
    trips?: TripRecord[];
    reminders?: Reminder[];
  }>();
  await replaceAllDataInD1(c.env.DB, {
    vehicles: Array.isArray(body.vehicles) ? body.vehicles : [],
    fuelLogs: Array.isArray(body.fuelLogs) ? body.fuelLogs : [],
    expenses: Array.isArray(body.expenses) ? body.expenses : [],
    trips: Array.isArray(body.trips) ? body.trips : [],
    reminders: Array.isArray(body.reminders) ? body.reminders : [],
  });
  return c.json({ ok: true, serverTime: new Date().toISOString() });
});

app.delete('/api/clear-all', async (c) => {
  await clearAllDataInD1(c.env.DB);
  return c.json({ ok: true, serverTime: new Date().toISOString() });
});

// Serve Vite PWA static assets for all non-API routes
app.all('*', (c) => {
  return c.env.ASSETS.fetch(c.req.raw);
});

export default app;
