import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';

// Cover download allowlist (v1.6.3) — downloadCoverToStorage with a
// stubbed fetch, so no test ever hits the live internet. The storage
// module reads STORAGE_ROOT at import time, so the env is set before
// the fresh import (same resetModules pattern as the Arsip tests).
const FAKE_JPEG = Buffer.from('fake-jpeg-bytes-for-storage-test');

let downloadCoverToStorage: (url: string) => Promise<{ coverPath: string } | { error: string }>;
let downloadPortraitToStorage: (
  url: string,
) => Promise<{ portraitPath: string } | { error: string }>;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pfl-api-storage-test-'));
  process.env.STORAGE_ROOT = join(dir, 'storage');
  vi.resetModules();
  const mod = await import('../lib/storage.js');
  downloadCoverToStorage = mod.downloadCoverToStorage;
  downloadPortraitToStorage = mod.downloadPortraitToStorage;
  vi.stubGlobal(
    'fetch',
    (async () =>
      new Response(FAKE_JPEG, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      })) as typeof fetch,
  );
});

describe('COVER_DOWNLOAD_ALLOWED_HOSTS (v1.6.3)', () => {
  // The three hosts added in v1.6.3 — each one unblocked exactly one
  // cover the live refresh refused on 10 Des 2026 (God of Martial
  // Arts, Komik Please Don't Die!, Teacher's Efforts). A successful
  // mock download proves the host passes the allowlist AND the
  // MIME/size checks.
  it.each([
    ['thumbnail.komiku.org', 'https://thumbnail.komiku.org/thumbnail/cover.jpg'],
    ['komikindo.ch', 'https://komikindo.ch/wp-content/uploads/cover.jpg'],
    ['cdn.toonverse.net', 'https://cdn.toonverse.net/series/cover.webp'],
  ])('allows a cover download from %s', async (_host, url) => {
    const result = await downloadCoverToStorage(url);
    expect('coverPath' in result).toBe(true);
    if ('coverPath' in result) {
      expect(result.coverPath).toMatch(/^covers\//);
    }
  });

  // A pre-existing host still works (regression guard).
  it('still allows the pre-existing hosts (Supabase wildcard)', async () => {
    const result = await downloadCoverToStorage(
      'https://somjcdkiycgcoyuizwzb.supabase.co/storage/v1/object/public/covers/x.jpg',
    );
    expect('coverPath' in result).toBe(true);
  });

  // Anything else stays refused — the reading sites themselves were
  // never added, only their cover CDNs.
  it.each([
    ['komiku.org', 'https://komiku.org/manga/x/cover.jpg'],
    ['example.com', 'https://example.com/aneh.jpg'],
  ])('still refuses a cover download from %s', async (_host, url) => {
    const result = await downloadCoverToStorage(url);
    expect('error' in result).toBe(true);
    if ('error' in result) {
      expect(result.error).toContain('cover host not allowed');
    }
  });
});

describe('PORTRAIT_DOWNLOAD_ALLOWED_HOSTS (v1.7.3)', () => {
  // Dua CDN wiki yang ditambahkan khusus portrait — sumber art resmi
  // 23 karakter (Namu Wiki untuk Legendary Hero, Fandom static untuk
  // Overgeared + Damn Reincarnation). Mock download membuktikan host
  // lolos allowlist portrait DAN lolos cek MIME/ukuran.
  it.each([
    [
      'i.namu.wiki',
      'https://i.namu.wiki/i/CA-Q8QoOUjXeQ7Oqy46YmcwiW8qgu1-dwkR7rY4hJlR-dLrTpWsY8zqRKWoa3COOFvSuajJF3uuoDkzgw4TLomvsTTUGO_dP736zBg8h3Qxzr-O-oRmLYGJph19rAq9H8v7k7LR6iJA9131-4uGKlHLtFC2xgQ7O1awnte_a2yg.webp',
    ],
    [
      'static.wikia.nocookie.net',
      'https://static.wikia.nocookie.net/overgeared/images/e/ea/GridWebtoon2020.png/revision/latest?cb=20200405101004',
    ],
  ])('allows a portrait download from %s', async (_host, url) => {
    const result = await downloadPortraitToStorage(url);
    expect('portraitPath' in result).toBe(true);
    if ('portraitPath' in result) {
      expect(result.portraitPath).toMatch(/^portraits\//);
    }
  });

  // Host di luar daftar tetap ditolak untuk portrait.
  it('still refuses a portrait download from example.com', async () => {
    const result = await downloadPortraitToStorage('https://example.com/aneh.jpg');
    expect('error' in result).toBe(true);
    if ('error' in result) {
      expect(result.error).toContain('cover host not allowed');
    }
  });

  // Cakupan sempit: dua host wiki HANYA untuk portrait — cover karya
  // tetap menolaknya.
  it.each([
    ['i.namu.wiki', 'https://i.namu.wiki/i/x.webp'],
    ['static.wikia.nocookie.net', 'https://static.wikia.nocookie.net/x.png'],
  ])('still refuses a cover download from %s', async (_host, url) => {
    const result = await downloadCoverToStorage(url);
    expect('error' in result).toBe(true);
    if ('error' in result) {
      expect(result.error).toContain('cover host not allowed');
    }
  });
});
