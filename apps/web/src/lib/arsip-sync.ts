import { request } from './works';

/**
 * Client refresh Arsip (v1.6.0 + v1.6.2) — daftar proposal per judul +
 * apply / reject eksplisit. Mengikuti kontrak API di
 * routes/arsip-sync.ts:
 * - POST   /api/sync/arsip/refresh
 * - GET    /api/sync/arsip/proposals (pending saja, urut judul)
 * - POST   /api/sync/arsip/proposals/:id/apply   { side?: 'arsip' | 'pfl' }
 * - POST   /api/sync/arsip/proposals/apply-all
 * - POST   /api/sync/arsip/proposals/:id/reject
 *
 * Semua request lewat helper `request` dari lib/works — error API
 * (envelope {error:{message}}) dilempar sebagai Error dengan pesan
 * asli API, supaya halaman bisa menampilkannya apa adanya.
 *
 * File ini (dan halaman yang memakainya) HANYA diimpor router
 * privat — tidak boleh ada impor ke sini dari bundle publik.
 */

export type ArsipProposalKind = 'add' | 'update' | 'conflict';

export interface ArsipSyncLink {
  label: string;
  url: string;
}

export interface ArsipSyncProposal {
  id: string;
  arsipComicId: string;
  workId: string | null;
  title: string;
  kind: ArsipProposalKind;
  oldChapter: number | null;
  newChapter: number | null;
  oldCoverPath: string | null;
  newCoverUrl: string | null;
  oldStatus: string | null;
  newStatus: string | null;
  /** null = tidak berubah. (v1.6.2) */
  oldDescription: string | null;
  newDescription: string | null;
  /** null = tidak berubah. (v1.6.2) */
  oldGenres: string[] | null;
  newGenres: string[] | null;
  /** null = tidak berubah. (v1.6.2) */
  oldLinks: ArsipSyncLink[] | null;
  newLinks: ArsipSyncLink[] | null;
  /** Kesehatan link per URL, dihitung saat Refresh (v1.7.6); null = belum dicek. */
  linkHealth?: Record<string, { status: string; reason: string }> | null;
  /** Rating 0–100; null = proposal ini tidak membawa perubahan rating. (v1.7.0) */
  oldRating: number | null;
  newRating: number | null;
  arsipUpdatedAt: number | null;
  pflUpdatedAt: number | null;
  status: string;
  /** Pesan error apply terakhir (v1.6.3) — null = belum pernah gagal. */
  lastError: string | null;
  /** Epoch-ms (number), sama seperti yang dikembalikan API. */
  createdAt: number;
}

export interface ArsipRefreshFailure {
  title: string;
  error: string;
}

/** Dari mana cover tiap judul yang dicek berasal (v1.6.4). */
export interface ArsipCoverStats {
  fromCoverUrl: number;
  fromRelativePath: number;
  fromStorageListing: number;
  missing: number;
}

export interface ArsipRefreshResult {
  checked: number;
  added: number;
  updated: number;
  conflicts: number;
  /** Statistik cover (v1.6.4) — opsional supaya respons lama tetap bisa dibaca. */
  coverStats?: ArsipCoverStats;
  failures: ArsipRefreshFailure[];
}

export interface ArsipApplyResult {
  applied: boolean;
  proposalId?: string;
  workId?: string | null;
  kind?: ArsipProposalKind;
  error?: string;
  coverError?: string;
}

export interface ArsipRejectResult {
  rejected: boolean;
  proposalId?: string;
  error?: string;
}

export interface ArsipApplyAllFailure {
  id: string;
  title: string;
  error: string;
}

/**
 * Ringkasan apply-all (v1.6.2): `applied` berhasil diterapkan,
 * `failed` gagal dan tetap pending (bisa dicoba lagi), `skipped`
 * adalah konflik yang dilewati (butuh pilihan sisi manual), `total`
 * jumlah proposal pending saat loop dimulai.
 */
export interface ArsipApplyAllResult {
  applied: number;
  failed: ArsipApplyAllFailure[];
  skipped: number;
  total: number;
}

/** Tarik katalog Arsip dari Supabase + bangun proposal (tanpa mengubah data karya). */
export function refreshArsip(): Promise<ArsipRefreshResult> {
  return request<ArsipRefreshResult>('/sync/arsip/refresh', {
    method: 'POST',
  });
}

export function listArsipProposals(): Promise<{ items: ArsipSyncProposal[] }> {
  return request<{ items: ArsipSyncProposal[] }>('/sync/arsip/proposals');
}

/**
 * Terapkan satu proposal. `side` hanya berarti untuk proposal
 * 'conflict': 'arsip' (default) memakai nilai Arsip, 'pfl' memakai
 * nilai PFL (tidak mengubah data). Apply ulang = no-op.
 */
export function applyArsipProposal(id: string, side?: 'arsip' | 'pfl'): Promise<ArsipApplyResult> {
  return request<ArsipApplyResult>(`/sync/arsip/proposals/${encodeURIComponent(id)}/apply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(side === undefined ? {} : { side }),
  });
}

/**
 * Terapkan SEMUA proposal pending (v1.6.2) — loop di sisi server.
 * Konflik dilewati (masuk `skipped`); yang gagal tetap pending dan
 * tercatat di `failed`. Panggil hanya setelah konfirmasi eksplisit
 * dari user (halaman menampilkan jumlah proposal dulu).
 */
export function applyAllArsipProposals(): Promise<ArsipApplyAllResult> {
  return request<ArsipApplyAllResult>('/sync/arsip/proposals/apply-all', {
    method: 'POST',
  });
}

export function rejectArsipProposal(id: string): Promise<ArsipRejectResult> {
  return request<ArsipRejectResult>(`/sync/arsip/proposals/${encodeURIComponent(id)}/reject`, {
    method: 'POST',
  });
}
