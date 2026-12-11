/**
 * Spoiler + sumber (migrasi 0006).
 *
 * Aturan tampilan: spoiler major/full default COLLAPSED — konten baru
 * dibuka setelah klik. Verifikasi sumber SELALU ditampilkan apa adanya:
 * spekulasi tidak pernah disajikan sebagai canon.
 */

export type SpoilerLevel = "none" | "mild" | "major" | "full";
export type SourceVerification =
  | "unverified"
  | "canon"
  | "official"
  | "community"
  | "personal"
  | "speculation";

export const SPOILER_LEVELS: SpoilerLevel[] = ["none", "mild", "major", "full"];
export const SOURCE_VERIFICATIONS: SourceVerification[] = [
  "unverified",
  "canon",
  "official",
  "community",
  "personal",
  "speculation",
];

export interface SpoilerSource {
  spoilerLevel?: string | null;
  sourceChapter?: string | null;
  sourceEpisode?: string | null;
  sourceUrl?: string | null;
  sourceVerification?: string | null;
}

export function spoilerLabel(level: SpoilerLevel | null | undefined): string {
  switch (level) {
    case "mild":
      return "Spoiler ringan";
    case "major":
      return "Spoiler besar";
    case "full":
      return "Full spoiler";
    case "none":
    default:
      return "Tanpa spoiler";
  }
}

/** Konten major/full default disembunyikan sampai user klik. */
export function spoilerIsHiddenByDefault(
  level: SpoilerLevel | null | undefined,
): boolean {
  return level === "major" || level === "full";
}

export function verificationLabel(
  verification: SourceVerification | null | undefined,
): string {
  switch (verification) {
    case "canon":
      return "Canon — terkonfirmasi dari karya aslinya";
    case "official":
      return "Official — dari sumber resmi (author/studio/penerbit)";
    case "community":
      return "Komunitas — kesepakatan/riset komunitas, bukan resmi";
    case "personal":
      return "Catatan pribadi — interpretasi sendiri";
    case "speculation":
      return "Spekulasi — belum terkonfirmasi, bukan canon";
    case "unverified":
    default:
      return "Belum terverifikasi";
  }
}

/** Badge merah untuk spekulasi, hijau untuk canon/official. */
export function verificationBadgeClass(
  verification: SourceVerification | null | undefined,
): string {
  switch (verification) {
    case "canon":
    case "official":
      return "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300";
    case "speculation":
      return "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300";
    default:
      return "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300";
  }
}

export function spoilerBadgeClass(level: SpoilerLevel | null | undefined): string {
  switch (level) {
    case "major":
    case "full":
      return "bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-300";
    case "mild":
      return "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300";
    default:
      return "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300";
  }
}
