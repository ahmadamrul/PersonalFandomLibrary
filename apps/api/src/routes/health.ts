import { count, eq, inArray } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import {
  characters,
  discussions,
  events,
  notes,
  readingProgress,
  theories,
  universes,
  works,
} from '../db/schema.js';

async function countRows(table: SQLiteTable): Promise<number> {
  const rows = await db.select({ value: count() }).from(table);
  return rows[0]?.value ?? 0;
}

export function healthRoutes(app: FastifyInstance): void {
  app.get('/api/health', async () => ({
    status: 'ok',
    version: '0.1.0',
    time: new Date().toISOString(),
  }));

  app.get('/api/dashboard', async () => {
    const [
      worksCount,
      charactersCount,
      universesCount,
      eventsCount,
      notesCount,
      discussionsCount,
      theoriesCount,
      inProgressRows,
      completedRows,
    ] = await Promise.all([
      countRows(works),
      countRows(characters),
      countRows(universes),
      countRows(events),
      countRows(notes),
      countRows(discussions),
      countRows(theories),
      db
        .select({ value: count() })
        .from(readingProgress)
        .where(inArray(readingProgress.status, ['reading', 'watching'])),
      db
        .select({ value: count() })
        .from(readingProgress)
        .where(eq(readingProgress.status, 'completed')),
    ]);

    return {
      works: worksCount,
      characters: charactersCount,
      universes: universesCount,
      events: eventsCount,
      notes: notesCount,
      discussions: discussionsCount,
      theories: theoriesCount,
      inProgress: inProgressRows[0]?.value ?? 0,
      completed: completedRows[0]?.value ?? 0,
      // Phase 1: no list endpoints yet, so there is no "recently added"
      // feed to return. Phase 2 fills this from works/notes ordered by
      // created_at.
      recentlyAdded: [],
    };
  });
}
