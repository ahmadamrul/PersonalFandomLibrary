import { useState, type ReactNode } from "react";
import { EyeOff } from "lucide-react";
import {
  spoilerBadgeClass,
  spoilerIsHiddenByDefault,
  spoilerLabel,
  verificationBadgeClass,
  verificationLabel,
  type SourceVerification,
  type SpoilerLevel,
  type SpoilerSource,
} from "../lib/spoiler";
import { Badge } from "./ui";

/** Badge level spoiler (disembunyikan bila level 'none'). */
export function SpoilerBadge({ level }: { level: SpoilerLevel | string | null | undefined }) {
  if (!level || level === "none") return null;
  return (
    <Badge className={spoilerBadgeClass(level as SpoilerLevel)}>
      {spoilerLabel(level as SpoilerLevel)}
    </Badge>
  );
}

/** Badge status verifikasi sumber — spekulasi tampil jelas sebagai spekulasi. */
export function VerificationBadge({
  verification,
}: {
  verification: SourceVerification | string | null | undefined;
}) {
  return (
    <Badge className={verificationBadgeClass(verification as SourceVerification)}>
      {verificationLabel(verification as SourceVerification)}
    </Badge>
  );
}

/** Blok sumber: chapter/episode/URL + status verifikasi. */
export function SourceInfo({ source }: { source: SpoilerSource }) {
  const hasSource =
    source.sourceChapter ||
    source.sourceEpisode ||
    source.sourceUrl ||
    (source.sourceVerification && source.sourceVerification !== "unverified");
  if (!hasSource) return null;
  return (
    <div className="mt-4 space-y-1 border-t border-[rgb(var(--color-border))] pt-3 text-sm">
      <p className="text-xs font-semibold uppercase tracking-wide text-[rgb(var(--color-text-muted))]">
        Sumber
      </p>
      {source.sourceChapter ? <p>Chapter: {source.sourceChapter}</p> : null}
      {source.sourceEpisode ? <p>Episode: {source.sourceEpisode}</p> : null}
      {source.sourceUrl ? (
        <p className="break-all">
          URL:{" "}
          <a
            href={source.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="text-accent underline underline-offset-2"
          >
            {source.sourceUrl}
          </a>
        </p>
      ) : null}
      <p>
        <VerificationBadge verification={source.sourceVerification} />
      </p>
    </div>
  );
}

/**
 * Pembungkus konten spoiler: major/full default COLLAPSED dengan tombol
 * untuk membuka; mild/none tampil langsung.
 */
export function SpoilerContent({
  level,
  children,
}: {
  level: SpoilerLevel | string | null | undefined;
  children: ReactNode;
}) {
  const hiddenByDefault = spoilerIsHiddenByDefault(level as SpoilerLevel);
  const [revealed, setRevealed] = useState(false);
  if (!hiddenByDefault || revealed) return <>{children}</>;
  return (
    <div className="rounded-md border border-[rgb(var(--color-border))] bg-muted p-4 text-center">
      <EyeOff className="mx-auto h-5 w-5 text-[rgb(var(--color-text-muted))]" />
      <p className="mt-2 text-sm font-medium">
        Konten ini mengandung {spoilerLabel(level as SpoilerLevel).toLowerCase()}.
      </p>
      <p className="mt-1 text-xs text-[rgb(var(--color-text-muted))]">
        Klik untuk menampilkan — hanya bila kamu sudah siap kena spoiler.
      </p>
      <button
        type="button"
        onClick={() => setRevealed(true)}
        className="mt-3 rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
      >
        Tampilkan spoiler
      </button>
    </div>
  );
}
