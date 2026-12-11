# Backup & restore

SQLite runs in WAL mode, so a plain file copy of `pfl.db` alone can be
inconsistent. Use one of these procedures.

**What to back up:** the database file **and** `data/storage`
(covers/attachments) together — the DB only stores paths, not file
contents. A database backup without the storage files restores the
library but leaves cover images and attachment downloads broken (404).

## Backup

### Via the API (recommended — works the same locally and in Docker)

```bash
# Consistent SQLite snapshot (VACUUM INTO, WAL-safe), streamed as a file
curl http://localhost:3001/api/backup -o "backups/pfl-$(date +%F).db"

# Whole-library JSON export (content only — no file bytes, see below)
curl -O -J http://localhost:3001/api/export
```

`GET /api/backup` reads a consistent snapshot (including WAL content)
and writes a complete, standalone `.db` file — no downtime, no stop
needed. `GET /api/export` returns the whole library as one versioned
JSON file (`{ version: 1, exportedAt, data: { <table>: [...] } }`);
`activity_logs` is deliberately not exported (append-only operational
history, not library content).

### Storage files (covers + attachments)

```bash
# Docker (named volumes pfl-db / pfl-storage)
docker run --rm -v pfl-storage:/data/storage \
  -v "$PWD/backups:/backups" \
  alpine tar czf "/backups/storage-$(date +%F).tar.gz" -C /data/storage .

# Bare metal / local dev
cp -r data/storage "backups/storage-$(date +%F)"
```

### Option B — stop, copy, start (short downtime, always consistent)

```bash
# Docker
docker compose stop api
docker run --rm -v pfl-db:/data/database \
  -v "$PWD/backups:/backups" \
  alpine cp /data/database/pfl.db "/backups/pfl-$(date +%F).db"
docker compose start api

# Bare metal / local dev (only when the API is stopped)
cp data/database/pfl.db "backups/pfl-$(date +%F).db"
cp -r data/storage "backups/storage-$(date +%F)"
```

Do **not** copy a live `pfl.db` while the API is running — the WAL file
may hold un-checkpointed frames and the copy can be inconsistent. Use
`GET /api/backup` (or stop the API first).

## Restore

### Restore a SQLite backup file

```bash
# 1. Stop the API so nothing writes while you replace the file
docker compose stop api          # or stop the bare-metal service

# 2. Replace the database file inside the volume (Docker)
docker run --rm \
  -v pfl-db:/data/database \
  -v "$PWD/backups:/backups:ro" \
  alpine cp /backups/pfl-YYYY-MM-DD.db /data/database/pfl.db

#    Bare metal / local dev instead:
#    cp backups/pfl-YYYY-MM-DD.db data/database/pfl.db

# 3. Remove any stale WAL sidecars from the old database
docker run --rm -v pfl-db:/data/database \
  alpine rm -f /data/database/pfl.db-wal /data/database/pfl.db-shm
#    Bare metal: rm -f data/database/pfl.db-wal data/database/pfl.db-shm

# 4. Restore the storage files the same way (Docker)
docker run --rm \
  -v pfl-storage:/data/storage \
  -v "$PWD/backups:/backups:ro" \
  alpine sh -c 'rm -rf /data/storage/* && cp -r /backups/storage-YYYY-MM-DD/. /data/storage/'
#    (tar.gz backup instead: tar xzf /backups/storage-YYYY-MM-DD.tar.gz -C /data/storage)
#    Bare metal: cp -r backups/storage-YYYY-MM-DD/. data/storage/

# 5. Start and verify
docker compose start api
curl http://localhost:3001/api/health
curl http://localhost:3001/api/dashboard   # counts should match the backup
```

> ⚠️ The database lives in the named volume `pfl-db`, **not** in a
> host `./data/` directory, so `cp backup.db data/database/pfl.db`
> does nothing for a Docker deployment — always restore through the
> volume as above.

### Restore from a JSON export (content only)

```bash
curl -X POST http://localhost:3001/api/import \
  -H 'Content-Type: application/json' --data-binary @pfl-export-*.json
# Response: { imported: {...}, skipped: {...} }
```

- Idempotent: rows whose id already exists are skipped and counted
  (`{ imported: {...}, skipped: {...} }`); nothing is deleted.
- The whole import is one transaction — any invalid row aborts it with
  a 400 naming the table and row. No partial import.
- **Attachment rows restore metadata only, not file bytes;** restore
  `data/storage` from a file backup for those, otherwise attachment
  downloads 404.

### Inspect the activity log

```bash
curl http://localhost:3001/api/activity
curl "http://localhost:3001/api/activity?entityType=attachment&action=create"
```

`GET /api/activity` is a read-only list (newest first, `?entityType=` /
`?action=` filters). Writes come only from the attachment/import
routes (see `apps/api/src/lib/activity.ts`).
