import { count, desc, eq, inArray } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { FastifyInstance } from 'fastify';
import { config } from '../config.js';
import { db } from '../db/index.js';
import {
  characters,
  discussions,
  events,
  notes,
  readingProgress,
  theories,
  universes,
  wikiPages,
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
    // Public mode serves a scrubbed dashboard: only the counts and the
    // recently-added list the public wiki shows. Private fields (notes,
    // discussions, theories, reading progress) are omitted entirely, not
    // zeroed, so the public build cannot mistake them for real data.
    // See PublicDashboardStats in @pfl/shared.
    if (config.pflMode === 'public') {
      const [worksCount, charactersCount, wikiPagesCount, universesCount, eventsCount, recentWorks] =
        await Promise.all([
          countRows(works),
          countRows(characters),
          countRows(wikiPages),
          countRows(universes),
          countRows(events),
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
        wikiPages: wikiPagesCount,
        universes: universesCount,
        events: eventsCount,
        recentlyAdded: recentWorks,
      };
    }

    const [
      worksCount,
      charactersCount,
      wikiPagesCount,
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
      countRows(wikiPages),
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
      wikiPages: wikiPagesCount,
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
