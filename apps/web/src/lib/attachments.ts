import { request } from './works';

/**
 * Tipe + API client Fase 8 (Attachments).
 *
 * Kontrak API: GET /api/attachments?entityType=&entityId=,
 * POST /api/attachments (multipart: file + entityType + entityId),
 * GET /api/attachments/:id/download, DELETE /api/attachments/:id.
 *
 * Batas ukuran mengikuti default API (MAX_UPLOAD_BYTES = 10 MB).
 * File executable ditolak di UI sebelum upload (lihat BLOCKED_EXTENSIONS).
 */

export type AttachmentEntityType = 'work' | 'character';

export interface Attachment {
  id: string;
  entityType: string;
  entityId: string;
  /** Nama file yang ditampilkan (nama asli saat upload). */
  fileName: string;
  /** Nama file di storage (bila API membedakannya dari nama asli). */
  storedName?: string | null;
  mimeType?: string | null;
  sizeBytes: number;
  createdAt?: string;
}

export interface AttachmentsPage {
  items: Attachment[];
  total: number;
}

function normalizeAttachments(data: unknown): AttachmentsPage {
  if (Array.isArray(data)) {
    return { items: data as Attachment[], total: data.length };
  }
  const page = data as { items?: Attachment[]; total?: number };
  return {
    items: Array.isArray(page.items) ? page.items : [],
    total: typeof page.total === 'number' ? page.total : (page.items?.length ?? 0),
  };
}

export async function listAttachments(
  entityType: string,
  entityId: string,
): Promise<AttachmentsPage> {
  const data = await request<unknown>(
    `/attachments?entityType=${encodeURIComponent(entityType)}&entityId=${encodeURIComponent(entityId)}`,
  );
  return normalizeAttachments(data);
}

export function uploadAttachment(
  entityType: string,
  entityId: string,
  file: File,
): Promise<Attachment> {
  const form = new FormData();
  form.append('file', file);
  form.append('entityType', entityType);
  form.append('entityId', entityId);
  return request<Attachment>('/attachments', { method: 'POST', body: form });
}

export async function deleteAttachment(id: string): Promise<void> {
  await request<void>(`/attachments/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function attachmentDownloadUrl(id: string): string {
  return `/api/attachments/${encodeURIComponent(id)}/download`;
}

/* ------------------------------------------------------------------ */
/* Validasi sisi klien                                                 */
/* ------------------------------------------------------------------ */

/** Batas ukuran upload (10 MB — sama dengan default MAX_UPLOAD_BYTES API). */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

/** Ekstensi yang dianggap executable / berbahaya — ditolak sebelum upload. */
export const BLOCKED_EXTENSIONS = [
  'exe',
  'bat',
  'cmd',
  'com',
  'msi',
  'scr',
  'ps1',
  'sh',
  'bash',
  'jar',
  'apk',
  'app',
  'dmg',
  'vbs',
  'js',
  'msc',
  'reg',
  'gadget',
  'cpl',
  'pif',
] as const;

export function fileExtension(fileName: string): string {
  const parts = fileName.split('.');
  if (parts.length < 2) return '';
  return (parts[parts.length - 1] ?? '').toLowerCase();
}

/**
 * Validasi file sebelum upload. Mengembalikan pesan error (Indonesia)
 * bila file ditolak, atau null bila boleh diupload.
 */
export function validateAttachmentFile(file: File): string | null {
  const ext = fileExtension(file.name);
  if (ext && (BLOCKED_EXTENSIONS as readonly string[]).includes(ext)) {
    return `File .${ext} tidak boleh diunggah — file executable dilarang demi keamanan.`;
  }
  if (file.size > MAX_ATTACHMENT_BYTES) {
    return `Ukuran file ${formatFileSize(file.size)} melebihi batas ${formatFileSize(MAX_ATTACHMENT_BYTES)}.`;
  }
  if (file.size === 0) {
    return 'File kosong tidak bisa diunggah.';
  }
  return null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
