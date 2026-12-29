import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, describe, expect, it, vi } from 'vitest';

// Round 3 — PFL_MODE + private password auth.
// Each scenario builds a fresh app with its own env + temp database:
// config is read at import time, so env vars are set BEFORE the dynamic
// import (same pattern as test-server.ts).

const apps: FastifyInstance[] = [];

afterAll(async () => {
  for (const app of apps) await app.close();
});

async function buildApp(env: Record<string, string | undefined>): Promise<FastifyInstance> {
  for (const key of [
    'PFL_MODE',
    'PFL_PRIVATE_PASSWORD_HASH',
    'PFL_AUTH_SECRET',
    'PFL_COOKIE_SECURE',
  ]) {
    delete process.env[key];
  }
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const dir = mkdtempSync(join(tmpdir(), 'pfl-api-auth-test-'));
  process.env.DATABASE_PATH = join(dir, 'test.db');
  process.env.STORAGE_ROOT = join(dir, 'storage');
  process.env.NODE_ENV = 'test';
  vi.resetModules();
  const { buildServer } = await import('../index.js');
  const app = await buildServer();
  await app.ready();
  apps.push(app);
  return app;
}

async function makeHash(password: string): Promise<string> {
  vi.resetModules();
  const { hashPassword } = await import('../lib/auth.js');
  return hashPassword(password);
}

function sessionCookieFrom(res: { headers: Record<string, unknown> }): string {
  const raw = res.headers['set-cookie'];
  const first = Array.isArray(raw) ? raw[0] : raw;
  expect(typeof first).toBe('string');
  return (first as string).split(';')[0] as string;
}

const PASSWORD = 'correct-horse-battery-staple';

describe('private mode, no password configured (dev stays open)', () => {
  it('serves the API openly and reports auth disabled', async () => {
    const app = await buildApp({});

    const works = await app.inject({ method: 'GET', url: '/api/works' });
    expect(works.statusCode).toBe(200);

    const notes = await app.inject({ method: 'GET', url: '/api/notes' });
    expect(notes.statusCode).toBe(200);

    const status = await app.inject({ method: 'GET', url: '/api/auth/status' });
    expect(status.statusCode).toBe(200);
    expect(status.json()).toEqual({ authenticated: false, passwordEnabled: false });

    // Login endpoint does not exist when no password is configured.
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'whatever' },
    });
    expect(login.statusCode).toBe(404);
  });
});

describe('private mode with password', () => {
  it('locks the API, accepts the right password, rejects the wrong one', async () => {
    const hash = await makeHash(PASSWORD);
    const app = await buildApp({ PFL_PRIVATE_PASSWORD_HASH: hash });

    // No session → 401 on protected routes, with the exact contract shape.
    const locked = await app.inject({ method: 'GET', url: '/api/works' });
    expect(locked.statusCode).toBe(401);
    expect(locked.json()).toEqual({ error: 'unauthorized' });

    // Dashboard is protected too, not just the list endpoints.
    const lockedDashboard = await app.inject({ method: 'GET', url: '/api/dashboard' });
    expect(lockedDashboard.statusCode).toBe(401);

    // Health stays public; auth status reports the lock.
    expect((await app.inject({ method: 'GET', url: '/api/health' })).statusCode).toBe(200);
    const status = await app.inject({ method: 'GET', url: '/api/auth/status' });
    expect(status.json()).toEqual({ authenticated: false, passwordEnabled: true });

    // Forged / garbage cookie → 401.
    const forged = await app.inject({
      method: 'GET',
      url: '/api/works',
      headers: { cookie: 'pfl_session=junk-token' },
    });
    expect(forged.statusCode).toBe(401);

    // Wrong password → 401, no cookie.
    const wrong = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'wrong-password' },
    });
    expect(wrong.statusCode).toBe(401);
    expect(wrong.headers['set-cookie']).toBeUndefined();

    // Right password → 200 + HttpOnly session cookie.
    const ok = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: PASSWORD },
    });
    expect(ok.statusCode).toBe(200);
    const cookie = sessionCookieFrom(ok);
    expect(cookie.startsWith('pfl_session=')).toBe(true);
    const setCookie = (
      Array.isArray(ok.headers['set-cookie'])
        ? ok.headers['set-cookie'][0]
        : ok.headers['set-cookie']
    ) as string;
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');

    // Session cookie unlocks reads and mutations.
    const authed = await app.inject({ method: 'GET', url: '/api/works', headers: { cookie } });
    expect(authed.statusCode).toBe(200);
    const authedNotes = await app.inject({ method: 'GET', url: '/api/notes', headers: { cookie } });
    expect(authedNotes.statusCode).toBe(200);

    const authedStatus = await app.inject({
      method: 'GET',
      url: '/api/auth/status',
      headers: { cookie },
    });
    expect(authedStatus.json()).toEqual({ authenticated: true, passwordEnabled: true });

    // Logout clears the cookie; afterwards the API is locked again.
    const logout = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { cookie },
    });
    expect(logout.statusCode).toBe(200);
    const cleared = (
      Array.isArray(logout.headers['set-cookie'])
        ? logout.headers['set-cookie'][0]
        : logout.headers['set-cookie']
    ) as string;
    expect(cleared).toContain('Max-Age=0');
    const relocked = await app.inject({ method: 'GET', url: '/api/works' });
    expect(relocked.statusCode).toBe(401);
  });

  it('rate-limits repeated failed logins with 429', async () => {
    const hash = await makeHash(PASSWORD);
    const app = await buildApp({ PFL_PRIVATE_PASSWORD_HASH: hash });

    for (let i = 0; i < 5; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { password: 'nope' },
      });
      expect(res.statusCode).toBe(401);
    }
    const limited = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'nope' },
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toEqual({ error: 'too_many_requests' });
  });

  it('keys the login rate limit on the forwarded client IP, not the proxy IP', async () => {
    // trustProxy + X-Forwarded-For (set by nginx): two different
    // client IPs must have separate buckets, so locking out one
    // attacker does not lock out every other client behind the proxy.
    const hash = await makeHash(PASSWORD);
    const app = await buildApp({ PFL_PRIVATE_PASSWORD_HASH: hash });

    for (let i = 0; i < 5; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { password: 'nope' },
        headers: { 'x-forwarded-for': '203.0.113.10' },
      });
      expect(res.statusCode).toBe(401);
    }
    const limited = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'nope' },
      headers: { 'x-forwarded-for': '203.0.113.10' },
    });
    expect(limited.statusCode).toBe(429);

    // A different client IP still has its own fresh budget.
    const other = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'nope' },
      headers: { 'x-forwarded-for': '198.51.100.20' },
    });
    expect(other.statusCode).toBe(401);
  });
});

describe('public mode', () => {
  it('serves public read-only endpoints and 404s everything private', async () => {
    const app = await buildApp({ PFL_MODE: 'public' });

    for (const url of [
      '/api/health',
      '/api/works',
      '/api/characters',
      '/api/universes',
      '/api/locations',
      '/api/organizations',
      '/api/events',
      '/api/wiki',
      '/api/search?q=test',
      '/api/graph',
      '/api/tags',
      '/api/genres',
    ]) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(200);
    }

    // Public dashboard: only public fields, private ones omitted.
    const dashboard = await app.inject({ method: 'GET', url: '/api/dashboard' });
    expect(dashboard.statusCode).toBe(200);
    const body = dashboard.json() as Record<string, unknown>;
    for (const key of ['works', 'characters', 'universes', 'events', 'recentlyAdded']) {
      expect(body).toHaveProperty(key);
    }
    for (const key of ['notes', 'discussions', 'theories', 'inProgress', 'completed']) {
      expect(body).not.toHaveProperty(key);
    }

    // Private read endpoints → 404 (must not reveal they exist).
    for (const url of [
      '/api/notes',
      '/api/theories',
      '/api/discussions',
      '/api/collections',
      '/api/progress',
      '/api/goals',
      '/api/pely/conversations',
      '/api/activity',
      '/api/insights',
      '/api/export',
      '/api/backup',
      '/api/attachments',
    ]) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(404);
    }

    // Mutations → 404 too (not 405: the route must look absent).
    for (const [method, url] of [
      ['POST', '/api/works'],
      ['POST', '/api/notes'],
      ['POST', '/api/pely/chat'],
      ['POST', '/api/import'],
      ['POST', '/api/attachments'],
    ] as const) {
      const res = await app.inject({ method, url, payload: {} });
      expect(res.statusCode).toBe(404);
    }

    // Auth: status reports disabled; login/logout do not exist.
    const status = await app.inject({ method: 'GET', url: '/api/auth/status' });
    expect(status.statusCode).toBe(200);
    expect(status.json()).toEqual({ authenticated: false, passwordEnabled: false });
    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: PASSWORD },
    });
    expect(login.statusCode).toBe(404);
    const logout = await app.inject({ method: 'POST', url: '/api/auth/logout' });
    expect(logout.statusCode).toBe(404);
  });

  it('ignores a configured password hash — public stays open', async () => {
    const hash = await makeHash(PASSWORD);
    const app = await buildApp({ PFL_MODE: 'public', PFL_PRIVATE_PASSWORD_HASH: hash });

    const works = await app.inject({ method: 'GET', url: '/api/works' });
    expect(works.statusCode).toBe(200);
    const notes = await app.inject({ method: 'GET', url: '/api/notes' });
    expect(notes.statusCode).toBe(404);
  });
});

describe('private mode with password — manual cast endpoints need a session', () => {
  it('POST manual + DELETE cast without a session -> 401', async () => {
    const hash = await makeHash(PASSWORD);
    const app = await buildApp({ PFL_PRIVATE_PASSWORD_HASH: hash });

    const manual = await app.inject({
      method: 'POST',
      url: '/api/works/sunshine-through-the-rain/cast/manual',
      payload: { name: 'X', characterName: 'Y' },
    });
    expect(manual.statusCode).toBe(401);

    const del = await app.inject({
      method: 'DELETE',
      url: '/api/works/sunshine-through-the-rain/cast/some-cast-id',
    });
    expect(del.statusCode).toBe(401);
  });
});
