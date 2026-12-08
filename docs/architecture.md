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

| Package | Purpose |
|---|---|
| `@pfl/shared` | Shared types + Zod schemas (single source of truth for API contracts) |
| `@pfl/api` | Fastify server, Drizzle schema + migrations, routes, file storage |
| `@pfl/web` | React SPA: router, TanStack Query data layer, Tailwind UI |

## Database

- SQLite with **WAL mode**, `foreign_keys = ON`, `busy_timeout = 5000`.
- Schema: `apps/api/src/db/schema.ts` (Drizzle, the type source of truth).
- Migrations: versioned SQL in `apps/api/drizzle/`, applied by
  `apps/api/src/db/migrate.ts` and tracked in `_migrations`. Never edit a
  migration that has already been applied; add a new one instead.
- IDs are UUID strings (TEXT), timestamps are epoch milliseconds (UTC).
- JSON-valued columns are stored as TEXT containing JSON.
- Full-text search uses SQLite **FTS5** (Phase 6).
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
- Pagination: `?page=&limit=` (default 20, max 100), response
  `{ items, total, page, limit, totalPages }`.
- Uploads: `@fastify/multipart`, size limit from `MAX_UPLOAD_BYTES`,
  stored under `STORAGE_ROOT` with safe random filenames; the database
  only stores the relative path. Path traversal is rejected.

## Frontend design

- Dark theme first (class strategy, default dark), light theme toggle.
- Sidebar navigation; pages fetch through TanStack Query + a small
  `apiGet` client (`apps/web/src/lib/api.ts`).
- Every page handles loading, empty, and error states; no invented
  numbers — the dashboard renders only what `/api/dashboard` returns.

## Storage

- Local filesystem first, behind a small storage abstraction so NAS or
  another provider can replace it later without rewriting routes.
- Directories: `data/storage/covers/`, `data/storage/attachments/`.
- Files are referenced from the DB (`attachments.stored_path`), never
  embedded in it.

## Security

- No secrets in the repo (`.env` is gitignored; `.env.example` has
  placeholders only).
- Input validated with Zod; uploads validated (type + size); no
  arbitrary filesystem access; CORS restricted to `WEB_ORIGIN`.
- No authentication in Phase 1 (single-user local app). If auth is
  added later, it must use secure password hashing + sessions.
