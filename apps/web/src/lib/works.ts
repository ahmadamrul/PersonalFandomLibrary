import type { CharacterRole, MediaType, WorkStatus } from '@pfl/shared';

/**
 * Tipe lokal Phase 2 — sengaja TIDAK memakai `Work` dari `@pfl/shared`.
 *
 * Alasan: kontrak API Phase 2 (dan skema DB di apps/api/src/db/schema.ts)
 * memakai field `mediaType`, `releaseYear`, `coverPath`, `artist`,
 * `studio`, `publisher`, `originalTitle`, `altTitles`, `genres`, dan
 * rating 0-100. `Work` di packages/shared memakai nama lain (`type`,
 * `year`, `coverUrl`, rating 0-10) dan tidak punya field-field itu.
 * packages/shared tidak diubah sesuai instruksi tugas.
 */
export interface Work {
  id: string;
  title: string;
  originalTitle?: string | null;
  altTitles?: string[] | null;
  description: string;
  mediaType: MediaType;
  status: WorkStatus;
  releaseYear?: number | null;
  author: string;
  artist: string;
  studio: string;
  publisher: string;
  /** Rating skala 0-100 (kontrak Phase 2). */
  rating?: number | null;
  /** Total konten karya (kontrak API multi-tipe) — nullable bila belum
   *  diketahui; dipakai menghitung % progress. */
  totalChapter?: number | null;
  totalEpisode?: number | null;
  totalVolume?: number | null;
  totalSeason?: number | null;
  totalPage?: number | null;
  coverPath?: string | null;
  /** Negara asal (slug, mis. south_korea) — wajib Drama/Series. */
  country?: string | null;
  genres?: string[];
  tags?: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface WorkInput {
  title: string;
  originalTitle?: string;
  altTitles?: string[];
  description?: string;
  mediaType: MediaType;
  status: WorkStatus;
  releaseYear?: number;
  author?: string;
  artist?: string;
  studio?: string;
  publisher?: string;
  /** Rating skala 0-100 (kontrak Phase 2). */
  rating?: number;
  country?: string | null;
  genres?: string[];
  tags?: string[];
}

export interface WorksPage {
  items: Work[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface TagCount {
  name: string;
  count: number;
}

export interface GenreCount {
  name: string;
  count: number;
}

/**
 * Item koleksi (kontrak v1.8.0): `id` adalah id baris collection_items,
 * BUKAN id karya — tautan memakai `entityType` + `entityId`. API
 * me-resolve entity terkait jadi `title`/`mediaType`/`status`/
 * `coverPath`/`portraitPath`; field yang tidak relevan untuk tipe
 * entity-nya bernilai null (mis. karakter tidak punya mediaType).
 * `missing: true` berarti entity-nya sudah dihapus — title berisi
 * fallback jujur dan item tidak boleh ditautkan ke mana pun. Semua
 * field tampilan opsional/null supaya respons lama/parsial tidak
 * pernah membuat halaman crash.
 */
export interface CollectionItem {
  id: string;
  entityType?: string | null;
  entityId?: string | null;
  title?: string | null;
  mediaType?: string | null;
  status?: string | null;
  country?: string | null;
  coverPath?: string | null;
  portraitPath?: string | null;
  missing?: boolean;
  sortOrder?: number | null;
  position?: number | null;
  createdAt?: string | number;
}

/**
 * Koleksi — bentuk lokal. `Collection` di @pfl/shared hanya punya
 * `workIds` tanpa `itemCount`/`items`; kontrak Phase 2 mengembalikan
 * `itemCount` di list dan `items` di detail.
 */
export interface Collection {
  id: string;
  name: string;
  description?: string | null;
  itemCount?: number;
  workIds?: string[];
  items?: CollectionItem[];
  /** Thumbnail item pertama/awal untuk kolase kartu daftar (v1.8.1).
   *  Bentuk defensif: API boleh mengirim `thumbnails`/`previewItems`
   *  (item ringkas) atau satu `thumbnailPath`/`coverPath`. */
  thumbnails?: CollectionItem[];
  previewItems?: CollectionItem[];
  thumbnailPath?: string | null;
  coverPath?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface ListWorksParams {
  q?: string;
  type?: string;
  status?: string;
  tag?: string;
  genre?: string;
  minRating?: number;
  year?: number;
  country?: string;
  sort?: 'newest' | 'oldest' | 'title' | 'rating' | 'recent' | 'updated';
  page?: number;
  limit?: number;
}

const API_BASE = '/api';

interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
  };
}

function isErrorEnvelope(data: unknown): data is ApiErrorEnvelope {
  return (
    data !== null &&
    typeof data === 'object' &&
    'error' in data &&
    (data as ApiErrorEnvelope).error !== null &&
    typeof (data as ApiErrorEnvelope).error === 'object' &&
    typeof (data as ApiErrorEnvelope).error.message === 'string'
  );
}

async function parseResponse<T>(res: Response): Promise<T> {
  // 204 No Content (mis. DELETE sukses) tidak punya body JSON.
  if (res.status === 204) {
    return undefined as T;
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const message = isErrorEnvelope(data)
      ? data.error.message
      : `Request failed with status ${res.status}`;
    const error = new Error(message);
    // Status ikut dibawa supaya halaman bisa membedakan 404 dari error lain.
    (error as Error & { status?: number }).status = res.status;
    throw error;
  }
  return data as T;
}

export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, init);
  return parseResponse<T>(res);
}

export function listWorks(params: ListWorksParams = {}): Promise<WorksPage> {
  const search = new URLSearchParams();
  if (params.q) search.set('q', params.q);
  if (params.type) search.set('type', params.type);
  if (params.status) search.set('status', params.status);
  if (params.tag) search.set('tag', params.tag);
  if (params.genre) search.set('genre', params.genre);
  if (params.minRating !== undefined) search.set('minRating', String(params.minRating));
  if (params.year !== undefined) search.set('year', String(params.year));
  if (params.country) search.set('country', params.country);
  if (params.sort) search.set('sort', params.sort);
  if (params.page !== undefined) search.set('page', String(params.page));
  if (params.limit !== undefined) search.set('limit', String(params.limit));
  const query = search.toString();
  return request<WorksPage>(`/works${query ? `?${query}` : ''}`);
}

/**
 * Ambil SEMUA karya, halaman demi halaman sampai habis (P1-9).
 * Limit API maks 100/halaman — satu request `limit: 100` tidak cukup
 * begitu library melewati 100 karya (live 156 karya: 56 karya tertua
 * hilang dari semua dropdown). Dipakai `useWorkOptions` (dropdown /
 * filter / form di ~30 tempat) dan halaman List Saya / Ranking.
 * Urut judul supaya dropdown mudah dipindai.
 */
const PAGE_LIMIT = 100;

export async function listAllWorks(): Promise<Work[]> {
  const items: Work[] = [];
  let page = 1;
  for (;;) {
    const result = await listWorks({ page, limit: PAGE_LIMIT, sort: 'title' });
    items.push(...result.items);
    if (items.length >= result.total || result.items.length === 0) break;
    page += 1;
  }
  return items;
}

export async function getWork(id: string): Promise<Work> {
  try {
    return await request<Work>(`/works/${encodeURIComponent(id)}`);
  } catch (error) {
    // Samakan pesan 404 supaya halaman detail bisa menampilkan EmptyState
    // "Karya tidak ditemukan" apa pun pesan asli dari API.
    if (error instanceof Error && (error as Error & { status?: number }).status === 404) {
      throw new Error('Karya tidak ditemukan');
    }
    throw error;
  }
}

export function createWork(input: WorkInput): Promise<Work> {
  return request<Work>('/works', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function updateWork(id: string, input: WorkInput): Promise<Work> {
  return request<Work>(`/works/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function deleteWork(id: string): Promise<void> {
  await request<void>(`/works/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/** Dampak hapus karya (P1-6) — angka nyata untuk dialog konfirmasi. */
export interface WorkDeleteImpact {
  workId: string;
  title: string;
  characterCount: number;
  attachmentCount: number;
  hasCover: boolean;
}

export function getWorkDeleteImpact(id: string): Promise<WorkDeleteImpact> {
  return request<WorkDeleteImpact>(`/works/${encodeURIComponent(id)}/delete-impact`);
}

export interface CompletenessReport {
  workId: string;
  title: string;
  mediaType: string;
  complete: boolean;
  missing: {
    code: string;
    message: string;
    subjectId?: string | null;
    subjectName?: string | null;
  }[];
  accepted: {
    code: string;
    message: string;
    subjectId?: string | null;
    subjectName?: string | null;
  }[];
  warnings: { code: string; message: string }[];
}

/**
 * Tandai karya Selesai (v1.8.16, P1-7) — satu-satunya jalur Selesai
 * yang memanggil POST /complete, dan satu-satunya yang pasti dicek
 * gate di server. Bila karya belum lengkap, server menjawab 422
 * INCOMPLETE_WORK dengan daftar kekurangan (parseResponse melempar
 * Error berisi pesan itu, jadi pemanggil tinggal menampilkannya).
 */
export function completeWork(id: string): Promise<CompletenessReport> {
  return request<CompletenessReport>(`/works/${encodeURIComponent(id)}/complete`, {
    method: 'POST',
  });
}

export function uploadCover(id: string, file: File): Promise<{ coverPath: string }> {
  const form = new FormData();
  form.append('cover', file);
  return request<{ coverPath: string }>(`/works/${encodeURIComponent(id)}/cover`, {
    method: 'POST',
    body: form,
  });
}

/** Hapus cover karya (PATCH coverPath: null) — kembali ke inisial. */
export function removeCover(id: string): Promise<Work> {
  return request<Work>(`/works/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ coverPath: null }),
  });
}

export interface WorkCharacter {
  id: string;
  characterId: string;
  name: string;
  portraitPath?: string | null;
  /** Still pertama galeri karakter (null bila galeri kosong) — foto kartu tab Wiki. */
  firstGalleryImagePath?: string | null;
  role: CharacterRole;
  firstAppearance?: string | null;
}

/**
 * Karakter satu karya beserta role-nya di karya itu
 * (GET /api/works/:id/characters) — data tab Wiki di WorkDetail.
 * Urutan dari API: main, supporting, npc, lalu nama.
 */
export function listWorkCharacters(workId: string): Promise<WorkCharacter[]> {
  return request<WorkCharacter[]>(`/works/${encodeURIComponent(workId)}/characters`);
}

export function listTags(): Promise<TagCount[]> {
  return request<TagCount[]>('/tags');
}

export function listGenres(): Promise<GenreCount[]> {
  return request<GenreCount[]>('/genres');
}

export function listCollections(): Promise<Collection[]> {
  return request<Collection[]>('/collections');
}

export function getCollection(id: string): Promise<Collection> {
  return request<Collection>(`/collections/${encodeURIComponent(id)}`);
}
