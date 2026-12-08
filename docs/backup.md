# Backup & restore

SQLite runs in WAL mode, so a plain file copy of `pfl.db` alone can be
inconsistent. Use one of these procedures.

## Backup

```bash
# Option A — SQLite online backup via the API container (recommended)
docker compose exec api node -e "
const { DatabaseSync } = require('node:sqlite');
const src = new DatabaseSync('/data/database/pfl.db', { readOnly: true });
src.exec('VACUUM INTO \"/tmp/pfl-backup.db\"');
" 2>/dev/null || echo "use option B"
docker compose cp api:/tmp/pfl-backup.db ./backups/pfl-$(date +%F).db

# Option B — stop, copy, start (short downtime, always consistent)
docker compose stop api
cp data/database/pfl.db backups/pfl-$(date +%F).db
cp -r data/storage backups/storage-$(date +%F)
docker compose start api
```

Always back up `data/storage` (covers/attachments) together with the
database — the DB only stores paths, not file contents.

## Restore

```bash
docker compose stop api
cp backups/pfl-YYYY-MM-DD.db data/database/pfl.db
rm -f data/database/pfl.db-wal data/database/pfl.db-shm
cp -r backups/storage-YYYY-MM-DD/* data/storage/
docker compose start api
curl http://localhost:3001/api/health
```

## Export / import (JSON)

Implemented in Phase 8 (`apps/api/src/routes/backup.ts`):

- `GET /api/export` — the whole library as one versioned JSON file
  (`{ version: 1, exportedAt, data: { <table>: [...] } }`), served as
  a download. Every content table is included; `activity_logs` is not
  (append-only operational history, not library content).
- `POST /api/import` — accepts exactly that format. Idempotent: rows
  whose id already exists are skipped and counted
  (`{ imported: {...}, skipped: {...} }`); nothing is deleted. The
  whole import is one transaction — any invalid row aborts it with a
  400. Attachment rows restore metadata only, not file bytes; restore
  `data/storage` from a file backup for those.
- `GET /api/activity` — read-only list of the activity log (newest
  first, `?entityType=` / `?action=` filters). Writes come only from
  the new attachment/import routes (see `apps/api/src/lib/activity.ts`).

```bash
curl -O -J http://localhost:3001/api/export
curl -X POST http://localhost:3001/api/import \
  -H 'Content-Type: application/json' --data-binary @pfl-export-*.json
curl http://localhost:3001/api/backup -o pfl-backup-$(date +%F).db
```
