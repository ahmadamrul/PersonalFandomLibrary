import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.js';
import {
  characterGalleryImages,
  characters,
  works,
  type NewCharacterGalleryImage,
} from '../db/schema.js';
import type { PortraitDownloadResult } from './storage.js';

// ---------------------------------------------------------------------------
// Bulk apply galeri foto karakter (v1.8.8)
// ---------------------------------------------------------------------------
// Sebelum v1.8.8 repo TIDAK punya galeri: tabel characters hanya
// punya SATU kolom portraitPath dan bulkApplyPortraits me-skip
// karakter yang portraitnya sudah terisi — menambah entri kedua ke
// character-portraits.json tidak akan bekerja. Galeri memakai tabel
// sendiri (character_gallery_images, migrasi 0027) + file data
// sendiri (apps/api/src/db/character-galleries.json) + script
// apply-character-galleries — pola yang sama seperti portrait,
// tapi foto tambahan, bukan pengganti portrait utama.
//
// Data: 48 foto riset 13 Des 2026 (stills resmi drama dari artikel
// berita MyDramaList + TMDB, art resmi Fandom/Namu) — semua URL
// dicek HTTP 200 + dilihat langsung saat riset; laporan lengkap di
// luar repo (~/workspace/pfl-v188-gallery-research.md). Foto yang
// DITOLAK saat riset (fan edit, fan art, suggestive, identitas tak
// pasti) TIDAK ada di file data — jangan ditambahkan tanpa riset
// ulang. Karakter yang belum lengkap (Yu Qianqian, Fan Changning,
// Marie Rose, Leo Plove, dkk) tidak dipaksakan: entrinya berisi
// yang ketemu saja, sisanya dicatat "belum lengkap" di laporan
// rilis + docs/definition-of-done.md.
//
// Dipakai script sekali-pakai apply-character-galleries (bukan
// endpoint): baca daftar {character, work, images[]} dari
// character-galleries.json, cocokkan karakter by nama + judul
// karya (fallback nama saja bila unik), unduh tiap imageUrl lewat
// downloadPortraitToStorage ke storage/portraits/ (bukan hotlink),
// lalu sisip ke character_gallery_images. Idempotent: foto yang
// source_image_url-nya sudah ada untuk karakter itu dilewati
// ('skipped') supaya script boleh dijalankan ulang; yang gagal
// unduh dilaporkan dan tidak mengubah galeri yang sudah ada. URL
// gambar yang sama untuk dua karakter (key art Changyu + Xie Zheng)
// diunduh sekali per jalan, dipakai dua baris.

export interface CharacterGalleryImageInput {
  imageUrl: string;
  sourceUrl?: string;
  caption?: string;
}

export interface CharacterGalleryEntry {
  character: string;
  work: string;
  images: CharacterGalleryImageInput[];
}

export type CharacterGalleryStatus = 'ok' | 'skipped' | 'not-found' | 'failed';

export interface CharacterGalleryResult {
  character: string;
  work: string;
  status: CharacterGalleryStatus;
  /** Path lokal galeri yang baru disisip (urut sesuai file data). */
  imagePaths: string[];
  /** Jumlah foto yang dilewati karena sudah ada. */
  skippedCount: number;
  error: string | null;
}

export type GalleryDownloader = (url: string) => Promise<PortraitDownloadResult>;

async function findCharacterId(
  name: string,
  workTitle: string,
): Promise<{ id: string } | 'ambiguous' | null> {
  // Cocokkan by nama + judul karya dulu (karakter bisa bernama sama
  // di karya berbeda); fallback nama saja bila unik.
  const byNameAndWork = await db
    .select({ id: characters.id })
    .from(characters)
    .leftJoin(works, eq(characters.workId, works.id))
    .where(and(eq(characters.name, name), eq(works.title, workTitle)));
  if (byNameAndWork.length === 1) {
    const found = byNameAndWork[0];
    if (found !== undefined) return found;
  }
  if (byNameAndWork.length > 1) return 'ambiguous';
  const byName = await db
    .select({ id: characters.id })
    .from(characters)
    .where(eq(characters.name, name));
  if (byName.length === 1) {
    const found = byName[0];
    if (found !== undefined) return found;
  }
  if (byName.length > 1) return 'ambiguous';
  return null;
}

export async function bulkApplyCharacterGalleries(
  entries: CharacterGalleryEntry[],
  download: GalleryDownloader,
  options: { dryRun?: boolean } = {},
): Promise<CharacterGalleryResult[]> {
  const dryRun = options.dryRun === true;
  const results: CharacterGalleryResult[] = [];
  // URL yang sama untuk dua karakter (key art Changyu + Xie Zheng)
  // diunduh sekali per jalan — sisanya memakai file lokal yang sama.
  const downloadCache = new Map<string, Promise<string | null>>();
  const downloadOnce = async (url: string): Promise<string | null> => {
    let pending = downloadCache.get(url);
    if (pending === undefined) {
      pending = download(url).then((result) =>
        'portraitPath' in result ? result.portraitPath : null,
      );
      downloadCache.set(url, pending);
    }
    return pending;
  };

  for (const entry of entries) {
    const base: CharacterGalleryResult = {
      character: entry.character,
      work: entry.work,
      status: 'failed',
      imagePaths: [],
      skippedCount: 0,
      error: null,
    };
    const found = await findCharacterId(entry.character, entry.work);
    if (found === null || found === 'ambiguous') {
      results.push({
        ...base,
        status: 'not-found',
        error:
          found === 'ambiguous'
            ? 'nama karakter ambigu di DB'
            : `character tidak ketemu: ${entry.character} (${entry.work})`,
      });
      continue;
    }
    try {
      const existing = await db
        .select({ sourceImageUrl: characterGalleryImages.sourceImageUrl })
        .from(characterGalleryImages)
        .where(eq(characterGalleryImages.characterId, found.id));
      const seenImageUrls = new Set(
        existing.map((row) => row.sourceImageUrl).filter((url): url is string => url !== null),
      );
      const now = Date.now();
      const fresh: NewCharacterGalleryImage[] = [];
      let skipped = 0;
      const failedUrls: string[] = [];
      for (const [index, image] of (entry.images ?? []).entries()) {
        const imageUrl = typeof image.imageUrl === 'string' ? image.imageUrl.trim() : '';
        if (imageUrl === '') {
          skipped += 1;
          continue;
        }
        // Idempoten by imageUrl (URL gambar asli) — foto yang sama
        // tidak disisip dua kali. sourceUrl (halaman sumber) TIDAK
        // bisa jadi kunci: beberapa foto berbeda bisa berasal dari
        // halaman yang sama (mis. semua stills PoJ dari satu artikel
        // MDL News). Entri tanpa sourceUrl selalu dicoba unduh;
        // duplikat path dicegah nama file UUID unduhan.
        const sourceUrl =
          typeof image.sourceUrl === 'string' && image.sourceUrl.trim() !== ''
            ? image.sourceUrl.trim()
            : null;
        if (seenImageUrls.has(imageUrl)) {
          skipped += 1;
          continue;
        }
        // Dry-run: tidak mengunduh — hitung sebagai akan diisi.
        // Gagal unduh satu foto TIDAK menggagalkan foto lain
        // karakter ini: yang berhasil tetap disisip, yang gagal
        // dilaporkan dan bisa dilengkapi rerun (rerun melewati yang
        // sudah ada by source_url).
        const downloaded = dryRun ? '(dry-run)' : await downloadOnce(imageUrl);
        if (downloaded === null) {
          failedUrls.push(imageUrl);
          continue;
        }
        seenImageUrls.add(imageUrl);
        fresh.push({
          id: randomUUID(),
          characterId: found.id,
          imagePath: downloaded,
          sourceUrl,
          sourceImageUrl: imageUrl,
          caption: image.caption ?? null,
          sortOrder: index,
          createdAt: now,
        });
      }
      if (fresh.length > 0 && !dryRun) {
        await db.insert(characterGalleryImages).values(fresh);
      }
      results.push({
        ...base,
        status: failedUrls.length > 0 ? 'failed' : fresh.length > 0 ? 'ok' : 'skipped',
        imagePaths: fresh.map((row) => row.imagePath),
        skippedCount: skipped,
        error:
          failedUrls.length > 0
            ? `gagal unduh: ${failedUrls.join(', ')}`
            : skipped > 0 && fresh.length === 0
              ? `${skipped} foto dilewati (sudah ada di galeri)`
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

/**
 * Still pertama tiap karakter — preferensi stills tab Wiki: SATU query
 * untuk semua characterId (bukan N+1), urut sort_order, created_at.
 * Karakter tanpa galeri tidak masuk map — pemanggil memakai null.
 */
export async function findFirstGalleryImages(characterIds: string[]): Promise<Map<string, string>> {
  const first = new Map<string, string>();
  if (characterIds.length === 0) return first;
  const rows = await db
    .select({
      characterId: characterGalleryImages.characterId,
      imagePath: characterGalleryImages.imagePath,
    })
    .from(characterGalleryImages)
    .where(inArray(characterGalleryImages.characterId, characterIds))
    .orderBy(asc(characterGalleryImages.sortOrder), asc(characterGalleryImages.createdAt));
  for (const row of rows) {
    if (!first.has(row.characterId)) first.set(row.characterId, row.imagePath);
  }
  return first;
}

/** Baris galeri satu karakter, urut tampil — dipakai endpoint detail. */
export async function listCharacterGallery(characterId: string): Promise<
  {
    id: string;
    imagePath: string;
    sourceUrl: string | null;
    caption: string | null;
    sortOrder: number;
  }[]
> {
  return db
    .select({
      id: characterGalleryImages.id,
      imagePath: characterGalleryImages.imagePath,
      sourceUrl: characterGalleryImages.sourceUrl,
      caption: characterGalleryImages.caption,
      sortOrder: characterGalleryImages.sortOrder,
    })
    .from(characterGalleryImages)
    .where(eq(characterGalleryImages.characterId, characterId))
    .orderBy(asc(characterGalleryImages.sortOrder), asc(characterGalleryImages.createdAt));
}

export function summarizeCharacterGalleryResults(results: CharacterGalleryResult[]): {
  applied: number;
  skipped: number;
  notFound: number;
  failed: number;
} {
  return {
    applied: results.reduce((sum, r) => sum + r.imagePaths.length, 0),
    skipped: results.reduce((sum, r) => sum + r.skippedCount, 0),
    notFound: results.filter((r) => r.status === 'not-found').length,
    failed: results.filter((r) => r.status === 'failed').length,
  };
}
