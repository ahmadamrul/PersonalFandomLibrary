// Bulk apply detail ala Fandom — sekali-pakai tapi idempoten (v1.7.8).
//
// Membaca apps/api/src/db/detail-backfill.json (hasil riset
// terverifikasi: bio + tanggal lahir 14 pemeran utama, infobox +
// kepribadian karakter penting, relationship berlabel, sinopsis
// karya), lalu mengisi HANYA field yang masih kosong — edit user
// tidak ditimpa (lihat lib/detail-backfill.ts untuk aturan lengkap).
//
// Dijalankan di homelab SETELAH deploy v1.7.8 (migrasi 0020 harus
// sudah ter-apply), di dalam container API:
//   docker compose exec api node apps/api/dist/scripts/apply-detail-backfill.js
// Di VM/dev, dari repo root:
//   pnpm --filter @pfl/api exec tsx src/scripts/apply-detail-backfill.ts
//
// Keluar 0 bila semua entri ok/skipped; 1 bila ada yang not-found
// atau gagal validasi (ringkasan tetap dicetak).

import { readFileSync } from 'node:fs';
import {
  bulkApplyDetailBackfill,
  type DetailBackfillData,
} from '../lib/detail-backfill.js';
import { logActivity } from '../lib/activity.js';

function loadData(): DetailBackfillData {
  const url = new URL('../db/detail-backfill.json', import.meta.url);
  const parsed: unknown = JSON.parse(readFileSync(url, 'utf-8'));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('detail-backfill.json must contain an object');
  }
  return parsed as DetailBackfillData;
}

const data = loadData();
const total =
  (data.persons?.length ?? 0) +
  (data.characters?.length ?? 0) +
  (data.relationships?.length ?? 0) +
  (data.works?.length ?? 0) +
  (data.wikiPages?.length ?? 0);
console.log(`Applying detail backfill (${total} entries)...`);
const results = await bulkApplyDetailBackfill(data);

let ok = 0;
let skipped = 0;
let failed = 0;
for (const result of results) {
  const label = `[${result.kind}] ${result.name}`;
  if (result.status === 'ok') {
    ok += 1;
    console.log(`ok        ${label} — diisi: ${result.filled.join(', ')}`);
  } else if (result.status === 'skipped') {
    skipped += 1;
    console.log(`skipped   ${label}${result.error ? ` (${result.error})` : ' (sudah terisi)'}`);
  } else {
    failed += 1;
    console.log(
      `${result.status === 'not-found' ? 'NOT-FOUND' : 'FAILED   '} ${label}: ${result.error}`,
    );
  }
}
console.log(`Done: ${ok} applied, ${skipped} skipped, ${failed} failed.`);
await logActivity('detail_backfill_apply', 'persons', null, { ok, skipped, failed, total });
if (failed > 0) {
  process.exitCode = 1;
}

try {
  const { sqlite } = await import('../db/index.js');
  sqlite.close();
} catch {
  // Penutupan gagal bukan kegagalan apply; abaikan.
}
