# Setup

## Prerequisites

- Node.js ≥ 20 (22.5+ for `node:sqlite`; developed on Node 24.22.1)
- pnpm 10.34.9 (`corepack enable && corepack prepare pnpm@10.34.9 --activate`)

## Local development

```bash
git clone https://github.com/ahmadamrul/PersonalFandomLibrary.git
cd PersonalFandomLibrary
pnpm install
cp .env.example .env   # adjust ports/paths if needed; the API loads
                       # .env from the repo root automatically on startup
pnpm db:migrate        # creates data/database/pfl.db
pnpm db:seed           # demo data from the legacy static site (idempotent)
pnpm dev               # API on :3001, web on :5173
```

Open http://localhost:5173 — the dashboard shows live counts from the API.

## Useful commands

| Command                                      | What it does                                                                                  |
| -------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `pnpm dev` / `pnpm dev:api` / `pnpm dev:web` | Dev servers                                                                                   |
| `pnpm build`                                 | Production builds (all workspaces)                                                            |
| `pnpm test`                                  | Vitest in all workspaces                                                                      |
| `pnpm typecheck`                             | `tsc --noEmit` in all workspaces                                                              |
| `pnpm db:generate`                           | New migration from schema changes                                                             |
| `pnpm db:migrate`                            | Apply pending migrations                                                                      |
| `pnpm db:seed`                               | Seed demo data (11 works, 30 characters, …) from `apps/api/src/db/seed-data.json`; idempotent |
| `pnpm format`                                | Prettier across the repo                                                                      |

## Troubleshooting

- **`pnpm install` fails with `EPERM ... chown ... pnpm-lock.yaml.*`** —
  the sandbox user-namespace rejects `chown` during pnpm's atomic
  lockfile write. Workaround: delete `pnpm-lock.yaml` and run
  `pnpm install` again; the fresh write succeeds and the lockfile is
  regenerated. The error on `node_modules/.pnpm/lock.yaml` is cosmetic.
- **`drizzle-orm/node-sqlite` not found** — you are on stable Drizzle
  0.45; the driver only exists in the 1.0 RC line. The project pins
  `drizzle-orm` and `drizzle-kit` to `1.0.0-rc.6`.
- **Port already in use** — change `API_PORT` / Vite port in `.env` and
  `apps/web/vite.config.ts`.
