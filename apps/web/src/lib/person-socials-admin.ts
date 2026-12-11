import { request } from './works';
import type { PersonSocialLink, SocialPlatform } from './cast';

/**
 * Client tambah/hapus media sosial orang (v1.7.4) — PRIVAT, hanya
 * untuk build privat.
 *
 * Data diketik user di halaman orang (mode privat): platform dari
 * daftar, handle opsional, URL wajib, centang "terverifikasi" hanya
 * untuk akun resmi yang sudah dicek (bukan akun fans). TIDAK ada
 * fetch ke platform mana pun dari sini — server hanya menyimpan
 * tautan yang diketik.
 *
 * File ini HANYA diimpor PersonSocialsPanel (komponen privat, hanya
 * dirender router privat lewat prop di PersonDetail) — tidak boleh
 * ada impor ke sini dari halaman/komponen bersama (PersonDetail)
 * atau dari bundle publik. Literal path privat di sini memang
 * sengaja tidak ada di lib/cast.ts.
 */
export function addPersonSocial(
  personId: string,
  body: {
    platform: SocialPlatform;
    handle?: string | null;
    url: string;
    verified?: boolean;
  },
): Promise<PersonSocialLink> {
  return request<PersonSocialLink>(`/persons/${personId}/socials`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function deletePersonSocial(
  personId: string,
  socialId: string,
): Promise<{ deleted: boolean }> {
  return request<{ deleted: boolean }>(`/persons/${personId}/socials/${socialId}`, {
    method: 'DELETE',
  });
}
