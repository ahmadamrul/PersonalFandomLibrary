import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/node-sqlite';
import { config } from '../config.js';
import * as schema from './schema.js';

// Use Node's built-in node:sqlite driver via drizzle-orm 1.0 RC
// (drizzle-orm/node-sqlite). No native build step is needed, which keeps
// the project installable in sandboxed environments.
// Create the parent folder first so opening the database never crashes
// on a fresh checkout (config.databasePath is already absolute).
mkdirSync(dirname(config.databasePath), { recursive: true });

const sqlite = new DatabaseSync(config.databasePath);
sqlite.exec('PRAGMA journal_mode = WAL;');
sqlite.exec('PRAGMA foreign_keys = ON;');
sqlite.exec('PRAGMA busy_timeout = 5000;');

export { sqlite };
// Drizzle 1.0 RC: schema is not passed to drizzle() anymore — tables are
// imported directly where queries run, and relations (when needed) are
// passed via the `relations` config key.
export const db = drizzle({ client: sqlite });
