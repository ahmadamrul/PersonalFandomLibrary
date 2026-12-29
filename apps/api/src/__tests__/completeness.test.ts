import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupTestServer } from './test-server.js';

// Kelengkapan karya (aturan-upload.md) — GET /api/works/:id/completeness
// dan POST /api/works/:id/complete. Drama minimal harus DITOLAK dengan
// daftar kekurangan yang persis; drama yang dilengkapi sampai kelar
// harus DITERIMA. DB temp kosong, tanpa fetch luar.
let app: FastifyInstance;

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

const BOUNDARY = '----pfl-completeness-test-boundary';

function multipartBody(field: string, filename: string, mimeType: string): Buffer {
  const head = Buffer.from(
    `--${BOUNDARY}\r\n` +
      `Content-Disposition: form-data; name="${field}"; filename="${filename}"\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n`,
    'utf8',
  );
  const tail = Buffer.from(`\r\n--${BOUNDARY}--\r\n`, 'utf8');
  return Buffer.concat([head, PNG_1X1, tail]);
}

function storageRoot(): string {
  const root = process.env.STORAGE_ROOT;
  if (root === undefined || root === '') throw new Error('STORAGE_ROOT belum diset');
  return root;
}

function writeStoredFile(relativePath: string): void {
  const full = join(storageRoot(), relativePath);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, PNG_1X1);
}

type CompletenessBody = {
  workId: string;
  title: string;
  mediaType: string;
  complete: boolean;
  missing: { code: string; message: string; subjectId?: string | null; subjectName?: string | null }[];
  accepted: { code: string; message: string; subjectId?: string | null; subjectName?: string | null; markId?: string; note?: string | null }[];
  warnings: { code: string; message: string }[];
};

async function getCompleteness(workId: string): Promise<CompletenessBody> {
  const res = await app.inject({ method: 'GET', url: `/api/works/${workId}/completeness` });
  expect(res.statusCode).toBe(200);
  return res.json() as CompletenessBody;
}

function missingCodes(body: CompletenessBody): string[] {
  return body.missing.map((item) => item.code);
}

async function addMainCast(
  workId: string,
  personName: string,
  characterName: string,
  withVerifiedSocial: boolean,
): Promise<void> {
  const cast = await app.inject({
    method: 'POST',
    url: `/api/works/${workId}/cast/manual`,
    payload: {
      name: personName,
      characterName,
      role: 'main',
      credits: [{ title: 'Drama Lama', character: 'Si A', year: 2023 }],
    },
  });
  // Manual cast mengembalikan 200 (objek biasa, bukan 201).
  expect(cast.statusCode).toBe(200);
  const { db } = await import('../db/index.js');
  const schema = await import('../db/schema.js');
  const { eq } = await import('drizzle-orm');
  const people = await db
    .select({ id: schema.persons.id })
    .from(schema.persons)
    .where(eq(schema.persons.name, personName))
    .limit(1);
  const personId = people[0]?.id;
  expect(personId).toBeDefined();
  // Foto profil: tidak ada endpoint API upload foto orang — tulis
  // langsung (file + path DB), seperti yang dilakukan script
  // apply-person-photos.
  writeStoredFile(`portraits/${personId}.png`);
  await db
    .update(schema.persons)
    .set({ profilePath: `portraits/${personId}.png` })
    .where(eq(schema.persons.id, personId as string));
  if (withVerifiedSocial) {
    const social = await app.inject({
      method: 'POST',
      url: `/api/persons/${personId}/socials`,
      payload: {
        platform: 'instagram',
        url: `https://www.instagram.com/${personName.replace(/\s+/g, '').toLowerCase()}`,
        verified: true,
      },
    });
    // POST socials mengembalikan 200 (bukan 201) seperti endpoint
    // manual cast — perilaku lama endpoint itu.
    expect(social.statusCode).toBe(200);
  }
}

async function addMainCharacter(
  workId: string,
  name: string,
  galleryPhotos: number,
  role: 'main' | 'supporting' = 'main',
): Promise<void> {
  const created = await app.inject({
    method: 'POST',
    url: '/api/characters',
    payload: { name, workId, detailImportant: true },
  });
  expect(created.statusCode).toBe(201);
  const character = created.json() as { id: string };
  const appearance = await app.inject({
    method: 'POST',
    url: `/api/characters/${character.id}/appearances`,
    payload: { workId, role },
  });
  expect(appearance.statusCode).toBe(201);
  const portrait = await app.inject({
    method: 'POST',
    url: `/api/characters/${character.id}/portrait`,
    payload: multipartBody('portrait', 'portrait.png', 'image/png'),
    headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
  });
  expect(portrait.statusCode).toBe(200);
  const { db } = await import('../db/index.js');
  const schema = await import('../db/schema.js');
  const now = Date.now();
  for (let i = 0; i < galleryPhotos; i++) {
    const rel = `portraits/${character.id}-g${i}.png`;
    writeStoredFile(rel);
    await db.insert(schema.characterGalleryImages).values({
      id: randomUUID(),
      characterId: character.id,
      imagePath: rel,
      sourceUrl: null,
      sourceImageUrl: null,
      caption: null,
      sortOrder: i,
      createdAt: now,
    });
  }
}

beforeAll(async () => {
  // Auth dimatikan eksplisit untuk test ini: config.ts memuat .env
  // repo saat import, dan .env homelab berisi PFL_PRIVATE_PASSWORD_HASH
  // live — tanpa ini semua mutasi API menjawab 401. Variabel yang
  // sudah terisi tidak ditimpa loadEnvFile, jadi string kosong di sini
  // membuat password auth tetap mati.
  process.env.PFL_PRIVATE_PASSWORD_HASH = '';
  process.env.PFL_MODE = 'private';
  app = await setupTestServer('completeness', { seed: false });
});

afterAll(async () => {
  await app.close();
});

describe('kelengkapan drama', () => {
  it('drama minimal ditolak dengan daftar kekurangan yang persis', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: {
        title: 'Drama Tes Belum Lengkap',
        mediaType: 'drama',
        originCountry: 'china',
        status: 'watching',
      },
    });
    expect(created.statusCode).toBe(201);
    const work = created.json() as { id: string };

    const report = await getCompleteness(work.id);
    expect(report.complete).toBe(false);
    const codes = missingCodes(report);
    for (const code of [
      'cover-missing',
      'description-missing',
      'genre-missing',
      'total-episode-missing',
      'total-season-missing',
      'no-characters',
      'no-cast',
      'no-main-cast',
    ]) {
      expect(codes).toContain(code);
    }

    const done = await app.inject({ method: 'POST', url: `/api/works/${work.id}/complete` });
    expect(done.statusCode).toBe(422);
    const body = done.json() as { error: { code: string }; missing: unknown[] };
    expect(body.error.code).toBe('INCOMPLETE_WORK');
    expect(body.missing.length).toBeGreaterThan(0);
  });

  it('drama dilengkapi sampai kelar lalu diterima', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: {
        title: 'Drama Tes Lengkap',
        mediaType: 'drama',
        originCountry: 'china',
        status: 'watching',
      },
    });
    expect(created.statusCode).toBe(201);
    const work = created.json() as { id: string };

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/works/${work.id}`,
      payload: {
        description: 'Sinopsis tes tanpa spoiler ending.',
        genres: ['Historical', 'Romance'],
        totalEpisode: 36,
        totalSeason: 1,
      },
    });
    expect(patched.statusCode).toBe(200);

    const cover = await app.inject({
      method: 'POST',
      url: `/api/works/${work.id}/cover`,
      payload: multipartBody('cover', 'cover.png', 'image/png'),
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
    });
    expect(cover.statusCode).toBe(200);

    // Karakter utama pertama dengan galeri 2 foto dulu: harus
    // tetap kurang (aturan: min 3, portrait tidak dihitung).
    await addMainCharacter(work.id, 'He Yan', 2);
    let report = await getCompleteness(work.id);
    expect(missingCodes(report)).toContain('character-gallery-short');

    // Foto ketiga menutup kekurangan galeri karakter ini.
    const { db } = await import('../db/index.js');
    const schema = await import('../db/schema.js');
    const { eq } = await import('drizzle-orm');
    const chars = await db
      .select({ id: schema.characters.id })
      .from(schema.characters)
      .where(eq(schema.characters.name, 'He Yan'))
      .limit(1);
    const charId = chars[0]?.id as string;
    const rel = `portraits/${charId}-g2.png`;
    writeStoredFile(rel);
    await db.insert(schema.characterGalleryImages).values({
      id: randomUUID(),
      characterId: charId,
      imagePath: rel,
      sourceUrl: null,
      sourceImageUrl: null,
      caption: null,
      sortOrder: 2,
      createdAt: Date.now(),
    });
    report = await getCompleteness(work.id);
    expect(missingCodes(report)).not.toContain('character-gallery-short');

    await addMainCharacter(work.id, 'Xiao Jue', 3);
    await addMainCast(work.id, 'Zhou Ye', 'He Yan', true);
    await addMainCast(work.id, 'Cheng Lei', 'Xiao Jue', true);
    const ref = await app.inject({
      method: 'POST',
      url: `/api/works/${work.id}/references`,
      payload: { label: 'MyDramaList', url: 'https://mydramalist.com/731369-jin-yue-ru-ge' },
    });
    expect(ref.statusCode).toBe(201);

    report = await getCompleteness(work.id);
    expect(report.complete).toBe(true);
    expect(report.missing).toEqual([]);
    expect(report.warnings).toEqual([]);

    const done = await app.inject({ method: 'POST', url: `/api/works/${work.id}/complete` });
    expect(done.statusCode).toBe(200);
    expect((done.json() as CompletenessBody).complete).toBe(true);
  });

  it('sosmed pendukung yang belum terverifikasi = peringatan, bukan pemblokir', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: {
        title: 'Drama Tes Peringatan',
        mediaType: 'drama',
        originCountry: 'china',
        status: 'watching',
        description: 'Sinopsis tes.',
        genres: ['Action'],
        totalEpisode: 24,
        totalSeason: 1,
      },
    });
    expect(created.statusCode).toBe(201);
    const work = created.json() as { id: string };
    const cover = await app.inject({
      method: 'POST',
      url: `/api/works/${work.id}/cover`,
      payload: multipartBody('cover', 'cover.png', 'image/png'),
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
    });
    expect(cover.statusCode).toBe(200);
    await addMainCharacter(work.id, 'FL Tes', 3);
    await addMainCast(work.id, 'Aktris Utama', 'FL Tes', true);

    // Pendukung: karakter + cast lengkap, tapi tanpa sosmed.
    await addMainCharacter(work.id, 'Pendukung Tes', 3, 'supporting');
    const cast = await app.inject({
      method: 'POST',
      url: `/api/works/${work.id}/cast/manual`,
      payload: {
        name: 'Aktor Pendukung',
        characterName: 'Pendukung Tes',
        role: 'support',
        credits: [{ title: 'Drama Lama', year: 2022 }],
      },
    });
    expect(cast.statusCode).toBe(200);
    const { db } = await import('../db/index.js');
    const schema = await import('../db/schema.js');
    const { eq } = await import('drizzle-orm');
    const people = await db
      .select({ id: schema.persons.id })
      .from(schema.persons)
      .where(eq(schema.persons.name, 'Aktor Pendukung'))
      .limit(1);
    const personId = people[0]?.id as string;
    writeStoredFile(`portraits/${personId}.png`);
    await db
      .update(schema.persons)
      .set({ profilePath: `portraits/${personId}.png` })
      .where(eq(schema.persons.id, personId));

    const report = await getCompleteness(work.id);
    expect(report.complete).toBe(true);
    expect(report.warnings.map((item) => item.code)).toContain(
      'support-cast-no-verified-social',
    );
    const done = await app.inject({ method: 'POST', url: `/api/works/${work.id}/complete` });
    expect(done.statusCode).toBe(200);
  });

  it('file sampul yang hilang dari storage dihitung kekurangan', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: {
        title: 'Drama Tes File Hilang',
        mediaType: 'drama',
        originCountry: 'china',
        status: 'watching',
        description: 'Sinopsis tes.',
        genres: ['Action'],
        totalEpisode: 12,
        totalSeason: 1,
      },
    });
    expect(created.statusCode).toBe(201);
    const work = created.json() as { id: string };
    const cover = await app.inject({
      method: 'POST',
      url: `/api/works/${work.id}/cover`,
      payload: multipartBody('cover', 'cover.png', 'image/png'),
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
    });
    expect(cover.statusCode).toBe(200);
    const detail = await app.inject({ method: 'GET', url: `/api/works/${work.id}` });
    const coverPath = (detail.json() as { coverPath: string }).coverPath;
    expect(existsSync(join(storageRoot(), coverPath))).toBe(true);
    unlinkSync(join(storageRoot(), coverPath));

    const report = await getCompleteness(work.id);
    expect(missingCodes(report)).toContain('cover-file-missing');
    expect(report.complete).toBe(false);
  });
});

describe('kelengkapan tipe media lain', () => {
  it('manga tanpa negara asal ditolak; dengan Jepang lolos cek negara', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: { title: 'Manga Tes', mediaType: 'manga', status: 'reading' },
    });
    expect(created.statusCode).toBe(201);
    const work = created.json() as { id: string };
    let report = await getCompleteness(work.id);
    expect(missingCodes(report)).toContain('origin-country-missing');
    expect(missingCodes(report)).not.toContain('total-episode-missing');

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/works/${work.id}`,
      payload: { originCountry: 'japan' },
    });
    expect(patched.statusCode).toBe(200);
    report = await getCompleteness(work.id);
    expect(missingCodes(report)).not.toContain('origin-country-missing');
    expect(missingCodes(report)).not.toContain('origin-country-mismatch');
  });

  it('karya yang tidak ada = 404 di kedua endpoint', async () => {
    const get = await app.inject({ method: 'GET', url: '/api/works/tidak-ada/completeness' });
    expect(get.statusCode).toBe(404);
    const post = await app.inject({ method: 'POST', url: '/api/works/tidak-ada/complete' });
    expect(post.statusCode).toBe(404);
  });
});

describe('tanda sudah-dicari-tidak-ketemu', () => {
  it('kekurangan yang ditandai tidak memblokir, tapi tetap tercatat', async () => {
    // Drama lengkap KECUALI sosmed terverifikasi kedua pemeran utama.
    const created = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: {
        title: 'Drama Tes Tanda Dicari',
        mediaType: 'drama',
        originCountry: 'china',
        status: 'watching',
        description: 'Sinopsis tes.',
        genres: ['Romance'],
        totalEpisode: 30,
        totalSeason: 1,
      },
    });
    expect(created.statusCode).toBe(201);
    const work = created.json() as { id: string };
    const cover = await app.inject({
      method: 'POST',
      url: `/api/works/${work.id}/cover`,
      payload: multipartBody('cover', 'cover.png', 'image/png'),
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
    });
    expect(cover.statusCode).toBe(200);
    await addMainCharacter(work.id, 'FL Tanda', 3);
    await addMainCharacter(work.id, 'ML Tanda', 3);
    await addMainCast(work.id, 'Aktris Tanda', 'FL Tanda', false);
    await addMainCast(work.id, 'Aktor Tanda', 'ML Tanda', false);

    let report = await getCompleteness(work.id);
    expect(report.complete).toBe(false);
    expect(missingCodes(report)).toEqual([
      'main-cast-no-verified-social',
      'main-cast-no-verified-social',
    ]);
    let done = await app.inject({ method: 'POST', url: `/api/works/${work.id}/complete` });
    expect(done.statusCode).toBe(422);

    // Tandai kedua butir (per butir, dengan catatan apa yang dicari).
    for (const item of report.missing) {
      const mark = await app.inject({
        method: 'POST',
        url: `/api/works/${work.id}/completeness/marks`,
        payload: {
          code: item.code,
          subjectId: item.subjectId,
          note: 'dicari di IG/Weibo/MDL, tidak ketemu',
        },
      });
      expect(mark.statusCode).toBe(201);
    }

    report = await getCompleteness(work.id);
    expect(report.complete).toBe(true);
    expect(report.missing).toEqual([]);
    expect(report.accepted).toHaveLength(2);
    for (const item of report.accepted) {
      expect(item.code).toBe('main-cast-no-verified-social');
      expect(item.markId).toBeDefined();
      expect(item.note).toBe('dicari di IG/Weibo/MDL, tidak ketemu');
    }

    const marks = await app.inject({
      method: 'GET',
      url: `/api/works/${work.id}/completeness/marks`,
    });
    expect(marks.statusCode).toBe(200);
    const markList = (marks.json() as { items: { active: boolean }[] }).items;
    expect(markList).toHaveLength(2);
    expect(markList.every((row) => row.active)).toBe(true);

    done = await app.inject({ method: 'POST', url: `/api/works/${work.id}/complete` });
    expect(done.statusCode).toBe(200);
    expect((done.json() as CompletenessBody).complete).toBe(true);

    // Cabut satu tanda → butirnya kembali memblokir.
    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/works/${work.id}/completeness/marks/${report.accepted[0]?.markId}`,
    });
    expect(deleted.statusCode).toBe(200);
    done = await app.inject({ method: 'POST', url: `/api/works/${work.id}/complete` });
    expect(done.statusCode).toBe(422);
    report = await getCompleteness(work.id);
    expect(missingCodes(report)).toEqual(['main-cast-no-verified-social']);
    expect(report.accepted).toHaveLength(1);
  });

  it('kode yang bukan hasil pencarian ditolak 400', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: { title: 'Drama Tes Tanda Tolak', mediaType: 'drama', originCountry: 'china', status: 'watching' },
    });
    expect(created.statusCode).toBe(201);
    const work = created.json() as { id: string };

    for (const code of ['description-missing', 'genre-missing', 'no-characters', 'total-episode-missing']) {
      const mark = await app.inject({
        method: 'POST',
        url: `/api/works/${work.id}/completeness/marks`,
        payload: { code },
      });
      expect(mark.statusCode).toBe(400);
    }
    // cover-missing memang markable, tapi butir file-hilang bukan.
    const fileMissing = await app.inject({
      method: 'POST',
      url: `/api/works/${work.id}/completeness/marks`,
      payload: { code: 'cover-file-missing' },
    });
    expect(fileMissing.statusCode).toBe(400);
  });

  it('butir yang tidak sedang kurang dan subject yang salah ditolak 400', async () => {
    // Drama ini punya sampul — menandai cover-missing harus ditolak.
    const created = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: {
        title: 'Drama Tes Tanda Salah',
        mediaType: 'drama',
        originCountry: 'china',
        status: 'watching',
        description: 'Sinopsis tes.',
        genres: ['Romance'],
        totalEpisode: 10,
        totalSeason: 1,
      },
    });
    expect(created.statusCode).toBe(201);
    const work = created.json() as { id: string };
    const cover = await app.inject({
      method: 'POST',
      url: `/api/works/${work.id}/cover`,
      payload: multipartBody('cover', 'cover.png', 'image/png'),
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
    });
    expect(cover.statusCode).toBe(200);

    const notMissing = await app.inject({
      method: 'POST',
      url: `/api/works/${work.id}/completeness/marks`,
      payload: { code: 'cover-missing' },
    });
    expect(notMissing.statusCode).toBe(400);

    // Subject yang tidak ada di karya ini (id asal) juga ditolak.
    const wrongSubject = await app.inject({
      method: 'POST',
      url: `/api/works/${work.id}/completeness/marks`,
      payload: { code: 'character-no-portrait', subjectId: '00000000-0000-0000-0000-000000000000' },
    });
    expect(wrongSubject.statusCode).toBe(400);
  });

  it('tanda yang sama dua kali = idempotent, karya yang tidak ada = 404', async () => {
    const created = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: {
        title: 'Drama Tes Tanda Duplikat',
        mediaType: 'drama',
        originCountry: 'china',
        status: 'watching',
        description: 'Sinopsis tes.',
        genres: ['Romance'],
        totalEpisode: 10,
        totalSeason: 1,
      },
    });
    expect(created.statusCode).toBe(201);
    const work = created.json() as { id: string };
    const first = await app.inject({
      method: 'POST',
      url: `/api/works/${work.id}/completeness/marks`,
      payload: { code: 'cover-missing', note: 'dicari di MDL, tidak ada poster resmi' },
    });
    expect(first.statusCode).toBe(201);
    const firstMark = first.json() as { id: string };
    const second = await app.inject({
      method: 'POST',
      url: `/api/works/${work.id}/completeness/marks`,
      payload: { code: 'cover-missing', note: 'catatan kedua' },
    });
    expect(second.statusCode).toBe(200);
    expect((second.json() as { id: string }).id).toBe(firstMark.id);

    const ghost = await app.inject({
      method: 'POST',
      url: '/api/works/tidak-ada/completeness/marks',
      payload: { code: 'cover-missing' },
    });
    expect(ghost.statusCode).toBe(404);
    const ghostGet = await app.inject({
      method: 'GET',
      url: '/api/works/tidak-ada/completeness/marks',
    });
    expect(ghostGet.statusCode).toBe(404);
    const ghostDelete = await app.inject({
      method: 'DELETE',
      url: `/api/works/${work.id}/completeness/marks/tidak-ada`,
    });
    expect(ghostDelete.statusCode).toBe(404);
  });
});

describe('refresh note tanda + activity log marks (P1-3/P1-4)', () => {
  type MarkBody = {
    id: string;
    code: string;
    subjectId: string | null;
    note: string | null;
    createdAt: number;
    updatedAt: number;
  };

  async function makeWorkWithCoverMark(note: string): Promise<{ workId: string; mark: MarkBody }> {
    const created = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: {
        title: 'Drama Tes Refresh Tanda',
        mediaType: 'drama',
        originCountry: 'china',
        status: 'watching',
        description: 'Sinopsis tes.',
        genres: ['Romance'],
        totalEpisode: 10,
        totalSeason: 1,
      },
    });
    expect(created.statusCode).toBe(201);
    const work = created.json() as { id: string };
    const markRes = await app.inject({
      method: 'POST',
      url: `/api/works/${work.id}/completeness/marks`,
      payload: { code: 'cover-missing', note },
    });
    expect(markRes.statusCode).toBe(201);
    return { workId: work.id, mark: markRes.json() as MarkBody };
  }

  async function activityItems(action: string): Promise<
    { action: string; entityId: string | null; detail: Record<string, unknown> | null }[]
  > {
    const res = await app.inject({
      method: 'GET',
      url: `/api/activity?entityType=work&action=${action}`,
    });
    expect(res.statusCode).toBe(200);
    return (
      res.json() as {
        items: { action: string; entityId: string | null; detail: Record<string, unknown> | null }[];
      }
    ).items;
  }

  it('PATCH refresh note: note ter-update, updatedAt naik, createdAt tetap', async () => {
    const { workId, mark } = await makeWorkWithCoverMark('dicari di MDL, tidak ketemu');
    expect(mark.updatedAt).toBe(mark.createdAt);
    // Jeda supaya Date.now() PATCH pasti lebih besar dari createdAt.
    await new Promise((resolve) => setTimeout(resolve, 10));

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/works/${workId}/completeness/marks/${mark.id}`,
      payload: { note: 'dicari lagi di MDL + TMDB + situs resmi, tetap tidak ketemu' },
    });
    expect(patched.statusCode).toBe(200);
    const body = patched.json() as MarkBody;
    expect(body.id).toBe(mark.id);
    expect(body.code).toBe('cover-missing');
    expect(body.note).toBe('dicari lagi di MDL + TMDB + situs resmi, tetap tidak ketemu');
    expect(body.createdAt).toBe(mark.createdAt);
    expect(body.updatedAt).toBeGreaterThan(mark.createdAt);

    // Laporan kelengkapan ikut menampilkan note terbaru.
    const report = await getCompleteness(workId);
    expect(report.accepted).toHaveLength(1);
    expect(report.accepted[0]?.note).toBe('dicari lagi di MDL + TMDB + situs resmi, tetap tidak ketemu');
  });

  it('PATCH mark tak dikenal = 404, note wajib string = 400, karya tak dikenal = 404', async () => {
    const { workId, mark } = await makeWorkWithCoverMark('dicari di MDL, tidak ketemu');

    const ghost = await app.inject({
      method: 'PATCH',
      url: `/api/works/${workId}/completeness/marks/tidak-ada`,
      payload: { note: 'x' },
    });
    expect(ghost.statusCode).toBe(404);

    const noNote = await app.inject({
      method: 'PATCH',
      url: `/api/works/${workId}/completeness/marks/${mark.id}`,
      payload: {},
    });
    expect(noNote.statusCode).toBe(400);

    const badNote = await app.inject({
      method: 'PATCH',
      url: `/api/works/${workId}/completeness/marks/${mark.id}`,
      payload: { note: 123 },
    });
    expect(badNote.statusCode).toBe(400);

    const ghostWork = await app.inject({
      method: 'PATCH',
      url: '/api/works/tidak-ada/completeness/marks/tidak-ada',
      payload: { note: 'x' },
    });
    expect(ghostWork.statusCode).toBe(404);
  });

  it('create + delete + PATCH mark tercatat di activity log', async () => {
    const { workId, mark } = await makeWorkWithCoverMark('dicari di MDL, tidak ketemu');

    const createdLog = (await activityItems('completeness.mark.create')).find(
      (item) => item.detail?.markId === mark.id,
    );
    expect(createdLog).toBeDefined();
    expect(createdLog?.entityId).toBe(workId);
    expect(createdLog?.detail?.code).toBe('cover-missing');
    expect(createdLog?.detail?.note).toBe('dicari di MDL, tidak ketemu');

    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/works/${workId}/completeness/marks/${mark.id}`,
      payload: { note: 'dicari lagi, tetap tidak ketemu' },
    });
    expect(patched.statusCode).toBe(200);
    const updatedLog = (await activityItems('completeness.mark.update')).find(
      (item) => item.detail?.markId === mark.id,
    );
    expect(updatedLog).toBeDefined();
    expect(updatedLog?.detail?.oldNote).toBe('dicari di MDL, tidak ketemu');
    expect(updatedLog?.detail?.note).toBe('dicari lagi, tetap tidak ketemu');

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/works/${workId}/completeness/marks/${mark.id}`,
    });
    expect(deleted.statusCode).toBe(200);
    const deletedLog = (await activityItems('completeness.mark.delete')).find(
      (item) => item.detail?.markId === mark.id,
    );
    expect(deletedLog).toBeDefined();
    expect(deletedLog?.detail?.code).toBe('cover-missing');
    expect(deletedLog?.detail?.note).toBe('dicari lagi, tetap tidak ketemu');
  });
});

describe('gate + lock Selesai di server (P1-1/P1-2, C-BARU-1)', () => {
  async function createMinimalDrama(title: string): Promise<string> {
    const created = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: { title, mediaType: 'drama', originCountry: 'china', status: 'watching' },
    });
    expect(created.statusCode).toBe(201);
    return (created.json() as { id: string }).id;
  }

  async function workStatus(workId: string): Promise<string> {
    const res = await app.inject({ method: 'GET', url: `/api/works/${workId}` });
    expect(res.statusCode).toBe(200);
    return (res.json() as { status: string }).status;
  }

  async function progressOf(workId: string): Promise<{
    id: string;
    status: string;
    completedAt: number | null;
    currentEpisode: number | null;
  }> {
    const res = await app.inject({ method: 'GET', url: `/api/progress/work/${workId}` });
    expect(res.statusCode).toBe(200);
    return res.json() as {
      id: string;
      status: string;
      completedAt: number | null;
      currentEpisode: number | null;
    };
  }

  // Resep sama seperti 'drama dilengkapi sampai kelar lalu diterima'.
  async function makeCompleteDrama(title: string, mdlId: string): Promise<string> {
    const workId = await createMinimalDrama(title);
    const patched = await app.inject({
      method: 'PATCH',
      url: `/api/works/${workId}`,
      payload: {
        description: 'Sinopsis tes tanpa spoiler ending.',
        genres: ['Historical', 'Romance'],
        totalEpisode: 36,
        totalSeason: 1,
      },
    });
    expect(patched.statusCode).toBe(200);
    const cover = await app.inject({
      method: 'POST',
      url: `/api/works/${workId}/cover`,
      payload: multipartBody('cover', 'cover.png', 'image/png'),
      headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
    });
    expect(cover.statusCode).toBe(200);
    await addMainCharacter(workId, `FL ${title}`, 3);
    await addMainCharacter(workId, `ML ${title}`, 3);
    await addMainCast(workId, `Aktris ${title}`, `FL ${title}`, true);
    await addMainCast(workId, `Aktor ${title}`, `ML ${title}`, true);
    const ref = await app.inject({
      method: 'POST',
      url: `/api/works/${workId}/references`,
      payload: { label: 'MyDramaList', url: `https://mydramalist.com/${mdlId}` },
    });
    expect(ref.statusCode).toBe(201);
    const report = await getCompleteness(workId);
    expect(report.complete).toBe(true);
    return workId;
  }

  it('PATCH ke completed dengan gate gagal → 422, state tidak berubah', async () => {
    const workId = await createMinimalDrama('Drama Gate Gagal');
    const created = await app.inject({
      method: 'POST',
      url: '/api/progress',
      payload: { workId, status: 'watching', currentEpisode: 3 },
    });
    expect(created.statusCode).toBe(201);
    const progressId = (created.json() as { id: string }).id;

    const res = await app.inject({
      method: 'PATCH',
      url: `/api/progress/${progressId}`,
      payload: { status: 'completed' },
    });
    expect(res.statusCode).toBe(422);
    expect((res.json() as { error: { code: string } }).error.code).toBe('INCOMPLETE_WORK');
    expect((res.json() as { missing: unknown[] }).missing.length).toBeGreaterThan(0);

    expect(await workStatus(workId)).toBe('watching');
    expect((await progressOf(workId)).status).toBe('watching');
  });

  it('POST /api/progress langsung completed dengan gate gagal → 422', async () => {
    const workId = await createMinimalDrama('Drama Post Completed Gagal');
    const res = await app.inject({
      method: 'POST',
      url: '/api/progress',
      payload: { workId, status: 'completed' },
    });
    expect(res.statusCode).toBe(422);
    expect((res.json() as { error: { code: string } }).error.code).toBe('INCOMPLETE_WORK');
    // Tidak ada baris progress yang tercipta.
    const missing = await app.inject({ method: 'GET', url: `/api/progress/work/${workId}` });
    expect(missing.statusCode).toBe(404);
    expect(await workStatus(workId)).toBe('watching');
  });

  it('POST /complete saat gate gagal → 422 tanpa ubah state; saat lolos → state berubah', async () => {
    const badId = await createMinimalDrama('Drama Complete Gagal');
    const denied = await app.inject({ method: 'POST', url: `/api/works/${badId}/complete` });
    expect(denied.statusCode).toBe(422);
    expect(await workStatus(badId)).toBe('watching');

    const workId = await makeCompleteDrama('Drama Complete Lolos', '731369');
    const done = await app.inject({ method: 'POST', url: `/api/works/${workId}/complete` });
    expect(done.statusCode).toBe(200);
    expect((done.json() as CompletenessBody).complete).toBe(true);
    // P1-1: endpoint ini sekarang BENAR-BENAR menandai Selesai —
    // works.status ikut, dan baris progress dibuat dengan completed.
    expect(await workStatus(workId)).toBe('completed');
    const progress = await progressOf(workId);
    expect(progress.status).toBe('completed');
    expect(progress.completedAt).not.toBeNull();
  });

  it('ubah posisi saat completed → ditolak; keluar dari completed → diizinkan', async () => {
    const workId = await makeCompleteDrama('Drama Lock Posisi', '731370');
    const done = await app.inject({ method: 'POST', url: `/api/works/${workId}/complete` });
    expect(done.statusCode).toBe(200);
    const progress = await progressOf(workId);

    const locked = await app.inject({
      method: 'PATCH',
      url: `/api/progress/${progress.id}`,
      payload: { currentEpisode: 5 },
    });
    expect(locked.statusCode).toBe(422);
    expect((locked.json() as { error: { code: string } }).error.code).toBe('PROGRESS_LOCKED');

    // Rating/catatan bukan posisi — tetap boleh diubah saat completed.
    const rated = await app.inject({
      method: 'PATCH',
      url: `/api/progress/${progress.id}`,
      payload: { rating: 90 },
    });
    expect(rated.statusCode).toBe(200);

    // Jalan keluar: kembali ke watching, lalu posisi boleh diubah lagi.
    const back = await app.inject({
      method: 'PATCH',
      url: `/api/progress/${progress.id}`,
      payload: { status: 'watching' },
    });
    expect(back.statusCode).toBe(200);
    expect(await workStatus(workId)).toBe('watching');
    const moved = await app.inject({
      method: 'PATCH',
      url: `/api/progress/${progress.id}`,
      payload: { currentEpisode: 5 },
    });
    expect(moved.statusCode).toBe(200);
    expect((await progressOf(workId)).currentEpisode).toBe(5);

    // Selesai lagi (gate masih lolos) → 200.
    const again = await app.inject({
      method: 'PATCH',
      url: `/api/progress/${progress.id}`,
      payload: { status: 'completed' },
    });
    expect(again.statusCode).toBe(200);
    expect(await workStatus(workId)).toBe('completed');
  });

  it('bulk-apply menyelaraskan progress ke works.status (C-BARU-1)', async () => {
    const { bulkApplyWorkAdditions } = await import('../lib/work-additions.js');
    // Data yang dulu menciptakan divergensi: works 'completed' tapi
    // entri progress 'planned'. v1.8.16: status 'completed' dari JSON
    // TIDAK lagi langsung ditulis — karya dibuat sebagai Rencana,
    // lalu sweep akhir run mengecek gate (karya ini gagal: tanpa
    // cover/genre/karakter/cast) dan hasilnya 'failed'. Invarian
    // C-BARU-1 tetap terjaga: works.status == progress.status
    // (keduanya 'planned'), tidak ada divergensi.
    const results = await bulkApplyWorkAdditions({
      works: [
        {
          title: 'Drama Sync Uji',
          description: 'Sinopsis.',
          mediaType: 'drama',
          originCountry: 'china',
          status: 'completed',
          totalEpisode: 12,
          totalSeason: 1,
        },
      ],
      progress: [{ workTitle: 'Drama Sync Uji', status: 'planned', currentEpisode: 0 }],
    });
    const failed = results.filter((r) => r.status === 'failed' || r.status === 'not-found');
    expect(failed.length).toBe(1);
    expect(failed[0]?.error ?? '').toContain('gate');
    const { db } = await import('../db/index.js');
    const schema = await import('../db/schema.js');
    const { eq } = await import('drizzle-orm');
    const rows = await db
      .select({ id: schema.works.id })
      .from(schema.works)
      .where(eq(schema.works.title, 'Drama Sync Uji'))
      .limit(1);
    const workId = rows[0]?.id as string;
    expect(await workStatus(workId)).toBe('planned');
    const progress = await progressOf(workId);
    expect(progress.status).toBe('planned');
    expect(progress.currentEpisode).toBe(0);
  });

  it("PATCH /api/works/:id ke completed dengan gate gagal → 422, tanpa baris progress (P0-1)", async () => {
    const workId = await createMinimalDrama('Drama Patch Works Gagal');
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/works/${workId}`,
      payload: { status: 'completed' },
    });
    expect(res.statusCode).toBe(422);
    expect((res.json() as { error: { code: string } }).error.code).toBe('INCOMPLETE_WORK');
    expect((res.json() as { missing: unknown[] }).missing.length).toBeGreaterThan(0);
    expect(await workStatus(workId)).toBe('watching');
    // Bypass lama meninggalkan karya Selesai TANPA baris progress —
    // di sini tidak ada baris yang tercipta sama sekali.
    const missing = await app.inject({ method: 'GET', url: `/api/progress/work/${workId}` });
    expect(missing.statusCode).toBe(404);
  });

  it("POST /api/works dengan status completed → 422, karya tidak jadi dibuat (P0-1)", async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/works',
      payload: {
        title: 'Drama Post Works Completed',
        mediaType: 'drama',
        originCountry: 'china',
        status: 'completed',
      },
    });
    expect(res.statusCode).toBe(422);
    expect((res.json() as { error: { code: string } }).error.code).toBe('INCOMPLETE_WORK');
    const list = await app.inject({
      method: 'GET',
      url: '/api/works?q=Drama%20Post%20Works%20Completed',
    });
    expect(list.statusCode).toBe(200);
    expect((list.json() as { items: unknown[] }).items).toEqual([]);
  });

  it('PATCH /api/works/:id ke completed saat gate lolos → 200 + baris progress dibuat (P0-1)', async () => {
    const workId = await makeCompleteDrama('Drama Patch Works Lolos', '731371');
    const res = await app.inject({
      method: 'PATCH',
      url: `/api/works/${workId}`,
      payload: { status: 'completed' },
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as { status: string }).status).toBe('completed');
    expect(await workStatus(workId)).toBe('completed');
    const progress = await progressOf(workId);
    expect(progress.status).toBe('completed');
    expect(progress.completedAt).not.toBeNull();
  });

  it('DELETE /api/progress pada baris completed → works.status kembali planned (P1-3)', async () => {
    const workId = await makeCompleteDrama('Drama Hapus Progress', '731372');
    const done = await app.inject({ method: 'POST', url: `/api/works/${workId}/complete` });
    expect(done.statusCode).toBe(200);
    const progress = await progressOf(workId);
    expect(progress.status).toBe('completed');
    const deleted = await app.inject({ method: 'DELETE', url: `/api/progress/${progress.id}` });
    expect(deleted.statusCode).toBe(204);
    expect(await workStatus(workId)).toBe('planned');
    const gone = await app.inject({ method: 'GET', url: `/api/progress/work/${workId}` });
    expect(gone.statusCode).toBe(404);
  });
});
