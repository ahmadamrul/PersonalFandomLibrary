import { and, count, desc, eq, inArray, isNotNull, or } from 'drizzle-orm';
import type { SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { FastifyInstance } from 'fastify';
import { config } from '../config.js';
import { MEDIA_TYPE_VALUES } from '../lib/media-types.js';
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

const WORK_STATUS_VALUES = [
  'planned',
  'reading',
  'watching',
  'completed',
  'paused',
  'dropped',
  'on_hold',
] as const;

/** Hitungan per mediaType, semua enum terisi 0; slug asing apa adanya. */
async function mediaTypeCounts(): Promise<Record<string, number>> {
  const rows = await db
    .select({ mediaType: works.mediaType, value: count() })
    .from(works)
    .groupBy(works.mediaType);
  const counts: Record<string, number> = {};
  for (const value of MEDIA_TYPE_VALUES) counts[value] = 0;
  for (const row of rows) counts[row.mediaType] = row.value;
  return counts;
}

async function statusCounts(
  table: typeof works | typeof readingProgress,
  column: typeof works.status | typeof readingProgress.status,
): Promise<Record<string, number>> {
  const rows = await db
    .select({ status: column, value: count() })
    .from(table)
    .groupBy(column);
  const counts: Record<string, number> = {};
  for (const value of WORK_STATUS_VALUES) counts[value] = 0;
  for (const row of rows) counts[row.status] = row.value;
  return counts;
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
      const [
        worksCount,
        charactersCount,
        wikiPagesCount,
        universesCount,
        eventsCount,
        recentWorks,
        byMediaType,
      ] = await Promise.all([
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
          mediaTypeCounts(),
        ]);
      return {
        works: worksCount,
        characters: charactersCount,
        wikiPages: wikiPagesCount,
        universes: universesCount,
        events: eventsCount,
        recentlyAdded: recentWorks,
        // Breakdown per tipe aman publik (hitungan karya saja);
        // progress/status/rating personal TIDAK ikut di mode publik.
        mediaTypeCounts: byMediaType,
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
      byMediaType,
      byWorkStatus,
      byProgressStatus,
      continueRows,
      plannedRows,
      topRatedRows,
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
      mediaTypeCounts(),
      statusCounts(works, works.status),
      statusCounts(readingProgress, readingProgress.status),
      // Lanjut Baca/Tonton (v1.8.1): progress reading/watching +
      // karya + posisi terakhir, terbaru dulu.
      db
        .select({
          workId: works.id,
          title: works.title,
          mediaType: works.mediaType,
          coverPath: works.coverPath,
          status: readingProgress.status,
          currentChapter: readingProgress.currentChapter,
          currentEpisode: readingProgress.currentEpisode,
          currentVolume: readingProgress.currentVolume,
          currentSeason: readingProgress.currentSeason,
          currentPage: readingProgress.currentPage,
          totalChapter: works.totalChapter,
          totalEpisode: works.totalEpisode,
          updatedAt: readingProgress.updatedAt,
        })
        .from(readingProgress)
        .innerJoin(works, eq(readingProgress.workId, works.id))
        .where(inArray(readingProgress.status, ['reading', 'watching']))
        .orderBy(desc(readingProgress.updatedAt))
        .limit(10),
      // Rencana: karya/progress planned (satu baris per karya).
      db
        .select({
          workId: works.id,
          title: works.title,
          mediaType: works.mediaType,
          coverPath: works.coverPath,
          status: works.status,
          progressStatus: readingProgress.status,
          updatedAt: works.updatedAt,
        })
        .from(works)
        .leftJoin(readingProgress, eq(readingProgress.workId, works.id))
        .where(
          or(
            eq(works.status, 'planned'),
            and(
              eq(readingProgress.status, 'planned'),
              inArray(works.status, ['planned', 'reading', 'watching']),
            ),
          ),
        )
        .orderBy(desc(works.updatedAt))
        .limit(10),
      // Mini rating tertinggi (rating personal, privat saja).
      db
        .select({
          workId: works.id,
          title: works.title,
          mediaType: works.mediaType,
          coverPath: works.coverPath,
          rating: works.rating,
        })
        .from(works)
        .where(isNotNull(works.rating))
        .orderBy(desc(works.rating), desc(works.updatedAt))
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
      // Agregat Dasbor v1.8.1 (privat): breakdown media terpisah
      // manga/manhwa/manhua/light_novel/novel/drama/anime/movie/
      // series/game/other, ringkasan status, Lanjut Baca/Tonton,
      // Rencana, rating tertinggi.
      mediaTypeCounts: byMediaType,
      statusCounts: byWorkStatus,
      progressStatusCounts: byProgressStatus,
      continueReading: continueRows,
      planned: plannedRows,
      topRated: topRatedRows,
    };
  });
}
