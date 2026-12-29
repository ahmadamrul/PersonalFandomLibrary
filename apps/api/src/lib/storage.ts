import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { config } from '../config.js';

// ---------------------------------------------------------------------------
// Shared cover storage (extracted from routes/works.ts — the cover upload
// endpoint and the import routes both use these helpers, so they live
// here instead of being duplicated).
// ---------------------------------------------------------------------------
// Covers are stored under STORAGE_ROOT/covers/ and referenced from the
// DB by the relative path "covers/<file>" (works.coverPath). The web
// serves them through GET /api/covers/:file (routes/imports.ts), which
// only ever reads inside that directory.

export const ALLOWED_COVER_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export const COVER_EXTENSION_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export const COVER_CONTENT_TYPE_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

// Hosts a remote cover may be downloaded from (downloadCoverToStorage).
// Arsip covers are generally hosted on Supabase; Jikan covers live on
// cdn.myanimelist.net and TMDB posters on image.tmdb.org. Anything else
// is refused — notably the reading sites themselves (komiku.org /
// kurostream / readku), which are not direct cover hosts. A wildcard
// entry is written "*.domain" and matches the bare domain too.
export const COVER_DOWNLOAD_ALLOWED_HOSTS: readonly string[] = [
  'cdn.myanimelist.net',
  'image.tmdb.org',
  '*.supabase.co',
  // "Pembaruan" v1 (migration 0011): source covers fetched when the
  // user applies a cover proposal — MangaDex cover CDN and AniList
  // cover CDN. Additive only; the allowlist logic is unchanged.
  'uploads.mangadex.org',
  's4.anilist.co',
  // Shinigami cover CDN (api.shinigami.io/v1/manga/detail returns
  // cover_image_url on cdn.shinigami.gg).
  'cdn.shinigami.gg',
  // v1.6.3: three more cover hosts, added because the live refresh on
  // 10 Des 2026 proved three covers were refused ONLY for a missing
  // host — the comics themselves are already in the library. Nothing
  // else is added; MIME + 10 MB + timeout validation is unchanged.
  // thumbnail.komiku.org — thumbnail CDN of Komiku (Komiku is
  // already a PFL update source; the reading site komiku.org itself
  // stays refused).
  'thumbnail.komiku.org',
  // komikindo.ch — cover host of Komikindo reading links.
  'komikindo.ch',
  // cdn.toonverse.net — cover CDN of ToonVerse, an Arsip metadata
  // source (same role as Shinigami here).
  'cdn.toonverse.net',
  // v1.7.0: i.mydramalist.com — host foto MyDramaList (poster drama
  // + foto profil aktor). Terverifikasi dari halaman MDL asli
  // 10 Des 2026: semua gambar halaman orang/drama/cast memakai host
  // ini. Host aset situs 'mydramalist.com/assets/...' bukan foto dan
  // tidak perlu diunduh.
  'i.mydramalist.com',
] as const;

// Host tambahan KHUSUS unduhan portrait (v1.7.3) — dipakai
// downloadPortraitToStorage saja, bukan cover karya. Dua host ini
// adalah CDN gambar dari wiki yang jadi sumber art resmi 23 portrait
// karakter (terverifikasi 10 Des 2026):
// - i.namu.wiki — CDN gambar Namu Wiki; ilustrasi resmi novel
//   The Legendary Hero is an Academy Honors Student di-host di sini.
// - static.wikia.nocookie.net — CDN gambar statis Fandom Wiki;
//   art resmi infobox Overgeared + Damn Reincarnation di-host di sini.
// Keduanya hanya menyajikan file gambar statis (bukan halaman web),
// jadi risikonya sama seperti CDN cover lain di daftar ini. Host
// halaman wikinya sendiri (namu.wiki / *.fandom.com) tetap ditolak.
export const PORTRAIT_DOWNLOAD_ALLOWED_HOSTS: readonly string[] = [
  ...COVER_DOWNLOAD_ALLOWED_HOSTS,
  'i.namu.wiki',
  'static.wikia.nocookie.net',
] as const;

export const COVER_DOWNLOAD_TIMEOUT_MS = 15_000;
const COVER_DOWNLOAD_MAX_REDIRECTS = 5;

// Error carrying an HTTP status + API error code, so the cover upload
// endpoint can map storage failures onto its existing error envelope
// without string-matching.
export class CoverError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'CoverError';
    this.status = status;
    this.code = code;
  }
}

// Strip any directory/path tricks and unsafe characters from an uploaded
// file name. Only [a-z0-9._-] survives; the extension is forced from the
// validated MIME type, never from the client-supplied name.
export function sanitizeCoverFilename(original: string, mimeType: string): string {
  const ext = COVER_EXTENSION_BY_MIME[mimeType] ?? 'bin';
  const base = original.split(/[\\/]/).pop() ?? '';
  const stem = base.replace(/\.[^.]*$/, '');
  const clean = stem
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '');
  return `${clean === '' ? 'cover' : clean}.${ext}`;
}

// Resolve `segments` under `root` and refuse anything that escapes it
// (path traversal). Throws CoverError(400, INVALID_PATH).
export function resolveInsideRoot(root: string, ...segments: string[]): string {
  const resolvedRoot = resolve(root);
  const target = resolve(resolvedRoot, ...segments);
  if (target !== resolvedRoot && !target.startsWith(resolvedRoot + sep)) {
    throw new CoverError(400, 'INVALID_PATH', 'path escapes the storage root');
  }
  return target;
}

// Hapus satu file storage berdasarkan path relatif DB ("covers/…",
// "portraits/…", "attachments/…"). Baris DB adalah sumber kebenaran:
// file yang sudah tidak ada di disk TIDAK menggagalkan hapus, dan path
// yang lolos dari STORAGE_ROOT tidak pernah disentuh. Mengembalikan
// true bila ada file yang benar-benar dihapus.
export function deleteStoredFile(relativePath: string): boolean {
  let resolved: string;
  try {
    resolved = resolveInsideRoot(config.storageRoot, relativePath);
  } catch {
    // Path di luar root: jangan sentuh, jangan gagalkan pemanggil.
    console.warn(`deleteStoredFile: refused path outside storage root: ${relativePath}`);
    return false;
  }
  if (!existsSync(resolved)) return false;
  try {
    unlinkSync(resolved);
    return true;
  } catch (err) {
    console.warn(`deleteStoredFile: could not remove file ${relativePath}`, err);
    return false;
  }
}

// Validate + persist an image buffer under STORAGE_ROOT/<subdir>/.
// Returns the DB-relative path "<subdir>/<file>". Throws CoverError
// on a bad MIME type or an over-limit buffer. `subdir` is 'covers'
// for work covers; 'portraits' (v1.7.0) for actor profile photos —
// same validation, same naming, different folder so the two kinds
// never collide.
export function saveImageBuffer(
  buffer: Buffer,
  mimeType: string,
  originalName: string | undefined,
  subdir: 'covers' | 'portraits',
): string {
  if (!ALLOWED_COVER_MIME_TYPES.has(mimeType)) {
    throw new CoverError(
      400,
      'INVALID_FILE_TYPE',
      `cover must be image/jpeg, image/png or image/webp (got ${mimeType})`,
    );
  }
  if (buffer.length > config.maxUploadBytes) {
    throw new CoverError(
      413,
      'FILE_TOO_LARGE',
      `cover exceeds the ${config.maxUploadBytes} byte limit`,
    );
  }
  const storedName = `${randomUUID()}-${sanitizeCoverFilename(originalName ?? 'cover', mimeType)}`;
  const dir = join(config.storageRoot, subdir);
  // Defense in depth: the sanitized name must stay inside the dir.
  const storedPath = resolveInsideRoot(dir, storedName);
  mkdirSync(dir, { recursive: true });
  writeFileSync(storedPath, buffer);
  return `${subdir}/${storedName}`;
}

// Validate + persist a cover image buffer under STORAGE_ROOT/covers/.
// Returns the DB-relative path "covers/<file>". Throws CoverError on a
// bad MIME type or an over-limit buffer.
export function saveCoverBuffer(buffer: Buffer, mimeType: string, originalName?: string): string {
  return saveImageBuffer(buffer, mimeType, originalName, 'covers');
}

function isAllowedCoverHost(
  hostname: string,
  allowedHosts: readonly string[] = COVER_DOWNLOAD_ALLOWED_HOSTS,
): boolean {
  const host = hostname.toLowerCase();
  for (const entry of allowedHosts) {
    if (entry.startsWith('*.')) {
      const suffix = entry.slice(1); // ".supabase.co"
      if (host === entry.slice(2) || host.endsWith(suffix)) return true;
    } else if (host === entry.toLowerCase()) {
      return true;
    }
  }
  return false;
}

export type CoverDownloadResult = { coverPath: string } | { error: string };

// Download a remote image into STORAGE_ROOT/<subdir>/.
// Never throws for a download problem: every failure is returned as
// { error } so the caller (import) can still create the work without a
// cover and report the failure instead of aborting the import.
// Rules: http(s) only, host must be on the allowlist (checked again
// after every redirect), redirects followed manually (max 5), 15 s
// timeout, content-type must be a supported image MIME, body read as a
// stream with a hard cap at config.maxUploadBytes.
// `subdir` is 'covers' by default; 'portraits' (v1.7.0) stores actor
// profile photos under STORAGE_ROOT/portraits/ with the same rules.
export async function downloadCoverToStorage(
  url: string,
  options: { allowedHosts?: readonly string[]; subdir?: 'covers' | 'portraits' } = {},
): Promise<CoverDownloadResult> {
  const allowedHosts = options.allowedHosts ?? COVER_DOWNLOAD_ALLOWED_HOSTS;
  const subdir = options.subdir ?? 'covers';
  let current: string;
  try {
    current = new URL(url).toString();
  } catch {
    return { error: `invalid cover URL: ${url}` };
  }

  for (let hop = 0; hop <= COVER_DOWNLOAD_MAX_REDIRECTS; hop++) {
    let parsed: URL;
    try {
      parsed = new URL(current);
    } catch {
      return { error: `invalid cover URL: ${current}` };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { error: `cover URL must use http(s): ${current}` };
    }
    if (!isAllowedCoverHost(parsed.hostname, allowedHosts)) {
      return {
        error: `cover host not allowed: ${parsed.hostname} (allowed: ${allowedHosts.join(', ')})`,
      };
    }

    let res: Response;
    try {
      res = await fetch(current, {
        redirect: 'manual',
        signal: AbortSignal.timeout(COVER_DOWNLOAD_TIMEOUT_MS),
      });
    } catch (err) {
      const timedOut =
        typeof err === 'object' && err !== null && 'name' in err && err.name === 'TimeoutError';
      return {
        error: timedOut
          ? `cover download timed out after ${COVER_DOWNLOAD_TIMEOUT_MS / 1000}s: ${current}`
          : `could not download cover from ${current}: ${err instanceof Error ? err.message : 'unknown error'}`,
      };
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (location === null || location === '') {
        return { error: `cover download redirect without a location: ${current}` };
      }
      if (hop === COVER_DOWNLOAD_MAX_REDIRECTS) {
        return { error: `too many redirects while downloading cover: ${url}` };
      }
      try {
        current = new URL(location, current).toString();
      } catch {
        return { error: `invalid redirect location while downloading cover: ${location}` };
      }
      continue;
    }

    if (!res.ok) {
      return { error: `cover download failed with status ${res.status}: ${current}` };
    }

    const contentType = (res.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase();
    if (
      contentType === undefined ||
      contentType === '' ||
      !contentType.startsWith('image/') ||
      !ALLOWED_COVER_MIME_TYPES.has(contentType)
    ) {
      return {
        error: `cover is not a supported image (content-type: ${contentType === '' || contentType === undefined ? 'unknown' : contentType})`,
      };
    }

    // Stream the body with a hard size cap — abort as soon as the cap
    // is crossed instead of buffering an unbounded response.
    const chunks: Buffer[] = [];
    let total = 0;
    try {
      if (res.body === null) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > config.maxUploadBytes) {
          return {
            error: `cover exceeds the ${config.maxUploadBytes} byte limit`,
          };
        }
        chunks.push(buf);
        total = buf.length;
      } else {
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > config.maxUploadBytes) {
            try {
              await reader.cancel();
            } catch {
              // Best-effort; the cap error is what matters.
            }
            return {
              error: `cover exceeds the ${config.maxUploadBytes} byte limit`,
            };
          }
          chunks.push(Buffer.from(value));
        }
      }
    } catch (err) {
      return {
        error: `could not read cover from ${current}: ${err instanceof Error ? err.message : 'unknown error'}`,
      };
    }

    const originalName = parsed.pathname.split('/').pop() ?? 'cover';
    try {
      const coverPath = saveImageBuffer(
        Buffer.concat(chunks, total),
        contentType,
        originalName,
        subdir,
      );
      return { coverPath };
    } catch (err) {
      if (err instanceof CoverError) return { error: err.message };
      return {
        error: `could not save cover: ${err instanceof Error ? err.message : 'unknown error'}`,
      };
    }
  }
  return { error: `too many redirects while downloading cover: ${url}` };
}

export function isAllowedPortraitHost(hostname: string): boolean {
  return isAllowedCoverHost(hostname, PORTRAIT_DOWNLOAD_ALLOWED_HOSTS);
}

export type PortraitDownloadResult = { portraitPath: string } | { error: string };

// Download an actor profile photo (TMDB image.tmdb.org) into
// STORAGE_ROOT/portraits/. Same rules as covers (allowlist, MIME,
// 10 MB, 15 s timeout); failures are returned, never thrown, so one
// failed photo never blocks the rest of a cast confirm.
// v1.7.3: memakai PORTRAIT_DOWNLOAD_ALLOWED_HOSTS (cover + dua CDN
// wiki untuk art karakter) — cover karya tetap memakai daftar yang
// lebih sempit.
export async function downloadPortraitToStorage(url: string): Promise<PortraitDownloadResult> {
  const downloaded = await downloadCoverToStorage(url, {
    subdir: 'portraits',
    allowedHosts: PORTRAIT_DOWNLOAD_ALLOWED_HOSTS,
  });
  if ('coverPath' in downloaded) return { portraitPath: downloaded.coverPath };
  return { error: downloaded.error };
}
