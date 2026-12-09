import { CHANGELOG } from "../lib/changelog";
import { APP_VERSION } from "../lib/version";
import { PageHeader } from "../components/ui";

const BULAN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

/** "2026-12-09" -> "9 Des 2026". */
export function formatChangelogDate(iso: string): string {
  const [tahun, bulan, hari] = iso.split("-");
  const namaBulan = BULAN[Number(bulan) - 1] ?? "";
  return `${Number(hari)} ${namaBulan} ${tahun}`;
}

/**
 * Halaman Log Update — daftar perubahan per versi, terbaru dulu.
 * Halaman meta aplikasi: aman untuk publik, tidak mengimpor modul
 * privat apa pun.
 */
export default function Changelog() {
  return (
    <div>
      <PageHeader
        title="Log Update"
        description={`Riwayat perubahan Personal Fandom Library. Versi saat ini v${APP_VERSION}.`}
      />
      <div className="flex flex-col gap-6">
        {CHANGELOG.map((entry) => (
          <section key={entry.version} aria-label={`Versi ${entry.version}`}>
            <div className="mb-2 flex flex-wrap items-baseline gap-2">
              <h2 className="text-lg font-bold">v{entry.version}</h2>
              <span className="text-sm text-[rgb(var(--color-text-muted))]">
                {formatChangelogDate(entry.date)}
              </span>
              {entry.version === APP_VERSION ? (
                <span className="rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">
                  Versi saat ini
                </span>
              ) : null}
            </div>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {entry.changes.map((change) => (
                <li key={change}>{change}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
