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

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pfl-api-storage-test-'));
  process.env.STORAGE_ROOT = join(dir, 'storage');
  vi.resetModules();
  const mod = await import('../lib/storage.js');
  downloadCoverToStorage = mod.downloadCoverToStorage;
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
