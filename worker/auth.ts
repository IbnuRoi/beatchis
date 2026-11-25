import type { Context, Next } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Env, UserRole, UserRow } from './types';

const SESSION_COOKIE = 'beatchis_session';
const SESSION_TTL_SEC = 60 * 60 * 24 * 30; // 30 hari
const MAX_FAILED_ATTEMPTS = 5;
const MAX_IP_FAILED_ATTEMPTS = 20;
const LOCKOUT_WINDOW_MS = 5 * 60 * 1000;
const PBKDF2_ITERATIONS = 100_000;
export const ADMIN_OWNER_ID = 'admin-owner';

export type HonoBindings = {
  Bindings: Env;
  Variables: {
    authUser: AuthStatus;
  };
};

interface SessionPayload {
  sub: string;
  username: string;
  displayName: string;
  role: UserRole;
  ver: number;
  jti?: string;
  iat: number;
  exp: number;
}

export interface AuthStatus {
  authenticated: boolean;
  method?: 'session' | 'bearer' | 'cf-access';
  userId?: string;
  username?: string;
  displayName?: string;
  role?: UserRole;
  subject?: string;
  configured: boolean;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function sha256Bytes(text: string): Promise<Uint8Array> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return new Uint8Array(digest);
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function getHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
}

export function getConfiguredAdminUsername(env: Env): string {
  return normalizeUsername(env.ADMIN_USERNAME || 'haudi') || 'haudi';
}

export async function hashPassword(
  password: string,
  existingSaltB64?: string
): Promise<{ hash: string; salt: string }> {
  const saltBytes = existingSaltB64
    ? fromBase64Url(existingSaltB64)
    : crypto.getRandomValues(new Uint8Array(16));

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );

  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: saltBytes,
      iterations: PBKDF2_ITERATIONS,
    },
    keyMaterial,
    256
  );

  return {
    hash: toBase64Url(new Uint8Array(bits)),
    salt: toBase64Url(saltBytes),
  };
}

export async function verifyPasswordHash(
  password: string,
  expectedHash: string,
  salt: string
): Promise<boolean> {
  if (!expectedHash || !salt) return false;
  try {
    const { hash } = await hashPassword(password, salt);
    return constantTimeEqual(fromBase64Url(hash), fromBase64Url(expectedHash));
  } catch {
    return false;
  }
}

export async function signSessionToken(
  secret: string,
  user: { id: string; username: string; displayName: string; role: UserRole; tokenVersion: number }
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    sub: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    ver: user.tokenVersion,
    jti: crypto.randomUUID(),
    iat: now,
    exp: now + SESSION_TTL_SEC,
  };
  const payloadB64 = toBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const key = await getHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  return `${payloadB64}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifySessionToken(
  secret: string,
  token: string
): Promise<SessionPayload | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  try {
    const key = await getHmacKey(secret);
    const sigBytes = fromBase64Url(sigB64);
    const ok = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes,
      new TextEncoder().encode(payloadB64)
    );
    if (!ok) return null;
    const payload = JSON.parse(
      new TextDecoder().decode(fromBase64Url(payloadB64))
    ) as SessionPayload;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export async function verifyAdminSecretPassword(
  inputPassword: string,
  env: Env
): Promise<boolean> {
  const expected = env.ADMIN_PASSWORD;
  if (!expected) return false;
  const [inputHash, expectedHash] = await Promise.all([
    sha256Bytes(inputPassword),
    sha256Bytes(expected),
  ]);
  return constantTimeEqual(inputHash, expectedHash);
}

/**
 * Ensures the primary admin account ('admin-owner' / Haudi) exists in D1 `users` table
 * when authenticating against ADMIN_PASSWORD, and keeps secret updates compatible.
 */
export async function authenticateWithCredentials(
  db: D1Database,
  env: Env,
  rawUsername: string,
  password: string
): Promise<UserRow | null> {
  const username = normalizeUsername(rawUsername);
  if (!username || !password) return null;

  const adminUsername = getConfiguredAdminUsername(env);
  let row = await db
    .prepare('SELECT * FROM users WHERE username = ?')
    .bind(username)
    .first<UserRow>();

  // First-time lazy bootstrap for admin-owner ('Haudi')
  if (!row && username === adminUsername) {
    const validSecret = await verifyAdminSecretPassword(password, env);
    if (!validSecret) return null;

    const now = new Date().toISOString();
    const { hash, salt } = await hashPassword(password);
    await db
      .prepare(
        `INSERT INTO users (id, username, display_name, role, password_hash, password_salt, is_active, token_version, last_seen_at, created_at, updated_at)
         VALUES (?, ?, ?, 'admin', ?, ?, 1, 1, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           username = excluded.username,
           password_hash = excluded.password_hash,
           password_salt = excluded.password_salt,
           updated_at = excluded.updated_at`
      )
      .bind(ADMIN_OWNER_ID, adminUsername, 'Haudi', hash, salt, now, now, now)
      .run();

    row = await db
      .prepare('SELECT * FROM users WHERE id = ?')
      .bind(ADMIN_OWNER_ID)
      .first<UserRow>();
    return row ?? null;
  }

  if (!row || row.is_active !== 1) return null;

  const matchesStored = await verifyPasswordHash(password, row.password_hash, row.password_salt);
  if (matchesStored) {
    const now = new Date().toISOString();
    await db
      .prepare('UPDATE users SET last_seen_at = ? WHERE id = ?')
      .bind(now, row.id)
      .run();
    return row;
  }

  // Allow ADMIN_PASSWORD secret override for primary admin-owner
  if (row.id === ADMIN_OWNER_ID && (await verifyAdminSecretPassword(password, env))) {
    const now = new Date().toISOString();
    const { hash, salt } = await hashPassword(password);
    await db
      .prepare(
        'UPDATE users SET password_hash = ?, password_salt = ?, last_seen_at = ?, updated_at = ? WHERE id = ?'
      )
      .bind(hash, salt, now, now, row.id)
      .run();
    return row;
  }

  return null;
}

interface JwksKey extends JsonWebKey {
  kid?: string;
}

let cachedJwks: { keys: JwksKey[]; fetchedAt: number } | null = null;

async function verifyCloudflareAccessJwt(
  token: string,
  teamDomain: string,
  expectedAud: string,
  allowedEmail?: string
): Promise<{ email?: string } | null> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const header = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[0]))) as {
      kid?: string;
      alg?: string;
    };
    if (header.alg !== 'RS256') return null;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[1]))) as {
      aud?: string[] | string;
      exp?: number;
      iss?: string;
      email?: string;
    };

    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    if (payload.iss !== `https://${teamDomain}`) return null;
    const audList = Array.isArray(payload.aud) ? payload.aud : payload.aud ? [payload.aud] : [];
    if (!audList.includes(expectedAud)) return null;
    if (allowedEmail && payload.email?.toLowerCase() !== allowedEmail.toLowerCase()) {
      return null;
    }

    const now = Date.now();
    if (!cachedJwks || now - cachedJwks.fetchedAt > 10 * 60 * 1000) {
      const res = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`);
      if (!res.ok) return null;
      const body = (await res.json()) as { keys?: JwksKey[] };
      cachedJwks = { keys: body.keys ?? [], fetchedAt: now };
    }

    const jwk = cachedJwks.keys.find((k) => !header.kid || k.kid === header.kid);
    if (!jwk) return null;

    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const verified = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      fromBase64Url(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
    );
    return verified ? { email: payload.email } : null;
  } catch {
    return null;
  }
}

async function validateActiveUserFromPayload(
  db: D1Database,
  payload: SessionPayload,
  env: Env
): Promise<UserRow | null> {
  let row = await db
    .prepare('SELECT * FROM users WHERE id = ?')
    .bind(payload.sub)
    .first<UserRow>();

  // Legacy single-owner session compatibility: auto-provision admin-owner if token sub was 'owner'
  if (!row && payload.sub === 'owner' && env.ADMIN_PASSWORD) {
    const now = new Date().toISOString();
    const { hash, salt } = await hashPassword(env.ADMIN_PASSWORD);
    const adminUsername = getConfiguredAdminUsername(env);
    await db
      .prepare(
        `INSERT OR IGNORE INTO users (id, username, display_name, role, password_hash, password_salt, is_active, token_version, last_seen_at, created_at, updated_at)
         VALUES (?, ?, 'Haudi', 'admin', ?, ?, 1, 1, ?, ?, ?)`
      )
      .bind(ADMIN_OWNER_ID, adminUsername, hash, salt, now, now, now)
      .run();
    row = await db
      .prepare('SELECT * FROM users WHERE id = ?')
      .bind(ADMIN_OWNER_ID)
      .first<UserRow>();
    if (!row) return null;
    return row;
  }

  if (!row || row.is_active !== 1) return null;
  if (typeof payload.ver === 'number' && row.token_version !== payload.ver) return null;

  if (payload.jti) {
    try {
      const revoked = await db
        .prepare('SELECT jti FROM revoked_tokens WHERE jti = ?')
        .bind(payload.jti)
        .first<{ jti: string }>();
      if (revoked) return null;
    } catch {
      // Table may not exist before 0005 migration is applied
    }
  }

  // Throttle last_seen_at updates to once every 5 minutes
  const lastSeenMs = row.last_seen_at ? new Date(row.last_seen_at).getTime() : 0;
  if (Date.now() - lastSeenMs > 5 * 60_000) {
    await db
      .prepare('UPDATE users SET last_seen_at = ? WHERE id = ?')
      .bind(new Date().toISOString(), row.id)
      .run();
  }

  return row;
}

export async function resolveAuthStatus(c: Context<HonoBindings>): Promise<AuthStatus> {
  const env = c.env;
  const cfConfigured = Boolean(env.CF_ACCESS_TEAM_DOMAIN && env.CF_ACCESS_AUD);
  const passwordConfigured = Boolean(env.ADMIN_PASSWORD && env.AUTH_SECRET);
  const configured = cfConfigured || passwordConfigured;

  // 1. Check Cloudflare Zero Trust Access header if configured
  const cfJwt = c.req.header('Cf-Access-Jwt-Assertion');
  if (cfJwt && env.CF_ACCESS_TEAM_DOMAIN && env.CF_ACCESS_AUD) {
    const cfUser = await verifyCloudflareAccessJwt(
      cfJwt,
      env.CF_ACCESS_TEAM_DOMAIN,
      env.CF_ACCESS_AUD,
      env.ALLOWED_EMAIL
    );
    if (cfUser) {
      return {
        authenticated: true,
        method: 'cf-access',
        userId: ADMIN_OWNER_ID,
        username: getConfiguredAdminUsername(env),
        displayName: 'Haudi',
        role: 'admin',
        subject: cfUser.email ?? 'Haudi',
        configured,
      };
    }
  }

  // 2. Check Authorization: Bearer token (Capacitor iOS native)
  const authHeader = c.req.header('Authorization');
  if (authHeader?.startsWith('Bearer ') && env.AUTH_SECRET) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) {
      const payload = await verifySessionToken(env.AUTH_SECRET, bearer);
      if (payload) {
        const user = await validateActiveUserFromPayload(env.DB, payload, env);
        if (user) {
          return {
            authenticated: true,
            method: 'bearer',
            userId: user.id,
            username: user.username,
            displayName: user.display_name,
            role: user.role,
            subject: user.display_name,
            configured,
          };
        }
      }
    }
  }

  // 3. Check signed HttpOnly session cookie (PWA Web)
  const sessionToken = getCookie(c, SESSION_COOKIE);
  if (sessionToken && env.AUTH_SECRET) {
    const payload = await verifySessionToken(env.AUTH_SECRET, sessionToken);
    if (payload) {
      const user = await validateActiveUserFromPayload(env.DB, payload, env);
      if (user) {
        return {
          authenticated: true,
          method: 'session',
          userId: user.id,
          username: user.username,
          displayName: user.display_name,
          role: user.role,
          subject: user.display_name,
          configured,
        };
      }
    }
  }

  return { authenticated: false, configured };
}

export async function requireAuth(c: Context<HonoBindings>, next: Next) {
  const status = await resolveAuthStatus(c);
  if (!status.authenticated || !status.userId) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  c.set('authUser', status);
  await next();
}

export async function requireAdmin(c: Context<HonoBindings>, next: Next) {
  const authUser = c.get('authUser');
  if (!authUser?.authenticated || authUser.role !== 'admin') {
    return c.json({ error: 'Akses ditolak. Khusus Admin.' }, 403);
  }
  await next();
}

export function setSessionCookie(c: Context<HonoBindings>, token: string): void {
  const isHttps = new URL(c.req.url).protocol === 'https:';
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_SEC,
  });
}

export async function revokeCurrentSession(c: Context<HonoBindings>): Promise<void> {
  const secret = c.env.AUTH_SECRET;
  if (!secret) return;

  const tokens: string[] = [];
  const authHeader = c.req.header('Authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) tokens.push(bearer);
  }
  const cookieToken = getCookie(c, SESSION_COOKIE);
  if (cookieToken) tokens.push(cookieToken);

  for (const rawToken of tokens) {
    const payload = await verifySessionToken(secret, rawToken);
    if (payload?.jti) {
      try {
        await c.env.DB.prepare(
          'INSERT OR IGNORE INTO revoked_tokens (jti, expires_at) VALUES (?, ?)'
        )
          .bind(payload.jti, payload.exp)
          .run();
      } catch {
        // Ignore if table not yet migrated
      }
    }
  }
}

export function clearSessionCookie(c: Context<HonoBindings>): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

interface RateLimitState {
  count: number;
  resetAt: number;
}

function buildRateLimitKeys(scopeKey: string, clientIp?: string): { userKey: string; ipKey?: string } {
  const cleanUser = normalizeUsername(scopeKey) || 'global';
  const cleanIp = (clientIp ?? '').trim().slice(0, 64);
  if (!cleanIp || cleanIp === 'unknown') {
    return { userKey: `_auth_rate_limit:${cleanUser}` };
  }
  return {
    userKey: `_auth_rate_limit:ipuser:${cleanIp}:${cleanUser}`,
    ipKey: `_auth_rate_limit:ip:${cleanIp}`,
  };
}

async function readRateLimitEntry(
  db: D1Database,
  key: string,
  maxAttempts: number
): Promise<{ blocked: boolean; retryAfterSec: number }> {
  const row = await db
    .prepare('SELECT value_json FROM system_kv WHERE key = ?')
    .bind(key)
    .first<{ value_json: string }>();

  if (!row) return { blocked: false, retryAfterSec: 0 };
  try {
    const state = JSON.parse(row.value_json) as RateLimitState;
    const now = Date.now();
    if (now > state.resetAt) return { blocked: false, retryAfterSec: 0 };
    if (state.count >= maxAttempts) {
      return { blocked: true, retryAfterSec: Math.ceil((state.resetAt - now) / 1000) };
    }
    return { blocked: false, retryAfterSec: 0 };
  } catch {
    return { blocked: false, retryAfterSec: 0 };
  }
}

async function incrementRateLimitKey(db: D1Database, key: string): Promise<void> {
  const now = Date.now();
  const row = await db
    .prepare('SELECT value_json FROM system_kv WHERE key = ?')
    .bind(key)
    .first<{ value_json: string }>();

  let next: RateLimitState = { count: 1, resetAt: now + LOCKOUT_WINDOW_MS };
  if (row) {
    try {
      const prev = JSON.parse(row.value_json) as RateLimitState;
      if (now <= prev.resetAt) {
        next = { count: prev.count + 1, resetAt: prev.resetAt };
      }
    } catch {
      // reset state
    }
  }

  await db
    .prepare(
      'INSERT INTO system_kv (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at'
    )
    .bind(key, JSON.stringify(next), new Date().toISOString())
    .run();
}

export async function checkLoginRateLimit(
  db: D1Database,
  scopeKey = 'global',
  clientIp?: string
): Promise<{ blocked: boolean; retryAfterSec: number }> {
  const { userKey, ipKey } = buildRateLimitKeys(scopeKey, clientIp);
  const checks = [readRateLimitEntry(db, userKey, MAX_FAILED_ATTEMPTS)];
  if (ipKey) checks.push(readRateLimitEntry(db, ipKey, MAX_IP_FAILED_ATTEMPTS));
  const results = await Promise.all(checks);
  const blocked = results.find((r) => r.blocked);
  return blocked ?? { blocked: false, retryAfterSec: 0 };
}

export async function recordLoginFailure(
  db: D1Database,
  scopeKey = 'global',
  clientIp?: string
): Promise<void> {
  const { userKey, ipKey } = buildRateLimitKeys(scopeKey, clientIp);
  await incrementRateLimitKey(db, userKey);
  if (ipKey) {
    await incrementRateLimitKey(db, ipKey);
  }
}

export async function resetLoginFailures(
  db: D1Database,
  scopeKey = 'global',
  clientIp?: string
): Promise<void> {
  const { userKey } = buildRateLimitKeys(scopeKey, clientIp);
  await db.prepare('DELETE FROM system_kv WHERE key = ?').bind(userKey).run();
}
