// Isi filmografi EKSTERNAL 5 pemeran Pursuit of Jade + Zhang
// Ruonan dari data riset terverifikasi — sekali-pakai tapi
// idempoten (v1.8.6). Pola yang sama seperti apply-work-additions.
//
// Membaca apps/api/src/db/person-credits.json (filmografi lengkap
// 5 pemeran Pursuit of Jade + Zhang Ruonan dari Wikipedia + TMDB/
// MDL), lalu menulis kredit 'manual' ke person_credits yang belum
// ada — plus mengunduh posternya ke storage dan memperkaya kredit
// lama yang poster/ratingnya masih kosong.
//
// Dijalankan di homelab SETELAH deploy v1.8.6 (butuh migrasi
// 0026), di dalam container API:
//   docker compose exec api node apps/api/dist/scripts/apply-person-credits.js
// Cek dulu tanpa menulis:
//   docker compose exec api node apps/api/dist/scripts/apply-person-credits.js --dry-run
// Di VM/dev, dari repo root:
//   pnpm --filter @pfl/api exec tsx src/scripts/apply-person-credits.ts --dry-run
//
// Keluar 0 bila semua applied/skipped; 1 bila ada not-found atau
// gagal (ringkasan tetap dicetak) — pola exit code
// apply-work-additions.
import { logActivity } from '../lib/activity.js';
import { loadJsonData } from '../lib/json-data.js';
import {
  applyPersonCredits,
  summarizePersonCreditResults,
  type PersonCreditsData,
} from '../lib/person-credits.js';

const dryRun = process.argv.includes('--dry-run');

function loadData(): PersonCreditsData {
  const url = new URL('../db/person-credits.json', import.meta.url);
  const parsed: unknown = loadJsonData<unknown>(url, 'person-credits.json');
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('person-credits.json must contain an object');
  }
  return parsed as PersonCreditsData;
}

const data = loadData();
const total = (data.persons ?? []).reduce((sum, person) => sum + (person.credits?.length ?? 0), 0);
console.log(
  `Applying person credits (${total} entries, ${(data.persons ?? []).length} persons${dryRun ? ', DRY-RUN — tidak menulis' : ''})...`,
);
const results = await applyPersonCredits(data, { dryRun });

for (const result of results) {
  const label = `[${result.kind}] ${result.name}`;
  // Rekonsiliasi per orang (v1.8.8): diharapkan vs cocok vs dilewati
  // + jalur pencocokan — supaya langsung kelihatan bila ada kredit
  // riset yang tidak masuk filmografi.
  const reconciliation = `diharapkan ${result.expected}, cocok ${result.matched}, dilewati ${result.skipped}${result.matchPath ? ` (via ${result.matchPath})` : ''}`;
  if (result.status === 'ok') {
    const parts = [`${result.filled.length} kredit: ${result.filled.join(', ')}`];
    if (result.enriched.length > 0) parts.push(`diperkaya: ${result.enriched.join(', ')}`);
    console.log(`ok        ${label} — ${parts.join('; ')} — ${reconciliation}`);
  } else if (result.status === 'skipped') {
    console.log(
      `skipped   ${label} — ${reconciliation}${result.error ? ` (${result.error})` : ''}`,
    );
  } else {
    console.log(
      `${result.status === 'not-found' ? 'NOT-FOUND' : 'FAILED   '} ${label}: ${result.error} — ${reconciliation}`,
    );
  }
  for (const warning of result.warnings) {
    console.log(`warning   ${label}: ${warning}`);
  }
}

const summary = summarizePersonCreditResults(results);
console.log(
  `Done: ${summary.applied} applied, ${summary.skipped} skipped, ` +
    `${summary.notFound} not-found, ${summary.failed} failed — ` +
    `rekonsiliasi: diharapkan ${summary.expected}, cocok ${summary.matched}, dilewati ${summary.skippedCredits}.`,
);
if (!dryRun) {
  await logActivity('person_credits_apply', 'persons', null, { ...summary, total });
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
