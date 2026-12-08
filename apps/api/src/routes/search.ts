import type { FastifyInstance } from 'fastify';
import { sqlite } from '../db/index.js';
import { sendError } from '../lib/errors.js';

// ---------------------------------------------------------------------------
// Global Search API (Phase 6) — real FTS5, not LIKE.
// ---------------------------------------------------------------------------
// The index lives in the `search_fts` FTS5 virtual table created by
// migration 0004_fts5_search.sql, kept in sync by DB triggers on works,
// characters, wiki_pages, notes and theories (plus a backfill for rows
// that predate the migration). This route reads it through the raw
// node:sqlite handle because Drizzle has no MATCH / snippet / bm25
// builders.
//
// Query language: the raw `q` is never passed to MATCH directly — FTS5
// query syntax would break (or be abused) on quotes, *, ^, ... —
// instead the query is split into Unicode words, each word is
// double-quoted, and the words are OR-ed together, so a multi-word query
// matches rows containing ANY of the words and bm25 ranks the best
// matches first. A query with no searchable word at all is a 400.
//
// Response:
//   { q, types: [...], total, results: [
//       { entityType, id, title, snippet, rank } ] }
// - entityType is one of work | character | wiki | note | theory.
// - title is the row's own title/name (never highlighted).
// - snippet is snippet() over the body column with <b>...</b> around the
//   match; when the match is only in the title (or the body is empty),
//   the title is returned as the snippet instead, so it is never blank.
// - rank is the raw bm25() value (negative float; more negative = more
//   relevant); results are ordered by it, best first.
// - types echoes exactly which entity types were searched.
// - total is the number of results returned (after the limit).

const ALLOWED_TYPES = ['work', 'character', 'wiki', 'note', 'theory'] as const;
type SearchEntityType = (typeof ALLOWED_TYPES)[number];

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;

function isSearchEntityType(value: string): value is SearchEntityType {
  return (ALLOWED_TYPES as readonly string[]).includes(value);
}

// Extract searchable words (Unicode letters/digits) and build a safe
// FTS5 MATCH expression: "word1" OR "word2". Returns null when there is
// no searchable word (empty q, or punctuation only).
function buildMatchQuery(q: string): string | null {
  const tokens = q.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (tokens.length === 0) return null;
  return tokens
    .map((token) => `"${token.replace(/"/g, '""')}"`)
    .join(' OR ');
}

function parseLimit(query: Record<string, unknown>): number {
  const raw = Number(query.limit);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_LIMIT;
  return Math.min(Math.floor(raw), MAX_LIMIT);
}

export function searchRoutes(app: FastifyInstance): void {
  app.get('/api/search', async (request, reply) => {
    const query = (request.query ?? {}) as Record<string, unknown>;
    const rawQ = typeof query.q === 'string' ? query.q : '';

    const matchQuery = buildMatchQuery(rawQ);
    if (matchQuery === null) {
      sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        'q: Required (at least one searchable word)',
      );
      return;
    }

    let types: SearchEntityType[] = [...ALLOWED_TYPES];
    if (typeof query.type === 'string' && query.type.trim() !== '') {
      const requested = query.type
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t !== '');
      const unknown = requested.filter((t) => !isSearchEntityType(t));
      if (unknown.length > 0) {
        sendError(
          reply,
          400,
          'VALIDATION_ERROR',
          `type: unknown entity type(s): ${unknown.join(', ')} (allowed: ${ALLOWED_TYPES.join(', ')})`,
        );
        return;
      }
      types = requested as SearchEntityType[];
    }

    const limit = parseLimit(query);
    const placeholders = types.map(() => '?').join(', ');
    const stmt = sqlite.prepare(
      `SELECT entity_type, entity_id, title, body,
              snippet(search_fts, 3, '<b>', '</b>', '…', 16) AS snippet,
              bm25(search_fts) AS rank
         FROM search_fts
        WHERE search_fts MATCH ?
          AND entity_type IN (${placeholders})
        ORDER BY rank ASC
        LIMIT ?`,
    );
    const rows = stmt.all(matchQuery, ...types, limit);

    const results = rows.map((row) => {
      const title = typeof row.title === 'string' ? row.title : '';
      const snippet =
        typeof row.snippet === 'string' ? row.snippet : '';
      return {
        entityType: String(row.entity_type ?? ''),
        id: String(row.entity_id ?? ''),
        title,
        // Match in the title only (or an empty body) leaves the body
        // snippet without a highlight — fall back to the title.
        snippet: snippet.includes('<b>') ? snippet : title,
        rank: typeof row.rank === 'number' ? row.rank : 0,
      };
    });

    return {
      q: rawQ,
      types,
      total: results.length,
      results,
    };
  });
}
