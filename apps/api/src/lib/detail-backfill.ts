// Bulk apply detail ala Fandom — sekali-pakai tapi idempoten (v1.7.8).
//
// Data riset terverifikasi di apps/api/src/db/detail-backfill.json:
// bio + tanggal lahir pemeran utama, infobox + kepribadian karakter
// penting, relationship berlabel, sinopsis karya. Dipakai script
// apply-detail-backfill (di homelab setelah deploy) — pola yang sama
// seperti person-socials.json (v1.7.4).
//
// Aturan aman (tidak menimpa edit user):
// - Field infobox/bio/kepribadian hanya diisi bila masih kosong.
// - Deskripsi karakter hanya diganti bila yang lama pendek
//   (< 200 karakter) dan yang baru lebih panjang; deskripsi karya
//   hanya bila lama < 180 karakter (sinopsis seed yang sudah
//   berisi catatan pribadi user tidak disentuh — yang dilewati
//   dilaporkan sebagai proposal).
// - Label relationship yang masih kosong diisi (perapian yang
//   diminta user) dan type diselaraskan ke label; label yang sudah
//   terisi dan berbeda TIDAK ditimpa — dilaporkan sebagai konflik.
// - Relationship yang belum ada ditambahkan; yang sudah ada tidak
//   diduplikat (cek kedua arah).
// - Orang/karakter di data riset ditandai detail_important = 1
//   (pemeran utama + karakter penting: istri/pacar/selir/keluarga
//   inti MC, pasangan utama, heroine kurasi). Pendukung yang tidak
//   terlalu penting tidak ada di file ini — cukup nama teks biasa.
// - Halaman wiki ensiklopedia karya utama hanya DIBUAT bila karya itu
//   belum punya halaman wiki — wiki yang sudah diedit user tidak
//   pernah ditimpa.
// - Yang tidak ketemu / tidak valid dilaporkan, tidak mengubah data.

import { randomUUID } from 'node:crypto';
import { and, eq, or } from 'drizzle-orm';
import { db } from '../db/index.js';
import {
  characterRelationships,
  characters,
  persons,
  readingProgress,
  wikiPages,
  works,
  type NewCharacterRelationship,
} from '../db/schema.js';
import { normalizePersonName, personNameVariants } from './person-socials.js';
import { isRelationshipLabel, typeForLabel } from './relationships.js';

export interface PersonDetailEntry {
  person: string;
  aliases?: string[];
  birthDate?: string | null;
  birthPlace?: string | null;
  nationality?: string | null;
  occupation?: string | null;
  biography?: string | null;
  source?: string;
}

export interface CharacterDetailEntry {
  name: string;
  workTitle: string;
  gender?: string | null;
  ageText?: string | null;
  birthDateText?: string | null;
  status?: string | null;
  species?: string | null;
  occupationTitle?: string | null;
  description?: string | null;
  personality?: string | null;
  source?: string;
}

export interface RelationshipDetailEntry {
  fromName: string;
  toName: string;
  workTitle: string;
  type: string;
  label: string;
  description?: string | null;
  source?: string;
}

export interface WorkDetailEntry {
  title: string;
  description: string;
  source?: string;
}

export interface WikiPageDetailEntry {
  workTitle: string;
  title: string;
  contentMarkdown: string;
  spoilerLevel?: string;
  sourceVerification?: string;
  sourceUrl?: string | null;
  source?: string;
}

export interface DetailBackfillData {
  persons?: PersonDetailEntry[];
  characters?: CharacterDetailEntry[];
  relationships?: RelationshipDetailEntry[];
  works?: WorkDetailEntry[];
  wikiPages?: WikiPageDetailEntry[];
}

export type DetailStatus = 'ok' | 'skipped' | 'not-found' | 'failed';

export interface DetailResult {
  kind: 'person' | 'character' | 'relationship' | 'work' | 'wiki';
  name: string;
  status: DetailStatus;
  /** Field yang benar-benar diisi/diubah. */
  filled: string[];
  error: string | null;
}

const CHARACTER_DESCRIPTION_MAX_REPLACE = 200;
const WORK_DESCRIPTION_MAX_REPLACE = 180;
const PERSONALITY_MIN_KEEP = 15;

function isEmpty(value: string | null | undefined): boolean {
  return value === null || value === undefined || value.trim() === '';
}

function clean(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

async function applyPersons(entries: PersonDetailEntry[]): Promise<DetailResult[]> {
  const results: DetailResult[] = [];
  const all = await db.select().from(persons);
  for (const entry of entries) {
    const base: DetailResult = {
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
    // Nama DB bisa berkurung ("Winwin (Dong Si Cheng)") sedangkan
    // entri riset memakai nama asli/panggungnya saja — cocokkan per
    // varian nama (lihat personNameVariants). Lebih dari satu orang
    // cocok = ambigu, dilaporkan not-found, tidak ditebak.
    const wanted = new Set(
      [entry.person, ...(entry.aliases ?? [])].flatMap((n) => personNameVariants(n)),
    );
    const matches = all.filter((row) =>
      personNameVariants(row.name).some((v) => wanted.has(v)),
    );
    if (matches.length === 0) {
      results.push({ ...base, status: 'not-found', error: 'person not found' });
      continue;
    }
    if (matches.length > 1) {
      results.push({ ...base, status: 'not-found', error: 'ambiguous person name' });
      continue;
    }
    const row = matches[0] as (typeof all)[number];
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
    patch['updatedAt'] = Date.now();
    await db.update(persons).set(patch).where(eq(persons.id, row.id));
    Object.assign(row, patch);
    results.push({ ...base, status: 'ok' });
  }
  return results;
}

interface CharacterLookup {
  byNameWork: Map<string, (typeof characters.$inferSelect)[]>;
  workIdByTitle: Map<string, string>;
}

async function buildCharacterLookup(): Promise<CharacterLookup> {
  const [allChars, allWorks] = await Promise.all([
    db.select().from(characters),
    db.select({ id: works.id, title: works.title }).from(works),
  ]);
  const workIdByTitle = new Map<string, string>();
  for (const work of allWorks) {
    workIdByTitle.set(normalizePersonName(work.title), work.id);
  }
  const byNameWork = new Map<string, (typeof allChars)[number][]>();
  for (const character of allChars) {
    const key = `${normalizePersonName(character.name)}|${character.workId ?? ''}`;
    const list = byNameWork.get(key) ?? [];
    list.push(character);
    byNameWork.set(key, list);
  }
  return { byNameWork, workIdByTitle };
}

function findCharacter(
  lookup: CharacterLookup,
  name: string,
  workTitle: string,
): (typeof characters.$inferSelect) | null | 'ambiguous' {
  const workId = lookup.workIdByTitle.get(normalizePersonName(workTitle));
  const nameKey = normalizePersonName(name);
  if (workId !== undefined) {
    const exact = lookup.byNameWork.get(`${nameKey}|${workId}`) ?? [];
    if (exact.length === 1) return exact[0] as typeof characters.$inferSelect;
    if (exact.length > 1) return 'ambiguous';
  }
  // Karya tidak ketemu / karakter tidak terikat karya itu: jatuh ke
  // nama unik di seluruh library, jangan tebak kalau ambigu.
  const all: (typeof characters.$inferSelect)[] = [];
  for (const [key, list] of lookup.byNameWork) {
    if (key.startsWith(`${nameKey}|`)) all.push(...list);
  }
  if (all.length === 1) return all[0] as typeof characters.$inferSelect;
  if (all.length > 1) return 'ambiguous';
  return null;
}

async function applyCharacters(
  entries: CharacterDetailEntry[],
  lookup: CharacterLookup,
): Promise<DetailResult[]> {
  const results: DetailResult[] = [];
  for (const entry of entries) {
    const base: DetailResult = {
      kind: 'character',
      name: `${entry.name} (${entry.workTitle})`,
      status: 'failed',
      filled: [],
      error: null,
    };
    const found = findCharacter(lookup, entry.name, entry.workTitle);
    if (found === null) {
      results.push({ ...base, status: 'not-found', error: 'character not found' });
      continue;
    }
    if (found === 'ambiguous') {
      results.push({ ...base, status: 'not-found', error: 'ambiguous character name' });
      continue;
    }
    const patch: Record<string, unknown> = {};
    const fields: [string, string | null | undefined, string | null][] = [
      ['gender', entry.gender, found.gender],
      ['ageText', entry.ageText, found.ageText],
      ['birthDateText', entry.birthDateText, found.birthDateText],
      ['status', entry.status, found.status],
      ['species', entry.species, found.species],
      ['occupationTitle', entry.occupationTitle, found.occupationTitle],
    ];
    for (const [field, value, current] of fields) {
      const next = clean(value);
      if (next !== null && isEmpty(current)) {
        patch[field] = next;
        base.filled.push(field);
      }
    }
    const personality = clean(entry.personality);
    if (personality !== null && (found.personality ?? '').trim().length < PERSONALITY_MIN_KEEP) {
      patch['personality'] = personality;
      base.filled.push('personality');
    }
    const description = clean(entry.description);
    if (
      description !== null &&
      (found.description ?? '').trim().length < CHARACTER_DESCRIPTION_MAX_REPLACE &&
      description.length > (found.description ?? '').trim().length
    ) {
      patch['description'] = description;
      base.filled.push('description');
    }
    if (found.detailImportant !== 1) {
      patch['detailImportant'] = 1;
      base.filled.push('detailImportant');
    }
    if (Object.keys(patch).length === 0) {
      results.push({ ...base, status: 'skipped' });
      continue;
    }
    patch['updatedAt'] = Date.now();
    await db.update(characters).set(patch).where(eq(characters.id, found.id));
    Object.assign(found, patch);
    results.push({ ...base, status: 'ok' });
  }
  return results;
}

async function applyRelationships(
  entries: RelationshipDetailEntry[],
  lookup: CharacterLookup,
): Promise<DetailResult[]> {
  const results: DetailResult[] = [];
  for (const entry of entries) {
    const base: DetailResult = {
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
    const from = findCharacter(lookup, entry.fromName, entry.workTitle);
    const to = findCharacter(lookup, entry.toName, entry.workTitle);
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
          and(
            eq(characterRelationships.fromId, from.id),
            eq(characterRelationships.toId, to.id),
          ),
          and(
            eq(characterRelationships.fromId, to.id),
            eq(characterRelationships.toId, from.id),
          ),
        ),
      );
    const now = Date.now();
    if (existingRows.length === 0) {
      const values: NewCharacterRelationship = {
        id: randomUUID(),
        fromId: from.id,
        toId: to.id,
        type: typeForLabel(entry.label),
        label: entry.label,
        description: clean(entry.description),
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(characterRelationships).values(values);
      results.push({ ...base, status: 'ok', filled: ['created', 'label'] });
      continue;
    }
    // Baris yang arahnya sama dengan data riset lebih diutamakan
    // (label = peran to terhadap from).
    const row =
      existingRows.find((r) => r.fromId === from.id && r.toId === to.id) ??
      (existingRows[0] as (typeof existingRows)[number]);
    if (row.fromId !== from.id) {
      results.push({
        ...base,
        status: 'skipped',
        error: 'relationship sudah ada dengan arah sebaliknya — label tidak diubah',
      });
      continue;
    }
    const patch: Record<string, unknown> = {};
    if (isEmpty(row.label)) {
      patch['label'] = entry.label;
      patch['type'] = typeForLabel(entry.label);
      base.filled.push('label', 'type');
    } else if (row.label !== entry.label) {
      results.push({
        ...base,
        status: 'skipped',
        error: `label sudah terisi '${row.label}', data riset '${entry.label}' — tidak ditimpa`,
      });
      continue;
    }
    const description = clean(entry.description);
    if (description !== null && isEmpty(row.description)) {
      patch['description'] = description;
      base.filled.push('description');
    }
    if (Object.keys(patch).length === 0) {
      results.push({ ...base, status: 'skipped' });
      continue;
    }
    patch['updatedAt'] = now;
    await db
      .update(characterRelationships)
      .set(patch)
      .where(eq(characterRelationships.id, row.id));
    results.push({ ...base, status: 'ok' });
  }
  return results;
}

async function applyWorks(entries: WorkDetailEntry[]): Promise<DetailResult[]> {
  const results: DetailResult[] = [];
  const all = await db.select().from(works);
  for (const entry of entries) {
    const base: DetailResult = {
      kind: 'work',
      name: entry.title,
      status: 'failed',
      filled: [],
      error: null,
    };
    const wanted = normalizePersonName(entry.title);
    const matches = all.filter((row) => normalizePersonName(row.title) === wanted);
    if (matches.length !== 1) {
      results.push({
        ...base,
        status: 'not-found',
        error: matches.length === 0 ? 'work not found' : 'ambiguous work title',
      });
      continue;
    }
    const row = matches[0] as (typeof all)[number];
    const description = clean(entry.description);
    if (description === null) {
      results.push({ ...base, error: 'description kosong di data riset' });
      continue;
    }
    const currentLength = (row.description ?? '').trim().length;
    if (currentLength >= WORK_DESCRIPTION_MAX_REPLACE || description.length <= currentLength) {
      results.push({
        ...base,
        status: 'skipped',
        error: `deskripsi lama ${currentLength} karakter dipertahankan (proposal sinopsis ada di detail-backfill.json)`,
      });
      continue;
    }
    await db
      .update(works)
      .set({ description, updatedAt: Date.now() })
      .where(eq(works.id, row.id));
    results.push({ ...base, status: 'ok', filled: ['description'] });
  }
  return results;
}

async function applyWikiPages(entries: WikiPageDetailEntry[]): Promise<DetailResult[]> {
  const results: DetailResult[] = [];
  const allWorks = await db.select({ id: works.id, title: works.title }).from(works);
  const existing = await db
    .select({ id: wikiPages.id, workId: wikiPages.workId, title: wikiPages.title })
    .from(wikiPages);
  const SPOILER = new Set(['none', 'mild', 'major', 'full']);
  const VERIFICATION = new Set([
    'unverified',
    'canon',
    'official',
    'community',
    'personal',
    'speculation',
  ]);
  for (const entry of entries) {
    const base: DetailResult = {
      kind: 'wiki',
      name: entry.title,
      status: 'failed',
      filled: [],
      error: null,
    };
    const wanted = normalizePersonName(entry.workTitle);
    const matches = allWorks.filter((row) => normalizePersonName(row.title) === wanted);
    if (matches.length !== 1) {
      results.push({
        ...base,
        status: 'not-found',
        error: matches.length === 0 ? 'work not found' : 'ambiguous work title',
      });
      continue;
    }
    const work = matches[0] as (typeof allWorks)[number];
    if (clean(entry.contentMarkdown) === null || clean(entry.title) === null) {
      results.push({ ...base, error: 'title/contentMarkdown kosong di data riset' });
      continue;
    }
    // Idempoten + tidak menimpa edit user: karya yang sudah punya
    // halaman wiki (atau judul yang sama) dilewati apa adanya.
    if (
      existing.some(
        (row) =>
          row.workId === work.id ||
          normalizePersonName(row.title) === normalizePersonName(entry.title),
      )
    ) {
      results.push({
        ...base,
        status: 'skipped',
        error: 'halaman wiki karya ini sudah ada — tidak ditimpa',
      });
      continue;
    }
    const now = Date.now();
    const id = randomUUID();
    await db.insert(wikiPages).values({
      id,
      workId: work.id,
      title: entry.title.trim(),
      contentMarkdown: entry.contentMarkdown,
      spoilerLevel:
        entry.spoilerLevel !== undefined && SPOILER.has(entry.spoilerLevel)
          ? entry.spoilerLevel
          : 'mild',
      sourceChapter: null,
      sourceEpisode: null,
      sourceUrl: clean(entry.sourceUrl),
      sourceVerification:
        entry.sourceVerification !== undefined && VERIFICATION.has(entry.sourceVerification)
          ? entry.sourceVerification
          : 'community',
      createdAt: now,
      updatedAt: now,
    });
    existing.push({ id, workId: work.id, title: entry.title.trim() });
    results.push({ ...base, status: 'ok', filled: ['created'] });
  }
  return results;
}

/**
 * Rekonsiliasi status lama yang tidak sinkron (v1.7.9): progress
 * "planned" padahal posisi sudah mencapai total (episode/chapter/
 * halaman >= total) DAN works.status = "completed" — kasus panel
 * Progress lama yang default-nya Rencana lalu menimpa status Selesai
 * (Sunshine Through the Rain Ep. 24/24). Hanya kasus sejelas itu
 * yang diubah; planned yang posisinya belum mencapai total adalah
 * keputusan user dan tidak disentuh. Idempoten.
 */
export async function reconcileProgressStatus(): Promise<DetailResult> {
  const rows = await db
    .select({ progress: readingProgress, work: works })
    .from(readingProgress)
    .innerJoin(works, eq(readingProgress.workId, works.id))
    .where(and(eq(readingProgress.status, 'planned'), eq(works.status, 'completed')));
  const reachedTotal = (r: (typeof rows)[number]): boolean => {
    const pairs: [number | null, number | null][] = [
      [r.progress.currentEpisode, r.work.totalEpisode],
      [r.progress.currentChapter, r.work.totalChapter],
      [r.progress.currentPage, r.work.totalPage],
    ];
    return pairs.some(
      ([value, total]) => value !== null && total !== null && total > 0 && value >= total,
    );
  };
  const targets = rows.filter(reachedTotal);
  const now = Date.now();
  for (const target of targets) {
    await db
      .update(readingProgress)
      .set({
        status: 'completed',
        completedAt: target.progress.completedAt ?? now,
        updatedAt: now,
      })
      .where(eq(readingProgress.id, target.progress.id));
  }
  return {
    kind: 'work',
    name: 'Rekonsiliasi status progress',
    status: targets.length > 0 ? 'ok' : 'skipped',
    filled: targets.map((t) => t.work.title),
    error:
      targets.length > 0
        ? `${targets.length} baris progress planned -> completed (posisi mencapai total, karya completed)`
        : null,
  };
}

export async function bulkApplyDetailBackfill(
  data: DetailBackfillData,
): Promise<DetailResult[]> {
  const lookup = await buildCharacterLookup();
  const results: DetailResult[] = [];
  results.push(...(await applyPersons(data.persons ?? [])));
  results.push(...(await applyCharacters(data.characters ?? [], lookup)));
  results.push(...(await applyRelationships(data.relationships ?? [], lookup)));
  results.push(...(await applyWorks(data.works ?? [])));
  results.push(...(await applyWikiPages(data.wikiPages ?? [])));
  results.push(await reconcileProgressStatus());
  return results;
}
