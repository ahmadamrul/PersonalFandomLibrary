# Personal Fandom Library

A private, personal knowledge platform for organizing everything related to
fictional and entertainment universes: novels, manga, manhwa, anime, movies,
TV series, drama, and games. It combines a media library, a fandom wiki, a
character database, lore and timelines, a reading/watching tracker, notes,
theories, a discussion archive, global search, and a knowledge graph.

> **Status: Phase 9 — Deployment Readiness (all 9 phases complete).**
> The monorepo builds, typechecks, and passes 121 tests; the API serves all
> 80 routes from a real SQLite database seeded with the legacy static-site
> data; the web app covers every module. The app is **ready to deploy to
> the homelab, but has not been deployed anywhere yet** — see
> [docs/deployment.md](docs/deployment.md), and
> [Known limitations](#known-limitations) for what is still unvalidated
> (notably: the Docker images have never been built, and CI has never run).

## Tech stack

| Layer    | Choice                                                                                           |
| -------- | ------------------------------------------------------------------------------------------------ |
| Frontend | React 18 + TypeScript + Vite 6 + Tailwind CSS 3 + React Router 6 + TanStack Query + lucide-react |
| Backend  | Node.js + TypeScript + Fastify 5 + Zod                                                           |
| Database | SQLite (WAL) + Drizzle ORM 1.0.0-rc.6 + versioned SQL migrations + FTS5                          |
| Tooling  | pnpm 10 workspaces, Vitest, Prettier                                                             |

**Driver note.** The SQLite driver is Node's built-in `node:sqlite`
(`drizzle-orm/node-sqlite`, Drizzle 1.0 RC). It was chosen over
`better-sqlite3` because the native addon cannot be built in sandboxed
environments; `node:sqlite` needs no native build step. Drizzle ORM and
Drizzle Kit are pinned to `1.0.0-rc.6` for this reason.

## Project structure

```text
personal-fandom-library/
├── apps/
│   ├── web/        # React frontend (Vite)
│   └── api/        # Fastify backend (REST + Zod)
│       ├── drizzle/    # Versioned SQL migrations (0001–0004)
│       └── src/db/seed-data.json  # Seed data (legacy static-site export)
├── packages/
│   └── shared/     # Shared types + Zod schemas
├── data/
│   ├── database/   # SQLite file (created at runtime, never committed)
│   └── storage/    # Uploaded covers/attachments (never committed)
├── docs/           # Architecture, setup, deployment, backup
├── docker/         # Dockerfiles + nginx config
├── .github/        # CI workflow (see Known limitations — not live yet)
├── docker-compose.yml
├── pnpm-workspace.yaml
└── .env.example
```

## Requirements

- Node.js ≥ 20 (22.5+ required for `node:sqlite`; developed and tested
  on Node 24.22.1)
- pnpm 10.34.9 (`corepack enable && corepack prepare pnpm@10.34.9 --activate`)

## Local development

```bash
# Install dependencies
pnpm install

# Copy env and adjust if needed — the API loads .env from the repo root
# automatically on startup (Node's built-in process.loadEnvFile);
# values already set in the process environment win over .env values.
cp .env.example .env

# Create + migrate the database (data/database/pfl.db)
pnpm db:migrate

# Seed demo data from the legacy static site (idempotent: does nothing
# if works already exist). 11 works, 30 characters, 23 relationships,
# 4 universes, 4 locations, 2 organizations, 18 events, 11 progress
# rows, 6 notes, 4 theories, 8 discussions, 4 collections.
pnpm db:seed

# Run API (http://127.0.0.1:3001) and web (http://localhost:5173)
pnpm dev

# Or run them separately
pnpm dev:api
pnpm dev:web
```

The API also runs migrations automatically on startup, so a fresh
database gets its tables before the first request. The web dev server
proxies `/api` to the API, so the SPA and the API are same-origin in dev.

## Modules

All modules are implemented end-to-end (API + web pages) and covered by
tests.

| Module                                      | API                                             | Web pages                                 |
| ------------------------------------------- | ----------------------------------------------- | ----------------------------------------- |
| Dashboard                                   | `GET /api/dashboard` (counts + recently added)  | Dashboard                                 |
| Library (works)                             | CRUD + cover upload, genres, tags               | Library, work detail/form                 |
| Wiki                                        | CRUD                                            | Wiki, wiki detail/form                    |
| Characters                                  | CRUD + relationships + appearances              | Characters, character detail/form         |
| Universes, locations, organizations, events | CRUD (+ event participants)                     | Universes, universe detail/form, Timeline |
| Tracker (reading/watching progress)         | CRUD + per-work progress + stats                | Tracker, progress form                    |
| Notes                                       | CRUD                                            | Notes, note detail/form                   |
| Theories                                    | CRUD                                            | Theories, theory detail/form              |
| Discussions                                 | CRUD                                            | Discussions, discussion detail/form       |
| Collections                                 | List, detail, create (no edit/delete yet)       | Collections                               |
| Search                                      | FTS5 global search (`/api/search?q=…`)          | Search                                    |
| Knowledge graph                             | Full graph + per-character subgraph             | Graph                                     |
| Attachments                                 | Upload, list, download, delete (≤ 10 MB)        | Attachments section                       |
| Export / import / backup                    | JSON export/import, SQLite backup, activity log | Settings                                  |

## Database

Migrations live in `apps/api/drizzle/` as versioned SQL files and are
applied by `apps/api/src/db/migrate.ts` (tracked in the `_migrations`
table). Never edit a migration that has already been applied; add a new
one instead.

| Migration                         | Contents                                             |
| --------------------------------- | ---------------------------------------------------- |
| `0001_init.sql`                   | Core tables (works, characters, universes, notes, …) |
| `0002_work_genres.sql`            | Work↔genre link table                                |
| `0003_organizations_universe.sql` | Organizations + universe links                       |
| `0004_fts5_search.sql`            | FTS5 full-text search index                          |

```bash
pnpm db:generate   # generate a migration from schema changes (drizzle-kit)
pnpm db:migrate    # apply pending migrations
pnpm db:seed       # seed data from apps/api/src/db/seed-data.json
```

## Testing and build

```bash
pnpm test           # all workspaces — 121 tests (API 91, web 30)
pnpm typecheck      # tsc --noEmit in all workspaces
pnpm build          # all workspaces (api: tsc -> apps/api/dist,
                    #   web: vite -> apps/web/dist)
pnpm --filter @pfl/api test
pnpm --filter @pfl/web test
```

## Docker

```bash
docker compose up --build -d
# API on http://localhost:3001, web on http://localhost:5173
# Data persists in the named volumes pfl-db and pfl-storage.
```

> ⚠️ **Not yet validated:** Docker is not installed on the machine this
> was developed on, so the images have **never been built or run**.
> The Dockerfiles, compose file, and nginx config were reviewed
> statically only. Build them on the homelab (or in CI) before trusting
> the deployment — see [docs/deployment.md](docs/deployment.md).

## Backup and restore

```bash
# Full-library JSON export (download)
curl -O -J http://localhost:3001/api/export

# Import it back (idempotent: existing rows are skipped, not duplicated)
curl -X POST http://localhost:3001/api/import \
  -H 'Content-Type: application/json' --data-binary @pfl-export-*.json

# Consistent SQLite file backup (VACUUM INTO snapshot, WAL-safe)
curl http://localhost:3001/api/backup -o pfl-backup-$(date +%F).db
```

Always back up `data/storage` (covers/attachments) together with the
database — the DB only stores paths, not file contents. Full procedures
(including restore into Docker named volumes):
[docs/backup.md](docs/backup.md).

## API

80 routes in total. Errors always use the envelope
`{ error: { code, message } }` and never leak internal details.
Pagination: `?page=&limit=` (default 20, max 100 — larger values are
clamped to 100), response `{ items, total, page, limit, totalPages }`
(`GET /api/collections` is the one exception: it returns a plain array).

| Endpoint                                                                                                                | Description                                 |
| ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| `GET /api/health`                                                                                                       | Liveness probe: `{ status, version, time }` |
| `GET /api/dashboard`                                                                                                    | Counts + `recentlyAdded`                    |
| `GET /api/works`, `GET /api/works/:id`                                                                                  | List / detail (paginated, filterable)       |
| `POST /api/works`, `PATCH /api/works/:id`, `DELETE /api/works/:id`                                                      | Create / update / delete                    |
| `POST /api/works/:id/cover`                                                                                             | Upload a cover image                        |
| `GET /api/genres`, `GET /api/tags`                                                                                      | Genre / tag vocabulary                      |
| `GET /api/collections`, `GET /api/collections/:id`, `POST /api/collections`                                             | Collections                                 |
| `GET/POST/PATCH/DELETE /api/wiki/:id` (+ list)                                                                          | Wiki pages                                  |
| `GET/POST/PATCH/DELETE /api/characters/:id` (+ list)                                                                    | Characters                                  |
| `GET /api/characters/:id/relationships`                                                                                 | A character's relationships                 |
| `POST /api/characters/:id/appearances`                                                                                  | Link a character to a work                  |
| `GET/POST/PATCH/DELETE /api/universes/:id`, `/api/locations/:id`, `/api/organizations/:id`, `/api/events/:id` (+ lists) | Story world                                 |
| `POST /api/events/:id/participants`                                                                                     | Add an event participant                    |
| `GET/POST/PATCH/DELETE /api/progress/:id` (+ list)                                                                      | Reading/watching progress                   |
| `GET /api/progress/stats`, `GET /api/progress/work/:workId`                                                             | Progress stats / per-work progress          |
| `GET/POST/PATCH/DELETE /api/notes/:id`, `/api/theories/:id`, `/api/discussions/:id` (+ lists)                           | Notes, theories, discussions                |
| `GET /api/search?q=…`                                                                                                   | FTS5 global search (400 without `q`)        |
| `GET /api/graph`, `GET /api/graph/character/:id`                                                                        | Knowledge graph                             |
| `GET /api/attachments`, `GET /api/attachments/:id`, `GET /api/attachments/:id/download`                                 | Attachments                                 |
| `POST /api/attachments`, `DELETE /api/attachments/:id`                                                                  | Upload / delete (≤ 10 MB)                   |
| `GET /api/export`, `POST /api/import`, `GET /api/backup`                                                                | Export / import / DB backup                 |
| `GET /api/activity`                                                                                                     | Activity log (read-only, newest first)      |

## Deployment

Homelab (Debian 13 + Docker) deployment, first-time seed, restore, and
updates: [docs/deployment.md](docs/deployment.md). Nothing is deployed
automatically; deployment is a manual, explicit step.

## Known limitations

Honest list — these are real, not hidden:

- **Docker images never built or run.** Docker is not installed on the
  development VM. The Dockerfiles, `docker-compose.yml`, and nginx config
  were reviewed statically and two real bugs were fixed in Phase 9
  (missing `seed-data.json` in the API image; nginx's 1 MB default body
  limit would have rejected 10 MB uploads), but a real
  `docker compose up --build` on the homelab is still the first true
  validation.
- **CI has never run.** `.github/workflows/ci.yml` exists locally but
  cannot be pushed: the GitHub token used for this repo has Contents
  read+write only, no Workflows permission (pushing the workflow file
  returns 403). The repo owner must add the workflow file manually
  (or with a token that has workflow scope) before CI runs.
- **No authentication.** Single-user local app by design. Do not expose
  it to the public internet; keep it on the home LAN / behind Tailscale.
  Anyone who can reach the API can read, change, and delete everything.
- **Graph endpoints do full scans.** `/api/graph` loads all characters
  and relationships into memory. Fine for a personal library, but it
  will not scale to tens of thousands of nodes.
- **Uploads above 10 MB are rejected** (`MAX_UPLOAD_BYTES`, default
  10 MiB) and have never been tested live against the running server.
  The limit is enforced by Fastify multipart; nginx allows 12 MB.
- **Import restores attachment metadata only, not file bytes.**
  After an import, attachment downloads 404 until `data/storage` is
  restored from a file backup.
- **Collections cannot be edited or deleted via the API** (no
  PATCH/DELETE routes); only list, detail, and create exist.
- **`GET /api/collections` returns a plain array**, unlike every other
  list endpoint, which returns the `{ items, total, page, … }` envelope.
- **`pnpm lint` is a placeholder** (`echo ok`) — there is no ESLint
  configuration in this repo.
- **Drizzle ORM 1.0.0-rc.6 is a release candidate**, pinned because the
  stable 0.45 line has no `node:sqlite` driver.
- **Seed data comes only from the legacy static site export**
  (`apps/api/src/db/seed-data.json`): 11 works, 30 characters, etc.
  Wiki pages are not seeded (the export had none) — the wiki starts
  empty.
- **`.env` is loaded only by the API** (`apps/api/src/config.ts`).
  The web app has no runtime environment variables; its API base is
  the same-origin `/api` proxy (dev: Vite, Docker: nginx).

## Repository

- GitHub: https://github.com/ahmadamrul/PersonalFandomLibrary (public;
  kept public so the previous static site's GitHub Pages stays reachable
  until the new app replaces it)
- Branch: `main`
- The previous static site is preserved as a Muse artifact
  (`legendary-hero-wives`) and is not part of this repository.
