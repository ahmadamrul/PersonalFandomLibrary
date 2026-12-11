import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { db, sqlite } from '../db/index.js';
import {
  attachments,
  characterAppearances,
  characterRelationships,
  characters,
  collectionItems,
  collections,
  discussions,
  eventParticipants,
  events,
  externalReferences,
  genres,
  locations,
  notes,
  organizations,
  readingProgress,
  tags,
  theories,
  universes,
  wikiPages,
  workGenres,
  workTags,
  works,
} from '../db/schema.js';
import { logActivity } from '../lib/activity.js';
import { formatZodError, sendError } from '../lib/errors.js';

// ---------------------------------------------------------------------------
// Export / Import / Backup API (Phase 8)
// ---------------------------------------------------------------------------
// - GET /api/export — the whole library as ONE versioned JSON file:
//   { version: 1, exportedAt, data: { <table>: [rows...] } }. Every
//   content table is included (see EXPORT_TABLES below); activity_logs
//   is deliberately NOT exported — it is append-only operational history,
//   not library content — and neither is the internal _migrations table
//   or the FTS5 search index (both are rebuilt from the content).
//   Served as a download (Content-Disposition: attachment).
// - POST /api/import — accepts exactly that format. Idempotent: a row
//   whose id already exists is SKIPPED and counted, never overwritten
//   and never duplicated; nothing already in the DB is deleted. The
//   whole import runs inside ONE transaction: any invalid row (bad
//   shape, missing required field, dangling foreign key) aborts the
//   import with a 400 naming the table and row — no partial import.
//   LIMITATION: attachment rows restore METADATA only (fileName,
//   storedPath, ...). The file bytes live under STORAGE_ROOT and are
//   NOT in the JSON — restore them with a storage backup (see
//   GET /api/backup + docs/backup.md), otherwise downloads 404.
// - GET /api/backup — a full SQLite file backup. The DB runs in WAL
//   mode, so a plain copy of pfl.db can miss un-checkpointed frames
//   and be inconsistent. This endpoint runs `VACUUM INTO <tmp file>`,
//   which reads a consistent snapshot (including WAL content) and
//   writes a complete, standalone .db file atomically, then streams
//   that file as a download named pfl-backup-YYYYMMDD.db. The live DB
//   file itself is never sent. VACUUM INTO cannot run inside a
//   transaction and needs a non-existent target path — a fresh uuid
//   path under os.tmpdir() is used and deleted after the stream ends.
//   Back up data/storage (covers/attachments) alongside the .db file:
//   the DB only stores relative paths, not file contents.
// - Activity logging: a successful import writes one `import` log row
//   (see lib/activity.ts). Export and backup are reads and write none.

const EXPORT_VERSION = 1 as const;

interface ExportColumn {
  js: string;
  db: string;
  json?: boolean;
}

interface ExportTable {
  key: string;
  table: SQLiteTable;
  tableName: string;
  columns: ExportColumn[];
}

const c = (js: string, db?: string, json?: boolean): ExportColumn => ({
  js,
  db: db ?? js.replace(/[A-Z]/g, (ch) => `_${ch.toLowerCase()}`),
  ...(json === true ? { json: true } : {}),
});

const ts = (extra: ExportColumn[]): ExportColumn[] => [
  c('id'),
  ...extra,
  c('createdAt'),
  c('updatedAt'),
];

// FK-safe import order: vocabulary -> works -> links -> characters ->
// relationships/appearances -> universes -> locations/organizations/
// events -> participants -> standalone content -> collections -> items
// -> attachments / external references.
const EXPORT_TABLES: ExportTable[] = [
  { key: 'genres', table: genres, tableName: 'genres', columns: ts([c('name')]) },
  { key: 'tags', table: tags, tableName: 'tags', columns: ts([c('name')]) },
  {
    key: 'works',
    table: works,
    tableName: 'works',
    columns: ts([
      c('title'),
      c('originalTitle'),
      c('altTitles', undefined, true),
      c('description'),
      c('mediaType'),
      c('status'),
      c('releaseYear'),
      c('author'),
      c('artist'),
      c('studio'),
      c('publisher'),
      c('rating'),
      c('coverPath'),
    ]),
  },
  {
    key: 'workTags',
    table: workTags,
    tableName: 'work_tags',
    columns: [c('id'), c('workId'), c('tagId'), c('createdAt')],
  },
  {
    key: 'workGenres',
    table: workGenres,
    tableName: 'work_genres',
    columns: [c('id'), c('workId'), c('genreId'), c('createdAt')],
  },
  {
    key: 'characters',
    table: characters,
    tableName: 'characters',
    columns: ts([
      c('workId'),
      c('name'),
      c('altNames', undefined, true),
      c('portraitPath'),
      c('description'),
      c('personality'),
      c('abilities', undefined, true),
      c('affiliations', undefined, true),
      c('firstAppearance'),
    ]),
  },
  {
    key: 'characterRelationships',
    table: characterRelationships,
    tableName: 'character_relationships',
    columns: ts([c('fromId'), c('toId'), c('type'), c('description')]),
  },
  {
    key: 'characterAppearances',
    table: characterAppearances,
    tableName: 'character_appearances',
    columns: [c('id'), c('characterId'), c('workId'), c('role'), c('firstAppearance'), c('createdAt')],
  },
  {
    key: 'universes',
    table: universes,
    tableName: 'universes',
    columns: ts([c('name'), c('description'), c('workId')]),
  },
  {
    key: 'locations',
    table: locations,
    tableName: 'locations',
    columns: ts([c('name'), c('description'), c('universeId'), c('parentId'), c('workId')]),
  },
  {
    key: 'organizations',
    table: organizations,
    tableName: 'organizations',
    columns: ts([c('name'), c('description'), c('universeId'), c('parentId'), c('workId')]),
  },
  {
    key: 'events',
    table: events,
    tableName: 'events',
    columns: ts([
      c('universeId'),
      c('workId'),
      c('title'),
      c('description'),
      c('dateText'),
      c('sortOrder'),
      c('importance'),
    ]),
  },
  {
    key: 'eventParticipants',
    table: eventParticipants,
    tableName: 'event_participants',
    columns: [c('id'), c('eventId'), c('characterId'), c('role'), c('createdAt')],
  },
  {
    key: 'wikiPages',
    table: wikiPages,
    tableName: 'wiki_pages',
    columns: ts([c('workId'), c('title'), c('contentMarkdown')]),
  },
  {
    key: 'theories',
    table: theories,
    tableName: 'theories',
    columns: ts([
      c('workId'),
      c('title'),
      c('body'),
      c('status'),
      c('evidence'),
      c('counterarguments'),
    ]),
  },
  {
    key: 'notes',
    table: notes,
    tableName: 'notes',
    columns: ts([
      c('entityType'),
      c('entityId'),
      c('title'),
      c('bodyMarkdown'),
      c('tags', undefined, true),
    ]),
  },
  {
    key: 'discussions',
    table: discussions,
    tableName: 'discussions',
    columns: ts([
      c('title'),
      c('dateText'),
      c('workId'),
      c('topic'),
      c('content'),
      c('conclusions'),
      c('unresolved'),
      c('source'),
    ]),
  },
  {
    key: 'readingProgress',
    table: readingProgress,
    tableName: 'reading_progress',
    columns: ts([
      c('workId'),
      c('status'),
      c('currentChapter'),
      c('currentEpisode'),
      c('currentVolume'),
      c('currentSeason'),
      c('startedAt'),
      c('completedAt'),
      c('rating'),
      c('notes'),
    ]),
  },
  {
    key: 'collections',
    table: collections,
    tableName: 'collections',
    columns: ts([c('name'), c('description')]),
  },
  {
    key: 'collectionItems',
    table: collectionItems,
    tableName: 'collection_items',
    columns: [c('id'), c('collectionId'), c('entityType'), c('entityId'), c('createdAt')],
  },
  {
    key: 'attachments',
    table: attachments,
    tableName: 'attachments',
    columns: ts([
      c('entityType'),
      c('entityId'),
      c('fileName'),
      c('storedPath'),
      c('mimeType'),
      c('sizeBytes'),
    ]),
  },
  {
    key: 'externalReferences',
    table: externalReferences,
    tableName: 'external_references',
    columns: ts([c('entityType'), c('entityId'), c('label'), c('url')]),
  },
];

const EXPORT_TABLE_BY_KEY = new Map(EXPORT_TABLES.map((t) => [t.key, t]));

const importEnvelopeSchema = z.object({
  version: z.literal(EXPORT_VERSION),
  exportedAt: z.string().optional(),
  data: z.record(z.unknown()),
});

type RowObject = Record<string, unknown>;

function isRowObject(value: unknown): value is RowObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// One INSERT OR IGNORE per row through the raw node:sqlite handle (the
// Drizzle insert builder cannot take a table chosen at runtime without
// lying to its types; the SQL text here is built ONLY from the
// whitelisted EXPORT_TABLES constants — table/column names never come
// from the client — and every value is a bound parameter).
// Returns true when the row was actually inserted.
function insertRowIgnore(table: ExportTable, row: RowObject, now: number): boolean {
  const values: unknown[] = [];
  for (const col of table.columns) {
    let value = row[col.js];
    if (value === undefined) {
      // created_at / updated_at default to import time when absent.
      value =
        col.js === 'createdAt' || col.js === 'updatedAt' ? now : null;
    }
    if (col.json === true && value !== null) {
      if (typeof value === 'string') {
        // Already a JSON string (e.g. hand-written export): store as-is
        // after verifying it parses.
        try {
          JSON.parse(value);
        } catch {
          throw new Error(`column ${col.js} is not valid JSON`);
        }
        values.push(value);
      } else {
        values.push(JSON.stringify(value));
      }
    } else {
      values.push(value);
    }
  }
  const sql =
    `INSERT OR IGNORE INTO "${table.tableName}" ` +
    `(${table.columns.map((col) => `"${col.db}"`).join(', ')}) VALUES ` +
    `(${table.columns.map(() => '?').join(', ')})`;
  // Values are driver-compatible by construction (strings, numbers,
  // null, or JSON-stringified values); anything else throws inside
  // run() and is treated as a failed row by the caller.
  const info = sqlite
    .prepare(sql)
    .run(...(values as (string | number | bigint | Buffer | null)[]));
  return info.changes > 0;
}

export function backupRoutes(app: FastifyInstance): void {
  app.get('/api/export', async (request, reply) => {
    const data: Record<string, unknown[]> = {};
    for (const table of EXPORT_TABLES) {
      // Drizzle parses mode:'json' columns back into real arrays, so
      // the export contains plain JSON values, not JSON strings.
      data[table.key] = (await db.select().from(table.table)) as unknown[];
    }
    const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
    return reply
      .header(
        'Content-Disposition',
        `attachment; filename="pfl-export-${stamp}.json"`,
      )
      .type('application/json')
      .send({
        version: EXPORT_VERSION,
        exportedAt: new Date().toISOString(),
        data,
      });
  });

  app.post('/api/import', async (request, reply) => {
    const parsed = importEnvelopeSchema.safeParse(request.body);
    if (!parsed.success) {
      sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        `import must be { version: 1, exportedAt?: string, data: { <table>: [...] } }: ${formatZodError(parsed.error)}`,
      );
      return;
    }
    const { data } = parsed.data;
    const unknownKeys = Object.keys(data).filter(
      (key) => !EXPORT_TABLE_BY_KEY.has(key),
    );
    if (unknownKeys.length > 0) {
      sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        `unknown table(s) in import data: ${unknownKeys.join(', ')}`,
      );
      return;
    }
    // Validate row shapes BEFORE opening the transaction so a bad
    // payload fails fast with a clear message.
    for (const [key, rows] of Object.entries(data)) {
      if (!Array.isArray(rows)) {
        sendError(
          reply,
          400,
          'VALIDATION_ERROR',
          `import data.${key} must be an array of rows`,
        );
        return;
      }
      for (const row of rows) {
        if (!isRowObject(row)) {
          sendError(
            reply,
            400,
            'VALIDATION_ERROR',
            `import data.${key} contains a row that is not an object`,
          );
          return;
        }
        if (typeof row.id !== 'string' || row.id === '') {
          sendError(
            reply,
            400,
            'VALIDATION_ERROR',
            `import data.${key} contains a row without a string id`,
          );
          return;
        }
      }
    }

    const imported: Record<string, number> = {};
    const skipped: Record<string, number> = {};
    const now = Date.now();
    sqlite.exec('BEGIN');
    try {
      for (const table of EXPORT_TABLES) {
        const rows = data[table.key];
        if (rows === undefined) continue;
        const typedRows = rows as RowObject[];
        const existing = new Set<string>(
          (
            sqlite
              .prepare(`SELECT id FROM "${table.tableName}"`)
              .all() as { id: string }[]
          ).map((r) => r.id),
        );
        imported[table.key] = 0;
        skipped[table.key] = 0;
        const failed: RowObject[] = [];
        const attempt = (row: RowObject): boolean => {
          try {
            return insertRowIgnore(table, row, now);
          } catch {
            return false;
          }
        };
        // Local counters: noUncheckedIndexedAccess makes Record
        // reads possibly undefined, so += on the record itself is not
        // allowed; the totals are written back once per table below.
        let importedCount = 0;
        let skippedCount = 0;
        for (const row of typedRows) {
          if (existing.has(row.id as string)) {
            skippedCount += 1;
            continue;
          }
          if (attempt(row)) {
            importedCount += 1;
            existing.add(row.id as string);
          } else {
            failed.push(row);
          }
        }
        // Second pass: a row can fail on the first attempt only because
        // a row it references (self-reference, e.g. locations.parent_id)
        // had not been inserted yet. Retry once, in the same order.
        for (const row of failed.splice(0)) {
          if (attempt(row)) {
            importedCount += 1;
            existing.add(row.id as string);
          } else {
            failed.push(row);
          }
        }
        imported[table.key] = importedCount;
        skipped[table.key] = skippedCount;
        if (failed.length > 0) {
          const ids = failed
            .slice(0, 5)
            .map((row) => String(row.id))
            .join(', ');
          throw new Error(
            `could not import ${failed.length} row(s) into ${table.key} ` +
              `(ids: ${ids}${failed.length > 5 ? ', …' : ''}) — ` +
              `missing required field or a referenced row does not exist`,
          );
        }
      }
      sqlite.exec('COMMIT');
    } catch (err) {
      try {
        sqlite.exec('ROLLBACK');
      } catch {
        // Already rolled back / no transaction; the original error is
        // what the client needs to see.
      }
      sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        err instanceof Error ? err.message : 'import failed',
      );
      return;
    }

    await logActivity('import', 'library', null, { imported, skipped });
    return { imported, skipped };
  });

  app.get('/api/backup', async (request, reply) => {
    const stamp = new Date().toISOString().slice(0, 10).replaceAll('-', '');
    const tmpPath = join(tmpdir(), `pfl-backup-${randomUUID()}.db`);
    try {
      // VACUUM INTO writes a complete standalone copy (WAL content
      // included) and refuses to overwrite, so the uuid path is fresh
      // by construction. Single quotes in the path are escaped the
      // SQLite way (doubled) — the path itself is generated here,
      // never taken from the client.
      sqlite.exec(
        `VACUUM INTO '${tmpPath.replace(/'/g, "''")}'`,
      );
    } catch (err) {
      sendError(
        reply,
        500,
        'INTERNAL_ERROR',
        `backup failed: ${err instanceof Error ? err.message : 'unknown error'}`,
      );
      return;
    }
    if (!existsSync(tmpPath)) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'backup file was not created');
      return;
    }
    const stream = createReadStream(tmpPath);
    stream.on('close', () => {
      try {
        unlinkSync(tmpPath);
      } catch {
        // Temp file cleanup is best-effort; a leftover uuid-named file
        // in os.tmpdir() is harmless.
      }
    });
    return reply
      .header(
        'Content-Disposition',
        `attachment; filename="pfl-backup-${stamp}.db"`,
      )
      .type('application/x-sqlite3')
      .send(stream);
  });
}
