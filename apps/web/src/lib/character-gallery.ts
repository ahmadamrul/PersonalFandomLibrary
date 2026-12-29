import { request } from './works';

/**
 * Galeri karakter — bagian ADMIN (P1-5, audit-2), PRIVAT SAJA.
 *
 * File ini hanya boleh diimpor komponen privat (GalleryAdmin) supaya
 * kontrol unggah/hapus tidak masuk bundle publik. Jangan impor dari
 * Gallery.tsx atau halaman publik mana pun.
 *
 * Foto galeri karakter tinggal di tabel `character_gallery_images`
 * (bukan `attachments`): tabel itulah yang dihitung gate kelengkapan
 * karya (min. 3 foto per karakter penting). Tombol "Unggah Foto
 * Galeri" yang lama menulis ke `attachments` — fotonya tampil di
 * grid tapi gate tetap gagal. Endpoint di bawah menulis ke tabel
 * galeri, jadi foto dari UI langsung menambah hitungan gate.
 */

export interface CharacterGalleryImage {
  id: string;
  characterId: string;
  imagePath: string;
  sourceUrl: string | null;
  sourceImageUrl: string | null;
  caption: string | null;
  sortOrder: number;
  createdAt: number;
}

/** Baris galeri satu karakter, urut tampil. */
export function listCharacterGallery(characterId: string): Promise<CharacterGalleryImage[]> {
  return request<CharacterGalleryImage[]>(
    `/characters/${encodeURIComponent(characterId)}/gallery`,
  );
}

/** Tambah foto galeri dari file (JPG/PNG/WebP, maks 10 MB). */
export function uploadCharacterGalleryImage(
  characterId: string,
  file: File,
): Promise<CharacterGalleryImage> {
  const form = new FormData();
  form.append('image', file);
  return request<CharacterGalleryImage>(
    `/characters/${encodeURIComponent(characterId)}/gallery`,
    { method: 'POST', body: form },
  );
}

/** Tambah foto galeri dari URL (host harus di allowlist portrait). */
export function uploadCharacterGalleryImageByUrl(
  characterId: string,
  input: { url: string; sourceUrl?: string | null; caption?: string | null },
): Promise<CharacterGalleryImage> {
  return request<CharacterGalleryImage>(
    `/characters/${encodeURIComponent(characterId)}/gallery`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
}

/** Hapus satu foto galeri (baris + file di storage ikut terhapus). */
export async function deleteCharacterGalleryImage(
  characterId: string,
  imageId: string,
): Promise<void> {
  await request<void>(
    `/characters/${encodeURIComponent(characterId)}/gallery/${encodeURIComponent(imageId)}`,
    { method: 'DELETE' },
  );
}
