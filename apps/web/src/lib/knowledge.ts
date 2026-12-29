import { useQuery } from '@tanstack/react-query';
import type { CharacterRole, TheoryStatus } from '@pfl/shared';
import { listAllWorks, request, type Work } from './works';

/**
 * Tipe + API client Fase 3 (Wiki/Characters) dan Fase 4
 * (Universes/Timeline/Theories).
 *
 * Bentuk tipe mengikuti skema DB di apps/api/src/db/schema.ts dan kontrak
 * endpoint Fase 3/4 (respons list { items, total, page, limit } seperti
 * /api/works). Field `work`/`workTitle`/`universeName`/`characterName`
 * bersifat opsional: API boleh meng-embed nama entitas terkait atau tidak —
 * halaman mengambil nama dari field itu bila ada, dan dari list works bila
 * tidak.
 */

export interface ListPage<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages?: number;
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

export interface LinkedWork {
  id: string;
  title: string;
}

/* ------------------------------------------------------------------ */
/* Wiki                                                                */
/* ------------------------------------------------------------------ */

export interface WikiPage {
  id: string;
  workId?: string | null;
  title: string;
  contentMarkdown: string;
  workTitle?: string | null;
  work?: LinkedWork | null;
  spoilerLevel?: string | null;
  sourceChapter?: string | null;
  sourceEpisode?: string | null;
  sourceUrl?: string | null;
  sourceVerification?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface WikiInput {
  title: string;
  contentMarkdown: string;
  workId?: string;
  spoilerLevel?: string;
  sourceChapter?: string;
  sourceEpisode?: string;
  sourceUrl?: string;
  sourceVerification?: string;
}

export function listWikiPages(params: {
  q?: string;
  workId?: string;
  /** Filter tipe media karya terkait (v1.8.1, API ?mediaType=). */
  mediaType?: string;
  /** Filter negara asal karya terkait (API ?country=). */
  country?: string;
  sort?: 'newest' | 'oldest' | 'title';
  page?: number;
  limit?: number;
}): Promise<ListPage<WikiPage>> {
  return list<WikiPage>(`/wiki${buildQuery(params)}`);
}

export function getWikiPage(id: string): Promise<WikiPage> {
  return request<WikiPage>(`/wiki/${encodeURIComponent(id)}`);
}

export function createWikiPage(input: WikiInput): Promise<WikiPage> {
  return request<WikiPage>('/wiki', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function updateWikiPage(id: string, input: WikiInput): Promise<WikiPage> {
  return request<WikiPage>(`/wiki/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function deleteWikiPage(id: string): Promise<void> {
  await request<void>(`/wiki/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/* ------------------------------------------------------------------ */
/* Characters                                                          */
/* ------------------------------------------------------------------ */

export interface RelationshipEndpoint {
  id: string;
  /** Bentuk API nyata: name. title = bentuk lama/mock. */
  name?: string;
  title?: string;
  detailImportant?: boolean;
  /** Foto karakter lawan relasi (v1.8.0) — untuk thumbnail kotak. */
  portraitPath?: string | null;
}

export interface CharacterRelationship {
  id: string;
  type: string;
  /** Label terstruktur (v1.7.8) + label dari sudut pandang karakter dibuka. */
  label?: string | null;
  displayLabel?: string | null;
  displayLabelId?: string | null;
  description?: string | null;
  /**
   * Bentuk nyata API (characters.ts findRelationships): kedua arah
   * dikembalikan sekaligus, dengan `direction` relatif terhadap karakter
   * yang sedang dibuka dan kedua ujungnya ter-embed.
   */
  direction?: 'outgoing' | 'incoming';
  fromCharacter?: RelationshipEndpoint | null;
  toCharacter?: RelationshipEndpoint | null;
  /** Id karakter lawan relasi (bila API mengembalikannya datar). */
  characterId?: string;
  characterName?: string;
  /** Bentuk embed alternatif: { to: { id, name } } atau { character: {...} }. */
  to?: LinkedWork | null;
  character?: LinkedWork | null;
}

export interface CharacterAppearance {
  id: string;
  workId: string;
  workTitle?: string | null;
  work?: LinkedWork | null;
  /** Role di karya itu; NULL dari API lama dibaca sebagai 'supporting'. */
  role?: CharacterRole | string | null;
  firstAppearance?: string | null;
}

/** Normalisasi role appearance: nilai di luar kosakata → 'supporting'. */
export function normalizeCharacterRole(role: string | null | undefined): CharacterRole {
  if (role === 'main' || role === 'supporting' || role === 'npc') return role;
  return 'supporting';
}

export interface Character {
  id: string;
  workId?: string | null;
  name: string;
  altNames?: string[] | null;
  portraitPath?: string | null;
  /** Still pertama galeri (v1.8.18, endpoint detail) — foto utama
   *  halaman detail + kartu Wiki; null bila karakter tanpa galeri. */
  firstGalleryImagePath?: string | null;
  description: string;
  personality?: string | null;
  abilities?: string[] | null;
  affiliations?: string[] | null;
  firstAppearance?: string | null;
  /** Infobox ala Fandom (v1.7.8). */
  birthDateText?: string | null;
  gender?: string | null;
  ageText?: string | null;
  status?: string | null;
  species?: string | null;
  occupationTitle?: string | null;
  /** 1 = karakter penting (detail + bisa diklik); 0 = pendukung tidak terlalu penting. */
  detailImportant?: number;
  /** 1 = karakter favorit user (v1.8.4, privat saja); 0/absen = bukan. */
  isFavorite?: number;
  /** Role terkuat dari appearances (list endpoint, v1.7.8). */
  role?: string;
  workTitle?: string | null;
  work?: LinkedWork | null;
  relationships?: CharacterRelationship[];
  appearances?: CharacterAppearance[];
  /** Foto galeri tambahan (v1.8.8, tabel character_gallery_images) —
   *  foto resmi selain portrait utama; aset lokal, aman publik. */
  gallery?: {
    id: string;
    imagePath: string;
    sourceUrl?: string | null;
    caption?: string | null;
    sortOrder?: number;
  }[];
  createdAt?: string;
  updatedAt?: string;
}

export interface CharacterInput {
  name: string;
  description?: string;
  workId?: string;
  personality?: string;
  abilities?: string[];
  affiliations?: string[];
  firstAppearance?: string;
  altNames?: string[];
  birthDateText?: string | null;
  gender?: string | null;
  ageText?: string | null;
  status?: string | null;
  species?: string | null;
  occupationTitle?: string | null;
  detailImportant?: boolean;
}

/**
 * Nama karakter bisa diklik hanya bila karakter utama atau
 * ditandai penting; pendukung yang tidak terlalu penting cukup
 * nama teks biasa (v1.7.8).
 */
export function isCharacterClickable(character: {
  detailImportant?: number;
  role?: string;
}): boolean {
  return character.detailImportant === 1 || character.role === 'main';
}

export function listCharacters(params: {
  q?: string;
  workId?: string;
  /** Filter tipe media karya asal (v1.8.1, API ?mediaType=). */
  mediaType?: string;
  /** Hanya karakter favorit (v1.8.4, API ?favorite=true, privat saja). */
  favorite?: boolean;
  page?: number;
  limit?: number;
}): Promise<ListPage<Character>> {
  return list<Character>(
    `/characters${buildQuery({ ...params, favorite: params.favorite === true ? 'true' : undefined })}`,
  );
}

export function getCharacter(id: string): Promise<Character> {
  return request<Character>(`/characters/${encodeURIComponent(id)}`);
}

export function createCharacter(input: CharacterInput): Promise<Character> {
  return request<Character>('/characters', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function updateCharacter(id: string, input: CharacterInput): Promise<Character> {
  return request<Character>(`/characters/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

/**
 * Toggle penting/tidak karakter dari mode Edit daftar karakter
 * (v1.7.9): pendukung sering muncul & penting = detail penuh +
 * bisa diklik; tidak penting = nama teks biasa. Koreksi user ini
 * tidak ditimpa backfill otomatis (migrasi sekali jalan).
 */
export function setCharacterImportance(id: string, detailImportant: boolean): Promise<Character> {
  return request<Character>(`/characters/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ detailImportant }),
  });
}

/**
 * Toggle favorit (v1.8.4): sekali klik, tanpa mode Edit — seperti
 * tombol +1 progress (v1.7.8). Privat saja: di build publik tombolnya
 * tidak dirender, dan API publik tidak mengirim isFavorite.
 */
export function setCharacterFavorite(id: string, isFavorite: boolean): Promise<Character> {
  return request<Character>(`/characters/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ isFavorite }),
  });
}

export async function deleteCharacter(id: string): Promise<void> {
  await request<void>(`/characters/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** Dampak hapus karakter (P1-6) — angka nyata untuk dialog konfirmasi. */
export interface CharacterDeleteImpact {
  characterId: string;
  name: string;
  hasPortrait: boolean;
  galleryImageCount: number;
  attachmentCount: number;
  relationshipCount: number;
  appearanceCount: number;
}

export function getCharacterDeleteImpact(id: string): Promise<CharacterDeleteImpact> {
  return request<CharacterDeleteImpact>(
    `/characters/${encodeURIComponent(id)}/delete-impact`,
  );
}

/**
 * Pasang foto karakter dari URL (v1.7.3): server mengunduh gambar ke
 * storage/portraits/ lalu set portraitPath. Host harus di allowlist
 * portrait (lihat API); gagal unduh = error, foto lama tidak berubah.
 */
export function setCharacterPortraitFromUrl(id: string, url: string): Promise<Character> {
  return request<Character>(`/characters/${encodeURIComponent(id)}/portrait`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });
}

/** Pasang foto karakter dari file (v1.7.3) — pola yang sama seperti upload cover karya. */
export function uploadCharacterPortrait(id: string, file: File): Promise<Character> {
  const form = new FormData();
  form.append('portrait', file);
  return request<Character>(`/characters/${encodeURIComponent(id)}/portrait`, {
    method: 'POST',
    body: form,
  });
}

/** Hapus foto karakter (v1.7.3): PATCH portraitPath null, kembali ke inisial. */
export function removeCharacterPortrait(id: string): Promise<Character> {
  return request<Character>(`/characters/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ portraitPath: null }),
  });
}

/**
 * Karakter lawan dari sebuah relasi, dilihat dari karakter `selfId`.
 * Bentuk nyata API: { fromCharacter, toCharacter, direction } — lawan
 * adalah ujung yang id-nya bukan selfId. Bentuk datar/embed lain tetap
 * didukung sebagai fallback.
 */
export function relationshipTarget(
  rel: CharacterRelationship,
  selfId?: string,
): {
  id: string;
  title: string;
  detailImportant?: boolean;
  portraitPath?: string | null;
} | null {
  const normalize = (
    endpoint: RelationshipEndpoint | LinkedWork | null | undefined,
  ): {
    id: string;
    title: string;
    detailImportant?: boolean;
    portraitPath?: string | null;
  } | null => {
    if (!endpoint) return null;
    const name =
      'name' in endpoint && endpoint.name ? endpoint.name : (endpoint as LinkedWork).title;
    return {
      id: endpoint.id,
      title: name ?? endpoint.id,
      detailImportant: 'detailImportant' in endpoint ? endpoint.detailImportant : undefined,
      portraitPath: 'portraitPath' in endpoint ? endpoint.portraitPath : undefined,
    };
  };
  if (rel.fromCharacter && rel.toCharacter) {
    if (selfId) {
      if (rel.fromCharacter.id === selfId) return normalize(rel.toCharacter);
      if (rel.toCharacter.id === selfId) return normalize(rel.fromCharacter);
    }
    return normalize(rel.toCharacter);
  }
  if (rel.character) return normalize(rel.character);
  if (rel.to) return normalize(rel.to);
  if (rel.characterId) {
    return { id: rel.characterId, title: rel.characterName ?? rel.characterId };
  }
  return null;
}

/** Judul work dari sebuah appearance, apa pun bentuk embed API. */
export function appearanceWorkTitle(appearance: CharacterAppearance): string {
  return appearance.work?.title ?? appearance.workTitle ?? appearance.workId;
}

/* ------------------------------------------------------------------ */
/* Universes, Locations, Organizations                                 */
/* ------------------------------------------------------------------ */

export interface Location {
  id: string;
  name: string;
  description: string;
  universeId?: string | null;
  parentId?: string | null;
  workId?: string | null;
  /** Agregat API v1.8.0 untuk kartu yang jelas. */
  workTitle?: string | null;
  universeName?: string | null;
  parentName?: string | null;
  childCount?: number;
  createdAt?: string | number;
  updatedAt?: string | number;
}

export interface OrganizationMember {
  id: string;
  name: string;
  portraitPath?: string | null;
  detailImportant?: boolean;
}

export interface Organization {
  id: string;
  name: string;
  description: string;
  parentId?: string | null;
  workId?: string | null;
  universeId?: string | null;
  /** Agregat API v1.8.0: nama terkait + anggota dari affiliations. */
  workTitle?: string | null;
  universeName?: string | null;
  parentName?: string | null;
  childCount?: number;
  memberCount?: number;
  members?: OrganizationMember[];
  createdAt?: string | number;
  updatedAt?: string | number;
}

export interface Universe {
  id: string;
  name: string;
  description: string;
  workId?: string | null;
  workTitle?: string | null;
  work?: LinkedWork | null;
  locations?: Location[];
  organizations?: Organization[];
  events?: StoryEvent[];
  counts?: { locations: number; organizations: number; events: number };
  createdAt?: string;
  updatedAt?: string;
}

export interface UniverseInput {
  name: string;
  description?: string;
  workId?: string;
}

export function listUniverses(params: {
  q?: string;
  workId?: string;
  page?: number;
  limit?: number;
}): Promise<ListPage<Universe>> {
  return list<Universe>(`/universes${buildQuery(params)}`);
}

export function getUniverse(id: string): Promise<Universe> {
  return request<Universe>(`/universes/${encodeURIComponent(id)}`);
}

export function createUniverse(input: UniverseInput): Promise<Universe> {
  return request<Universe>('/universes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function updateUniverse(id: string, input: UniverseInput): Promise<Universe> {
  return request<Universe>(`/universes/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function deleteUniverse(id: string): Promise<void> {
  await request<void>(`/universes/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function listLocations(params: {
  q?: string;
  universeId?: string;
  workId?: string;
  parentId?: string;
  page?: number;
  limit?: number;
}): Promise<ListPage<Location>> {
  return list<Location>(`/locations${buildQuery(params)}`);
}

export function getLocation(id: string): Promise<Location> {
  return request<Location>(`/locations/${encodeURIComponent(id)}`);
}

export function listOrganizations(params: {
  q?: string;
  universeId?: string;
  workId?: string;
  parentId?: string;
  page?: number;
  limit?: number;
}): Promise<ListPage<Organization>> {
  return list<Organization>(`/organizations${buildQuery(params)}`);
}

export function getOrganization(id: string): Promise<Organization> {
  return request<Organization>(`/organizations/${encodeURIComponent(id)}`);
}

/* ------------------------------------------------------------------ */
/* Events / Timeline                                                   */
/* ------------------------------------------------------------------ */

export interface EventParticipant {
  id: string;
  characterId: string;
  characterName?: string | null;
  character?: LinkedWork | null;
  role?: string | null;
  /** v1.8.0: penting = chip bisa diklik, tidak penting = teks polos. */
  detailImportant?: boolean;
  portraitPath?: string | null;
}

export interface StoryEvent {
  id: string;
  universeId?: string | null;
  workId?: string | null;
  title: string;
  description: string;
  dateText?: string | null;
  sortOrder: number;
  /** Seed memakai string ('high'/'medium'/'low'); skema DB integer. */
  importance?: string | number | null;
  universeName?: string | null;
  workTitle?: string | null;
  work?: LinkedWork | null;
  participants?: EventParticipant[];
  spoilerLevel?: string | null;
  sourceChapter?: string | null;
  sourceEpisode?: string | null;
  sourceUrl?: string | null;
  sourceVerification?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export function listEvents(params: {
  universeId?: string;
  workId?: string;
  q?: string;
  page?: number;
  limit?: number;
}): Promise<ListPage<StoryEvent>> {
  return list<StoryEvent>(`/events${buildQuery(params)}`);
}

export function getEvent(id: string): Promise<StoryEvent> {
  return request<StoryEvent>(`/events/${encodeURIComponent(id)}`);
}

/** Nama karakter peserta event, apa pun bentuk embed API. */
export function participantName(participant: EventParticipant): string {
  return participant.character?.title ?? participant.characterName ?? participant.characterId;
}

/** Label importance yang aman untuk string maupun angka. */
export function importanceLabel(importance: string | number | null | undefined): string {
  if (importance === null || importance === undefined || importance === '') {
    return '—';
  }
  if (typeof importance === 'number') {
    if (importance >= 3) return 'Tinggi';
    if (importance === 2) return 'Sedang';
    return 'Rendah';
  }
  const normalized = importance.toLowerCase();
  if (normalized === 'high') return 'Tinggi';
  if (normalized === 'medium') return 'Sedang';
  if (normalized === 'low') return 'Rendah';
  return importance;
}

/* ------------------------------------------------------------------ */
/* Theories                                                            */
/* ------------------------------------------------------------------ */

export interface Theory {
  id: string;
  workId?: string | null;
  title: string;
  body: string;
  status: TheoryStatus;
  evidence?: string | null;
  counterarguments?: string | null;
  workTitle?: string | null;
  work?: LinkedWork | null;
  spoilerLevel?: string | null;
  sourceChapter?: string | null;
  sourceEpisode?: string | null;
  sourceUrl?: string | null;
  sourceVerification?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface TheoryInput {
  title: string;
  body: string;
  status: TheoryStatus;
  workId?: string;
  evidence?: string;
  counterarguments?: string;
  spoilerLevel?: string;
  sourceChapter?: string;
  sourceEpisode?: string;
  sourceUrl?: string;
  sourceVerification?: string;
}

export function listTheories(params: {
  q?: string;
  workId?: string;
  status?: string;
  page?: number;
  limit?: number;
}): Promise<ListPage<Theory>> {
  return list<Theory>(`/theories${buildQuery(params)}`);
}

export function getTheory(id: string): Promise<Theory> {
  return request<Theory>(`/theories/${encodeURIComponent(id)}`);
}

export function createTheory(input: TheoryInput): Promise<Theory> {
  return request<Theory>('/theories', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function updateTheory(id: string, input: TheoryInput): Promise<Theory> {
  return request<Theory>(`/theories/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function deleteTheory(id: string): Promise<void> {
  await request<void>(`/theories/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/* ------------------------------------------------------------------ */
/* Helper bersama halaman                                              */
/* ------------------------------------------------------------------ */

/**
 * Daftar works untuk dropdown filter/form — SEMUA karya, bukan 100
 * pertama (P1-9, audit-2). `listWorks({ limit: 100 })` tanpa paginasi
 * memotong 56 karya tertua dari ~30 dropdown begitu library melewati
 * 100 karya (live 156). `listAllWorks` mem-paginasi sampai habis
 * (limit API maks 100/halaman) dan hasilnya di-cache 5 menit seperti
 * sebelumnya; bentuk respons tetap WorksPage supaya semua pemakaian
 * `worksQuery.data?.items` tidak berubah.
 */
export function useWorkOptions() {
  return useQuery({
    queryKey: ['works', 'options'],
    queryFn: async () => {
      const items = await listAllWorks();
      return {
        items,
        total: items.length,
        page: 1,
        limit: items.length,
        totalPages: 1,
      };
    },
    staleTime: 5 * 60 * 1000,
  });
}

/** Judul work dari entitas yang membawa workId/workTitle/work embed. */
export function linkedWorkTitle(
  entity: { workId?: string | null; workTitle?: string | null; work?: LinkedWork | null },
  works?: Work[],
): string | null {
  if (entity.work?.title) return entity.work.title;
  if (entity.workTitle) return entity.workTitle;
  if (entity.workId && works) {
    return works.find((work) => work.id === entity.workId)?.title ?? null;
  }
  return null;
}

/** Label status teori + kelas badge-nya. Confirmed vs spekulasi dibedakan tegas. */
export function theoryStatusMeta(status: TheoryStatus): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case 'confirmed':
      return {
        label: 'TERKONFIRMASI',
        badgeClass: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300',
      };
    case 'unconfirmed':
      return {
        label: 'SPEKULASI',
        badgeClass: 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300',
      };
    case 'refuted':
      return {
        label: 'TERBANTAH',
        badgeClass: 'bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300',
      };
    case 'open':
    default:
      return {
        label: 'TERBUKA',
        badgeClass: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
      };
  }
}
