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
  // Optional TMDB API key for the import lookup (POST /api/import/lookup
  // and /api/import/confirm with provider "tmdb"). Empty/unset = the
  // TMDB provider is disabled and answers 503; Jikan needs no key.
  // Never commit a real key — put it in .env only.
  tmdbApiKey: process.env.TMDB_API_KEY?.trim() || '',
  // Arsip Supabase (read-only refresh, v1.6.0 — see docs/ARSIP_REFRESH.md).
  // SUPABASE_URL is the Arsip Supabase project URL.
  // SUPABASE_SERVICE_ROLE_KEY is the project's service_role key: it
  // bypasses Row Level Security, so it is the most sensitive key in
  // this setup. PFL only ever READS the comics / reading_progresses
  // tables with it (never writes to Supabase), and only the refresh
  // endpoint uses it. Keep both in .env only (chmod 600), never in
  // the repo, never in a log. Empty/unset = the refresh endpoint
  // answers 503; everything else keeps working exactly as before.
  supabaseUrl: process.env.SUPABASE_URL?.trim() || '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '',
  // Round 3 — API mode + private password auth (see docs/PRIVATE_AUTH.md).
  // PFL_MODE: 'private' (default, full app) or 'public' (read-only wiki).
  // Any value other than 'public' is treated as 'private'.
  pflMode: (process.env.PFL_MODE?.trim().toLowerCase() === 'public' ? 'public' : 'private') as
    | 'public'
    | 'private',
  // scrypt hash of the private-mode password, format
  // `scrypt:<salt-hex>:<hash-hex>` (see `pnpm --filter @pfl/api
  // auth:hash-password`). Empty/unset = password auth disabled and the
  // private API stays open, exactly like before — local dev is never
  // locked out. Plaintext passwords are deliberately NOT supported.
  privatePasswordHash: process.env.PFL_PRIVATE_PASSWORD_HASH?.trim() || undefined,
  // Secret that signs session tokens. Optional: when unset, it is derived
  // from the password hash (rotating the password then invalidates all
  // sessions). Set an explicit long random value in production so a
  // password change does not log everyone out.
  authSecret: process.env.PFL_AUTH_SECRET?.trim() || undefined,
  // Set PFL_COOKIE_SECURE=1 when the API is served over HTTPS so the
  // session cookie gets the Secure flag. Keep unset for plain-HTTP
  // local/dev use, otherwise the browser will refuse to store it.
  cookieSecure: process.env.PFL_COOKIE_SECURE === '1' || process.env.PFL_COOKIE_SECURE === 'true',
} as const;
