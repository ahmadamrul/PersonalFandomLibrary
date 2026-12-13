// Bulk apply portrait karakter — sekali-pakai (v1.7.3, ditambah
// v1.8.6: 5 karakter Pursuit of Jade).
//
// Membaca apps/api/src/db/character-portraits.json (28 entri: 23 art
// resmi yang user setujui 10 Des 2026 + 5 stills resmi Pursuit of
// Jade — Fan Changyu, Xie Zheng, Yu Qianqian, Qi Min, Fan Changning),
// mencocokkan karakter by nama persis, mengunduh tiap portrait ke
// dengan endpoint, lalu set characters.portraitPath. Idempotent: boleh
// dijalankan ulang — yang portrait-nya sudah terisi dilewati.
//
// Dijalankan di homelab SETELAH deploy v1.7.3, di dalam container API
// (punya akses langsung ke DB + storage bind-mount):
//   docker compose exec api node apps/api/dist/scripts/apply-character-portraits.js
// Di VM/dev, dari repo root: pnpm --filter @pfl/api exec tsx src/scripts/apply-character-portraits.ts
// (butuh DATABASE_PATH/STORAGE_ROOT mengarah ke data yang benar).
//
// Keluar 0 bila semua entri ok/skipped; 1 bila ada yang not-found atau
// gagal unduh (ringkasan tetap dicetak, jadi yang gagal bisa diulang
// setelah diperbaiki tanpa mengulang yang sudah berhasil).

import { readFileSync } from 'node:fs';
import { bulkApplyPortraits, type CharacterPortraitEntry } from '../lib/character-portraits.js';
import { downloadPortraitToStorage } from '../lib/storage.js';

function loadEntries(): CharacterPortraitEntry[] {
  // Berfungsi baik dari src (tsx) maupun dist (node): file data duduk
  // di ../db/ relatif terhadap script ini di kedua susunan itu.
  const url = new URL('../db/character-portraits.json', import.meta.url);
  const raw = readFileSync(url, 'utf-8');
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error('character-portraits.json must contain an array');
  }
  return parsed as CharacterPortraitEntry[];
}

const entries = loadEntries();
console.log(`Applying ${entries.length} character portraits...`);
const results = await bulkApplyPortraits(entries, downloadPortraitToStorage);

let ok = 0;
let skipped = 0;
let failed = 0;
for (const result of results) {
  if (result.status === 'ok') {
    ok += 1;
    console.log(`ok      ${result.character} -> ${result.portraitPath}`);
  } else if (result.status === 'skipped') {
    skipped += 1;
    console.log(`skipped ${result.character} (already has a portrait)`);
  } else {
    failed += 1;
    console.log(`FAILED  ${result.character} [${result.status}]: ${result.error}`);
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
