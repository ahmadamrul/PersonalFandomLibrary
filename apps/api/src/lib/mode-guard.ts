import type { FastifyInstance, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import {
  getAuthSecret,
  isPasswordEnabled,
  parseSessionCookie,
  verifySessionToken,
} from './auth.js';

/* ------------------------------------------------------------------ */
/* Round 3 guards — PFL_MODE + private password auth.                  */
/*                                                                     */
/* Public mode: only the read-only wiki endpoints below are served;   */
/* everything else under /api answers 404 so private endpoints do     */
/* not even reveal that they exist.                                    */
/* Private mode + password enabled: every /api route except           */
/* /api/health and /api/auth/* requires a valid session cookie.        */
/* ------------------------------------------------------------------ */

// GET-only public path prefixes (an exact match or a `/...` child).
// Covers: works (+tags/genres/characters), characters (+relationships),
// universes, locations, organizations, events, wiki, search, graph,
// dashboard (public variant — see routes/health.ts).
const PUBLIC_GET_PREFIXES = [
  '/api/works',
  '/api/tags',
  '/api/genres',
  '/api/characters',
  '/api/universes',
  '/api/locations',
  '/api/organizations',
  '/api/events',
  '/api/wiki',
  '/api/search',
  '/api/graph',
  '/api/dashboard',
  // GET /api/covers/:file is public on purpose: the public wiki shows
  // work covers, and the handler only ever serves files inside
  // STORAGE_ROOT/covers/ (traversal is rejected). No other import
  // endpoint is public — POST /api/import/* stays private-only.
  '/api/covers',
  // GET /api/persons/:id is public on purpose: the public wiki shows
  // cast members and their detail pages (read-only).
  '/api/persons',
  // GET /api/portraits/:file is public on purpose: the public wiki
  // shows actor portraits, and the handler only ever serves files
  // inside STORAGE_ROOT/portraits/ (traversal is rejected).
  '/api/portraits',
] as const;

function isPublicEndpoint(method: string, path: string): boolean {
  if (method !== 'GET') return false;
  return PUBLIC_GET_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

function requestPath(request: FastifyRequest): string {
  const raw = request.raw.url ?? '/';
  const queryIndex = raw.indexOf('?');
  return queryIndex >= 0 ? raw.slice(0, queryIndex) : raw;
}

/**
 * Global onRequest guard. Registered before the routes; Fastify runs
 * onRequest hooks before routing, so a rejected request never reaches a
 * handler. Auth/health are exempt by design (see docs/PRIVATE_AUTH.md).
 */
export function registerApiGuards(app: FastifyInstance): void {
  app.addHook('onRequest', async (request, reply) => {
    const path = requestPath(request);
    if (!path.startsWith('/api/')) return;
    if (path === '/api/health') return;
    // /api/auth/* decides for itself (status is public info; login/logout
    // are only registered in private mode and 404 in public mode).
    if (path === '/api/auth/status' || path.startsWith('/api/auth/')) return;

    if (config.pflMode === 'public') {
      if (!isPublicEndpoint(request.method, path)) {
        return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Not found' } });
      }
      return;
    }

    // Private mode: password gate (no-op when no hash is configured,
    // so local dev stays open).
    if (isPasswordEnabled()) {
      const token = parseSessionCookie(request.headers.cookie);
      if (token === undefined || !verifySessionToken(token, getAuthSecret())) {
        return reply.status(401).send({ error: 'unauthorized' });
      }
    }
  });
}
