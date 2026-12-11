import { config } from '../config.js';
import { matchWork, normalizeTitle } from './resolve.js';

// ---------------------------------------------------------------------------
// TMDB client — data pemeran / cast drama (v1.7.0)
// ---------------------------------------------------------------------------
// Dipakai routes/cast.ts untuk dua langkah fetch pemeran:
//   1. cari TMDB id karya (search/tv atau search/movie),
//   2. ambil credits karya itu (tv/{id}/credits atau
//      movie/{id}/credits),
//   3. per orang terpilih: detail orang (person/{id}: biografi +
//      foto) dan filmografi (person/{id}/tv_credits +
//      person/{id}/movie_credits).
//
// TMDB butuh API key (TMDB_API_KEY di .env server, gratis di
// themoviedb.org/settings/api). Tanpa key, semua fungsi di sini
// throw TmdbError 'NOT_CONFIGURED' dan endpoint menjawab 503 dengan
// pesan jelas — perilaku yang sama seperti lookup TMDB di
// routes/imports.ts. Key tidak pernah muncul di pesan error atau log.
// Semua request pakai global fetch (injected via fetchImpl supaya
// test bisa mock) dengan timeout 15 detik, pola yang sama seperti
// lib/sources.ts. Tidak ada yang ditebak: judul yang tidak cocok
// dengan hasil pencarian berarti "tidak ketemu", bukan judul
// sembarangan.

export const TMDB_TIMEOUT_MS = 15_000;
const TMDB_BASE = 'https://api.themoviedb.org/3';

export class TmdbError extends Error {
  readonly code: 'NOT_CONFIGURED' | 'UPSTREAM_ERROR' | 'NOT_FOUND';

  constructor(code: 'NOT_CONFIGURED' | 'UPSTREAM_ERROR' | 'NOT_FOUND', message: string) {
    super(message);
    this.name = 'TmdbError';
    this.code = code;
  }
}

export type TmdbMediaKind = 'tv' | 'movie';

type FetchImpl = typeof globalThis.fetch;

function requireKey(): string {
  const key = config.tmdbApiKey;
  if (key === '') {
    throw new TmdbError('NOT_CONFIGURED', 'TMDB_API_KEY belum diatur');
  }
  return key;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function strField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function numField(record: Record<string, unknown>, key: string): number | undefined {
  const value = record[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

async function fetchTmdbJson(
  path: string,
  params: Record<string, string>,
  fetchImpl: FetchImpl,
): Promise<unknown> {
  const key = requireKey();
  const query = new URLSearchParams({ api_key: key, language: 'en-US', ...params });
  const url = `${TMDB_BASE}${path}?${query.toString()}`;
  let res: Response;
  try {
    res = await fetchImpl(url, {
      signal: AbortSignal.timeout(TMDB_TIMEOUT_MS),
      headers: { Accept: 'application/json' },
    });
  } catch (err) {
    const timedOut =
      typeof err === 'object' && err !== null && 'name' in err && err.name === 'TimeoutError';
    throw new TmdbError(
      'UPSTREAM_ERROR',
      timedOut
        ? `request to ${path} timed out after ${TMDB_TIMEOUT_MS / 1000}s`
        : `request to ${path} failed: ${err instanceof Error ? err.message : 'unknown error'}`,
    );
  }
  if (res.status === 401) {
    throw new TmdbError('UPSTREAM_ERROR', 'TMDB rejected the API key (401) — check TMDB_API_KEY');
  }
  if (!res.ok) {
    throw new TmdbError('UPSTREAM_ERROR', `request to ${path} failed with status ${res.status}`);
  }
  try {
    return await res.json();
  } catch {
    throw new TmdbError('UPSTREAM_ERROR', `request to ${path} returned non-JSON data`);
  }
}

export interface TmdbSearchCandidate {
  tmdbId: number;
  name: string;
  originalName: string | null;
  firstAirDate: string | null;
  popularity: number;
}

/** Cari serial/film di TMDB berdasarkan judul (maks 5 kandidat). */
export async function searchTmdbTitle(
  title: string,
  kind: TmdbMediaKind,
  year: number | undefined,
  fetchImpl: FetchImpl = globalThis.fetch,
): Promise<TmdbSearchCandidate[]> {
  const params: Record<string, string> = { query: title, page: '1' };
  if (year !== undefined) {
    params[kind === 'movie' ? 'primary_release_year' : 'first_air_date_year'] = String(year);
  }
  const data = await fetchTmdbJson(
    kind === 'movie' ? '/search/movie' : '/search/tv',
    params,
    fetchImpl,
  );
  const record = asRecord(data);
  const results = record === null || !Array.isArray(record.results) ? [] : record.results;
  const candidates: TmdbSearchCandidate[] = [];
  for (const item of results) {
    const row = asRecord(item);
    if (row === null) continue;
    const tmdbId = numField(row, 'id');
    const name = strField(row, kind === 'movie' ? 'title' : 'name');
    if (tmdbId === undefined || name === undefined) continue;
    candidates.push({
      tmdbId: Math.floor(tmdbId),
      name,
      originalName: strField(row, kind === 'movie' ? 'original_title' : 'original_name') ?? null,
      firstAirDate: strField(row, kind === 'movie' ? 'release_date' : 'first_air_date') ?? null,
      popularity: numField(row, 'popularity') ?? 0,
    });
    if (candidates.length >= 5) break;
  }
  return candidates;
}

/**
 * Pilih kandidat TMDB yang judulnya cocok dengan judul karya.
 * Skor pakai matchWork yang sama seperti resolve link (100 persis,
 * 85 mengandung, token-overlap) — tapi ambang di sini 85, bukan 60:
 * pemeran dari judul yang salah lebih buruk daripada tidak ketemu
 * sama sekali, jadi kecocokan yang samar ditolak dan caller menjawab
 * 404. Mengembalikan null kalau tidak ada yang cukup cocok.
 */
export function pickTmdbTitleMatch(
  title: string,
  candidates: TmdbSearchCandidate[],
): TmdbSearchCandidate | null {
  if (candidates.length === 0) return null;
  const needle = normalizeTitle(title);
  if (needle === '') return null;
  const scored = candidates.map((candidate) => {
    const names = [candidate.name, candidate.originalName ?? '']
      .map((name) => normalizeTitle(name))
      .filter((name) => name !== '');
    let score = 0;
    for (const name of names) {
      // Skor needle-vs-nama pakai logika matchWork yang sama
      // (100 persis, 85 mengandung, token-overlap).
      const match = matchWork(name, [{ id: String(candidate.tmdbId), title }]);
      if (match !== null) score = Math.max(score, match.score);
    }
    return { candidate, score };
  });
  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  if (best === undefined || best.score < 85) return null;
  return best.candidate;
}

export interface TmdbCastMember {
  tmdbPersonId: number;
  name: string;
  character: string;
  order: number;
  /** Path foto profil TMDB ("/abc.jpg") atau null. */
  profilePath: string | null;
}

/** Credits karya (urutan billing TMDB, apa adanya). */
export async function fetchTmdbCredits(
  tmdbId: number,
  kind: TmdbMediaKind,
  fetchImpl: FetchImpl = globalThis.fetch,
): Promise<TmdbCastMember[]> {
  const data = await fetchTmdbJson(`/${kind}/${tmdbId}/credits`, {}, fetchImpl);
  const record = asRecord(data);
  const cast = record === null || !Array.isArray(record.cast) ? [] : record.cast;
  const members: TmdbCastMember[] = [];
  for (const item of cast) {
    const row = asRecord(item);
    if (row === null) continue;
    const tmdbPersonId = numField(row, 'id');
    const name = strField(row, 'name');
    if (tmdbPersonId === undefined || name === undefined) continue;
    members.push({
      tmdbPersonId: Math.floor(tmdbPersonId),
      name,
      character: strField(row, 'character') ?? '',
      order: numField(row, 'order') ?? members.length,
      profilePath: strField(row, 'profile_path') ?? null,
    });
  }
  members.sort((a, b) => a.order - b.order);
  return members;
}

export interface TmdbPersonDetail {
  tmdbPersonId: number;
  name: string;
  biography: string | null;
  profilePath: string | null;
  /** Tanggal lahir ISO YYYY-MM-DD dari birthday (v1.7.8). */
  birthDate: string | null;
  /** place_of_birth (v1.7.8). TMDB tidak punya kewarganegaraan. */
  birthPlace: string | null;
  /** also_known_as (v1.7.8). */
  altNames: string[];
  /** Pekerjaan dari known_for_department (v1.7.8), mis. 'Aktris'. */
  occupation: string | null;
}

/** Detail satu orang (biografi + foto). */
export async function fetchTmdbPerson(
  tmdbPersonId: number,
  fetchImpl: FetchImpl = globalThis.fetch,
): Promise<TmdbPersonDetail> {
  const data = await fetchTmdbJson(`/person/${tmdbPersonId}`, {}, fetchImpl);
  const record = asRecord(data);
  if (record === null) {
    throw new TmdbError('UPSTREAM_ERROR', `person ${tmdbPersonId} returned an unexpected body`);
  }
  const name = strField(record, 'name');
  if (name === undefined) {
    throw new TmdbError('NOT_FOUND', `person ${tmdbPersonId} not found on TMDB`);
  }
  const birthday = strField(record, 'birthday');
  const altRaw = record['also_known_as'];
  const department = strField(record, 'known_for_department');
  const gender = numField(record, 'gender');
  return {
    tmdbPersonId,
    name,
    biography: strField(record, 'biography') ?? null,
    profilePath: strField(record, 'profile_path') ?? null,
    birthDate:
      birthday !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(birthday) ? birthday : null,
    birthPlace: strField(record, 'place_of_birth') ?? null,
    altNames: Array.isArray(altRaw)
      ? altRaw.filter((value): value is string => typeof value === 'string' && value !== '')
      : [],
    occupation:
      department === 'Acting'
        ? gender === 1
          ? 'Aktris'
          : gender === 2
            ? 'Aktor'
            : 'Aktor/Aktris'
        : (department ?? null),
  };
}

export interface TmdbPersonCredit {
  tmdbShowId: number;
  mediaKind: TmdbMediaKind;
  title: string;
  character: string | null;
  year: number | null;
  /** Path poster TMDB ("/abc.jpg") atau null — tidak diunduh. */
  posterPath: string | null;
  popularity: number;
}

function parseCreditYear(dateValue: string | undefined): number | null {
  if (dateValue === undefined || dateValue.length < 4) return null;
  const year = Number.parseInt(dateValue.slice(0, 4), 10);
  return Number.isInteger(year) ? year : null;
}

function parseCreditList(
  data: unknown,
  mediaKind: TmdbMediaKind,
  key: 'cast' | 'crew',
): TmdbPersonCredit[] {
  const record = asRecord(data);
  const rows = record === null || !Array.isArray(record[key]) ? [] : record[key];
  const credits: TmdbPersonCredit[] = [];
  for (const item of rows) {
    const row = asRecord(item);
    if (row === null) continue;
    const tmdbShowId = numField(row, 'id');
    const title = strField(row, mediaKind === 'movie' ? 'title' : 'name');
    if (tmdbShowId === undefined || title === undefined) continue;
    credits.push({
      tmdbShowId: Math.floor(tmdbShowId),
      mediaKind,
      title,
      character: strField(row, 'character') ?? null,
      year: parseCreditYear(
        strField(row, mediaKind === 'movie' ? 'release_date' : 'first_air_date'),
      ),
      posterPath: strField(row, 'poster_path') ?? null,
      popularity: numField(row, 'popularity') ?? 0,
    });
  }
  return credits;
}

/**
 * Filmografi satu orang: tv_credits + movie_credits, digabung,
 * urut popularitas TMDB, maks 20 teratas. Prioritas TV/drama
 * mengikuti urutan popularitas — drama yang sedang ramai tetap di
 * atas. Kredit yang sama (satu acara, dua media) tidak mungkin
 * ganda karena media_kind membedakannya.
 */
export async function fetchTmdbPersonCredits(
  tmdbPersonId: number,
  fetchImpl: FetchImpl = globalThis.fetch,
): Promise<TmdbPersonCredit[]> {
  const [tv, movie] = await Promise.all([
    fetchTmdbJson(`/person/${tmdbPersonId}/tv_credits`, {}, fetchImpl).catch(() => null),
    fetchTmdbJson(`/person/${tmdbPersonId}/movie_credits`, {}, fetchImpl).catch(() => null),
  ]);
  const merged = [...parseCreditList(tv, 'tv', 'cast'), ...parseCreditList(movie, 'movie', 'cast')];
  const seen = new Set<string>();
  const deduped = merged.filter((credit) => {
    const key = `${credit.mediaKind}:${credit.tmdbShowId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  deduped.sort((a, b) => b.popularity - a.popularity);
  return deduped.slice(0, 20);
}

/** URL foto profil ukuran w500 (dipakai downloadPortraitToStorage). */
export function tmdbProfileImageUrl(profilePath: string): string {
  return `https://image.tmdb.org/t/p/w500${profilePath}`;
}

/** URL poster ukuran w185 (ditampilkan langsung, tidak diunduh). */
export function tmdbPosterImageUrl(posterPath: string): string {
  return `https://image.tmdb.org/t/p/w185${posterPath}`;
}

/**
 * Rating publik TMDB (vote_average, skala 0–10) untuk satu judul
 * (v1.7.6, multi-sumber rating). Tanpa TMDB_API_KEY melempar
 * TmdbError('NOT_CONFIGURED') seperti fungsi TMDB lain — caller
 * (refresh rating) menerjemahkannya jadi "tidak tersedia", bukan
 * error ke user. Mengembalikan null kalau vote_average kosong/0
 * (belum ada yang memberi rating — tidak dikarang).
 */
export async function fetchTmdbRating(
  tmdbId: number,
  kind: TmdbMediaKind,
  fetchImpl: FetchImpl = globalThis.fetch,
): Promise<{ value: number; scale: number; url: string } | null> {
  const data = await fetchTmdbJson(`/${kind}/${tmdbId}`, {}, fetchImpl);
  const record = asRecord(data);
  const voteAverage = record === null ? undefined : numField(record, 'vote_average');
  if (voteAverage === undefined || voteAverage <= 0) return null;
  return {
    value: voteAverage,
    scale: 10,
    url: `https://www.themoviedb.org/${kind}/${tmdbId}`,
  };
}
