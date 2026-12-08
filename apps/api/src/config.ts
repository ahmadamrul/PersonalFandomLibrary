import { existsSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';

// `.env` (repo root) is loaded automatically via Node's built-in
// process.loadEnvFile — no dotenv dependency. Existing process
// environment variables win over .env values. See loadDotEnv() below.

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

// Relative paths in .env (e.g. DATABASE_PATH=data/database/pfl.db) are
// documented as relative to the repo root, but the API may be started from
// the repo root or from apps/api. Resolve them against the nearest ancestor
// that contains pnpm-workspace.yaml; fall back to the current directory.
function findRepoRoot(start: string): string {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(resolve(dir, 'pnpm-workspace.yaml'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return start;
    dir = parent;
  }
}

function resolveRepoRelative(value: string): string {
  if (isAbsolute(value)) return value;
  return resolve(findRepoRoot(process.cwd()), value);
}

// Load `.env` from the repo root at import time, before any other module
// reads config. Guarded: if Node is too old for loadEnvFile, or no .env
// file exists, nothing happens and the defaults below apply.
function loadDotEnv(): void {
  try {
    if (typeof process.loadEnvFile !== 'function') return;
    const envFile = resolve(findRepoRoot(process.cwd()), '.env');
    if (existsSync(envFile)) process.loadEnvFile(envFile);
  } catch {
    // A missing or unreadable .env is not fatal — defaults apply.
  }
}

loadDotEnv();

export const config = {
  apiHost: process.env.API_HOST ?? '127.0.0.1',
  apiPort: envInt('API_PORT', 3001),
  databasePath: resolveRepoRelative(process.env.DATABASE_PATH ?? 'data/database/pfl.db'),
  storageRoot: resolveRepoRelative(process.env.STORAGE_ROOT ?? 'data/storage'),
  webOrigin: process.env.WEB_ORIGIN ?? 'http://localhost:5173',
  maxUploadBytes: envInt('MAX_UPLOAD_BYTES', 10485760),
  nodeEnv: process.env.NODE_ENV ?? 'development',
} as const;
