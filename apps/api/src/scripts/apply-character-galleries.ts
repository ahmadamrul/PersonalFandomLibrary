// Isi galeri foto karakter dari data riset terverifikasi —
// sekali-pakai tapi idempoten (v1.8.8). Pola yang sama seperti
// apply-character-portraits.
//
// Membaca apps/api/src/db/character-galleries.json (48 foto galeri
// 15 karakter: stills resmi Pursuit of Jade dari artikel berita
// MyDramaList + TMDB, art resmi Overgeared / Damn Reincarnation
// dari Fandom, Leo Plove dari Namu), lalu menyisip foto yang belum
// ada ke character_gallery_images — plus mengunduh tiap foto ke
// storage/portraits/ (bukan hotlink). Foto yang source_image_url-nya
// sudah ada untuk karakter itu dilewati; gagal unduh satu foto
// tidak menggagalkan foto lain (yang berhasil tetap disisip,
// rerun melengkapi yang gagal).
//
// Dijalankan di homelab SETELAH deploy v1.8.8 (butuh migrasi
// 0027), di dalam container API:
//   docker compose exec api node apps/api/dist/scripts/apply-character-galleries.js
// Cek dulu tanpa menulis:
//   docker compose exec api node apps/api/dist/scripts/apply-character-galleries.js --dry-run
// Di VM/dev, dari repo root:
//   pnpm --filter @pfl/api exec tsx src/scripts/apply-character-galleries.ts --dry-run
//
// Keluar 0 bila semua applied/skipped; 1 bila ada not-found atau
// gagal (ringkasan tetap dicetak) — pola exit code
// apply-work-additions.
import { logActivity } from '../lib/activity.js';
import {
  bulkApplyCharacterGalleries,
  summarizeCharacterGalleryResults,
  type CharacterGalleryEntry,
} from '../lib/character-galleries.js';
import { loadJsonData } from '../lib/json-data.js';
import { downloadPortraitToStorage } from '../lib/storage.js';

const dryRun = process.argv.includes('--dry-run');

function loadData(): CharacterGalleryEntry[] {
  const url = new URL('../db/character-galleries.json', import.meta.url);
  const parsed: unknown = loadJsonData<unknown>(url, 'character-galleries.json');
  if (!Array.isArray(parsed)) {
    throw new Error('character-galleries.json must contain an array');
  }
  return parsed as CharacterGalleryEntry[];
}

const data = loadData();
const total = data.reduce((sum, entry) => sum + (entry.images?.length ?? 0), 0);
console.log(
  `Applying character galleries (${total} foto, ${data.length} karakter${dryRun ? ', DRY-RUN — tidak menulis' : ''})...`,
);
const results = await bulkApplyCharacterGalleries(data, downloadPortraitToStorage, { dryRun });

for (const result of results) {
  const label = `${result.character} (${result.work})`;
  if (result.status === 'ok') {
    console.log(
      `ok        ${label} — ${result.imagePaths.length} foto galeri${dryRun ? ' (akan diisi)' : ''}${result.skippedCount > 0 ? `, ${result.skippedCount} dilewati (sudah ada)` : ''}`,
    );
  } else if (result.status === 'skipped') {
    console.log(`skipped   ${label} — ${result.skippedCount} foto dilewati (sudah ada di galeri)`);
  } else {
    console.log(
      `${result.status === 'not-found' ? 'NOT-FOUND' : 'FAILED   '} ${label}: ${result.error} — ${result.imagePaths.length} foto tetap tersisip`,
    );
  }
}

const summary = summarizeCharacterGalleryResults(results);
console.log(
  `Done: ${summary.applied} applied, ${summary.skipped} skipped, ` +
    `${summary.notFound} not-found, ${summary.failed} failed.`,
);
if (!dryRun) {
  await logActivity('character_gallery_apply', 'characters', null, { ...summary, total });
}
if (summary.notFound + summary.failed > 0) {
  process.exitCode = 1;
}

try {
  const { sqlite } = await import('../db/index.js');
  sqlite.close();
} catch {
  // Penutupan gagal bukan kegagalan apply; abaikan.
}
