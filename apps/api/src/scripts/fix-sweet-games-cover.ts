// Perbaikan satu-kali sampul + penerbit Sweet Games (v1.8.8) —
// logika di lib/sweet-games-fix.ts, script ini hanya CLI-nya.
//
// Dijalankan di homelab SETELAH deploy v1.8.8, di dalam container
// API, SEBELUM apply-cover-fill:
//   docker compose exec api node apps/api/dist/scripts/fix-sweet-games-cover.js --dry-run
//   docker compose exec api node apps/api/dist/scripts/fix-sweet-games-cover.js
//   docker compose exec api node apps/api/dist/scripts/apply-cover-fill.js
// Di VM/dev, dari repo root:
//   pnpm --filter @pfl/api exec tsx src/scripts/fix-sweet-games-cover.ts --dry-run
//
// Keluar 0 bila Sweet Games ketemu (diperbaiki atau sudah benar);
// 1 bila karya tidak ketemu (mis. v1.8.7 belum di-deploy).

import { logActivity } from '../lib/activity.js';
import { SWEET_GAMES_CORRECT_PUBLISHER, fixSweetGamesCover } from '../lib/sweet-games-fix.js';

const dryRun = process.argv.includes('--dry-run');

const result = await fixSweetGamesCover({ dryRun });
if (result.status === 'not-found') {
  console.log('NOT-FOUND Sweet Games: karya belum ada di DB (deploy v1.8.7 dulu).');
  process.exitCode = 1;
} else if (result.status === 'already-ok') {
  console.log(
    'Done: sudah benar, tidak ada yang diubah.' +
      (result.coverState === 'unknown'
        ? ' (Catatan: cover-fill.json tidak terbaca — sampul tidak diverifikasi, hanya penerbit yang dicek.)'
        : ''),
  );
} else {
  if (result.coverCleared) {
    console.log(
      `ok        hapus sampul lama ${result.oldCoverPath} -> cover_path dikosongkan` +
        (dryRun ? ' (dry-run)' : ''),
    );
  }
  if (result.publisherFixed) {
    console.log(
      `ok        penerbit '${result.oldPublisher}' -> '${SWEET_GAMES_CORRECT_PUBLISHER}'` +
        (dryRun ? ' (dry-run)' : ''),
    );
  }
  if (!dryRun) {
    await logActivity('sweet_games_cover_fix', 'works', null, {
      coverCleared: result.coverCleared,
      publisherFixed: result.publisherFixed,
    });
  }
  console.log(
    'Done: 1 diperbaiki. Jalankan apply-cover-fill sesudah ini untuk mengunduh sampul yang benar.',
  );
}

try {
  const { sqlite } = await import('../db/index.js');
  sqlite.close();
} catch {
  // Penutupan gagal bukan kegagalan perbaikan; abaikan.
}
