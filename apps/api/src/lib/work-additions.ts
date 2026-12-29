// Tambah karya BARU (+ pemeran, karakter, cast, relasi, catatan,
// progress, rating eksternal, link) — sekali-pakai tapi idempoten
// (v1.8.4).
//
// Beda dengan detail-backfill (v1.7.8) yang HANYA mengisi field
// kosong di baris yang sudah ada: file ini MEMBUAT baris baru bila
// belum ada. Dipakai script apply-work-additions (di homelab setelah
// deploy) — pola yang sama seperti apply-detail-backfill dan
// apply-comic-classification: data riset terverifikasi di
// apps/api/src/db/work-additions.json, ada --dry-run, ada activity
// log, keluar 1 bila ada yang not-found/gagal.
//
// Aturan aman:
// - Karya dicocokkan by judul ternormalisasi (persis seperti
//   detail-backfill); bila sudah ada, karya tidak dibuat ulang —
//   seksi lain tetap jalan (cast/karakter/relasi dicek sendiri).
// - Orang dicocokkan by mdlId dulu (bila diisi), lalu by varian nama
//   (personNameVariants — nama panggung/nama asli/kurung, sama seperti
//   detail-backfill v1.7.9); lebih dari satu cocok = ambigu,
//   dilaporkan not-found, tidak ditebak. Orang yang sudah ada TIDAK
//   dibuat duplikat; field kosongnya diisi, yang terisi tidak ditimpa.
//   Ini yang melindungi Tian Xiwei: ia sudah ada di DB live homelab
//   (cast + IG terverifikasi), jadi script memakai baris itu.
// - Karakter dicocokkan by nama + karya (pola detail-backfill);
//   bila belum ada dibuat + appearance; bila sudah ada, field kosong
//   diisi dan appearance dipastikan ada.
// - Cast unik (karya, orang, nama karakter); relasi dicek dua arah;
//   catatan unik per judul; progress satu baris per karya; rating
//   eksternal unik (karya, sumber, url); link unik per url — semua
//   dilewati bila sudah ada, jadi script boleh dijalankan 2x.
// - Genre/tag yang belum ada dibuat dari namanya (slug seperti seed);
//   yang sudah ada dipakai.
// - Dry-run tidak menulis apa pun: baris yang akan dibuat dicatat
//   di peta virtual supaya seksi berikutnya tetap bisa merujuknya
//   (mis. karakter merujuk karya yang baru akan dibuat).

import { randomUUID } from 'node:crypto';
import { and, eq, or } from 'drizzle-orm';
import { db } from '../db/index.js';
import {
  characterAppearances,
  characterRelationships,
  characters,
  externalReferences,
  genres,
  notes,
  persons,
  readingProgress,
  tags,
  workCast,
  workExternalRatings,
  workGenres,
  workTags,
  works,
  type NewCharacter,
  type NewCharacterAppearance,
  type NewCharacterRelationship,
  type NewExternalReference,
  type NewNote,
  type NewPerson,
  type NewReadingProgress,
  type NewWork,
  type NewWorkCast,
  type NewWorkExternalRating,
} from '../db/schema.js';
import { normalizePersonName, personNameVariants } from './person-socials.js';
import { isRelationshipLabel, typeForLabel } from './relationships.js';
import { isOriginCountry } from './origin-countries.js';
import { isMediaTypeValue } from './media-types.js';
import { getIncompleteReport, markWorkCompleted, syncProgressStatusFromWork } from './work-status.js';

export interface WorkAdditionEntry {
  title: string;
  originalTitle?: string | null;
  altTitles?: string[];
  description: string;
  mediaType: string;
  originCountry?: string | null;
  status: string;
  releaseYear?: number | null;
  author?: string;
  artist?: string;
  studio?: string;
  publisher?: string;
  rating?: number | null;
  totalChapter?: number | null;
  totalEpisode?: number | null;
  totalVolume?: number | null;
  totalSeason?: number | null;
  totalPage?: number | null;
  genres?: string[];
  tags?: string[];
  source?: string;
}

export interface WorkAdditionPersonEntry {
  person: string;
  aliases?: string[];
  mdlId?: number | null;
  tmdbId?: number | null;
  birthDate?: string | null;
  birthPlace?: string | null;
  nationality?: string | null;
  occupation?: string | null;
  biography?: string | null;
  detailImportant?: boolean;
  source?: string;
}

export interface WorkAdditionCharacterEntry {
  name: string;
  workTitle: string;
  altNames?: string[];
  gender?: string | null;
  ageText?: string | null;
  birthDateText?: string | null;
  status?: string | null;
  species?: string | null;
  occupationTitle?: string | null;
  description?: string | null;
  personality?: string | null;
  role?: string;
  detailImportant?: boolean;
  source?: string;
}

export interface WorkAdditionCastEntry {
  workTitle: string;
  person: string;
  /** mdlId/tmdbId pemeran bila ada (v1.8.7) — dipakai findPersonId
   *  supaya cast nama kembar (mis. Chen Kang, Wang Yi Zhe) cocok ke
   *  orang yang benar, bukan ke nama sama yang lain. */
  mdlId?: number | null;
  tmdbId?: number | null;
  characterName: string;
  role?: string;
  orderIndex?: number;
  source?: string;
}

export interface WorkAdditionRelationshipEntry {
  fromName: string;
  toName: string;
  workTitle: string;
  type: string;
  label: string;
  description?: string | null;
  source?: string;
}

export interface WorkAdditionNoteEntry {
  workTitle: string;
  title: string;
  bodyMarkdown: string;
  tags?: string[];
  source?: string;
}

export interface WorkAdditionProgressEntry {
  workTitle: string;
  status: string;
  currentChapter?: number | null;
  currentEpisode?: number | null;
  currentVolume?: number | null;
  currentSeason?: number | null;
  currentPage?: number | null;
  source?: string;
}

export interface WorkAdditionExternalRatingEntry {
  workTitle: string;
  source: string;
  value: number;
  scale: number;
  url: string;
  manual?: boolean;
}

export interface WorkAdditionExternalReferenceEntry {
  workTitle: string;
  label: string;
  url: string;
}

export interface WorkAdditionsData {
  works?: WorkAdditionEntry[];
  persons?: WorkAdditionPersonEntry[];
  characters?: WorkAdditionCharacterEntry[];
  cast?: WorkAdditionCastEntry[];
  relationships?: WorkAdditionRelationshipEntry[];
  notes?: WorkAdditionNoteEntry[];
  progress?: WorkAdditionProgressEntry[];
  externalRatings?: WorkAdditionExternalRatingEntry[];
  externalReferences?: WorkAdditionExternalReferenceEntry[];
}

export type WorkAdditionStatus = 'ok' | 'skipped' | 'not-found' | 'failed';

export interface WorkAdditionResult {
  kind:
    | 'work'
    | 'person'
    | 'character'
    | 'cast'
    | 'relationship'
    | 'note'
    | 'progress'
    | 'externalRating'
    | 'externalReference';
  name: string;
  status: WorkAdditionStatus;
  /** Field yang benar-benar dibuat/diisi. */
  filled: string[];
  error: string | null;
}

function isEmpty(value: string | null | undefined): boolean {
  return value === null || value === undefined || value.trim() === '';
}

function clean(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function slugifyName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug === '' ? randomUUID() : slug;
}

const CHARACTER_ROLES = new Set(['main', 'supporting', 'npc']);
const CAST_ROLES = new Set(['main', 'support', 'guest']);
const PROGRESS_STATUSES = new Set([
  'planned',
  'reading',
  'watching',
  'completed',
  'paused',
  'dropped',
  'on_hold',
]);

interface ApplyContext {
  dryRun: boolean;
  now: number;
  /** Judul ternormalisasi -> id karya (DB + virtual dry-run). */
  workIdByTitle: Map<string, string>;
  /** Varian nama ternormalisasi -> id orang (DB + virtual dry-run). */
  personIdByVariant: Map<string, string>;
  /** nama|workId -> id karakter (DB + virtual dry-run). */
  characterIdByNameWork: Map<string, string>;
  /** Kunci unik cast virtual: workId|personId|characterName. */
  virtualCastKeys: Set<string>;
  /** Kunci unik relasi virtual: fromId|toId (dua arah dicek). */
  virtualRelationshipKeys: Set<string>;
  /**
   * Karya BARU yang JSON-nya minta status 'completed' (v1.8.16,
   * P1-2): dibuat sebagai 'planned' dulu, lalu di akhir run
   * (sesudah karakter/cast/progress diterapkan) dicek gate-nya —
   * lolos -> ditandai Selesai, gagal -> tetap Rencana + hasil
   * 'failed' yang menjelaskan kekurangannya.
   */
  completedRequested: { id: string; title: string }[];
}

async function buildContext(dryRun: boolean): Promise<ApplyContext> {
  const [allWorks, allPersons, allCharacters] = await Promise.all([
    db.select({ id: works.id, title: works.title }).from(works),
    db.select({ id: persons.id, name: persons.name }).from(persons),
    db
      .select({ id: characters.id, name: characters.name, workId: characters.workId })
      .from(characters),
  ]);
  const workIdByTitle = new Map<string, string>();
  for (const work of allWorks) workIdByTitle.set(normalizePersonName(work.title), work.id);
  const personIdByVariant = new Map<string, string>();
  for (const person of allPersons) {
    for (const variant of personNameVariants(person.name)) {
      if (!personIdByVariant.has(variant)) personIdByVariant.set(variant, person.id);
    }
  }
  const characterIdByNameWork = new Map<string, string>();
  for (const character of allCharacters) {
    characterIdByNameWork.set(
      `${normalizePersonName(character.name)}|${character.workId ?? ''}`,
      character.id,
    );
  }
  return {
    dryRun,
    now: Date.now(),
    workIdByTitle,
    personIdByVariant,
    characterIdByNameWork,
    virtualCastKeys: new Set(),
    virtualRelationshipKeys: new Set(),
    completedRequested: [],
  };
}

function findPersonId(
  ctx: ApplyContext,
  allPersons: { id: string; name: string; mdlId: number | null; tmdbId: number | null }[],
  entry: WorkAdditionPersonEntry,
): { id: string } | null | 'ambiguous' {
  if (entry.mdlId !== null && entry.mdlId !== undefined) {
    const byMdl = allPersons.filter((row) => row.mdlId === entry.mdlId);
    if (byMdl.length === 1) return { id: (byMdl[0] as { id: string }).id };
    if (byMdl.length > 1) return 'ambiguous';
  }
  if (entry.tmdbId !== null && entry.tmdbId !== undefined) {
    const byTmdb = allPersons.filter((row) => row.tmdbId === entry.tmdbId);
    if (byTmdb.length === 1) return { id: (byTmdb[0] as { id: string }).id };
    if (byTmdb.length > 1) return 'ambiguous';
  }
  const wanted = new Set(
    [entry.person, ...(entry.aliases ?? [])].flatMap((n) => personNameVariants(n)),
  );
  const ids = new Set<string>();
  for (const variant of wanted) {
    const id = ctx.personIdByVariant.get(variant);
    if (id !== undefined) ids.add(id);
  }
  if (ids.size === 0) return null;
  if (ids.size > 1) return 'ambiguous';
  const onlyId = [...ids][0] as string;
  // Pengaman nama kembar (v1.8.7): entri membawa mdlId/tmdbId tapi
  // tidak ada baris dengan id itu, lalu nama cocok ke SATU baris yang
  // mdlId/tmdbId-nya terisi dan BERBEDA — itu orang lain dengan nama
  // sama (mis. aktor Chen Kang mdlId 95011 vs aktor lain bernama Chen
  // Kang; aktor Wang Yi Zhe 19296 vs aktris Wang Yizhe). Jangan
  // gabung: laporkan ambigu supaya tidak salah isi. Baris yang
  // mdlId/tmdbId-nya masih kosong tetap boleh digabung (lalu diisi).
  // Baris virtual dry-run tidak ada di allPersons — tidak bisa dicek,
  // jadi dibiarkan (tidak ada yang ditulis saat dry-run).
  const onlyRow = allPersons.find((row) => row.id === onlyId);
  if (onlyRow !== undefined) {
    if (
      entry.mdlId !== null &&
      entry.mdlId !== undefined &&
      onlyRow.mdlId !== null &&
      onlyRow.mdlId !== entry.mdlId
    ) {
      return 'ambiguous';
    }
    if (
      entry.tmdbId !== null &&
      entry.tmdbId !== undefined &&
      onlyRow.tmdbId !== null &&
      onlyRow.tmdbId !== entry.tmdbId
    ) {
      return 'ambiguous';
    }
  }
  return { id: onlyId };
}

async function ensureVocabulary(
  ctx: ApplyContext,
  names: string[],
  table: 'genres' | 'tags',
): Promise<Map<string, string>> {
  const rows =
    table === 'genres'
      ? await db.select({ id: genres.id, name: genres.name }).from(genres)
      : await db.select({ id: tags.id, name: tags.name }).from(tags);
  const idByName = new Map<string, string>(rows.map((row) => [row.name, row.id]));
  for (const name of names) {
    const trimmed = name.trim();
    if (trimmed === '' || idByName.has(trimmed)) continue;
    const id = slugifyName(trimmed);
    if (!ctx.dryRun) {
      const values =
        table === 'genres'
          ? { id, name: trimmed, createdAt: ctx.now, updatedAt: ctx.now }
          : { id, name: trimmed, createdAt: ctx.now, updatedAt: ctx.now };
      if (table === 'genres') {
        await db.insert(genres).values(values).onConflictDoNothing();
      } else {
        await db.insert(tags).values(values).onConflictDoNothing();
      }
    }
    idByName.set(trimmed, id);
  }
  return idByName;
}

async function applyWorks(
  ctx: ApplyContext,
  entries: WorkAdditionEntry[],
): Promise<WorkAdditionResult[]> {
  const results: WorkAdditionResult[] = [];
  for (const entry of entries) {
    const base: WorkAdditionResult = {
      kind: 'work',
      name: entry.title,
      status: 'failed',
      filled: [],
      error: null,
    };
    if (!isMediaTypeValue(entry.mediaType)) {
      results.push({ ...base, error: `mediaType tidak dikenal: ${entry.mediaType}` });
      continue;
    }
    if (
      entry.originCountry !== null &&
      entry.originCountry !== undefined &&
      !isOriginCountry(entry.originCountry)
    ) {
      results.push({ ...base, error: `originCountry tidak dikenal: ${entry.originCountry}` });
      continue;
    }
    if (
      entry.rating !== null &&
      entry.rating !== undefined &&
      (!Number.isInteger(entry.rating) || entry.rating < 0 || entry.rating > 100)
    ) {
      results.push({ ...base, error: `rating harus 0-100: ${entry.rating}` });
      continue;
    }
    const key = normalizePersonName(entry.title);
    const existingId = ctx.workIdByTitle.get(key);
    if (existingId !== undefined) {
      results.push({ ...base, status: 'skipped', error: 'work sudah ada — tidak dibuat ulang' });
      continue;
    }
    const genreIdByName = await ensureVocabulary(ctx, entry.genres ?? [], 'genres');
    const tagIdByName = await ensureVocabulary(ctx, entry.tags ?? [], 'tags');
    const id = randomUUID();
    // Gate Selesai (v1.8.16, P1-2): karya BARU tidak boleh lahir
    // langsung `completed` — di titik ini karya belum punya cover/
    // karakter/cast, jadi gate pasti gagal. Simpan sebagai Rencana
    // dan catat untuk sweep akhir run (lihat bulkApplyWorkAdditions):
    // di sana, sesudah semua seksi diterapkan, gate dicek pada
    // state lengkap — lolos -> Selesai, gagal -> tetap Rencana.
    const requestedCompleted = entry.status === 'completed';
    const values: NewWork = {
      id,
      title: entry.title,
      originalTitle: clean(entry.originalTitle),
      altTitles: (entry.altTitles ?? []).map((t) => t.trim()).filter((t) => t !== ''),
      description: entry.description,
      mediaType: entry.mediaType,
      originCountry: clean(entry.originCountry),
      status: requestedCompleted ? 'planned' : entry.status,
      releaseYear: entry.releaseYear ?? null,
      author: entry.author ?? '',
      artist: entry.artist ?? '',
      studio: entry.studio ?? '',
      publisher: entry.publisher ?? '',
      rating: entry.rating ?? null,
      coverPath: null,
      totalChapter: entry.totalChapter ?? null,
      totalEpisode: entry.totalEpisode ?? null,
      totalVolume: entry.totalVolume ?? null,
      totalSeason: entry.totalSeason ?? null,
      totalPage: entry.totalPage ?? null,
      latestChapter: null,
      latestEpisode: null,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    };
    if (!ctx.dryRun) {
      await db.insert(works).values(values);
      for (const genre of entry.genres ?? []) {
        const genreId = genreIdByName.get(genre.trim());
        if (genreId === undefined) continue;
        await db
          .insert(workGenres)
          .values({ id: randomUUID(), workId: id, genreId, createdAt: ctx.now })
          .onConflictDoNothing();
      }
      for (const tag of entry.tags ?? []) {
        const tagId = tagIdByName.get(tag.trim());
        if (tagId === undefined) continue;
        await db
          .insert(workTags)
          .values({ id: randomUUID(), workId: id, tagId, createdAt: ctx.now })
          .onConflictDoNothing();
      }
      // Satu sumber kebenaran status (C-BARU-1): baris progress yang
      // sudah ada ikut status karya yang baru ditulis — tanpa ini
      // works.status bisa 'completed' sementara progress tetap
      // 'planned'. (Baris progress yang belum ada dibuat belakangan
      // oleh applyProgress, yang juga menyelaraskan ke works.status.)
      await syncProgressStatusFromWork(id, values.status);
      if (requestedCompleted) ctx.completedRequested.push({ id, title: entry.title });
    }
    ctx.workIdByTitle.set(key, id);
    results.push({ ...base, status: 'ok', filled: ['created'] });
  }
  return results;
}

async function applyPersons(
  ctx: ApplyContext,
  entries: WorkAdditionPersonEntry[],
): Promise<WorkAdditionResult[]> {
  const results: WorkAdditionResult[] = [];
  const all = await db
    .select({ id: persons.id, name: persons.name, mdlId: persons.mdlId, tmdbId: persons.tmdbId })
    .from(persons);
  const fullRows = await db.select().from(persons);
  const fullById = new Map(fullRows.map((row) => [row.id, row]));
  for (const entry of entries) {
    const base: WorkAdditionResult = {
      kind: 'person',
      name: entry.person,
      status: 'failed',
      filled: [],
      error: null,
    };
    if (
      entry.birthDate !== null &&
      entry.birthDate !== undefined &&
      !/^\d{4}-\d{2}-\d{2}$/.test(entry.birthDate)
    ) {
      results.push({ ...base, error: `birthDate bukan ISO YYYY-MM-DD: ${entry.birthDate}` });
      continue;
    }
    const found = findPersonId(ctx, all, entry);
    if (found === 'ambiguous') {
      results.push({ ...base, status: 'not-found', error: 'ambiguous person name' });
      continue;
    }
    if (found === null) {
      const id = randomUUID();
      const values: NewPerson = {
        id,
        tmdbId: entry.tmdbId ?? null,
        mdlId: entry.mdlId ?? null,
        name: entry.person,
        profilePath: null,
        biography: clean(entry.biography),
        birthDate: clean(entry.birthDate),
        birthPlace: clean(entry.birthPlace),
        nationality: clean(entry.nationality),
        occupation: clean(entry.occupation),
        altNames: (entry.aliases ?? []).map((a) => a.trim()).filter((a) => a !== ''),
        detailImportant: entry.detailImportant === false ? 0 : 1,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      };
      if (!ctx.dryRun) {
        try {
          await db.insert(persons).values(values);
        } catch (err) {
          results.push({
            ...base,
            error: `gagal insert person (kemungkinan mdlId/tmdbId sudah dipakai orang lain): ${err instanceof Error ? err.message : String(err)}`,
          });
          continue;
        }
      }
      for (const variant of personNameVariants(entry.person)) {
        if (!ctx.personIdByVariant.has(variant)) ctx.personIdByVariant.set(variant, id);
      }
      for (const alias of entry.aliases ?? []) {
        for (const variant of personNameVariants(alias)) {
          if (!ctx.personIdByVariant.has(variant)) ctx.personIdByVariant.set(variant, id);
        }
      }
      results.push({ ...base, status: 'ok', filled: ['created'] });
      continue;
    }
    const row = fullById.get(found.id);
    if (row === undefined) {
      results.push({ ...base, status: 'not-found', error: 'person tidak ketemu di DB' });
      continue;
    }
    const patch: Record<string, unknown> = {};
    const fields: [string, string | null | undefined, string | null][] = [
      ['birthDate', entry.birthDate, row.birthDate],
      ['birthPlace', entry.birthPlace, row.birthPlace],
      ['nationality', entry.nationality, row.nationality],
      ['occupation', entry.occupation, row.occupation],
      ['biography', entry.biography, row.biography],
    ];
    for (const [field, value, current] of fields) {
      const next = clean(value);
      if (next !== null && isEmpty(current)) {
        patch[field] = next;
        base.filled.push(field);
      }
    }
    if (entry.mdlId !== null && entry.mdlId !== undefined && row.mdlId === null) {
      patch['mdlId'] = entry.mdlId;
      base.filled.push('mdlId');
    }
    if (entry.tmdbId !== null && entry.tmdbId !== undefined && row.tmdbId === null) {
      patch['tmdbId'] = entry.tmdbId;
      base.filled.push('tmdbId');
    }
    const aliases = (entry.aliases ?? []).map((a) => a.trim()).filter((a) => a !== '');
    if (aliases.length > 0 && (row.altNames === null || row.altNames.length === 0)) {
      patch['altNames'] = aliases;
      base.filled.push('altNames');
    }
    if (row.detailImportant !== 1) {
      patch['detailImportant'] = 1;
      base.filled.push('detailImportant');
    }
    if (Object.keys(patch).length === 0) {
      results.push({ ...base, status: 'skipped' });
      continue;
    }
    if (!ctx.dryRun) {
      patch['updatedAt'] = ctx.now;
      await db.update(persons).set(patch).where(eq(persons.id, row.id));
    }
    results.push({ ...base, status: 'ok' });
  }
  return results;
}

function findCharacterInContext(
  ctx: ApplyContext,
  name: string,
  workTitle: string,
): { id: string; workId: string | null } | null | 'ambiguous' {
  const workId = ctx.workIdByTitle.get(normalizePersonName(workTitle));
  const nameKey = normalizePersonName(name);
  if (workId !== undefined) {
    const exact = ctx.characterIdByNameWork.get(`${nameKey}|${workId}`);
    if (exact !== undefined) return { id: exact, workId };
  }
  const all: string[] = [];
  for (const [key, id] of ctx.characterIdByNameWork) {
    if (key.startsWith(`${nameKey}|`)) all.push(id);
  }
  if (all.length === 1) return { id: all[0] as string, workId: null };
  if (all.length > 1) return 'ambiguous';
  return null;
}

async function ensureAppearance(
  ctx: ApplyContext,
  characterId: string,
  workId: string,
  role: string,
): Promise<boolean> {
  const existing = await db
    .select({ id: characterAppearances.id })
    .from(characterAppearances)
    .where(
      and(
        eq(characterAppearances.characterId, characterId),
        eq(characterAppearances.workId, workId),
      ),
    )
    .limit(1);
  if (existing[0] !== undefined) return false;
  if (!ctx.dryRun) {
    const values: NewCharacterAppearance = {
      id: randomUUID(),
      characterId,
      workId,
      role,
      firstAppearance: null,
      createdAt: ctx.now,
    };
    await db.insert(characterAppearances).values(values);
  }
  return true;
}

async function applyCharacters(
  ctx: ApplyContext,
  entries: WorkAdditionCharacterEntry[],
): Promise<WorkAdditionResult[]> {
  const results: WorkAdditionResult[] = [];
  const fullRows = await db.select().from(characters);
  const fullById = new Map(fullRows.map((row) => [row.id, row]));
  for (const entry of entries) {
    const base: WorkAdditionResult = {
      kind: 'character',
      name: `${entry.name} (${entry.workTitle})`,
      status: 'failed',
      filled: [],
      error: null,
    };
    const role =
      entry.role !== undefined && CHARACTER_ROLES.has(entry.role) ? entry.role : 'supporting';
    const workId = ctx.workIdByTitle.get(normalizePersonName(entry.workTitle));
    if (workId === undefined) {
      results.push({
        ...base,
        status: 'not-found',
        error: `work tidak ketemu: ${entry.workTitle}`,
      });
      continue;
    }
    const found = findCharacterInContext(ctx, entry.name, entry.workTitle);
    if (found === 'ambiguous') {
      results.push({ ...base, status: 'not-found', error: 'ambiguous character name' });
      continue;
    }
    if (found === null) {
      const id = randomUUID();
      const values: NewCharacter = {
        id,
        workId,
        name: entry.name,
        altNames:
          (entry.altNames ?? []).map((a) => a.trim()).filter((a) => a !== '').length > 0
            ? (entry.altNames ?? []).map((a) => a.trim()).filter((a) => a !== '')
            : null,
        portraitPath: null,
        description: clean(entry.description) ?? '',
        personality: clean(entry.personality) ?? '',
        abilities: null,
        affiliations: null,
        firstAppearance: null,
        birthDateText: clean(entry.birthDateText),
        gender: clean(entry.gender),
        ageText: clean(entry.ageText),
        status: clean(entry.status),
        species: clean(entry.species),
        occupationTitle: clean(entry.occupationTitle),
        detailImportant: entry.detailImportant === false ? 0 : 1,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      };
      if (!ctx.dryRun) {
        await db.insert(characters).values(values);
        await ensureAppearance(ctx, id, workId, role);
      }
      ctx.characterIdByNameWork.set(`${normalizePersonName(entry.name)}|${workId}`, id);
      results.push({ ...base, status: 'ok', filled: ['created', 'appearance'] });
      continue;
    }
    const row = fullById.get(found.id);
    if (row === undefined) {
      results.push({ ...base, status: 'not-found', error: 'character tidak ketemu di DB' });
      continue;
    }
    const patch: Record<string, unknown> = {};
    const fields: [string, string | null | undefined, string | null][] = [
      ['gender', entry.gender, row.gender],
      ['ageText', entry.ageText, row.ageText],
      ['birthDateText', entry.birthDateText, row.birthDateText],
      ['status', entry.status, row.status],
      ['species', entry.species, row.species],
      ['occupationTitle', entry.occupationTitle, row.occupationTitle],
    ];
    for (const [field, value, current] of fields) {
      const next = clean(value);
      if (next !== null && isEmpty(current)) {
        patch[field] = next;
        base.filled.push(field);
      }
    }
    const personality = clean(entry.personality);
    if (personality !== null && (row.personality ?? '').trim().length < 15) {
      patch['personality'] = personality;
      base.filled.push('personality');
    }
    const description = clean(entry.description);
    if (
      description !== null &&
      (row.description ?? '').trim().length < 200 &&
      description.length > (row.description ?? '').trim().length
    ) {
      patch['description'] = description;
      base.filled.push('description');
    }
    if (row.detailImportant !== 1 && entry.detailImportant !== false) {
      patch['detailImportant'] = 1;
      base.filled.push('detailImportant');
    }
    const appearanceAdded = await ensureAppearance(ctx, row.id, workId, role);
    if (appearanceAdded) base.filled.push('appearance');
    if (Object.keys(patch).length === 0 && !appearanceAdded) {
      results.push({ ...base, status: 'skipped' });
      continue;
    }
    if (!ctx.dryRun && Object.keys(patch).length > 0) {
      patch['updatedAt'] = ctx.now;
      await db.update(characters).set(patch).where(eq(characters.id, row.id));
    }
    results.push({ ...base, status: 'ok' });
  }
  return results;
}

async function applyCast(
  ctx: ApplyContext,
  entries: WorkAdditionCastEntry[],
): Promise<WorkAdditionResult[]> {
  const results: WorkAdditionResult[] = [];
  const allPersons = await db
    .select({ id: persons.id, name: persons.name, mdlId: persons.mdlId, tmdbId: persons.tmdbId })
    .from(persons);
  const existingCast = await db
    .select({
      workId: workCast.workId,
      personId: workCast.personId,
      characterName: workCast.characterName,
    })
    .from(workCast);
  const castKeys = new Set(
    existingCast.map(
      (row) => `${row.workId}|${row.personId}|${normalizePersonName(row.characterName)}`,
    ),
  );
  for (const entry of entries) {
    const base: WorkAdditionResult = {
      kind: 'cast',
      name: `${entry.person} sebagai ${entry.characterName} (${entry.workTitle})`,
      status: 'failed',
      filled: [],
      error: null,
    };
    const role = entry.role !== undefined && CAST_ROLES.has(entry.role) ? entry.role : 'support';
    const workId = ctx.workIdByTitle.get(normalizePersonName(entry.workTitle));
    if (workId === undefined) {
      results.push({
        ...base,
        status: 'not-found',
        error: `work tidak ketemu: ${entry.workTitle}`,
      });
      continue;
    }
    const person = findPersonId(ctx, allPersons, {
      person: entry.person,
      mdlId: entry.mdlId ?? null,
      tmdbId: entry.tmdbId ?? null,
    });
    if (person === null || person === 'ambiguous') {
      results.push({
        ...base,
        status: 'not-found',
        error:
          person === 'ambiguous' ? 'ambiguous person name' : `person tidak ketemu: ${entry.person}`,
      });
      continue;
    }
    const key = `${workId}|${person.id}|${normalizePersonName(entry.characterName)}`;
    if (castKeys.has(key) || ctx.virtualCastKeys.has(key)) {
      results.push({ ...base, status: 'skipped', error: 'cast sudah ada' });
      continue;
    }
    const values: NewWorkCast = {
      id: randomUUID(),
      workId,
      personId: person.id,
      characterName: entry.characterName,
      role,
      orderIndex: entry.orderIndex ?? 0,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    };
    if (!ctx.dryRun) {
      await db.insert(workCast).values(values);
    }
    castKeys.add(key);
    ctx.virtualCastKeys.add(key);
    results.push({ ...base, status: 'ok', filled: ['created'] });
  }
  return results;
}

async function applyRelationships(
  ctx: ApplyContext,
  entries: WorkAdditionRelationshipEntry[],
): Promise<WorkAdditionResult[]> {
  const results: WorkAdditionResult[] = [];
  for (const entry of entries) {
    const base: WorkAdditionResult = {
      kind: 'relationship',
      name: `${entry.fromName} -> ${entry.toName} (${entry.label})`,
      status: 'failed',
      filled: [],
      error: null,
    };
    if (!isRelationshipLabel(entry.label)) {
      results.push({ ...base, error: `label tidak dikenal: ${entry.label}` });
      continue;
    }
    const from = findCharacterInContext(ctx, entry.fromName, entry.workTitle);
    const to = findCharacterInContext(ctx, entry.toName, entry.workTitle);
    if (from === null || from === 'ambiguous' || to === null || to === 'ambiguous') {
      results.push({
        ...base,
        status: 'not-found',
        error: `karakter tidak ketemu/ambigu: ${from === null || from === 'ambiguous' ? entry.fromName : entry.toName}`,
      });
      continue;
    }
    const existingRows = await db
      .select()
      .from(characterRelationships)
      .where(
        or(
          and(eq(characterRelationships.fromId, from.id), eq(characterRelationships.toId, to.id)),
          and(eq(characterRelationships.fromId, to.id), eq(characterRelationships.toId, from.id)),
        ),
      );
    const pairKey = `${from.id}|${to.id}`;
    const reverseKey = `${to.id}|${from.id}`;
    if (
      existingRows.length === 0 &&
      !ctx.virtualRelationshipKeys.has(pairKey) &&
      !ctx.virtualRelationshipKeys.has(reverseKey)
    ) {
      const values: NewCharacterRelationship = {
        id: randomUUID(),
        fromId: from.id,
        toId: to.id,
        type: typeForLabel(entry.label),
        label: entry.label,
        description: clean(entry.description),
        createdAt: ctx.now,
        updatedAt: ctx.now,
      };
      if (!ctx.dryRun) {
        await db.insert(characterRelationships).values(values);
      }
      ctx.virtualRelationshipKeys.add(pairKey);
      results.push({ ...base, status: 'ok', filled: ['created', 'label'] });
      continue;
    }
    if (existingRows.length === 0) {
      results.push({
        ...base,
        status: 'skipped',
        error: 'relationship sudah dibuat di run ini (dry-run)',
      });
      continue;
    }
    const row =
      existingRows.find((r) => r.fromId === from.id && r.toId === to.id) ?? existingRows[0];
    if (row === undefined) {
      results.push({ ...base, status: 'skipped' });
      continue;
    }
    if (row.fromId !== from.id) {
      results.push({
        ...base,
        status: 'skipped',
        error: 'relationship sudah ada dengan arah sebaliknya — label tidak diubah',
      });
      continue;
    }
    if (!isEmpty(row.label)) {
      if (row.label !== entry.label) {
        results.push({
          ...base,
          status: 'skipped',
          error: `label sudah terisi '${row.label}', data riset '${entry.label}' — tidak ditimpa`,
        });
        continue;
      }
      results.push({ ...base, status: 'skipped' });
      continue;
    }
    const patch: Record<string, unknown> = {
      label: entry.label,
      type: typeForLabel(entry.label),
      updatedAt: ctx.now,
    };
    base.filled.push('label', 'type');
    const description = clean(entry.description);
    if (description !== null && isEmpty(row.description)) {
      patch['description'] = description;
      base.filled.push('description');
    }
    if (!ctx.dryRun) {
      await db
        .update(characterRelationships)
        .set(patch)
        .where(eq(characterRelationships.id, row.id));
    }
    results.push({ ...base, status: 'ok' });
  }
  return results;
}

async function applyNotes(
  ctx: ApplyContext,
  entries: WorkAdditionNoteEntry[],
): Promise<WorkAdditionResult[]> {
  const results: WorkAdditionResult[] = [];
  for (const entry of entries) {
    const base: WorkAdditionResult = {
      kind: 'note',
      name: `${entry.title} (${entry.workTitle})`,
      status: 'failed',
      filled: [],
      error: null,
    };
    const workId = ctx.workIdByTitle.get(normalizePersonName(entry.workTitle));
    if (workId === undefined) {
      results.push({
        ...base,
        status: 'not-found',
        error: `work tidak ketemu: ${entry.workTitle}`,
      });
      continue;
    }
    const existing = await db
      .select({ id: notes.id })
      .from(notes)
      .where(
        and(
          eq(notes.entityType, 'works'),
          eq(notes.entityId, workId),
          eq(notes.title, entry.title),
        ),
      )
      .limit(1);
    if (existing[0] !== undefined) {
      results.push({ ...base, status: 'skipped', error: 'catatan dengan judul ini sudah ada' });
      continue;
    }
    const values: NewNote = {
      id: randomUUID(),
      entityType: 'works',
      entityId: workId,
      title: entry.title,
      bodyMarkdown: entry.bodyMarkdown,
      tags:
        (entry.tags ?? []).map((t) => t.trim()).filter((t) => t !== '').length > 0
          ? (entry.tags ?? []).map((t) => t.trim()).filter((t) => t !== '')
          : null,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    };
    if (!ctx.dryRun) {
      await db.insert(notes).values(values);
    }
    results.push({ ...base, status: 'ok', filled: ['created'] });
  }
  return results;
}

async function applyProgress(
  ctx: ApplyContext,
  entries: WorkAdditionProgressEntry[],
): Promise<WorkAdditionResult[]> {
  const results: WorkAdditionResult[] = [];
  for (const entry of entries) {
    const base: WorkAdditionResult = {
      kind: 'progress',
      name: `${entry.workTitle} (${entry.status})`,
      status: 'failed',
      filled: [],
      error: null,
    };
    if (!PROGRESS_STATUSES.has(entry.status)) {
      results.push({ ...base, error: `status progress tidak dikenal: ${entry.status}` });
      continue;
    }
    const workId = ctx.workIdByTitle.get(normalizePersonName(entry.workTitle));
    if (workId === undefined) {
      results.push({
        ...base,
        status: 'not-found',
        error: `work tidak ketemu: ${entry.workTitle}`,
      });
      continue;
    }
    const existing = await db
      .select({ id: readingProgress.id })
      .from(readingProgress)
      .where(eq(readingProgress.workId, workId))
      .limit(1);
    if (existing[0] !== undefined) {
      results.push({ ...base, status: 'skipped', error: 'progress karya ini sudah ada' });
      continue;
    }
    // Gate Selesai (v1.8.16, P1-2): entri progress 'completed' untuk
    // karya yang SUDAH ADA dicek gate di sini. (Karya BARU yang minta
    // 'completed' tidak lewat sini — ditangani sweep akhir run,
    // karena saat applyWorks jalan karakternya belum diterapkan.)
    if (
      entry.status === 'completed' &&
      !ctx.completedRequested.some((item) => item.id === workId)
    ) {
      const incomplete = await getIncompleteReport(workId);
      if (incomplete !== null) {
        const summary = incomplete.missing.map((item) => item.message).join('; ');
        results.push({
          ...base,
          error:
            `status Selesai ditolak gate (${incomplete.missing.length} kekurangan): ${summary}`,
        });
        continue;
      }
    }
    const values: NewReadingProgress = {
      id: randomUUID(),
      workId,
      status: entry.status,
      currentChapter: entry.currentChapter ?? null,
      currentEpisode: entry.currentEpisode ?? null,
      currentVolume: entry.currentVolume ?? null,
      currentSeason: entry.currentSeason ?? null,
      currentPage: entry.currentPage ?? null,
      startedAt: null,
      completedAt: entry.status === 'completed' ? ctx.now : null,
      rating: null,
      notes: null,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    };
    if (!ctx.dryRun) {
      await db.insert(readingProgress).values(values);
      // Satu sumber kebenaran status (C-BARU-1): baris progress yang
      // baru dibuat langsung diselaraskan ke works.status. Entri
      // progress di JSON tidak boleh menciptakan divergensi — dulu
      // 4 drama di sini tertulis 'planned' sementara works-nya
      // 'completed'.
      const workRows = await db
        .select({ status: works.status })
        .from(works)
        .where(eq(works.id, workId))
        .limit(1);
      if (workRows[0] !== undefined) {
        await syncProgressStatusFromWork(workId, workRows[0].status);
      }
    }
    results.push({ ...base, status: 'ok', filled: ['created'] });
  }
  return results;
}

async function applyExternalRatings(
  ctx: ApplyContext,
  entries: WorkAdditionExternalRatingEntry[],
): Promise<WorkAdditionResult[]> {
  const results: WorkAdditionResult[] = [];
  for (const entry of entries) {
    const base: WorkAdditionResult = {
      kind: 'externalRating',
      name: `${entry.source} ${entry.value}/${entry.scale} (${entry.workTitle})`,
      status: 'failed',
      filled: [],
      error: null,
    };
    const workId = ctx.workIdByTitle.get(normalizePersonName(entry.workTitle));
    if (workId === undefined) {
      results.push({
        ...base,
        status: 'not-found',
        error: `work tidak ketemu: ${entry.workTitle}`,
      });
      continue;
    }
    if (!Number.isFinite(entry.value) || !Number.isFinite(entry.scale) || entry.scale <= 0) {
      results.push({
        ...base,
        error: `nilai/skala rating tidak valid: ${entry.value}/${entry.scale}`,
      });
      continue;
    }
    const existing = await db
      .select({ id: workExternalRatings.id })
      .from(workExternalRatings)
      .where(
        and(
          eq(workExternalRatings.workId, workId),
          eq(workExternalRatings.source, entry.source),
          eq(workExternalRatings.url, entry.url),
        ),
      )
      .limit(1);
    if (existing[0] !== undefined) {
      results.push({ ...base, status: 'skipped', error: 'rating eksternal ini sudah ada' });
      continue;
    }
    const values: NewWorkExternalRating = {
      id: randomUUID(),
      workId,
      source: entry.source,
      value: entry.value,
      scale: entry.scale,
      url: entry.url,
      manual: entry.manual === false ? 0 : 1,
      fetchedAt: ctx.now,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    };
    if (!ctx.dryRun) {
      await db.insert(workExternalRatings).values(values);
    }
    results.push({ ...base, status: 'ok', filled: ['created'] });
  }
  return results;
}

async function applyExternalReferences(
  ctx: ApplyContext,
  entries: WorkAdditionExternalReferenceEntry[],
): Promise<WorkAdditionResult[]> {
  const results: WorkAdditionResult[] = [];
  for (const entry of entries) {
    const base: WorkAdditionResult = {
      kind: 'externalReference',
      name: `${entry.label} (${entry.workTitle})`,
      status: 'failed',
      filled: [],
      error: null,
    };
    const workId = ctx.workIdByTitle.get(normalizePersonName(entry.workTitle));
    if (workId === undefined) {
      results.push({
        ...base,
        status: 'not-found',
        error: `work tidak ketemu: ${entry.workTitle}`,
      });
      continue;
    }
    let url: URL;
    try {
      url = new URL(entry.url);
    } catch {
      results.push({ ...base, error: `url tidak valid: ${entry.url}` });
      continue;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      results.push({ ...base, error: `url harus http(s): ${entry.url}` });
      continue;
    }
    const existing = await db
      .select({ id: externalReferences.id })
      .from(externalReferences)
      .where(
        and(
          eq(externalReferences.entityType, 'works'),
          eq(externalReferences.entityId, workId),
          eq(externalReferences.url, entry.url),
        ),
      )
      .limit(1);
    if (existing[0] !== undefined) {
      results.push({ ...base, status: 'skipped', error: 'link ini sudah ada' });
      continue;
    }
    const values: NewExternalReference = {
      id: randomUUID(),
      entityType: 'works',
      entityId: workId,
      label: entry.label,
      url: entry.url,
      createdAt: ctx.now,
      updatedAt: ctx.now,
    };
    if (!ctx.dryRun) {
      await db.insert(externalReferences).values(values);
    }
    results.push({ ...base, status: 'ok', filled: ['created'] });
  }
  return results;
}

export async function bulkApplyWorkAdditions(
  data: WorkAdditionsData,
  options: { dryRun?: boolean } = {},
): Promise<WorkAdditionResult[]> {
  const ctx = await buildContext(options.dryRun === true);
  const results: WorkAdditionResult[] = [];
  results.push(...(await applyWorks(ctx, data.works ?? [])));
  results.push(...(await applyPersons(ctx, data.persons ?? [])));
  results.push(...(await applyCharacters(ctx, data.characters ?? [])));
  results.push(...(await applyCast(ctx, data.cast ?? [])));
  results.push(...(await applyRelationships(ctx, data.relationships ?? [])));
  results.push(...(await applyNotes(ctx, data.notes ?? [])));
  results.push(...(await applyProgress(ctx, data.progress ?? [])));
  results.push(...(await applyExternalRatings(ctx, data.externalRatings ?? [])));
  results.push(...(await applyExternalReferences(ctx, data.externalReferences ?? [])));
  results.push(...(await applyCompletedGateSweep(ctx)));
  return results;
}

// Sweep gate Selesai (v1.8.16, P1-2): karya baru yang JSON-nya minta
// 'completed' dicek gate-nya di sini — sesudah karakter/cast/
// progress diterapkan, jadi hasilnya menilai state lengkap, bukan
// karya yang baru setengah terisi. Lolos -> ditandai Selesai lewat
// markWorkCompleted (baris progress ikut); gagal -> karya tetap
// Rencana dan hasilnya 'failed' supaya operator tahu kekurangannya
// (script keluar 1 bila ada yang failed). Karya yang sudah ada
// sebelum run tidak disentuh sweep ini.
async function applyCompletedGateSweep(ctx: ApplyContext): Promise<WorkAdditionResult[]> {
  const results: WorkAdditionResult[] = [];
  for (const { id, title } of ctx.completedRequested) {
    const done = await markWorkCompleted(id);
    if (done.ok) {
      results.push({
        kind: 'work',
        name: title,
        status: 'ok',
        filled: ['completed'],
        error: null,
      });
    } else {
      const summary = done.report.missing.map((item) => item.message).join('; ');
      results.push({
        kind: 'work',
        name: title,
        status: 'failed',
        filled: [],
        error:
          `status Selesai ditolak gate (${done.report.missing.length} kekurangan): ${summary} — ` +
          'karya dibuat sebagai Rencana; lengkapi data lalu tandai Selesai',
      });
    }
  }
  return results;
}

export function summarizeWorkAdditionResults(results: WorkAdditionResult[]): {
  applied: number;
  skipped: number;
  notFound: number;
  failed: number;
} {
  let applied = 0;
  let skipped = 0;
  let notFound = 0;
  let failed = 0;
  for (const result of results) {
    if (result.status === 'ok') applied += 1;
    else if (result.status === 'skipped') skipped += 1;
    else if (result.status === 'not-found') notFound += 1;
    else failed += 1;
  }
  return { applied, skipped, notFound, failed };
}
