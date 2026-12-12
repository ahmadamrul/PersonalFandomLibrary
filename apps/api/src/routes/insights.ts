import { count, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import {
  characterRelationships,
  characters,
  readingProgress,
  theories,
  works,
} from '../db/schema.js';

// ---------------------------------------------------------------------------
// PELY Insights API — data-quality findings computed from the real DB.
// ---------------------------------------------------------------------------
// GET /api/insights returns counts + up to 5 example items per category.
// Every item carries { id, label, href } where href is the in-app route
// of the record, so the Dashboard / Health page can link straight to it.
// Nothing here auto-fixes anything: there is deliberately no merge or
// delete endpoint behind these findings.
// Categories:
// - worksWithoutCover: no cover_path (seed: all 11 works).
// - worksMissingDescription: empty description.
// - worksMissingMetadata: no author AND no release year.
// - charactersWithoutRelationships: no row in character_relationships
//   in either direction.
// - unresolvedTheories: status open or unconfirmed (speculation that
//   still needs evidence / a verdict).
// - worksWithoutProgress: no reading_progress row.
// - potentialDuplicates: works whose titles normalize to the same key
//   (lowercase + strip every non-alphanumeric character). Each item
//   carries both works (id + label) via `duplicateOf`.

export interface InsightItem {
  id: string;
  label: string;
  href: string;
  duplicateOf?: { id: string; label: string };
}

export interface InsightsResponse {
  counts: Record<string, number>;
  items: Record<string, InsightItem[]>;
}

function normalizeTitle(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function workItem(work: { id: string; title: string }): InsightItem {
  return { id: work.id, label: work.title, href: `/library/${work.id}` };
}

export function insightsRoutes(app: FastifyInstance): void {
  app.get('/api/insights', async () => {
    const [
      noCoverRows,
      noDescRows,
      noMetaRows,
      noRelRows,
      unresolvedRows,
      noProgressRows,
      allWorks,
    ] = await Promise.all([
      db
        .select({ id: works.id, title: works.title })
        .from(works)
        .where(sql`${works.coverPath} IS NULL OR ${works.coverPath} = ''`)
        .orderBy(works.title)
        .limit(5),
      db
        .select({ id: works.id, title: works.title })
        .from(works)
        .where(sql`${works.description} IS NULL OR ${works.description} = ''`)
        .orderBy(works.title)
        .limit(5),
      db
        .select({ id: works.id, title: works.title })
        .from(works)
        .where(
          sql`(${works.author} IS NULL OR ${works.author} = '') AND ${works.releaseYear} IS NULL`,
        )
        .orderBy(works.title)
        .limit(5),
      db
        .select({ id: characters.id, name: characters.name })
        .from(characters)
        .where(
          sql`NOT EXISTS (SELECT 1 FROM ${characterRelationships} WHERE ${characterRelationships.fromId} = ${characters.id} OR ${characterRelationships.toId} = ${characters.id})`,
        )
        .orderBy(characters.name)
        .limit(5),
      db
        .select({ id: theories.id, title: theories.title })
        .from(theories)
        .where(sql`${theories.status} IN ('open', 'unconfirmed')`)
        .orderBy(theories.title)
        .limit(5),
      db
        .select({ id: works.id, title: works.title })
        .from(works)
        .where(
          sql`NOT EXISTS (SELECT 1 FROM ${readingProgress} WHERE ${readingProgress.workId} = ${works.id})`,
        )
        .orderBy(works.title)
        .limit(5),
      db.select({ id: works.id, title: works.title }).from(works),
    ]);

    const [noCoverCount, noDescCount, noMetaCount, noRelCount, unresolvedCount, noProgressCount] =
      await Promise.all([
        db
          .select({ value: count() })
          .from(works)
          .where(sql`${works.coverPath} IS NULL OR ${works.coverPath} = ''`),
        db
          .select({ value: count() })
          .from(works)
          .where(sql`${works.description} IS NULL OR ${works.description} = ''`),
        db
          .select({ value: count() })
          .from(works)
          .where(
            sql`(${works.author} IS NULL OR ${works.author} = '') AND ${works.releaseYear} IS NULL`,
          ),
        db
          .select({ value: count() })
          .from(characters)
          .where(
            sql`NOT EXISTS (SELECT 1 FROM ${characterRelationships} WHERE ${characterRelationships.fromId} = ${characters.id} OR ${characterRelationships.toId} = ${characters.id})`,
          ),
        db
          .select({ value: count() })
          .from(theories)
          .where(sql`${theories.status} IN ('open', 'unconfirmed')`),
        db
          .select({ value: count() })
          .from(works)
          .where(
            sql`NOT EXISTS (SELECT 1 FROM ${readingProgress} WHERE ${readingProgress.workId} = ${works.id})`,
          ),
      ]);

    // Potential duplicates: group by normalized title, keep groups > 1.
    const byNormalized = new Map<string, { id: string; title: string }[]>();
    for (const work of allWorks) {
      const key = normalizeTitle(work.title);
      if (key === '') continue;
      const group = byNormalized.get(key) ?? [];
      group.push(work);
      byNormalized.set(key, group);
    }
    const duplicateGroups = [...byNormalized.values()].filter((group) => group.length > 1);
    const duplicateItems: InsightItem[] = duplicateGroups.slice(0, 5).map((group) => {
      const first = group[0] as { id: string; title: string };
      const second = group[1] as { id: string; title: string };
      return {
        ...workItem(first),
        duplicateOf: { id: second.id, label: second.title },
      };
    });

    const response: InsightsResponse = {
      counts: {
        worksWithoutCover: noCoverCount[0]?.value ?? 0,
        worksMissingDescription: noDescCount[0]?.value ?? 0,
        worksMissingMetadata: noMetaCount[0]?.value ?? 0,
        charactersWithoutRelationships: noRelCount[0]?.value ?? 0,
        unresolvedTheories: unresolvedCount[0]?.value ?? 0,
        worksWithoutProgress: noProgressCount[0]?.value ?? 0,
        potentialDuplicates: duplicateGroups.length,
      },
      items: {
        worksWithoutCover: noCoverRows.map(workItem),
        worksMissingDescription: noDescRows.map(workItem),
        worksMissingMetadata: noMetaRows.map(workItem),
        charactersWithoutRelationships: noRelRows.map((row) => ({
          id: row.id,
          label: row.name,
          href: `/characters/${row.id}`,
        })),
        unresolvedTheories: unresolvedRows.map((row) => ({
          id: row.id,
          label: row.title,
          href: `/theories/${row.id}`,
        })),
        worksWithoutProgress: noProgressRows.map(workItem),
        potentialDuplicates: duplicateItems,
      },
    };
    return response;
  });
}
