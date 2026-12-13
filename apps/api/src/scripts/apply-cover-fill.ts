// Sampul karya — sekali-pakai tapi idempoten (v1.8.5). Pola yang
// sama seperti apply-person-photos dan apply-work-additions.
//
// Membaca apps/api/src/db/cover-fill.json (v1.8.5: Pursuit of Jade —
// poster resmi TMDB w500, hash terverifikasi dari halaman serial
// TMDB; cadangan poster MDL bila unduhan TMDB gagal), lalu:
//   1. mencocokkan karya by judul ternormalisasi;
//   2. mengunduh sampul ke storage/covers/ lewat
//      downloadCoverToStorage (BUKAN hotlink), lalu set
//      works.coverPath.
// Karya yang sampulnya sudah terisi dilewati (skipped) — script
// boleh dijalankan ulang.
//
// Dijalankan di homelab SETELAH deploy v1.8.5, di dalam container API:
//   docker compose exec api node apps/api/dist/scripts/apply-cover-fill.js
// Cek dulu tanpa menulis:
//   docker compose exec api node apps/api/dist/scripts/apply-cover-fill.js --dry-run
// Di VM/dev, dari repo root:
//   pnpm --filter @pfl/api exec tsx src/scripts/apply-cover-fill.ts --dry-run
//
// Keluar 0 bila semua applied/skipped; 1 bila ada not-found atau
// gagal (ringkasan tetap dicetak).

import { readFileSync } from 'node:fs';
import { logActivity } from '../lib/activity.js';
import {
  bulkApplyCoverFill,
  summarizeCoverFillResults,
  type CoverFillEntry,
} from '../lib/cover-fill.js';
import { downloadCoverToStorage } from '../lib/storage.js';

const dryRun = process.argv.includes('--dry-run');

function loadEntries(): CoverFillEntry[] {
  const url = new URL('../db/cover-fill.json', import.meta.url);
  const parsed: unknown = JSON.parse(readFileSync(url, 'utf-8'));
  if (!Array.isArray(parsed)) {
    throw new Error('cover-fill.json must contain an array');
  }
  return parsed as CoverFillEntry[];
}

const entries = loadEntries();
console.log(
  `Applying ${entries.length} work covers${dryRun ? ' (DRY-RUN — tidak menulis)' : ''}...`,
);
const results = await bulkApplyCoverFill(entries, downloadCoverToStorage, { dryRun });

for (const result of results) {
  if (result.status === 'ok') {
    console.log(
      `ok        ${result.work} -> ${result.coverPath ?? '(dry-run)'}${result.error ? ` (${result.error})` : ''}`,
    );
  } else if (result.status === 'skipped') {
    console.log(`skipped   ${result.work} (sudah punya sampul)`);
  } else {
    console.log(
      `${result.status === 'not-found' ? 'NOT-FOUND' : 'FAILED   '} ${result.work}: ${result.error}`,
    );
  }
}

const summary = summarizeCoverFillResults(results);
console.log(
  `Done: ${summary.applied} applied, ${summary.skipped} skipped, ` +
    `${summary.notFound} not-found, ${summary.failed} failed.`,
);
if (!dryRun) {
  await logActivity('cover_fill_apply', 'works', null, { ...summary, total: entries.length });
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
