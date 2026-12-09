import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Database, Download, Eye, Settings as SettingsIcon, Upload } from "lucide-react";
import { APP_MODE } from "../lib/appMode";
import { getHealth } from "../lib/api";
import {
  applyTheme,
  backupDatabase,
  DEFAULT_PREFERENCES,
  exportData,
  getDataCounts,
  importData,
  loadPreferences,
  savePreferences,
  saveServerTheme,
  type AppPreferences,
  type ImportSummary,
} from "../lib/settings";
import { Button, Card, EmptyState, PageHeader, Spinner } from "../components/ui";

export default function Settings() {
  const [prefs, setPrefs] = useState<AppPreferences>(() => loadPreferences());
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"export" | "import" | "backup" | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const countsQuery = useQuery({
    queryKey: ["dashboard"],
    queryFn: getDataCounts,
  });
  const healthQuery = useQuery({
    queryKey: ["health"],
    queryFn: getHealth,
  });

  const updatePrefs = (next: AppPreferences) => {
    setPrefs(next);
    savePreferences(next);
  };

  const handleThemeChange = (theme: "dark" | "light") => {
    updatePrefs({ ...prefs, theme });
    // applyTheme sudah dipanggil savePreferences; pastikan langsung terasa.
    applyTheme(theme);
    // Sinkron ke server (fire-and-forget, gagal = diam saja). Ini
    // satu-satunya tempat Settings menyimpan tema ke server — Layout
    // hanya menerima event THEME_CHANGE_EVENT dan menggeser state-nya,
    // jadi tidak ada dobel-save.
    void saveServerTheme(theme);
  };

  const handleExport = async () => {
    setBusy("export");
    setExportError(null);
    try {
      await exportData();
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Export gagal.");
    } finally {
      setBusy(null);
    }
  };

  const handleBackup = async () => {
    setBusy("backup");
    setBackupError(null);
    try {
      await backupDatabase();
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : "Backup gagal.");
    } finally {
      setBusy(null);
    }
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy("import");
    setImportError(null);
    setImportSummary(null);
    try {
      const summary = await importData(file);
      setImportSummary(summary);
    } catch (error) {
      setImportError(
        error instanceof Error ? error.message : "Import gagal.",
      );
    } finally {
      setBusy(null);
    }
  };

  const counts = countsQuery.data;

  return (
    <div>
      <PageHeader
        title="Pengaturan"
        description="Preferensi aplikasi (tersimpan di browser ini) dan pengelolaan data."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Preferensi */}
        <Card>
          <h2 className="mb-4 flex items-center gap-2 text-base font-semibold">
            <SettingsIcon className="h-4 w-4" /> Preferensi
          </h2>

          <label className="mb-4 flex flex-col gap-1 text-sm">
            <span className="font-medium">Tema</span>
            <select
              aria-label="Tema"
              value={prefs.theme}
              onChange={(event) =>
                handleThemeChange(event.target.value as "dark" | "light")
              }
              className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
            >
              <option value="dark">Gelap</option>
              <option value="light">Terang</option>
            </select>
          </label>

          <label className="mb-4 flex flex-col gap-1 text-sm">
            <span className="font-medium">Item per halaman (default)</span>
            <select
              aria-label="Item per halaman"
              value={prefs.pageSize}
              onChange={(event) =>
                updatePrefs({ ...prefs, pageSize: Number(event.target.value) })
              }
              className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
            >
              <option value={12}>12</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
            </select>
          </label>

          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={prefs.showSpoilers}
              onChange={(event) =>
                updatePrefs({ ...prefs, showSpoilers: event.target.checked })
              }
              className="h-4 w-4 accent-indigo-600"
            />
            <span className="font-medium">Tampilkan konten spoiler</span>
          </label>

          <Button
            variant="ghost"
            className="mt-6"
            onClick={() => {
              const defaults = { ...DEFAULT_PREFERENCES };
              setPrefs(defaults);
              savePreferences(defaults);
              // Reset juga mengubah tema -> sinkronkan ke server.
              void saveServerTheme(defaults.theme);
            }}
          >
            Kembalikan ke Default
          </Button>
          <p className="mt-2 text-xs text-[rgb(var(--color-text-muted))]">
            Preferensi tersimpan otomatis di localStorage browser ini.
          </p>
        </Card>

        {/* Data & Backup */}
        <Card>
          <h2 className="mb-4 flex items-center gap-2 text-base font-semibold">
            <Database className="h-4 w-4" /> Data &amp; Backup
          </h2>

          {countsQuery.isPending ? (
            <div className="flex items-center justify-center py-6">
              <Spinner className="h-6 w-6" />
            </div>
          ) : countsQuery.isError || !counts ? (
            <EmptyState
              title="Gagal memuat jumlah data"
              description="Statistik dashboard tidak bisa dimuat."
            />
          ) : (
            <dl className="mb-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
              {(
                [
                  ["Karya", counts.works],
                  ["Karakter", counts.characters],
                  ["Universe", counts.universes],
                  ["Event", counts.events],
                  ["Catatan", counts.notes],
                  ["Teori", counts.theories],
                  ["Diskusi", counts.discussions],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="flex justify-between gap-2">
                  <dt className="text-[rgb(var(--color-text-muted))]">{label}</dt>
                  <dd className="font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          )}

          <p className="mb-4 text-xs text-[rgb(var(--color-text-muted))]">
            Versi aplikasi:{" "}
            {healthQuery.data ? (
              <>
                <span className="font-medium text-current">
                  {healthQuery.data.version ? `v${healthQuery.data.version}` : "—"}
                </span>
                {" · "}
                <span>{healthQuery.data.status}</span>
              </>
            ) : (
              "—"
            )}
          </p>

          <div className="flex flex-wrap gap-2">
            <Button onClick={handleExport} disabled={busy !== null}>
              <Download className="h-4 w-4" />
              {busy === "export" ? "Mengekspor…" : "Export JSON"}
            </Button>
            <Button
              variant="ghost"
              onClick={() => importInputRef.current?.click()}
              disabled={busy !== null}
            >
              <Upload className="h-4 w-4" />
              {busy === "import" ? "Mengimpor…" : "Import JSON"}
            </Button>
            <Button
              variant="ghost"
              onClick={handleBackup}
              disabled={busy !== null}
            >
              <Database className="h-4 w-4" />
              {busy === "backup" ? "Membackup…" : "Backup Database"}
            </Button>
          </div>

          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            aria-label="Pilih file JSON untuk import"
            onChange={handleImportFile}
          />

          {exportError && (
            <p className="mt-3 text-sm text-red-600" role="alert">
              {exportError}
            </p>
          )}
          {backupError && (
            <p className="mt-3 text-sm text-red-600" role="alert">
              {backupError}
            </p>
          )}
          {importError && (
            <p className="mt-3 text-sm text-red-600" role="alert">
              {importError}
            </p>
          )}
          {importSummary && (
            <p className="mt-3 rounded-md bg-emerald-100 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300" role="status">
              Import selesai: {importSummary.imported} diimpor
              {importSummary.skipped > 0
                ? `, ${importSummary.skipped} dilewati`
                : ""}
              .
              {importSummary.message ? ` ${importSummary.message}` : ""}
            </p>
          )}
          <p className="mt-3 text-xs text-[rgb(var(--color-text-muted))]">
            Export mengunduh seluruh data sebagai JSON. Backup mengunduh file
            database (.db) apa adanya — simpan di tempat aman.
          </p>
        </Card>

        {/* Varian Build */}
        <Card>
          <h2 className="mb-4 flex items-center gap-2 text-base font-semibold">
            <Eye className="h-4 w-4" /> Varian Build
          </h2>

          <p className="mb-3 text-sm text-[rgb(var(--color-text-muted))]">
            Build ini adalah varian{" "}
            <span className="font-medium text-current">
              {APP_MODE === "public" ? "Publik" : "Private"}
            </span>{" "}
            — aplikasi lengkap (tracker, catatan, teori, diskusi, PELY, dan
            pengaturan). Varian Publik adalah build terpisah dari codebase
            yang sama (<code>VITE_APP_MODE=public</code>) dan hanya berisi
            halaman wiki read-only; tidak ada cara berpindah varian dari
            dalam aplikasi — lihat docs/BUILD_MODES.md.
          </p>

          <p className="text-sm text-[rgb(var(--color-text-muted))]">
            Halaman ini sendiri hanya ada di varian Private.
          </p>
        </Card>
      </div>
    </div>
  );
}
