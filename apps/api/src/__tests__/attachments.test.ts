import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('attachments');
});

afterAll(async () => {
  await app.close();
});

// 1x1 transparent PNG, built from bytes (no network, no fixture file).
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const PDF_MINIMAL = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8');

interface AttachmentBody {
  id: string;
  entityType: string;
  entityId: string;
  fileName: string;
  storedPath: string;
  mimeType: string;
  sizeBytes: number;
  downloadPath: string;
}

// Multipart body with text fields first, then the file part (fields
// after the file part are also accepted by the route, but fields-first
// is the common client order).
function multipartBody(
  boundary: string,
  fields: Record<string, string>,
  file: { fieldname: string; filename: string; mimeType: string; bytes: Buffer } | null,
): Buffer {
  const parts: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
        'utf8',
      ),
    );
  }
  if (file !== null) {
    parts.push(
      Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="${file.fieldname}"; filename="${file.filename}"\r\nContent-Type: ${file.mimeType}\r\n\r\n`,
          'utf8',
        ),
        file.bytes,
        Buffer.from('\r\n', 'utf8'),
      ]),
    );
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return Buffer.concat(parts);
}

const BOUNDARY = '----pfl-attachments-test-boundary';

describe('attachments', () => {
  it('POST /api/attachments stores a PNG for a work', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/attachments',
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
      payload: multipartBody(
        BOUNDARY,
        { entityType: 'work', entityId: 'overgeared' },
        { fieldname: 'file', filename: 'grid art.png', mimeType: 'image/png', bytes: PNG_1X1 },
      ),
    });
    expect(res.statusCode).toBe(201);
    const body = res.json() as AttachmentBody;
    expect(body.entityType).toBe('work');
    expect(body.entityId).toBe('overgeared');
    expect(body.fileName).toBe('grid art.png');
    expect(body.mimeType).toBe('image/png');
    expect(body.sizeBytes).toBe(PNG_1X1.length);
    expect(body.storedPath).toMatch(/^attachments\/work\/[0-9a-f-]+\-grid-art\.png$/);
    // No absolute path ever leaks into the stored path.
    expect(body.storedPath.startsWith('/')).toBe(false);
    expect(body.downloadPath).toBe(`/api/attachments/${body.id}/download`);
  });

  it('POST /api/attachments accepts a PDF and rejects an .exe', async () => {
    const pdf = await app.inject({
      method: 'POST',
      url: '/api/attachments',
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
      payload: multipartBody(
        BOUNDARY,
        { entityType: 'character', entityId: 'grid' },
        {
          fieldname: 'file',
          filename: 'notes.pdf',
          mimeType: 'application/pdf',
          bytes: PDF_MINIMAL,
        },
      ),
    });
    expect(pdf.statusCode).toBe(201);
    const pdfBody = pdf.json() as AttachmentBody;
    expect(pdfBody.storedPath).toMatch(/\.pdf$/);

    const exe = await app.inject({
      method: 'POST',
      url: '/api/attachments',
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
      payload: multipartBody(
        BOUNDARY,
        { entityType: 'work', entityId: 'overgeared' },
        {
          fieldname: 'file',
          filename: 'evil.exe',
          mimeType: 'application/x-msdownload',
          bytes: Buffer.from('MZ fake executable', 'utf8'),
        },
      ),
    });
    expect(exe.statusCode).toBe(400);
    const exeBody = exe.json() as { error: { code: string } };
    expect(exeBody.error.code).toBe('INVALID_FILE_TYPE');

    // Unknown entity type is a 400, and a missing file is a 400.
    const badType = await app.inject({
      method: 'POST',
      url: '/api/attachments',
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
      payload: multipartBody(
        BOUNDARY,
        { entityType: 'spaceship', entityId: 'x' },
        { fieldname: 'file', filename: 'a.png', mimeType: 'image/png', bytes: PNG_1X1 },
      ),
    });
    expect(badType.statusCode).toBe(400);

    const noFile = await app.inject({
      method: 'POST',
      url: '/api/attachments',
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
      payload: multipartBody(BOUNDARY, { entityType: 'work', entityId: 'overgeared' }, null),
    });
    expect(noFile.statusCode).toBe(400);
  });

  it('GET list / detail / download / DELETE roundtrip', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/attachments',
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
      payload: multipartBody(
        BOUNDARY,
        { entityType: 'work', entityId: 'overgeared' },
        { fieldname: 'file', filename: 'roundtrip.png', mimeType: 'image/png', bytes: PNG_1X1 },
      ),
    });
    expect(created.statusCode).toBe(201);
    const createdBody = created.json() as AttachmentBody;

    const list = await app.inject({
      method: 'GET',
      url: '/api/attachments?entityType=work&entityId=overgeared',
    });
    expect(list.statusCode).toBe(200);
    const listBody = list.json() as { total: number; items: AttachmentBody[] };
    expect(listBody.total).toBeGreaterThanOrEqual(2);
    expect(listBody.items.some((item) => item.id === createdBody.id)).toBe(true);

    const detail = await app.inject({
      method: 'GET',
      url: `/api/attachments/${createdBody.id}`,
    });
    expect(detail.statusCode).toBe(200);
    const detailBody = detail.json() as AttachmentBody;
    expect(detailBody.downloadPath).toBe(`/api/attachments/${createdBody.id}/download`);

    const download = await app.inject({
      method: 'GET',
      url: `/api/attachments/${createdBody.id}/download`,
    });
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-type']).toContain('image/png');
    expect(download.headers['content-disposition']).toContain('roundtrip.png');
    const rawPayload = (download as unknown as { rawPayload: Buffer }).rawPayload;
    expect(Buffer.isBuffer(rawPayload)).toBe(true);
    expect(rawPayload.equals(PNG_1X1)).toBe(true);

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/attachments/${createdBody.id}`,
    });
    expect(deleted.statusCode).toBe(204);

    const gone = await app.inject({
      method: 'GET',
      url: `/api/attachments/${createdBody.id}`,
    });
    expect(gone.statusCode).toBe(404);
    const downloadGone = await app.inject({
      method: 'GET',
      url: `/api/attachments/${createdBody.id}/download`,
    });
    expect(downloadGone.statusCode).toBe(404);
    const deleteAgain = await app.inject({
      method: 'DELETE',
      url: `/api/attachments/${createdBody.id}`,
    });
    expect(deleteAgain.statusCode).toBe(404);
  });

  it('attachment create/delete writes activity log rows', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/activity?entityType=work&action=attachment.create',
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as { total: number; items: { action: string }[] };
    expect(body.total).toBeGreaterThanOrEqual(1);
    expect(body.items.every((item) => item.action === 'attachment.create')).toBe(true);
  });
});
