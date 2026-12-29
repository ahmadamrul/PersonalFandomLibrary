/**
 * Helper cover karya.
 *
 * Kontrak import (round 4): cover lokal di DB tersimpan sebagai
 * coverPath "covers/<nama-file>" dan disajikan API lewat
 * GET /api/covers/:file. Cover eksternal (URL http(s)) dipakai langsung.
 * Semua pemakaian coverPath karya di web harus lewat sini supaya cover
 * lokal tidak rusak (sebelumnya coverPath dipakai mentah sebagai src).
 * Portrait karakter mengikuti pola yang sama lewat resolvePortraitSrc
 * di bawah (sejak v1.7.3 — sebelumnya portraitPath dipakai mentah dan
 * foto yang sudah tersimpan tidak tampil).
 */
export function resolveCoverSrc(coverPath: string | null | undefined): string | null {
  if (!coverPath) return null;
  if (coverPath.startsWith('covers/')) {
    return `/api/covers/${coverPath.slice('covers/'.length)}`;
  }
  return coverPath;
}

/**
 * Helper foto pemeran (v1.7.0).
 *
 * Portrait aktor di DB tersimpan sebagai profilePath
 * "portraits/<nama-file>" dan disajikan API lewat
 * GET /api/portraits/:file. Nilai selain itu (URL http(s) — hanya
 * muncul di preview sebelum confirm) dipakai langsung.
 */
export function resolvePortraitSrc(profilePath: string | null | undefined): string | null {
  if (!profilePath) return null;
  if (profilePath.startsWith('portraits/')) {
    return `/api/portraits/${profilePath.slice('portraits/'.length)}`;
  }
  return profilePath;
}

/**
 * Foto utama karakter (v1.8.18): still pertama galeri bila ada,
 * fallback ke headshot aktor (portraitPath), terakhir null —
 * pemanggil menampilkan inisial bila null. Satu-satunya tempat
 * logika still→portrait tinggal — dipakai kartu tab Wiki DAN
 * foto utama halaman detail, supaya keduanya tidak bisa drift.
 */
export function resolveCharacterImage(character: {
  firstGalleryImagePath?: string | null;
  portraitPath?: string | null;
}): string | null {
  return (
    resolvePortraitSrc(character.firstGalleryImagePath) ??
    resolvePortraitSrc(character.portraitPath)
  );
}
