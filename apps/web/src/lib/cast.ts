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
  /** 1 = pemeran penting (v1.7.8): nama bisa diklik walau billing pendukung. */
  detailImportant?: number;
}

/**
 * Nama pemeran bisa diklik ke halaman detail hanya bila pemeran
 * utama atau ditandai penting; pendukung yang tidak terlalu
 * penting cukup nama teks biasa (v1.7.8).
 */
export function isCastClickable(member: WorkCastItem): boolean {
  return member.role === 'main' || member.detailImportant === 1;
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
  /** Infobox aktor (v1.7.8); birthDate ISO YYYY-MM-DD. */
  birthDate?: string | null;
  birthPlace?: string | null;
  nationality?: string | null;
  occupation?: string | null;
  altNames?: string[] | null;
  detailImportant?: boolean;
  isMainCast?: boolean;
  credits: PersonCredit[];
}

const MONTH_NAMES_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

/** "1998-07-31" -> "31 Juli 1998"; format lain dikembalikan apa adanya. */
export function formatBirthDateId(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (match === null) return iso;
  const month = MONTH_NAMES_ID[Number.parseInt(match[2] ?? '1', 10) - 1] ?? match[2];
  return `${Number.parseInt(match[3] ?? '1', 10)} ${month} ${match[1]}`;
}

/** Umur terhitung dari tanggal lahir ISO; null bila tidak masuk akal. */
export function ageFromBirthDate(iso: string, now: Date = new Date()): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (match === null) return null;
  let age = now.getFullYear() - Number.parseInt(match[1] ?? '0', 10);
  const monthDiff = now.getMonth() + 1 - Number.parseInt(match[2] ?? '1', 10);
  if (
    monthDiff < 0 ||
    (monthDiff === 0 && now.getDate() < Number.parseInt(match[3] ?? '1', 10))
  ) {
    age -= 1;
  }
  return age >= 0 && age < 150 ? age : null;
}

export function listWorkCast(workId: string): Promise<{ items: WorkCastItem[] }> {
  return request<{ items: WorkCastItem[] }>(`/works/${workId}/cast`);
}

export function getPerson(personId: string): Promise<PersonDetail> {
  return request<PersonDetail>(`/persons/${personId}`);
}
