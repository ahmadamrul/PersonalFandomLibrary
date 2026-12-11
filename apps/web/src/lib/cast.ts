import { request } from './works';

/**
 * Client pemeran / cast (v1.7.0) — bagian BACA SAJA, aman untuk
 * bundle publik.
 *
 * - listWorkCast: daftar pemeran satu karya (foto + nama + karakter).
 * - getPerson: detail orang + filmografi (dengan workId library bila
 *   judulnya match).
 *
 * Semua request lewat helper `request` dari lib/works — error API
 * (envelope {error:{message}}) dilempar sebagai Error dengan pesan
 * asli API, supaya halaman bisa menampilkannya apa adanya.
 *
 * Pengambilan + konfirmasi pemeran (fetch/confirm) TIDAK ada di file
 * ini — keduanya privat dan hidup di lib/cast-admin.ts, yang hanya
 * diimpor komponen privat (CastFetchPanel). File ini sengaja tidak
 * berisi literal path privat apa pun supaya bundle publik tetap
 * bersih (lihat docs/BUILD_MODES.md + tes buildModes).
 */

export type CastSource = 'mydramalist' | 'tmdb';
export type CastRole = 'main' | 'support' | 'guest';

export interface CastPreviewMember {
  sourcePersonId: number;
  personUrl: string;
  name: string;
  character: string;
  role: CastRole;
  order: number;
  /** URL foto untuk PREVIEW saja — yang disimpan harus file lokal. */
  photoUrl: string | null;
}

export interface CastPreview {
  source: CastSource;
  /** Judul drama menurut sumber (untuk verifikasi user di preview). */
  dramaTitle: string;
  dramaUrl: string;
  matchedVia: 'link' | 'search';
  members: CastPreviewMember[];
}

export interface CastConfirmResult {
  saved: number;
  photoFailures: { name: string; reason: string }[];
  notes: string[];
}

export interface WorkCastItem {
  /** Id baris work_cast (untuk hapus satu baris, privat). */
  id: string;
  personId: string;
  name: string;
  profilePath: string | null;
  characterName: string;
  role: CastRole;
  orderIndex: number;
}

/** Satu kredit filmografi untuk entri manual (v1.7.1). */
export interface ManualCreditInput {
  title: string;
  character?: string | null;
  year?: number | null;
}

export interface ManualCastResult {
  personId: string;
  castId: string;
  name: string;
  characterName: string;
  role: CastRole;
  profilePath: string | null;
  photoFailed: boolean;
  photoError: string | null;
  creditsAdded: number;
  creditsSkipped: number;
  notes: string[];
}

export interface PersonCredit {
  id: string;
  source: string;
  title: string;
  character: string | null;
  year: number | null;
  mediaType: string;
  posterPath: string | null;
  /** Id karya library bila judulnya match, null kalau tidak ada. */
  workId: string | null;
}

/** Platform media sosial orang (v1.7.4). Daftar ini harus sama dengan
 *  socialPlatformSchema di apps/api/src/routes/cast.ts. */
export type SocialPlatform =
  'instagram' | 'weibo' | 'douyin' | 'xiaohongshu' | 'x' | 'tiktok' | 'youtube' | 'other';

/** Label tampil per platform — dipakai daftar publik + form privat. */
export const SOCIAL_PLATFORMS: { value: SocialPlatform; label: string }[] = [
  { value: 'instagram', label: 'Instagram' },
  { value: 'weibo', label: 'Weibo' },
  { value: 'douyin', label: 'Douyin' },
  { value: 'xiaohongshu', label: 'Xiaohongshu' },
  { value: 'x', label: 'X' },
  { value: 'tiktok', label: 'TikTok' },
  { value: 'youtube', label: 'YouTube' },
  { value: 'other', label: 'Lainnya' },
];

export function socialPlatformLabel(platform: string): string {
  return SOCIAL_PLATFORMS.find((entry) => entry.value === platform)?.label ?? platform;
}

/** Satu tautan media sosial orang (v1.7.4). */
export interface PersonSocialLink {
  id: string;
  platform: SocialPlatform;
  handle: string | null;
  url: string;
  verified: boolean;
}

export function listPersonSocials(personId: string): Promise<{ items: PersonSocialLink[] }> {
  return request<{ items: PersonSocialLink[] }>(`/persons/${personId}/socials`);
}

export interface PersonDetail {
  id: string;
  name: string;
  biography: string | null;
  profilePath: string | null;
  credits: PersonCredit[];
}

export function listWorkCast(workId: string): Promise<{ items: WorkCastItem[] }> {
  return request<{ items: WorkCastItem[] }>(`/works/${workId}/cast`);
}

export function getPerson(personId: string): Promise<PersonDetail> {
  return request<PersonDetail>(`/persons/${personId}`);
}
