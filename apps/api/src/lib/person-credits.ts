// Isi filmografi EKSTERNAL pemeran dari data riset terverifikasi —
// sekali-pakai tapi idempoten (v1.8.6). Pola yang sama seperti
// apply-work-additions dan apply-detail-backfill.
//
// Latar: kredit 'manual' di person_credits adalah pola yang sama
// dengan 8 judul Zhang Ruonan (diketik dari halaman MDL lewat
// form manual v1.7.1). TMDB_API_KEY belum diatur di homelab dan
// fetch MDL diblokir Cloudflare (403) dari homelab, jadi tidak ada
// jalur fetch otomatis yang bisa mengisi filmografi lengkap saat
// ini — datanya diriset dulu (Wikipedia + halaman orang TMDB/MDL,
// lihat apps/api/src/db/person-credits.json) lalu script ini yang
// menulisnya, sekali, dengan --dry-run dulu.
//
// Membaca apps/api/src/db/person-credits.json (v1.8.6: filmografi
// lengkap 5 pemeran Pursuit of Jade), lalu per orang:
//   1. cari orang by mdlId (bila ada) lalu nama ternormalisasi —
//      orang yang tidak ketemu dilaporkan not-found, TIDAK dibuat
//      (kredit butuh baris persons yang sudah ada);
//   2. tambah kredit 'manual' yang belum ada (kunci
//      external_show_id = manualCreditShowId(judul) — hash yang
//      sama seperti endpoint manual, jadi tidak pernah duplikat
//      dengan kredit manual yang sudah diketik sebelumnya);
//   3. hormati batas 40 kredit per orang (MAX di routes/cast.ts);
//      kelebihan dilewati dan dilaporkan.
//
// Dijalankan di homelab SETELAH deploy v1.8.6 (butuh migrasi
// 0026 — poster_local_path + ratings_json di person_credits),
// di dalam container API:
//   docker compose exec api node apps/api/dist/scripts/apply-person-credits.js
// Cek dulu tanpa menulis:
//   docker compose exec api node apps/api/dist/scripts/apply-person-credits.js --dry-run
// Di VM/dev, dari repo root:
//   pnpm --filter @pfl/api exec tsx src/scripts/apply-person-credits.ts --dry-run
//
// Poster diunduh dari URL resmi (MDL/TMDB) ke STORAGE_ROOT/covers/
// lewat downloadCoverToStorage — satu URL yang sama diunduh sekali
// saja per jalan (mis. poster Pursuit of Jade dipakai 6 orang).
// Poster yang gagal diunduh TIDAK menggagalkan kreditnya: kredit
// tetap tersisip tanpa poster, kegagalannya dilaporkan sebagai
// warning. Kredit lama yang sudah ada (mis. 8 judul manual Zhang
// Ruonan) tidak disisip ulang — tapi DIPERKAYA bila poster/
// ratingnya masih kosong.
//
// Keluar 0 bila semua applied/skipped; 1 bila ada not-found atau
// gagal (ringkasan tetap dicetak) — pola exit code
// apply-work-additions.
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { personCredits, persons, type NewPersonCredit } from '../db/schema.js';
import { manualCreditShowId, type CreditRating } from './filmography.js';
import { normalizeTitle } from './resolve.js';
import { downloadCoverToStorage } from './storage.js';

/** Batas yang sama seperti MAX_CREDITS_PER_PERSON di routes/cast.ts. */
export const MAX_MANUAL_CREDITS_PER_PERSON = 40;

export interface PersonCreditRatingInput {
  source: string;
  value: number;
  scale?: number;
}

export interface PersonCreditEntry {
  title: string;
  character?: string | null;
  year?: number | null;
  mediaType?: 'drama' | 'movie';
  /** URL poster resmi (MDL/TMDB) — diunduh ke storage, bukan hotlink. */
  posterUrl?: string | null;
  /** Rating multi-sumber (mis. MyDramaList + TMDB), skala 10. */
  ratings?: PersonCreditRatingInput[];
}

export interface PersonCreditsPerson {
  person: string;
  mdlId?: number | null;
  credits: PersonCreditEntry[];
}

export interface PersonCreditsData {
  persons: PersonCreditsPerson[];
}

export interface PersonCreditResult {
  kind: 'credit';
  name: string;
  status: 'ok' | 'skipped' | 'not-found' | 'failed';
  filled: string[];
  /** Judul kredit lama yang diperkaya poster/rating (bukan disisip baru). */
  enriched: string[];
  /** Kegagalan non-fatal per kredit (mis. poster gagal diunduh). */
  warnings: string[];
  error: string | null;
  /** Rekonsiliasi per orang (v1.8.8): kredit yang diharapkan dari
   *  data riset, yang berhasil dicocokkan ke baris di DB (baru
   *  disisip + sudah ada sebelumnya), dan yang dilewati (judul
   *  kosong atau filmografi sudah penuh) — expected = matched +
   *  skipped. */
  expected: number;
  matched: number;
  skipped: number;
  /** Jalur pencocokan orang: 'mdlId' bila cocok by mdlId, 'name'
   *  bila cocok by nama, null bila orang tidak ketemu/ambigu. */
  matchPath: 'mdlId' | 'name' | null;
}

export interface ApplyPersonCreditsOptions {
  dryRun?: boolean;
  /** Unduhan poster — default downloadCoverToStorage ke 'covers/';
   * test menyuntik stub supaya tidak ada fetch luar. */
  downloadPoster?: (url: string) => Promise<{ coverPath: string } | { error: string }>;
}

function normalizeRatings(ratings: PersonCreditRatingInput[] | undefined): CreditRating[] {
  if (!ratings) return [];
  const out: CreditRating[] = [];
  for (const entry of ratings) {
    if (
      typeof entry.source !== 'string' ||
      entry.source === '' ||
      typeof entry.value !== 'number' ||
      !Number.isFinite(entry.value)
    ) {
      continue;
    }
    const scale =
      typeof entry.scale === 'number' && Number.isFinite(entry.scale) && entry.scale > 0
        ? entry.scale
        : 10;
    out.push({ source: entry.source, value: entry.value, scale });
  }
  return out;
}

function ratingsJson(ratings: CreditRating[]): string | null {
  return ratings.length > 0 ? JSON.stringify(ratings) : null;
}

// Diekspor untuk test unit (v1.8.8): cabang ambigu-mdlId tidak
// bisa dicapai lewat DB — persons.mdl_id UNIQUE — jadi diuji
// langsung dengan array buatan, bukan lewat insert.
export function findPerson(
  allPersons: { id: string; name: string; mdlId: number | null }[],
  entry: PersonCreditsPerson,
):
  | { person: { id: string; name: string }; matchPath: 'mdlId' | 'name' }
  | { ambiguous: 'mdlId' | 'name' }
  | null {
  if (entry.mdlId !== undefined && entry.mdlId !== null) {
    // Samakan dengan person-photos.ts (v1.8.7): mdlId yang cocok ke
    // LEBIH DARI SATU baris = ambigu, bukan ambil yang pertama —
    // kalau tidak, kredit bisa jatuh ke orang yang salah.
    const byMdl = allPersons.filter((row) => row.mdlId === entry.mdlId);
    if (byMdl.length === 1) {
      const found = byMdl[0];
      if (found !== undefined) return { person: found, matchPath: 'mdlId' };
    }
    if (byMdl.length > 1) return { ambiguous: 'mdlId' };
  }
  const needle = normalizeTitle(entry.person);
  if (needle === '') return null;
  const sameName = allPersons.filter((row) => normalizeTitle(row.name) === needle);
  if (sameName.length === 1) {
    const found = sameName[0];
    if (found !== undefined) return { person: found, matchPath: 'name' };
  }
  if (sameName.length > 1) return { ambiguous: 'name' };
  return null;
}

export async function applyPersonCredits(
  data: PersonCreditsData,
  options: ApplyPersonCreditsOptions = {},
): Promise<PersonCreditResult[]> {
  const dryRun = options.dryRun === true;
  const downloadPoster =
    options.downloadPoster ?? ((url: string) => downloadCoverToStorage(url, { subdir: 'covers' }));
  const now = Date.now();
  const results: PersonCreditResult[] = [];
  const allPersons = await db
    .select({ id: persons.id, name: persons.name, mdlId: persons.mdlId })
    .from(persons);
  // Satu poster yang sama (mis. Pursuit of Jade dipakai 6 orang)
  // diunduh SEKALI per jalan — sisanya memakai file lokal yang sama.
  const posterCache = new Map<string, Promise<string | null>>();
  const warnings: string[] = [];
  const downloadPosterOnce = (url: string): Promise<string | null> => {
    let pending = posterCache.get(url);
    if (pending === undefined) {
      pending = downloadPoster(url).then((result) => {
        if ('coverPath' in result) return result.coverPath;
        warnings.push(`poster gagal diunduh (${url}): ${result.error}`);
        return null;
      });
      posterCache.set(url, pending);
    }
    return pending;
  };

  for (const entry of data.persons ?? []) {
    const base: PersonCreditResult = {
      kind: 'credit',
      name: entry.person,
      status: 'failed',
      filled: [],
      enriched: [],
      warnings: [],
      error: null,
      expected: entry.credits?.length ?? 0,
      matched: 0,
      skipped: 0,
      matchPath: null,
    };
    const found = findPerson(allPersons, entry);
    if (found === null || 'ambiguous' in found) {
      results.push({
        ...base,
        status: 'not-found',
        error:
          found !== null
            ? found.ambiguous === 'mdlId'
              ? `mdlId ${entry.mdlId} cocok ke lebih dari satu orang (ambigu)`
              : 'nama orang ambigu di DB'
            : `person tidak ketemu: ${entry.person}`,
      });
      continue;
    }
    const person = found.person;
    const matchPath = found.matchPath;
    try {
      const existing = await db
        .select({
          id: personCredits.id,
          externalShowId: personCredits.externalShowId,
          posterLocalPath: personCredits.posterLocalPath,
          ratingsJson: personCredits.ratingsJson,
        })
        .from(personCredits)
        .where(and(eq(personCredits.personId, person.id), eq(personCredits.source, 'manual')));
      const seen = new Set(existing.map((row) => row.externalShowId));
      const byShowId = new Map(existing.map((row) => [row.externalShowId, row]));
      const room = Math.max(0, MAX_MANUAL_CREDITS_PER_PERSON - seen.size);
      const fresh: NewPersonCredit[] = [];
      const enrichments: {
        id: string;
        posterLocalPath?: string | null;
        ratingsJson?: string | null;
      }[] = [];
      const enrichedTitles: string[] = [];
      let skipped = 0;
      let alreadyThere = 0;
      for (const credit of entry.credits ?? []) {
        const title = credit.title.trim();
        if (title === '') {
          skipped += 1;
          continue;
        }
        const showId = manualCreditShowId(title);
        const wantedRatings = normalizeRatings(credit.ratings);
        const wantedRatingsJson = ratingsJson(wantedRatings);
        const posterUrl =
          typeof credit.posterUrl === 'string' && credit.posterUrl !== '' ? credit.posterUrl : null;
        if (!seen.has(showId)) {
          if (fresh.length >= room) {
            skipped += 1;
            continue;
          }
          seen.add(showId);
          // Poster diunduh HANYA untuk kredit baru (atau saat
          // memperkaya di bawah) — dry-run tidak mengunduh apa pun.
          const posterLocalPath =
            posterUrl !== null && !dryRun ? await downloadPosterOnce(posterUrl) : null;
          fresh.push({
            id: randomUUID(),
            personId: person.id,
            source: 'manual',
            externalShowId: showId,
            mediaType: credit.mediaType ?? 'drama',
            title,
            character: credit.character ?? null,
            year: credit.year ?? null,
            posterPath: null,
            posterLocalPath,
            ratingsJson: wantedRatingsJson,
            createdAt: now,
            updatedAt: now,
          });
          continue;
        }
        // Sudah ada (mis. 8 kredit manual Zhang Ruonan): lewati
        // sisip, tapi PERKAYA baris lama bila poster/ratingnya
        // masih kosong dan data riset menyediakannya. Kredit yang
        // sudah ada tetap terhitung "cocok" di rekonsiliasi.
        alreadyThere += 1;
        const row = byShowId.get(showId);
        if (row === undefined) continue;
        const patch: { posterLocalPath?: string | null; ratingsJson?: string | null } = {};
        if (row.posterLocalPath === null && posterUrl !== null && !dryRun) {
          const downloaded = await downloadPosterOnce(posterUrl);
          if (downloaded !== null) patch.posterLocalPath = downloaded;
        }
        if (row.ratingsJson === null && wantedRatingsJson !== null) {
          patch.ratingsJson = wantedRatingsJson;
        }
        if (Object.keys(patch).length > 0) {
          enrichments.push({ id: row.id, ...patch });
          enrichedTitles.push(title);
        }
      }
      if (fresh.length > 0 && !dryRun) {
        await db.insert(personCredits).values(fresh);
      }
      if (enrichments.length > 0 && !dryRun) {
        for (const patch of enrichments) {
          const set: {
            posterLocalPath?: string | null;
            ratingsJson?: string | null;
            updatedAt: number;
          } = {
            updatedAt: now,
          };
          if (patch.posterLocalPath !== undefined) set.posterLocalPath = patch.posterLocalPath;
          if (patch.ratingsJson !== undefined) set.ratingsJson = patch.ratingsJson;
          await db.update(personCredits).set(set).where(eq(personCredits.id, patch.id));
        }
      }
      const personWarnings = [...warnings];
      warnings.length = 0;
      results.push({
        ...base,
        status: fresh.length > 0 || enrichments.length > 0 ? 'ok' : 'skipped',
        filled: fresh.map((row) => row.title),
        enriched: dryRun ? [] : enrichedTitles,
        warnings: personWarnings,
        expected: entry.credits?.length ?? 0,
        matched: fresh.length + alreadyThere,
        skipped,
        matchPath,
        error:
          skipped > 0
            ? `${skipped} kredit dilewati (judul kosong atau filmografi sudah ${MAX_MANUAL_CREDITS_PER_PERSON} kredit)`
            : null,
      });
    } catch (error) {
      results.push({
        ...base,
        error: error instanceof Error ? error.message : 'gagal',
      });
    }
  }
  return results;
}

export function summarizePersonCreditResults(results: PersonCreditResult[]): {
  applied: number;
  skipped: number;
  notFound: number;
  failed: number;
  /** Rekonsiliasi total (v1.8.8): expected = matched + skippedCredits. */
  expected: number;
  matched: number;
  skippedCredits: number;
} {
  return {
    applied: results.reduce((sum, r) => sum + r.filled.length, 0),
    skipped: results.filter((r) => r.status === 'skipped').length,
    notFound: results.filter((r) => r.status === 'not-found').length,
    failed: results.filter((r) => r.status === 'failed').length,
    expected: results.reduce((sum, r) => sum + r.expected, 0),
    matched: results.reduce((sum, r) => sum + r.matched, 0),
    skippedCredits: results.reduce((sum, r) => sum + r.skipped, 0),
  };
}
