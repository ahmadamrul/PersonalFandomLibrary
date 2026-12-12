// Klasifikasi manga/manhwa/manhua/webtoon (v1.8.1) — bulk-apply
// sekali-pakai tapi idempoten, pola yang sama seperti
// lib/detail-backfill.ts. Sejak v1.8.3 ada tipe keempat, 'webtoon':
// komik web berbahasa Inggris/global tanpa asal JP/KR/CN yang
// terverifikasi (WEBTOON Canvas self-published) — bukan dipaksa jadi
// manga/manhwa/manhua. File ini juga mengisi origin_country komik/
// novel (v1.8.3) karena filter negara tidak jalan: origin_country
// kosong untuk semua komik/novel padahal drama sudah terisi.
//
// Akar masalahnya: karya komik dari Arsip/create-from-link dulu selalu
// disimpan media_type='manga' apa pun asalnya. Script
// apply-comic-classification memperbaiki data lama dari dua sumber
// bukti, tanpa menebak:
//   (a) data riset terverifikasi di db/comic-classification.json,
//       dicocokkan per judul ternormalisasi persis (exact normalized
//       match; ambigu -> skip + lapor). Sejak v1.8.2, entri riset
//       boleh juga novel/light_novel: karya yang selama ini
//       dilabeli manga padahal bentuknya novel dikoreksi ke
//       novel/light_novel (hanya bila karya sekarang komik);
//   (b) bukti runtime dari link yang sudah tersimpan: watchlist
//       (source + externalId) dan external_references entityType
//       'works' DAN 'work' (data lama tidak konsisten soal itu),
//       di-parse parseSourceUrl lalu snapshot-nya dibaca
//       (mediaTypeHint + mediaTypeEvidence dari lib/sources.ts).
//       Shinigami tidak perlu fetch — katalognya manhwa.
// Konsensus: semua bukti komik harus sepakat. Konflik -> skip + lapor,
// tidak pernah memilih salah satu diam-diam. Link tak dikenal
// (ToonVerse dll) -> daftar manual/belum terklasifikasi.
// Karya yang sudah manhwa/manhua/webtoon tidak ditimpa — hanya
// dilaporkan bila bukti runtime bertentangan. Karya non-komik tidak
// disentuh.
// Karya media_type kosong/tidak valid dilaporkan (mandatory) dan
// TIDAK diubah diam-diam — itu keputusan manual user.
// --dry-run tidak menulis apa pun (termasuk activity log).
// Setiap perubahan nyata dicatat activity log per karya.

import { eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.js';
import { externalReferences, watchlist, wikiPages, works, type Work } from '../db/schema.js';
import { logEntityChange } from './activity.js';
import {
  isComicMediaType,
  isMediaTypeValue,
  mediaTypeLabel,
  type ComicMediaType,
  type MediaTypeValue,
} from './media-types.js';
import { originCountryFromName } from './origin-countries.js';

/**
 * Media type yang boleh dipakai entri riset JSON: tipe komik
 * (manga/manhwa/manhua/webtoon), ditambah novel/light_novel untuk
 * karya yang selama ini dilabeli manga padahal bentuknya novel.
 * Tipe lain (anime/drama/dll) bukan urusan script klasifikasi komik
 * — ditolak sebagai failed.
 */
export const RESEARCH_MEDIA_TYPES = [
  'manga',
  'manhwa',
  'manhua',
  'webtoon',
  'novel',
  'light_novel',
] as const;

export function isResearchMediaType(value: unknown): value is MediaTypeValue {
  return typeof value === 'string' && (RESEARCH_MEDIA_TYPES as readonly string[]).includes(value);
}
import { normalizeTitle, parseSourceUrl } from './resolve.js';
import { fetchSourceSnapshot, type UpdateSource } from './sources.js';

type FetchImpl = typeof globalThis.fetch;

// ---------------------------------------------------------------------------
// Bukti dari link/sumber — dipakai script bulk, apply Arsip, dan test.
// ---------------------------------------------------------------------------

export interface ComicEvidence {
  source: string;
  /** URL asal bukti, bila bukti datang dari link. */
  url?: string;
  mediaType: ComicMediaType;
  evidence: string;
}

export interface ComicClassification {
  /** Konsensus, atau null bila tidak ada bukti / bukti konflik. */
  mediaType: ComicMediaType | null;
  evidence: ComicEvidence[];
  /** True bila bukti komik saling bertentangan. */
  conflict: boolean;
  /** Link yang tidak dikenali parseSourceUrl (ToonVerse dll). */
  unknownLinks: string[];
  /** Kegagalan fetch per sumber (bukan konflik, bukan tebakan). */
  failures: string[];
}

interface SourceRef {
  source: UpdateSource;
  externalId: string;
  url?: string;
  /** /anime/ atau /people/ — bukan bukti komik, jangan di-fetch. */
  nonComicKind?: boolean;
}

async function classifySourceRefs(
  refs: SourceRef[],
  unknownLinks: string[],
  fetchImpl: FetchImpl,
): Promise<ComicClassification> {
  const evidence: ComicEvidence[] = [];
  const failures: string[] = [];
  const seen = new Set<string>();
  for (const ref of refs) {
    const key = `${ref.source}:${ref.externalId.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (ref.nonComicKind === true || ref.source === 'mydramalist') {
      // Link anime/orang/drama bukan bukti asal komik.
      if (ref.url !== undefined) unknownLinks.push(ref.url);
      continue;
    }
    if (ref.source === 'shinigami') {
      // Tanpa fetch: katalog Shinigami manhwa (keputusan v1.8.1).
      evidence.push({
        source: 'shinigami',
        ...(ref.url !== undefined ? { url: ref.url } : {}),
        mediaType: 'manhwa',
        evidence: 'Shinigami (katalog manhwa, tanpa fetch)',
      });
      continue;
    }
    try {
      const snapshot = await fetchSourceSnapshot(ref.source, ref.externalId, 'manga', fetchImpl);
      if (isComicMediaType(snapshot.mediaTypeHint)) {
        evidence.push({
          source: ref.source,
          ...(ref.url !== undefined ? { url: ref.url } : {}),
          mediaType: snapshot.mediaTypeHint,
          evidence:
            snapshot.mediaTypeEvidence ?? `${ref.source} mediaTypeHint=${snapshot.mediaTypeHint}`,
        });
      } else if (snapshot.mediaTypeHint !== undefined) {
        // Mis. Jikan type Novel: karya ini mungkin bukan komik sama
        // sekali — bukan bukti manga/manhwa/manhua, catat sebagai
        // kegagalan klasifikasi supaya masuk daftar manual.
        failures.push(
          `${ref.source}: tipe sumber '${snapshot.mediaTypeHint}' (${snapshot.mediaTypeEvidence ?? 'tanpa evidence'}) bukan komik`,
        );
      } else {
        failures.push(`${ref.source}: sumber tidak melaporkan asal komik`);
      }
    } catch (err) {
      failures.push(`${ref.source}: ${err instanceof Error ? err.message : 'fetch gagal'}`);
    }
  }
  const distinct = [...new Set(evidence.map((item) => item.mediaType))];
  return {
    mediaType: distinct.length === 1 ? (distinct[0] as ComicMediaType) : null,
    evidence,
    conflict: distinct.length > 1,
    unknownLinks,
    failures,
  };
}

/**
 * Klasifikasi dari daftar URL baca. Link tak dikenal dikumpulkan di
 * unknownLinks (daftar manual), fetch gagal di failures — fungsi ini
 * tidak pernah throw hanya karena satu sumber gagal.
 */
export async function classifyComicFromLinks(
  urls: string[],
  fetchImpl: FetchImpl = globalThis.fetch,
): Promise<ComicClassification> {
  const refs: SourceRef[] = [];
  const unknownLinks: string[] = [];
  for (const url of urls) {
    const parsed = parseSourceUrl(url);
    if (parsed === null) {
      unknownLinks.push(url);
      continue;
    }
    refs.push({
      source: parsed.source,
      externalId: parsed.externalId,
      url,
      nonComicKind: parsed.kind === 'anime' || parsed.kind === 'person',
    });
  }
  return classifySourceRefs(refs, unknownLinks, fetchImpl);
}

/** Klasifikasi dari baris watchlist (source + externalId tersimpan). */
export async function classifyComicFromWatchlist(
  rows: { source: string; externalId: string; sourceUrl?: string | null }[],
  fetchImpl: FetchImpl = globalThis.fetch,
): Promise<ComicClassification> {
  const refs: SourceRef[] = [];
  const unknownLinks: string[] = [];
  const known: readonly string[] = [
    'mangadex',
    'jikan',
    'anilist',
    'shinigami',
    'komiku',
    'mydramalist',
  ];
  for (const row of rows) {
    if (!known.includes(row.source)) {
      unknownLinks.push(row.sourceUrl ?? `${row.source}:${row.externalId}`);
      continue;
    }
    refs.push({
      source: row.source as UpdateSource,
      externalId: row.externalId,
      ...(row.sourceUrl !== null && row.sourceUrl !== undefined ? { url: row.sourceUrl } : {}),
    });
  }
  return classifySourceRefs(refs, unknownLinks, fetchImpl);
}

function mergeClassifications(parts: ComicClassification[]): ComicClassification {
  const evidence = parts.flatMap((part) => part.evidence);
  const distinct = [...new Set(evidence.map((item) => item.mediaType))];
  return {
    mediaType: distinct.length === 1 ? (distinct[0] as ComicMediaType) : null,
    evidence,
    conflict: distinct.length > 1,
    unknownLinks: parts.flatMap((part) => part.unknownLinks),
    failures: parts.flatMap((part) => part.failures),
  };
}

function describeEvidence(evidence: ComicEvidence[]): string {
  return evidence.map((item) => `${item.mediaType} (${item.evidence})`).join('; ');
}

// ---------------------------------------------------------------------------
// Bulk apply — data riset JSON + bukti runtime + laporan invalid.
// ---------------------------------------------------------------------------

export interface ComicClassificationEntry {
  title: string;
  mediaType: string;
  originCountry?: string;
  evidence?: string;
  source?: string;
}

export interface ComicClassificationData {
  classified?: ComicClassificationEntry[];
  unclassified?: { title: string; reason?: string }[];
}

export type ComicResultStatus =
  | 'applied'
  | 'skipped'
  | 'not-found'
  | 'ambiguous'
  | 'conflict'
  | 'unclassified'
  | 'invalid'
  | 'failed';

export interface ComicResult {
  /** 'json' = data riset, 'runtime' = bukti link/watchlist, 'invalid' = laporan media_type. */
  kind: 'json' | 'runtime' | 'invalid';
  title: string;
  workId: string | null;
  status: ComicResultStatus;
  /** media_type sebelum -> sesudah, bila berubah/akan berubah. */
  from: string | null;
  to: string | null;
  detail: string | null;
}

export interface ComicClassificationSummary {
  applied: number;
  skipped: number;
  notFound: number;
  ambiguous: number;
  conflict: number;
  unclassified: number;
  invalid: number;
  failed: number;
}

export function summarizeComicResults(results: ComicResult[]): ComicClassificationSummary {
  const summary: ComicClassificationSummary = {
    applied: 0,
    skipped: 0,
    notFound: 0,
    ambiguous: 0,
    conflict: 0,
    unclassified: 0,
    invalid: 0,
    failed: 0,
  };
  for (const result of results) {
    if (result.status === 'applied') summary.applied += 1;
    else if (result.status === 'skipped') summary.skipped += 1;
    else if (result.status === 'not-found') summary.notFound += 1;
    else if (result.status === 'ambiguous') summary.ambiguous += 1;
    else if (result.status === 'conflict') summary.conflict += 1;
    else if (result.status === 'unclassified') summary.unclassified += 1;
    else if (result.status === 'invalid') summary.invalid += 1;
    else summary.failed += 1;
  }
  return summary;
}

export interface BulkApplyComicOptions {
  dryRun?: boolean;
  fetchImpl?: FetchImpl;
  /** Matikan bukti runtime (test JSON saja). Default: jalan. */
  runtime?: boolean;
}

async function applyMediaTypeChange(
  work: Work,
  to: MediaTypeValue,
  _detail: string,
  dryRun: boolean,
): Promise<void> {
  if (dryRun) return;
  await db.update(works).set({ mediaType: to, updatedAt: Date.now() }).where(eq(works.id, work.id));
  await logEntityChange({
    action: 'update',
    entityType: 'work',
    entityId: work.id,
    title: work.title,
    actor: 'Klasifikasi Komik',
    before: { mediaType: work.mediaType },
    after: { mediaType: to },
  });
}

export async function bulkApplyComicClassification(
  data: ComicClassificationData,
  options: BulkApplyComicOptions = {},
): Promise<ComicResult[]> {
  const dryRun = options.dryRun === true;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const results: ComicResult[] = [];
  const allWorks = await db.select().from(works);
  const byNormalizedTitle = new Map<string, Work[]>();
  for (const work of allWorks) {
    const key = normalizeTitle(work.title);
    const list = byNormalizedTitle.get(key) ?? [];
    list.push(work);
    byNormalizedTitle.set(key, list);
  }
  // Karya yang sudah diputuskan data riset tidak dicek ulang runtime
  // di run yang sama — riset terverifikasi menang, tidak dobel lapor.
  const handledWorkIds = new Set<string>();

  // (c) media_type kosong/tidak valid — mandatory, hanya dilaporkan.
  for (const work of allWorks) {
    if (!isMediaTypeValue(work.mediaType)) {
      results.push({
        kind: 'invalid',
        title: work.title,
        workId: work.id,
        status: 'invalid',
        from: work.mediaType,
        to: null,
        detail: `media_type '${work.mediaType}' kosong/tidak valid — perbaiki manual, tidak diubah script`,
      });
    }
  }

  // (a) Data riset JSON per judul ternormalisasi persis.
  for (const entry of data.classified ?? []) {
    const base: ComicResult = {
      kind: 'json',
      title: entry.title,
      workId: null,
      status: 'failed',
      from: null,
      to: null,
      detail: null,
    };
    if (!isResearchMediaType(entry.mediaType)) {
      results.push({
        ...base,
        detail: `mediaType riset '${entry.mediaType}' bukan manga/manhwa/manhua/webtoon/novel/light_novel`,
      });
      continue;
    }
    const matches = byNormalizedTitle.get(normalizeTitle(entry.title)) ?? [];
    if (matches.length === 0) {
      results.push({ ...base, status: 'not-found', detail: 'judul tidak ketemu di library' });
      continue;
    }
    if (matches.length > 1) {
      results.push({
        ...base,
        status: 'ambiguous',
        detail: `${matches.length} karya berjudul ternormalisasi sama — skip, putuskan manual`,
      });
      continue;
    }
    const work = matches[0] as Work;
    handledWorkIds.add(work.id);
    const evidenceText = entry.evidence ?? entry.source ?? 'data riset';
    if (work.mediaType === entry.mediaType) {
      results.push({
        ...base,
        workId: work.id,
        status: 'skipped',
        from: work.mediaType,
        to: entry.mediaType,
        detail: `sudah ${entry.mediaType} (${evidenceText})`,
      });
      continue;
    }
    if (!isComicMediaType(work.mediaType)) {
      results.push({
        ...base,
        workId: work.id,
        status: 'skipped',
        from: work.mediaType,
        detail: `karya sekarang '${work.mediaType}' (non-komik/invalid) — tidak disentuh; riset: ${entry.mediaType}`,
      });
      continue;
    }
    const from = work.mediaType;
    await applyMediaTypeChange(work, entry.mediaType, evidenceText, dryRun);
    work.mediaType = entry.mediaType;
    results.push({
      ...base,
      workId: work.id,
      status: 'applied',
      from,
      to: entry.mediaType,
      detail: `${dryRun ? '[dry-run] akan diubah: ' : ''}${evidenceText}`,
    });
  }

  // Entri riset yang memang belum terklasifikasi — daftar manual.
  for (const entry of data.unclassified ?? []) {
    results.push({
      kind: 'json',
      title: entry.title,
      workId: null,
      status: 'unclassified',
      from: null,
      to: null,
      detail: entry.reason ?? 'belum terklasifikasi di data riset',
    });
  }

  // (b) Bukti runtime dari watchlist + external references.
  if (options.runtime !== false) {
    const comicWorks = allWorks.filter(
      (work) => isComicMediaType(work.mediaType) && !handledWorkIds.has(work.id),
    );
    if (comicWorks.length > 0) {
      const workIds = comicWorks.map((work) => work.id);
      const [watchRows, refRows] = await Promise.all([
        db.select().from(watchlist).where(inArray(watchlist.workId, workIds)),
        db
          .select()
          .from(externalReferences)
          .where(inArray(externalReferences.entityType, ['works', 'work'])),
      ]);
      const watchByWork = new Map<string, typeof watchRows>();
      for (const row of watchRows) {
        const list = watchByWork.get(row.workId) ?? [];
        list.push(row);
        watchByWork.set(row.workId, list);
      }
      const refsByWork = new Map<string, typeof refRows>();
      for (const row of refRows) {
        if (!workIds.includes(row.entityId)) continue;
        const list = refsByWork.get(row.entityId) ?? [];
        list.push(row);
        refsByWork.set(row.entityId, list);
      }

      for (const work of comicWorks) {
        const base: ComicResult = {
          kind: 'runtime',
          title: work.title,
          workId: work.id,
          status: 'skipped',
          from: work.mediaType,
          to: null,
          detail: null,
        };
        const watch = watchByWork.get(work.id) ?? [];
        const refs = refsByWork.get(work.id) ?? [];
        if (watch.length === 0 && refs.length === 0) {
          if (work.mediaType === 'manga') {
            results.push({
              ...base,
              status: 'unclassified',
              detail: 'tidak ada watchlist/link sumber untuk membuktikan asal — cek manual',
            });
          }
          // Sudah manhwa/manhua/webtoon tanpa bukti: diam (tidak ditimpa).
          continue;
        }
        const classification = mergeClassifications([
          await classifyComicFromWatchlist(watch, fetchImpl),
          await classifyComicFromLinks(
            refs.map((row) => row.url),
            fetchImpl,
          ),
        ]);
        if (classification.conflict) {
          results.push({
            ...base,
            status: 'conflict',
            detail: `bukti bertentangan, tidak diubah: ${describeEvidence(classification.evidence)}`,
          });
          continue;
        }
        if (classification.mediaType === null) {
          if (work.mediaType === 'manga') {
            const reasons = [
              ...classification.unknownLinks.map((url) => `link tak dikenal (manual): ${url}`),
              ...classification.failures,
            ];
            results.push({
              ...base,
              status: 'unclassified',
              detail:
                reasons.length > 0
                  ? reasons.join('; ')
                  : 'tidak ada bukti asal komik dari link/watchlist',
            });
          }
          continue;
        }
        if (classification.mediaType === work.mediaType) {
          results.push({
            ...base,
            to: classification.mediaType,
            detail: `terkonfirmasi ${work.mediaType}: ${describeEvidence(classification.evidence)}`,
          });
          continue;
        }
        if (work.mediaType !== 'manga') {
          // Sudah manhwa/manhua/webtoon: tidak ditimpa, hanya lapor konflik
          // dengan label yang sekarang.
          results.push({
            ...base,
            status: 'conflict',
            to: classification.mediaType,
            detail: `sekarang ${work.mediaType}, bukti runtime ${classification.mediaType} — tidak ditimpa: ${describeEvidence(classification.evidence)}`,
          });
          continue;
        }
        await applyMediaTypeChange(
          work,
          classification.mediaType,
          describeEvidence(classification.evidence),
          dryRun,
        );
        results.push({
          ...base,
          status: 'applied',
          to: classification.mediaType,
          detail: `${dryRun ? '[dry-run] akan diubah: ' : ''}${describeEvidence(classification.evidence)}`,
        });
        work.mediaType = classification.mediaType;
      }
    }
  }

  return results;
}

// ---------------------------------------------------------------------------
// Bulk-fix Title Case label "Tipe: <slug>" di wiki (v1.8.1).
// Hanya pola yang dikenal: "Tipe: manhwa" / "**Tipe:** manhwa" /
// "**Tipe**: manhwa" dengan slug media yang valid dan huruf kecil.
// Isi lain tidak disentuh. Idempoten: run kedua 0 halaman berubah.
// ---------------------------------------------------------------------------

export interface WikiTitleCaseResult {
  pagesChanged: number;
  replacements: number;
  changedTitles: string[];
}

const WIKI_TIPE_PATTERN =
  /(\*\*Tipe:\*\*|\*\*Tipe\*\*:|Tipe:)(\s*)(novel|light_novel|manga|manhwa|manhua|webtoon|anime|movie|series|drama|game|other)\b/g;

export function fixWikiTipeLabels(content: string): { content: string; replacements: number } {
  let replacements = 0;
  const next = content.replace(
    WIKI_TIPE_PATTERN,
    (_match, prefix: string, _space: string, slug: string) => {
      replacements += 1;
      return `${prefix} ${mediaTypeLabel(slug)}`;
    },
  );
  return { content: next, replacements };
}

export async function bulkFixWikiMediaTypeLabels(
  options: { dryRun?: boolean } = {},
): Promise<WikiTitleCaseResult> {
  const dryRun = options.dryRun === true;
  const pages = await db.select().from(wikiPages);
  let pagesChanged = 0;
  let replacements = 0;
  const changedTitles: string[] = [];
  for (const page of pages) {
    const fixed = fixWikiTipeLabels(page.contentMarkdown);
    if (fixed.replacements === 0 || fixed.content === page.contentMarkdown) continue;
    pagesChanged += 1;
    replacements += fixed.replacements;
    changedTitles.push(page.title);
    if (!dryRun) {
      await db
        .update(wikiPages)
        .set({ contentMarkdown: fixed.content, updatedAt: Date.now() })
        .where(eq(wikiPages.id, page.id));
      await logEntityChange({
        action: 'update',
        entityType: 'wiki',
        entityId: page.id,
        title: page.title,
        actor: 'Klasifikasi Komik',
        before: { contentMarkdown: page.contentMarkdown },
        after: { contentMarkdown: fixed.content },
      });
    }
  }
  return { pagesChanged, replacements, changedTitles };
}

// ---------------------------------------------------------------------------
// Negara asal drama seed China (v1.8.1) — dijalankan script yang sama.
// Hanya mengisi origin_country yang masih kosong untuk 8 judul yang
// terverifikasi China; drama/series lain tanpa negara dilaporkan
// belum terisi, tidak ditebak. Idempoten.
// ---------------------------------------------------------------------------

export const CHINA_DRAMA_TITLES = [
  'Sunshine Through the Rain',
  'The First Frost',
  'Never Ending Summer',
  'Love For You',
  'Twelve Letters',
  'Lighter and Princess',
  'Falling Into Your Smile',
  'Eat Run Love',
] as const;

export interface DramaOriginResult {
  applied: string[];
  skipped: string[];
  notFound: string[];
  /** Drama/series lain yang origin_country-nya masih kosong. */
  unfilled: { workId: string; title: string; mediaType: string }[];
}

export async function bulkApplyDramaOriginCountries(
  options: { dryRun?: boolean } = {},
): Promise<DramaOriginResult> {
  const dryRun = options.dryRun === true;
  const allWorks = await db.select().from(works);
  const result: DramaOriginResult = { applied: [], skipped: [], notFound: [], unfilled: [] };
  for (const title of CHINA_DRAMA_TITLES) {
    const matches = allWorks.filter((work) => normalizeTitle(work.title) === normalizeTitle(title));
    if (matches.length !== 1) {
      result.notFound.push(matches.length === 0 ? title : `${title} (ambigu ${matches.length})`);
      continue;
    }
    const work = matches[0] as Work;
    if (work.originCountry !== null && work.originCountry !== '') {
      result.skipped.push(`${title} (sudah ${work.originCountry})`);
      continue;
    }
    if (!dryRun) {
      await db
        .update(works)
        .set({ originCountry: 'china', updatedAt: Date.now() })
        .where(eq(works.id, work.id));
      await logEntityChange({
        action: 'update',
        entityType: 'work',
        entityId: work.id,
        title: work.title,
        actor: 'Klasifikasi Komik',
        before: { originCountry: work.originCountry },
        after: { originCountry: 'china' },
      });
    }
    // Diubah juga di memori saat dry-run supaya pemindaian
    // "unfilled" di bawah memantulkan hasil yang akan terjadi.
    work.originCountry = 'china';
    result.applied.push(title);
  }
  for (const work of allWorks) {
    if (
      (work.mediaType === 'drama' || work.mediaType === 'series') &&
      (work.originCountry === null || work.originCountry === '')
    ) {
      result.unfilled.push({
        workId: work.id,
        title: work.title,
        mediaType: work.mediaType,
      });
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Negara asal komik/novel (v1.8.3) — filter negara tidak jalan karena
// origin_country kosong untuk semua komik/novel (drama sudah terisi
// lewat bulkApplyDramaOriginCountries). Diisi HANYA bila masih kosong,
// dari dua sumber dengan prioritas:
//   1. entri riset JSON yang punya originCountry (terverifikasi);
//   2. tipe media saat ini untuk manga/manhwa/manhua (tipe = asal:
//      manga->Jepang, manhwa->Korea Selatan, manhua->China) —
//      dicatat "dari label saat ini", bukan dari riset.
// Novel/light_novel tanpa entri riset TIDAK ditebak (asal bahasa
// tidak bisa diturunkan dari tipe) -> daftar unfilled. Webtoon
// sengaja dibiarkan kosong: tidak ada negara asal (global Inggris).
// Idempoten: run kedua 0 applied. Jalankan SETELAH
// bulkApplyComicClassification supaya tipe sudah terkoreksi dulu.
// Batasan: bila media_type dikoreksi belakangan, origin_country
// yang sudah terisi tidak ikut berubah (hanya yang kosong diisi) —
// cek manual bila label berubah.
// ---------------------------------------------------------------------------

/** Negara yang tersirat dari tipe komik (slug DB). */
export const COMIC_TYPE_COUNTRY: Record<string, string> = {
  manga: 'japan',
  manhwa: 'south_korea',
  manhua: 'china',
};

export interface ComicOriginResult {
  applied: string[];
  skipped: string[];
  /** Komik/novel yang memang tanpa negara (webtoon). */
  noCountry: string[];
  /** Novel/light_novel yang origin_country-nya masih kosong. */
  unfilled: { workId: string; title: string; mediaType: string }[];
}

export async function bulkApplyComicOriginCountries(
  data: ComicClassificationData,
  options: {
    dryRun?: boolean;
    /**
     * Tipe media pasca-klasifikasi per workId (dari hasil
     * bulkApplyComicClassification di run yang sama). Dipakai supaya
     * dry-run memantulkan hasil sebenarnya: tanpa ini, karya yang
     * baru dikoreksi tipenya (mis. Restart manga -> webtoon) masih
     * terbaca dengan tipe lamanya karena DB belum ditulis.
     */
    typeOverrides?: ReadonlyMap<string, string>;
  } = {},
): Promise<ComicOriginResult> {
  const dryRun = options.dryRun === true;
  const allWorks = await db.select().from(works);
  const result: ComicOriginResult = { applied: [], skipped: [], noCountry: [], unfilled: [] };
  // Entri riset -> slug negara (hanya yang originCountry-nya bisa dipetakan).
  const researchCountry = new Map<string, string>();
  for (const entry of data.classified ?? []) {
    const slug = originCountryFromName(entry.originCountry);
    if (slug !== null) researchCountry.set(normalizeTitle(entry.title), slug);
  }
  const comicWorks = allWorks.filter(
    (work) =>
      isComicMediaType(work.mediaType) ||
      work.mediaType === 'novel' ||
      work.mediaType === 'light_novel',
  );
  // Terapkan tipe pasca-klasifikasi di memori (dry-run: DB belum berubah).
  for (const work of comicWorks) {
    const override = options.typeOverrides?.get(work.id);
    if (override !== undefined) work.mediaType = override;
  }
  for (const work of comicWorks) {
    if (work.originCountry !== null && work.originCountry !== '') {
      result.skipped.push(`${work.title} (sudah ${work.originCountry})`);
      continue;
    }
    if (work.mediaType === 'webtoon') {
      result.noCountry.push(`${work.title} (webtoon — tanpa negara asal)`);
      continue;
    }
    const fromResearch = researchCountry.get(normalizeTitle(work.title));
    const slug = fromResearch ?? COMIC_TYPE_COUNTRY[work.mediaType] ?? null;
    if (slug === null) {
      result.unfilled.push({ workId: work.id, title: work.title, mediaType: work.mediaType });
      continue;
    }
    if (!dryRun) {
      await db
        .update(works)
        .set({ originCountry: slug, updatedAt: Date.now() })
        .where(eq(works.id, work.id));
      await logEntityChange({
        action: 'update',
        entityType: 'work',
        entityId: work.id,
        title: work.title,
        actor: 'Klasifikasi Komik',
        before: { originCountry: work.originCountry },
        after: { originCountry: slug },
      });
    }
    // Diubah juga di memori saat dry-run (konsisten dengan fungsi drama).
    work.originCountry = slug;
    result.applied.push(
      `${work.title} (${slug}${fromResearch !== undefined ? ', dari riset' : ', dari label saat ini'})`,
    );
  }
  return result;
}
