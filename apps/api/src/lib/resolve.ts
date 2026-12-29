// ---------------------------------------------------------------------------
// Link-only flow — server-side URL parsing + title matching
// ---------------------------------------------------------------------------
// POST /api/updates/resolve and /api/updates/create-from-link work from
// a single pasted link: parseSourceUrl extracts the source + external
// id, fetchSourceSnapshot (lib/sources.ts) fetches the title and the
// current state, and matchWork scores that title against the works
// already in the DB so a link never creates a silent duplicate.
//
// parseSourceUrl mirrors the client-side parser in
// apps/web/src/lib/updates.ts — same hosts, same path rules, same
// "unknown link -> null" contract — plus the /manga/ vs /anime/ kind
// for Jikan/AniList, which the server needs to pick the right fetch
// endpoint. Only the id is used for the fetch; the domain may change,
// the id stays the same while the title is the same.
//
// Matching never guesses: normalizeTitle lowercases, drops punctuation
// and collapses whitespace; matchWork scores 100 for an exact
// normalized match, 85 when one normalized title contains the other,
// otherwise the shared-token percentage (shared tokens / the larger
// token count, rounded). Only a score >= 60 counts as a match —
// anything below that is null, and create-from-link answers 409 only
// on a real match.
//
// matchWork is ONLY for the human-confirmed resolve-link flow (and
// the TMDB/MDL candidate pickers, which also confirm). The
// filmography path must never use it: there the match becomes a
// clickable link with no confirmation, and the 85-point substring
// branch has no minimum-length / token-boundary guard — a one-letter
// credit title "W" scored 85 against "Twelve Letters" (the "w" in
// "tWelve") and linked there (bug 28 Des 2026, v1.8.14). The
// filmography path uses matchWorkExactFilmography below instead:
// canonical equality only, no substring or token-share guessing.
// normalizeTitle itself is shared (resolve link, comic
// classification, person matching) and is deliberately NOT changed
// for this — the extra canonicalization lives here, filmography-only.

import type { UpdateSource } from './sources.js';

export interface ParsedSourceUrl {
  source: UpdateSource;
  externalId: string;
  /** /manga/ vs /anime/ path — Jikan and AniList only. */
  kind?: 'manga' | 'anime' | 'person';
  /**
   * Title slug from the URL when the link carries one (MangaDex
   * /title/<uuid>/<slug>). Used only as a fallback match signal when
   * the source snapshot cannot be fetched — never as the title.
   */
  slug?: string;
}

const MANGADEX_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseSourceUrl(raw: string): ParsedSourceUrl | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, '');
  const parts = url.pathname.split('/').filter(Boolean);

  if (host === 'mangadex.org' || host === 'mangadex.com') {
    if (parts[0] === 'title' && parts[1] !== undefined && MANGADEX_UUID_RE.test(parts[1])) {
      return {
        source: 'mangadex',
        externalId: parts[1],
        ...(parts[2] !== undefined ? { slug: parts[2] } : {}),
      };
    }
    return null;
  }
  if (host === 'myanimelist.net') {
    if (
      (parts[0] === 'manga' || parts[0] === 'anime') &&
      parts[1] !== undefined &&
      /^\d+$/.test(parts[1])
    ) {
      return { source: 'jikan', externalId: parts[1], kind: parts[0] };
    }
    return null;
  }
  if (host === 'anilist.co') {
    if (
      (parts[0] === 'manga' || parts[0] === 'anime') &&
      parts[1] !== undefined &&
      /^\d+$/.test(parts[1])
    ) {
      return { source: 'anilist', externalId: parts[1], kind: parts[0] };
    }
    return null;
  }
  if (host === 's1.shinigami.mx' || host === 'shinigami.mx') {
    if (parts[0] === 'series' && parts[1] !== undefined && MANGADEX_UUID_RE.test(parts[1])) {
      return { source: 'shinigami', externalId: parts[1] };
    }
    return null;
  }
  if (host === 'komiku.org') {
    if (parts[0] === 'manga' && parts[1] !== undefined) {
      return { source: 'komiku', externalId: parts[1] };
    }
    const chapterMatch = parts[0]?.match(/^(.+)-chapter-\d+(\.\d+)?$/);
    const chapterSlug = chapterMatch?.[1];
    if (chapterSlug !== undefined) {
      return { source: 'komiku', externalId: chapterSlug };
    }
    return null;
  }
  if (host === 'mydramalist.com') {
    // Halaman orang: /people/{id}-{slug} — dikenali supaya ditempel
    // link orang tidak dijawab "tidak dikenali"; resolve (routes/
    // updates.ts) menolaknya dengan pesan jelas karena link orang
    // bukan link judul. externalId = segmen lengkap "{id}-{slug}".
    if (parts[0] === 'people' && parts[1] !== undefined && /^\d+-.+/.test(parts[1])) {
      return { source: 'mydramalist', externalId: parts[1], kind: 'person' };
    }
    // Halaman judul: /{id}-{slug} (subpath seperti /cast, /episodes,
    // /statistics, /reviews diabaikan). externalId = segmen lengkap,
    // BUKAN id numerik saja: URL numerik saja (mydramalist.com/
    // 760711) mengembalikan HTTP 500 — terverifikasi 10 Des 2026.
    // Pola terverifikasi dari URL halaman MDL asli, mis.
    // /760711-solar-rain-today, /722171-first-frost,
    // /68429-the-lighter-and-the-princess-gown.
    if (parts[0] !== undefined && /^\d+-.+/.test(parts[0])) {
      return {
        source: 'mydramalist',
        externalId: parts[0],
        slug: parts[0].replace(/^\d+-/, ''),
      };
    }
    return null;
  }
  return null;
}

export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface TitleMatch {
  workId: string;
  title: string;
  score: number;
}

export const TITLE_MATCH_MIN_SCORE = 60;

export function matchWork(
  title: string,
  works: { id: string; title: string }[],
): TitleMatch | null {
  const needle = normalizeTitle(title);
  if (needle === '') return null;
  const needleTokens = new Set(needle.split(' '));
  let best: TitleMatch | null = null;
  for (const work of works) {
    const hay = normalizeTitle(work.title);
    if (hay === '') continue;
    let score: number;
    if (hay === needle) {
      score = 100;
    } else if (hay.includes(needle) || needle.includes(hay)) {
      score = 85;
    } else {
      const hayTokens = new Set(hay.split(' '));
      let shared = 0;
      for (const token of needleTokens) {
        if (hayTokens.has(token)) shared += 1;
      }
      score = Math.round((shared / Math.max(needleTokens.size, hayTokens.size)) * 100);
    }
    if (score >= TITLE_MATCH_MIN_SCORE && (best === null || score > best.score)) {
      best = { workId: work.id, title: work.title, score };
    }
  }
  return best;
}

/**
 * Canonical title for filmography linking only (v1.8.14): normalizeTitle
 * plus `&` -> `and` and dropping every `the` token, so true variants of
 * the same title still match exactly — "Legend of the Female General"
 * vs library "Legend of Female General", "Lighter & Princess" vs
 * "Lighter and Princess". Deliberately NOT folded into normalizeTitle:
 * that function is shared by the resolve-link flow, comic
 * classification dedupe and person-name matching, where collapsing
 * "the" would merge genuinely different titles/names.
 */
export function canonicalFilmographyTitle(title: string): string {
  return normalizeTitle(title.replace(/&/g, ' and '))
    .split(' ')
    .filter((token) => token !== 'the')
    .join(' ');
}

/**
 * Filmography-only title match (v1.8.14): a credit title links to a
 * library work ONLY on canonical equality (score 100). No substring
 * branch, no token-share branch — those are what linked the one-letter
 * credit "W" to "Twelve Letters" (bug 28 Des 2026). Returns null for
 * everything else, including near-misses that are different works
 * ("The First Shot" vs "The First Frost", "Live" vs "The Villain
 * Wants To Live"). Verified against the live DB 28 Des 2026: of 3.552
 * person_credits, canonical-exact links 284 (274 plain-exact + 10
 * true variants) and rescues nothing dubious. The other 107
 * previously-linked credits (score < 100) lose their links — nearly
 * all different works (generic words, substrings like "D.P." inside
 * "anD Princess", "Eve" inside "nEVEr"); the known same-work
 * exceptions are 2x "The First Frost: Main CP Edition" and 1x
 * "Falling into Your Smile (Movie)" — editions of a library work
 * that stay unlinked by design: an unconfirmed guess must not become
 * a link; if the user wants those linked, the link belongs in
 * work_cast (library truth), not in title guessing.
 */
export function matchWorkExactFilmography(
  title: string,
  works: { id: string; title: string }[],
): TitleMatch | null {
  const needle = canonicalFilmographyTitle(title);
  if (needle === '') return null;
  for (const work of works) {
    if (canonicalFilmographyTitle(work.title) === needle) {
      return { workId: work.id, title: work.title, score: 100 };
    }
  }
  return null;
}
