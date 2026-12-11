import type { MediaType, WorkStatus } from '@pfl/shared';
import { request, type Work } from './works';

/**
 * Client Pembaruan / auto-update dengan diff-review (v1, UI saja).
 *
 * Mengikuti kontrak API yang dibangun agen API secara paralel:
 * - GET    /api/updates/watchlist
 * - POST   /api/updates/watchlist            (201; 409 duplikat)
 * - DELETE /api/updates/watchlist/:id        (204)
 * - POST   /api/updates/check
 * - GET    /api/updates/proposals?status=pending|applied|rejected|all
 * - POST   /api/updates/apply
 * - POST   /api/updates/reject
 * - GET    /api/updates/pending-count
 *
 * Semua request lewat helper `request` dari lib/works — error API
 * (envelope {error:{message}}) dilempar sebagai Error dengan pesan
 * asli API, supaya halaman bisa menampilkannya apa adanya.
 *
 * CATATAN KONTRAK (terverifikasi 9 Des 2026, agen verifikasi):
 * nilai literal `source` API dan UI SAMA — huruf kecil
 * ("mangadex" | "jikan" | "anilist" | "shinigami" | "komiku" | "mydramalist"); `createdAt`/`detectedAt`
 * API berupa epoch-ms (number), bukan string ISO.
 */

/** Sumber eksternal yang bisa dipantau. */
export type UpdateSource =
  'mangadex' | 'jikan' | 'anilist' | 'shinigami' | 'komiku' | 'mydramalist';

export const UPDATE_SOURCES: { value: UpdateSource; label: string }[] = [
  { value: 'mangadex', label: 'MangaDex' },
  { value: 'jikan', label: 'Jikan' },
  { value: 'anilist', label: 'AniList' },
  { value: 'shinigami', label: 'Shinigami' },
  { value: 'komiku', label: 'Komiku' },
  { value: 'mydramalist', label: 'MyDramaList' },
];

export interface ParsedSourceUrl {
  source: UpdateSource;
  externalId: string;
}

const MANGADEX_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Ambil sumber + External ID dari link judul (atau link chapter Komiku)
 * yang ditempel user.
 * Hanya ID-nya yang dipakai buat pengecekan — domain boleh ganti,
 * ID tetap sama selama judulnya sama. Kembalikan null kalau link
 * tidak dikenali (bukan URL judul MangaDex/MAL/AniList/Shinigami/Komiku).
 */
export function parseSourceUrl(raw: string): ParsedSourceUrl | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, '');
  const parts = url.pathname.split('/').filter(Boolean);

  if (host === 'mangadex.org' || host === 'mangadex.com') {
    if (parts[0] === 'title' && parts[1] && MANGADEX_UUID_RE.test(parts[1])) {
      return { source: 'mangadex', externalId: parts[1] };
    }
    return null;
  }
  if (host === 'myanimelist.net') {
    if ((parts[0] === 'manga' || parts[0] === 'anime') && parts[1] && /^\d+$/.test(parts[1])) {
      return { source: 'jikan', externalId: parts[1] };
    }
    return null;
  }
  if (host === 'anilist.co') {
    if ((parts[0] === 'manga' || parts[0] === 'anime') && parts[1] && /^\d+$/.test(parts[1])) {
      return { source: 'anilist', externalId: parts[1] };
    }
    return null;
  }
  if (host === 's1.shinigami.mx' || host === 'shinigami.mx') {
    if (parts[0] === 'series' && parts[1] && MANGADEX_UUID_RE.test(parts[1])) {
      return { source: 'shinigami', externalId: parts[1] };
    }
    return null;
  }
  if (host === 'komiku.org') {
    if (parts[0] === 'manga' && parts[1]) {
      return { source: 'komiku', externalId: parts[1] };
    }
    const chapterMatch = parts[0]?.match(/^(.+)-chapter-\d+(\.\d+)?$/);
    const chapterSlug = chapterMatch?.[1];
    if (chapterSlug) {
      return { source: 'komiku', externalId: chapterSlug };
    }
    return null;
  }
  if (host === 'mydramalist.com') {
    // Halaman orang: /people/{id}-{slug} — dikenali (bukan "tidak
    // dikenali"); server menolaknya dengan pesan jelas karena link
    // orang bukan link judul.
    if (parts[0] === 'people' && parts[1] && /^\d+-.+/.test(parts[1])) {
      return { source: 'mydramalist', externalId: parts[1] };
    }
    // Halaman judul: /{id}-{slug} (subpath /cast, /episodes, dll
    // diabaikan). externalId = segmen lengkap "{id}-{slug}" — URL
    // numerik saja mengembalikan HTTP 500 (terverifikasi 10 Des 2026).
    if (parts[0] && /^\d+-.+/.test(parts[0])) {
      return { source: 'mydramalist', externalId: parts[0] };
    }
    return null;
  }
  return null;
}

export type UpdateProposalField =
  'latest_chapter' | 'latest_episode' | 'status' | 'total_chapter' | 'total_episode' | 'cover';

export type UpdateProposalStatus = 'pending' | 'applied' | 'rejected';

/** Satu karya yang dipantau update-nya. */
export interface WatchlistItem {
  id: string;
  workId: string;
  workTitle: string;
  source: UpdateSource;
  externalId: string;
  sourceUrl?: string | null;
  /** Epoch-ms (number), sama seperti yang dikembalikan API. */
  createdAt: number;
}

export interface WatchlistInput {
  workId: string;
  source: UpdateSource;
  externalId: string;
  sourceUrl?: string;
}

/** Satu usulan perubahan dari sumber — belum diterapkan apa pun. */
export interface UpdateProposal {
  id: string;
  workId: string;
  workTitle: string;
  field: UpdateProposalField;
  /** String (angka dalam bentuk string); cover: coverPath lokal atau null. */
  oldValue: string | null;
  /** String; cover: URL cover sumber. */
  newValue: string;
  source: UpdateSource;
  sourceUrl?: string | null;
  status: UpdateProposalStatus;
  /** True bila proposal ini menandai karya tamat (status baru 'completed'). */
  isEnding: boolean;
  /** Epoch-ms (number), sama seperti yang dikembalikan API. */
  detectedAt: number;
}

export interface CheckFailure {
  workId: string;
  workTitle: string;
  source: UpdateSource;
  error: string;
}

export interface CheckResult {
  checked: number;
  proposalsCreated: number;
  failures: CheckFailure[];
}

export interface ApplyResultItem {
  id: string;
  applied: boolean;
  error?: string;
}

export interface ApplyResult {
  results: ApplyResultItem[];
}

export interface RejectResultItem {
  id: string;
  rejected: boolean;
  error?: string;
}

export interface RejectResult {
  results: RejectResultItem[];
}

export interface ResolveMatch {
  workId: string;
  title: string;
  score: number;
}

/**
 * Hasil kenali link (POST /api/updates/resolve): snapshot judul di
 * sumber + karya lokal yang cocok (kalau ada).
 * `snapshotError` terisi kalau fetch metadata sumber gagal TAPI link
 * tetap mengenali sebuah karya (resolve parsial): judul/metadata
 * kosong, tapi `match` terisi — UI tetap memilih karya itu dan
 * menampilkan error ini sebagai peringatan, bukan kegagalan resolve.
 */
export interface ResolveResult {
  source: UpdateSource;
  externalId: string;
  title: string;
  status?: WorkStatus | null;
  latestChapter?: number | null;
  latestEpisode?: number | null;
  totalChapter?: number | null;
  totalEpisode?: number | null;
  coverUrl?: string | null;
  mediaType: MediaType;
  match: ResolveMatch | null;
  snapshotError?: string | null;
  // v1.7.6: link baca Arsip karya yang cocok (null = karya belum
  // tertaut Arsip / Supabase belum dikonfigurasi) + kesehatan link
  // yang ditempel dan link Arsip itu ({ url: { status, reason } }).
  arsipLinks?: { label: string; url: string }[] | null;
  linkHealth?: Record<string, { status: string; reason: string }> | null;
}

export interface CreateFromLinkResult {
  work: Work;
  watchlist: WatchlistItem;
}

/**
 * Kenali link judul di sumber (400 link tidak dikenali, 502 sumber
 * gagal — pesan asli API dilempar sebagai Error lewat `request`).
 */
export function resolveLink(sourceUrl: string): Promise<ResolveResult> {
  return request<ResolveResult>('/updates/resolve', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sourceUrl }),
  });
}

/**
 * Buat karya baru dari link + tambahkan ke watchlist (201; 409 kalau
 * judulnya sudah ada sebagai karya). Hanya dipanggil dari tombol
 * "Buat karya baru dari link ini" — tidak pernah otomatis.
 */
export function createFromLink(
  sourceUrl: string,
  mediaType?: MediaType,
): Promise<CreateFromLinkResult> {
  return request<CreateFromLinkResult>('/updates/create-from-link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sourceUrl,
      ...(mediaType ? { mediaType } : {}),
    }),
  });
}

export function listWatchlist(): Promise<{ items: WatchlistItem[] }> {
  return request<{ items: WatchlistItem[] }>('/updates/watchlist');
}

export function addWatchlist(input: WatchlistInput): Promise<WatchlistItem> {
  return request<WatchlistItem>('/updates/watchlist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      workId: input.workId,
      source: input.source,
      externalId: input.externalId,
      ...(input.sourceUrl ? { sourceUrl: input.sourceUrl } : {}),
    }),
  });
}

export async function deleteWatchlist(id: string): Promise<void> {
  await request<void>(`/updates/watchlist/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

/**
 * Cek update ke sumber. Tanpa workId = cek semua karya di watchlist.
 */
export function checkUpdates(workId?: string): Promise<CheckResult> {
  return request<CheckResult>('/updates/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(workId ? { workId } : {}),
  });
}

export function listProposals(
  status: UpdateProposalStatus | 'all' = 'pending',
): Promise<{ items: UpdateProposal[] }> {
  return request<{ items: UpdateProposal[] }>(`/updates/proposals?status=${status}`);
}

export function applyProposals(proposalIds: string[]): Promise<ApplyResult> {
  return request<ApplyResult>('/updates/apply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ proposalIds }),
  });
}

export function rejectProposals(proposalIds: string[]): Promise<RejectResult> {
  return request<RejectResult>('/updates/reject', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ proposalIds }),
  });
}

export function getPendingCount(): Promise<{ count: number }> {
  return request<{ count: number }>('/updates/pending-count');
}

/**
 * Event yang disiarkan halaman Pembaruan setiap kali jumlah proposal
 * pending berubah (cek / terapkan / tolak), supaya badge di sidebar
 * (Layout) bisa refresh tanpa reload halaman.
 */
export const UPDATES_CHANGED_EVENT = 'pfl:updates-changed';

export function notifyUpdatesChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(UPDATES_CHANGED_EVENT));
  }
}
