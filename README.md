# Personal Fandom Library

A private, personal knowledge platform for organizing everything related to
fictional and entertainment universes: novels, manga, manhwa, anime, movies,
TV series, drama, and games. It combines a media library, a fandom wiki, a
character database, lore and timelines, a reading/watching tracker, notes,
theories, a discussion archive, global search, and a knowledge graph.

> **Status: Phase 1 — Foundation.** The monorepo builds and tests pass, the
> API serves health + dashboard endpoints from a real SQLite database, and
> the web app renders a dashboard from live API data. Feature modules
> (library CRUD, wiki, tracker, search, graph, …) land in Phases 2–9.

## Tech stack

| Layer    | Choice |
|----------|--------|
| Frontend | React 18 + TypeScript + Vite + Tailwind CSS + React Router + TanStack Query + lucide-react |
| Backend  | Node.js + TypeScript + Fastify 5 + Zod |
| Database | SQLite (WAL) + Drizzle ORM 1.0 RC + migrations + FTS5 (Phase 6) |
| Tooling  | pnpm workspaces, Vitest, ESLint, Prettier |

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
├── packages/
│   └── shared/     # Shared types + Zod schemas
├── data/
│   ├── database/   # SQLite file (created at runtime, never committed)
│   └── storage/    # Uploaded covers/posters/attachments (never committed)
├── docs/           # Architecture, setup, deployment, backup
├── docker/         # Dockerfiles
├── scripts/        # Helper scripts
├── .github/        # CI workflow
├── docker-compose.yml
├── pnpm-workspace.yaml
└── .env.example
```

## Requirements

- Node.js ≥ 20 (22.5+ required for `node:sqlite`; tested on Node 24)
- pnpm ≥ 9

## Local development

```bash
# Install dependencies
pnpm install

# Copy env and adjust if needed
cp .env.example .env

# Create + migrate the database
pnpm db:migrate

# Run API (http://127.0.0.1:3001) and web (http://localhost:5173)
pnpm dev

# Or run them separately
pnpm dev:api
pnpm dev:web
```

## Database

Migrations live in `apps/api/drizzle/` as versioned SQL files and are applied
by `apps/api/src/db/migrate.ts` (tracked in the `_migrations` table).

```bash
pnpm db:generate   # generate a migration from schema changes (drizzle-kit)
pnpm db:migrate    # apply pending migrations
pnpm db:seed       # seed demo data (placeholder in Phase 1; real seed in Phase 2)
```

## Testing

```bash
pnpm test           # all workspaces
pnpm --filter @pfl/api test
pnpm --filter @pfl/web test
```

## Build

```bash
pnpm build          # all workspaces
pnpm --filter @pfl/api build    # tsc -> apps/api/dist
pnpm --filter @pfl/web build    # vite -> apps/web/dist
```

## Docker

```bash
docker compose up --build
# API on http://localhost:3001, web on http://localhost:5173
# Data persists in the named volumes pfl-db and pfl-storage.
```

See [docs/deployment.md](docs/deployment.md) for homelab (Debian 13)
deployment. The app is **not** deployed to any server automatically.

## Backup and restore

```bash
# Backup (SQLite WAL-safe: use the online backup via sqlite3 or copy after checkpoint)
pnpm --filter @pfl/api db:migrate  # ensures schema is current first
```

Full procedures: [docs/backup.md](docs/backup.md).

## API

| Endpoint | Description |
|----------|-------------|
| `GET /api/health` | Liveness probe: `{ status, version, time }` |
| `GET /api/dashboard` | Counts from the database + `recentlyAdded` |

More endpoints arrive with Phases 2–6. Errors always use the envelope
`{ error: { code, message } }` and never leak internal details.

## Repository

- GitHub: https://github.com/ahmadamrul/PersonalFandomLibrary (public;
  kept public so the previous static site's GitHub Pages stays reachable
  until the new app replaces it)
- Branch: `main`
- The previous static site is preserved as a Muse artifact
  (`legendary-hero-wives`) and is not part of this repository.
