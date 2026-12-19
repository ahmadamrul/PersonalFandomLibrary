// Tambah karya BARU dari data riset terverifikasi — sekali-pakai tapi
// idempoten (v1.8.4). Pola yang sama seperti apply-detail-backfill
// dan apply-comic-classification.
//
// Membaca apps/api/src/db/work-additions.json (v1.8.4: Pursuit of
// Jade — drama China 2026, 40 episode, + 5 pemeran, 5 karakter, 5
// cast, 2 relasi, 1 catatan rating, 1 progress, 1 rating eksternal,
// 3 link), lalu:
//   1. membuat karya bila judulnya belum ada (tidak membuat duplikat);
//   2. meng-upsert orang by mdlId lalu varian nama — orang yang sudah
//      ada (mis. Tian Xiwei di DB live) dipakai, tidak diduplikat,
//      field kosongnya saja diisi;
//   3. membuat karakter + appearance bila belum ada;
//   4. membuat baris cast, relasi, catatan, progress, rating
//      eksternal, dan link bila belum ada.
//
// Dijalankan di homelab SETELAH deploy v1.8.4 (migrasi 0024 harus
// sudah ter-apply — script ini tidak butuh migrasi baru, tapi
// karakter favorit di rilis yang sama memakainya), di dalam
// container API:
//   docker compose exec api node apps/api/dist/scripts/apply-work-additions.js
// Cek dulu tanpa menulis:
//   docker compose exec api node apps/api/dist/scripts/apply-work-additions.js --dry-run
// Di VM/dev, dari repo root:
//   pnpm --filter @pfl/api exec tsx src/scripts/apply-work-additions.ts --dry-run
//
// Keluar 0 bila semua applied/skipped; 1 bila ada not-found atau
// gagal (ringkasan tetap dicetak) — pola exit code
// apply-detail-backfill.

import { readFileSync } from 'node:fs';
import { logActivity } from '../lib/activity.js';
import { getWorkCompleteness } from '../lib/completeness.js';
import { db } from '../db/index.js';
import { works } from '../db/schema.js';
import { normalizePersonName } from '../lib/person-socials.js';
import {
  bulkApplyWorkAdditions,
  summarizeWorkAdditionResults,
  type WorkAdditionsData,
} from '../lib/work-additions.js';

const dryRun = process.argv.includes('--dry-run');

function loadData(): WorkAdditionsData {
  const url = new URL('../db/work-additions.json', import.meta.url);
  const parsed: unknown = JSON.parse(readFileSync(url, 'utf-8'));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('work-additions.json must contain an object');
  }
  return parsed as WorkAdditionsData;
}

const data = loadData();
const total =
  (data.works?.length ?? 0) +
  (data.persons?.length ?? 0) +
  (data.characters?.length ?? 0) +
  (data.cast?.length ?? 0) +
  (data.relationships?.length ?? 0) +
  (data.notes?.length ?? 0) +
  (data.progress?.length ?? 0) +
  (data.externalRatings?.length ?? 0) +
  (data.externalReferences?.length ?? 0);
console.log(
  `Applying work additions (${total} entries${dryRun ? ', DRY-RUN — tidak menulis' : ''})...`,
);
const results = await bulkApplyWorkAdditions(data, { dryRun });

for (const result of results) {
  const label = `[${result.kind}] ${result.name}`;
  if (result.status === 'ok') {
    console.log(`ok        ${label} — ${result.filled.join(', ')}`);
  } else if (result.status === 'skipped') {
    console.log(`skipped   ${label}${result.error ? ` (${result.error})` : ''}`);
  } else {
    console.log(
      `${result.status === 'not-found' ? 'NOT-FOUND' : 'FAILED   '} ${label}: ${result.error}`,
    );
  }
}

const summary = summarizeWorkAdditionResults(results);
console.log(
  `Done: ${summary.applied} applied, ${summary.skipped} skipped, ` +
    `${summary.notFound} not-found, ${summary.failed} failed.`,
);
if (!dryRun) {
  await logActivity('work_additions_apply', 'works', null, { ...summary, total });
}

// Laporan kelengkapan (aturan-upload.md): script ini sengaja TIDAK
// memblokir karya yang belum lengkap — bulk-add sering bertahap
// (foto/galeri/sosmed menyusul lewat script lain). Tapi kekurangannya
// WAJIB tercetak di sini supaya tidak ada karya yang diam-diam
// dianggap selesai: karya baru tetap draf sampai POST
// /api/works/:id/complete lolos. Dry-run dilewati: barisnya belum ada.
if (!dryRun) {
  const allWorks = await db.select({ id: works.id, title: works.title }).from(works);
  const idByTitle = new Map(allWorks.map((row) => [normalizePersonName(row.title), row.id]));
  for (const entry of data.works ?? []) {
    const id = idByTitle.get(normalizePersonName(entry.title));
    if (id === undefined) continue;
    const report = await getWorkCompleteness(id);
    if (report === null) continue;
    if (report.complete) {
      const acceptedNote =
        report.accepted.length > 0
          ? ` (sudah-dicari-tidak-ketemu: ` +
            report.accepted.map((item) => item.message).join('; ') +
            `)`
          : '';
      console.log(`lengkap     ${entry.title}${acceptedNote}`);
    } else {
      const acceptedNote =
        report.accepted.length > 0
          ? `; sudah-dicari-tidak-ketemu: ` +
            report.accepted.map((item) => item.message).join('; ')
          : '';
      console.log(
        `belum lengkap ${entry.title} — ${report.missing.length} kekurangan: ` +
          report.missing.map((item) => item.message).join('; ') +
          acceptedNote,
      );
    }
  }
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
