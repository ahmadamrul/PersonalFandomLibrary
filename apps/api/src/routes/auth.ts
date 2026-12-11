import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import {
  buildClearedSessionCookie,
  buildSessionCookie,
  createSessionToken,
  getAuthSecret,
  isLoginRateLimited,
  isPasswordEnabled,
  parseSessionCookie,
  recordFailedLogin,
  resetLoginAttempts,
  verifyPassword,
  verifySessionToken,
} from '../lib/auth.js';

/* ------------------------------------------------------------------ */
/* Private-mode password auth endpoints (round 3).                     */
/*                                                                     */
/* GET  /api/auth/status — { authenticated, passwordEnabled }          */
/* POST /api/auth/login  — { password } → 200 + HttpOnly cookie,      */
/*                        or 401 (wrong password / auth disabled),    */
/*                        or 429 (too many failed attempts).          */
/* POST /api/auth/logout — clears the cookie.                          */
/*                                                                     */
/* Only /status is registered in public mode (password auth has no    */
/* meaning there); login/logout 404 in public mode. Login/logout are   */
/* also 404 in private mode when no password hash is configured, so   */
/* the API behaves exactly as before for local dev.                    */
/* ------------------------------------------------------------------ */

const loginBodySchema = z.object({
  password: z.string().min(1),
});

function clientIp(request: { ip: string }): string {
  return request.ip;
}

export function authStatusRoutes(app: FastifyInstance): void {
  app.get('/api/auth/status', async (request) => {
    const enabled = config.pflMode === 'private' && isPasswordEnabled();
    if (!enabled) return { authenticated: false, passwordEnabled: false };
    const token = parseSessionCookie(request.headers.cookie);
    const authenticated = token !== undefined && verifySessionToken(token, getAuthSecret());
    return { authenticated, passwordEnabled: true };
  });
}

export function authRoutes(app: FastifyInstance): void {
  authStatusRoutes(app);

  app.post('/api/auth/login', async (request, reply) => {
    // No password configured → auth does not exist; do not pretend otherwise.
    if (!isPasswordEnabled() || config.privatePasswordHash === undefined) {
      return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Not found' } });
    }

    const ip = clientIp(request);
    if (isLoginRateLimited(ip)) {
      return reply.status(429).send({ error: 'too_many_requests' });
    }

    const parsed = loginBodySchema.safeParse(request.body);
    if (!parsed.success) {
      recordFailedLogin(ip);
      return reply.status(401).send({ error: 'unauthorized' });
    }

    if (!verifyPassword(parsed.data.password, config.privatePasswordHash)) {
      recordFailedLogin(ip);
      return reply.status(401).send({ error: 'unauthorized' });
    }

    resetLoginAttempts(ip);
    const token = createSessionToken(getAuthSecret());
    return reply.header('Set-Cookie', buildSessionCookie(token)).send({ ok: true });
  });

  app.post('/api/auth/logout', async (_request, reply) => {
    return reply.header('Set-Cookie', buildClearedSessionCookie()).send({ ok: true });
  });
}
