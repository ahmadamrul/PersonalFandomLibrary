import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { and, count, desc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { attachments, type Attachment } from '../db/schema.js';
import { logActivity } from '../lib/activity.js';
import { formatZodError, sendError } from '../lib/errors.js';
import { paginatedResponse, parsePagination } from '../lib/pagination.js';

// ---------------------------------------------------------------------------
// Generic Attachments API (Phase 8)
// ---------------------------------------------------------------------------
// A file attached to any entity (polymorphic owner, same convention as
// notes / collection_items: entityType names the table, entityId its
// row; no FK by design, so the API does NOT verify the owner row
// exists — only that entityType is a known type).
// - Upload: multipart, file field `file`, text fields `entityType` and
//   `entityId`. Only safe types are accepted: images (jpeg/png/webp),
//   PDF, and plain text / Markdown. Executables, scripts, HTML and
//   archives are rejected by MIME, and the stored extension is forced
//   from the validated MIME (never from the client-supplied name), so a
//   renamed `evil.exe` can never be stored — or served — as one.
// - Size: MAX_UPLOAD_BYTES from config (the multipart plugin enforces
//   it while streaming; the buffer is re-checked afterwards).
// - Storage: STORAGE_ROOT/attachments/<entityType>/<uuid>-<sanitized
//   name>. The DB stores only the RELATIVE path (`storedPath`), never
//   an absolute user path. Every resolved path is checked to stay
//   inside STORAGE_ROOT before any read/write (defense in depth — the
//   sanitized name cannot escape, but the check stays).
// - Download serves the file with its stored MIME type and the original
//   file name as an attachment; the file is streamed, never fully read
//   into memory, and never read from outside STORAGE_ROOT.
// - Delete removes the DB row AND the file on disk (a missing file is
//   tolerated — the row is the source of truth — but the row itself
//   404s when unknown).

const ALLOWED_MIME_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'text/markdown': 'md',
};

const ENTITY_TYPES = [
  'work',
  'character',
  // Galeri foto aktor (v1.8.0): foto tambahan persons selain
  // profilePath utama, disimpan sebagai lampiran gambar biasa.
  'person',
  'universe',
  'location',
  'organization',
  'event',
  'theory',
  'wiki',
  'note',
  'discussion',
  'collection',
] as const;

type EntityType = (typeof ENTITY_TYPES)[number];

const listQuerySchema = z.object({
  entityType: z.string().optional(),
  entityId: z.string().optional(),
});

const uploadFieldsSchema = z.object({
  entityType: z.enum(ENTITY_TYPES),
  entityId: z.string().min(1),
});

// Strip any directory/path tricks and unsafe characters from an uploaded
// file name. Only [a-z0-9._-] survives; the extension is forced from the
// validated MIME type, never from the client-supplied name.
function sanitizeAttachmentFilename(original: string, mimeType: string): string {
  const ext = ALLOWED_MIME_TYPES[mimeType] ?? 'bin';
  const base = original.split(/[\\/]/).pop() ?? '';
  const stem = base.replace(/\.[^.]*$/, '');
  const clean = stem
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '');
  return `${clean === '' ? 'file' : clean}.${ext}`;
}

function resolveInsideRoot(relativePath: string): string | null {
  const root = resolve(config.storageRoot);
  const resolved = resolve(root, relativePath);
  if (resolved !== root && !resolved.startsWith(`${root}/`)) return null;
  return resolved;
}

function downloadPath(id: string): string {
  return `/api/attachments/${id}/download`;
}

function toResponse(row: Attachment): Attachment & { downloadPath: string } {
  return { ...row, downloadPath: downloadPath(row.id) };
}

async function findAttachment(id: string): Promise<Attachment | undefined> {
  const rows = await db.select().from(attachments).where(eq(attachments.id, id)).limit(1);
  const row = rows[0];
  return row === undefined ? undefined : row;
}

export function attachmentsRoutes(app: FastifyInstance): void {
  app.get('/api/attachments', async (request, reply) => {
    const parsed = listQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { entityType, entityId } = parsed.data;
    if (entityType !== undefined && !(ENTITY_TYPES as readonly string[]).includes(entityType)) {
      sendError(
        reply,
        400,
        'VALIDATION_ERROR',
        `entityType must be one of: ${ENTITY_TYPES.join(', ')}`,
      );
      return;
    }
    const { page, limit } = parsePagination(request.query);
    const conditions = [];
    if (entityType !== undefined) {
      conditions.push(eq(attachments.entityType, entityType));
    }
    if (entityId !== undefined) {
      conditions.push(eq(attachments.entityId, entityId));
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [totalRows, rows] = await Promise.all([
      db.select({ value: count() }).from(attachments).where(where),
      db
        .select()
        .from(attachments)
        .where(where)
        .orderBy(desc(attachments.createdAt))
        .limit(limit)
        .offset((page - 1) * limit),
    ]);
    return paginatedResponse(rows.map(toResponse), totalRows[0]?.value ?? 0, page, limit);
  });

  app.get('/api/attachments/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = await findAttachment(id);
    if (row === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `attachment ${id} not found`);
      return;
    }
    return toResponse(row);
  });

  app.post('/api/attachments', async (request, reply) => {
    // Iterate parts (not request.file()): fields that arrive AFTER the
    // file part in the stream are only visible this way. The file part
    // MUST be consumed inside the loop (toBuffer): the parts iterator
    // stalls until the current file stream is drained, so buffering
    // after the loop would hang forever.
    let uploaded: { filename: string; mimetype: string; buffer: Buffer } | null = null;
    const fields: Record<string, string> = {};
    try {
      for await (const part of request.parts()) {
        if (part.type === 'file') {
          if (part.fieldname === 'file' && uploaded === null) {
            let buffer: Buffer;
            try {
              buffer = await part.toBuffer();
            } catch (err) {
              const isTooLarge =
                typeof err === 'object' &&
                err !== null &&
                (('statusCode' in err && err.statusCode === 413) ||
                  ('code' in err && err.code === 'FST_REQ_FILE_TOO_LARGE'));
              sendError(
                reply,
                isTooLarge ? 413 : 400,
                isTooLarge ? 'FILE_TOO_LARGE' : 'INVALID_UPLOAD',
                isTooLarge
                  ? `file exceeds the ${config.maxUploadBytes} byte limit`
                  : 'could not read uploaded file',
              );
              return;
            }
            uploaded = {
              filename: part.filename,
              mimetype: part.mimetype,
              buffer,
            };
          } else {
            // Extra file part: drain it so the iterator can continue.
            part.file.resume();
          }
        } else if (typeof part.value === 'string') {
          fields[part.fieldname] = part.value;
        }
      }
    } catch (err) {
      const isTooLarge =
        typeof err === 'object' &&
        err !== null &&
        (('statusCode' in err && err.statusCode === 413) ||
          ('code' in err && err.code === 'FST_REQ_FILE_TOO_LARGE'));
      sendError(
        reply,
        isTooLarge ? 413 : 400,
        isTooLarge ? 'FILE_TOO_LARGE' : 'INVALID_UPLOAD',
        isTooLarge
          ? `file exceeds the ${config.maxUploadBytes} byte limit`
          : 'could not read multipart upload',
      );
      return;
    }
    if (uploaded === null) {
      sendError(reply, 400, 'VALIDATION_ERROR', 'file is required');
      return;
    }
    const parsedFields = uploadFieldsSchema.safeParse(fields);
    if (!parsedFields.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsedFields.error));
      return;
    }
    const { entityType, entityId } = parsedFields.data as {
      entityType: EntityType;
      entityId: string;
    };
    if (ALLOWED_MIME_TYPES[uploaded.mimetype] === undefined) {
      sendError(
        reply,
        400,
        'INVALID_FILE_TYPE',
        `attachment must be an image (jpeg/png/webp), pdf, or text/plain / text/markdown (got ${uploaded.mimetype})`,
      );
      return;
    }

    const buffer = uploaded.buffer;
    if (buffer.length > config.maxUploadBytes) {
      sendError(
        reply,
        413,
        'FILE_TOO_LARGE',
        `file exceeds the ${config.maxUploadBytes} byte limit`,
      );
      return;
    }

    const id = randomUUID();
    const storedName = `${randomUUID()}-${sanitizeAttachmentFilename(uploaded.filename, uploaded.mimetype)}`;
    const relativePath = `attachments/${entityType}/${storedName}`;
    const resolved = resolveInsideRoot(relativePath);
    if (resolved === null) {
      sendError(reply, 400, 'INVALID_FILE_NAME', 'unsafe attachment file name');
      return;
    }
    mkdirSync(join(config.storageRoot, 'attachments', entityType), {
      recursive: true,
    });
    writeFileSync(resolved, buffer);

    const now = Date.now();
    await db.insert(attachments).values({
      id,
      entityType,
      entityId,
      fileName: uploaded.filename,
      storedPath: relativePath,
      mimeType: uploaded.mimetype,
      sizeBytes: buffer.length,
      createdAt: now,
      updatedAt: now,
    });
    await logActivity('attachment.create', entityType, entityId, {
      attachmentId: id,
      fileName: uploaded.filename,
      mimeType: uploaded.mimetype,
      sizeBytes: buffer.length,
    });
    const created = await findAttachment(id);
    if (created === undefined) {
      sendError(reply, 500, 'INTERNAL_ERROR', 'attachment was not created');
      return;
    }
    return reply.status(201).send(toResponse(created));
  });

  app.delete('/api/attachments/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = await findAttachment(id);
    if (row === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `attachment ${id} not found`);
      return;
    }
    await db.delete(attachments).where(eq(attachments.id, id));
    // The row is the source of truth: a file already gone from disk
    // (manual cleanup, restored DB without storage) must not fail the
    // delete, and a file outside STORAGE_ROOT is never touched.
    const resolved = resolveInsideRoot(row.storedPath);
    if (resolved !== null && existsSync(resolved)) {
      try {
        unlinkSync(resolved);
      } catch (err) {
        console.warn(`attachment delete: could not remove file ${row.storedPath}`, err);
      }
    }
    await logActivity('attachment.delete', row.entityType, row.entityId, {
      attachmentId: id,
      fileName: row.fileName,
    });
    return reply.status(204).send();
  });

  app.get('/api/attachments/:id/download', async (request, reply) => {
    const { id } = request.params as { id: string };
    const row = await findAttachment(id);
    if (row === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `attachment ${id} not found`);
      return;
    }
    const resolved = resolveInsideRoot(row.storedPath);
    if (resolved === null || !existsSync(resolved)) {
      sendError(reply, 404, 'NOT_FOUND', `attachment file for ${id} not found on disk`);
      return;
    }
    const safeName = row.fileName.replace(/["\r\n]/g, '');
    // ?inline=1 (v1.8.0, galeri): sajikan gambar untuk <img> tanpa
    // memaksa unduh. Hanya untuk gambar — file lain tetap attachment
    // supaya tidak ada konten aktif yang dirender inline.
    const inline =
      (request.query as { inline?: string }).inline === '1' && row.mimeType.startsWith('image/');
    return reply
      .type(row.mimeType === '' ? 'application/octet-stream' : row.mimeType)
      .header(
        'Content-Disposition',
        `${inline ? 'inline' : 'attachment'}; filename="${safeName === '' ? 'file' : safeName}"`,
      )
      .send(createReadStream(resolved));
  });
}
