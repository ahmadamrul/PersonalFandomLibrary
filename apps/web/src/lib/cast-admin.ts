import { request } from './works';
import type { CastConfirmResult, CastPreview, CastPreviewMember, CastSource } from './cast';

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
