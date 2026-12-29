// ---------------------------------------------------------------------------
// PELY service — executes intents against the real library data.
// ---------------------------------------------------------------------------
// Rules that matter:
// - Never invent data: every name, number and link comes from a DB row.
//   When nothing matches, the reply says so ("tidak ada").
// - Mutations are TWO-STEP: this service only PROPOSES them (a row in
//   pely_action_logs with status 'pending'); executePendingAction() runs
//   only after the user confirms via POST /api/pely/chat/confirm.
// - Destructive actions (delete) are REFUSED outright — PELY points the
//   user at the relevant page instead.
// - Replies are short Indonesian, in PELY's voice: friendly, calm, tidy.

import { randomUUID } from 'node:crypto';
import { asc, count, desc, eq, or } from 'drizzle-orm';
import { z } from 'zod';
import { db, sqlite } from '../../db/index.js';
import {
  characterAppearances,
  characterRelationships,
  characters,
  collectionItems,
  collections,
  discussions,
  events,
  genres,
  locations,
  notes,
  organizations,
  pelyActionLogs,
  persons,
  readingProgress,
  theories,
  universes,
  workGenres,
  works,
  type Character,
  type Discussion,
  type Event,
  type Note,
  type PelyActionLog,
  type Theory,
  type Universe,
  type Work,
} from '../../db/schema.js';
import { logActivity } from '../activity.js';
import type { CompletenessReport } from '../completeness.js';
import { mediaTypeLabel } from '../media-types.js';
import { originCountryLabel } from '../origin-countries.js';
import {
  getIncompleteReport,
  progressPositionChangeRequested,
  syncWorkStatusFromProgress,
} from '../work-status.js';
import {
  inverseLabel,
  isRelationshipLabel,
  relationshipLabelId,
  type RelationshipLabel,
} from '../relationships.js';
import {
  detectIntent,
  findMentioned,
  normalizeText,
  searchByName,
  searchByNameOrBody,
  type DetectedIntent,
  type NamedRow,
  type WorkFilters,
} from './intents.js';
import {
  LocalProvider,
  type AIResponse,
  type PelyLink,
  type PelyPendingAction,
} from './provider.js';

const PROGRESS_STATUSES = [
  'planned',
  'reading',
  'watching',
  'completed',
  'paused',
  'dropped',
  'on_hold',
] as const;

type ProgressStatus = (typeof PROGRESS_STATUSES)[number];

const progressStatusSchema = z.enum(PROGRESS_STATUSES);

// Penolakan eksekusi aksi pending yang membawa kode HTTP + pesan
// terstruktur (v1.8.16, P1-1): route /chat/confirm memetakan error
// ini ke 422 (bukan 500), aksi tetap `pending` supaya user bisa
// melengkapi karya lalu mengonfirmasi ulang. Bukan Error biasa —
// Error biasa tetap 500 INTERNAL_ERROR di route.
export class PelyGateError extends Error {
  readonly report: CompletenessReport;
  constructor(report: CompletenessReport) {
    super(
      `karya belum lengkap (${report.missing.length} kekurangan): ` +
        report.missing.map((item) => item.message).join('; '),
    );
    this.name = 'PelyGateError';
    this.report = report;
  }
}

export class PelyProgressLockedError extends Error {
  constructor() {
    super('posisi karya yang sudah Selesai terkunci — ubah statusnya dulu bila karya ini belum tamat');
    this.name = 'PelyProgressLockedError';
  }
}

// --- Pending-action payloads (validated with Zod before execution) --------
const createNotePayloadSchema = z.object({
  type: z.literal('CREATE_NOTE'),
  entityType: z.string().min(1),
  entityId: z.string().min(1),
  title: z.string().min(1),
  body: z.string(),
});
const updateProgressPayloadSchema = z.object({
  type: z.literal('UPDATE_PROGRESS'),
  workId: z.string().min(1),
  status: progressStatusSchema.optional(),
  currentChapter: z.number().int().min(0).optional(),
  currentEpisode: z.number().int().min(0).optional(),
  currentVolume: z.number().int().min(0).optional(),
  currentSeason: z.number().int().min(0).optional(),
  currentPage: z.number().int().min(0).optional(),
});
const updateWorkStatusPayloadSchema = z.object({
  type: z.literal('UPDATE_WORK_STATUS'),
  workId: z.string().min(1),
  status: progressStatusSchema,
});
const createTheoryPayloadSchema = z.object({
  type: z.literal('CREATE_THEORY'),
  workId: z.string().min(1),
  title: z.string().min(1),
  body: z.string(),
});
const createDiscussionPayloadSchema = z.object({
  type: z.literal('CREATE_DISCUSSION'),
  workId: z.string().nullable(),
  title: z.string().min(1),
  topic: z.string(),
  content: z.string(),
});
const addToCollectionPayloadSchema = z.object({
  type: z.literal('ADD_TO_COLLECTION'),
  collectionId: z.string().min(1),
  entityType: z.string().min(1),
  entityId: z.string().min(1),
});

const pendingPayloadSchema = z.discriminatedUnion('type', [
  createNotePayloadSchema,
  updateProgressPayloadSchema,
  updateWorkStatusPayloadSchema,
  createTheoryPayloadSchema,
  createDiscussionPayloadSchema,
  addToCollectionPayloadSchema,
]);

export type PendingPayload = z.infer<typeof pendingPayloadSchema>;

// --- Result -----------------------------------------------------------------

export interface IntentResult {
  content: string;
  links?: PelyLink[];
  pendingAction?: PelyPendingAction | null;
  entities?: Record<string, unknown>;
}

// --- Small helpers -----------------------------------------------------------

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const lastSpace = cut.lastIndexOf(' ');
  return `${lastSpace > max / 2 ? cut.slice(0, lastSpace) : cut}…`;
}

function workLink(work: Work): PelyLink {
  return { label: work.title, href: `/library/${work.id}` };
}

function characterLink(character: Character): PelyLink {
  return { label: character.name, href: `/characters/${character.id}` };
}

function listText(
  intro: string,
  items: { label: string; href: string }[],
  outro: string,
): IntentResult {
  const shown = items.slice(0, 8);
  const lines = shown.map((item, i) => `${i + 1}. ${item.label}`).join('\n');
  const extra = items.length > shown.length ? `\n…dan ${items.length - shown.length} lagi.` : '';
  return {
    content: `${intro}\n${lines}${extra}\n${outro}`,
    links: shown,
  };
}

function noMatch(kind: string, query: string): IntentResult {
  return {
    content:
      `Aku cari di library, tapi tidak ada ${kind} yang cocok dengan ` +
      `'${query}'. Coba kata kunci lain, atau cek lagi ejaannya ya.`,
  };
}

/** Rows whose name matches the query (searchByName over a name mapping). */
function pickByName<T extends { id: string }>(
  rows: T[],
  getName: (row: T) => string,
  query: string,
): T[] {
  const named: NamedRow[] = rows.map((row) => ({ id: row.id, name: getName(row) }));
  const matched = searchByName(named, query);
  const ids = new Set(matched.map((m) => m.id));
  return rows.filter((row) => ids.has(row.id));
}

/** Rows the user mentioned in free text, best match first. */
function pickMentioned<T extends { id: string }>(
  rows: T[],
  getName: (row: T) => string,
  text: string,
): T[] {
  const named: NamedRow[] = rows.map((row) => ({ id: row.id, name: getName(row) }));
  const matched = findMentioned(named, text);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const out: T[] = [];
  for (const m of matched) {
    const row = byId.get(m.id);
    if (row !== undefined) out.push(row);
  }
  return out;
}

function stripPhrases(text: string, phrases: string[]): string {
  let out = text;
  for (const phrase of phrases) {
    if (phrase === '') continue;
    out = out.replace(new RegExp(escapeRegExp(phrase), 'gi'), ' ');
  }
  return out.replace(/\s+/g, ' ').trim();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Remainder of the message after the entity name + intent words. */
function remainderAfter(raw: string, entityName: string, intentPhrases: string[]): string {
  let out = stripPhrases(raw, intentPhrases);
  out = stripPhrases(out, [entityName]);
  out = stripPhrases(out, ['buat', 'untuk', 'tentang', 'ke', 'di', ':', '—', '-']);
  return out.replace(/^[:\-–—\s]+/, '').trim();
}

function parseProgressNumbers(raw: string): {
  currentChapter?: number;
  currentEpisode?: number;
  currentVolume?: number;
  currentSeason?: number;
  currentPage?: number;
} {
  const out: {
    currentChapter?: number;
    currentEpisode?: number;
    currentVolume?: number;
    currentSeason?: number;
    currentPage?: number;
  } = {};
  const chapter = raw.match(/chapter\s*(\d+)/i)?.[1];
  const episode = raw.match(/episode\s*(\d+)/i)?.[1];
  const volume = raw.match(/volume\s*(\d+)/i)?.[1];
  const season = raw.match(/season\s*(\d+)/i)?.[1];
  const page = raw.match(/halaman\s*(\d+)/i)?.[1];
  if (chapter !== undefined) out.currentChapter = Number(chapter);
  if (episode !== undefined) out.currentEpisode = Number(episode);
  if (volume !== undefined) out.currentVolume = Number(volume);
  if (season !== undefined) out.currentSeason = Number(season);
  if (page !== undefined) out.currentPage = Number(page);
  return out;
}

function parseStatusWord(raw: string): ProgressStatus | null {
  const lower = raw.toLowerCase();
  if (/selesai|tamat|completed/.test(lower)) return 'completed';
  if (/lagi nonton|watching/.test(lower)) return 'watching';
  if (/lagi baca|reading/.test(lower)) return 'reading';
  if (/pause|jeda|paused/.test(lower)) return 'paused';
  if (/\bdrop\b|dropped/.test(lower)) return 'dropped';
  if (/ditahan|on.?hold/.test(lower)) return 'on_hold';
  if (/rencana|planned/.test(lower)) return 'planned';
  return null;
}

const STATUS_LABEL: Record<ProgressStatus, string> = {
  planned: 'rencana',
  reading: 'lagi dibaca',
  watching: 'lagi ditonton',
  completed: 'selesai',
  paused: 'dijeda',
  dropped: 'di-drop',
  on_hold: 'ditahan',
};

async function entityDisplayName(entityType: string, entityId: string): Promise<string> {
  if (entityType === 'work') {
    const rows = await db.select().from(works).where(eq(works.id, entityId)).limit(1);
    return rows[0]?.title ?? entityId;
  }
  if (entityType === 'character') {
    const rows = await db.select().from(characters).where(eq(characters.id, entityId)).limit(1);
    return rows[0]?.name ?? entityId;
  }
  if (entityType === 'universe') {
    const rows = await db.select().from(universes).where(eq(universes.id, entityId)).limit(1);
    return rows[0]?.name ?? entityId;
  }
  return entityId;
}

async function proposeAction(
  conversationId: string,
  action: string,
  summary: string,
  payload: PendingPayload,
): Promise<{ pendingAction: PelyPendingAction; content: string }> {
  const id = randomUUID();
  await db.insert(pelyActionLogs).values({
    id,
    conversationId,
    action,
    summary,
    payloadJson: JSON.stringify(payload),
    status: 'pending',
    createdAt: Date.now(),
  });
  return {
    pendingAction: { actionId: id, summary, danger: false },
    content:
      `Aku akan ${summary}. ` +
      `Konfirmasi dulu ya sebelum aku simpan — kalau setuju, tekan konfirmasi.`,
  };
}

// --- Read handlers -----------------------------------------------------------

// --- Combined-filter work search ------------------------------------------

/** Human-readable description of the applied filters, for the reply. */
function describeFilters(filters: WorkFilters): string {
  const bits: string[] = [];
  if (filters.mediaTypes !== undefined && filters.mediaTypes.length > 0) {
    // Label Title Case (Manga/Manhwa/Manhua), bukan slug mentah.
    bits.push(filters.mediaTypes.map((m) => mediaTypeLabel(m)).join('/'));
  }
  if (filters.originCountries !== undefined && filters.originCountries.length > 0) {
    bits.push(
      `dari ${filters.originCountries.map((c) => originCountryLabel(c)).join('/')}`,
    );
  }
  if (filters.genres !== undefined && filters.genres.length > 0) {
    bits.push(`bergenre ${filters.genres.join(', ')}`);
  }
  if (filters.workStatuses !== undefined && filters.workStatuses.length > 0) {
    if (filters.workStatuses.includes('completed')) bits.push('yang sudah tamat');
    else if (filters.workStatuses.includes('planned')) bits.push('yang masih rencana');
    else bits.push('yang masih ongoing');
  }
  if (filters.progressStatuses !== undefined && filters.progressStatuses.length > 0) {
    if (filters.progressStatuses.includes('completed'))
      bits.push('yang sudah selesai dibaca/ditonton');
    else if (filters.progressStatuses.includes('reading')) bits.push('yang lagi dibaca');
    else if (filters.progressStatuses.includes('watching')) bits.push('yang lagi ditonton');
  }
  if (filters.notFinished === true) bits.push('yang belum selesai');
  return bits.join(' ');
}

/**
 * One query combining media type + genre + status + progress, e.g.
 * "manhwa harem ongoing yang belum gue baca". Every filter is applied
 * against real rows (works + work_genres + reading_progress); an empty
 * result is reported honestly with the filters named, never invented.
 */
async function searchWorksFiltered(detected: DetectedIntent, all: Work[]): Promise<IntentResult> {
  const filters = detected.filters as WorkFilters;
  const [genreRows, progressRows] = await Promise.all([
    db
      .select({ workId: workGenres.workId, name: genres.name })
      .from(workGenres)
      .innerJoin(genres, eq(workGenres.genreId, genres.id)),
    db.select().from(readingProgress),
  ]);
  const genresByWork = new Map<string, string[]>();
  for (const row of genreRows) {
    const list = genresByWork.get(row.workId) ?? [];
    list.push(row.name);
    genresByWork.set(row.workId, list);
  }
  const progressByWork = new Map(progressRows.map((p) => [p.workId, p]));
  const progressWanted =
    filters.progressStatuses ??
    (filters.recommendation === true &&
    filters.notFinished !== true &&
    filters.progressStatuses === undefined
      ? ['planned', 'reading', 'watching']
      : undefined);

  let matches = all.filter((work) => {
    if (
      filters.mediaTypes !== undefined &&
      filters.mediaTypes.length > 0 &&
      !filters.mediaTypes.some((m) => m.toLowerCase() === work.mediaType.toLowerCase())
    ) {
      return false;
    }
    if (
      filters.originCountries !== undefined &&
      filters.originCountries.length > 0 &&
      (work.originCountry === null ||
        !filters.originCountries.includes(work.originCountry))
    ) {
      return false;
    }
    if (filters.genres !== undefined && filters.genres.length > 0) {
      const names = (genresByWork.get(work.id) ?? []).map((g) => g.toLowerCase());
      if (!filters.genres.some((g) => names.includes(g.toLowerCase()))) {
        return false;
      }
    }
    if (
      filters.workStatuses !== undefined &&
      filters.workStatuses.length > 0 &&
      !filters.workStatuses.includes(work.status)
    ) {
      return false;
    }
    const progress = progressByWork.get(work.id);
    if (filters.notFinished === true) {
      if (progress !== undefined && progress.status === 'completed') return false;
    }
    if (progressWanted !== undefined) {
      if (progress === undefined || !progressWanted.includes(progress.status)) {
        return false;
      }
    }
    return true;
  });

  const titleQuery = detected.quoted ?? detected.titleQuery ?? '';
  if (titleQuery !== '') {
    matches = pickByName(matches, (w) => w.title, titleQuery);
  }

  const label = describeFilters(filters);
  const intro = label === '' ? 'karya' : `karya ${label}`;
  if (matches.length === 0) {
    return {
      content:
        `Tidak ada ${intro} di library. ` +
        `Coba longgarkan filternya — misalnya tanpa genre atau tanpa status — ` +
        `atau cek ejaan judulnya ya.`,
    };
  }
  if (matches.length === 1) {
    const work = matches[0];
    if (work === undefined) {
      return { content: `Tidak ada ${intro} di library.` };
    }
    const progress = progressByWork.get(work.id);
    const lines = [
      `${work.title}`,
      `${mediaTypeLabel(work.mediaType)} · status ${STATUS_LABEL[work.status as ProgressStatus] ?? work.status}` +
        (work.releaseYear !== null ? ` · ${work.releaseYear}` : '') +
        (work.author !== '' ? ` · ${work.author}` : '') +
        (work.rating !== null ? ` · rating ${work.rating}/100` : ''),
    ];
    if (work.description !== '') lines.push(truncate(work.description, 240));
    if (progress !== undefined) {
      const bits = [`status ${STATUS_LABEL[progress.status as ProgressStatus] ?? progress.status}`];
      if (progress.currentChapter !== null) bits.push(`chapter ${progress.currentChapter}`);
      if (progress.currentEpisode !== null) bits.push(`episode ${progress.currentEpisode}`);
      if (progress.currentPage !== null) bits.push(`halaman ${progress.currentPage}`);
      lines.push(`Progress: ${bits.join(', ')}.`);
    }
    return {
      content: `Ketemu nih:\n${lines.join('\n')}`,
      links: [workLink(work), { label: 'Tracker', href: '/tracker' }],
    };
  }
  return listText(
    filters.recommendation === true
      ? `Rekomendasi dari library kamu (${intro}):`
      : `Ini ${intro} di library:`,
    matches.map(workLink),
    'Mau lihat yang mana? Sebutkan judulnya.',
  );
}

async function searchWorks(detected: DetectedIntent): Promise<IntentResult> {
  const all = await db.select().from(works).orderBy(asc(works.title));
  if (detected.filters !== undefined) {
    return searchWorksFiltered(detected, all);
  }
  const query = detected.quoted ?? detected.query;
  const matches = pickByName(all, (w) => w.title, query);
  if (query === '' || detected.query === '') {
    return listText(
      'Ini semua karya di library:',
      all.map(workLink),
      'Mau lihat yang mana? Sebutkan judulnya.',
    );
  }
  if (matches.length === 0) {
    const result = noMatch('karya', query);
    // Helpful cross-hint (still real data): same words may match a character.
    const chars = await db.select().from(characters);
    const charMatches = pickByName(chars, (c) => c.name, query);
    if (charMatches.length > 0) {
      result.content += ` Tapi ada karakter yang cocok: ${charMatches
        .slice(0, 3)
        .map((c) => c.name)
        .join(', ')}.`;
      result.links = charMatches.slice(0, 3).map(characterLink);
    }
    return result;
  }
  if (matches.length === 1) {
    const work = matches[0];
    if (work === undefined) return noMatch('karya', query);
    const progressRows = await db
      .select()
      .from(readingProgress)
      .where(eq(readingProgress.workId, work.id))
      .limit(1);
    const progress = progressRows[0];
    const lines = [
      `${work.title}`,
      `${mediaTypeLabel(work.mediaType)} · status ${STATUS_LABEL[work.status as ProgressStatus] ?? work.status}` +
        (work.releaseYear !== null ? ` · ${work.releaseYear}` : '') +
        (work.author !== '' ? ` · ${work.author}` : '') +
        (work.rating !== null ? ` · rating ${work.rating}/100` : ''),
    ];
    if (work.description !== '') lines.push(truncate(work.description, 240));
    if (progress !== undefined) {
      const bits = [`status ${STATUS_LABEL[progress.status as ProgressStatus] ?? progress.status}`];
      if (progress.currentChapter !== null) bits.push(`chapter ${progress.currentChapter}`);
      if (progress.currentEpisode !== null) bits.push(`episode ${progress.currentEpisode}`);
      if (progress.currentPage !== null) bits.push(`halaman ${progress.currentPage}`);
      lines.push(`Progress: ${bits.join(', ')}.`);
    }
    return {
      content: `Ketemu nih:\n${lines.join('\n')}`,
      links: [workLink(work), { label: 'Tracker', href: '/tracker' }],
    };
  }
  return listText(
    `Ada beberapa karya yang cocok dengan '${query}':`,
    matches.map(workLink),
    'Yang mana yang kamu maksud? Sebutkan judul lengkapnya.',
  );
}

async function searchCharacters(detected: DetectedIntent, raw: string): Promise<IntentResult> {
  const all = await db.select().from(characters).orderBy(asc(characters.name));
  const query = detected.quoted ?? detected.query;
  // "karakter dari <karya>": list characters of the mentioned work instead
  // of matching the work title against character names.
  if (/\bdari\b/i.test(raw) && query !== '') {
    const workRows = await db.select().from(works);
    const mentioned = findMentioned(
      workRows.map((w) => ({ id: w.id, name: w.title })),
      query,
    );
    const work = mentioned[0];
    if (work !== undefined) {
      const workRow = workRows.find((w) => w.id === work.id);
      const appearanceRows = await db
        .select()
        .from(characterAppearances)
        .where(eq(characterAppearances.workId, work.id));
      const ids = new Set<string>(appearanceRows.map((a) => a.characterId));
      for (const c of all) {
        if (c.workId === work.id) ids.add(c.id);
      }
      const cast = all.filter((c) => ids.has(c.id));
      if (cast.length === 0) {
        return {
          content: `Aku tidak menemukan karakter dari ${workRow?.title ?? 'karya itu'} di library.`,
          links: workRow !== undefined ? [workLink(workRow)] : [],
        };
      }
      return listText(
        `Karakter dari ${workRow?.title ?? 'karya itu'}:`,
        cast.map(characterLink),
        'Mau lihat siapa? Sebutkan namanya.',
      );
    }
  }
  if (query === '') {
    return listText(
      'Ini semua karakter di library:',
      all.map(characterLink),
      'Mau lihat siapa? Sebutkan namanya.',
    );
  }
  const matches = pickByName(all, (c) => c.name, query);
  if (matches.length === 0) return noMatch('karakter', query);
  if (matches.length === 1) {
    const character = matches[0];
    if (character === undefined) return noMatch('karakter', query);
    const lines = [`${character.name}`];
    if (character.description !== '') {
      lines.push(truncate(character.description, 240));
    }
    if (character.affiliations !== null && character.affiliations.length > 0) {
      lines.push(`Afiliasi: ${character.affiliations.join(', ')}.`);
    }
    if (character.abilities !== null && character.abilities.length > 0) {
      lines.push(`Kemampuan: ${character.abilities.join(', ')}.`);
    }
    const links: PelyLink[] = [characterLink(character)];
    if (character.workId !== null) {
      const workRows = await db.select().from(works).where(eq(works.id, character.workId)).limit(1);
      const work = workRows[0];
      if (work !== undefined) links.push(workLink(work));
    }
    return { content: `Ketemu nih:\n${lines.join('\n')}`, links };
  }
  return listText(
    `Ada beberapa karakter yang cocok dengan '${query}':`,
    matches.map(characterLink),
    'Siapa yang kamu maksud? Sebutkan nama lengkapnya.',
  );
}

async function searchUniverses(detected: DetectedIntent): Promise<IntentResult> {
  const all = await db.select().from(universes).orderBy(asc(universes.name));
  const query = detected.quoted ?? detected.query;
  if (query === '') {
    return listText(
      'Ini semua universe di library:',
      all.map((u) => ({ label: u.name, href: `/universes/${u.id}` })),
      'Mau lihat yang mana?',
    );
  }
  const matches = pickByName(all, (u) => u.name, query);
  if (matches.length === 0) return noMatch('universe', query);
  if (matches.length === 1) {
    const universe = matches[0];
    if (universe === undefined) return noMatch('universe', query);
    const lines = [`${universe.name}`];
    if (universe.description !== '') lines.push(truncate(universe.description, 240));
    const links: PelyLink[] = [{ label: universe.name, href: `/universes/${universe.id}` }];
    if (universe.workId !== null) {
      const workRows = await db.select().from(works).where(eq(works.id, universe.workId)).limit(1);
      const work = workRows[0];
      if (work !== undefined) links.push(workLink(work));
    }
    return { content: `Ketemu nih:\n${lines.join('\n')}`, links };
  }
  return listText(
    `Ada beberapa universe yang cocok dengan '${query}':`,
    matches.map((u) => ({ label: u.name, href: `/universes/${u.id}` })),
    'Yang mana yang kamu maksud?',
  );
}

async function searchEvents(detected: DetectedIntent): Promise<IntentResult> {
  const all = await db.select().from(events).orderBy(asc(events.sortOrder));
  const query = detected.quoted ?? detected.query;
  const matches =
    query === ''
      ? all
      : searchByNameOrBody(
          all.map((e) => ({ id: e.id, name: e.title, body: e.description })),
          query,
        ).map((m) => all.find((e) => e.id === m.id) as Event);
  if (matches.length === 0) return noMatch('event', query);
  if (matches.length === 1) {
    const event = matches[0];
    if (event === undefined) return noMatch('event', query);
    const lines = [`${event.title}`];
    if (event.dateText !== null && event.dateText !== '') {
      lines.push(`Waktu: ${event.dateText}.`);
    }
    if (event.description !== '') lines.push(truncate(event.description, 240));
    return { content: `Ketemu nih:\n${lines.join('\n')}` };
  }
  return listText(
    query === ''
      ? 'Ini semua event di library:'
      : `Ada beberapa event yang cocok dengan '${query}':`,
    matches.map((e) => ({ label: e.title, href: '/tracker' })),
    'Mau lihat yang mana?',
  );
}

async function searchNotes(detected: DetectedIntent): Promise<IntentResult> {
  const all = await db.select().from(notes).orderBy(desc(notes.updatedAt));
  const query = detected.quoted ?? detected.query;
  const matches =
    query === ''
      ? all
      : searchByNameOrBody(
          all.map((n) => ({ id: n.id, name: n.title, body: n.bodyMarkdown })),
          query,
        ).map((m) => all.find((n) => n.id === m.id) as Note);
  if (matches.length === 0) return noMatch('catatan', query);
  if (matches.length === 1) {
    const note = matches[0];
    if (note === undefined) return noMatch('catatan', query);
    const lines = [`${note.title}`];
    if (note.bodyMarkdown !== '') lines.push(truncate(note.bodyMarkdown, 240));
    return {
      content: `Ketemu nih:\n${lines.join('\n')}`,
      links: [{ label: note.title, href: `/notes/${note.id}` }],
    };
  }
  return listText(
    query === ''
      ? 'Ini semua catatan di library:'
      : `Ada beberapa catatan yang cocok dengan '${query}':`,
    matches.map((n) => ({ label: n.title, href: `/notes/${n.id}` })),
    'Mau baca yang mana?',
  );
}

async function searchDiscussions(detected: DetectedIntent): Promise<IntentResult> {
  const all = await db.select().from(discussions).orderBy(desc(discussions.updatedAt));
  const query = detected.quoted ?? detected.query;
  const matches =
    query === ''
      ? all
      : searchByNameOrBody(
          all.map((d) => ({
            id: d.id,
            name: d.title,
            body: `${d.topic} ${d.content}`,
          })),
          query,
        ).map((m) => all.find((d) => d.id === m.id) as Discussion);
  if (matches.length === 0) return noMatch('diskusi', query);
  if (matches.length === 1) {
    const discussion = matches[0];
    if (discussion === undefined) return noMatch('diskusi', query);
    const lines = [`${discussion.title}`];
    if (discussion.topic !== '') lines.push(`Topik: ${discussion.topic}.`);
    if (discussion.content !== '') lines.push(truncate(discussion.content, 240));
    if (discussion.conclusions !== null && discussion.conclusions !== '') {
      lines.push(`Kesimpulan: ${truncate(discussion.conclusions, 160)}`);
    }
    return {
      content: `Ketemu nih:\n${lines.join('\n')}`,
      links: [{ label: discussion.title, href: `/discussions/${discussion.id}` }],
    };
  }
  return listText(
    query === ''
      ? 'Ini semua diskusi di library:'
      : `Ada beberapa diskusi yang cocok dengan '${query}':`,
    matches.map((d) => ({ label: d.title, href: `/discussions/${d.id}` })),
    'Mau baca yang mana?',
  );
}

async function searchTheories(detected: DetectedIntent): Promise<IntentResult> {
  const all = await db.select().from(theories).orderBy(desc(theories.updatedAt));
  const query = detected.quoted ?? detected.query;
  const matches =
    query === ''
      ? all
      : searchByNameOrBody(
          all.map((t) => ({
            id: t.id,
            name: t.title,
            body: `${t.body} ${t.evidence ?? ''}`,
          })),
          query,
        ).map((m) => all.find((t) => t.id === m.id) as Theory);
  if (matches.length === 0) return noMatch('teori', query);
  if (matches.length === 1) {
    const theory = matches[0];
    if (theory === undefined) return noMatch('teori', query);
    const lines = [`${theory.title}`, `Status teori: ${theory.status}.`];
    if (theory.body !== '') lines.push(truncate(theory.body, 240));
    return {
      content: `Ketemu nih:\n${lines.join('\n')}`,
      links: [{ label: theory.title, href: `/theories/${theory.id}` }],
    };
  }
  return listText(
    query === ''
      ? 'Ini semua teori di library:'
      : `Ada beberapa teori yang cocok dengan '${query}':`,
    matches.map((t) => ({ label: t.title, href: `/theories/${t.id}` })),
    'Mau baca yang mana?',
  );
}

async function getProgress(detected: DetectedIntent, raw: string): Promise<IntentResult> {
  const allWorks = await db.select().from(works);
  const mentioned = pickMentioned(allWorks, (w) => w.title, raw);
  const allProgress = await db.select().from(readingProgress);
  const workById = new Map(allWorks.map((w) => [w.id, w]));

  if (mentioned.length > 0) {
    const work = mentioned[0];
    if (work === undefined) {
      return { content: 'Aku tidak menemukan karya yang kamu maksud.' };
    }
    const progress = allProgress.find((p) => p.workId === work.id);
    if (progress === undefined) {
      return {
        content: `Belum ada progress tercatat untuk ${work.title}.`,
        links: [workLink(work), { label: 'Tracker', href: '/tracker' }],
      };
    }
    const bits = [`status ${STATUS_LABEL[progress.status as ProgressStatus] ?? progress.status}`];
    if (progress.currentChapter !== null) bits.push(`chapter ${progress.currentChapter}`);
    if (progress.currentEpisode !== null) bits.push(`episode ${progress.currentEpisode}`);
      if (progress.currentPage !== null) bits.push(`halaman ${progress.currentPage}`);
    if (progress.currentVolume !== null) bits.push(`volume ${progress.currentVolume}`);
    if (progress.currentSeason !== null) bits.push(`season ${progress.currentSeason}`);
    return {
      content: `Progress ${work.title}: ${bits.join(', ')}.`,
      links: [workLink(work), { label: 'Tracker', href: '/tracker' }],
    };
  }

  const active = allProgress.filter((p) => p.status === 'reading' || p.status === 'watching');
  if (active.length === 0) {
    const byStatus = new Map<string, number>();
    for (const p of allProgress) byStatus.set(p.status, (byStatus.get(p.status) ?? 0) + 1);
    const summary = [...byStatus.entries()]
      .map(([s, n]) => `${STATUS_LABEL[s as ProgressStatus] ?? s}: ${n}`)
      .join(', ');
    return {
      content:
        `Saat ini tidak ada yang sedang dibaca atau ditonton.` +
        (summary !== '' ? ` Ringkasannya — ${summary}.` : ''),
      links: [{ label: 'Tracker', href: '/tracker' }],
    };
  }
  const items = active.map((p) => {
    const work = workById.get(p.workId);
    const title = work?.title ?? p.workId;
    const bits = [`status ${STATUS_LABEL[p.status as ProgressStatus] ?? p.status}`];
    if (p.currentChapter !== null) bits.push(`chapter ${p.currentChapter}`);
    if (p.currentEpisode !== null) bits.push(`episode ${p.currentEpisode}`);
    if (p.currentPage !== null) bits.push(`halaman ${p.currentPage}`);
    return { label: `${title} — ${bits.join(', ')}`, href: `/library/${p.workId}` };
  });
  return listText(
    'Yang lagi berjalan:',
    items,
    'Mau update progress salah satunya? Bilang saja, misalnya "update progress Damn Reincarnation sampai chapter 22".',
  );
}

async function getRelationships(detected: DetectedIntent, raw: string): Promise<IntentResult> {
  const allChars = await db.select().from(characters).orderBy(asc(characters.name));
  // Nama disebut langsung ("istri Grid") ketemu lewat pickMentioned; nama
  // pendek ("Leo" saja) butuh searchByName karena pickMentioned menuntut
  // kata pembeda yang panjang.
  let mentioned = pickMentioned(allChars, (c) => c.name, raw);
  if (mentioned.length === 0) {
    const q = detected.quoted ?? detected.query;
    if (q !== '') mentioned = pickByName(allChars, (c) => c.name, q);
  }
  const character = mentioned[0];
  if (character === undefined) {
    return {
      content: 'Pasangan atau istri siapa yang kamu maksud? Sebutkan nama karakternya ya.',
    };
  }
  // Relasi tersimpan satu arah (grid → irene), jadi cek kedua arah dan
  // ambil ujung yang satunya sebagai pasangan.
  const rels = await db
    .select()
    .from(characterRelationships)
    .where(
      or(
        eq(characterRelationships.fromId, character.id),
        eq(characterRelationships.toId, character.id),
      ),
    );
  const byId = new Map(allChars.map((c) => [c.id, c]));
  // Klasifikasi dari label terstruktur (v1.7.8): label = peran lawan
  // terhadap karakter ini (baris incoming dibalik). Naksir sepihak /
  // aspirasi selir / mantan BUKAN partner dan tidak pernah dihitung
  // istri/pacar. Baris lama tanpa label jatuh ke heuristik deskripsi
  // lama ("bukan istri" = pacar; "Istri … nikah" = istri).
  type RelRow = (typeof rels)[number];
  const displayLabelOf = (rel: RelRow): RelationshipLabel | null => {
    if (!isRelationshipLabel(rel.label)) return null;
    return rel.fromId === character.id ? rel.label : inverseLabel(rel.label);
  };
  const legacyKind = (rel: RelRow): 'wife' | 'lover' | 'other' => {
    const lower = (rel.description ?? '').toLowerCase();
    if (lower.includes('bukan istri')) return 'lover';
    if (lower.includes('istri') || lower.includes('nikah')) return 'wife';
    if (lower.includes('pacar') || lower.includes('lover')) return 'lover';
    return 'other';
  };
  const byLabel = (labels: RelationshipLabel[]) =>
    rels.filter((rel) => {
      const label = displayLabelOf(rel);
      return label !== null && labels.includes(label);
    });
  const legacyPartners = rels.filter(
    (rel) => displayLabelOf(rel) === null && rel.type === 'partner',
  );
  const wives = [
    ...byLabel(['wife']),
    ...legacyPartners.filter((rel) => legacyKind(rel) === 'wife'),
  ];
  const husbands = byLabel(['husband']);
  const concubines = byLabel(['concubine']);
  const lovers = [
    ...byLabel(['lover', 'girlfriend', 'boyfriend']),
    ...legacyPartners.filter((rel) => legacyKind(rel) === 'lover'),
  ];
  const fiancees = byLabel(['fiancee', 'fiance']);
  const exes = byLabel(['ex']);
  const crushes = byLabel(['crush_unrequited', 'affection_unconfirmed', 'concubine_aspirant']);
  const others = legacyPartners.filter((rel) => legacyKind(rel) === 'other');
  const partners = [...wives, ...husbands, ...concubines, ...lovers, ...fiancees, ...others];

  // Pertanyaan spesifik selir/mantan/naksir dijawab dari labelnya
  // sendiri — termasuk jawaban nol yang jujur.
  const lowerRaw = raw.toLowerCase();
  const specific: { group: RelRow[]; noun: string } | null = /\bselir\b/.test(lowerRaw)
    ? { group: concubines, noun: 'selir' }
    : /\bmantan\b/.test(lowerRaw)
      ? { group: exes, noun: 'mantan' }
      : /\bnaksir\b/.test(lowerRaw)
        ? { group: crushes, noun: 'yang naksir sepihak / suka tanpa konfirmasi' }
        : null;
  if (specific !== null) {
    if (specific.group.length === 0) {
      return {
        content: `${character.name} tidak punya ${specific.noun} yang tercatat di library.`,
        links: [characterLink(character)],
      };
    }
    const lines = specific.group.map((rel, index) => {
      const otherId = rel.fromId === character.id ? rel.toId : rel.fromId;
      const other = byId.get(otherId);
      const labelId = relationshipLabelId(displayLabelOf(rel));
      return `${index + 1}. ${other?.name ?? otherId}${labelId !== null ? ` (${labelId})` : ''}${rel.description ? ` — ${rel.description}` : ''}`;
    });
    return {
      content: `${character.name} punya ${specific.group.length} ${specific.noun}:\n${lines.join('\n')}`,
      links: specific.group
        .map((rel) => byId.get(rel.fromId === character.id ? rel.toId : rel.fromId))
        .filter((other) => other !== undefined)
        .map((other) => characterLink(other as Character)),
    };
  }

  if (partners.length === 0) {
    return {
      content: `Tidak ada pasangan yang tercatat untuk ${character.name} di library.`,
      links: [characterLink(character)],
    };
  }
  const lines: string[] = [];
  const links: PelyLink[] = [];
  let shown = 0;
  const pushGroup = (group: typeof partners) => {
    for (const rel of group) {
      if (shown >= 8) break;
      const otherId = rel.fromId === character.id ? rel.toId : rel.fromId;
      const other = byId.get(otherId);
      const name = other?.name ?? otherId;
      const labelId = relationshipLabelId(displayLabelOf(rel));
      lines.push(
        `${shown + 1}. ${name}${labelId !== null ? ` (${labelId})` : ''}${rel.description !== null && rel.description !== '' ? ` — ${rel.description}` : ''}`,
      );
      if (other !== undefined) links.push(characterLink(other));
      shown += 1;
    }
  };
  pushGroup(wives);
  pushGroup(husbands);
  pushGroup(concubines);
  pushGroup(fiancees);
  pushGroup(lovers);
  pushGroup(others);
  const extra = partners.length > shown ? `\n…dan ${partners.length - shown} lagi.` : '';
  let intro: string;
  if (
    wives.length > 0 &&
    husbands.length === 0 &&
    concubines.length === 0 &&
    fiancees.length === 0 &&
    lovers.length === 0 &&
    others.length === 0
  ) {
    intro = `${character.name} punya ${wives.length} istri:`;
  } else if (
    wives.length === 0 &&
    husbands.length === 0 &&
    concubines.length === 0 &&
    fiancees.length === 0 &&
    lovers.length > 0 &&
    others.length === 0
  ) {
    intro = `${character.name} belum punya istri yang tercatat di library. Pacarnya ada ${lovers.length}:`;
  } else {
    const parts: string[] = [];
    if (wives.length > 0) parts.push(`${wives.length} istri`);
    if (husbands.length > 0) parts.push(`${husbands.length} suami`);
    if (concubines.length > 0) parts.push(`${concubines.length} selir`);
    if (fiancees.length > 0) parts.push(`${fiancees.length} tunangan`);
    if (lovers.length > 0) parts.push(`${lovers.length} pacar`);
    if (others.length > 0) parts.push(`${others.length} pasangan`);
    intro = `Pasangan ${character.name} yang tercatat (${parts.join(', ')}):`;
  }
  return {
    content: `${intro}\n${lines.join('\n')}${extra}`,
    links,
  };
}

const MONTH_NAMES_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

function formatBirthDateId(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (match === null) return iso;
  const month = MONTH_NAMES_ID[Number.parseInt(match[2] ?? '1', 10) - 1] ?? match[2];
  return `${Number.parseInt(match[3] ?? '1', 10)} ${month} ${match[1]}`;
}

function ageFromBirthDate(iso: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (match === null) return null;
  const now = new Date();
  let age = now.getFullYear() - Number.parseInt(match[1] ?? '0', 10);
  const monthDiff = now.getMonth() + 1 - Number.parseInt(match[2] ?? '1', 10);
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < Number.parseInt(match[3] ?? '1', 10))) {
    age -= 1;
  }
  return age >= 0 && age < 150 ? age : null;
}

/**
 * Bio / tanggal lahir aktor & karakter (v1.7.8). Cari orang dulu
 * (persons, termasuk nama lain), lalu karakter. Hanya field yang
 * benar-benar terisi yang disebut — yang kosong dikatakan belum
 * tercatat, tidak dikarang.
 */
async function getPersonDetail(detected: DetectedIntent, raw: string): Promise<IntentResult> {
  const query = detected.quoted ?? detected.query;
  const [allPersons, allChars] = await Promise.all([
    db.select().from(persons).orderBy(asc(persons.name)),
    db.select().from(characters).orderBy(asc(characters.name)),
  ]);
  let personMatches = pickMentioned(allPersons, (p) => p.name, raw);
  if (personMatches.length === 0 && query !== '') {
    personMatches = pickByName(allPersons, (p) => p.name, query);
  }
  if (personMatches.length === 0 && query !== '') {
    const normalizedQuery = query.toLowerCase().replace(/[^a-z0-9]/g, '');
    personMatches = allPersons.filter((p) =>
      (p.altNames ?? []).some(
        (alias) => alias.toLowerCase().replace(/[^a-z0-9]/g, '') === normalizedQuery,
      ),
    );
  }
  const person = personMatches[0];
  if (person !== undefined) {
    const lines = [person.name];
    if (person.birthDate !== null && person.birthDate !== '') {
      const age = ageFromBirthDate(person.birthDate);
      lines.push(
        `Tanggal lahir: ${formatBirthDateId(person.birthDate)}${age !== null ? ` (umur ${age} tahun)` : ''}.`,
      );
    } else {
      lines.push('Tanggal lahirnya belum tercatat di library.');
    }
    if (person.birthPlace) lines.push(`Tempat lahir: ${person.birthPlace}.`);
    if (person.nationality) lines.push(`Kewarganegaraan: ${person.nationality}.`);
    if (person.occupation) lines.push(`Pekerjaan: ${person.occupation}.`);
    if (person.biography) lines.push(truncate(person.biography, 400));
    else lines.push('Bionya belum ada di library.');
    return {
      content: lines.join('\n'),
      links: [{ label: person.name, href: `/persons/${person.id}` }],
    };
  }
  let charMatches = pickMentioned(allChars, (c) => c.name, raw);
  if (charMatches.length === 0 && query !== '') {
    charMatches = pickByName(allChars, (c) => c.name, query);
  }
  const character = charMatches[0];
  if (character !== undefined) {
    const lines = [character.name];
    if (character.birthDateText) lines.push(`Tanggal lahir: ${character.birthDateText}.`);
    if (character.ageText) lines.push(`Umur: ${character.ageText}.`);
    if (!character.birthDateText && !character.ageText) {
      lines.push('Tanggal lahir/umur karakter ini belum tercatat di library.');
    }
    if (character.gender) lines.push(`Gender: ${character.gender}.`);
    if (character.status) lines.push(`Status: ${character.status}.`);
    if (character.species) lines.push(`Ras: ${character.species}.`);
    if (character.occupationTitle) lines.push(`Pekerjaan/gelar: ${character.occupationTitle}.`);
    if (character.description !== '') lines.push(truncate(character.description, 400));
    return { content: lines.join('\n'), links: [characterLink(character)] };
  }
  return {
    content:
      'Aku tidak menemukan aktor/karakter itu di library. Sebutkan namanya ya, ' +
      'misalnya "tanggal lahir Yang Chao Yue berapa?".',
  };
}

async function getLibraryStats(): Promise<IntentResult> {
  const [
    worksCount,
    charsCount,
    universesCount,
    locationsCount,
    orgsCount,
    eventsCount,
    notesCount,
    theoriesCount,
    discussionsCount,
    collectionsCount,
    progressByStatus,
  ] = await Promise.all([
    db.select({ value: count() }).from(works),
    db.select({ value: count() }).from(characters),
    db.select({ value: count() }).from(universes),
    db.select({ value: count() }).from(locations),
    db.select({ value: count() }).from(organizations),
    db.select({ value: count() }).from(events),
    db.select({ value: count() }).from(notes),
    db.select({ value: count() }).from(theories),
    db.select({ value: count() }).from(discussions),
    db.select({ value: count() }).from(collections),
    db
      .select({ status: readingProgress.status, value: count() })
      .from(readingProgress)
      .groupBy(readingProgress.status),
  ]);
  const n = (rows: { value: number }[]) => rows[0]?.value ?? 0;
  const byStatus = new Map(progressByStatus.map((r) => [r.status, r.value]));
  const progressSummary = PROGRESS_STATUSES.filter((s) => (byStatus.get(s) ?? 0) > 0)
    .map((s) => `${STATUS_LABEL[s]} ${byStatus.get(s)}`)
    .join(', ');
  return {
    content:
      `Di library kamu ada ${n(worksCount)} karya, ${n(charsCount)} karakter, ` +
      `${n(universesCount)} universe, ${n(locationsCount)} lokasi, ${n(orgsCount)} organisasi, ` +
      `${n(eventsCount)} event, ${n(notesCount)} catatan, ${n(theoriesCount)} teori, ` +
      `${n(discussionsCount)} diskusi, dan ${n(collectionsCount)} koleksi.` +
      (progressSummary !== '' ? ` Progress bacaan: ${progressSummary}.` : ''),
    links: [{ label: 'Tracker', href: '/tracker' }],
  };
}

async function findIncompleteData(detected: DetectedIntent, raw: string): Promise<IntentResult> {
  const lower = raw.toLowerCase();
  const wantCover = /cover|gambar/.test(lower);
  const wantDesc = /deskripsi/.test(lower);
  const focusAll = !wantCover && !wantDesc;

  const allWorks = await db.select().from(works);
  const noCover = allWorks.filter((w) => w.coverPath === null || w.coverPath === '');
  const noDesc = allWorks.filter((w) => w.description.trim() === '');
  const allChars = await db.select().from(characters);
  const noPortrait = allChars.filter((c) => c.portraitPath === null || c.portraitPath === '');

  const sections: string[] = [];
  const links: PelyLink[] = [];
  if (focusAll || wantCover) {
    if (noCover.length === 0) {
      sections.push('Semua karya sudah punya cover.');
    } else {
      sections.push(
        `${noCover.length} karya belum punya cover: ${noCover
          .slice(0, 5)
          .map((w) => w.title)
          .join(', ')}${noCover.length > 5 ? `, dan ${noCover.length - 5} lagi` : ''}.`,
      );
      links.push(...noCover.slice(0, 5).map(workLink));
    }
  }
  if (focusAll || wantDesc) {
    if (noDesc.length === 0) {
      sections.push('Semua karya sudah punya deskripsi.');
    } else {
      sections.push(
        `${noDesc.length} karya belum punya deskripsi: ${noDesc
          .slice(0, 5)
          .map((w) => w.title)
          .join(', ')}.`,
      );
      links.push(...noDesc.slice(0, 5).map(workLink));
    }
  }
  if (focusAll) {
    if (noPortrait.length === 0) {
      sections.push('Semua karakter sudah punya portrait.');
    } else {
      sections.push(
        `${noPortrait.length} karakter belum punya portrait: ${noPortrait
          .slice(0, 5)
          .map((c) => c.name)
          .join(', ')}${noPortrait.length > 5 ? `, dan ${noPortrait.length - 5} lagi` : ''}.`,
      );
      links.push(...noPortrait.slice(0, 5).map(characterLink));
    }
  }
  return { content: sections.join(' '), links };
}

async function findDuplicates(): Promise<IntentResult> {
  const dupes: string[] = [];
  const check = <T extends { id: string }>(
    label: string,
    rows: T[],
    getName: (row: T) => string,
  ) => {
    const groups = new Map<string, string[]>();
    for (const row of rows) {
      const key = getName(row).trim().toLowerCase();
      const list = groups.get(key) ?? [];
      list.push(getName(row));
      groups.set(key, list);
    }
    for (const names of groups.values()) {
      if (names.length > 1) dupes.push(`${label} "${names[0]}" (${names.length}x)`);
    }
  };
  const [allWorks, allChars, allCollections] = await Promise.all([
    db.select().from(works),
    db.select().from(characters),
    db.select().from(collections),
  ]);
  check('Karya', allWorks, (w) => w.title);
  check('Karakter', allChars, (c) => c.name);
  check('Koleksi', allCollections, (c) => c.name);
  if (dupes.length === 0) {
    return {
      content:
        'Aku cek judul karya, nama karakter, dan nama koleksi — tidak ada duplikat. Rapi semua.',
    };
  }
  return { content: `Ketemu duplikat:\n${dupes.map((d) => `- ${d}`).join('\n')}` };
}

function helpText(): IntentResult {
  return {
    content:
      'Aku PELY, asisten lokal library kamu. Aku bisa bantu:\n' +
      '• Cari karya, karakter, universe, event, teori, diskusi, atau catatan — contoh: "cari novel Overgeared".\n' +
      '• Tanya pasangan karakter — "istri Grid ada berapa?", "pacar Leo siapa?", atau "selir siapa?".\n' +
      '• Tanya bio/tanggal lahir — "tanggal lahir Yang Chao Yue berapa?" atau "bio Grid".\n' +
      '• Cari karya pakai beberapa filter sekaligus — contoh: "manhwa harem ongoing yang belum gue baca" atau "drama romance yang belum gue tonton".\n' +
      '• Minta rekomendasi — "rekomendasi drama romance yang belum gue tonton".\n' +
      '• Cek progress — "lagi baca apa?" atau "progress Damn Reincarnation".\n' +
      '• Statistik library — "berapa banyak karya di library?".\n' +
      '• Cek data yang belum lengkap — "karya tanpa cover" — atau duplikat — "ada duplikat?".\n' +
      '• Buat catatan, teori, diskusi, update progress, atau tambah ke koleksi — aku minta konfirmasi dulu sebelum menyimpan.\n' +
      'Aku tidak bisa menghapus data; hapus langsung dari halaman terkait ya.',
  };
}

// --- General-search fallback (FTS5) ----------------------------------------
// When no intent matches, PELY does NOT answer UNKNOWN straight away: it
// runs the same FTS5 index /api/search uses over works, characters, wiki
// pages, notes and theories, plus a plain text match over discussions
// (not in the FTS5 index). UNKNOWN is only the answer when that search
// also finds nothing.

const FALLBACK_LINKS: Record<string, (id: string) => string> = {
  work: (id) => `/library/${id}`,
  character: (id) => `/characters/${id}`,
  wiki: (id) => `/wiki/${id}`,
  note: (id) => `/notes/${id}`,
  theory: (id) => `/theories/${id}`,
  discussion: (id) => `/discussions/${id}`,
  universe: (id) => `/universes/${id}`,
  location: (id) => `/locations/${id}`,
  organization: (id) => `/organizations/${id}`,
  // Event detail page exists (EventDetail.tsx); route /events/:id
  // didaftarkan pagi hari bersama router — lihat docs/reports/audit/AUDIT_REPORT.md.
  event: (id) => `/events/${id}`,
};

const FALLBACK_LABELS: Record<string, string> = {
  work: 'karya',
  character: 'karakter',
  wiki: 'wiki',
  note: 'catatan',
  theory: 'teori',
  discussion: 'diskusi',
  universe: 'universe',
  location: 'lokasi',
  organization: 'organisasi',
  event: 'event',
};

const SUGGESTED_QUESTIONS = [
  'manhwa harem ongoing yang belum gue baca',
  'rekomendasi drama romance yang belum gue tonton',
  'lagi baca apa?',
  'istri Grid ada berapa?',
];

export function unknownReply(): IntentResult {
  return {
    content:
      'Hmm, aku belum paham maksudmu, dan aku juga tidak menemukan yang cocok ' +
      'di library. Coba tanya misalnya:\n' +
      SUGGESTED_QUESTIONS.map((q) => `• "${q}"`).join('\n') +
      '\nAtau ketik "bantu" untuk lihat semua yang bisa aku lakukan.',
  };
}

/** FTS5 + discussion search; null when nothing matches anywhere. */
async function fallbackSearch(detected: DetectedIntent, raw: string): Promise<IntentResult | null> {
  const keywords = wordsOf(detected.query !== '' ? detected.query : normalizeText(raw));
  if (keywords.length === 0) return null;
  const matchQuery = keywords.map((word) => `"${word.replace(/"/g, '""')}"`).join(' OR ');
  let ftsRows: { entity_type: unknown; entity_id: unknown; title: unknown }[] = [];
  try {
    ftsRows = sqlite
      .prepare(
        `SELECT entity_type, entity_id, title
           FROM search_fts
          WHERE search_fts MATCH ?
          ORDER BY bm25(search_fts) ASC
          LIMIT 8`,
      )
      .all(matchQuery) as typeof ftsRows;
  } catch {
    ftsRows = [];
  }

  const items: { label: string; href: string }[] = [];
  for (const row of ftsRows) {
    const type = String(row.entity_type ?? '');
    const id = String(row.entity_id ?? '');
    const title = String(row.title ?? '');
    const hrefFor = FALLBACK_LINKS[type];
    if (hrefFor === undefined || title === '') continue;
    items.push({
      label: `${title} (${FALLBACK_LABELS[type] ?? type})`,
      href: hrefFor(id),
    });
  }

  // Discussions are in the FTS5 index since migration 0008, so no
  // separate substring pass: the old extra loop listed a discussion
  // twice whenever it matched both FTS5 and the substring check.
  if (items.length === 0) return null;
  return listText(
    `Yang aku temukan untuk '${detected.query !== '' ? detected.query : raw}':`,
    items.slice(0, 8),
    'Kalau bukan itu yang kamu cari, coba kata kunci lain ya.',
  );
}

function wordsOf(normalized: string): string[] {
  return normalized.split(' ').filter((w) => w !== '');
}

// --- Mutation proposals (step 1 of 2 — nothing is written yet) --------------

async function createNote(
  conversationId: string,
  detected: DetectedIntent,
  raw: string,
): Promise<IntentResult> {
  const allWorks = await db.select().from(works);
  const allChars = await db.select().from(characters);
  const allUniverses = await db.select().from(universes);
  // One entity only: prefer a work match, then a character, then a
  // universe — the body text may mention other names (e.g. a character
  // inside a note about a work), and those must not create ambiguity.
  const candidates: { entityType: string; entityId: string; name: string }[] = [];
  const workMatches = pickMentioned(allWorks, (x) => x.title, raw);
  if (workMatches.length > 0) {
    for (const w of workMatches) {
      candidates.push({ entityType: 'work', entityId: w.id, name: w.title });
    }
  } else {
    const charMatches = pickMentioned(allChars, (x) => x.name, raw);
    if (charMatches.length > 0) {
      for (const c of charMatches) {
        candidates.push({ entityType: 'character', entityId: c.id, name: c.name });
      }
    } else {
      for (const u of pickMentioned(allUniverses, (x) => x.name, raw)) {
        candidates.push({ entityType: 'universe', entityId: u.id, name: u.name });
      }
    }
  }
  if (candidates.length === 0) {
    return {
      content:
        'Catatannya buat karya, karakter, atau universe apa? Sebutkan judul atau namanya ya.',
    };
  }
  const target = candidates[0];
  if (target === undefined) {
    return { content: 'Aku tidak menemukan yang kamu maksud.' };
  }
  if (candidates.length > 1) {
    return listText(
      'Ada beberapa yang cocok:',
      candidates.map((c) => ({
        label: c.name,
        href:
          c.entityType === 'work'
            ? `/library/${c.entityId}`
            : c.entityType === 'character'
              ? `/characters/${c.entityId}`
              : `/universes/${c.entityId}`,
      })),
      'Catatannya buat yang mana? Sebutkan satu saja.',
    );
  }

  const quotedMatches = raw.match(/["“”']([^"“”']+)["“”']/g) ?? [];
  let body = detected.quoted ?? '';
  if (body === '') {
    body = remainderAfter(raw, target.name, [
      'tambah catatan',
      'tambahin catatan',
      'buat catatan',
      'bikin catatan',
      'catatan baru',
      'tulis catatan',
    ]);
  }
  // If the quoted text was the entity name itself, it is not the body.
  if (
    quotedMatches.length > 0 &&
    body !== '' &&
    target.name.toLowerCase().includes(body.toLowerCase())
  ) {
    body = '';
  }
  if (body === '') {
    return {
      content: `Isi catatannya buat ${target.name} apa? Tulis isi catatannya ya.`,
    };
  }
  const title = truncate(body, 40);
  const summary = `menambah catatan "${title}" untuk ${target.name}`;
  const { pendingAction, content } = await proposeAction(conversationId, 'CREATE_NOTE', summary, {
    type: 'CREATE_NOTE',
    entityType: target.entityType,
    entityId: target.entityId,
    title,
    body,
  });
  return { content, pendingAction };
}

async function updateProgress(
  conversationId: string,
  _detected: DetectedIntent,
  raw: string,
): Promise<IntentResult> {
  const allWorks = await db.select().from(works);
  const mentioned = pickMentioned(allWorks, (w) => w.title, raw);
  if (mentioned.length === 0) {
    return {
      content: 'Progress karya apa yang mau diubah? Sebutkan judulnya ya.',
    };
  }
  const work = mentioned[0];
  if (work === undefined) {
    return { content: 'Aku tidak menemukan karya yang kamu maksud.' };
  }
  const numbers = parseProgressNumbers(raw);
  const status = parseStatusWord(raw);
  if (
    status === null &&
    numbers.currentChapter === undefined &&
    numbers.currentEpisode === undefined &&
    numbers.currentVolume === undefined &&
    numbers.currentSeason === undefined &&
    numbers.currentPage === undefined
  ) {
    return {
      content:
        `Mau diubah ke chapter, episode, atau halaman berapa untuk ${work.title}? ` +
        `Atau sebutkan statusnya, misalnya "selesai" atau "lagi baca".`,
    };
  }
  const existing = await db
    .select()
    .from(readingProgress)
    .where(eq(readingProgress.workId, work.id))
    .limit(1);
  const parts: string[] = [];
  if (numbers.currentChapter !== undefined) parts.push(`chapter ${numbers.currentChapter}`);
  if (numbers.currentEpisode !== undefined) parts.push(`episode ${numbers.currentEpisode}`);
  if (numbers.currentVolume !== undefined) parts.push(`volume ${numbers.currentVolume}`);
  if (numbers.currentSeason !== undefined) parts.push(`season ${numbers.currentSeason}`);
  if (numbers.currentPage !== undefined) parts.push(`halaman ${numbers.currentPage}`);
  if (status !== null) parts.push(`status ${STATUS_LABEL[status]}`);
  const summary =
    existing.length === 0
      ? `membuat progress baru untuk ${work.title} (${parts.join(', ')})`
      : `mengubah progress ${work.title} menjadi ${parts.join(', ')}`;
  const payload: PendingPayload = {
    type: 'UPDATE_PROGRESS',
    workId: work.id,
    ...(status !== null ? { status } : {}),
    ...numbers,
  };
  const { pendingAction, content } = await proposeAction(
    conversationId,
    'UPDATE_PROGRESS',
    summary,
    payload,
  );
  return { content, pendingAction, links: [workLink(work)] };
}

async function updateWorkStatus(
  conversationId: string,
  _detected: DetectedIntent,
  raw: string,
): Promise<IntentResult> {
  const allWorks = await db.select().from(works);
  const mentioned = pickMentioned(allWorks, (w) => w.title, raw);
  if (mentioned.length === 0) {
    return {
      content: 'Status karya apa yang mau diubah? Sebutkan judulnya ya.',
    };
  }
  const work = mentioned[0];
  if (work === undefined) {
    return { content: 'Aku tidak menemukan karya yang kamu maksud.' };
  }
  const status = parseStatusWord(raw);
  if (status === null) {
    return {
      content:
        `Mau diubah ke status apa untuk ${work.title}? ` +
        `Pilihannya: rencana, lagi dibaca, lagi ditonton, selesai, dijeda, di-drop, atau ditahan.`,
    };
  }
  const summary = `mengubah status ${work.title} menjadi ${STATUS_LABEL[status]}`;
  const { pendingAction, content } = await proposeAction(
    conversationId,
    'UPDATE_WORK_STATUS',
    summary,
    { type: 'UPDATE_WORK_STATUS', workId: work.id, status },
  );
  return { content, pendingAction, links: [workLink(work)] };
}

async function createTheory(
  conversationId: string,
  detected: DetectedIntent,
  raw: string,
): Promise<IntentResult> {
  const allWorks = await db.select().from(works);
  const mentioned = pickMentioned(allWorks, (w) => w.title, raw);
  if (mentioned.length === 0) {
    return {
      content: 'Teorinya tentang karya apa? Sebutkan judulnya ya.',
    };
  }
  const work = mentioned[0];
  if (work === undefined) {
    return { content: 'Aku tidak menemukan karya yang kamu maksud.' };
  }
  const quotedParts =
    raw.match(/["“”']([^"“”']+)["“”']/g)?.map((q) => q.replace(/["“”']/g, '').trim()) ?? [];
  let title = detected.quoted ?? '';
  if (title === '') {
    title = remainderAfter(raw, work.title, [
      'tambah teori',
      'tambahin teori',
      'buat teori',
      'bikin teori',
      'teori baru',
      'punya teori',
    ]);
  }
  if (title === '') {
    return { content: `Judul teorinya tentang ${work.title} apa?` };
  }
  const body = quotedParts.length > 1 ? (quotedParts[1] ?? '') : '';
  const summary = `menambah teori "${truncate(title, 40)}" untuk ${work.title}`;
  const { pendingAction, content } = await proposeAction(conversationId, 'CREATE_THEORY', summary, {
    type: 'CREATE_THEORY',
    workId: work.id,
    title,
    body,
  });
  return { content, pendingAction, links: [workLink(work)] };
}

async function createDiscussion(
  conversationId: string,
  detected: DetectedIntent,
  raw: string,
): Promise<IntentResult> {
  const allWorks = await db.select().from(works);
  const mentioned = pickMentioned(allWorks, (w) => w.title, raw);
  const work = mentioned[0];
  const quotedParts =
    raw.match(/["“”']([^"“”']+)["“”']/g)?.map((q) => q.replace(/["“”']/g, '').trim()) ?? [];
  let title = detected.quoted ?? '';
  if (title === '' && work !== undefined) {
    title = remainderAfter(raw, work.title, [
      'tambah diskusi',
      'tambahin diskusi',
      'buat diskusi',
      'bikin diskusi',
      'diskusi baru',
      'mulai diskusi',
    ]);
  } else if (title === '') {
    title = remainderAfter(raw, '', [
      'tambah diskusi',
      'tambahin diskusi',
      'buat diskusi',
      'bikin diskusi',
      'diskusi baru',
      'mulai diskusi',
    ]);
  }
  if (title === '') {
    return { content: 'Judul diskusinya apa? Tulis judulnya ya.' };
  }
  const content = quotedParts.length > 1 ? (quotedParts[1] ?? '') : '';
  const summary =
    work !== undefined
      ? `menambah diskusi "${truncate(title, 40)}" untuk ${work.title}`
      : `menambah diskusi "${truncate(title, 40)}"`;
  const { pendingAction, content: reply } = await proposeAction(
    conversationId,
    'CREATE_DISCUSSION',
    summary,
    {
      type: 'CREATE_DISCUSSION',
      workId: work?.id ?? null,
      title,
      topic: title,
      content,
    },
  );
  return {
    content: reply,
    pendingAction,
    links: work !== undefined ? [workLink(work)] : [],
  };
}

async function addToCollection(
  conversationId: string,
  _detected: DetectedIntent,
  raw: string,
): Promise<IntentResult> {
  const allCollections = await db.select().from(collections);
  const collectionMatches = pickMentioned(allCollections, (c) => c.name, raw);
  const collection = collectionMatches[0];
  if (collection === undefined) {
    return listText(
      'Koleksi apa? Yang ada di library:',
      allCollections.map((c) => ({ label: c.name, href: `/collections/${c.id}` })),
      'Sebutkan nama koleksinya ya.',
    );
  }
  const allWorks = await db.select().from(works);
  const allChars = await db.select().from(characters);
  const workMatch = pickMentioned(allWorks, (w) => w.title, raw)[0];
  const charMatch = pickMentioned(allChars, (c) => c.name, raw)[0];
  const entity =
    workMatch !== undefined
      ? { entityType: 'work', entityId: workMatch.id, name: workMatch.title }
      : charMatch !== undefined
        ? { entityType: 'character', entityId: charMatch.id, name: charMatch.name }
        : undefined;
  if (entity === undefined) {
    return {
      content: `Mau menambahkan apa ke koleksi "${collection.name}"? Sebutkan judul karya atau nama karakternya ya.`,
    };
  }
  const existing = await db
    .select()
    .from(collectionItems)
    .where(eq(collectionItems.collectionId, collection.id));
  if (
    existing.some(
      (item) => item.entityType === entity.entityType && item.entityId === entity.entityId,
    )
  ) {
    return {
      content: `${entity.name} sudah ada di koleksi "${collection.name}" kok.`,
      links: [{ label: collection.name, href: `/collections/${collection.id}` }],
    };
  }
  const summary = `menambahkan ${entity.name} ke koleksi "${collection.name}"`;
  const { pendingAction, content } = await proposeAction(
    conversationId,
    'ADD_TO_COLLECTION',
    summary,
    {
      type: 'ADD_TO_COLLECTION',
      collectionId: collection.id,
      entityType: entity.entityType,
      entityId: entity.entityId,
    },
  );
  return {
    content,
    pendingAction,
    links: [{ label: collection.name, href: `/collections/${collection.id}` }],
  };
}

// --- Delete refusal ----------------------------------------------------------

function isDeleteRequest(raw: string): boolean {
  return /\b(hapus|delete|buang|hilangkan)\b/i.test(raw);
}

function refuseDelete(): IntentResult {
  return {
    content:
      'Maaf, aku tidak bisa menghapus data — biar aman, penghapusan dilakukan ' +
      'langsung dari halaman terkait saja ya. Kalau kamu kasih tahu itemnya, ' +
      'aku bisa carikan halamannya.',
  };
}

// --- Entry points ------------------------------------------------------------

async function executeIntent(
  conversationId: string,
  detected: DetectedIntent,
  raw: string,
): Promise<IntentResult> {
  switch (detected.intent) {
    case 'SEARCH_WORK':
      return searchWorks(detected);
    case 'SEARCH_CHARACTER':
      return searchCharacters(detected, raw);
    case 'SEARCH_UNIVERSE':
      return searchUniverses(detected);
    case 'SEARCH_EVENT':
      return searchEvents(detected);
    case 'SEARCH_NOTE':
      return searchNotes(detected);
    case 'SEARCH_DISCUSSION':
      return searchDiscussions(detected);
    case 'SEARCH_THEORY':
      return searchTheories(detected);
    case 'GET_PROGRESS':
      return getProgress(detected, raw);
    case 'GET_RELATIONSHIPS':
      return getRelationships(detected, raw);
    case 'GET_PERSON_DETAIL':
      return getPersonDetail(detected, raw);
    case 'GET_LIBRARY_STATS':
      return getLibraryStats();
    case 'FIND_INCOMPLETE_DATA':
      return findIncompleteData(detected, raw);
    case 'FIND_DUPLICATES':
      return findDuplicates();
    case 'HELP':
      return helpText();
    case 'CREATE_NOTE':
      return createNote(conversationId, detected, raw);
    case 'UPDATE_PROGRESS':
      return updateProgress(conversationId, detected, raw);
    case 'UPDATE_WORK_STATUS':
      return updateWorkStatus(conversationId, detected, raw);
    case 'CREATE_THEORY':
      return createTheory(conversationId, detected, raw);
    case 'CREATE_DISCUSSION':
      return createDiscussion(conversationId, detected, raw);
    case 'ADD_TO_COLLECTION':
      return addToCollection(conversationId, detected, raw);
    case 'UNKNOWN':
    default:
      return unknownReply();
  }
}

/**
 * Handle one user message: detect intent, run it against the library, and
 * render the reply through the local provider. Mutations only ever produce
 * a pendingAction here — nothing is written until confirm.
 */
export async function handlePelyMessage(
  conversationId: string,
  message: string,
): Promise<AIResponse> {
  const detected = detectIntent(message);
  const deleteRequest = isDeleteRequest(message);
  let intent: string = deleteRequest ? 'UNKNOWN' : detected.intent;
  let result: IntentResult;
  if (deleteRequest) {
    result = refuseDelete();
  } else if (detected.intent === 'UNKNOWN') {
    // Fallback first: general FTS5 search before admitting defeat.
    const found = await fallbackSearch(detected, message);
    if (found !== null) {
      result = found;
      intent = 'SEARCH_FALLBACK';
    } else {
      result = unknownReply();
    }
  } else {
    result = await executeIntent(conversationId, detected, message);
  }
  const provider = new LocalProvider();
  return provider.generateResponse({
    conversationId,
    message,
    context: {
      intent,
      entities: result.entities ?? {},
      data: {
        content: result.content,
        links: result.links ?? [],
        pendingAction: result.pendingAction ?? null,
      },
    },
  });
}

// --- Pending-action execution (step 2 of 2 — only via confirm) --------------

export async function findActionLog(
  conversationId: string,
  actionId: string,
): Promise<PelyActionLog | undefined> {
  const rows = await db
    .select()
    .from(pelyActionLogs)
    .where(eq(pelyActionLogs.id, actionId))
    .limit(1);
  const row = rows[0];
  if (row === undefined || row.conversationId !== conversationId) return undefined;
  return row;
}

export async function setActionStatus(
  actionId: string,
  status: 'executed' | 'cancelled',
): Promise<void> {
  await db.update(pelyActionLogs).set({ status }).where(eq(pelyActionLogs.id, actionId));
}

/**
 * Execute a pending action (already confirmed by the user). Validates the
 * stored payload with Zod first; throws on an invalid/unknown payload so
 * the route can answer 500 instead of writing garbage.
 */
export async function executePendingAction(
  actionLog: PelyActionLog,
): Promise<{ content: string; links: PelyLink[] }> {
  let parsedJson: unknown = null;
  try {
    parsedJson = actionLog.payloadJson === null ? null : JSON.parse(actionLog.payloadJson);
  } catch {
    parsedJson = null;
  }
  const parsed = pendingPayloadSchema.safeParse(parsedJson);
  if (!parsed.success) {
    throw new Error(`invalid pending action payload for ${actionLog.id}`);
  }
  const payload = parsed.data;
  const now = Date.now();

  switch (payload.type) {
    case 'CREATE_NOTE': {
      const id = randomUUID();
      const name = await entityDisplayName(payload.entityType, payload.entityId);
      await db.insert(notes).values({
        id,
        entityType: payload.entityType,
        entityId: payload.entityId,
        title: payload.title,
        bodyMarkdown: payload.body,
        tags: null,
        createdAt: now,
        updatedAt: now,
      });
      await logActivity('create', 'note', id, { via: 'pely' });
      return {
        content: `Sudah aku simpan catatan "${payload.title}" untuk ${name}.`,
        links: [{ label: payload.title, href: `/notes/${id}` }],
      };
    }
    case 'UPDATE_PROGRESS': {
      const workRows = await db.select().from(works).where(eq(works.id, payload.workId)).limit(1);
      const work = workRows[0];
      if (work === undefined) throw new Error(`work ${payload.workId} not found`);
      const existing = await db
        .select()
        .from(readingProgress)
        .where(eq(readingProgress.workId, payload.workId))
        .limit(1);
      const existingRow = existing[0];
      // Gate + lock Selesai (v1.8.16, P1-1): sama seperti
      // PATCH /api/progress — menuju `completed` hanya bila gate
      // lolos; posisi baris yang sudah `completed` terkunci.
      if (existingRow !== undefined && existingRow.status === 'completed') {
        if (progressPositionChangeRequested(existingRow, payload)) {
          throw new PelyProgressLockedError();
        }
      } else if (payload.status === 'completed') {
        const incomplete = await getIncompleteReport(payload.workId);
        if (incomplete !== null) throw new PelyGateError(incomplete);
      }
      const patch: {
        status?: ProgressStatus;
        currentChapter?: number;
        currentEpisode?: number;
        currentVolume?: number;
        currentSeason?: number;
        currentPage?: number;
        updatedAt: number;
      } = { updatedAt: now };
      if (payload.status !== undefined) patch.status = payload.status;
      if (payload.currentChapter !== undefined) patch.currentChapter = payload.currentChapter;
      if (payload.currentEpisode !== undefined) patch.currentEpisode = payload.currentEpisode;
      if (payload.currentVolume !== undefined) patch.currentVolume = payload.currentVolume;
      if (payload.currentSeason !== undefined) patch.currentSeason = payload.currentSeason;
      if (payload.currentPage !== undefined) patch.currentPage = payload.currentPage;
      let progressId: string;
      if (existing.length > 0 && existing[0] !== undefined) {
        progressId = existing[0].id;
        await db.update(readingProgress).set(patch).where(eq(readingProgress.id, progressId));
      } else {
        progressId = randomUUID();
        await db.insert(readingProgress).values({
          id: progressId,
          workId: payload.workId,
          status: payload.status ?? 'reading',
          currentChapter: payload.currentChapter ?? null,
          currentEpisode: payload.currentEpisode ?? null,
          currentVolume: payload.currentVolume ?? null,
          currentSeason: payload.currentSeason ?? null,
          currentPage: payload.currentPage ?? null,
          startedAt: null,
          completedAt: null,
          rating: null,
          notes: null,
          createdAt: now,
          updatedAt: now,
        });
      }
      if (payload.status !== undefined) {
        await syncWorkStatusFromProgress(payload.workId, payload.status);
      }
      await logActivity('update', 'reading_progress', progressId, { via: 'pely' });
      const bits: string[] = [];
      if (payload.currentChapter !== undefined) bits.push(`chapter ${payload.currentChapter}`);
      if (payload.currentEpisode !== undefined) bits.push(`episode ${payload.currentEpisode}`);
      if (payload.currentPage !== undefined) bits.push(`halaman ${payload.currentPage}`);
      if (payload.status !== undefined) bits.push(`status ${STATUS_LABEL[payload.status]}`);
      return {
        content: `Progress ${work.title} sudah diubah${bits.length > 0 ? `: ${bits.join(', ')}` : ''}.`,
        links: [workLink(work), { label: 'Tracker', href: '/tracker' }],
      };
    }
    case 'UPDATE_WORK_STATUS': {
      const workRows = await db.select().from(works).where(eq(works.id, payload.workId)).limit(1);
      const work = workRows[0];
      if (work === undefined) throw new Error(`work ${payload.workId} not found`);
      // Gate Selesai (v1.8.16, P1-1): "tandai selesai" lewat PELY
      // dicek gate seperti jalur lainnya.
      if (payload.status === 'completed' && work.status !== 'completed') {
        const incomplete = await getIncompleteReport(payload.workId);
        if (incomplete !== null) throw new PelyGateError(incomplete);
      }
      const existing = await db
        .select()
        .from(readingProgress)
        .where(eq(readingProgress.workId, payload.workId))
        .limit(1);
      if (existing.length > 0 && existing[0] !== undefined) {
        await db
          .update(readingProgress)
          .set({ status: payload.status, updatedAt: now })
          .where(eq(readingProgress.id, existing[0].id));
      } else {
        await db.insert(readingProgress).values({
          id: randomUUID(),
          workId: payload.workId,
          status: payload.status,
          currentChapter: null,
          currentEpisode: null,
          currentVolume: null,
          currentSeason: null,
          currentPage: null,
          startedAt: null,
          completedAt: null,
          rating: null,
          notes: null,
          createdAt: now,
          updatedAt: now,
        });
      }
      await db
        .update(works)
        .set({ status: payload.status, updatedAt: now })
        .where(eq(works.id, payload.workId));
      await logActivity('update', 'work', payload.workId, {
        via: 'pely',
        status: payload.status,
      });
      return {
        content: `Status ${work.title} sekarang ${STATUS_LABEL[payload.status]}.`,
        links: [workLink(work), { label: 'Tracker', href: '/tracker' }],
      };
    }
    case 'CREATE_THEORY': {
      const id = randomUUID();
      const workRows = await db.select().from(works).where(eq(works.id, payload.workId)).limit(1);
      const work = workRows[0];
      if (work === undefined) throw new Error(`work ${payload.workId} not found`);
      await db.insert(theories).values({
        id,
        workId: payload.workId,
        title: payload.title,
        body: payload.body,
        status: 'open',
        evidence: null,
        counterarguments: null,
        createdAt: now,
        updatedAt: now,
      });
      await logActivity('create', 'theory', id, { via: 'pely' });
      return {
        content: `Teori "${payload.title}" sudah aku simpan untuk ${work.title}.`,
        links: [{ label: payload.title, href: `/theories/${id}` }],
      };
    }
    case 'CREATE_DISCUSSION': {
      const id = randomUUID();
      await db.insert(discussions).values({
        id,
        title: payload.title,
        dateText: null,
        workId: payload.workId,
        topic: payload.topic,
        content: payload.content,
        conclusions: null,
        unresolved: null,
        source: null,
        createdAt: now,
        updatedAt: now,
      });
      await logActivity('create', 'discussion', id, { via: 'pely' });
      const workName =
        payload.workId === null
          ? null
          : ((await db.select().from(works).where(eq(works.id, payload.workId)).limit(1))[0]
              ?.title ?? null);
      return {
        content: `Diskusi "${payload.title}" sudah aku simpan${workName !== null ? ` untuk ${workName}` : ''}.`,
        links: [{ label: payload.title, href: `/discussions/${id}` }],
      };
    }
    case 'ADD_TO_COLLECTION': {
      const collectionRows = await db
        .select()
        .from(collections)
        .where(eq(collections.id, payload.collectionId))
        .limit(1);
      const collection = collectionRows[0];
      if (collection === undefined) {
        throw new Error(`collection ${payload.collectionId} not found`);
      }
      const name = await entityDisplayName(payload.entityType, payload.entityId);
      const existing = await db
        .select()
        .from(collectionItems)
        .where(eq(collectionItems.collectionId, payload.collectionId));
      if (
        existing.some(
          (item) => item.entityType === payload.entityType && item.entityId === payload.entityId,
        )
      ) {
        return {
          content: `${name} sudah ada di koleksi "${collection.name}" kok.`,
          links: [{ label: collection.name, href: `/collections/${collection.id}` }],
        };
      }
      const id = randomUUID();
      await db.insert(collectionItems).values({
        id,
        collectionId: payload.collectionId,
        entityType: payload.entityType,
        entityId: payload.entityId,
        createdAt: now,
      });
      await logActivity('create', 'collection_item', id, { via: 'pely' });
      return {
        content: `Sudah aku tambahkan ${name} ke koleksi "${collection.name}".`,
        links: [{ label: collection.name, href: `/collections/${collection.id}` }],
      };
    }
  }
}
