import { request } from "./works";

/**
 * Client Import + Auto-Metadata (round 4, UI saja).
 *
 * Mengikuti kontrak API yang dibangun agen API secara paralel:
 * - POST /api/import/arsip/preview  (tidak menulis DB)
 * - POST /api/import/arsip
 * - POST /api/import/lookup
 * - POST /api/import/confirm
 *
 * Semua request lewat helper `request` dari lib/works — error API
 * (envelope {error:{message}}) dilempar sebagai Error dengan pesan
 * asli API, supaya halaman bisa menampilkannya apa adanya.
 */

export type MetadataProvider = "jikan" | "tmdb";

/** Satu item Arsip Buku Gua (format JSON import). */
export interface ArsipItem {
  title: string;
  originalTitle?: string;
  type?: string;
  status?: string;
  currentChapter?: number;
  totalChapters?: number;
  author?: string;
  artist?: string;
  genres?: string[];
  /** Rating skala 5 (format Arsip). */
  rating?: number;
  description?: string;
  coverUrl?: string;
  readingLinks?: { label: string; url: string }[];
}

export interface ArsipPreviewItem {
  index: number;
  title: string;
  mediaType?: string | null;
  status?: string | null;
  currentChapter?: number | null;
  genres?: string[];
  coverUrl?: string | null;
  hasCover: boolean;
  duplicate: boolean;
  existingWorkId?: string | null;
  errors: string[];
}

export interface ArsipPreviewResult {
  items: ArsipPreviewItem[];
  duplicates: number;
  errors: number;
}

export interface ArsipImportResult {
  imported: number;
  skipped: { title: string; reason: string }[];
  failed: { title: string; error: string }[];
  coverDownloaded: number;
  coverFailed: { title: string; error: string }[];
}

export interface MetadataCandidate {
  externalId: string | number;
  title: string;
  originalTitle?: string;
  mediaType?: string;
  /** "manga" | "anime" (Jikan) atau "tv" | "movie" (TMDB) — diteruskan
   *  ke /confirm supaya endpoint detail yang benar yang dipanggil,
   *  apa pun tipe yang dipilih user di dropdown. */
  mediaTypeHint?: string;
  status?: string;
  year?: number;
  author?: string;
  synopsis?: string;
  genres: string[];
  coverUrl?: string;
  sourceUrl?: string;
  score?: number;
}

export interface MetadataLookupResult {
  provider: MetadataProvider;
  results: MetadataCandidate[];
}

export interface MetadataConfirmResult {
  work: {
    id: string;
    title: string;
    mediaType: string;
    status: string;
    coverPath?: string | null;
  };
  coverDownloaded: boolean;
  coverError?: string;
}

/**
 * Parse teks JSON Arsip: array item mentah, atau objek {items: [...]}.
 * Melempar Error dengan pesan yang bisa ditampilkan langsung.
 */
export function parseArsipJson(text: string): ArsipItem[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new Error("JSON tidak valid — periksa lagi isi file/teks.");
  }
  const rawItems = Array.isArray(parsed)
    ? parsed
    : parsed !== null &&
        typeof parsed === "object" &&
        Array.isArray((parsed as { items?: unknown }).items)
      ? ((parsed as { items: unknown[] }).items as unknown[])
      : null;
  if (rawItems === null) {
    throw new Error(
      "Format tidak dikenali — JSON harus berupa array item atau objek {items: [...]}.",
    );
  }
  if (rawItems.length === 0) {
    throw new Error("Tidak ada item untuk diimpor.");
  }
  return rawItems as ArsipItem[];
}

/** Baca isi file sebagai teks (File.text() + fallback FileReader). */
export function readFileText(file: File): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Gagal membaca file."));
    reader.readAsText(file);
  });
}

export function previewArsip(items: ArsipItem[]): Promise<ArsipPreviewResult> {
  return request<ArsipPreviewResult>("/import/arsip/preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source: "arsip", items }),
  });
}

/** Varian multipart: kirim file JSON apa adanya ke endpoint preview. */
export function previewArsipFile(file: File): Promise<ArsipPreviewResult> {
  const form = new FormData();
  form.append("file", file);
  return request<ArsipPreviewResult>("/import/arsip/preview", {
    method: "POST",
    body: form,
  });
}

export function confirmArsip(
  items: ArsipItem[],
  opts: { downloadCovers?: boolean; skipDuplicates?: boolean } = {},
): Promise<ArsipImportResult> {
  return request<ArsipImportResult>("/import/arsip", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      items,
      downloadCovers: opts.downloadCovers ?? true,
      skipDuplicates: opts.skipDuplicates ?? true,
    }),
  });
}

/**
 * Terjemahkan tipe pilihan UI (halaman /import: manga, manhwa, anime,
 * drama, film) ke kosakata API per provider. Jikan tidak kenal
 * "drama"/"film" (nilai itu akan bikin Jikan jawab 400) dan TMDB
 * memakai "movie" bukan "film" — jadi tipe yang tidak berlaku
 * dihilangkan saja (API memakai default-nya: semua manga / TV).
 */
function normalizeLookupType(
  provider: MetadataProvider,
  type?: string,
): string | undefined {
  if (!type) return undefined;
  if (provider === "jikan") {
    if (type === "anime") return "anime";
    if (["manga", "manhwa", "manhua", "novel"].includes(type)) return type;
    return undefined;
  }
  if (type === "film") return "movie";
  return undefined;
}

export function lookupMetadata(
  provider: MetadataProvider,
  query: string,
  type?: string,
  limit?: number,
): Promise<MetadataLookupResult> {
  const apiType = normalizeLookupType(provider, type);
  return request<MetadataLookupResult>("/import/lookup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider,
      query,
      ...(apiType ? { type: apiType } : {}),
      ...(limit !== undefined ? { limit } : {}),
    }),
  });
}

export function confirmMetadata(
  provider: MetadataProvider,
  externalId: string | number,
  overrides?: { mediaType?: string; status?: string; title?: string },
  mediaTypeHint?: string,
): Promise<MetadataConfirmResult> {
  return request<MetadataConfirmResult>("/import/confirm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      provider,
      externalId,
      ...(mediaTypeHint ? { mediaTypeHint } : {}),
      ...(overrides ? { overrides } : {}),
    }),
  });
}
