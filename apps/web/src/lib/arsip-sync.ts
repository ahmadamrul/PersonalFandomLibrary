import { request } from "./works";

/**
 * Client refresh Arsip (v1.6.0) — daftar proposal per judul + apply /
 * reject eksplisit. Mengikuti kontrak API di routes/arsip-sync.ts:
 * - POST   /api/sync/arsip/refresh
 * - GET    /api/sync/arsip/proposals (pending saja, urut judul)
 * - POST   /api/sync/arsip/proposals/:id/apply   { side?: 'arsip' | 'pfl' }
 * - POST   /api/sync/arsip/proposals/:id/reject
 *
 * Semua request lewat helper `request` dari lib/works — error API
 * (envelope {error:{message}}) dilempar sebagai Error dengan pesan
 * asli API, supaya halaman bisa menampilkannya apa adanya.
 *
 * File ini (dan halaman yang memakainya) HANYA diimpor router
 * privat — tidak boleh ada impor ke sini dari bundle publik.
 */

export type ArsipProposalKind = "add" | "update" | "conflict";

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
  arsipUpdatedAt: number | null;
  pflUpdatedAt: number | null;
  status: string;
  /** Epoch-ms (number), sama seperti yang dikembalikan API. */
  createdAt: number;
}

export interface ArsipRefreshFailure {
  title: string;
  error: string;
}

export interface ArsipRefreshResult {
  checked: number;
  added: number;
  updated: number;
  conflicts: number;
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

/** Tarik katalog Arsip dari Supabase + bangun proposal (tanpa mengubah data karya). */
export function refreshArsip(): Promise<ArsipRefreshResult> {
  return request<ArsipRefreshResult>("/sync/arsip/refresh", {
    method: "POST",
  });
}

export function listArsipProposals(): Promise<{ items: ArsipSyncProposal[] }> {
  return request<{ items: ArsipSyncProposal[] }>("/sync/arsip/proposals");
}

/**
 * Terapkan satu proposal. `side` hanya berarti untuk proposal
 * 'conflict': 'arsip' (default) memakai nilai Arsip, 'pfl' memakai
 * nilai PFL (tidak mengubah data). Apply ulang = no-op.
 */
export function applyArsipProposal(
  id: string,
  side?: "arsip" | "pfl",
): Promise<ArsipApplyResult> {
  return request<ArsipApplyResult>(`/sync/arsip/proposals/${encodeURIComponent(id)}/apply`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(side === undefined ? {} : { side }),
  });
}

export function rejectArsipProposal(id: string): Promise<ArsipRejectResult> {
  return request<ArsipRejectResult>(
    `/sync/arsip/proposals/${encodeURIComponent(id)}/reject`,
    { method: "POST" },
  );
}
