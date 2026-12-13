// Pembaca file data JSON untuk script bulk-apply sekali-pakai
// (v1.8.8).
//
// Pelajaran v1.8.6: docker/api.Dockerfile TIDAK menyalin
// person-credits.json ke image (tsc tidak meng-emit JSON), jadi
// apply-person-credits crash di container dengan ENOENT mentah
// ("no such file or directory") — tanpa petunjuk apa yang hilang
// dan kenapa. Helper ini memeriksa dulu dengan existsSync dan
// melempar pesan yang menyebut NAMA FILE + kemungkinan penyebabnya
// (lupa COPY di Dockerfile / file belum ter-commit), bukan ENOENT
// mentah. Dipakai semua script apply yang membaca src/db/*.json.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Baca + parse file JSON data. `url` biasanya
 * `new URL('../db/<nama>.json', import.meta.url)` dari script
 * pemanggil — berfungsi baik dari src (tsx) maupun dist (node).
 * Melempar Error yang ramah bila file tidak ada atau isinya bukan
 * JSON yang valid.
 */
export function loadJsonData<T>(url: URL, label: string): T {
  const path = fileURLToPath(url);
  if (!existsSync(path)) {
    throw new Error(
      `${label} tidak ditemukan di ${path} — file data belum tersalin ke image/container ` +
        `(cek COPY src/db/*.json di docker/api.Dockerfile) atau belum ter-commit di repo.`,
    );
  }
  let raw: string;
  try {
    raw = readFileSync(url, 'utf-8');
  } catch (error) {
    throw new Error(
      `${label} tidak bisa dibaca di ${path}: ${error instanceof Error ? error.message : 'gagal baca file'}`,
    );
  }
  try {
    return JSON.parse(raw) as T;
  } catch (error) {
    throw new Error(
      `${label} bukan JSON yang valid di ${path}: ${error instanceof Error ? error.message : 'gagal parse'}`,
    );
  }
}
