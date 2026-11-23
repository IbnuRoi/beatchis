import type { Context, Next } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Env } from './types';

const SESSION_COOKIE = 'beatchis_session';
const SESSION_TTL_SEC = 60 * 60 * 24 * 30; // 30 hari
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_WINDOW_MS = 5 * 60 * 1000;

interface SessionPayload {
  sub: string;
  iat: number;
  exp: number;
}

export interface AuthStatus {
  authenticated: boolean;
  method?: 'session' | 'bearer' | 'cf-access';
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

export async function signSessionToken(secret: string, subject: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    sub: subject,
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
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64))) as SessionPayload;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export async function verifyAdminPassword(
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
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[1]))) as {
      aud?: string[] | string;
      exp?: number;
      email?: string;
    };

    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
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

export async function resolveAuthStatus(c: Context<{ Bindings: Env }>): Promise<AuthStatus> {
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
        subject: cfUser.email ?? 'owner',
        configured,
      };
    }
  }

  // 2. Check Authorization: Bearer token (used by Capacitor iOS native shell)
  const authHeader = c.req.header('Authorization');
  if (authHeader?.startsWith('Bearer ') && env.AUTH_SECRET) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) {
      const payload = await verifySessionToken(env.AUTH_SECRET, bearer);
      if (payload) {
        return {
          authenticated: true,
          method: 'bearer',
          subject: payload.sub,
          configured,
        };
      }
    }
  }

  // 3. Check signed HttpOnly session cookie
  const sessionToken = getCookie(c, SESSION_COOKIE);
  if (sessionToken && env.AUTH_SECRET) {
    const payload = await verifySessionToken(env.AUTH_SECRET, sessionToken);
    if (payload) {
      return {
        authenticated: true,
        method: 'session',
        subject: payload.sub,
        configured,
      };
    }
  }

  return { authenticated: false, configured };
}

export async function requireAuth(c: Context<{ Bindings: Env }>, next: Next) {
  const status = await resolveAuthStatus(c);
  if (!status.authenticated) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  await next();
}

export function setSessionCookie(c: Context<{ Bindings: Env }>, token: string): void {
  const isHttps = new URL(c.req.url).protocol === 'https:';
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isHttps,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_TTL_SEC,
  });
}

export function clearSessionCookie(c: Context<{ Bindings: Env }>): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/' });
}

interface RateLimitState {
  count: number;
  resetAt: number;
}

export async function checkLoginRateLimit(db: D1Database): Promise<{ blocked: boolean; retryAfterSec: number }> {
  const row = await db
    .prepare('SELECT value_json FROM app_meta WHERE key = ?')
    .bind('_auth_rate_limit')
    .first<{ value_json: string }>();

  if (!row) return { blocked: false, retryAfterSec: 0 };
  try {
    const state = JSON.parse(row.value_json) as RateLimitState;
    const now = Date.now();
    if (now > state.resetAt) return { blocked: false, retryAfterSec: 0 };
    if (state.count >= MAX_FAILED_ATTEMPTS) {
      return { blocked: true, retryAfterSec: Math.ceil((state.resetAt - now) / 1000) };
    }
    return { blocked: false, retryAfterSec: 0 };
  } catch {
    return { blocked: false, retryAfterSec: 0 };
  }
}

export async function recordLoginFailure(db: D1Database): Promise<void> {
  const now = Date.now();
  const row = await db
    .prepare('SELECT value_json FROM app_meta WHERE key = ?')
    .bind('_auth_rate_limit')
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
      'INSERT INTO app_meta (key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at'
    )
    .bind('_auth_rate_limit', JSON.stringify(next), new Date().toISOString())
    .run();
}

export async function resetLoginFailures(db: D1Database): Promise<void> {
  await db.prepare('DELETE FROM app_meta WHERE key = ?').bind('_auth_rate_limit').run();
}
