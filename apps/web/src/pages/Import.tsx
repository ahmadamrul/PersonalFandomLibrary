import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { MEDIA_TYPES, WORK_STATUSES } from "@pfl/shared";
import { Download, Search, Upload } from "lucide-react";
import { Button, Card, EmptyState, PageHeader, Spinner } from "../components/ui";
import {
  confirmArsip,
  confirmMetadata,
  lookupMetadata,
  parseArsipJson,
  previewArsip,
  readFileText,
  type ArsipImportResult,
  type ArsipItem,
  type ArsipPreviewResult,
  type MetadataCandidate,
  type MetadataConfirmResult,
  type MetadataProvider,
} from "../lib/import";

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

const LOOKUP_TYPES = ["manga", "manhwa", "anime", "drama", "film"] as const;

function formatLabel(value: string | null | undefined): string {
  if (!value) return "—";
  return value.replaceAll("_", " ");
}

/* ------------------------------------------------------------------ */
/* Kandidat metadata                                                   */
/* ------------------------------------------------------------------ */

function CandidateCard({
  candidate,
  provider,
}: {
  candidate: MetadataCandidate;
  provider: MetadataProvider;
}) {
  const [mediaType, setMediaType] = useState(
    candidate.mediaType ?? "manga",
  );
  const [status, setStatus] = useState(candidate.status ?? "planned");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MetadataConfirmResult | null>(null);

  const handleUse = async () => {
    setBusy(true);
    setError(null);
    try {
      const created = await confirmMetadata(
        provider,
        candidate.externalId,
        {
          mediaType,
          status,
        },
        candidate.mediaTypeHint,
      );
      setResult(created);
    } catch (err) {
      setError(errorMessage(err, "Gagal membuat karya dari metadata."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="flex flex-col gap-3 sm:flex-row">
      {candidate.coverUrl ? (
        <img
          src={candidate.coverUrl}
          alt={`Cover ${candidate.title}`}
          className="h-36 w-24 shrink-0 rounded object-cover"
        />
      ) : (
        <div className="flex h-36 w-24 shrink-0 items-center justify-center rounded bg-muted text-xl font-bold text-[rgb(var(--color-text-muted))]">
          {candidate.title.charAt(0).toUpperCase()}
        </div>
      )}
      <div className="min-w-0 flex-1">
        <p className="font-medium leading-snug">{candidate.title}</p>
        {candidate.originalTitle && candidate.originalTitle !== candidate.title ? (
          <p className="text-xs text-[rgb(var(--color-text-muted))]">
            {candidate.originalTitle}
          </p>
        ) : null}
        <p className="mt-1 text-xs text-[rgb(var(--color-text-muted))]">
          {formatLabel(candidate.mediaType)}
          {candidate.year ? ` · ${candidate.year}` : ""}
          {candidate.status ? ` · ${formatLabel(candidate.status)}` : ""}
          {candidate.author ? ` · ${candidate.author}` : ""}
          {typeof candidate.score === "number"
            ? ` · skor ${candidate.score}`
            : ""}
        </p>
        {candidate.genres.length > 0 ? (
          <p className="mt-1 text-xs text-[rgb(var(--color-text-muted))]">
            {candidate.genres.join(", ")}
          </p>
        ) : null}
        {candidate.synopsis ? (
          <p className="mt-2 line-clamp-3 text-sm">{candidate.synopsis}</p>
        ) : null}

        {result ? (
          <p
            className="mt-3 rounded-md bg-emerald-100 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300"
            role="status"
          >
            Karya dibuat:{" "}
            <Link
              to={`/library/${result.work.id}`}
              className="font-medium underline"
            >
              {result.work.title}
            </Link>
            {result.coverDownloaded
              ? " · cover berhasil di-download ke storage lokal."
              : result.coverError
                ? ` · cover gagal di-download: ${result.coverError}`
                : " · tanpa cover."}
          </p>
        ) : (
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium">Tipe</span>
              <select
                aria-label={`Tipe untuk ${candidate.title}`}
                value={mediaType}
                onChange={(event) => setMediaType(event.target.value)}
                className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-accent"
              >
                {MEDIA_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {formatLabel(type)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium">Status</span>
              <select
                aria-label={`Status untuk ${candidate.title}`}
                value={status}
                onChange={(event) => setStatus(event.target.value)}
                className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-2 py-1.5 text-sm outline-none focus:ring-2 focus:ring-accent"
              >
                {WORK_STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {formatLabel(value)}
                  </option>
                ))}
              </select>
            </label>
            <Button onClick={handleUse} disabled={busy}>
              {busy ? "Membuat…" : "Pakai ini"}
            </Button>
          </div>
        )}
        {error && (
          <p className="mt-2 text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Halaman Import (privat saja)                                        */
/* ------------------------------------------------------------------ */

export default function Import() {
  /* --- Import dari Arsip --- */
  const [inputMode, setInputMode] = useState<"file" | "paste">("file");
  const [pasteText, setPasteText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [items, setItems] = useState<ArsipItem[] | null>(null);
  const [preview, setPreview] = useState<ArsipPreviewResult | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [downloadCovers, setDownloadCovers] = useState(true);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<ArsipImportResult | null>(
    null,
  );
  const fileInputRef = useRef<HTMLInputElement>(null);

  /* --- Cari metadata otomatis --- */
  const [query, setQuery] = useState("");
  const [provider, setProvider] = useState<MetadataProvider>("jikan");
  const [lookupType, setLookupType] = useState<string>("manga");
  const [candidates, setCandidates] = useState<MetadataCandidate[] | null>(
    null,
  );
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupDone, setLookupDone] = useState(false);

  const runPreview = async (parsedItems: ArsipItem[]) => {
    setPreviewBusy(true);
    setPreviewError(null);
    setImportResult(null);
    setImportError(null);
    try {
      const result = await previewArsip(parsedItems);
      setItems(parsedItems);
      setPreview(result);
      // Default centang: bukan duplikat dan tanpa error.
      setSelected(
        new Set(
          result.items
            .filter((item) => !item.duplicate && item.errors.length === 0)
            .map((item) => item.index),
        ),
      );
    } catch (err) {
      setPreviewError(errorMessage(err, "Pratinjau gagal."));
    } finally {
      setPreviewBusy(false);
    }
  };

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setFileName(file.name);
    setPreviewError(null);
    try {
      const text = await readFileText(file);
      await runPreview(parseArsipJson(text));
    } catch (err) {
      setPreviewError(errorMessage(err, "Gagal membaca file."));
    }
  };

  const handlePastePreview = async () => {
    try {
      await runPreview(parseArsipJson(pasteText));
    } catch (err) {
      setPreviewError(errorMessage(err, "JSON tidak valid."));
    }
  };

  const toggleSelected = (index: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const handleImportSelected = async () => {
    if (!items || !preview) return;
    const chosen = preview.items
      .filter((item) => selected.has(item.index))
      .map((item) => items[item.index])
      .filter((item): item is ArsipItem => item !== undefined);
    if (chosen.length === 0) return;
    setImportBusy(true);
    setImportError(null);
    setImportResult(null);
    try {
      const result = await confirmArsip(chosen, {
        downloadCovers,
        skipDuplicates,
      });
      setImportResult(result);
    } catch (err) {
      setImportError(errorMessage(err, "Import gagal."));
    } finally {
      setImportBusy(false);
    }
  };

  const handleLookup = async () => {
    const q = query.trim();
    if (!q) {
      setLookupError("Masukkan judul dulu.");
      return;
    }
    setLookupBusy(true);
    setLookupError(null);
    setCandidates(null);
    setLookupDone(false);
    try {
      const result = await lookupMetadata(provider, q, lookupType);
      setCandidates(result.results);
      setLookupDone(true);
    } catch (err) {
      setLookupError(errorMessage(err, "Pencarian metadata gagal."));
    } finally {
      setLookupBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Import"
        description="Import karya dari Arsip Buku Gua, atau cari metadata otomatis dari Jikan / TMDB."
      />

      <div className="flex flex-col gap-6">
        {/* ---------------- Import dari Arsip ---------------- */}
        <Card>
          <h2 className="mb-1 flex items-center gap-2 text-base font-semibold">
            <Upload className="h-4 w-4" /> Import dari Arsip Buku Gua
          </h2>
          <p className="mb-4 text-sm text-[rgb(var(--color-text-muted))]">
            Upload file JSON Arsip, atau paste isinya. Pratinjau dulu sebelum
            diimpor — duplikat terdeteksi dan tidak dicentang otomatis.
          </p>

          <div className="mb-3 flex gap-2" role="tablist" aria-label="Sumber data Arsip">
            <Button
              variant={inputMode === "file" ? "primary" : "ghost"}
              onClick={() => setInputMode("file")}
            >
              File JSON
            </Button>
            <Button
              variant={inputMode === "paste" ? "primary" : "ghost"}
              onClick={() => setInputMode("paste")}
            >
              Paste JSON
            </Button>
          </div>

          {inputMode === "file" ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="ghost"
                onClick={() => fileInputRef.current?.click()}
                disabled={previewBusy}
              >
                <Upload className="h-4 w-4" />
                Pilih file JSON Arsip
              </Button>
              {fileName ? (
                <span className="text-sm text-[rgb(var(--color-text-muted))]">
                  {fileName}
                </span>
              ) : null}
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                aria-label="Pilih file JSON Arsip"
                onChange={handleFileChange}
              />
            </div>
          ) : (
            <div>
              <label className="mb-2 block text-sm font-medium" htmlFor="arsip-json">
                Paste JSON Arsip
              </label>
              <textarea
                id="arsip-json"
                value={pasteText}
                onChange={(event) => setPasteText(event.target.value)}
                rows={8}
                placeholder='[{"title": "Solo Leveling", "type": "Manhwa", "status": "Selesai"}]'
                className="w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 font-mono text-sm outline-none focus:ring-2 focus:ring-accent"
              />
              <Button
                className="mt-2"
                onClick={handlePastePreview}
                disabled={previewBusy || pasteText.trim().length === 0}
              >
                {previewBusy ? "Memuat pratinjau…" : "Pratinjau"}
              </Button>
            </div>
          )}

          {previewBusy && (
            <div className="mt-4 flex items-center gap-2 text-sm">
              <Spinner className="h-5 w-5" /> Memuat pratinjau…
            </div>
          )}
          {previewError && (
            <p className="mt-3 text-sm text-red-600" role="alert">
              {previewError}
            </p>
          )}

          {preview && (
            <div className="mt-4">
              <p className="mb-2 text-sm" role="status">
                Pratinjau: {preview.items.length} item
                {preview.duplicates > 0
                  ? ` · ${preview.duplicates} duplikat`
                  : ""}
                {preview.errors > 0 ? ` · ${preview.errors} error` : ""}.
              </p>
              {preview.items.length === 0 ? (
                <EmptyState
                  title="Tidak ada item di pratinjau"
                  description="File/JSON tidak berisi item yang bisa diimpor."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-[rgb(var(--color-border))]">
                        <th className="py-2 pr-2" aria-label="Pilih" />
                        <th className="py-2 pr-2">Judul</th>
                        <th className="py-2 pr-2">Tipe</th>
                        <th className="py-2 pr-2">Status</th>
                        <th className="py-2 pr-2">Chapter</th>
                        <th className="py-2 pr-2">Cover</th>
                        <th className="py-2 pr-2">Duplikat</th>
                        <th className="py-2">Error</th>
                      </tr>
                    </thead>
                    <tbody>
                      {preview.items.map((item) => (
                        <tr
                          key={item.index}
                          className="border-b border-[rgb(var(--color-border))]"
                        >
                          <td className="py-2 pr-2">
                            <input
                              type="checkbox"
                              aria-label={`Pilih ${item.title}`}
                              checked={selected.has(item.index)}
                              onChange={() => toggleSelected(item.index)}
                              className="h-4 w-4 accent-indigo-600"
                            />
                          </td>
                          <td className="py-2 pr-2 font-medium">{item.title}</td>
                          <td className="py-2 pr-2 capitalize">
                            {formatLabel(item.mediaType)}
                          </td>
                          <td className="py-2 pr-2 capitalize">
                            {formatLabel(item.status)}
                          </td>
                          <td className="py-2 pr-2">
                            {item.currentChapter ?? "—"}
                          </td>
                          <td className="py-2 pr-2">
                            {item.hasCover ? "Ya" : "Tidak"}
                          </td>
                          <td className="py-2 pr-2">
                            {item.duplicate ? (
                              item.existingWorkId ? (
                                <Link
                                  to={`/library/${item.existingWorkId}`}
                                  className="text-accent underline"
                                >
                                  Ya — lihat karya
                                </Link>
                              ) : (
                                "Ya"
                              )
                            ) : (
                              "Tidak"
                            )}
                          </td>
                          <td className="py-2 text-red-600">
                            {item.errors.length > 0
                              ? item.errors.join("; ")
                              : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center gap-4">
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={downloadCovers}
                    onChange={(event) => setDownloadCovers(event.target.checked)}
                    className="h-4 w-4 accent-indigo-600"
                  />
                  Download cover ke storage lokal
                </label>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={skipDuplicates}
                    onChange={(event) => setSkipDuplicates(event.target.checked)}
                    className="h-4 w-4 accent-indigo-600"
                  />
                  Lewati duplikat
                </label>
                <Button
                  onClick={handleImportSelected}
                  disabled={importBusy || selected.size === 0}
                >
                  <Download className="h-4 w-4" />
                  {importBusy
                    ? "Mengimpor…"
                    : `Import yang dipilih (${selected.size})`}
                </Button>
              </div>

              {importError && (
                <p className="mt-3 text-sm text-red-600" role="alert">
                  {importError}
                </p>
              )}
              {importResult && (
                <div className="mt-3" role="status">
                  <p className="rounded-md bg-emerald-100 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
                    Import selesai: {importResult.imported} berhasil
                    {importResult.skipped.length > 0
                      ? `, ${importResult.skipped.length} dilewati`
                      : ""}
                    {importResult.failed.length > 0
                      ? `, ${importResult.failed.length} gagal`
                      : ""}
                    {` · cover ter-download: ${importResult.coverDownloaded}.`}{" "}
                    <Link to="/library" className="font-medium underline">
                      Lihat di Library
                    </Link>
                  </p>
                  {importResult.skipped.length > 0 && (
                    <ul className="mt-2 list-disc pl-5 text-sm">
                      {importResult.skipped.map((entry) => (
                        <li key={`skip-${entry.title}`}>
                          Dilewati: {entry.title} — {entry.reason}
                        </li>
                      ))}
                    </ul>
                  )}
                  {importResult.failed.length > 0 && (
                    <ul className="mt-2 list-disc pl-5 text-sm text-red-600">
                      {importResult.failed.map((entry) => (
                        <li key={`fail-${entry.title}`}>
                          Gagal: {entry.title} — {entry.error}
                        </li>
                      ))}
                    </ul>
                  )}
                  {importResult.coverFailed.length > 0 && (
                    <ul className="mt-2 list-disc pl-5 text-sm text-red-600">
                      {importResult.coverFailed.map((entry) => (
                        <li key={`cover-${entry.title}`}>
                          Cover gagal: {entry.title} — {entry.error}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </Card>

        {/* ---------------- Cari metadata otomatis ---------------- */}
        <Card>
          <h2 className="mb-1 flex items-center gap-2 text-base font-semibold">
            <Search className="h-4 w-4" /> Cari metadata otomatis
          </h2>
          <p className="mb-4 text-sm text-[rgb(var(--color-text-muted))]">
            Jikan: gratis, tanpa key, manga/manhwa/anime. TMDB: butuh
            TMDB_API_KEY di server; bila belum diatur akan error 503.
          </p>

          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm">
              <span className="font-medium">Judul</span>
              <input
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void handleLookup();
                }}
                placeholder="Contoh: Solo Leveling"
                aria-label="Judul untuk pencarian metadata"
                className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Provider</span>
              <select
                aria-label="Provider metadata"
                value={provider}
                onChange={(event) =>
                  setProvider(event.target.value as MetadataProvider)
                }
                className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
              >
                <option value="jikan">Jikan</option>
                <option value="tmdb">TMDB</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Tipe</span>
              <select
                aria-label="Tipe metadata"
                value={lookupType}
                onChange={(event) => setLookupType(event.target.value)}
                className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
              >
                {LOOKUP_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {formatLabel(type)}
                  </option>
                ))}
              </select>
            </label>
            <Button onClick={handleLookup} disabled={lookupBusy}>
              <Search className="h-4 w-4" />
              {lookupBusy ? "Mencari…" : "Cari"}
            </Button>
          </div>

          {lookupBusy && (
            <div className="mt-4 flex items-center gap-2 text-sm">
              <Spinner className="h-5 w-5" /> Mencari metadata…
            </div>
          )}
          {lookupError && (
            <p className="mt-3 text-sm text-red-600" role="alert">
              {lookupError}
            </p>
          )}
          {lookupDone && !lookupError && candidates !== null && (
            <div className="mt-4">
              {candidates.length === 0 ? (
                <EmptyState
                  title="Tidak ditemukan"
                  description="Tidak ada kandidat metadata yang cocok dengan judul itu. Coba judul lain atau provider lain."
                />
              ) : (
                <div className="flex flex-col gap-3">
                  <p className="text-sm" role="status">
                    Ditemukan {candidates.length} kandidat:
                  </p>
                  {candidates.map((candidate) => (
                    <CandidateCard
                      key={`${candidate.externalId}`}
                      candidate={candidate}
                      provider={provider}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
