import { listAttachments } from './attachments';
import { resolveCoverSrc, resolvePortraitSrc } from './covers';
import { request } from './works';

/**
 * Galeri gambar ala Fandom (v1.8.0) — bagian BACA SAJA, aman untuk
 * bundle publik.
 *
 * Sumber gambar, semuanya aset lokal yang sudah ada (tanpa hotlink):
 * - cover karya (`covers/…`), portrait karakter & foto aktor
 *   (`portraits/…`) — di-resolve lewat lib/covers seperti biasa;
 * - lampiran gambar (tabel attachments) untuk foto galeri tambahan
 *   karakter/aktor/karya. Lampiran adalah data privat: endpoint
 *   /api/attachments tidak publik, jadi pemanggil di build publik
 *   TIDAK boleh memanggil listEntityGalleryImages (Gallery.tsx
 *   menjaga ini dengan IS_PUBLIC_BUILD).
 *
 * Unggah/hapus ada di lib/gallery-admin.ts (privat saja) supaya
 * kontrol admin tidak masuk bundle publik.
 */

/** Entitas yang bisa punya galeri foto tambahan. */
export type GalleryEntityType = 'character' | 'person' | 'work';

export type GalleryImageKind = 'cover' | 'character' | 'cast' | 'primary' | 'attachment';

export interface GalleryImage {
  id: string;
  kind: GalleryImageKind;
  caption: string;
  subcaption?: string | null;
  /** URL siap pakai untuk <img src> (sudah di-resolve, lokal). */
  src: string;
  /** Tautan detail terkait (karakter/aktor/karya), bila ada. */
  href?: string | null;
  /** Id lampiran bila gambar ini dari attachments (bisa dihapus admin). */
  attachmentId?: string | null;
}

/** Foto utama entitas (portrait karakter / profile aktor / cover karya). */
export interface GalleryPrimaryImage {
  /** Path mentah dari API ("portraits/…" / "covers/…") atau null. */
  path: string | null | undefined;
  caption: string;
  subcaption?: string | null;
}

export function primaryGalleryImage(
  entityType: GalleryEntityType,
  primary: GalleryPrimaryImage | null | undefined,
): GalleryImage | null {
  if (!primary?.path) return null;
  const src =
    entityType === 'work' ? resolveCoverSrc(primary.path) : resolvePortraitSrc(primary.path);
  if (!src) return null;
  return {
    id: 'primary',
    kind: 'primary',
    caption: primary.caption,
    subcaption: primary.subcaption ?? null,
    src,
    href: null,
    attachmentId: null,
  };
}

/** URL inline lampiran gambar untuk <img> (privat; lihat API attachments). */
export function attachmentImageUrl(attachmentId: string): string {
  return `/api/attachments/${encodeURIComponent(attachmentId)}/download?inline=1`;
}

function captionFromFileName(fileName: string): string {
  return (
    fileName
      .replace(/\.[^.]*$/, '')
      .replace(/[-_]+/g, ' ')
      .trim() || fileName
  );
}

/**
 * Foto galeri tambahan satu entitas dari lampiran gambar.
 * PRIVAT SAJA — jangan panggil dari build publik.
 */
export async function listEntityGalleryImages(
  entityType: GalleryEntityType,
  entityId: string,
): Promise<GalleryImage[]> {
  const page = await listAttachments(entityType, entityId);
  return page.items
    .filter((attachment) => (attachment.mimeType ?? '').startsWith('image/'))
    .map((attachment) => ({
      id: `attachment-${attachment.id}`,
      kind: 'attachment' as const,
      caption: captionFromFileName(attachment.fileName),
      subcaption: null,
      src: attachmentImageUrl(attachment.id),
      href: null,
      attachmentId: attachment.id,
    }));
}

/* ------------------------------------------------------------------ */
/* Galeri + infobox karya di halaman Wiki (GET /api/wiki/:id/gallery)  */
/* ------------------------------------------------------------------ */

export interface WikiGalleryWork {
  id: string;
  title: string;
  originalTitle?: string | null;
  mediaType: string;
  status: string;
  releaseYear?: number | null;
  author: string;
  artist: string;
  studio: string;
  publisher: string;
  /** Rating personal 0-100; API mengosongkannya di mode publik. */
  rating?: number | null;
  coverPath?: string | null;
  genres: string[];
  totalChapter?: number | null;
  totalEpisode?: number | null;
  totalVolume?: number | null;
  totalSeason?: number | null;
  totalPage?: number | null;
}

interface WikiGalleryItemRaw {
  id: string;
  kind: GalleryImageKind;
  caption: string;
  subcaption: string | null;
  path: string | null;
  attachmentId: string | null;
  href: string | null;
}

export interface WikiGallery {
  work: WikiGalleryWork | null;
  items: GalleryImage[];
  volumeItems: GalleryImage[];
}

function resolveWikiGalleryItem(raw: WikiGalleryItemRaw): GalleryImage | null {
  const src = raw.attachmentId
    ? attachmentImageUrl(raw.attachmentId)
    : raw.kind === 'cover'
      ? resolveCoverSrc(raw.path)
      : resolvePortraitSrc(raw.path);
  if (!src) return null;
  return {
    id: raw.id,
    kind: raw.kind,
    caption: raw.caption,
    subcaption: raw.subcaption,
    src,
    href: raw.href,
    attachmentId: raw.attachmentId,
  };
}

export async function getWikiGallery(wikiPageId: string): Promise<WikiGallery> {
  const data = await request<{
    work: WikiGalleryWork | null;
    items: WikiGalleryItemRaw[];
    volumeItems: WikiGalleryItemRaw[];
  }>(`/wiki/${encodeURIComponent(wikiPageId)}/gallery`);
  const resolveAll = (rows: WikiGalleryItemRaw[]): GalleryImage[] =>
    rows.map(resolveWikiGalleryItem).filter((item): item is GalleryImage => item !== null);
  return {
    work: data.work,
    items: resolveAll(data.items ?? []),
    volumeItems: resolveAll(data.volumeItems ?? []),
  };
}
