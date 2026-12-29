import type { ProgressStatus } from '@pfl/shared';
import { PROGRESS_STATUSES } from '@pfl/shared';
import type { ListPage } from './knowledge';
import { request, type Work } from './works';

/**
 * Tipe + API client Fase 5 (Progress/Tracker) dan Fase 6
 * (Notes/Discussions/Global Search).
 *
 * Bentuk tipe mengikuti skema DB di apps/api/src/db/schema.ts dan kontrak
 * endpoint Fase 5/6 (respons list { items, total, page, limit, totalPages }
 * seperti endpoint lain). Field `workTitle`/`work` bersifat opsional: API
 * boleh meng-embed judul karya terkait atau tidak — halaman mengambil nama
 * dari field itu bila ada, dan dari list works bila tidak.
 *
 * Catatan ketidaksesuaian dengan packages/shared (sengaja, mengikuti pola
 * works.ts/knowledge.ts — packages/shared TIDAK diubah):
 * - `Note` di shared memakai `body`; DB memakai `bodyMarkdown`. Di sini
 *   `bodyMarkdown` yang utama, `body` diterima sebagai fallback lewat
 *   `noteBody()`.
 * - `Progress` di shared memakai field `note` (tunggal); DB memakai
 *   `notes`. Di sini `notes` yang utama, `note` fallback lewat
 *   `progressNotes()`.
 * - `Discussion` di shared memakai `body`/`sourceUrl`/`tags`; DB memakai
 *   `content`/`topic`/`conclusions`/`unresolved`/`dateText`/`source`.
 *   Di sini bentuk DB yang dipakai.
 */

export type { ListPage };

function buildQuery(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }
  const query = search.toString();
  return query ? `?${query}` : '';
}

/** Normalisasi respons list: terima envelope { items, ... } atau array polos. */
function normalizePage<T>(data: unknown): ListPage<T> {
  if (Array.isArray(data)) {
    return { items: data as T[], total: data.length, page: 1, limit: data.length };
  }
  const page = data as ListPage<T>;
  return {
    items: Array.isArray(page.items) ? page.items : [],
    total: typeof page.total === 'number' ? page.total : (page.items?.length ?? 0),
    page: typeof page.page === 'number' ? page.page : 1,
    limit: typeof page.limit === 'number' ? page.limit : 20,
    totalPages: page.totalPages,
  };
}

async function list<T>(path: string): Promise<ListPage<T>> {
  const data = await request<unknown>(path);
  return normalizePage<T>(data);
}

export interface LinkedWork {
  id: string;
  title: string;
}

/* ------------------------------------------------------------------ */
/* Progress / Tracker                                                  */
/* ------------------------------------------------------------------ */

export interface Progress {
  id: string;
  workId: string;
  status: ProgressStatus;
  currentChapter?: number | null;
  currentEpisode?: number | null;
  currentVolume?: number | null;
  currentSeason?: number | null;
  currentPage?: number | null;
  /** Rating skala 0-100 (kontrak Phase 5, sama seperti Work). */
  rating?: number | null;
  /** Catatan progress — kolom DB `notes`. */
  notes?: string | null;
  /** Fallback bila API mengembalikan bentuk shared (`note`). */
  note?: string | null;
  startedAt?: number | string | null;
  completedAt?: number | string | null;
  workTitle?: string | null;
  work?: LinkedWork | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProgressInput {
  workId: string;
  status: ProgressStatus;
  currentChapter?: number;
  currentEpisode?: number;
  currentVolume?: number;
  currentSeason?: number;
  currentPage?: number;
  rating?: number;
  notes?: string;
}

export function listProgress(params: {
  workId?: string;
  status?: string;
  sort?: 'newest' | 'oldest';
  page?: number;
  limit?: number;
}): Promise<ListPage<Progress>> {
  return list<Progress>(`/progress${buildQuery(params)}`);
}

export function getProgress(id: string): Promise<Progress> {
  return request<Progress>(`/progress/${encodeURIComponent(id)}`);
}

export function getProgressByWork(workId: string): Promise<Progress> {
  return request<Progress>(`/progress/work/${encodeURIComponent(workId)}`);
}

export function createProgress(input: ProgressInput): Promise<Progress> {
  return request<Progress>('/progress', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function updateProgress(id: string, input: Partial<ProgressInput>): Promise<Progress> {
  return request<Progress>(`/progress/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function deleteProgress(id: string): Promise<void> {
  await request<void>(`/progress/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** Catatan progress, apa pun bentuk field yang dikembalikan API. */
export function progressNotes(progress: Progress): string {
  return progress.notes ?? progress.note ?? '';
}

/** Judul karya dari sebuah progress, apa pun bentuk embed API. */
export function progressWorkTitle(progress: Progress, works?: Work[]): string {
  if (progress.work?.title) return progress.work.title;
  if (progress.workTitle) return progress.workTitle;
  if (works) {
    return works.find((work) => work.id === progress.workId)?.title ?? progress.workId;
  }
  return progress.workId;
}

/**
 * % progress sebuah karya dari posisi saat ini vs total karya.
 * Prioritas: chapter dulu, lalu episode, volume, season — yang ada
 * totalnya. Mengembalikan null bila tidak ada total (tampil seperti
 * semula, tanpa %), bila total 0 (hindari bagi-nol), atau bila posisi
 * saat ini tidak tercatat. Hasil dibulatkan dan dibatasi 0–100.
 */
export function workProgressPercent(
  current: {
    currentChapter?: number | null;
    currentEpisode?: number | null;
    currentVolume?: number | null;
    currentSeason?: number | null;
    currentPage?: number | null;
  },
  totals: {
    totalChapter?: number | null;
    totalEpisode?: number | null;
    totalVolume?: number | null;
    totalSeason?: number | null;
    totalPage?: number | null;
  },
): number | null {
  const pairs: Array<[number | null | undefined, number | null | undefined]> = [
    [current.currentChapter, totals.totalChapter],
    [current.currentEpisode, totals.totalEpisode],
    [current.currentVolume, totals.totalVolume],
    [current.currentSeason, totals.totalSeason],
    [current.currentPage, totals.totalPage],
  ];
  for (const [value, total] of pairs) {
    if (value === null || value === undefined) continue;
    if (total === null || total === undefined || total <= 0) continue;
    return Math.min(100, Math.max(0, Math.round((value / total) * 100)));
  }
  return null;
}

/** Label status progress + kelas badge-nya. */
export function progressStatusMeta(status: ProgressStatus): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case 'reading':
      return {
        label: 'Lagi Dibaca',
        badgeClass: 'bg-blue-100 text-blue-800 dark:bg-blue-900/50 dark:text-blue-300',
      };
    case 'watching':
      return {
        label: 'Lagi Ditonton',
        badgeClass: 'bg-violet-100 text-violet-800 dark:bg-violet-900/50 dark:text-violet-300',
      };
    case 'completed':
      return {
        label: 'Selesai',
        badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
      };
    case 'paused':
      return {
        label: 'Ditahan',
        badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300',
      };
    case 'dropped':
      return {
        label: 'Di-drop',
        badgeClass: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300',
      };
    case 'on_hold':
      return {
        label: 'Ditahan',
        badgeClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
      };
    case 'planned':
    default:
      return {
        label: 'Rencana',
        badgeClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
      };
  }
}

export { PROGRESS_STATUSES };

/** Jenis posisi progress per media (v1.7.8). */
export type ProgressUnit = 'episode' | 'chapter' | 'page';

export function progressUnitForMedia(mediaType: string): ProgressUnit {
  if (['drama', 'anime', 'series', 'movie'].includes(mediaType)) return 'episode';
  if (['novel', 'light_novel'].includes(mediaType)) return 'page';
  return 'chapter';
}

export const PROGRESS_UNIT_LABEL: Record<ProgressUnit, string> = {
  episode: 'Episode',
  chapter: 'Chapter',
  page: 'Halaman',
};

/**
 * Status yang ditawarkan per media: drama/anime/series/film =
 * Watching (bukan Reading), sisanya Reading. Status lain sama.
 */
export function progressStatusesForMedia(mediaType: string): ProgressStatus[] {
  const active: ProgressStatus =
    progressUnitForMedia(mediaType) === 'episode' ? 'watching' : 'reading';
  return ['planned', active, 'completed', 'on_hold', 'dropped'];
}

/* ------------------------------------------------------------------ */
/* Progress history + Goals (migrasi 0006)                             */
/* ------------------------------------------------------------------ */

/** Satu snapshot riwayat progress (append-only, terbaru dulu). */
export interface ProgressHistoryItem {
  id: string;
  progressId: string;
  chapter?: number | null;
  episode?: number | null;
  volume?: number | null;
  season?: number | null;
  page?: number | null;
  status: string;
  note?: string | null;
  createdAt?: number | string;
}

export function getProgressHistory(
  progressId: string,
  params: { page?: number; limit?: number } = {},
): Promise<ListPage<ProgressHistoryItem>> {
  return list<ProgressHistoryItem>(
    `/progress/${encodeURIComponent(progressId)}/history${buildQuery(params)}`,
  );
}

export function listProgressHistory(
  params: {
    progressId?: string;
    since?: number;
    until?: number;
    page?: number;
    limit?: number;
  } = {},
): Promise<ListPage<ProgressHistoryItem>> {
  return list<ProgressHistoryItem>(`/progress/history${buildQuery(params)}`);
}

export type GoalKind = 'chapters_per_week' | 'episodes_per_week' | 'works_per_month' | 'custom';

export const GOAL_KINDS: { value: GoalKind; label: string; period: 'week' | 'month' }[] = [
  { value: 'chapters_per_week', label: 'Chapter per minggu', period: 'week' },
  { value: 'episodes_per_week', label: 'Episode per minggu', period: 'week' },
  { value: 'works_per_month', label: 'Karya selesai per bulan', period: 'month' },
  { value: 'custom', label: 'Target custom', period: 'week' },
];

export interface Goal {
  id: string;
  kind: GoalKind;
  targetValue: number;
  period: 'week' | 'month';
  workId?: string | null;
  createdAt?: number | string;
  updatedAt?: number | string;
}

export interface GoalInput {
  kind: GoalKind;
  targetValue: number;
  period?: 'week' | 'month';
  workId?: string;
}

export function goalKindLabel(kind: GoalKind): string {
  return GOAL_KINDS.find((entry) => entry.value === kind)?.label ?? kind;
}

export async function listGoals(): Promise<Goal[]> {
  const data = await request<unknown>('/goals');
  return Array.isArray(data) ? (data as Goal[]) : [];
}

export function createGoal(input: GoalInput): Promise<Goal> {
  return request<Goal>('/goals', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function deleteGoal(id: string): Promise<void> {
  await request<void>(`/goals/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/* ------------------------------------------------------------------ */
/* Progress stats (Dashboard)                                          */
/* ------------------------------------------------------------------ */

export interface ProgressStats {
  /** Jumlah karya yang di-track. */
  totalTracked: number;
  /** Jumlah per status progress. */
  byStatus: Partial<Record<ProgressStatus, number>>;
  /** Total chapter yang sudah dibaca (semua progress). */
  totalChapters: number;
  /** Total episode yang sudah ditonton (semua progress). */
  totalEpisodes: number;
  /** Jumlah progress yang punya rating. */
  ratedCount: number;
  /** Rata-rata rating 0-100 dari progress yang punya rating; null bila belum ada. */
  averageRating: number | null;
}

interface RawProgressStats {
  totalTracked?: number;
  total?: number;
  byStatus?: Partial<Record<string, number>>;
  perStatus?: Partial<Record<string, number>>;
  totalChapters?: number;
  /** Nama field nyata API /api/progress/stats. */
  totalChaptersRead?: number;
  totalEpisodes?: number;
  /** Nama field nyata API /api/progress/stats. */
  totalEpisodesWatched?: number;
  ratedCount?: number;
  averageRating?: number | null;
  avgRating?: number | null;
}

/** Normalisasi statistik progress — terima beberapa varian nama field. */
export function normalizeProgressStats(data: unknown): ProgressStats {
  const raw = (data ?? {}) as RawProgressStats;
  const byStatusRaw = raw.byStatus ?? raw.perStatus ?? {};
  const byStatus: Partial<Record<ProgressStatus, number>> = {};
  for (const [key, value] of Object.entries(byStatusRaw)) {
    if (typeof value === 'number' && (PROGRESS_STATUSES as readonly string[]).includes(key)) {
      byStatus[key as ProgressStatus] = value;
    }
  }
  const totalTracked =
    raw.totalTracked ?? raw.total ?? Object.values(byStatus).reduce((a, b) => a + b, 0);
  return {
    totalTracked,
    byStatus,
    totalChapters: raw.totalChapters ?? raw.totalChaptersRead ?? 0,
    totalEpisodes: raw.totalEpisodes ?? raw.totalEpisodesWatched ?? 0,
    ratedCount: raw.ratedCount ?? 0,
    averageRating: raw.averageRating ?? raw.avgRating ?? null,
  };
}

export async function getProgressStats(): Promise<ProgressStats> {
  const data = await request<unknown>('/progress/stats');
  return normalizeProgressStats(data);
}

/* ------------------------------------------------------------------ */
/* Notes                                                               */
/* ------------------------------------------------------------------ */

export const NOTE_ENTITY_TYPES = ['work', 'character', 'universe'] as const;
export type NoteEntityType = (typeof NOTE_ENTITY_TYPES)[number];

export interface Note {
  id: string;
  entityType: string;
  entityId: string;
  title: string;
  /** Konten markdown — kolom DB `bodyMarkdown`. */
  bodyMarkdown: string;
  /** Fallback bila API mengembalikan bentuk shared (`body`). */
  body?: string | null;
  /** Kaitan karya — diisi API atau diturunkan dari entityType/entityId. */
  workId?: string | null;
  workTitle?: string | null;
  work?: LinkedWork | null;
  tags?: string[] | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface NoteInput {
  title: string;
  bodyMarkdown: string;
  entityType: NoteEntityType;
  entityId: string;
  tags?: string[];
}

export function listNotes(params: {
  q?: string;
  entityType?: string;
  entityId?: string;
  workId?: string;
  page?: number;
  limit?: number;
}): Promise<ListPage<Note>> {
  return list<Note>(`/notes${buildQuery(params)}`);
}

export function getNote(id: string): Promise<Note> {
  return request<Note>(`/notes/${encodeURIComponent(id)}`);
}

export function createNote(input: NoteInput): Promise<Note> {
  return request<Note>('/notes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function updateNote(id: string, input: Partial<NoteInput>): Promise<Note> {
  return request<Note>(`/notes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function deleteNote(id: string): Promise<void> {
  await request<void>(`/notes/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** Isi markdown catatan, apa pun bentuk field yang dikembalikan API. */
export function noteBody(note: Note): string {
  return note.bodyMarkdown ?? note.body ?? '';
}

/**
 * Id karya yang dikaitkan dengan catatan — dari field workId, atau dari
 * entityType/entityId bila catatannya menempel ke sebuah karya.
 */
export function noteWorkId(note: Note): string | null {
  if (note.workId) return note.workId;
  if (note.entityType === 'work') return note.entityId;
  return null;
}

/** Label jenis entitas yang ditempeli catatan. */
export function noteEntityLabel(entityType: string): string {
  switch (entityType) {
    case 'work':
      return 'Karya';
    case 'character':
      return 'Karakter';
    case 'universe':
      return 'Universe';
    default:
      return entityType;
  }
}

/* ------------------------------------------------------------------ */
/* Discussions (arsip manual)                                          */
/* ------------------------------------------------------------------ */

export interface Discussion {
  id: string;
  title: string;
  /** Topik diskusi, mis. "Riset web" / "Teori" / "Q&A". */
  topic: string;
  /** Isi diskusi (teks biasa, bukan markdown). */
  content: string;
  dateText?: string | null;
  workId?: string | null;
  conclusions?: string | null;
  unresolved?: string | null;
  source?: string | null;
  workTitle?: string | null;
  work?: LinkedWork | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface DiscussionInput {
  title: string;
  topic: string;
  content: string;
  workId?: string;
  dateText?: string;
  conclusions?: string;
  unresolved?: string;
  source?: string;
}

export function listDiscussions(params: {
  q?: string;
  workId?: string;
  page?: number;
  limit?: number;
}): Promise<ListPage<Discussion>> {
  return list<Discussion>(`/discussions${buildQuery(params)}`);
}

export function getDiscussion(id: string): Promise<Discussion> {
  return request<Discussion>(`/discussions/${encodeURIComponent(id)}`);
}

export function createDiscussion(input: DiscussionInput): Promise<Discussion> {
  return request<Discussion>('/discussions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function updateDiscussion(id: string, input: Partial<DiscussionInput>): Promise<Discussion> {
  return request<Discussion>(`/discussions/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function deleteDiscussion(id: string): Promise<void> {
  await request<void>(`/discussions/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/* ------------------------------------------------------------------ */
/* Global Search                                                       */
/* ------------------------------------------------------------------ */

export type SearchEntityType =
  'work' | 'character' | 'wiki' | 'note' | 'theory' | 'discussion' | 'universe' | 'event';

export interface SearchResult {
  entityType: string;
  id: string;
  title: string;
  snippet?: string | null;
  rank?: number | null;
}

export interface SearchResponse {
  results: SearchResult[];
  total?: number;
}

/**
 * Tipe entity yang didukung /api/search — HARUS sama persis dengan
 * ALLOWED_TYPES di apps/api/src/routes/search.ts; tipe lain ditolak API
 * dengan 400. Discussions dan universes tidak masuk indeks FTS.
 */
export const SEARCH_TYPES: { value: string; label: string }[] = [
  { value: 'work', label: 'Karya' },
  { value: 'character', label: 'Karakter' },
  { value: 'wiki', label: 'Wiki' },
  { value: 'note', label: 'Notes' },
  { value: 'theory', label: 'Teori' },
  { value: 'discussion', label: 'Diskusi' },
  { value: 'universe', label: 'Universe' },
  { value: 'location', label: 'Lokasi' },
  { value: 'organization', label: 'Organisasi' },
  { value: 'event', label: 'Event' },
];

/** Normalisasi respons search: terima array polos, { results } atau { items }.
 * Snippet API mengandung tag highlight <b>…</b> dari FTS — dibersihkan
 * karena halaman merender snippet sebagai teks biasa. */
export function normalizeSearch(data: unknown): SearchResponse {
  if (Array.isArray(data)) {
    return { results: cleanSnippets(data as SearchResult[]), total: data.length };
  }
  const obj = (data ?? {}) as { results?: unknown; items?: unknown; total?: number };
  const raw = Array.isArray(obj.results)
    ? (obj.results as SearchResult[])
    : Array.isArray(obj.items)
      ? (obj.items as SearchResult[])
      : [];
  const results = cleanSnippets(raw);
  return { results, total: typeof obj.total === 'number' ? obj.total : results.length };
}

function cleanSnippets(results: SearchResult[]): SearchResult[] {
  return results.map((result) => ({
    ...result,
    snippet:
      typeof result.snippet === 'string' ? result.snippet.replace(/<[^>]*>/g, '') : result.snippet,
  }));
}

export async function searchAll(params: {
  q: string;
  type?: string;
  limit?: number;
}): Promise<SearchResponse> {
  const data = await request<unknown>(`/search${buildQuery(params)}`);
  return normalizeSearch(data);
}

/** Kelompokkan hasil search per tipe entitas, sesuai urutan SEARCH_TYPES. */
export function groupSearchResults(
  results: SearchResult[],
): { type: string; label: string; items: SearchResult[] }[] {
  const order = SEARCH_TYPES.map((t) => t.value);
  const labelByType = new Map(SEARCH_TYPES.map((t) => [t.value, t.label]));
  const groups = new Map<string, SearchResult[]>();
  for (const result of results) {
    const list = groups.get(result.entityType) ?? [];
    list.push(result);
    groups.set(result.entityType, list);
  }
  const sorted = [...groups.entries()].sort(([a], [b]) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia === -1 ? order.length : ia) - (ib === -1 ? order.length : ib);
  });
  return sorted.map(([type, items]) => ({
    type,
    label: labelByType.get(type) ?? type,
    items,
  }));
}

/** Route detail untuk sebuah hasil search. Event punya halaman detail
 *  sendiri (/events/:id) sejak EventDetail ditambahkan. */
export function searchResultLink(result: SearchResult): string {
  switch (result.entityType) {
    case 'work':
      return `/library/${result.id}`;
    case 'character':
      return `/characters/${result.id}`;
    case 'wiki':
      return `/wiki/${result.id}`;
    case 'note':
      return `/notes/${result.id}`;
    case 'theory':
      return `/theories/${result.id}`;
    case 'discussion':
      return `/discussions/${result.id}`;
    case 'universe':
      return `/universes/${result.id}`;
    case 'location':
      return `/locations/${result.id}`;
    case 'organization':
      return `/organizations/${result.id}`;
    case 'event':
      return `/events/${result.id}`;
    default:
      return '/';
  }
}

export type { Work };
