import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { vi } from 'vitest';

// Shared setup for the Phase 3/4 test files (same pattern as works.test.ts):
// point the database AND the upload storage at fresh temp dirs BEFORE
// importing the server, then build + seed. Each test file runs in its own
// vitest worker, so the dynamic import + resetModules keeps them isolated.
// Pass { seed: false } to build a FRESH EMPTY database (migrations still
// run in buildServer) — used by the Phase 8 import roundtrip test, where
// the target database must start empty.
export async function setupTestServer(
  prefix: string,
  options: { seed?: boolean } = {},
): Promise<FastifyInstance> {
  const dir = mkdtempSync(join(tmpdir(), `pfl-api-${prefix}-test-`));
  process.env.DATABASE_PATH = join(dir, 'test.db');
  process.env.STORAGE_ROOT = join(dir, 'storage');
  process.env.NODE_ENV = 'test';
  vi.resetModules();
  const { buildServer } = await import('../index.js');
  const app = await buildServer();
  await app.ready();
  if (options.seed !== false) {
    const { seed } = await import('../db/seed.js');
    seed();
  }
  return app;
}
