import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

// Hapus bersih (P1-6, audit-2): DELETE karya/karakter dulu hanya
// menghapus baris DB — cover, portrait, foto galeri, dan lampiran
// (baris + file) tertinggal sebagai yatim, dan karakter karya yang
// dihapus jadi `work_id NULL` tanpa peringatan. Tes ini membuktikan
// file + lampiran milik entitas yang dihapus ikut bersih, sementara
// yang BUKAN miliknya (portrait/galeri/lampiran karakter yang jadi
// yatim) tetap utuh — plus endpoint delete-impact yang dipakai dialog
// konfirmasi UI.

let app: FastifyInstance;

beforeAll(async () => {
  app = await setupTestServer('delete-cleanup');
});

afterAll(async () => {
  await app.close();
});

// 1x1 transparent PNG, built from bytes (no network, no fixture file).
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const BOUNDARY = '----pfl-delete-cleanup-boundary';

function multipartFile(
  fieldname: string,
  filename: string,
  mimeType: string,
  bytes: Buffer,
): Buffer {
  return Buffer.concat([
    Buffer.from(
      `--${BOUNDARY}\r\nContent-Disposition: form-data; name="${fieldname}"; filename="${filename}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
      'utf8',
    ),
    bytes,
    Buffer.from(`\r\n--${BOUNDARY}--\r\n`, 'utf8'),
  ]);
}

function multipartAttachment(
  fields: Record<string, string>,
  filename: string,
  mimeType: string,
  bytes: Buffer,
): Buffer {
  const parts: Buffer[] = [];
  for (const [name, value] of Object.entries(fields)) {
    parts.push(
      Buffer.from(
        `--${BOUNDARY}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
        'utf8',
      ),
    );
  }
  parts.push(
    Buffer.concat([
      Buffer.from(
        `--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
        'utf8',
      ),
      bytes,
      Buffer.from('\r\n', 'utf8'),
    ]),
  );
  parts.push(Buffer.from(`--${BOUNDARY}--\r\n`, 'utf8'));
  return Buffer.concat(parts);
}

function storagePath(relative: string): string {
  return join(process.env.STORAGE_ROOT as string, relative);
}

async function createWork(title: string): Promise<{ id: string }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/works',
    payload: { title, mediaType: 'novel', status: 'planned' },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { id: string };
}

async function createCharacter(name: string, workId?: string): Promise<{ id: string }> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/characters',
    payload: workId === undefined ? { name } : { name, workId },
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { id: string };
}

async function uploadCover(workId: string): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: `/api/works/${workId}/cover`,
    headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
    payload: multipartFile('cover', 'cover.png', 'image/png', PNG_1X1),
  });
  expect(res.statusCode).toBe(200);
  return (res.json() as { coverPath: string }).coverPath;
}

async function uploadPortrait(characterId: string): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: `/api/characters/${characterId}/portrait`,
    headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
    payload: multipartFile('portrait', 'foto.png', 'image/png', PNG_1X1),
  });
  expect(res.statusCode).toBe(200);
  return (res.json() as { portraitPath: string }).portraitPath;
}

async function uploadGalleryPhoto(characterId: string): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: `/api/characters/${characterId}/gallery`,
    headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
    payload: multipartFile('image', 'galeri.png', 'image/png', PNG_1X1),
  });
  expect(res.statusCode).toBe(201);
  return (res.json() as { imagePath: string }).imagePath;
}

async function uploadAttachment(entityType: string, entityId: string): Promise<{
  id: string;
  storedPath: string;
}> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/attachments',
    headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
    payload: multipartAttachment(
      { entityType, entityId },
      'lampiran.png',
      'image/png',
      PNG_1X1,
    ),
  });
  expect(res.statusCode).toBe(201);
  return res.json() as { id: string; storedPath: string };
}

interface WorkDeleteImpact {
  workId: string;
  title: string;
  characterCount: number;
  attachmentCount: number;
  hasCover: boolean;
}

interface CharacterDeleteImpact {
  characterId: string;
  name: string;
  hasPortrait: boolean;
  galleryImageCount: number;
  attachmentCount: number;
  relationshipCount: number;
  appearanceCount: number;
}

describe('DELETE /api/works/:id membersihkan file + lampiran milik karya (P1-6)', () => {
  it('cover + lampiran karya ikut terhapus; karakter jadi yatim tapi filenya utuh', async () => {
    const work = await createWork('Karya Hapus Bersih');
    const coverPath = await uploadCover(work.id);
    const workAttachment = await uploadAttachment('work', work.id);
    const character = await createCharacter('Karakter Yatim Nanti', work.id);
    const portraitPath = await uploadPortrait(character.id);
    const galleryPath = await uploadGalleryPhoto(character.id);
    const charAttachment = await uploadAttachment('character', character.id);
    expect(existsSync(storagePath(coverPath))).toBe(true);
    expect(existsSync(storagePath(workAttachment.storedPath))).toBe(true);

    const impact = (await app.inject({
      method: 'GET',
      url: `/api/works/${work.id}/delete-impact`,
    })).json() as WorkDeleteImpact;
    expect(impact.characterCount).toBe(1);
    expect(impact.attachmentCount).toBe(1);
    expect(impact.hasCover).toBe(true);

    const del = await app.inject({ method: 'DELETE', url: `/api/works/${work.id}` });
    expect(del.statusCode).toBe(204);

    // Milik karya: cover + lampiran (baris + file) hilang.
    expect(existsSync(storagePath(coverPath))).toBe(false);
    expect(existsSync(storagePath(workAttachment.storedPath))).toBe(false);
    expect(
      (await app.inject({ method: 'GET', url: `/api/attachments/${workAttachment.id}` }))
        .statusCode,
    ).toBe(404);

    // Karakter tetap ada sebagai yatim — portrait, galeri, dan
    // lampirannya tetap milik karakter itu dan tidak ikut terhapus.
    const charRes = await app.inject({ method: 'GET', url: `/api/characters/${character.id}` });
    expect(charRes.statusCode).toBe(200);
    expect((charRes.json() as { workId: string | null }).workId).toBeNull();
    expect(existsSync(storagePath(portraitPath))).toBe(true);
    expect(existsSync(storagePath(galleryPath))).toBe(true);
    expect(existsSync(storagePath(charAttachment.storedPath))).toBe(true);

    const impactGone = await app.inject({
      method: 'GET',
      url: `/api/works/${work.id}/delete-impact`,
    });
    expect(impactGone.statusCode).toBe(404);
  });
});

describe('DELETE /api/characters/:id membersihkan portrait + galeri + lampiran (P1-6)', () => {
  it('semua file milik karakter ikut terhapus; relasi + kemunculan ikut cascade', async () => {
    const work = await createWork('Karya Karakter Hapus');
    const character = await createCharacter('Karakter Hapus Bersih');
    const other = await createCharacter('Karakter Lawan');
    const portraitPath = await uploadPortrait(character.id);
    const galleryPath = await uploadGalleryPhoto(character.id);
    const attachment = await uploadAttachment('character', character.id);
    const rel = await app.inject({
      method: 'POST',
      url: `/api/characters/${character.id}/relationships`,
      payload: { toCharacterId: other.id, label: 'friend' },
    });
    expect(rel.statusCode).toBe(201);
    const appearance = await app.inject({
      method: 'POST',
      url: `/api/characters/${character.id}/appearances`,
      payload: { workId: work.id, role: 'main' },
    });
    expect(appearance.statusCode).toBe(201);

    const impact = (await app.inject({
      method: 'GET',
      url: `/api/characters/${character.id}/delete-impact`,
    })).json() as CharacterDeleteImpact;
    expect(impact.hasPortrait).toBe(true);
    expect(impact.galleryImageCount).toBe(1);
    expect(impact.attachmentCount).toBe(1);
    expect(impact.relationshipCount).toBe(1);
    expect(impact.appearanceCount).toBe(1);

    const del = await app.inject({ method: 'DELETE', url: `/api/characters/${character.id}` });
    expect(del.statusCode).toBe(204);

    expect(existsSync(storagePath(portraitPath))).toBe(false);
    expect(existsSync(storagePath(galleryPath))).toBe(false);
    expect(existsSync(storagePath(attachment.storedPath))).toBe(false);
    expect(
      (await app.inject({ method: 'GET', url: `/api/attachments/${attachment.id}` })).statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ method: 'GET', url: `/api/characters/${character.id}/gallery` }))
        .statusCode,
    ).toBe(404);
    const rels = (await app.inject({
      method: 'GET',
      url: `/api/characters/${other.id}/relationships`,
    })).json() as unknown[];
    expect(rels.length).toBe(0);

    const impactGone = await app.inject({
      method: 'GET',
      url: `/api/characters/${character.id}/delete-impact`,
    });
    expect(impactGone.statusCode).toBe(404);
  });
});
