import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Paperclip, Trash2, Upload } from 'lucide-react';
import {
  attachmentDownloadUrl,
  deleteAttachment,
  formatFileSize,
  listAttachments,
  MAX_ATTACHMENT_BYTES,
  uploadAttachment,
  validateAttachmentFile,
  type AttachmentEntityType,
} from '../lib/attachments';
import { Button, Card, EmptyState, Spinner } from './ui';

/**
 * Seksi Lampiran (Fase 8) — dipakai di WorkDetail dan CharacterDetail.
 * List + upload + unduh + hapus (dengan konfirmasi) untuk satu entitas.
 */
export default function AttachmentsSection({
  entityType,
  entityId,
  editable = true,
}: {
  entityType: AttachmentEntityType;
  entityId: string;
  /** false = mode baca: tanpa upload/hapus (v1.7.8). */
  editable?: boolean;
}) {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);

  const queryKey = ['attachments', entityType, entityId];
  const { data, isPending, isError, error } = useQuery({
    queryKey,
    queryFn: () => listAttachments(entityType, entityId),
  });

  const uploadMutation = useMutation({
    mutationFn: (file: File) => uploadAttachment(entityType, entityId, file),
    onSuccess: () => {
      setValidationError(null);
      void queryClient.invalidateQueries({ queryKey });
    },
    onError: (mutationError) => {
      setValidationError(
        mutationError instanceof Error ? mutationError.message : 'Gagal mengunggah file.',
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteAttachment(id),
    onSuccess: () => {
      setConfirmingDeleteId(null);
      void queryClient.invalidateQueries({ queryKey });
    },
  });

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Reset supaya file yang sama bisa dipilih lagi.
    event.target.value = '';
    if (!file) return;
    const validation = validateAttachmentFile(file);
    if (validation) {
      setValidationError(validation);
      return;
    }
    setValidationError(null);
    uploadMutation.mutate(file);
  };

  const attachments = data?.items ?? [];

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Paperclip className="h-4 w-4" />
          Lampiran ({data?.total ?? attachments.length})
        </h2>
        {editable && (
          <Button
            variant="ghost"
            disabled={uploadMutation.isPending}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-4 w-4" />
            {uploadMutation.isPending ? 'Mengunggah…' : 'Upload File'}
          </Button>
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        aria-label="Pilih file lampiran"
        onChange={handleFileChange}
      />

      <p className="mb-3 text-xs text-[rgb(var(--color-text-muted))]">
        Maks {formatFileSize(MAX_ATTACHMENT_BYTES)} per file. File executable (.exe, .bat, .sh,
        .msi, dan sejenisnya) tidak boleh diunggah.
      </p>

      {validationError && (
        <p className="mb-3 text-sm text-red-600" role="alert">
          {validationError}
        </p>
      )}
      {uploadMutation.isError && !validationError && (
        <p className="mb-3 text-sm text-red-600" role="alert">
          Gagal mengunggah file. Coba lagi.
        </p>
      )}

      {isPending ? (
        <div className="flex items-center justify-center py-8">
          <Spinner className="h-6 w-6" />
        </div>
      ) : isError ? (
        <EmptyState
          title="Gagal memuat lampiran"
          description={error instanceof Error ? error.message : undefined}
        />
      ) : attachments.length === 0 ? (
        <p className="text-sm text-[rgb(var(--color-text-muted))]">
          Belum ada lampiran. Upload file pertama di atas.
        </p>
      ) : (
        <ul className="space-y-2">
          {attachments.map((attachment) => (
            <li
              key={attachment.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[rgb(var(--color-border))] px-3 py-2 text-sm"
            >
              <div className="min-w-0">
                <p className="truncate font-medium">{attachment.fileName}</p>
                <p className="text-xs text-[rgb(var(--color-text-muted))]">
                  {formatFileSize(attachment.sizeBytes)}
                  {attachment.createdAt
                    ? ` · ${new Date(attachment.createdAt).toLocaleDateString('id-ID')}`
                    : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a href={attachmentDownloadUrl(attachment.id)} download>
                  <Button variant="ghost" className="px-2 py-1">
                    <Download className="h-4 w-4" /> Unduh
                  </Button>
                </a>
                {!editable ? null : confirmingDeleteId === attachment.id ? (
                  <>
                    <Button
                      variant="danger"
                      className="px-2 py-1"
                      disabled={deleteMutation.isPending}
                      onClick={() => deleteMutation.mutate(attachment.id)}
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
                  </>
                ) : (
                  <Button
                    variant="ghost"
                    className="px-2 py-1 text-red-600"
                    onClick={() => setConfirmingDeleteId(attachment.id)}
                    aria-label={`Hapus ${attachment.fileName}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {deleteMutation.isError && (
        <p className="mt-3 text-sm text-red-600" role="alert">
          Gagal menghapus lampiran. Coba lagi.
        </p>
      )}
    </Card>
  );
}
