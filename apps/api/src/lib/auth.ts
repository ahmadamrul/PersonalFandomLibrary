import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';

/* ------------------------------------------------------------------ */
/* Private-mode password auth (round 3) — see docs/PRIVATE_AUTH.md.   */
/*                                                                     */
/* Passwords are stored ONLY as scrypt hashes, never plaintext.       */
/* Sessions are stateless HMAC-SHA256 tokens in an HttpOnly cookie.    */
/* ------------------------------------------------------------------ */

export const SESSION_COOKIE = 'pfl_session';
// 30 days, in seconds (also used as the cookie Max-Age).
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const SALT_BYTES = 16;

export function isPasswordEnabled(): boolean {
  return config.privatePasswordHash !== undefined && config.privatePasswordHash !== '';
}

/** Hash a password for PFL_PRIVATE_PASSWORD_HASH. Format: `scrypt:<salt-hex>:<hash-hex>`. */
export function hashPassword(password: string): string {
  const salt = randomBytes(SALT_BYTES);
  const hash = scryptSync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;
}

/** Constant-time check of a password against a stored `scrypt:...` hash. False for any malformed input. */
export function verifyPassword(password: string, stored: string): boolean {
  try {
    const parts = stored.split(':');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const salt = Buffer.from(parts[1] ?? '', 'hex');
    const expected = Buffer.from(parts[2] ?? '', 'hex');
    if (salt.length !== SALT_BYTES || expected.length !== SCRYPT_KEYLEN) return false;
    const actual = scryptSync(password, salt, SCRYPT_KEYLEN, {
      N: SCRYPT_N,
      r: SCRYPT_R,
      p: SCRYPT_P,
    });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/**
 * Secret that signs session tokens. Explicit PFL_AUTH_SECRET wins. When
 * unset it is derived from the password hash, so rotating the password
 * invalidates every session. When no password is configured at all the
 * fallback is a fixed dev-only value — it is never used to protect
 * anything, because without a password hash the API is open anyway.
 * NEVER use the dev fallback in production.
 */
export function getAuthSecret(): string {
  if (config.authSecret !== undefined && config.authSecret !== '') return config.authSecret;
  const hash = config.privatePasswordHash;
  if (hash !== undefined && hash !== '') {
    return createHmac('sha256', hash).update('pfl-auth-secret-v1').digest('hex');
  }
  return 'pfl-dev-secret-do-not-use-in-production';
}

/** Create a session token: base64url(payload).base64url(HMAC-SHA256(payload)). */
export function createSessionToken(
  secret: string,
  ttlSeconds: number = SESSION_TTL_SECONDS,
): string {
  const payload = Buffer.from(
    JSON.stringify({ u: 'pfl', exp: Math.floor(Date.now() / 1000) + ttlSeconds }),
    'utf8',
  ).toString('base64url');
  const sig = createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

/** Verify a session token (signature + expiry). Any malformed token is invalid. */
export function verifySessionToken(token: string, secret: string): boolean {
  try {
    const dot = token.indexOf('.');
    if (dot <= 0) return false;
    const payload = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    const expected = createHmac('sha256', secret).update(payload).digest();
    const actual = Buffer.from(sig, 'base64url');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return false;
    const parsed: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof parsed !== 'object' || parsed === null) return false;
    const { u, exp } = parsed as { u?: unknown; exp?: unknown };
    if (u !== 'pfl' || typeof exp !== 'number') return false;
    return exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

/** Extract the session token from a raw Cookie header value. */
export function parseSessionCookie(cookieHeader: string | undefined): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    if (part.slice(0, eq).trim() === SESSION_COOKIE) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return undefined;
}

export function buildSessionCookie(token: string): string {
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (config.cookieSecure) attrs.push('Secure');
  return attrs.join('; ');
}

export function buildClearedSessionCookie(): string {
  const attrs = [`${SESSION_COOKIE}=`, 'HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=0'];
  if (config.cookieSecure) attrs.push('Secure');
  return attrs.join('; ');
}

/* ------------------------------------------------------------------ */
/* Login rate limiting (simple in-memory guard, per process)           */
/*                                                                     */
/* Max 5 failed logins per IP per 60-second window, then 429 until    */
/* the window passes. A successful login clears the counter. This is  */
/* a best-effort guard, not a distributed lockout — it resets on      */
/* restart and does not survive multiple API processes.                */
/* ------------------------------------------------------------------ */

const LOGIN_WINDOW_MS = 60_000;
const LOGIN_MAX_FAILURES = 5;

interface LoginAttempt {
  failures: number;
  windowStart: number;
}

const loginAttempts = new Map<string, LoginAttempt>();

export function isLoginRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry) return false;
  if (now - entry.windowStart >= LOGIN_WINDOW_MS) {
    loginAttempts.delete(ip);
    return false;
  }
  return entry.failures >= LOGIN_MAX_FAILURES;
}

export function recordFailedLogin(ip: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.windowStart >= LOGIN_WINDOW_MS) {
    loginAttempts.set(ip, { failures: 1, windowStart: now });
    return;
  }
  entry.failures += 1;
}

export function resetLoginAttempts(ip: string): void {
  loginAttempts.delete(ip);
}

/** Test helper: drop all rate-limit state. */
export function resetAllLoginAttempts(): void {
  loginAttempts.clear();
}
