import { request } from "./works";

/**
 * PELY Insights — temuan kualitas data dari GET /api/insights.
 * Semua angka dari API; bila endpoint belum tersedia (mis. route belum
 * di-wire), pemanggil memakai retry: false dan menyembunyikan seksi.
 */

export type InsightCategory =
  | "worksWithoutCover"
  | "worksMissingDescription"
  | "worksMissingMetadata"
  | "charactersWithoutRelationships"
  | "unresolvedTheories"
  | "worksWithoutProgress"
  | "potentialDuplicates";

export interface InsightItem {
  id: string;
  label: string;
  href: string;
  duplicateOf?: { id: string; label: string };
}

export interface InsightsResponse {
  counts: Partial<Record<InsightCategory, number>>;
  items: Partial<Record<InsightCategory, InsightItem[]>>;
}

export const INSIGHT_CATEGORIES: {
  key: InsightCategory;
  label: string;
  description: string;
}[] = [
  {
    key: "worksWithoutCover",
    label: "Karya tanpa cover",
    description: "Karya yang belum punya gambar cover — tampilannya cuma inisial.",
  },
  {
    key: "worksMissingDescription",
    label: "Karya tanpa deskripsi",
    description: "Deskripsi kosong, jadi sulit mengingat karya ini tentang apa.",
  },
  {
    key: "worksMissingMetadata",
    label: "Karya tanpa author & tahun",
    description: "Tidak ada author maupun tahun rilis — metadata minimal belum terisi.",
  },
  {
    key: "charactersWithoutRelationships",
    label: "Karakter tanpa relasi",
    description: "Karakter yang belum terhubung ke karakter lain di graph relasi.",
  },
  {
    key: "unresolvedTheories",
    label: "Teori belum terjawab",
    description: "Teori berstatus terbuka/belum terkonfirmasi — masih spekulasi.",
  },
  {
    key: "worksWithoutProgress",
    label: "Karya belum di-track",
    description: "Karya di library yang belum punya progress baca/tonton.",
  },
  {
    key: "potentialDuplicates",
    label: "Kemungkinan duplikat",
    description:
      "Judul yang sama setelah dinormalisasi (huruf kecil, tanpa tanda baca). Cek manual sebelum menghapus apa pun.",
  },
];

const EMPTY: InsightsResponse = { counts: {}, items: {} };

export function normalizeInsights(data: unknown): InsightsResponse {
  if (data === null || typeof data !== "object") return EMPTY;
  const raw = data as { counts?: unknown; items?: unknown };
  const counts =
    raw.counts !== null && typeof raw.counts === "object"
      ? (raw.counts as Partial<Record<InsightCategory, number>>)
      : {};
  const items =
    raw.items !== null && typeof raw.items === "object"
      ? (raw.items as Partial<Record<InsightCategory, InsightItem[]>>)
      : {};
  return { counts, items };
}

export async function getInsights(): Promise<InsightsResponse> {
  const data = await request<unknown>("/insights");
  return normalizeInsights(data);
}

/** Total temuan di semua kategori (0 = data bersih). */
export function totalInsights(insights: InsightsResponse): number {
  return Object.values(insights.counts).reduce(
    (sum, value) => sum + (typeof value === "number" ? value : 0),
    0,
  );
}
