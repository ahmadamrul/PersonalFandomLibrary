import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

let app: FastifyInstance;

beforeAll(async () => {
  // Point the database at a fresh temp file BEFORE importing the server:
  // the db module opens its database at import time, so the env var must
  // be set first. Dynamic import + resetModules keeps this isolated.
  const dir = mkdtempSync(join(tmpdir(), 'pfl-api-test-'));
  process.env.DATABASE_PATH = join(dir, 'test.db');
  process.env.NODE_ENV = 'test';
  vi.resetModules();
  const { buildServer } = await import('../index.js');
  app = await buildServer();
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

describe('health', () => {
  it('GET /api/health returns ok', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { status: string; version: string; time: string };
    expect(body.status).toBe('ok');
    expect(body.version).toBe('0.1.0');
    expect(typeof body.time).toBe('string');
  });

  it('GET /api/dashboard returns counts', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/dashboard' });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { works: number };
    expect(typeof body.works).toBe('number');
  });
});
