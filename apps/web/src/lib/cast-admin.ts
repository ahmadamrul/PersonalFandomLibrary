import { request } from './works';
import type {
  CastConfirmResult,
  CastPreview,
  CastPreviewMember,
  CastRole,
  CastSource,
  ManualCastResult,
  ManualCreditInput,
} from './cast';

/**
 * Client pengambilan pemeran (v1.7.0) — PRIVAT, hanya untuk build
 * privat.
 *
 * Dua langkah, sesuai aturan PFL (tidak ada yang diterapkan
 * diam-diam):
 * - fetchCastPreview: ambil preview pemeran dari MyDramaList (utama)
 *   atau TMDB (cadangan) — TANPA menulis DB.
 * - confirmCast: simpan anggota yang dipilih user.
 *
 * File ini HANYA diimpor CastFetchPanel (komponen privat, hanya
 * dirender router privat) — tidak boleh ada impor ke sini dari
 * halaman/komponen bersama (WorkDetail, PersonDetail, Library) atau
 * dari bundle publik. Literal path privat di sini memang sengaja
 * tidak ada di lib/cast.ts.
 */
export function fetchCastPreview(workId: string): Promise<CastPreview> {
  return request<CastPreview>(`/works/${workId}/cast/fetch`, {
    method: 'POST',
  });
}

export function confirmCast(
  workId: string,
  body: {
    source: CastSource;
    dramaUrl?: string;
    dramaTitle?: string;
    members: CastPreviewMember[];
  },
): Promise<CastConfirmResult> {
  return request<CastConfirmResult>(`/works/${workId}/cast/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

// ---------------------------------------------------------------------------
// Entri manual (v1.7.1) — PRIVAT, hanya untuk build privat.
// ---------------------------------------------------------------------------
// addManualCast: simpan satu pemeran yang diketik (data dari halaman
// MDL yang dibaca lewat browser). deleteCastRow: hapus satu baris
// pemeran (koreksi salah ketik; orang + filmografi tetap).
// parseManualCredits: parser textarea filmografi — satu drama per
// baris, format "Judul — Karakter (Tahun)"; pemisah boleh em dash
// (—), en dash (–), atau strip (-) dengan spasi; tahun dan karakter
// boleh kosong. Baris yang tidak bisa diparse dilewati dan masuk
// `skipped` (bukan gagal total) supaya panel bisa menampilkannya
// sebagai peringatan.

export function addManualCast(
  workId: string,
  body: {
    name: string;
    characterName: string;
    role?: CastRole;
    photoUrl?: string | null;
    mdlUrl?: string | null;
    credits?: ManualCreditInput[];
  },
): Promise<ManualCastResult> {
  return request<ManualCastResult>(`/works/${workId}/cast/manual`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function deleteCastRow(workId: string, castId: string): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/works/${workId}/cast/${castId}`, {
    method: 'DELETE',
  });
}

export interface ParsedManualCredits {
  credits: ManualCreditInput[];
  /** Baris yang dilewati karena tidak ada judul yang bisa dibaca. */
  skipped: string[];
}

const CREDIT_YEAR_MIN = 1900;
const CREDIT_YEAR_MAX = 2100;

export function parseManualCredits(text: string): ParsedManualCredits {
  const credits: ManualCreditInput[] = [];
  const skipped: string[] = [];
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (line === '') continue;
    // Tahun di ujung: " ... (2026)". Tahun di luar rentang diabaikan
    // (bukan alasan melewati baris) — barisnya tetap disimpan.
    let year: number | null = null;
    let rest = line;
    const yearMatch = /\((\d{4})\)\s*$/.exec(line);
    if (yearMatch?.[1] !== undefined) {
      const parsed = Number.parseInt(yearMatch[1], 10);
      if (parsed >= CREDIT_YEAR_MIN && parsed <= CREDIT_YEAR_MAX) year = parsed;
      rest = line.slice(0, yearMatch.index).trim();
    }
    // Pemisah judul–karakter: em dash / en dash / strip, dengan
    // spasi di kedua sisi (atau di awal baris — "— Karakter" berarti
    // judul kosong). Judul boleh mengandung strip tanpa spasi
    // (mis. "Spider-Man") — karena itu pemisah wajib ber-spasi.
    let title = rest;
    let character: string | null = null;
    const dashMatch = /(?:^|\s)[—–-]\s+/.exec(rest);
    if (dashMatch !== null) {
      title = rest.slice(0, dashMatch.index).trim();
      character = rest.slice(dashMatch.index + dashMatch[0].length).trim() || null;
    }
    if (title === '') {
      skipped.push(line);
      continue;
    }
    credits.push({ title, character, year });
  }
  return { credits, skipped };
}

// ---------------------------------------------------------------------------
// Infobox orang + backfill bio (v1.7.8) — PRIVAT.
// updatePersonDetail: edit manual bio/tanggal lahir/dll + tanda
// pemeran penting. backfillPersonDetails: lengkapi bio & tanggal
// lahir pemeran utama/penting dari MDL/TMDB (server hanya mengisi
// field kosong; pendukung tidak terlalu penting tidak ikut).
// ---------------------------------------------------------------------------
export interface PersonDetailPatch {
  biography?: string | null;
  birthDate?: string | null;
  birthPlace?: string | null;
  nationality?: string | null;
  occupation?: string | null;
  altNames?: string[] | null;
  detailImportant?: boolean;
}

export function updatePersonDetail(
  personId: string,
  body: PersonDetailPatch,
): Promise<Record<string, unknown>> {
  return request<Record<string, unknown>>(`/persons/${personId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export interface BackfillResultItem {
  personId: string;
  name: string;
  status: 'filled' | 'no-data' | 'failed' | 'skipped';
  filled: string[];
  source: string | null;
  error: string | null;
}

export interface BackfillReport {
  summary: { total: number; filled: number; skipped: number; noData: number; failed: number };
  results: BackfillResultItem[];
}

export function backfillPersonDetails(personId?: string): Promise<BackfillReport> {
  return request<BackfillReport>('/persons/backfill', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(personId === undefined ? {} : { personId }),
  });
}
