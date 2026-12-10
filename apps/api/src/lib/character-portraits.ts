import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { characters } from '../db/schema.js';
import type { PortraitDownloadResult } from './storage.js';

// ---------------------------------------------------------------------------
// Bulk apply portrait karakter (v1.7.3)
// ---------------------------------------------------------------------------
// Dipakai script sekali-pakai apply-character-portraits (bukan endpoint):
// baca daftar {character, work, imageUrl} dari
// apps/api/src/db/character-portraits.json, cocokkan karakter by nama
// persis, unduh tiap portrait lewat downloadPortraitToStorage, lalu
// set characters.portraitPath. Idempotent: karakter yang portrait-nya
// sudah terisi dilewati ('skipped') supaya script boleh dijalankan
// ulang; yang gagal unduh dilaporkan dan tidak mengubah portrait yang
// sudah ada (atau tetap kosong bila belum pernah berhasil).

export interface CharacterPortraitEntry {
  character: string;
  work: string;
  imageUrl: string;
  sourceUrl?: string;
}

export type CharacterPortraitStatus = 'ok' | 'skipped' | 'not-found' | 'failed';

export interface CharacterPortraitResult extends CharacterPortraitEntry {
  status: CharacterPortraitStatus;
  portraitPath: string | null;
  error: string | null;
}

export type PortraitDownloader = (url: string) => Promise<PortraitDownloadResult>;

export async function bulkApplyPortraits(
  entries: CharacterPortraitEntry[],
  download: PortraitDownloader,
): Promise<CharacterPortraitResult[]> {
  const results: CharacterPortraitResult[] = [];
  for (const entry of entries) {
    const base: CharacterPortraitResult = {
      ...entry,
      status: 'failed',
      portraitPath: null,
      error: null,
    };
    const rows = await db
      .select({ id: characters.id, portraitPath: characters.portraitPath })
      .from(characters)
      .where(eq(characters.name, entry.character))
      .limit(1);
    const row = rows[0];
    if (row === undefined) {
      results.push({ ...base, status: 'not-found', error: 'character not found' });
      continue;
    }
    if (row.portraitPath !== null && row.portraitPath !== '') {
      results.push({ ...base, status: 'skipped', portraitPath: row.portraitPath });
      continue;
    }
    const downloaded = await download(entry.imageUrl);
    if (!('portraitPath' in downloaded)) {
      results.push({ ...base, status: 'failed', error: downloaded.error });
      continue;
    }
    await db
      .update(characters)
      .set({ portraitPath: downloaded.portraitPath, updatedAt: Date.now() })
      .where(eq(characters.id, row.id));
    results.push({ ...base, status: 'ok', portraitPath: downloaded.portraitPath });
  }
  return results;
}
