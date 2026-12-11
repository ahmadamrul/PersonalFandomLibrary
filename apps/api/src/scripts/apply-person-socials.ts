// Bulk apply media sosial orang — sekali-pakai (v1.7.4).
//
// Membaca apps/api/src/db/person-socials.json (akun resmi /
// terverifikasi hasil riset per drama, 205 pemeran 8 drama),
// mencocokkan orang by nama persis (jatuh ke nama ternormalisasi
// bila perlu), lalu menyimpan tiap tautan ke person_social_links.
// Idempotent: boleh dijalankan ulang — tautan yang sudah ada
// dilewati, yang gagal dilaporkan tanpa mengubah data yang sudah
// ada (lihat lib/person-socials.ts).
//
// Dijalankan di homelab SETELAH deploy v1.7.4, di dalam container API
// (punya akses langsung ke DB + storage bind-mount):
//   docker compose exec api node apps/api/dist/scripts/apply-person-socials.js
// Di VM/dev, dari repo root: pnpm --filter @pfl/api exec tsx src/scripts/apply-person-socials.ts
// (butuh DATABASE_PATH/STORAGE_ROOT mengarah ke data yang benar).
//
// Keluar 0 bila semua entri ok/skipped; 1 bila ada yang not-found atau
// gagal validasi (ringkasan tetap dicetak, jadi yang gagal bisa
// diperbaiki di JSON lalu diulang tanpa mengulang yang sudah berhasil).

import { readFileSync } from 'node:fs';
import { bulkApplyPersonSocials, type PersonSocialEntry } from '../lib/person-socials.js';

function loadEntries(): PersonSocialEntry[] {
  // Berfungsi baik dari src (tsx) maupun dist (node): file data duduk
  // di ../db/ relatif terhadap script ini di kedua susunan itu.
  const url = new URL('../db/person-socials.json', import.meta.url);
  const raw = readFileSync(url, 'utf-8');
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error('person-socials.json must contain an array');
  }
  return parsed as PersonSocialEntry[];
}

const entries = loadEntries();
const totalLinks = entries.reduce((sum, entry) => sum + entry.socials.length, 0);
console.log(`Applying ${totalLinks} social links for ${entries.length} persons...`);
const results = await bulkApplyPersonSocials(entries);

let ok = 0;
let skipped = 0;
let failed = 0;
for (const result of results) {
  const label = `${result.person} — ${result.platform} ${result.handle ?? ''} -> ${result.url}`;
  if (result.status === 'ok') {
    ok += 1;
    console.log(`ok        ${label}${result.verified ? ' [verified]' : ''}`);
  } else if (result.status === 'skipped') {
    skipped += 1;
    console.log(`skipped   ${label} (already exists)`);
  } else {
    failed += 1;
    console.log(
      `${result.status === 'not-found' ? 'NOT-FOUND' : 'FAILED  '} ${label}: ${result.error}`,
    );
  }
}
console.log(`Done: ${ok} applied, ${skipped} skipped, ${failed} failed.`);
if (failed > 0) {
  process.exitCode = 1;
}

// Tutup koneksi DB supaya proses keluar bersih (script sekali-pakai).
try {
  const { sqlite } = await import('../db/index.js');
  sqlite.close();
} catch {
  // Penutupan gagal bukan kegagalan apply; abaikan.
}
