# Private auth & API modes (round 3)

> Entry point operasional (cara deploy publik/privat, set/ganti
> password, batasan keamanan): [deployment.md](deployment.md).
> Dokumen ini adalah referensi detail kontrak API + mode.

Personal Fandom Library has two API modes and an optional single-user
password lock for the private deployment. There is no database migration
for any of this — everything is env-driven.

## Modes: `PFL_MODE`

| Mode              | `PFL_MODE`                             | Behaviour                           |
| ----------------- | -------------------------------------- | ----------------------------------- |
| Private (default) | `private` (or unset / any other value) | Full app: every endpoint as before. |
| Public            | `public`                               | Read-only wiki only.                |

### Public mode — endpoints that still work

All `GET` only:

- `/api/health`
- `/api/dashboard` — **public variant**: only `works`, `characters`,
  `universes`, `events`, `recentlyAdded`. The private fields (`notes`,
  `discussions`, `theories`, `inProgress`, `completed`) are **omitted**
  from the JSON, not zeroed. Type: `PublicDashboardStats` in
  `@pfl/shared`.
- `/api/works`, `/api/works/:id`, `/api/works/:id/characters`,
  `/api/tags`, `/api/genres`
- `/api/characters`, `/api/characters/:id`,
  `/api/characters/:id/relationships`
- `/api/universes`, `/api/universes/:id`
- `/api/locations`, `/api/locations/:id`
- `/api/organizations`, `/api/organizations/:id`
- `/api/events`, `/api/events/:id`
- `/api/wiki`, `/api/wiki/:id`
- `/api/search`
- `/api/graph`, `/api/graph/character/:id`
- `/api/covers/:file` — serves a stored work cover (public on purpose:
  the public wiki shows covers; only files inside `STORAGE_ROOT/covers/`
  are ever served)
- `/api/auth/status` — always `{ authenticated: false, passwordEnabled: false }`
  (so the web app can call it unconditionally).

**Everything else under `/api` answers `404`** in public mode —
mutations, notes, theories, discussions, collections, tracker/progress
(+ goals), PELY, activity, insights, attachments (list/upload/download),
backup/export/import, and `/api/auth/login` + `/api/auth/logout`. The
`404` is deliberate: private endpoints do not reveal that they exist.

### Private mode — password lock (optional)

Password auth only applies in **private** mode. It is **off** unless
`PFL_PRIVATE_PASSWORD_HASH` is set — without it the API stays exactly
as open as before, so local dev is never locked out.

## Setting a password

1. Generate a hash (the password itself is never printed, logged, or
   stored — only the hash is):

   ```sh
   printf '%s' 'password-kuat-di-sini' | pnpm --filter @pfl/api auth:hash-password
   # or (leaves the password in shell history — piping is preferred):
   pnpm --filter @pfl/api auth:hash-password 'password-kuat-di-sini'
   ```

   Output is a single line, ready to paste into `.env`:

   ```
   PFL_PRIVATE_PASSWORD_HASH=scrypt:<salt-hex>:<hash-hex>
   ```

2. Put that line in the deployment `.env` (or the container/host env)
   and restart the API.

3. Recommended for production: also set a long random
   `PFL_AUTH_SECRET` (e.g. 32+ random bytes, hex or base64). If it is
   unset, the session-signing secret is derived from the password hash
   instead — which works, but rotating the password then invalidates
   every session.

4. If the API is served over HTTPS, set `PFL_COOKIE_SECURE=1` so the
   session cookie gets the `Secure` flag. Keep it unset for plain-HTTP
   local use, or the browser will refuse to store the cookie.

### Hash format

`scrypt:<salt-hex>:<hash-hex>` — scrypt with N=16384, r=8, p=1,
64-byte key, 16-byte random salt, verified with a constant-time
comparison. Plaintext passwords in env are **not supported** by design.

### Changing the password

Generate a new hash, replace `PFL_PRIVATE_PASSWORD_HASH`, restart the
API. If `PFL_AUTH_SECRET` is unset, all existing sessions are
invalidated (secret is derived from the hash); if it is set, existing
sessions keep working until they expire (30 days).

### Logging in / out

- Web: open the app, enter the password on the login page (`/login` in
  the private build). Session lasts 30 days.
- API: `POST /api/auth/login { "password": "..." }` → `200` + HttpOnly
  cookie `pfl_session` (SameSite=Lax, Path=/). Wrong password → `401
{ "error": "unauthorized" }`.
- Logout: `POST /api/auth/logout` clears the cookie.
- Status: `GET /api/auth/status` →
  `{ "authenticated": true, "passwordEnabled": true }`.

### What is protected

When a password is set (private mode only), **every** `/api` route
except `/api/health` and `/api/auth/*` requires a valid session cookie;
without one the API answers `401 { "error": "unauthorized" }`. That
includes `GET /api/dashboard` and all read endpoints — the whole
private API is behind the login, not just mutations.

## Honest limitations

- **Single-user password, not multi-user auth.** One shared password,
  one session identity (`pfl`). No per-user accounts, roles, or
  audit trail of who did what.
- **Brute-force protection is basic.** There is a simple in-memory
  limiter: max 5 failed logins per IP per 60 seconds → `429
{ "error": "too_many_requests" }`; a successful login clears the
  counter. It resets on API restart, is per-process only (no shared
  state across replicas), and does not slow down distributed guessing.
  Do not expose the private API to the open internet without a
  reverse proxy / VPN / Tailscale in front of it.
- **Logout is cookie-clearing only.** Sessions are stateless HMAC
  tokens; logging out deletes the cookie in the browser, but a copied
  token stays valid until it expires (max 30 days). There is no
  server-side revocation list. If a token leaks, rotate
  `PFL_AUTH_SECRET` (or the password, when no explicit secret is set)
  and restart the API to invalidate all sessions.
- **Cookie security.** The cookie is `HttpOnly` (not readable by JS)
  and `SameSite=Lax`, but it is only `Secure` when `PFL_COOKIE_SECURE=1`.
  Serve the private deployment over HTTPS (or Tailscale) and set that
  flag.
- **Public mode is read-only by routing, not by data separation.**
  Public and private deployments share the same database file format;
  run them against different databases (or different hosts) if the
  private data must never be reachable from the public instance.
- **No password recovery.** If the password is forgotten, generate a
  new hash and replace the env value — there is no reset flow.
