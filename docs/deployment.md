# Deployment (homelab-ready, NOT yet deployed)

The application is prepared for a Debian 13 homelab server but is **not
deployed there**. Deploy only when explicitly requested. Nothing in this
repo deploys itself: there is no deploy script, no webhook, and CI has
never run (see [Not yet validated](#not-yet-validated)).

Target environment assumed below: Debian 13 (trixie) with Docker Engine
and Docker Compose v2 installed, on the home LAN. The app is a
single-user local app with **no authentication** — do not expose it to
the public internet. Reach it on the LAN, or over Tailscale.

## 0. Prerequisites on the homelab

```bash
# Docker Engine + Compose plugin (Debian 13)
sudo apt-get update
sudo apt-get install -y ca-certificates curl
sudo install -m 0755 -d /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/debian/gpg \
  -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] \
  https://download.docker.com/linux/debian $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
  | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io \
  docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker "$USER"   # log out and back in afterwards
docker --version && docker compose version
```

Also needed on the homelab: `git`, Node.js ≥ 20, and pnpm 10.34.9
(only for the bare-metal path and for running migrations/seed outside
the container; the Docker path builds everything inside the images).

```bash
git --version; node --version
corepack enable && corepack prepare pnpm@10.34.9 --activate
```

## 1. First deployment (Docker Compose, recommended)

```bash
# 1. Get the code
git clone https://github.com/ahmadamrul/PersonalFandomLibrary.git
cd PersonalFandomLibrary
git log --oneline -3        # confirm you are on main, post-Phase 9

# 2. (Optional) environment overrides. The compose file already sets
#    sane production defaults (DATABASE_PATH=/data/database/pfl.db,
#    STORAGE_ROOT=/data/storage, API on :3001, web on :5173).
#    Only create a .env if you need to change a port:
#    cp .env.example .env   # then edit API_PORT / ports as needed
#    NOTE: a repo-root .env is NOT read by docker compose for the
#    container's own variables — it only fills ${VAR} references in
#    docker-compose.yml. The API inside the container reads its
#    environment from the compose file, not from a .env file.

# 3. Build and start. FIRST BUILD — this has never been run anywhere
#    before (see "Not yet validated"). Watch the output for errors.
docker compose up --build -d

# 4. Check health
docker compose ps
docker compose logs -f api     # Ctrl-C to stop following
curl http://localhost:3001/api/health
# Expected: {"status":"ok","version":"0.1.0","time":"..."}
curl http://localhost:5173/     # SPA HTML
curl http://localhost:5173/api/health   # same health via the nginx proxy
```

- API: http://\<host\>:3001 (`/api/health` for the healthcheck)
- Web: http://\<host\>:5173 (nginx serving the SPA, `/api` proxied to
  the `api` service, so the browser never talks to the API directly)
- Data persists in Docker volumes `pfl-db` (`/data/database`) and
  `pfl-storage` (`/data/storage`). Containers restart `unless-stopped`;
  the API has a healthcheck on `/api/health` (30 s interval, 3 retries).
- From another machine on the LAN, use the homelab's LAN IP instead of
  `localhost`, e.g. `http://192.168.1.10:5173`. The SPA calls `/api` on
  the same origin, so no CORS change is needed for LAN access.

## 2. First-time seed (optional — only if you want the demo data)

A fresh deployment starts with an **empty library** (migrations run
automatically on API startup; there is no seed data unless you ask for
it). To load the demo data from the legacy static site (11 works,
30 characters, 23 relationships, 4 universes, 18 events, …):

```bash
# Inside the running api container. seed-data.json is baked into the
# image next to the compiled seed script (docker/api.Dockerfile).
docker compose exec api node apps/api/dist/db/seed.js
# Expected: seed: done (works=11, characters=30, ...)
# Idempotent: if works already exist it prints "seed: already seeded"
# and inserts nothing. Safe to run twice.

curl http://localhost:3001/api/dashboard
# Expected: {"works":11,"characters":30,...}
```

Do **not** seed a library that already has real data — the seed is a
no-op in that case by design, but it is meant for a fresh start only.

## 3. Restore from backup / export

### Restore a SQLite backup file (full restore, incl. storage)

The database lives in the named volume `pfl-db`, not in `./data`, so
restore goes through a throwaway container — never by copying into a
host path that the compose file does not mount.

```bash
# 1. Stop the API so nothing writes while you replace the file
docker compose stop api

# 2. Replace the database file inside the volume
docker run --rm \
  -v pfl-db:/data/database \
  -v "$PWD/backups:/backups:ro" \
  alpine cp /backups/pfl-YYYY-MM-DD.db /data/database/pfl.db

# 3. Restore the storage files the same way (covers + attachments)
docker run --rm \
  -v pfl-storage:/data/storage \
  -v "$PWD/backups:/backups:ro" \
  alpine sh -c 'rm -rf /data/storage/* && cp -r /backups/storage-YYYY-MM-DD/. /data/storage/'

# 4. Remove any stale WAL sidecars from the old database, then start
docker run --rm -v pfl-db:/data/database \
  alpine rm -f /data/database/pfl.db-wal /data/database/pfl.db-shm
docker compose start api
curl http://localhost:3001/api/health
curl http://localhost:3001/api/dashboard   # counts should match the backup
```

### Restore from a JSON export (content only, keeps the current DB file)

```bash
curl -X POST http://localhost:3001/api/import \
  -H 'Content-Type: application/json' \
  --data-binary @pfl-export-YYYY-MM-DD.json
# Response: { imported: {...}, skipped: {...} }
# - Rows whose id already exists are SKIPPED, never overwritten.
# - The whole import is one transaction: any invalid row aborts it (400).
# - Attachment rows restore METADATA only. File bytes are NOT in the
#   JSON — restore data/storage from a file backup or attachment
#   downloads will 404. Use the SQLite-backup restore above when the
#   files matter.
```

Full backup procedures: [backup.md](backup.md).

## 4. Updates (git pull + migrate)

```bash
cd PersonalFandomLibrary
git pull --ff-only origin main

# Rebuild images and restart. Migrations run automatically when the
# new API container starts (tracked in _migrations; already-applied
# files are skipped). No manual migrate step is needed for Docker.
docker compose up --build -d
docker compose logs -f api
curl http://localhost:3001/api/health

# Back up BEFORE updating, every time (cheap insurance):
curl http://localhost:3001/api/backup -o "backups/pfl-$(date +%F).db"
```

If a future release ever ships a migration that needs a manual step,
it will be called out in the release notes — the Phase 1–9 migrations
(0001–0004) need none.

## 5. Bare-metal alternative (no Docker)

```bash
# From the repo root, on the homelab (Node 24 + pnpm 10.34.9 required)
pnpm install --frozen-lockfile
pnpm build

# Seed (optional, fresh DB only). Run from SOURCE via tsx — the compiled
# dist/db/seed.js needs seed-data.json next to it, which `pnpm build`
# does not copy. `pnpm db:seed` reads the JSON from src/ and works.
pnpm db:seed

# Start the API (migrations run automatically on startup)
DATABASE_PATH=/var/lib/pfl/pfl.db STORAGE_ROOT=/var/lib/pfl/storage \
  API_HOST=0.0.0.0 API_PORT=3001 WEB_ORIGIN=http://<homelab-ip>:5173 \
  node apps/api/dist/index.js

# Serve apps/web/dist with any static server (nginx/caddy) + /api proxy.
# Example nginx location (in addition to the SPA fallback):
#   location /api/ { proxy_pass http://127.0.0.1:3001; }
# See docker/nginx.conf for the reference config used in Docker.
```

For a persistent service, wrap the API command in a systemd unit
(`WorkingDirectory=<repo>`, `Restart=on-failure`, `EnvironmentFile=`
pointing at a file with the variables above) — no unit file is shipped
in this repo yet.

## 6. Environment variables

See `.env.example`. In Docker, the variables that matter are set in
`docker-compose.yml` (the container never reads a repo-root `.env`).
For bare metal, put them in the systemd `EnvironmentFile` or export
them before starting node.

| Variable           | Default                 | Notes                                                 |
| ------------------ | ----------------------- | ----------------------------------------------------- |
| `NODE_ENV`         | `development`           | Set `production` in Docker (already set in the image) |
| `API_HOST`         | `127.0.0.1`             | `0.0.0.0` in Docker / bare metal                      |
| `API_PORT`         | `3001`                  |                                                       |
| `DATABASE_PATH`    | `data/database/pfl.db`  | Absolute in Docker: `/data/database/pfl.db`           |
| `STORAGE_ROOT`     | `data/storage`          | Absolute in Docker: `/data/storage`                   |
| `WEB_ORIGIN`       | `http://localhost:5173` | CORS allow-list (single origin)                       |
| `MAX_UPLOAD_BYTES` | `10485760` (10 MiB)     | Upload cap; nginx allows 12 MB                        |

## Notes

- Never put the live SQLite file on a network share (WAL + locking).
- Keep `data/database` and `data/storage` on the same host/volume as
  the container, or use a local bind mount.
- The API binds `0.0.0.0` in Docker so the `web` container and the host
  can reach it; the API port (3001) is published on the host only for
  healthchecks/debugging — normal use goes through the web container
  on :5173.
- Backups: see [backup.md](backup.md). Back up before every update.

## Not yet validated

Be honest about this before calling the deployment "done":

- **Docker images have never been built or run.** Docker is not
  installed on the development VM, so `docker compose up --build` has
  never executed. The Dockerfiles, compose file, and nginx config were
  reviewed statically in Phase 9 and two real bugs were fixed
  (`seed-data.json` was missing from the API image, so
  `node dist/db/seed.js` would have failed with ENOENT; nginx's 1 MB
  default `client_max_body_size` would have rejected 10 MB uploads
  with 413 — now 12 MB). The first build on the homelab is the real
  validation; if it fails, the failure is in the Dockerfiles, not in
  the app code (which passes typecheck, 121 tests, and a full smoke
  test from a fresh database — see Phase 9 report).
- **CI has never run.** `.github/workflows/ci.yml` exists in the repo
  but could not be pushed: the GitHub token used for this repo has
  Contents read+write only, no Workflows permission (pushing the
  workflow file returns 403). The repo owner must add the workflow
  file manually (web UI or a token with workflow scope) before CI runs.
  Until then, run `pnpm typecheck && pnpm test && pnpm build` locally
  before every push.
- **Uploads above 10 MB were never tested live**, and the 12 MB nginx
  limit is sized from the config default, not from a live test.
- **The systemd bare-metal path has no shipped unit file** and has
  never been run as a service — it is documented from the commands
  that work locally, not from a live homelab run.
