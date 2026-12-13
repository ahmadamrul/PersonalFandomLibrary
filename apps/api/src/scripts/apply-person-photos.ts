// Foto profil pemeran — sekali-pakai tapi idempoten (v1.8.5).
// Pola yang sama seperti apply-character-portraits dan
// apply-work-additions.
//
// Membaca apps/api/src/db/person-photos.json (v1.8.5: 5 pemeran
// Pursuit of Jade — Zhang Linghe, Tian Xiwei, Kong Xue'er, Deng Kai,
// Cao Yanning; foto profil utama MyDramaList), lalu:
//   1. mencocokkan orang by mdlId dulu, lalu varian nama — orang
//      yang sudah ada dipakai, tidak diduplikat;
//   2. mengunduh foto ke storage/portraits/ lewat helper yang sama
//      dengan endpoint cast manual, lalu set persons.profilePath;
//   3. mengisi mdlId yang masih kosong dari entri (Tian Xiwei 28627,
//      Kong Xue'er 40759, Deng Kai 20380, Cao Yanning 161188);
//      mdlId yang sudah terisi tidak ditimpa.
// Orang yang fotonya sudah terisi dilewati (skipped) — script boleh
// dijalankan ulang.
//
// Dijalankan di homelab SETELAH deploy v1.8.5, di dalam container API:
//   docker compose exec api node apps/api/dist/scripts/apply-person-photos.js
// Cek dulu tanpa menulis:
//   docker compose exec api node apps/api/dist/scripts/apply-person-photos.js --dry-run
// Di VM/dev, dari repo root:
//   pnpm --filter @pfl/api exec tsx src/scripts/apply-person-photos.ts --dry-run
//
// Keluar 0 bila semua applied/skipped; 1 bila ada not-found atau
// gagal (ringkasan tetap dicetak).

import { readFileSync } from 'node:fs';
import { logActivity } from '../lib/activity.js';
import {
  bulkApplyPersonPhotos,
  summarizePersonPhotoResults,
  type PersonPhotoEntry,
} from '../lib/person-photos.js';
import { downloadPortraitToStorage } from '../lib/storage.js';

const dryRun = process.argv.includes('--dry-run');

function loadEntries(): PersonPhotoEntry[] {
  const url = new URL('../db/person-photos.json', import.meta.url);
  const parsed: unknown = JSON.parse(readFileSync(url, 'utf-8'));
  if (!Array.isArray(parsed)) {
    throw new Error('person-photos.json must contain an array');
  }
  return parsed as PersonPhotoEntry[];
}

const entries = loadEntries();
console.log(
  `Applying ${entries.length} person photos${dryRun ? ' (DRY-RUN — tidak menulis)' : ''}...`,
);
const results = await bulkApplyPersonPhotos(entries, downloadPortraitToStorage, { dryRun });

for (const result of results) {
  if (result.status === 'ok') {
    console.log(
      `ok        ${result.person} -> ${result.profilePath ?? '(dry-run)'}${result.mdlIdFilled ? ' (mdlId diisi)' : ''}`,
    );
  } else if (result.status === 'skipped') {
    console.log(
      `skipped   ${result.person} (sudah punya foto)${result.mdlIdFilled ? ' — mdlId diisi' : ''}`,
    );
  } else {
    console.log(
      `${result.status === 'not-found' ? 'NOT-FOUND' : 'FAILED   '} ${result.person}: ${result.error}`,
    );
  }
}

const summary = summarizePersonPhotoResults(results);
console.log(
  `Done: ${summary.applied} applied, ${summary.skipped} skipped, ` +
    `${summary.notFound} not-found, ${summary.failed} failed, ` +
    `${summary.mdlIdFilled} mdlId diisi.`,
);
if (!dryRun) {
  await logActivity('person_photos_apply', 'persons', null, { ...summary, total: entries.length });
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
