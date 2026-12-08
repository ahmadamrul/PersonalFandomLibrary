import { count, desc, eq, inArray } from 'drizzle-orm';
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
      recentWorks,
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
      db
        .select({
          id: works.id,
          title: works.title,
          mediaType: works.mediaType,
        })
        .from(works)
        .orderBy(desc(works.createdAt))
        .limit(5),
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
      recentlyAdded: recentWorks,
    };
  });
}
