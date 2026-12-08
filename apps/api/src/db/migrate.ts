import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sqlite } from './index.js';

// The drizzle/ folder sits next to src/ (and next to dist/ after build),
// so it is two levels up from this file in both layouts.
const migrationsDir = resolve(
  fileURLToPath(new URL('.', import.meta.url)),
  '..',
  '..',
  'drizzle',
);

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  return import.meta.url === pathToFileURL(resolve(entry)).href;
}

// Apply every *.sql migration in apps/api/drizzle/ that has not been
// applied yet, in filename order. Applied versions are tracked in the
// _migrations table. Each migration runs inside its own transaction, so a
// failed file leaves no partial state behind. Synchronous by design:
// node:sqlite is a synchronous driver.
export function migrate(): void {
  if (!existsSync(migrationsDir)) {
    console.warn(`migrate: drizzle directory not found at ${migrationsDir}, skipping`);
    return;
  }

  sqlite.exec(
    `CREATE TABLE IF NOT EXISTS _migrations (
      version TEXT PRIMARY KEY,
      applied_at INTEGER NOT NULL
    );`,
  );

  const applied = new Set<string>(
    (
      sqlite.prepare('SELECT version FROM _migrations').all() as { version: string }[]
    ).map((row) => row.version),
  );

  const files = readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort();
  const pending = files.filter((file) => !applied.has(file));

  for (const file of pending) {
    const sql = readFileSync(join(migrationsDir, file), 'utf8');
    // node:sqlite has no transaction() helper, so wrap manually.
    sqlite.exec('BEGIN');
    try {
      sqlite.exec(sql);
      sqlite
        .prepare('INSERT INTO _migrations (version, applied_at) VALUES (?, ?)')
        .run(file, Date.now());
      sqlite.exec('COMMIT');
    } catch (err) {
      sqlite.exec('ROLLBACK');
      throw err;
    }
    console.log(`migrate: applied ${file}`);
  }

  console.log(
    `migrate: done (${pending.length} newly applied, ${applied.size} already applied)`,
  );
}

if (isMainModule()) {
  try {
    migrate();
  } catch (err) {
    console.error('migrate: failed', err);
    process.exit(1);
  }
}
