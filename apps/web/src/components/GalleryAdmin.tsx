import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2, Upload } from 'lucide-react';
import {
  deleteGalleryImage,
  uploadGalleryImage,
  validateGalleryImageFile,
} from '../lib/gallery-admin';
import { formatFileSize } from '../lib/attachments';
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
 * ada; yang dihapus hanya foto galeri tambahan (lampiran).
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

  const queryKey = galleryQueryKey(entityType, entityId);
  const { data: images } = useQuery({
    queryKey,
    queryFn: () => listEntityGalleryImages(entityType, entityId),
    enabled: editMode,
  });

  const uploadMutation = useMutation({
    mutationFn: (file: File) => uploadGalleryImage(entityType, entityId, file),
    onSuccess: () => {
      setValidationError(null);
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (error) => {
      setValidationError(error instanceof Error ? error.message : 'Gagal mengunggah foto.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (attachmentId: string) => deleteGalleryImage(attachmentId),
    onSuccess: () => {
      setConfirmingDeleteId(null);
      void queryClient.invalidateQueries({ queryKey });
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

  const deletable = (images ?? []).filter((image) => image.attachmentId);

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
      {validationError ? (
        <p className="mt-2 text-sm text-red-600" role="alert">
          {validationError}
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
                <img src={image.src} alt="" className="h-9 w-9 shrink-0 rounded-md object-cover" />
                <span className="truncate">{image.caption}</span>
              </span>
              {confirmingDeleteId === image.attachmentId ? (
                <span className="flex items-center gap-2">
                  <Button
                    variant="danger"
                    className="px-2 py-1"
                    disabled={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate(image.attachmentId as string)}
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
                  onClick={() => setConfirmingDeleteId(image.attachmentId ?? null)}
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
