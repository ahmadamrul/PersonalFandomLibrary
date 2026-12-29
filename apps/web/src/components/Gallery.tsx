import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Images, X } from 'lucide-react';
import {
  listEntityGalleryImages,
  primaryGalleryImage,
  type GalleryEntityType,
  type GalleryImage,
  type GalleryPrimaryImage,
} from '../lib/gallery';
import { IS_PUBLIC_BUILD } from '../lib/appMode';
import { Card } from './ui';

/**
 * Galeri gambar ala Fandom (v1.8.0) — komponen BACA, aman untuk
 * bundle publik. Grid foto kotak sudut membulat + caption; klik
 * membuka lightbox besar dengan caption dan navigasi prev/next.
 *
 * Dua cara pakai:
 * 1. <GalleryGrid images={...} /> — presentasional murni (dipakai
 *    WikiDetail untuk galeri karya).
 * 2. <Gallery entityType entityId primaryImage editMode renderAdmin />
 *    — galeri satu karakter/aktor/karya: foto utama tampil pertama,
 *    lalu foto tambahan dari lampiran gambar. Lampiran privat, jadi
 *    di build publik hanya foto utama yang tampil dan endpoint
 *    lampiran tidak pernah dipanggil.
 *
 * Kontrol unggah/hapus TIDAK ada di file ini (supaya tidak masuk
 * bundle publik). Koordinator memasang GalleryAdmin (privat) lewat
 * prop renderAdmin dari router privat, atau menaruh <GalleryAdmin>
 * tepat di bawah <Gallery> — keduanya berbagi query key yang sama.
 */

export const galleryQueryKey = (entityType: GalleryEntityType, entityId: string) =>
  ['gallery-images', entityType, entityId] as const;

function Lightbox({
  images,
  index,
  onClose,
  onNavigate,
}: {
  images: GalleryImage[];
  index: number;
  onClose: () => void;
  onNavigate: (index: number) => void;
}) {
  const image = images[index];
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  // Fokus masuk ke tombol tutup saat lightbox dibuka dan kembali ke
  // elemen pemicu saat ditutup (keyboard/screen reader tidak hilang).
  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();
    return () => previouslyFocused?.focus?.();
  }, []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowLeft' && index > 0) onNavigate(index - 1);
      if (event.key === 'ArrowRight' && index < images.length - 1) onNavigate(index + 1);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [index, images.length, onClose, onNavigate]);

  if (!image) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Galeri: ${image.caption}`}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/85 p-4"
      onClick={onClose}
    >
      <button
        ref={closeButtonRef}
        type="button"
        aria-label="Tutup galeri"
        className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20 focus:outline-none focus:ring-2 focus:ring-white"
        onClick={onClose}
      >
        <X className="h-5 w-5" />
      </button>
      {index > 0 ? (
        <button
          type="button"
          aria-label="Foto sebelumnya"
          className="absolute left-4 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
          onClick={(event) => {
            event.stopPropagation();
            onNavigate(index - 1);
          }}
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
      ) : null}
      {index < images.length - 1 ? (
        <button
          type="button"
          aria-label="Foto berikutnya"
          className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
          onClick={(event) => {
            event.stopPropagation();
            onNavigate(index + 1);
          }}
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      ) : null}
      <img
        src={image.src}
        alt={image.caption}
        className="max-h-[80vh] max-w-full rounded-lg object-contain"
        onClick={(event) => event.stopPropagation()}
      />
      <div className="mt-3 text-center text-white" onClick={(event) => event.stopPropagation()}>
        <p className="font-medium">{image.caption}</p>
        {image.subcaption ? <p className="text-sm text-white/70">{image.subcaption}</p> : null}
        {image.href ? (
          <Link to={image.href} className="text-sm text-white/80 underline hover:text-white">
            Buka halaman
          </Link>
        ) : null}
        <p className="mt-1 text-xs text-white/50">
          {index + 1} / {images.length}
        </p>
      </div>
    </div>
  );
}

export function GalleryGrid({ images, emptyText }: { images: GalleryImage[]; emptyText?: string }) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  if (images.length === 0) {
    return emptyText ? (
      <p className="text-sm text-[rgb(var(--color-text-muted))]">{emptyText}</p>
    ) : null;
  }

  return (
    <>
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-5">
        {images.map((image, index) => (
          <figure key={image.id} className="min-w-0">
            <button
              type="button"
              className="block w-full overflow-hidden rounded-lg border border-[rgb(var(--color-border))] focus:outline-none focus:ring-2 focus:ring-accent"
              aria-label={`Lihat foto ${image.caption}`}
              onClick={() => setLightboxIndex(index)}
            >
              <img
                src={image.src}
                alt={image.caption}
                loading="lazy"
                className="aspect-square w-full object-cover transition-transform hover:scale-105"
              />
            </button>
            <figcaption className="mt-1 truncate text-center text-xs text-[rgb(var(--color-text-muted))]">
              {image.caption}
              {image.subcaption ? (
                <span className="block truncate text-[11px] opacity-75">{image.subcaption}</span>
              ) : null}
            </figcaption>
          </figure>
        ))}
      </div>
      {lightboxIndex !== null ? (
        <Lightbox
          images={images}
          index={lightboxIndex}
          onClose={() => setLightboxIndex(null)}
          onNavigate={setLightboxIndex}
        />
      ) : null}
    </>
  );
}

export interface GalleryProps {
  entityType: GalleryEntityType;
  entityId: string;
  /** Foto utama (portrait/profile/cover) — tampil pertama bila ada. */
  primaryImage?: GalleryPrimaryImage | null;
  /**
   * Foto tambahan dari sumber baca-saja lain (v1.8.8: galeri karakter
   * dari endpoint detail — tabel character_gallery_images). Tampil
   * setelah foto utama, sebelum lampiran. Aset lokal, aman publik.
   */
  extraImages?: GalleryImage[];
  /** Mode Edit halaman induk; diteruskan ke renderAdmin. */
  editMode?: boolean;
  title?: string;
  /**
   * Slot admin privat (GalleryAdmin) yang di-inject koordinator dari
   * router privat. Hanya dirender saat editMode true. Tanpa prop ini
   * galeri murni baca — aman di build publik.
   */
  renderAdmin?: (props: {
    entityType: GalleryEntityType;
    entityId: string;
    editMode: boolean;
  }) => ReactNode;
}

export default function Gallery({
  entityType,
  entityId,
  primaryImage,
  extraImages,
  editMode = false,
  title = 'Galeri',
  renderAdmin,
}: GalleryProps) {
  const primary = primaryGalleryImage(entityType, primaryImage);
  // Lampiran privat: di build publik jangan panggil endpoint-nya sama
  // sekali (404 di API publik) — cukup foto utama yang memang publik.
  const attachmentsQuery = useQuery({
    queryKey: galleryQueryKey(entityType, entityId),
    queryFn: () => listEntityGalleryImages(entityType, entityId),
    enabled: !IS_PUBLIC_BUILD,
  });

  // Foto yang sama jangan tampil dua kali: pemanggil boleh memakai
  // still pertama galeri sebagai foto utama SEKALIGUS foto itu tetap
  // ada di extraImages (halaman detail karakter, v1.8.18) — dedup by
  // src di sini supaya lightbox/grid tidak mengulanginya. Urutan
  // pertama menang (foto utama tetap di depan).
  const seenSrcs = new Set<string>();
  const images: GalleryImage[] = [
    ...(primary ? [primary] : []),
    ...(extraImages ?? []),
    ...(attachmentsQuery.data ?? []),
  ].filter((image) => {
    if (seenSrcs.has(image.src)) return false;
    seenSrcs.add(image.src);
    return true;
  });

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Images className="h-4 w-4" />
          {title} ({images.length})
        </h2>
      </div>
      {attachmentsQuery.isPending && !IS_PUBLIC_BUILD ? (
        <div
          className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-5"
          aria-label="Memuat galeri"
          aria-busy="true"
        >
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className="aspect-square animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      ) : attachmentsQuery.isError ? (
        <p className="text-sm text-red-600">Gagal memuat galeri. Coba lagi nanti.</p>
      ) : (
        <GalleryGrid
          images={images}
          emptyText={
            editMode
              ? 'Belum ada foto galeri. Unggah foto pertama lewat kontrol di bawah.'
              : 'Belum ada foto galeri.'
          }
        />
      )}
      {editMode && renderAdmin ? (
        <div className="mt-4 border-t border-[rgb(var(--color-border))] pt-4">
          {renderAdmin({ entityType, entityId, editMode })}
        </div>
      ) : null}
    </Card>
  );
}
