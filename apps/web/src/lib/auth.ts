/* ------------------------------------------------------------------ */
/* Private-mode password auth client (round 3).                        */
/*                                                                     */
/* Contract (API):                                                     */
/*   GET  /api/auth/status → { authenticated, passwordEnabled }        */
/*   POST /api/auth/login { password } → 200 + HttpOnly cookie         */
/*        `pfl_session` on success, 401 on wrong password, 429 when   */
/*        too many failed attempts.                                    */
/*   POST /api/auth/logout → clears the cookie.                        */
/*                                                                     */
/* All calls use credentials: "include" so the session cookie is sent */
/* and stored. In public mode (PFL_MODE=public) /auth/status always   */
/* reports { authenticated: false, passwordEnabled: false } and       */
/* login/logout do not exist (404).                                    */
/* ------------------------------------------------------------------ */

export interface AuthStatus {
  authenticated: boolean;
  passwordEnabled: boolean;
}

const API_BASE = '/api';

async function parseJsonOrNull(res: Response): Promise<unknown> {
  return res.json().catch(() => null);
}

export async function getAuthStatus(): Promise<AuthStatus> {
  const res = await fetch(`${API_BASE}/auth/status`, { credentials: 'include' });
  const data = await parseJsonOrNull(res);
  if (!res.ok || data === null || typeof data !== 'object') {
    throw new Error('Gagal memeriksa status login.');
  }
  const status = data as Partial<AuthStatus>;
  return {
    authenticated: status.authenticated === true,
    passwordEnabled: status.passwordEnabled === true,
  };
}

/**
 * Attempt login. Returns true on success (session cookie set by the
 * API). Returns false only for a wrong password (401). Throws on
 * rate-limit (429) or any other failure so the page can show the
 * right message.
 */
export async function login(password: string): Promise<boolean> {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  if (res.status === 401) return false;
  if (res.status === 429) {
    throw new Error('Terlalu banyak percobaan gagal. Coba lagi sebentar lagi.');
  }
  if (!res.ok) {
    throw new Error(`Login gagal (status ${res.status}).`);
  }
  await parseJsonOrNull(res);
  return true;
}

export async function logout(): Promise<void> {
  await fetch(`${API_BASE}/auth/logout`, {
    method: 'POST',
    credentials: 'include',
  });
}
