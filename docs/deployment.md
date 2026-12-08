# Deployment (homelab-ready, not auto-deployed)

The application is prepared for a Debian 13 homelab server but is **not**
deployed there automatically. Deploy only when explicitly requested.

## Docker Compose (recommended)

```bash
docker compose up --build -d
docker compose ps
docker compose logs -f api
```

- API: http://<host>:3001 (`/api/health` for the healthcheck)
- Web: http://<host>:5173 (nginx serving the SPA, `/api` proxied to `api`)
- Data persists in Docker volumes `pfl-db` (`/data/database`) and
  `pfl-storage` (`/data/storage`). Containers restart
  `unless-stopped`; the API has a healthcheck on `/api/health`.

## Bare-metal (systemd-style)

```bash
pnpm install --frozen-lockfile
pnpm build
DATABASE_PATH=/var/lib/pfl/pfl.db STORAGE_ROOT=/var/lib/pfl/storage \
  API_HOST=0.0.0.0 API_PORT=3001 node apps/api/dist/index.js
# Serve apps/web/dist with any static server (nginx/caddy) + /api proxy.
```

## Environment variables

See `.env.example`. The only required values in production are
`DATABASE_PATH`, `STORAGE_ROOT`, and `WEB_ORIGIN` (CORS allow-list).

## Notes

- Never put the live SQLite file on a network share (WAL + locking).
- Keep `data/database` and `data/storage` on the same host volume as
  the container, or use a local bind mount.
- Backups: see [backup.md](backup.md).
