import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import { config } from './config.js';
import { migrate } from './db/migrate.js';
import { registerRoutes } from './routes/index.js';

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  return import.meta.url === pathToFileURL(resolve(entry)).href;
}

// Build the Fastify app without listening, so tests can use app.inject().
// Migrations run here (idempotent) so a fresh database always has its
// tables before the first request or test.
export async function buildServer(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: process.env.NODE_ENV !== 'test',
    // The API is only reachable via the nginx reverse proxy
    // (loopback 127.0.0.1:3001 on the host) or localhost, so trusting
    // the proxy hop is safe: request.ip then reflects the real client
    // IP from X-Forwarded-For instead of the nginx container IP
    // (172.29.0.3), which the per-IP login rate limit depends on.
    // Without this, every remote client shared one rate-limit bucket.
    trustProxy: true,
    // Cover filenames can exceed Fastify's default maxParamLength
    // (100): Arsip covers are stored as
    // <uuid>-<slug>-cover-<timestamp>.webp, up to 122 chars in the
    // live library (46 works) — with the default, GET
    // /api/covers/:file answered 414 before reaching the handler and
    // the Library showed initial placeholders. 255 leaves headroom
    // for the longest slugs without renaming files or touching the DB.
    routerOptions: { maxParamLength: 255 },
  });
  // credentials: true so the HttpOnly session cookie (round 3 private
  // auth) works when the web origin differs from the API origin.
  await app.register(cors, { origin: config.webOrigin, credentials: true });
  await app.register(multipart, {
    limits: { fileSize: config.maxUploadBytes },
  });
  registerRoutes(app);
  migrate();
  return app;
}

async function main(): Promise<void> {
  const app = await buildServer();

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      void app.close().then(() => process.exit(0));
    });
  }

  await app.listen({ host: config.apiHost, port: config.apiPort });
}

if (isMainModule()) {
  main().catch((err: unknown) => {
    console.error('api: failed to start', err);
    process.exit(1);
  });
}
