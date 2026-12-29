import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2, Upload } from 'lucide-react';
import {
  deleteCharacterGalleryImage,
  listCharacterGallery,
  uploadCharacterGalleryImage,
  uploadCharacterGalleryImageByUrl,
  type CharacterGalleryImage,
} from '../lib/character-gallery';
import { resolvePortraitSrc } from '../lib/covers';
import {
  deleteGalleryImage,
  uploadGalleryImage,
  validateGalleryImageFile,
} from '../lib/gallery-admin';
import { formatFileSize, type Attachment } from '../lib/attachments';
import { listEntityGalleryImages, type GalleryEntityType } from '../lib/gallery';
import { galleryQueryKey } from './Gallery';
import { Button } from './ui';

/**
 * Kontrol admin galeri (v1.8.0) — PRIVAT SAJA, pola sama seperti
 * PersonDetailAdmin/CharacterRelationshipAdmin: komponen ini hanya
 * boleh diimpor dari jalur privat (router.tsx) dan di-inject ke
 * halaman lewat render prop, supaya unggah/hapus tidak masuk bundle
 * publik. JANGAN impor dari Gallery.tsx atau halaman publik.
 *
 * Cara pasang (koordinator): lihat laporan pekerja D — intinya
 *   <Gallery entityType="character" entityId={id} primaryImage={...}
 *     editMode={editMode}
 *     renderAdmin={(p) => <GalleryAdmin {...p} />} />
 * atau taruh <GalleryAdmin entityType entityId editMode /> tepat di
 * bawah <Gallery> (query key sama, cache berbagi).
 *
 * Hanya tampil saat editMode. Foto utama (portrait/profile) tidak
 * bisa dihapus dari sini — itu diatur panel foto utama yang sudah
 * ada; yang dihapus hanya foto galeri tambahan.
 *
 * Dua penyimpanan galeri (P1-5, audit-2) — JANGAN disamakan lagi:
 * - entityType 'character': baris `character_gallery_images`
 *   (lib/character-gallery.ts). Inilah yang dihitung gate kelengkapan
 *   karya (min. 3 foto), jadi foto yang diunggah dari sini langsung
 *   menambah hitungan gate.
 * - entityType 'person'/'work': lampiran gambar biasa (tabel
 *   attachments, lib/gallery-admin.ts) seperti sebelumnya — galeri
 *   aktor/karya memang berbasis lampiran dan tidak dihitung gate.
 */
export default function GalleryAdmin({
  entityType,
  entityId,
  editMode,
}: {
  entityType: GalleryEntityType;
  entityId: string;
  editMode: boolean;
}) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  // Tambah dari URL (karakter saja) — pola panel Ganti Foto.
  const [galleryUrl, setGalleryUrl] = useState('');
  const [galleryUrlError, setGalleryUrlError] = useState<string | null>(null);

  // Galeri karakter = tabel character_gallery_images (dihitung gate).
  const isCharacterGallery = entityType === 'character';

  const queryKey = galleryQueryKey(entityType, entityId);
  const { data: images } = useQuery({
    queryKey,
    queryFn: () => listEntityGalleryImages(entityType, entityId),
    enabled: editMode && !isCharacterGallery,
  });

  const { data: characterGallery } = useQuery({
    queryKey: ['character-gallery', entityId],
    queryFn: () => listCharacterGallery(entityId),
    enabled: editMode && isCharacterGallery,
  });

  const invalidateGallery = () => {
    void queryClient.invalidateQueries({ queryKey });
    if (isCharacterGallery) {
      // Grid galeri membaca character.gallery dari endpoint detail.
      void queryClient.invalidateQueries({ queryKey: ['character-gallery', entityId] });
      void queryClient.invalidateQueries({ queryKey: ['character', entityId] });
      void queryClient.invalidateQueries({ queryKey: ['characters'] });
    }
  };

  const uploadMutation = useMutation<Attachment | CharacterGalleryImage, Error, File>({
    mutationFn: (file: File) =>
      isCharacterGallery
        ? uploadCharacterGalleryImage(entityId, file)
        : uploadGalleryImage(entityType, entityId, file),
    onSuccess: () => {
      setValidationError(null);
      invalidateGallery();
    },
    onError: (error) => {
      setValidationError(error instanceof Error ? error.message : 'Gagal mengunggah foto.');
    },
  });

  const uploadUrlMutation = useMutation({
    mutationFn: (url: string) =>
      uploadCharacterGalleryImageByUrl(entityId, { url: url.trim() }),
    onSuccess: () => {
      setGalleryUrlError(null);
      setGalleryUrl('');
      invalidateGallery();
    },
    onError: (error) => {
      setGalleryUrlError(
        error instanceof Error ? error.message : 'Gagal menambahkan foto dari URL.',
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (imageId: string) =>
      isCharacterGallery
        ? deleteCharacterGalleryImage(entityId, imageId)
        : deleteGalleryImage(imageId),
    onSuccess: () => {
      setConfirmingDeleteId(null);
      invalidateGallery();
    },
  });

  if (!editMode) return null;

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const validation = validateGalleryImageFile(file);
    if (validation) {
      setValidationError(validation);
      return;
    }
    setValidationError(null);
    uploadMutation.mutate(file);
  };

  const handleUrlSubmit = () => {
    const url = galleryUrl.trim();
    if (url === '') {
      setGalleryUrlError('Isi dulu URL gambarnya.');
      return;
    }
    setGalleryUrlError(null);
    uploadUrlMutation.mutate(url);
  };

  // Baris yang bisa dihapus dari panel ini: foto galeri karakter
  // (tabel character_gallery_images) atau lampiran gambar (person/work).
  const deletable = isCharacterGallery
    ? (characterGallery ?? []).map((image) => ({
        id: `gallery-${image.id}`,
        imageId: image.id,
        src: resolvePortraitSrc(image.imagePath),
        caption: image.caption ?? 'Foto galeri',
      }))
    : (images ?? [])
        .filter((image) => image.attachmentId)
        .map((image) => ({
          id: image.id,
          imageId: image.attachmentId as string,
          src: image.src,
          caption: image.caption,
        }));

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="ghost"
          disabled={uploadMutation.isPending}
          onClick={() => fileInputRef.current?.click()}
        >
          <Upload className="h-4 w-4" />
          {uploadMutation.isPending ? 'Mengunggah…' : 'Unggah Foto Galeri'}
        </Button>
        <p className="text-xs text-[rgb(var(--color-text-muted))]">
          JPG/PNG/WebP, maks {formatFileSize(10 * 1024 * 1024)}. Tersimpan lokal seperti
          cover/portrait.
          {isCharacterGallery
            ? ' Foto galeri karakter dihitung untuk syarat kelengkapan karya (min. 3 foto).'
            : null}
        </p>
      </div>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        aria-label="Pilih foto galeri"
        onChange={handleFileChange}
      />
      {isCharacterGallery ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <input
            type="url"
            value={galleryUrl}
            onChange={(event) => setGalleryUrl(event.target.value)}
            placeholder="atau tempel URL gambar (host resmi)…"
            aria-label="URL foto galeri"
            className="min-w-0 flex-1 rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-1.5 text-sm"
          />
          <Button
            variant="ghost"
            disabled={uploadUrlMutation.isPending}
            onClick={handleUrlSubmit}
          >
            {uploadUrlMutation.isPending ? 'Menambahkan…' : 'Tambah dari URL'}
          </Button>
        </div>
      ) : null}
      {validationError ? (
        <p className="mt-2 text-sm text-red-600" role="alert">
          {validationError}
        </p>
      ) : null}
      {galleryUrlError ? (
        <p className="mt-2 text-sm text-red-600" role="alert">
          {galleryUrlError}
        </p>
      ) : null}
      {deleteMutation.isError ? (
        <p className="mt-2 text-sm text-red-600" role="alert">
          Gagal menghapus foto galeri. Coba lagi.
        </p>
      ) : null}
      {deletable.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {deletable.map((image) => (
            <li
              key={image.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[rgb(var(--color-border))] px-3 py-2 text-sm"
            >
              <span className="flex min-w-0 items-center gap-2">
                {image.src ? (
                  <img
                    src={image.src}
                    alt=""
                    className="h-9 w-9 shrink-0 rounded-md object-cover"
                  />
                ) : null}
                <span className="truncate">{image.caption}</span>
              </span>
              {confirmingDeleteId === image.imageId ? (
                <span className="flex items-center gap-2">
                  <Button
                    variant="danger"
                    className="px-2 py-1"
                    disabled={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate(image.imageId)}
                  >
                    Ya, hapus
                  </Button>
                  <Button
                    variant="ghost"
                    className="px-2 py-1"
                    onClick={() => setConfirmingDeleteId(null)}
                  >
                    Batal
                  </Button>
                </span>
              ) : (
                <Button
                  variant="ghost"
                  className="px-2 py-1 text-red-600"
                  aria-label={`Hapus foto ${image.caption}`}
                  onClick={() => setConfirmingDeleteId(image.imageId)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
