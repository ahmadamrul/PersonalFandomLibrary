// Bulk apply klasifikasi manga/manhwa/manhua/webtoon — sekali-pakai
// tapi idempoten (v1.8.1). Pola yang sama seperti apply-detail-backfill.
//
// Membaca apps/api/src/db/comic-classification.json (hasil riset
// terverifikasi v1.8.1: 24 classified + 1 unclassified; v1.8.2:
// 88 classified + 1 unclassified; v1.8.3: 91 classified +
// 6 unclassified (audit penuh: +Nano Machine, +One Piece; Restart
// Demon King! pindah ke tipe baru 'webtoon'; 6 judul live baru
// belum terverifikasi — lihat laporan; bukti 6 judul lemah v1.8.2
// diperkuat, tipe tidak berubah), lalu:
//   1. menerapkan label riset per judul ternormalisasi persis;
//   2. mengklasifikasi karya komik lain dari bukti runtime
//      watchlist + external_references (Shinigami/Komiku/MangaDex/
//      AniList/Jikan), konsensus saja — konflik & link tak dikenal
//      (ToonVerse dll) dilaporkan, tidak ditebak;
//   3. melaporkan karya media_type kosong/tidak valid (tidak diubah);
//   4. mengisi origin_country komik/novel yang masih kosong dari
//      riset (prioritas) lalu dari tipe media saat ini
//      (manga->Jepang, manhwa->Korea Selatan, manhua->China);
//      novel/light_novel tanpa riset tidak ditebak, webtoon dibiarkan
//      kosong (tanpa negara asal) — supaya filter negara berfungsi;
//   5. mengisi origin_country 8 drama China (v1.8.1);
//   6. bulk-fix label "Tipe: <slug>" huruf kecil di wiki menjadi
//      Title Case ("Tipe: Manhwa").
// Aturan lengkap di lib/comic-classification.ts.
//
// Dijalankan di homelab SETELAH deploy v1.8.1, di dalam container API:
//   docker compose exec api node apps/api/dist/scripts/apply-comic-classification.js
// Cek dulu tanpa menulis:
//   docker compose exec api node apps/api/dist/scripts/apply-comic-classification.js --dry-run
// Di VM/dev, dari repo root:
//   pnpm --filter @pfl/api exec tsx src/scripts/apply-comic-classification.ts --dry-run
//
// Keluar 0 bila semua applied/skipped; 1 bila ada not-found, ambigu,
// konflik, belum terklasifikasi, invalid, atau gagal (ringkasan tetap
// dicetak) — pola exit code apply-detail-backfill.

import { readFileSync } from 'node:fs';
import { logActivity } from '../lib/activity.js';
import {
  bulkApplyComicClassification,
  bulkApplyComicOriginCountries,
  bulkApplyDramaOriginCountries,
  bulkFixWikiMediaTypeLabels,
  summarizeComicResults,
  type ComicClassificationData,
} from '../lib/comic-classification.js';

const dryRun = process.argv.includes('--dry-run');

function loadData(): ComicClassificationData {
  const url = new URL('../db/comic-classification.json', import.meta.url);
  const parsed: unknown = JSON.parse(readFileSync(url, 'utf-8'));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('comic-classification.json must contain an object');
  }
  return parsed as ComicClassificationData;
}

const data = loadData();
const total = (data.classified?.length ?? 0) + (data.unclassified?.length ?? 0);
console.log(
  `Applying comic classification (${total} research entries${dryRun ? ', DRY-RUN — tidak menulis' : ''})...`,
);
const results = await bulkApplyComicClassification(data, { dryRun });

for (const result of results) {
  const label = `[${result.kind}] ${result.title}`;
  const change =
    result.from !== null && result.to !== null && result.from !== result.to
      ? ` ${result.from} -> ${result.to}`
      : '';
  console.log(
    `${result.status.padEnd(13)} ${label}${change}${result.detail ? ` — ${result.detail}` : ''}`,
  );
}

const dramaOrigin = await bulkApplyDramaOriginCountries({ dryRun });
console.log(
  `Negara asal drama China: ${dramaOrigin.applied.length} diisi` +
    (dramaOrigin.applied.length > 0 ? ` (${dramaOrigin.applied.join(', ')})` : '') +
    `, ${dramaOrigin.skipped.length} skipped, ${dramaOrigin.notFound.length} tidak ketemu/ambigu` +
    (dramaOrigin.notFound.length > 0 ? ` (${dramaOrigin.notFound.join(', ')})` : ''),
);
for (const unfilled of dramaOrigin.unfilled) {
  console.log(
    `unfilled      [${unfilled.mediaType}] ${unfilled.title} — origin_country belum diisi, isi manual`,
  );
}

const comicOrigin = await bulkApplyComicOriginCountries(data, {
  dryRun,
  // Tipe pasca-klasifikasi supaya dry-run memantulkan hasil sebenarnya
  // (karya yang baru dikoreksi tipenya, mis. Restart manga -> webtoon).
  typeOverrides: new Map(
    results
      .filter((result) => result.workId !== null && result.to !== null)
      .map((result) => [result.workId as string, result.to as string]),
  ),
});
console.log(
  `Negara asal komik/novel: ${comicOrigin.applied.length} diisi` +
    (comicOrigin.applied.length > 0 ? ` (${comicOrigin.applied.join(', ')})` : '') +
    `, ${comicOrigin.skipped.length} skipped, ${comicOrigin.noCountry.length} tanpa negara` +
    (comicOrigin.noCountry.length > 0 ? ` (${comicOrigin.noCountry.join(', ')})` : ''),
);
for (const unfilled of comicOrigin.unfilled) {
  console.log(
    `unfilled      [${unfilled.mediaType}] ${unfilled.title} — origin_country belum diisi, isi manual (novel tanpa riset tidak ditebak)`,
  );
}

const wiki = await bulkFixWikiMediaTypeLabels({ dryRun });
console.log(
  `Wiki "Tipe:" Title Case: ${wiki.pagesChanged} halaman diubah (${wiki.replacements} label)` +
    (wiki.changedTitles.length > 0 ? `: ${wiki.changedTitles.join(', ')}` : ''),
);

const summary = summarizeComicResults(results);
console.log(
  `Done: ${summary.applied} applied, ${summary.skipped} skipped, ` +
    `${summary.notFound} not-found, ${summary.ambiguous} ambigu, ` +
    `${summary.conflict} konflik, ${summary.unclassified} belum terklasifikasi, ` +
    `${summary.invalid} invalid, ${summary.failed} failed.`,
);
if (!dryRun) {
  await logActivity('comic_classification_apply', 'works', null, {
    ...summary,
    total,
    wikiPagesChanged: wiki.pagesChanged,
    dramaOriginApplied: dramaOrigin.applied.length,
    dramaOriginUnfilled: dramaOrigin.unfilled.length,
    comicOriginApplied: comicOrigin.applied.length,
    comicOriginUnfilled: comicOrigin.unfilled.length,
  });
}
if (
  summary.notFound +
    summary.ambiguous +
    summary.conflict +
    summary.unclassified +
    summary.invalid +
    summary.failed +
    dramaOrigin.unfilled.length >
  0
) {
  process.exitCode = 1;
}

try {
  const { sqlite } = await import('../db/index.js');
  sqlite.close();
} catch {
  // Penutupan gagal bukan kegagalan apply; abaikan.
}
