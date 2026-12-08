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

JSON export/import of library data is a Phase 6 feature
(`POST /api/backup/export`, `POST /api/backup/import` with validation).
Until then, the file-level backup above is the supported procedure.
