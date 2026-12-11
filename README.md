# Personal Fandom Library

A private, personal knowledge platform for organizing everything related to
fictional and entertainment universes: novels, manga, manhwa, anime, movies,
TV series, drama, and games. It combines a media library, a fandom wiki, a
character database, lore and timelines, a reading/watching tracker, notes,
theories, a discussion archive, global search, and a knowledge graph.

> **Status: Phase 9 + PELY + round 3 (8 Des 2026) + Import (9 Des 2026) + Pembaruan (9 Des 2026) + Flow link (9 Des 2026).**
> Versi aplikasi saat ini **v1.7.8** — riwayat perubahan: [CHANGELOG.md](CHANGELOG.md) (juga tampil di aplikasi, footer sidebar → Log Update).
> The monorepo builds, typechecks, and passes 316 tests (API 197, web
> 119); the API serves all 112 routes from a real SQLite database seeded
> with the legacy static-site data; the web app covers every module,
> including the local assistant PELY, data-quality insights, reading
> goals, spoiler/source metadata, and the Pembaruan update-review
> feature (watchlist + proposals from MangaDex/Jikan/AniList/Shinigami/Komiku, never
> auto-applied, plus link-only flow to resolve a source link and create a work from it — see [docs/UPDATES.md](docs/UPDATES.md)). Round 3 split the app into two
> build-time variants — **private** (full app, optional single-user
> password lock) and **public** (read-only wiki) — with no runtime
> toggle; see [Public vs private builds](#public-vs-private-builds).
> The app is **ready to deploy to the homelab, but has not been
> deployed anywhere yet** — see [docs/deployment.md](docs/deployment.md),
> and [Known limitations](#known-limitations) for what is still
> unvalidated (notably: the Docker images have never been built, and
> the CI run status has not been verified).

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
│       ├── drizzle/    # Versioned SQL migrations (0001–0010)
│       └── src/db/seed-data.json  # Seed data (legacy static-site export)
├── packages/
│   └── shared/     # Shared types + Zod schemas
├── data/
│   ├── database/   # SQLite file (created at runtime, never committed)
│   └── storage/    # Uploaded covers/attachments (never committed)
├── docs/           # Architecture, setup, deployment, backup, API,
│                   # database, PELY
├── docker/         # Dockerfiles + nginx config
├── .github/        # CI workflow (see Known limitations — run status
│                   # not verified yet)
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

## Public vs private builds

One codebase, two build-time variants (round 3) — there is no runtime
toggle and no way to switch variants from inside a built app:

|         | Private (default)                                                                      | Public                                                                                                                                            |
| ------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web     | `pnpm build` / `pnpm build:private`                                                    | `pnpm build:public` (`VITE_APP_MODE=public`)                                                                                                      |
| API     | `PFL_MODE=private` (or unset)                                                          | `PFL_MODE=public`                                                                                                                                 |
| Content | Full app: tracker, notes, theories, discussions, collections, PELY, settings, `/login` | Read-only wiki only (18 routes): Home, Library, Wiki, Characters, Universes, Locations, Organizations, Timeline, Events, Graph, Search, Changelog |
| API     | All 112 routes                                                                         | Only `GET` on public read-only endpoints; everything else `404`                                                                                   |

The private variant can be locked with a single-user password (scrypt
hash in `PFL_PRIVATE_PASSWORD_HASH`; generate with
`pnpm --filter @pfl/api auth:hash-password`). Without a hash the
private API stays open, exactly as before. The public web bundle
contains no private page code, routes, PELY, or login wiring; it does
still contain inert private endpoint path strings (never fetched —
see [docs/BUILD_MODES.md](docs/BUILD_MODES.md)). Honest limitations
(single-user password, stateless logout, in-memory rate limit):
[docs/deployment.md](docs/deployment.md#variants--password-round-3)
and [docs/PRIVATE_AUTH.md](docs/PRIVATE_AUTH.md).

In dev, the public variant is opened at
`http://localhost:5173/index-public.html` (`pnpm dev:web:public`).

## Modules

All modules are implemented end-to-end (API + web pages) and covered by
tests.

| Module                                      | API                                                                                    | Web pages                                                                                     |
| ------------------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Dashboard                                   | `GET /api/dashboard` (counts + recently added) + `GET /api/insights` (PELY Insights)   | Dashboard (Continue, Recently Updated, PELY Insights)                                         |
| Library (works)                             | CRUD + cover upload, genres, tags; filter `minRating`, `year`, sort `recent`/`updated` | Library (grid/list toggle, filter type/status/genre/tag/rating/tahun, sort), work detail/form |
| Wiki                                        | CRUD + spoiler level + source/verification                                             | Wiki, wiki detail/form                                                                        |
| Characters                                  | CRUD + relationships + appearances                                                     | Characters, character detail/form                                                             |
| Universes, locations, organizations, events | CRUD (+ event participants); events + spoiler/source metadata                          | Universes, universe detail/form, Locations, Organizations, Timeline                           |
| Tracker (reading/watching progress)         | CRUD + per-work progress + stats + history + goals                                     | Tracker (goals), progress form                                                                |
| Notes                                       | CRUD                                                                                   | Notes, note detail/form                                                                       |
| Theories                                    | CRUD + spoiler level + source/verification                                             | Theories, theory detail/form                                                                  |
| Discussions                                 | CRUD                                                                                   | Discussions, discussion detail/form                                                           |
| Collections                                 | List, detail, create (no edit/delete yet)                                              | Collections                                                                                   |
| Search                                      | FTS5 global search (`/api/search?q=…`)                                                 | Search                                                                                        |
| Knowledge graph                             | Full graph + per-character subgraph                                                    | Graph                                                                                         |
| Data quality                                | `GET /api/insights` (7 categories)                                                     | Health                                                                                        |
| PELY (local assistant)                      | Chat + two-step confirm, conversations, provider (`local` only)                        | PELY page + floating panel on every page                                                      |
| Attachments                                 | Upload, list, download, delete (≤ 10 MB)                                               | Attachments section                                                                           |
| Export / import / backup                    | JSON export/import, SQLite backup, activity log                                        | Settings                                                                                      |

## PELY

PELY (Personal Encyclopedia & Library Yielder) is the built-in local
assistant: a bookish early-20s character who answers in natural
Indonesian from the real library data — no external AI, no API key,
nothing leaves the server. It detects 21 intents (search works/
characters/universes/events/notes/discussions/theories, relationships,
progress, library stats, incomplete data, duplicates, help, plus 6 mutation
intents) with a rule-based, keyword engine. Mutations are always
two-step (propose → confirm); PELY never deletes anything and every
proposed action is audited in `pely_action_logs`. Full documentation:
[docs/PELY.md](docs/PELY.md).

## Database

Migrations live in `apps/api/drizzle/` as versioned SQL files and are
applied by `apps/api/src/db/migrate.ts` (tracked in the `_migrations`
table). Never edit a migration that has already been applied; add a new
one instead.

| Migration                                  | Contents                                                                                          |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `0001_init.sql`                            | Core tables (works, characters, universes, notes, …)                                              |
| `0002_work_genres.sql`                     | Work↔genre link table                                                                             |
| `0003_organizations_universe.sql`          | Organizations + universe links                                                                    |
| `0004_fts5_search.sql`                     | FTS5 full-text search index                                                                       |
| `0005_pely.sql`                            | PELY tables + `application_settings`                                                              |
| `0006_progress_spoiler.sql`                | `progress_history`, `goals`, spoiler/source columns on wiki_pages, theories, events               |
| `0007_character_roles.sql`                 | Backfill `role` on characters (main / supporting / NPC)                                           |
| `0008_fts5_search_broad.sql`               | FTS5 index extended to 10 entity types (adds universe, location, organization, discussion, event) |
| `0009_work_totals.sql`                     | `total_chapter/total_episode/total_volume/total_season` on works (progress %)                     |
| `0010_character_descriptions_backfill.sql` | Backfill descriptions for Sienna/Anise/Kristina (Damn Reincarnation)                              |

Full table list (30 tables), relations, FTS5, and seed data:
[docs/DATABASE.md](docs/DATABASE.md).

```bash
pnpm db:generate   # generate a migration from schema changes (drizzle-kit)
pnpm db:migrate    # apply pending migrations
pnpm db:seed       # seed data from apps/api/src/db/seed-data.json
```

## Testing and build

```bash
pnpm test           # all workspaces — 316 tests (API 197, web 119)
pnpm typecheck      # tsc --noEmit in all workspaces
pnpm build          # all workspaces (api: tsc -> apps/api/dist,
                    #   web: vite -> apps/web/dist)
pnpm build:public   # public web variant (private API build unchanged)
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

## Import dari Arsip + auto-metadata

Import karya dari JSON Arsip Buku Gua, atau isi metadata otomatis dari
MyAnimeList (Jikan, gratis tanpa key) / TMDB (butuh `TMDB_API_KEY` di
`.env`). Buka halaman **Import** di aplikasi (menu Sistem, privat
saja), upload file JSON Arsip atau paste isinya, pratinjau dulu
(duplikat terdeteksi), lalu import yang dipilih — cover ikut
di-download ke storage lokal. Detail endpoint, format JSON, mapping
status, dan allowlist host cover: [docs/IMPORT.md](docs/IMPORT.md).

## API

112 routes in total (counted from `apps/api/src/routes/*.ts`). Full
reference: [docs/API.md](docs/API.md). Errors always use the envelope
`{ error: { code, message } }` and never leak internal details.
Pagination: `?page=&limit=` (default 20, max 100 — larger values are
clamped to 100), response `{ items, total, page, limit, totalPages }`
(`GET /api/collections` and `GET /api/goals` are the exceptions: they
return plain arrays).

| Endpoint                                                                                                                | Description                                                                            |
| ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `GET /api/health`                                                                                                       | Liveness probe: `{ status, version, time }`                                            |
| `GET /api/dashboard`                                                                                                    | Counts + `recentlyAdded`                                                               |
| `GET /api/works`, `GET /api/works/:id`                                                                                  | List / detail (paginated, filterable)                                                  |
| `POST /api/works`, `PATCH /api/works/:id`, `DELETE /api/works/:id`                                                      | Create / update / delete                                                               |
| `POST /api/works/:id/cover`                                                                                             | Upload a cover image                                                                   |
| `GET /api/genres`, `GET /api/tags`                                                                                      | Genre / tag vocabulary                                                                 |
| `GET /api/collections`, `GET /api/collections/:id`, `POST /api/collections`                                             | Collections                                                                            |
| `GET/POST/PATCH/DELETE /api/wiki/:id` (+ list)                                                                          | Wiki pages                                                                             |
| `GET/POST/PATCH/DELETE /api/characters/:id` (+ list)                                                                    | Characters                                                                             |
| `GET /api/characters/:id/relationships`                                                                                 | A character's relationships                                                            |
| `POST /api/characters/:id/appearances`                                                                                  | Link a character to a work                                                             |
| `GET/POST/PATCH/DELETE /api/universes/:id`, `/api/locations/:id`, `/api/organizations/:id`, `/api/events/:id` (+ lists) | Story world                                                                            |
| `POST /api/events/:id/participants`                                                                                     | Add an event participant                                                               |
| `GET/POST/PATCH/DELETE /api/progress/:id` (+ list)                                                                      | Reading/watching progress                                                              |
| `GET /api/progress/stats`, `GET /api/progress/work/:workId`                                                             | Progress stats / per-work progress                                                     |
| `GET /api/progress/history`, `GET /api/progress/:id/history`                                                            | Progress history (append-only snapshots)                                               |
| `GET/POST/DELETE /api/goals`                                                                                            | Reading goals (no edit; plain array)                                                   |
| `GET /api/insights`                                                                                                     | Data-quality findings (7 categories)                                                   |
| `POST /api/pely/chat`, `POST /api/pely/chat/confirm`                                                                    | PELY chat + two-step confirm                                                           |
| `GET/DELETE /api/pely/conversations/:id` (+ list)                                                                       | PELY conversations                                                                     |
| `GET/PUT /api/pely/provider`                                                                                            | PELY provider (`local` only)                                                           |
| `GET/POST/PATCH/DELETE /api/notes/:id`, `/api/theories/:id`, `/api/discussions/:id` (+ lists)                           | Notes, theories, discussions                                                           |
| `GET /api/search?q=…`                                                                                                   | FTS5 global search (400 without `q`)                                                   |
| `GET /api/graph`, `GET /api/graph/character/:id`                                                                        | Knowledge graph                                                                        |
| `GET /api/attachments`, `GET /api/attachments/:id`, `GET /api/attachments/:id/download`                                 | Attachments                                                                            |
| `POST /api/attachments`, `DELETE /api/attachments/:id`                                                                  | Upload / delete (≤ 10 MB)                                                              |
| `GET /api/export`, `POST /api/import`, `GET /api/backup`                                                                | Export / import / DB backup                                                            |
| `GET /api/activity`                                                                                                     | Activity log (read-only, newest first)                                                 |
| `GET /api/auth/status`                                                                                                  | `{ authenticated, passwordEnabled }` (public info)                                     |
| `POST /api/auth/login`, `POST /api/auth/logout`                                                                         | Private-mode password login/logout (404 when no password configured or in public mode) |

## Deployment

Homelab (Debian 13 + Docker) deployment, first-time seed, restore, and
updates: [docs/deployment.md](docs/deployment.md). Nothing is deployed
automatically; deployment is a manual, explicit step. The deployment
doc also covers the two build variants (public vs private) and the
optional private-mode password — public-only Docker deploy via
`VITE_APP_MODE=public PFL_MODE=public docker compose up --build -d`.

## Known limitations

Honest list — these are real, not hidden:

- **Docker images never built or run.** Docker is not installed on the
  development VM. The Dockerfiles, `docker-compose.yml`, and nginx config
  were reviewed statically and two real bugs were fixed in Phase 9
  (missing `seed-data.json` in the API image; nginx's 1 MB default body
  limit would have rejected 10 MB uploads), but a real
  `docker compose up --build` on the homelab is still the first true
  validation.
- **CI has never run (status unverified).** `.github/workflows/ci.yml`
  has been pushed, but no CI run status has been verified yet — check
  the Actions tab on GitHub before trusting the pipeline.
- **Work detail shows no progress percentage.** There is no total
  chapter/episode field on works, so progress can only show the current
  chapter/episode number, not a percent.
- **The Tracker goal form only creates global goals.** The API already
  supports per-work goals (`workId`), but the web form does not expose
  it yet.
- **PELY is keyword-based.** The local assistant matches Indonesian
  keyword patterns; it does not understand complex sentences, follow-up
  references ("yang kedua?"), or languages other than Indonesian.
- **The knowledge graph still has an estimated ~1 label collision**
  on a 45-node dataset (down from 13 after the force-directed layout
  fix) — small, still readable, but not zero.
- **Authentication is a single-user password, not multi-user auth.**
  Since round 3 the private variant can be locked with one shared
  password (`PFL_PRIVATE_PASSWORD_HASH`, scrypt; session cookie
  HttpOnly, 30 days). No per-user accounts or roles; brute-force
  protection is a basic in-memory limiter (5 failed logins/IP/60 s);
  logout only clears the cookie (a copied token stays valid until
  expiry); there is no server-side revocation. Without a password hash
  the private API is as open as before. Do not expose the private
  deployment to the public internet; keep it on the home LAN / behind
  Tailscale. Anyone who can reach an unlocked API can read, change,
  and delete everything.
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
