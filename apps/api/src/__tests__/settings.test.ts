import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setupTestServer } from './test-server.js';

// Server-synced theme settings — GET/PUT /api/settings.
// Main app: fresh empty DB (seed: false), so the default-theme test
// really reads an empty application_settings store. Public-mode and password
// scenarios build their own apps, same env-before-import pattern as
// updates.test.ts / auth.test.ts (config is read at import time).

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('settings', { seed: false });
});

afterAll(async () => {
  await app.close();
});

async function getSettings(target: FastifyInstance): Promise<{ status: number; body: unknown }> {
  const res = await target.inject({ method: 'GET', url: '/api/settings' });
  return { status: res.statusCode, body: res.json() as unknown };
}

describe('GET /api/settings and PUT /api/settings', () => {
  it('defaults to dark on an empty database', async () => {
    const { status, body } = await getSettings(app);
    expect(status).toBe(200);
    expect(body).toEqual({ theme: 'dark' });
  });

  it('PUT light persists, then GET returns light; PUT dark switches back', async () => {
    const putLight = await app.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: { theme: 'light' },
    });
    expect(putLight.statusCode).toBe(200);
    expect(putLight.json()).toEqual({ theme: 'light' });

    const { status, body } = await getSettings(app);
    expect(status).toBe(200);
    expect(body).toEqual({ theme: 'light' });

    const putDark = await app.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: { theme: 'dark' },
    });
    expect(putDark.statusCode).toBe(200);
    expect(putDark.json()).toEqual({ theme: 'dark' });
    expect((await getSettings(app)).body).toEqual({ theme: 'dark' });
  });

  it('rejects invalid values, a missing theme, and extra fields (400)', async () => {
    for (const payload of [
      { theme: 'blue' },
      { theme: 'DARK' },
      {},
      { theme: 'light', fontSize: 'large' },
      { theme: 'light', extra: true },
    ]) {
      const res = await app.inject({
        method: 'PUT',
        url: '/api/settings',
        payload,
      });
      expect(res.statusCode).toBe(400);
      expect((res.json() as { error: { code: string } }).error.code).toBe('VALIDATION_ERROR');
    }
    // A rejected PUT changes nothing: the theme is still dark.
    expect((await getSettings(app)).body).toEqual({ theme: 'dark' });
  });
});

// Public mode (PFL_MODE=public): /api/settings is not a public
// endpoint, so the mode guard 404s GET and PUT without revealing it
// exists. Same env-before-import pattern as updates.test.ts.
async function buildPublicApp(): Promise<FastifyInstance> {
  delete process.env.PFL_MODE;
  process.env.PFL_MODE = 'public';
  const dir = mkdtempSync(join(tmpdir(), 'pfl-api-settings-public-test-'));
  process.env.DATABASE_PATH = join(dir, 'test.db');
  process.env.STORAGE_ROOT = join(dir, 'storage');
  process.env.NODE_ENV = 'test';
  vi.resetModules();
  const { buildServer } = await import('../index.js');
  const publicApp = await buildServer();
  await publicApp.ready();
  return publicApp;
}

describe('public mode (PFL_MODE=public)', () => {
  let publicApp: FastifyInstance;

  beforeAll(async () => {
    publicApp = await buildPublicApp();
  });

  afterAll(async () => {
    await publicApp.close();
    delete process.env.PFL_MODE;
  });

  it('404s GET and PUT /api/settings while public reads still work', async () => {
    const works = await publicApp.inject({ method: 'GET', url: '/api/works' });
    expect(works.statusCode).toBe(200);

    for (const req of [
      { method: 'GET', url: '/api/settings' },
      { method: 'PUT', url: '/api/settings', payload: { theme: 'light' } },
    ] as const) {
      const res = await publicApp.inject(req);
      expect(res.statusCode).toBe(404);
      expect((res.json() as { error: { code: string } }).error.code).toBe('NOT_FOUND');
    }
  });
});

// Private mode with a password: no session → 401 on GET and PUT;
// a valid session unlocks both. Same buildApp pattern as auth.test.ts.
const passwordApps: FastifyInstance[] = [];

async function buildPasswordApp(env: Record<string, string | undefined>): Promise<FastifyInstance> {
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
  const dir = mkdtempSync(join(tmpdir(), 'pfl-api-settings-auth-test-'));
  process.env.DATABASE_PATH = join(dir, 'test.db');
  process.env.STORAGE_ROOT = join(dir, 'storage');
  process.env.NODE_ENV = 'test';
  vi.resetModules();
  const { buildServer } = await import('../index.js');
  const passwordApp = await buildServer();
  await passwordApp.ready();
  passwordApps.push(passwordApp);
  return passwordApp;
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

describe('private mode with password', () => {
  afterAll(async () => {
    for (const passwordApp of passwordApps) await passwordApp.close();
  });

  it('401s without a session, serves GET and PUT with one', async () => {
    const hash = await makeHash('correct-horse-battery-staple');
    const passwordApp = await buildPasswordApp({ PFL_PRIVATE_PASSWORD_HASH: hash });

    const lockedGet = await passwordApp.inject({ method: 'GET', url: '/api/settings' });
    expect(lockedGet.statusCode).toBe(401);
    expect(lockedGet.json()).toEqual({ error: 'unauthorized' });

    const lockedPut = await passwordApp.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: { theme: 'light' },
    });
    expect(lockedPut.statusCode).toBe(401);
    expect(lockedPut.json()).toEqual({ error: 'unauthorized' });

    const login = await passwordApp.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { password: 'correct-horse-battery-staple' },
    });
    expect(login.statusCode).toBe(200);
    const cookie = sessionCookieFrom(login);

    const authedGet = await passwordApp.inject({
      method: 'GET',
      url: '/api/settings',
      headers: { cookie },
    });
    expect(authedGet.statusCode).toBe(200);
    expect(authedGet.json()).toEqual({ theme: 'dark' });

    const authedPut = await passwordApp.inject({
      method: 'PUT',
      url: '/api/settings',
      payload: { theme: 'light' },
      headers: { cookie },
    });
    expect(authedPut.statusCode).toBe(200);
    expect(authedPut.json()).toEqual({ theme: 'light' });
  });
});
