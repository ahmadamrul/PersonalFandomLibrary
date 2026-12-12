import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BellRing, Check, RefreshCw, Trash2, X } from 'lucide-react';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import { CoverImage } from '../components/CoverImage';
import { resolveCoverSrc } from '../lib/covers';
import {
  addWatchlist,
  applyProposals,
  checkUpdates,
  createFromLink,
  deleteWatchlist,
  listProposals,
  listWatchlist,
  notifyUpdatesChanged,
  parseSourceUrl,
  rejectProposals,
  resolveLink,
  UPDATE_SOURCES,
  type CheckResult,
  type ResolveResult,
  type UpdateProposal,
  type UpdateProposalField,
  type UpdateSource,
  type WatchlistItem,
} from '../lib/updates';
import { getWork, listWorks, type Work } from '../lib/works';
import { addWorkReference, linkHealthLabel, type LinkHealth } from '../lib/references';
import { formatLabel, formatWorkStatusLabel } from '../lib/labels';

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

const FIELD_LABELS: Record<UpdateProposalField, string> = {
  latest_chapter: 'Chapter terbaru',
  latest_episode: 'Episode terbaru',
  status: 'Status',
  total_chapter: 'Total chapter',
  total_episode: 'Total episode',
  cover: 'Cover baru',
};

const SOURCE_LABELS: Record<string, string> = {
  mangadex: 'MangaDex',
  jikan: 'Jikan',
  anilist: 'AniList',
  shinigami: 'Shinigami',
  komiku: 'Komiku',
};

function formatValue(value: string | null | undefined): string {
  return formatLabel(value);
}

/** Nilai proposal: field status diterjemahkan (completed -> Selesai),
 *  field lain Title Case/apa adanya. */
function formatProposalValue(
  field: string,
  value: string | null | undefined,
): string {
  return field === 'status' ? formatWorkStatusLabel(value) : formatValue(value);
}

function formatDate(value: string | number): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

/* ------------------------------------------------------------------ */
/* Kartu diff satu proposal                                            */
/* ------------------------------------------------------------------ */

function ProposalCard({
  proposal,
  checked,
  onToggle,
}: {
  proposal: UpdateProposal;
  checked: boolean;
  onToggle: (id: string) => void;
}) {
  const fieldLabel = FIELD_LABELS[proposal.field] ?? proposal.field;
  const oldCoverSrc = proposal.field === 'cover' ? resolveCoverSrc(proposal.oldValue) : null;

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start gap-2">
        <input
          type="checkbox"
          aria-label={`Pilih proposal ${proposal.workTitle} ${fieldLabel}`}
          checked={checked}
          onChange={() => onToggle(proposal.id)}
          className="mt-1 h-4 w-4 shrink-0 accent-indigo-600"
        />
        <div className="min-w-0 flex-1">
          <p className="font-medium leading-snug">
            <Link to={`/library/${proposal.workId}`} className="hover:underline">
              {proposal.workTitle}
            </Link>
          </p>
          <p className="mt-0.5 text-xs text-[rgb(var(--color-text-muted))]">
            {fieldLabel} · {SOURCE_LABELS[proposal.source] ?? proposal.source}
            {proposal.sourceUrl ? (
              <>
                {' · '}
                <a
                  href={proposal.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-accent underline"
                >
                  Lihat di sumber
                </a>
              </>
            ) : null}
            {` · ${formatDate(proposal.detectedAt)}`}
          </p>
        </div>
        {proposal.isEnding ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
            <BellRing className="h-3.5 w-3.5" />
            Ending terdeteksi
          </span>
        ) : null}
        <Badge>{fieldLabel}</Badge>
      </div>

      {proposal.field === 'cover' ? (
        <div className="grid grid-cols-2 gap-3">
          <figure>
            <figcaption className="mb-1 text-xs font-medium text-[rgb(var(--color-text-muted))]">
              Cover lama
            </figcaption>
            <CoverImage
              src={oldCoverSrc}
              alt={`Cover lama ${proposal.workTitle}`}
              title={proposal.workTitle}
              className="h-36 w-24 rounded object-cover"
              placeholderClassName="flex h-36 w-24 items-center justify-center rounded bg-muted text-xl font-bold text-[rgb(var(--color-text-muted))]"
              fallback={proposal.workTitle.charAt(0).toUpperCase()}
            />
          </figure>
          <figure>
            <figcaption className="mb-1 text-xs font-medium text-[rgb(var(--color-text-muted))]">
              Cover baru
            </figcaption>
            <CoverImage
              src={proposal.newValue}
              alt={`Cover baru ${proposal.workTitle}`}
              title={proposal.workTitle}
              className="h-36 w-24 rounded object-cover"
              placeholderClassName="flex h-36 w-24 items-center justify-center rounded bg-muted text-xl font-bold text-[rgb(var(--color-text-muted))]"
              fallback={proposal.workTitle.charAt(0).toUpperCase()}
            />
          </figure>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-md bg-muted px-3 py-2">
            <p className="text-xs font-medium text-[rgb(var(--color-text-muted))]">Lama</p>
            <p className="mt-0.5 break-words font-medium">{formatProposalValue(proposal.field, proposal.oldValue)}</p>
          </div>
          <div className="rounded-md bg-emerald-100 px-3 py-2 dark:bg-emerald-900/50">
            <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">Baru</p>
            <p className="mt-0.5 break-words font-medium text-emerald-800 dark:text-emerald-200">
              {formatProposalValue(proposal.field, proposal.newValue)}
            </p>
          </div>
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Halaman Pembaruan (privat saja)                                     */
/* ------------------------------------------------------------------ */

/**
 * Isi Pembaruan. Sejak v1.8.0 dirender sebagai tab Pembaruan di
 * Pengaturan (`embedded` — tanpa PageHeader sendiri, judul tab
 * yang jadi kepala). Route lama /updates redirect ke
 * /settings?tab=pembaruan (query ?work= ikut terbawa).
 */
export default function Updates({ embedded = false }: { embedded?: boolean }) {
  // Datang dari tombol "Pantau" di halaman karya (?work=<id>): karya
  // langsung terpilih di form tambah pantauan.
  const [searchParams] = useSearchParams();
  const [proposals, setProposals] = useState<UpdateProposal[] | null>(null);
  const [history, setHistory] = useState<UpdateProposal[]>([]);
  const [watchlist, setWatchlist] = useState<WatchlistItem[] | null>(null);
  // Mode Edit (v1.7.8): hapus pantauan hanya setelah klik Edit.
  const [editMode, setEditMode] = useState(false);
  const [works, setWorks] = useState<Work[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selected, setSelected] = useState<Set<string>>(new Set());

  const [checkBusy, setCheckBusy] = useState(false);
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);

  const [actionBusy, setActionBusy] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  /* --- Form tambah watchlist --- */
  const [formWorkId, setFormWorkId] = useState(() => searchParams.get('work') ?? '');
  const [formSource, setFormSource] = useState<UpdateSource>('mangadex');
  const [formExternalId, setFormExternalId] = useState('');
  const [formSourceUrl, setFormSourceUrl] = useState('');
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formDone, setFormDone] = useState<string | null>(null);
  const [deleteBusyId, setDeleteBusyId] = useState<string | null>(null);
  // Form link-only (v1.7.6): field manual (Karya/Sumber/External ID)
  // disembunyikan di balik toggle "isi manual" — jalur utama cukup
  // tempel link, sisanya dikenali otomatis.
  const [manualOpen, setManualOpen] = useState(false);
  const [arsipLinksBusy, setArsipLinksBusy] = useState(false);
  const [arsipLinksDone, setArsipLinksDone] = useState<string | null>(null);

  /* --- Kenali link (flow link-saja) --- */
  const [resolveResult, setResolveResult] = useState<ResolveResult | null>(null);
  // Peringatan resolve parsial: fetch metadata sumber gagal, tapi
  // link tetap mengenali sebuah karya — ditampilkan sebagai
  // peringatan (bukan error merah), karya tetap terpilih.
  const [resolveWarning, setResolveWarning] = useState<string | null>(null);
  const [resolveBusy, setResolveBusy] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  // URL terakhir yang sudah di-resolve — auto-resolve hanya jalan kalau
  // URL berubah dari ini (atau lewat tombol "Kenali link").
  const lastResolvedUrlRef = useRef<string | null>(null);
  // Nilai URL terkini (untuk mengabaikan hasil resolve yang basi).
  const sourceUrlRef = useRef('');
  // Debounce auto-resolve (v1.7.6): resolve jalan ~500 ms setelah
  // link berhenti berubah, tanpa perlu klik tombol.
  const resolveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleResolve = useCallback(async (rawUrl: string, force = false) => {
    const trimmed = rawUrl.trim();
    if (!trimmed) {
      setFormError('Tempel link judul dulu.');
      return;
    }
    if (!force && trimmed === lastResolvedUrlRef.current) return;
    setResolveBusy(true);
    setFormError(null);
    setFormDone(null);
    try {
      const result = await resolveLink(trimmed);
      // Abaikan hasil basi kalau user sudah ganti link selagi resolve jalan.
      if (sourceUrlRef.current.trim() !== trimmed) return;
      lastResolvedUrlRef.current = trimmed;
      setResolveResult(result);
      // Resolve parsial (snapshot gagal, karya dikenali): karya tetap
      // terpilih, kegagalan fetch jadi peringatan, bukan error.
      setResolveWarning(result.snapshotError ?? null);
      setFormSource(result.source);
      setFormExternalId(result.externalId);
      // Karya yang cocok langsung terpilih; user tetap bisa ganti manual.
      if (result.match) setFormWorkId(result.match.workId);
    } catch (err) {
      if (sourceUrlRef.current.trim() !== trimmed) return;
      lastResolvedUrlRef.current = null;
      setResolveResult(null);
      setResolveWarning(null);
      // Pesan error API apa adanya; form kembali ke mode manual.
      setFormError(errorMessage(err, 'Link tidak bisa dikenali.'));
    } finally {
      setResolveBusy(false);
    }
  }, []);

  const handleSourceUrlChange = (value: string) => {
    setFormSourceUrl(value);
    sourceUrlRef.current = value;
    setArsipLinksDone(null);
    const parsed = parseSourceUrl(value);
    if (parsed) {
      setFormSource(parsed.source);
      setFormExternalId(parsed.externalId);
    }
    // Link berubah dari yang sudah di-resolve → hasil lama tidak berlaku.
    if (value.trim() !== lastResolvedUrlRef.current) {
      setResolveResult(null);
      setResolveWarning(null);
    }
    // Auto-resolve dengan debounce saat link yang ditempel dikenali
    // (sekali per URL; tombol "Kenali link" tetap ada sebagai fallback).
    if (resolveTimerRef.current !== null) {
      clearTimeout(resolveTimerRef.current);
      resolveTimerRef.current = null;
    }
    if (parsed) {
      resolveTimerRef.current = setTimeout(() => {
        void handleResolve(value);
      }, 500);
    }
  };

  // Tambah link baca Arsip ke karya yang cocok (v1.7.6). Idempoten
  // per URL di server — link yang sudah ada tidak diduplikat, link
  // user tidak pernah ditimpa/dihapus.
  const handleAddArsipLinks = async () => {
    if (!resolveResult?.match || !resolveResult.arsipLinks) return;
    setArsipLinksBusy(true);
    setFormError(null);
    try {
      for (const link of resolveResult.arsipLinks) {
        await addWorkReference(resolveResult.match.workId, {
          label: link.label,
          url: link.url,
        });
      }
      setArsipLinksDone(
        `${resolveResult.arsipLinks.length} link Arsip ditambahkan ke "${resolveResult.match.title}".`,
      );
    } catch (err) {
      setFormError(errorMessage(err, 'Gagal menambahkan link Arsip.'));
    } finally {
      setArsipLinksBusy(false);
    }
  };

  // Buat karya baru dari link — hanya lewat tombol, tidak pernah otomatis.
  const handleCreateFromLink = async () => {
    if (!resolveResult) return;
    setCreateBusy(true);
    setFormError(null);
    setFormDone(null);
    try {
      const { work } = await createFromLink(formSourceUrl.trim(), resolveResult.mediaType);
      setWorks((prev) => (prev.some((item) => item.id === work.id) ? prev : [...prev, work]));
      setFormWorkId(work.id);
      setFormDone(`Karya baru "${work.title}" dibuat dan ditambahkan ke pantauan.`);
      setResolveResult(null);
      setResolveWarning(null);
      lastResolvedUrlRef.current = null;
      setFormSourceUrl('');
      sourceUrlRef.current = '';
      setFormExternalId('');
      await refreshWatchlist();
    } catch (err) {
      setFormError(errorMessage(err, 'Gagal membuat karya dari link.'));
    } finally {
      setCreateBusy(false);
    }
  };

  // Link yang ditempel di kolom URL sumber langsung dikenali — sumber
  // dan External ID terisi otomatis (lihat onChange di bawah).
  const detectedSource = parseSourceUrl(formSourceUrl);

  const refreshProposals = useCallback(async () => {
    const [pending, all] = await Promise.all([listProposals('pending'), listProposals('all')]);
    setProposals(pending.items);
    setHistory(all.items.filter((item) => item.status !== 'pending'));
  }, []);

  const refreshWatchlist = useCallback(async () => {
    const result = await listWatchlist();
    setWatchlist(result.items);
  }, []);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [worksPage] = await Promise.all([
        listWorks({ limit: 100, sort: 'title' }),
        refreshProposals(),
        refreshWatchlist(),
      ]);
      setWorks(worksPage.items);
    } catch (err) {
      setLoadError(errorMessage(err, 'Gagal memuat data pembaruan.'));
    } finally {
      setLoading(false);
    }
  }, [refreshProposals, refreshWatchlist]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  // Dropdown karya hanya memuat 100 pertama — kalau karya dari ?work=
  // tidak ada di daftar, ambil satu karya itu supaya tetap terpilih
  // dengan judul yang benar.
  useEffect(() => {
    if (!formWorkId || works.some((work) => work.id === formWorkId)) return;
    let cancelled = false;
    void getWork(formWorkId)
      .then((work) => {
        if (!cancelled) setWorks((prev) => [...prev, work]);
      })
      .catch(() => {
        // ID tidak valid — biarkan form menampilkan placeholder;
        // API akan menolak saat tambah pantauan.
      });
    return () => {
      cancelled = true;
    };
  }, [formWorkId, works]);

  const toggleSelected = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCheck = async () => {
    setCheckBusy(true);
    setCheckError(null);
    setCheckResult(null);
    try {
      const result = await checkUpdates();
      setCheckResult(result);
      await refreshProposals();
      notifyUpdatesChanged();
    } catch (err) {
      setCheckError(errorMessage(err, 'Cek update gagal.'));
    } finally {
      setCheckBusy(false);
    }
  };

  const handleApply = async () => {
    const ids = [...selected];
    if (ids.length === 0) return;
    setActionBusy(true);
    setActionError(null);
    setActionMessage(null);
    try {
      const result = await applyProposals(ids);
      const applied = result.results.filter((item) => item.applied);
      const failed = result.results.filter((item) => !item.applied);
      setActionMessage(
        `${applied.length} proposal diterapkan` +
          (failed.length > 0 ? `, ${failed.length} gagal.` : '.'),
      );
      if (failed.length > 0) {
        setActionError(
          failed.map((item) => item.error ?? `Proposal ${item.id} gagal diterapkan.`).join(' '),
        );
      }
      setSelected(new Set());
      await refreshProposals();
      notifyUpdatesChanged();
    } catch (err) {
      setActionError(errorMessage(err, 'Gagal menerapkan proposal.'));
    } finally {
      setActionBusy(false);
    }
  };

  const handleReject = async () => {
    const ids = [...selected];
    if (ids.length === 0) return;
    setActionBusy(true);
    setActionError(null);
    setActionMessage(null);
    try {
      const result = await rejectProposals(ids);
      const rejected = result.results.filter((item) => item.rejected);
      setActionMessage(`${rejected.length} proposal ditolak.`);
      setSelected(new Set());
      await refreshProposals();
      notifyUpdatesChanged();
    } catch (err) {
      setActionError(errorMessage(err, 'Gagal menolak proposal.'));
    } finally {
      setActionBusy(false);
    }
  };

  const handleAddWatchlist = async () => {
    if (!formWorkId) {
      setFormError('Pilih karya dulu.');
      return;
    }
    const externalId = formExternalId.trim();
    if (!externalId) {
      setFormError('Isi external ID dulu.');
      return;
    }
    setFormBusy(true);
    setFormError(null);
    setFormDone(null);
    try {
      await addWatchlist({
        workId: formWorkId,
        source: formSource,
        externalId,
        sourceUrl: formSourceUrl.trim() || undefined,
      });
      setFormDone('Karya ditambahkan ke pantauan.');
      setFormExternalId('');
      setFormSourceUrl('');
      sourceUrlRef.current = '';
      setResolveResult(null);
      lastResolvedUrlRef.current = null;
      await refreshWatchlist();
    } catch (err) {
      setFormError(errorMessage(err, 'Gagal menambahkan pantauan.'));
    } finally {
      setFormBusy(false);
    }
  };

  const handleDeleteWatchlist = async (item: WatchlistItem) => {
    setDeleteBusyId(item.id);
    try {
      await deleteWatchlist(item.id);
      await refreshWatchlist();
    } catch (err) {
      setLoadError(errorMessage(err, 'Gagal menghapus pantauan.'));
    } finally {
      setDeleteBusyId(null);
    }
  };

  const appliedHistory = history.filter((item) => item.status === 'applied');
  const rejectedHistory = history.filter((item) => item.status === 'rejected');

  // Karya terpilih saat ini (dari ?work= atau hasil resolve) untuk
  // ditampilkan read-only di form link-only.
  const selectedWorkTitle =
    works.find((work) => work.id === formWorkId)?.title ??
    (resolveResult?.match?.workId === formWorkId ? resolveResult.match.title : null);

  // Ringkasan snapshot hasil resolve (status / chapter terbaru kalau ada).
  const resolveSummary = resolveResult
    ? [
        resolveResult.status ? `Status: ${formatWorkStatusLabel(resolveResult.status)}` : null,
        resolveResult.latestChapter != null
          ? `Chapter terbaru: ${resolveResult.latestChapter}`
          : null,
        resolveResult.latestEpisode != null
          ? `Episode terbaru: ${resolveResult.latestEpisode}`
          : null,
        resolveResult.totalChapter != null ? `Total chapter: ${resolveResult.totalChapter}` : null,
        resolveResult.totalEpisode != null ? `Total episode: ${resolveResult.totalEpisode}` : null,
      ]
        .filter((part): part is string => Boolean(part))
        .join(' · ')
    : '';

  return (
    <div>
      {embedded ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-[rgb(var(--color-text-muted))]">
            Cek update dari MangaDex / Jikan / AniList / Shinigami / Komiku, lalu setujui satu-satu
            sebelum diterapkan.
          </p>
          <Button onClick={handleCheck} disabled={checkBusy || loading}>
            <RefreshCw className="h-4 w-4" />
            {checkBusy ? 'Mengecek…' : 'Cek update'}
          </Button>
        </div>
      ) : (
        <PageHeader
          title="Pembaruan"
          description="Cek update dari MangaDex / Jikan / AniList / Shinigami / Komiku, lalu setujui satu-satu sebelum diterapkan."
          actions={
            <Button onClick={handleCheck} disabled={checkBusy || loading}>
              <RefreshCw className="h-4 w-4" />
              {checkBusy ? 'Mengecek…' : 'Cek update'}
            </Button>
          }
        />
      )}
      <p className="mb-6 text-sm text-[rgb(var(--color-text-muted))]">
        Tidak ada yang berubah otomatis — semua proposal harus kamu setujui dulu.
      </p>

      {checkError && (
        <p className="mb-4 text-sm text-red-600" role="alert">
          {checkError}
        </p>
      )}
      {checkResult && (
        <div
          className="mb-6 rounded-md bg-emerald-100 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300"
          role="status"
        >
          <p>
            Dicek {checkResult.checked} karya · {checkResult.proposalsCreated} proposal baru.
          </p>
          {checkResult.failures.length > 0 && (
            <ul className="mt-1 list-disc pl-5">
              {checkResult.failures.map((failure) => (
                <li key={`${failure.workId}-${failure.source}`}>
                  Gagal: {failure.workTitle} ({SOURCE_LABELS[failure.source] ?? failure.source}) —{' '}
                  {failure.error}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-sm">
          <Spinner className="h-5 w-5" /> Memuat pembaruan…
        </div>
      ) : loadError ? (
        <p className="text-sm text-red-600" role="alert">
          {loadError}
        </p>
      ) : (
        <div className="flex flex-col gap-6">
          {/* ---------------- Proposal pending ---------------- */}
          <Card>
            <h2 className="mb-1 text-base font-semibold">Proposal menunggu persetujuan</h2>
            <p className="mb-4 text-sm text-[rgb(var(--color-text-muted))]">
              Bandingkan data lama dan baru, centang yang mau diterapkan atau ditolak.
            </p>

            {proposals === null || proposals.length === 0 ? (
              <EmptyState
                title="Tidak ada proposal pending"
                description="Semua karya di watchlist sudah up to date, atau belum pernah dicek. Klik “Cek update” untuk memeriksa sekarang."
              />
            ) : (
              <>
                <div className="flex flex-col gap-3">
                  {proposals.map((proposal) => (
                    <ProposalCard
                      key={proposal.id}
                      proposal={proposal}
                      checked={selected.has(proposal.id)}
                      onToggle={toggleSelected}
                    />
                  ))}
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button onClick={handleApply} disabled={actionBusy || selected.size === 0}>
                    <Check className="h-4 w-4" />
                    {actionBusy ? 'Memproses…' : `Terapkan yang dicentang (${selected.size})`}
                  </Button>
                  <Button
                    variant="danger"
                    onClick={handleReject}
                    disabled={actionBusy || selected.size === 0}
                  >
                    <X className="h-4 w-4" />
                    {`Tolak yang dicentang (${selected.size})`}
                  </Button>
                </div>
              </>
            )}
            {actionMessage && (
              <p className="mt-3 text-sm text-emerald-700 dark:text-emerald-300" role="status">
                {actionMessage}
              </p>
            )}
            {actionError && (
              <p className="mt-3 text-sm text-red-600" role="alert">
                {actionError}
              </p>
            )}
          </Card>

          {/* ---------------- Watchlist ---------------- */}
          <Card>
            <div className="mb-1 flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold">Daftar pantauan (watchlist)</h2>
              <Button variant="ghost" onClick={() => setEditMode((prev) => !prev)}>
                {editMode ? 'Selesai' : 'Edit'}
              </Button>
            </div>
            <p className="mb-4 text-sm text-[rgb(var(--color-text-muted))]">
              Cukup tempel link judul — sumber, External ID, karya yang cocok, dan chapter terbaru
              dikenali otomatis. Kalau belum ada karya yang cocok, kamu bisa buat karya baru dari
              link itu. Link yang tidak dikenali tetap bisa ditambahkan lewat “isi manual” di bawah.
            </p>

            <div className="flex flex-wrap items-end gap-2">
              <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm">
                <span className="font-medium">Tempel link judul</span>
                <input
                  type="url"
                  value={formSourceUrl}
                  onChange={(event) => handleSourceUrlChange(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      void handleResolve(formSourceUrl, true);
                    }
                  }}
                  placeholder="https://…"
                  aria-label="Tempel link judul"
                  className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
                />
                {resolveResult === null && detectedSource && (
                  <span className="text-xs text-emerald-700 dark:text-emerald-300">
                    Terdeteksi: {SOURCE_LABELS[detectedSource.source]} — ID{' '}
                    {detectedSource.externalId}
                    {resolveBusy ? ' · mengenali…' : ''}
                  </span>
                )}
              </label>
              <Button
                onClick={() => void handleResolve(formSourceUrl, true)}
                disabled={resolveBusy || !formSourceUrl.trim()}
              >
                {resolveBusy ? 'Mengenali…' : 'Kenali link'}
              </Button>
              <Button onClick={handleAddWatchlist} disabled={formBusy}>
                {formBusy ? 'Menambahkan…' : 'Tambah pantauan'}
              </Button>
            </div>

            {selectedWorkTitle !== null && (
              <p className="mt-2 text-sm" role="status">
                Karya terpilih: <span className="font-medium">{selectedWorkTitle}</span>
              </p>
            )}

            <button
              type="button"
              onClick={() => setManualOpen((open) => !open)}
              className="mt-3 text-sm font-medium text-accent hover:underline"
              aria-expanded={manualOpen}
            >
              {manualOpen ? 'Sembunyikan isi manual' : 'isi manual'}
            </button>
            {manualOpen && (
              <div className="mt-2">
                <p className="mb-2 text-xs text-[rgb(var(--color-text-muted))]">
                  External ID: MangaDex — UUID di URL manga; Jikan — angka ID MAL di URL; AniList —
                  angka ID di URL; Shinigami — UUID di URL series; Komiku — slug di URL manga.
                </p>
                <div className="flex flex-wrap items-end gap-2">
                  <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm">
                    <span className="font-medium">Karya</span>
                    <select
                      aria-label="Karya yang dipantau"
                      value={formWorkId}
                      onChange={(event) => setFormWorkId(event.target.value)}
                      className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
                    >
                      <option value="">— Pilih karya —</option>
                      {works.map((work) => (
                        <option key={work.id} value={work.id}>
                          {work.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-sm">
                    <span className="font-medium">Sumber</span>
                    <select
                      aria-label="Sumber pantauan"
                      value={formSource}
                      onChange={(event) => setFormSource(event.target.value as UpdateSource)}
                      className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
                    >
                      {UPDATE_SOURCES.map((source) => (
                        <option key={source.value} value={source.value}>
                          {source.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex min-w-40 flex-1 flex-col gap-1 text-sm">
                    <span className="font-medium">External ID</span>
                    <input
                      type="text"
                      value={formExternalId}
                      onChange={(event) => setFormExternalId(event.target.value)}
                      placeholder={
                        formSource === 'mangadex'
                          ? 'Contoh: f9c33607-…'
                          : formSource === 'komiku'
                            ? 'Contoh: fairy-tail'
                            : 'Contoh: 123'
                      }
                      aria-label="External ID"
                      className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
                    />
                  </label>
                </div>
              </div>
            )}
            {resolveResult && (
              <div
                className="mt-3 rounded-md bg-emerald-100 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300"
                role="status"
              >
                <p>
                  Terdeteksi: {SOURCE_LABELS[resolveResult.source] ?? resolveResult.source} —{' '}
                  {resolveResult.title}
                </p>
                {resolveWarning && (
                  <p className="mt-0.5 text-amber-700 dark:text-amber-300" role="note">
                    Metadata dari sumber tidak bisa diambil ({resolveWarning}), tapi karya di bawah
                    sudah dikenali — kamu bisa langsung tambah pantauan.
                  </p>
                )}
                {resolveSummary && <p className="mt-0.5">{resolveSummary}</p>}
                {(() => {
                  const health = resolveResult.linkHealth?.[formSourceUrl.trim()];
                  return health ? (
                    <p className="mt-0.5">
                      <Badge>
                        {linkHealthLabel(health as LinkHealth)} — {health.reason}
                      </Badge>
                    </p>
                  ) : null;
                })()}
                {resolveResult.match ? (
                  <>
                    <p className="mt-0.5">
                      Karya cocok: {resolveResult.match.title} — sudah terpilih, klik “Tambah
                      pantauan”.
                    </p>
                    {resolveResult.arsipLinks && resolveResult.arsipLinks.length > 0 && (
                      <div className="mt-2">
                        <p className="font-medium">Link baca dari Arsip:</p>
                        <ul className="mt-1 space-y-0.5">
                          {resolveResult.arsipLinks.map((link) => {
                            const health = resolveResult.linkHealth?.[link.url];
                            return (
                              <li key={link.url} className="flex flex-wrap items-center gap-2">
                                <span>{link.label}</span>
                                <a
                                  href={link.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="break-all underline"
                                >
                                  {link.url}
                                </a>
                                {health && (
                                  <Badge>
                                    {linkHealthLabel(health as LinkHealth)} — {health.reason}
                                  </Badge>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                        {arsipLinksDone ? (
                          <p className="mt-1" role="status">
                            {arsipLinksDone}
                          </p>
                        ) : (
                          <Button
                            onClick={() => void handleAddArsipLinks()}
                            disabled={arsipLinksBusy}
                            className="mt-2"
                          >
                            {arsipLinksBusy ? 'Menambahkan…' : 'Tambah link Arsip ke karya'}
                          </Button>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="mt-2">
                    <p>Belum ada karya yang cocok di library.</p>
                    <Button
                      onClick={() => void handleCreateFromLink()}
                      disabled={createBusy}
                      className="mt-2"
                    >
                      {createBusy ? 'Membuat…' : 'Buat karya baru dari link ini'}
                    </Button>
                  </div>
                )}
              </div>
            )}
            {formError && (
              <p className="mt-3 text-sm text-red-600" role="alert">
                {formError}
              </p>
            )}
            {formDone && (
              <p className="mt-3 text-sm text-emerald-700 dark:text-emerald-300" role="status">
                {formDone}
              </p>
            )}

            <div className="mt-4">
              {watchlist === null || watchlist.length === 0 ? (
                <EmptyState
                  title="Belum ada yang dipantau"
                  description="Tambahkan karya di atas supaya update-nya bisa dicek otomatis."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-[rgb(var(--color-border))]">
                        <th className="py-2 pr-2">Karya</th>
                        <th className="py-2 pr-2">Sumber</th>
                        <th className="py-2 pr-2">External ID</th>
                        <th className="py-2 pr-2">Ditambahkan</th>
                        <th className="py-2" aria-label="Hapus" />
                      </tr>
                    </thead>
                    <tbody>
                      {watchlist.map((item) => (
                        <tr key={item.id} className="border-b border-[rgb(var(--color-border))]">
                          <td className="py-2 pr-2 font-medium">
                            <Link to={`/library/${item.workId}`} className="hover:underline">
                              {item.workTitle}
                            </Link>
                          </td>
                          <td className="py-2 pr-2">{SOURCE_LABELS[item.source] ?? item.source}</td>
                          <td className="py-2 pr-2 font-mono text-xs">
                            {item.sourceUrl ? (
                              <a
                                href={item.sourceUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-accent underline"
                              >
                                {item.externalId}
                              </a>
                            ) : (
                              item.externalId
                            )}
                          </td>
                          <td className="py-2 pr-2">{formatDate(item.createdAt)}</td>
                          <td className="py-2 text-right">
                            {editMode && (
                              <Button
                                variant="ghost"
                                onClick={() => void handleDeleteWatchlist(item)}
                                disabled={deleteBusyId === item.id}
                                aria-label={`Hapus pantauan ${item.workTitle}`}
                                className="px-2 py-1"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </Card>

          {/* ---------------- Riwayat ---------------- */}
          <Card>
            <h2 className="mb-1 text-base font-semibold">Riwayat</h2>
            <p className="mb-4 text-sm text-[rgb(var(--color-text-muted))]">
              Proposal yang sudah diterapkan atau ditolak.
            </p>
            {appliedHistory.length === 0 && rejectedHistory.length === 0 ? (
              <EmptyState
                title="Belum ada riwayat"
                description="Proposal yang diterapkan atau ditolak akan muncul di sini."
              />
            ) : (
              <div className="flex flex-col gap-4">
                {appliedHistory.length > 0 && (
                  <div>
                    <h3 className="mb-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                      Diterapkan ({appliedHistory.length})
                    </h3>
                    <ul className="flex flex-col gap-1 text-sm">
                      {appliedHistory.map((item) => (
                        <li key={item.id}>
                          {item.workTitle} — {FIELD_LABELS[item.field] ?? item.field}:{' '}
                          {formatProposalValue(item.field, item.oldValue)} → {formatProposalValue(item.field, item.newValue)}
                          <span className="text-[rgb(var(--color-text-muted))]">
                            {' '}
                            · {formatDate(item.detectedAt)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {rejectedHistory.length > 0 && (
                  <div>
                    <h3 className="mb-2 text-sm font-semibold text-red-600">
                      Ditolak ({rejectedHistory.length})
                    </h3>
                    <ul className="flex flex-col gap-1 text-sm">
                      {rejectedHistory.map((item) => (
                        <li key={item.id}>
                          {item.workTitle} — {FIELD_LABELS[item.field] ?? item.field}:{' '}
                          {formatProposalValue(item.field, item.oldValue)} → {formatProposalValue(item.field, item.newValue)}
                          <span className="text-[rgb(var(--color-text-muted))]">
                            {' '}
                            · {formatDate(item.detectedAt)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
