import { Hono } from 'hono';
import { cors } from 'hono/cors';
import {
  authenticateWithCredentials,
  checkLoginRateLimit,
  clearSessionCookie,
  getConfiguredAdminUsername,
  recordLoginFailure,
  requireAdmin,
  requireAuth,
  resetLoginFailures,
  resolveAuthStatus,
  revokeCurrentSession,
  setSessionCookie,
  signSessionToken,
  type HonoBindings,
} from './auth';
import {
  applySyncMutations,
  clearAllDataInD1,
  clearLogsInD1,
  createUserInD1,
  deleteUserInD1,
  fetchSnapshot,
  getAdminOverview,
  replaceAllDataInD1,
  runRetentionCleanup,
  saveRetentionPolicy,
  updateUserInD1,
  upsertMetaValue,
} from './db';
import type {
  Env,
  RetentionPolicy,
} from './types';
import {
  validateMetaValueSize,
  validateReplaceAllBody,
  validateSyncMutations,
} from './validation';

const app = new Hono<HonoBindings>();

const PROD_NATIVE_ORIGINS = new Set([
  'capacitor://localhost',
  'ionic://localhost',
  'https://localhost',
]);

const DEV_ONLY_ORIGINS = new Set([
  'http://localhost',
  'http://localhost:5173',
  'http://127.0.0.1:8787',
]);

app.use('/api/*', async (c, next) => {
  await next();
  c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('Cache-Control', 'no-store');
  c.header('X-Frame-Options', 'DENY');
});

app.use(
  '/api/*',
  cors({
    origin: (origin, c) => {
      if (!origin) return '';
      try {
        const selfOrigin = new URL(c.req.url).origin;
        if (origin === selfOrigin) return origin;
      } catch {
        // ignore URL parse error
      }
      if (PROD_NATIVE_ORIGINS.has(origin)) return origin;
      if (c.env.ENVIRONMENT !== 'production' && DEV_ONLY_ORIGINS.has(origin)) {
        return origin;
      }
      return '';
    },
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Beatchis-Client'],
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

  let body: { username?: string; password?: string } = {};
  try {
    body = await c.req.json<{ username?: string; password?: string }>();
  } catch {
    return c.json({ error: 'Body JSON tidak valid.' }, 400);
  }

  const rawUsername =
    typeof body.username === 'string' && body.username.trim().length > 0
      ? body.username
      : getConfiguredAdminUsername(c.env);
  const password = typeof body.password === 'string' ? body.password : '';

  const clientIp = c.req.header('CF-Connecting-IP') ?? 'unknown';
  const rateLimit = await checkLoginRateLimit(c.env.DB, rawUsername, clientIp);
  if (rateLimit.blocked) {
    return c.json(
      {
        error: `Terlalu banyak percobaan gagal. Coba lagi dalam ${rateLimit.retryAfterSec} detik.`,
      },
      429
    );
  }

  const user = await authenticateWithCredentials(c.env.DB, c.env, rawUsername, password);
  if (!user) {
    await recordLoginFailure(c.env.DB, rawUsername, clientIp);
    return c.json({ error: 'Username atau password salah, atau akun dinonaktifkan.' }, 401);
  }

  await resetLoginFailures(c.env.DB, rawUsername, clientIp);
  const token = await signSessionToken(c.env.AUTH_SECRET, {
    id: user.id,
    username: user.username,
    displayName: user.display_name,
    role: user.role,
    tokenVersion: user.token_version,
  });
  setSessionCookie(c, token);
  const requestOrigin = c.req.header('Origin') ?? '';
  const isCapacitorClient =
    c.req.header('X-Beatchis-Client') === 'capacitor' ||
    PROD_NATIVE_ORIGINS.has(requestOrigin);

  return c.json({
    authenticated: true,
    method: 'session',
    userId: user.id,
    username: user.username,
    displayName: user.display_name,
    role: user.role,
    subject: user.display_name,
    ...(isCapacitorClient ? { token } : {}),
  });
});

app.post('/api/auth/logout', async (c) => {
  await revokeCurrentSession(c);
  clearSessionCookie(c);
  return c.json({ ok: true });
});

// All data & admin routes require valid authentication
app.use('/api/snapshot', requireAuth);
app.use('/api/sync', requireAuth);
app.use('/api/meta', requireAuth);
app.use('/api/replace-all', requireAuth);
app.use('/api/clear-logs', requireAuth);
app.use('/api/clear-all', requireAuth);
app.use('/api/admin/*', requireAuth, requireAdmin);

app.get('/api/snapshot', async (c) => {
  const userId = c.get('authUser').userId!;
  const snapshot = await fetchSnapshot(c.env.DB, userId);
  return c.json(snapshot);
});

app.post('/api/sync', async (c) => {
  const userId = c.get('authUser').userId!;
  let body: { mutations?: unknown } = {};
  try {
    body = await c.req.json<{ mutations?: unknown }>();
  } catch {
    return c.json({ error: 'Body JSON tidak valid.' }, 400);
  }
  const validated = validateSyncMutations(body.mutations ?? []);
  if (!validated.ok) {
    return c.json({ error: validated.error }, 400);
  }
  const applied = await applySyncMutations(c.env.DB, userId, validated.mutations);
  return c.json({ ok: true, applied, serverTime: new Date().toISOString() });
});

app.put('/api/meta', async (c) => {
  const userId = c.get('authUser').userId!;
  let body: {
    key?: 'activeVehicleId' | 'activeTrip' | 'settings';
    value?: unknown;
  } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Body JSON tidak valid.' }, 400);
  }
  if (
    body.key !== 'activeVehicleId' &&
    body.key !== 'activeTrip' &&
    body.key !== 'settings'
  ) {
    return c.json({ error: 'Key meta tidak valid.' }, 400);
  }
  if (!validateMetaValueSize(body.value)) {
    return c.json({ error: 'Ukuran data meta melebihi batas aman.' }, 400);
  }
  await upsertMetaValue(c.env.DB, userId, body.key, body.value ?? null);
  return c.json({ ok: true, serverTime: new Date().toISOString() });
});

app.post('/api/replace-all', async (c) => {
  const userId = c.get('authUser').userId!;
  let body: unknown = null;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Body JSON tidak valid.' }, 400);
  }
  const validated = validateReplaceAllBody(body);
  if (!validated.ok) {
    return c.json({ error: validated.error }, 400);
  }
  await replaceAllDataInD1(c.env.DB, userId, validated.data);
  return c.json({ ok: true, serverTime: new Date().toISOString() });
});

app.delete('/api/clear-logs', async (c) => {
  const userId = c.get('authUser').userId!;
  await clearLogsInD1(c.env.DB, userId);
  return c.json({ ok: true, serverTime: new Date().toISOString() });
});

app.delete('/api/clear-all', async (c) => {
  const userId = c.get('authUser').userId!;
  await clearAllDataInD1(c.env.DB, userId);
  return c.json({ ok: true, serverTime: new Date().toISOString() });
});

// ---------- Admin Endpoints (Haudi / role === 'admin') ----------

app.get('/api/admin/overview', async (c) => {
  const overview = await getAdminOverview(c.env.DB);
  return c.json(overview);
});

app.post('/api/admin/users', async (c) => {
  let body: { username?: string; displayName?: string; password?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Body JSON tidak valid.' }, 400);
  }
  try {
    const user = await createUserInD1(c.env.DB, {
      username: body.username ?? '',
      displayName: body.displayName ?? '',
      password: body.password ?? '',
    });
    return c.json({ user }, 201);
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Gagal membuat user baru.' },
      400
    );
  }
});

app.patch('/api/admin/users/:id', async (c) => {
  const id = c.req.param('id');
  let body: {
    displayName?: string;
    isActive?: boolean;
    password?: string;
    revokeSessions?: boolean;
  } = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Body JSON tidak valid.' }, 400);
  }
  try {
    await updateUserInD1(c.env.DB, id, body);
    return c.json({ ok: true });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Gagal memperbarui user.' },
      400
    );
  }
});

app.delete('/api/admin/users/:id', async (c) => {
  const id = c.req.param('id');
  try {
    await deleteUserInD1(c.env.DB, id);
    return c.json({ ok: true });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Gagal menghapus user.' },
      400
    );
  }
});

app.put('/api/admin/retention', async (c) => {
  let body: Partial<RetentionPolicy> = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Body JSON tidak valid.' }, 400);
  }
  const policy = await saveRetentionPolicy(c.env.DB, body);
  return c.json({ policy });
});

app.post('/api/admin/retention/run', async (c) => {
  const result = await runRetentionCleanup(c.env.DB, true);
  return c.json(result);
});

// Serve Vite PWA static assets for all non-API routes
app.all('*', (c) => {
  return c.env.ASSETS.fetch(c.req.raw);
});

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runRetentionCleanup(env.DB, false));
  },
};
