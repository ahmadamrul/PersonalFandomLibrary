import {
  deleteAttachment,
  MAX_ATTACHMENT_BYTES,
  uploadAttachment,
  validateAttachmentFile,
  type Attachment,
} from './attachments';
import type { GalleryEntityType } from './gallery';

/**
 * Galeri — bagian ADMIN (v1.8.0), PRIVAT SAJA.
 *
 * File ini hanya boleh diimpor komponen privat (GalleryAdmin.tsx,
 * yang di-wire koordinator lewat router privat seperti
 * PersonDetailAdmin/CharacterRelationshipAdmin) supaya kontrol
 * unggah/hapus tidak masuk bundle publik. Jangan impor dari
 * Gallery.tsx atau halaman publik mana pun.
 *
 * Foto galeri disimpan sebagai lampiran gambar biasa (tabel
 * attachments, storage lokal attachments/<entityType>/) — tidak ada
 * tabel/migrasi baru. entityType 'person' ditambahkan ke API
 * attachments di v1.8.0 untuk galeri aktor.
 */

export { MAX_ATTACHMENT_BYTES };

/** Hanya gambar yang boleh masuk galeri (jpeg/png/webp seperti API). */
export function validateGalleryImageFile(file: File): string | null {
  const baseError = validateAttachmentFile(file);
  if (baseError) return baseError;
  if (!file.type.startsWith('image/')) {
    return 'Galeri hanya menerima file gambar (JPG, PNG, atau WebP).';
  }
  return null;
}

export function uploadGalleryImage(
  entityType: GalleryEntityType,
  entityId: string,
  file: File,
): Promise<Attachment> {
  return uploadAttachment(entityType, entityId, file);
}

export function deleteGalleryImage(attachmentId: string): Promise<void> {
  return deleteAttachment(attachmentId);
}
