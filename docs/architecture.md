# Architecture

## Overview

Personal Fandom Library is a **modular monolith**: one repository, one
deployable backend, one frontend, one SQLite database. No microservices.

```text
Browser ──> apps/web (React SPA, Vite)
                │  /api (dev: Vite proxy, docker: nginx proxy)
                ▼
          apps/api (Fastify, REST + Zod)
                │
                ▼
          SQLite (WAL) via Drizzle ORM ── data/database/pfl.db
          Local files ── data/storage/{covers,attachments}
```

## Workspaces

| Package       | Purpose                                                               |
| ------------- | --------------------------------------------------------------------- |
| `@pfl/shared` | Shared types + Zod schemas (single source of truth for API contracts) |
| `@pfl/api`    | Fastify server, Drizzle schema + migrations, routes, file storage     |
| `@pfl/web`    | React SPA: router, TanStack Query data layer, Tailwind UI             |

## Database

- SQLite with **WAL mode**, `foreign_keys = ON`, `busy_timeout = 5000`.
- Schema: `apps/api/src/db/schema.ts` (Drizzle, the type source of truth).
- Migrations: versioned SQL in `apps/api/drizzle/`, applied by
  `apps/api/src/db/migrate.ts` and tracked in `_migrations`. Never edit a
  migration that has already been applied; add a new one instead.
  Current migrations: `0001` core tables, `0002` work↔genre link,
  `0003` organizations↔universe, `0004` FTS5 index, `0005` PELY tables
  (`pely_conversations`, `pely_messages`, `pely_action_logs`) +
  `application_settings`, `0006` `progress_history` + `goals` + spoiler/
  source columns on `wiki_pages`, `theories`, `events`, `0007`
  backfill `character_appearances.role` (main/supporting/npc) +
  indeks `(work_id, role)`, `0008` FTS5 diperluas ke universes/
  locations/organizations/discussions/events, `0009` kolom
  `total_chapter`/`total_episode`/`total_volume`/`total_season` di
  `works`, `0010` backfill deskripsi 3 karakter Damn Reincarnation.
  30 tables in total — see [DATABASE.md](DATABASE.md).
- IDs are UUID strings (TEXT), timestamps are epoch milliseconds (UTC).
- JSON-valued columns are stored as TEXT containing JSON.
- Full-text search uses SQLite **FTS5** (Phase 6).
- `progress_history` is append-only: one snapshot per progress change
  (chapter/episode/volume/season/status), written automatically by the
  progress routes. `goals` are simple weekly/monthly targets with no
  gamification (`kind`, `targetValue`, `period`, optional `workId`).
- Spoiler/source metadata (`spoiler_level` none/mild/major/full,
  `source_chapter`/`source_episode`/`source_url`,
  `source_verification` unverified/canon/official/community/personal/
  speculation) lives on `wiki_pages`, `theories`, and `events`; values
  are validated in the app layer (Zod), not by CHECK constraints.
- The live database is **never** committed and **never** placed on a
  network share. Seed data ships as `apps/api/src/db/seed-data.json`
  (parsed from the previous static site), not as a database file.

### Driver decision (documented)

- **Chosen:** Node's built-in `node:sqlite` via `drizzle-orm/node-sqlite`
  (Drizzle ORM **1.0.0-rc.6** — the stable 0.45 line does not ship a
  `node-sqlite` driver; it only exists in the 1.0 RC line).
- **Rejected:** `better-sqlite3` — its native addon cannot be built in
  sandboxed environments (the install script is blocked), so the project
  could not be installed or tested with it.
- **Consequence:** Drizzle ORM + Kit are pinned to `1.0.0-rc.6`. In the
  1.0 RC, `drizzle()` no longer takes a `schema` argument (tables are
  imported directly; relations go through the `relations` config key), and
  the driver is async even though `node:sqlite` itself is synchronous.

## API design

- Fastify with modular routes under `apps/api/src/routes/`.
- Every route validates input with Zod (`packages/shared` schemas).
- Errors use the envelope `{ error: { code, message } }`; internal
  details (stacks, SQL) are never exposed.
- Pagination: `?page=&limit=` (default 20, max 100 — larger values are
  clamped to 100), response `{ items, total, page, limit, totalPages }`.
  Exception: `GET /api/collections` and `GET /api/goals` return plain
  arrays.
- Uploads: `@fastify/multipart`, size limit from `MAX_UPLOAD_BYTES`,
  stored under `STORAGE_ROOT` with safe random filenames; the database
  only stores the relative path. Path traversal is rejected.
- Insights: `GET /api/insights` computes data-quality findings from the
  real database (works without cover/description/metadata, characters
  without relationships, unresolved theories, works without progress,
  potential duplicates by normalized title). Read-only by design — no
  merge/delete endpoint sits behind the findings.
- Goals & history: `GET/POST/DELETE /api/goals` (plain array, no PATCH)
  and `GET /api/progress/history` (+ per-progress
  `GET /api/progress/:id/history`) expose the append-only
  `progress_history`; goal progress is computed client-side from that
  history.

## PELY (local assistant)

PELY is the built-in assistant: local, rule-based, no external AI and
no API key. Full documentation: [PELY.md](PELY.md).

```text
POST /api/pely/chat
  → routes/pely.ts (stores the user message, owns the HTTP contract)
  → lib/pely/service.ts — handlePelyMessage()
      → lib/pely/intents.ts — detectIntent() (keyword/regex, ordered rules)
      → executeIntent() — reads real DB rows, builds the reply;
        mutations only PROPOSE (row in pely_action_logs, status 'pending')
      → lib/pely/provider.ts — LocalProvider.generateResponse()
        (pass-through: the local provider generates no text)
  → routes/pely.ts (stores PELY's reply, returns it)
```

- **Provider seam:** `AIProvider` (`name`, `isAvailable()`,
  `generateResponse()`). `LocalProvider` is the only implementation
  today; it always reports available and passes the service's verified
  result through unchanged. The active provider name is stored in
  `application_settings` (`pely_provider`); only `'local'` is accepted
  by `PUT /api/pely/provider`, and the service currently always
  constructs `LocalProvider` directly. A future provider (e.g. LYRA API
  or OpenAI-compatible) plugs into the same interface — it is not
  hardwired, and local stays the default/offline fallback.
- **Intent engine:** 21 intents (`SEARCH_WORK`, `SEARCH_CHARACTER`,
  `SEARCH_UNIVERSE`, `SEARCH_EVENT`, `SEARCH_NOTE`, `SEARCH_DISCUSSION`,
  `SEARCH_THEORY`, `SEARCH_FALLBACK`, `GET_PROGRESS`,
  `GET_RELATIONSHIPS`, `GET_LIBRARY_STATS`, `FIND_INCOMPLETE_DATA`,
  `FIND_DUPLICATES`, `CREATE_NOTE`, `UPDATE_PROGRESS`,
  `UPDATE_WORK_STATUS`, `CREATE_THEORY`, `CREATE_DISCUSSION`,
  `ADD_TO_COLLECTION`, `HELP`, `UNKNOWN`). `SEARCH_FALLBACK` bukan
  case di `executeIntent` — ia ditangani lewat `fallbackSearch()`
  (FTS5 + diskusi) saat tidak ada intent lain yang cocok. Rules
  are tried in order, specific before generic; entity matching is pure
  functions over rows the service loaded, so a match is always a real
  record. PELY never invents data.
- **Two-step mutations:** `POST /api/pely/chat` only proposes (pending
  action `{ actionId, summary, danger }`); the write happens only after
  `POST /api/pely/chat/confirm` with `confirmed: true`, and the stored
  payload is re-validated with Zod before execution. Only a still-pending
  action can be confirmed/cancelled. Delete requests are refused
  outright (`isDeleteRequest` → `refuseDelete()`), and every proposed
  action is audited in `pely_action_logs` (`pending` → `executed` /
  `cancelled`).
- **Conversations:** `pely_conversations` + `pely_messages` (role
  `user`/`pely`, `links_json`, detected `intent`); deleting a
  conversation cascades to its messages and action logs.

## Frontend design

- Dark theme first (class strategy, default dark), light theme toggle.
- Sidebar navigation, grouped: Utama (Dashboard, Library, Tracker,
  Collections), Ensiklopedia (Wiki, Characters, Universes, Locations,
  Organizations, Timeline), Knowledge (Notes, Theories, Discussions,
  Graph), Asisten (PELY), Sistem (Activity, Health, Search, Settings);
  pages fetch through TanStack Query + a small `apiGet` client
  (`apps/web/src/lib/api.ts`).
- Every page handles loading, empty, and error states; no invented
  numbers — the dashboard renders only what `/api/dashboard` returns.
- PELY UI: page `/pely` (`PelyChat` + conversation list, selected via
  `?c=<id>`) and a floating `PelyPanel` rendered in `Layout`, so the
  assistant is reachable from every page. Dashboard sections: Continue
  (active progress), Recently Updated, PELY Insights (from
  `/api/insights`). Health is the Data Quality page over the same
  endpoint.
- Spoiler handling: `SpoilerContent` renders `major`/`full` content
  collapsed by default (manual reveal); `SpoilerBadge`/`SourceInfo`
  label the spoiler level and verification status. Library covers use
  a 3/4 aspect ratio with an initials fallback; the Library page has a
  grid/list toggle and type/status/genre/tag/rating/year filters.

## Storage

- Local filesystem first, behind a small storage abstraction so NAS or
  another provider can replace it later without rewriting routes.
- Directories: `data/storage/covers/`, `data/storage/attachments/`.
- Files are referenced from the DB (`attachments.stored_path`), never
  embedded in it.

## Configuration

- All config lives in `apps/api/src/config.ts`, read from the process
  environment with safe defaults (see `.env.example` for every variable).
- A repo-root `.env` file is loaded automatically on API startup via
  Node's built-in `process.loadEnvFile` (no dotenv dependency);
  variables already set in the process environment win over `.env`.
- Relative paths in config (`DATABASE_PATH`, `STORAGE_ROOT`) resolve
  against the repo root (nearest ancestor containing
  `pnpm-workspace.yaml`), so the API works whether it is started from
  the repo root or from `apps/api`.
- In Docker the container reads its environment from
  `docker-compose.yml`, never from a repo-root `.env`.
- `tsc` does not copy `seed-data.json` into `dist/`; the API Dockerfile
  copies it next to the compiled seed script so
  `node apps/api/dist/db/seed.js` works inside the container. Locally,
  always seed via `pnpm db:seed` (tsx from source).

## Security

- No secrets in the repo (`.env` is gitignored; `.env.example` has
  placeholders only).
- Input validated with Zod; uploads validated (type + size); no
  arbitrary filesystem access; CORS restricted to `WEB_ORIGIN`.
- **Authentication exists since round 3** (single-user password lock
  for the private variant — see [PRIVATE_AUTH.md](PRIVATE_AUTH.md) for
  the full contract). Passwords are stored only as scrypt hashes
  (`PFL_PRIVATE_PASSWORD_HASH`, format `scrypt:<salt-hex>:<hash-hex>`,
  N=16384, r=8, p=1, 64-byte key, 16-byte salt, constant-time verify);
  plaintext passwords in env are not supported. Login
  (`POST /api/auth/login`) sets a stateless HMAC-SHA256 session token
  in an `HttpOnly`, `SameSite=Lax` cookie (`pfl_session`, 30 days;
  `Secure` only when `PFL_COOKIE_SECURE=1`); logout
  (`POST /api/auth/logout`) only clears the cookie. Rate limit: max 5
  failed logins per IP per 60 seconds → 429. Env:
  `PFL_PRIVATE_PASSWORD_HASH` / `PFL_AUTH_SECRET` (session-signing
  secret; when unset it is derived from the password hash, so rotating
  the password invalidates all sessions). Without a hash configured,
  the private API stays open exactly as before (local dev is never
  locked out).
- **API modes** (`PFL_MODE`, enforced by the `onRequest` guard in
  `lib/mode-guard.ts`): public mode serves only GET on the read-only
  wiki endpoints (25 endpoints — see [API.md](API.md)) and answers 404
  for everything else, so private endpoints do not even reveal that
  they exist. In private mode with a password set, every `/api` route
  except `/api/health` and `/api/auth/*` requires a valid session
  cookie (401 without one).
- Honest limitations: one shared password, one session identity — no
  multi-user accounts, roles, or per-user audit trail; the brute-force
  limiter is in-memory and per-process; logout does not revoke a
  copied token (valid until expiry, max 30 days — rotate
  `PFL_AUTH_SECRET` to invalidate all sessions); public mode is
  read-only by routing, not by data separation. Do not expose the
  private deployment to the public internet without a VPN / Tailscale
  in front of it.
