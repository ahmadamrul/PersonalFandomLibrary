import { and, count, eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import {
  attachments,
  characterAppearances,
  characterGalleryImages,
  characterRelationships,
  characters,
  works,
} from '../db/schema.js';
import { deleteStoredFile } from './storage.js';

// ---------------------------------------------------------------------------
// Dampak hapus karya / karakter (P1-6, audit-2)
// ---------------------------------------------------------------------------
// Hapus karya/karakter dulu meninggalkan file + lampiran yatim dan
// mengubah karakter jadi `work_id NULL` tanpa peringatan apa pun.
// Dua hal yang diperbaiki di sini, dipakai route DELETE + dialog
// konfirmasi UI:
// 1. `get*DeleteImpact` — hitung dulu apa yang akan terjadi, supaya
//    dialog konfirmasi menyebut efeknya dengan angka nyata (bukan
//    tebakan UI dari cache yang bisa stale).
// 2. `delete*OwnedFiles` — sesudah baris DB terhapus, bersihkan file
//    storage + baris lampiran yang dimiliki entitas itu, supaya tidak
//    ada yatim baru. File yang sudah hilang di disk tidak menggagalkan
//    hapus (baris DB sumber kebenaran; lihat deleteStoredFile).
//
// Yang TIDAK ikut dibersihkan (sengaja, di luar P1-6):
// - Karakter karya yang dihapus: tetap ada sebagai karakter tanpa
//   karya (`work_id NULL` — perilaku FK `set null` yang sudah ada);
//   portrait + galeri + lampirannya tetap milik karakter itu.
// - File yatim LAMA yang sudah ada sebelum perbaikan ini (P2-10).
// - Baris notes/teori/diskusi/wiki yang `workId`-nya `set null`:
//   konten itu tetap ada, hanya lepas dari karya (perilaku FK lama).

export interface WorkDeleteImpact {
  workId: string;
  title: string;
  /** Karakter yang akan jadi tanpa karya (tetap ada, work_id NULL). */
  characterCount: number;
  /** Lampiran milik karya yang baris + filenya ikut terhapus. */
  attachmentCount: number;
  /** Cover karya ikut terhapus dari storage. */
  hasCover: boolean;
}

export interface CharacterDeleteImpact {
  characterId: string;
  name: string;
  /** Foto portrait ikut terhapus dari storage. */
  hasPortrait: boolean;
  /** Foto galeri (character_gallery_images) yang ikut terhapus. */
  galleryImageCount: number;
  /** Lampiran milik karakter yang baris + filenya ikut terhapus. */
  attachmentCount: number;
  /** Relasi yang ikut terhapus (cascade FK). */
  relationshipCount: number;
  /** Kemunculan yang ikut terhapus (cascade FK). */
  appearanceCount: number;
}

export async function getWorkDeleteImpact(workId: string): Promise<WorkDeleteImpact | null> {
  const workRows = await db
    .select({ id: works.id, title: works.title, coverPath: works.coverPath })
    .from(works)
    .where(eq(works.id, workId))
    .limit(1);
  const work = workRows[0];
  if (work === undefined) return null;
  const [characterCount, attachmentCount] = await Promise.all([
    db
      .select({ value: count() })
      .from(characters)
      .where(eq(characters.workId, workId))
      .then((rows) => rows[0]?.value ?? 0),
    // Lampiran karya hanya yang entityType 'work' — lampiran karakter
    // karya itu bukan milik karya dan tetap ada bersama karakternya.
    db
      .select({ value: count() })
      .from(attachments)
      .where(and(eq(attachments.entityType, 'work'), eq(attachments.entityId, workId)))
      .then((rows) => rows[0]?.value ?? 0),
  ]);
  return {
    workId: work.id,
    title: work.title,
    characterCount,
    attachmentCount,
    hasCover: work.coverPath !== null && work.coverPath.trim() !== '',
  };
}

export async function getCharacterDeleteImpact(
  characterId: string,
): Promise<CharacterDeleteImpact | null> {
  const charRows = await db
    .select({ id: characters.id, name: characters.name, portraitPath: characters.portraitPath })
    .from(characters)
    .where(eq(characters.id, characterId))
    .limit(1);
  const character = charRows[0];
  if (character === undefined) return null;
  const [galleryImageCount, attachmentCount, outgoingRels, incomingRels, appearanceCount] =
    await Promise.all([
      db
        .select({ value: count() })
        .from(characterGalleryImages)
        .where(eq(characterGalleryImages.characterId, characterId))
        .then((rows) => rows[0]?.value ?? 0),
      db
        .select({ value: count() })
        .from(attachments)
        .where(
          and(eq(attachments.entityType, 'character'), eq(attachments.entityId, characterId)),
        )
        .then((rows) => rows[0]?.value ?? 0),
      db
        .select({ value: count() })
        .from(characterRelationships)
        .where(eq(characterRelationships.fromId, characterId))
        .then((rows) => rows[0]?.value ?? 0),
      db
        .select({ value: count() })
        .from(characterRelationships)
        .where(eq(characterRelationships.toId, characterId))
        .then((rows) => rows[0]?.value ?? 0),
      db
        .select({ value: count() })
        .from(characterAppearances)
        .where(eq(characterAppearances.characterId, characterId))
        .then((rows) => rows[0]?.value ?? 0),
    ]);
  return {
    characterId: character.id,
    name: character.name,
    hasPortrait: character.portraitPath !== null && character.portraitPath.trim() !== '',
    galleryImageCount,
    attachmentCount,
    relationshipCount: outgoingRels + incomingRels,
    appearanceCount,
  };
}

/**
 * Hapus baris lampiran milik satu entitas + kembalikan path file-nya,
 * supaya pemanggil bisa meng-unlink file sesudah transaksi DB sukses.
 * (File dihapus sesudah DB, bukan di dalam transaksi — unlink tidak
 * bisa di-rollback; baris DB adalah sumber kebenaran.)
 */
export async function deleteEntityAttachmentRows(
  entityType: string,
  entityId: string,
): Promise<string[]> {
  const rows = await db
    .select({ id: attachments.id, storedPath: attachments.storedPath })
    .from(attachments)
    .where(and(eq(attachments.entityType, entityType), eq(attachments.entityId, entityId)));
  if (rows.length > 0) {
    await db
      .delete(attachments)
      .where(and(eq(attachments.entityType, entityType), eq(attachments.entityId, entityId)));
  }
  return rows.map((row) => row.storedPath);
}

/** Unlink tiap path storage; file yang hilang / di luar root dilewati. */
export function removeStoredFiles(paths: (string | null | undefined)[]): void {
  for (const path of paths) {
    if (path !== null && path !== undefined && path !== '') deleteStoredFile(path);
  }
}
