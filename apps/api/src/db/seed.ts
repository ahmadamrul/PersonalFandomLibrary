import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { db } from './index.js';
import { migrate } from './migrate.js';
import { works } from './schema.js';

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  return import.meta.url === pathToFileURL(resolve(entry)).href;
}

// Phase 1 seed placeholder. Idempotent: it never inserts anything yet.
// Real seed data comes in Phase 2 from the legacy static site export, so
// this deliberately inserts NO fake/placeholder rows — an empty works table
// simply means "nothing seeded yet".
export function seed(): void {
  migrate();

  const existing = db.select({ id: works.id }).from(works).limit(1).all();
  if (existing.length > 0) {
    console.log('seed: works table already has data, skipping');
    return;
  }

  console.log('seed: no seed data in phase 1');
}

if (isMainModule()) {
  try {
    seed();
  } catch (err) {
    console.error('seed: failed', err);
    process.exit(1);
  }
}
