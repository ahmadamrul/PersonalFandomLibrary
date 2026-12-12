import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Check, HelpCircle, RefreshCw, X } from 'lucide-react';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import { CoverImage } from '../components/CoverImage';
import { resolveCoverSrc } from '../lib/covers';
import {
  applyArsipProposal,
  listArsipProposals,
  refreshArsip,
  rejectArsipProposal,
  type ArsipApplyAllFailure,
  type ArsipApplyAllResult,
  type ArsipProposalKind,
  type ArsipRefreshResult,
  type ArsipSyncProposal,
} from '../lib/arsip-sync';
import { linkHealthLabel, type LinkHealth } from '../lib/references';
import { formatLabel, formatWorkStatusLabel } from '../lib/labels';

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

const KIND_LABELS: Record<ArsipProposalKind, string> = {
  add: 'Baru',
  update: 'Update',
  conflict: 'Konflik',
};

function formatValue(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  return formatLabel(String(value));
}

function formatDate(value: number | null): string {
  if (value === null) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function truncate(text: string, max = 200): string {
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

/* ------------------------------------------------------------------ */
/* Kartu diff satu proposal                                            */
/* ------------------------------------------------------------------ */

function ProposalCard({
  proposal,
  checked,
  onToggle,
  busy,
  applying,
  applyingSide,
  onApply,
  onReject,
}: {
  proposal: ArsipSyncProposal;
  checked: boolean;
  onToggle: (id: string) => void;
  busy: boolean;
  /** True hanya saat apply sedang berjalan di kartu ini (bukan reject). */
  applying: boolean;
  /** Sisi yang sedang diterapkan di kartu ini (null = tidak ada). */
  applyingSide: 'arsip' | 'pfl' | null;
  onApply: (proposal: ArsipSyncProposal, side?: 'arsip' | 'pfl') => void;
  onReject: (proposal: ArsipSyncProposal) => void;
}) {
  const oldCoverSrc = resolveCoverSrc(proposal.oldCoverPath);
  // v1.6.2: baris diff sembunyi kalau nilai baru null (tidak ada
  // perubahan) — bukan hanya kalau lama == baru. Penting untuk
  // proposal cover-only yang newChapter/newStatus-nya null.
  const showChapter = proposal.newChapter !== null && proposal.oldChapter !== proposal.newChapter;
  const showStatus = proposal.newStatus !== null && proposal.oldStatus !== proposal.newStatus;
  const showDescription =
    proposal.newDescription !== null && proposal.newDescription !== proposal.oldDescription;
  const oldGenres = proposal.oldGenres ?? [];
  const newGenres = proposal.newGenres ?? [];
  const showGenres = proposal.newGenres !== null && newGenres.join('\n') !== oldGenres.join('\n');
  const oldLinkUrls = new Set((proposal.oldLinks ?? []).map((link) => link.url));
  const linksToAdd = (proposal.newLinks ?? []).filter((link) => !oldLinkUrls.has(link.url));
  const showLinks = proposal.newLinks !== null && linksToAdd.length > 0;
  const showCover = proposal.oldCoverPath !== null || proposal.newCoverUrl !== null;
  // v1.7.0 rating: baris diff tampil kalau proposal membawa rating
  // baru (Arsip > 0) yang berbeda dari rating PFL.
  const showRating = proposal.newRating !== null && proposal.oldRating !== proposal.newRating;
  const formatRating = (value: number | null): string => (value === null ? '—' : `${value}/100`);

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start gap-2">
        <input
          type="checkbox"
          aria-label={`Pilih proposal ${proposal.title}`}
          checked={checked}
          onChange={() => onToggle(proposal.id)}
          className="mt-1 h-4 w-4 shrink-0 accent-indigo-600"
        />
        <div className="min-w-0 flex-1">
          <p className="font-medium leading-snug">
            {proposal.workId ? (
              <Link to={`/library/${proposal.workId}`} className="hover:underline">
                {proposal.title}
              </Link>
            ) : (
              proposal.title
            )}
          </p>
          <p className="mt-0.5 text-xs text-[rgb(var(--color-text-muted))]">
            Arsip · {formatDate(proposal.createdAt)}
            {proposal.arsipUpdatedAt !== null
              ? ` · data Arsip ${formatDate(proposal.arsipUpdatedAt)}`
              : null}
          </p>
        </div>
        <Badge>{KIND_LABELS[proposal.kind]}</Badge>
      </div>

      {proposal.kind === 'conflict' ? (
        <p className="flex items-start gap-2 rounded bg-amber-100 px-3 py-2 text-sm text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          Chapter dan waktu berlawanan arah — tidak ada sisi yang otomatis menang. Pilih sendiri
          sisi mana yang dipakai.
        </p>
      ) : null}

      {/* v1.6.3: error apply terakhir tersimpan di proposal (last_error)
          dan tampil di kartu sampai diterapkan/ditolak/dibangun ulang —
          tidak hilang saat reload seperti banner hasil dulu. */}
      {proposal.lastError ? (
        <p className="flex items-start gap-2 rounded bg-red-100 px-3 py-2 text-sm text-red-800 dark:bg-red-900/50 dark:text-red-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          Gagal diterapkan: {proposal.lastError}
        </p>
      ) : null}

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {showChapter ? (
          <>
            <dt className="text-[rgb(var(--color-text-muted))]">Chapter</dt>
            <dd>
              <span>{formatValue(proposal.oldChapter)}</span> →{' '}
              <strong>{formatValue(proposal.newChapter)}</strong>
            </dd>
          </>
        ) : null}
        {showStatus ? (
          <>
            <dt className="text-[rgb(var(--color-text-muted))]">Status</dt>
            <dd>
              <span>{formatWorkStatusLabel(proposal.oldStatus)}</span> →{' '}
              <strong>{formatWorkStatusLabel(proposal.newStatus)}</strong>
            </dd>
          </>
        ) : null}
        {showDescription ? (
          <>
            <dt className="text-[rgb(var(--color-text-muted))]">Deskripsi</dt>
            <dd>
              {proposal.oldDescription ? <span>{truncate(proposal.oldDescription)} → </span> : null}
              <strong>{truncate(proposal.newDescription ?? '')}</strong>
            </dd>
          </>
        ) : null}
        {showGenres ? (
          <>
            <dt className="text-[rgb(var(--color-text-muted))]">Genre</dt>
            <dd>
              {oldGenres.length > 0 ? <span>{oldGenres.join(', ')} → </span> : null}
              <strong>{newGenres.join(', ')}</strong>
            </dd>
          </>
        ) : null}
        {showRating ? (
          <>
            <dt className="text-[rgb(var(--color-text-muted))]">Rating</dt>
            <dd>
              <span>{formatRating(proposal.oldRating)}</span> →{' '}
              <strong>{formatRating(proposal.newRating)}</strong>
            </dd>
          </>
        ) : null}
      </dl>

      {showLinks ? (
        <div>
          <p className="text-xs font-medium text-[rgb(var(--color-text-muted))]">Link baca baru</p>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {linksToAdd.map((link) => {
              const health = proposal.linkHealth?.[link.url];
              return (
                <li key={link.url}>
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-indigo-600 hover:underline dark:text-indigo-400"
                  >
                    {link.label}
                  </a>
                  {health ? (
                    <>
                      {' '}
                      <Badge>
                        {linkHealthLabel(health as LinkHealth)} — {health.reason}
                      </Badge>
                    </>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {showCover ? (
        <div className="grid grid-cols-2 gap-3">
          <figure>
            <figcaption className="mb-1 text-xs font-medium text-[rgb(var(--color-text-muted))]">
              Cover lama
            </figcaption>
            <CoverImage
              src={oldCoverSrc}
              alt={`Cover lama ${proposal.title}`}
              title={proposal.title}
              className="h-36 w-24 rounded object-cover"
              placeholderClassName="flex h-36 w-24 items-center justify-center rounded bg-muted text-xl font-bold text-[rgb(var(--color-text-muted))]"
              fallback={proposal.title.charAt(0).toUpperCase()}
            />
          </figure>
          <figure>
            <figcaption className="mb-1 text-xs font-medium text-[rgb(var(--color-text-muted))]">
              Cover baru
            </figcaption>
            <CoverImage
              src={proposal.newCoverUrl}
              alt={`Cover baru ${proposal.title}`}
              title={proposal.title}
              className="h-36 w-24 rounded object-cover"
              placeholderClassName="flex h-36 w-24 items-center justify-center rounded bg-muted text-xl font-bold text-[rgb(var(--color-text-muted))]"
              fallback="—"
            />
          </figure>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {proposal.kind === 'conflict' ? (
          <>
            <Button disabled={busy} onClick={() => onApply(proposal, 'arsip')}>
              {applying && applyingSide === 'arsip' ? (
                <>
                  <Spinner className="h-4 w-4" /> Menerapkan…
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" /> Pakai Arsip
                </>
              )}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => onApply(proposal, 'pfl')}>
              {applying && applyingSide === 'pfl' ? (
                <>
                  <Spinner className="h-4 w-4" /> Menerapkan…
                </>
              ) : (
                'Pakai PFL'
              )}
            </Button>
          </>
        ) : (
          <Button disabled={busy} onClick={() => onApply(proposal)}>
            {applying ? (
              <>
                <Spinner className="h-4 w-4" /> Menerapkan…
              </>
            ) : (
              <>
                <Check className="h-4 w-4" /> Terapkan
              </>
            )}
          </Button>
        )}
        <Button variant="ghost" disabled={busy} onClick={() => onReject(proposal)}>
          <X className="h-4 w-4" /> Tolak
        </Button>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Jendela konfirmasi + progress Terapkan Semua (v1.6.3)               */
/* ------------------------------------------------------------------ */

type ApplyAllPhase = 'idle' | 'confirm' | 'running' | 'done';

interface ApplyAllProgress {
  /** Proposal yang sudah selesai diproses (diterapkan + gagal). */
  done: number;
  /** Proposal yang sedang diproses (bukan konflik). */
  total: number;
  currentTitle: string | null;
}

function ApplyAllDialog({
  phase,
  pendingCount,
  conflictCount,
  progress,
  result,
  coverErrors,
  onConfirm,
  onClose,
}: {
  phase: ApplyAllPhase;
  pendingCount: number;
  conflictCount: number;
  progress: ApplyAllProgress;
  result: ArsipApplyAllResult | null;
  coverErrors: { title: string; error: string }[];
  onConfirm: () => void;
  onClose: () => void;
}) {
  // Escape menutup jendela saat konfirmasi/selesai — tidak saat sedang
  // berjalan (tidak bisa dibatalkan di tengah jalan).
  useEffect(() => {
    if (phase === 'idle' || phase === 'running') return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, onClose]);

  if (phase === 'idle') return null;

  const percent = progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Terapkan semua proposal"
      onClick={(event) => {
        if (event.target === event.currentTarget && phase !== 'running') onClose();
      }}
    >
      <Card className="w-full max-w-md">
        {phase === 'confirm' ? (
          <div className="flex flex-col items-center gap-3 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-indigo-100 dark:bg-indigo-900/50">
              <HelpCircle className="h-6 w-6 text-indigo-600 dark:text-indigo-400" />
            </span>
            <h2 className="text-lg font-semibold">Terapkan semua proposal?</h2>
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Terapkan {pendingCount} proposal yang menunggu sekaligus?
              {conflictCount > 0
                ? ` ${conflictCount} konflik dilewati — harus dipilih manual.`
                : ''}{' '}
              Proposal yang gagal (mis. cover gagal di-download) tetap menunggu dan bisa dicoba
              lagi.
            </p>
            <div className="mt-1 flex gap-2">
              <Button variant="ghost" onClick={onClose}>
                Batal
              </Button>
              <Button onClick={onConfirm}>Terapkan</Button>
            </div>
          </div>
        ) : phase === 'running' ? (
          <div className="flex flex-col items-center gap-3 text-center">
            <Spinner className="h-8 w-8" />
            <h2 className="text-lg font-semibold">Sync berjalan…</h2>
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Menerapkan {Math.min(progress.done + 1, progress.total)} dari {progress.total}{' '}
              proposal…
              {progress.currentTitle ? (
                <>
                  <br />
                  Saat ini: {progress.currentTitle}
                </>
              ) : null}
            </p>
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-valuenow={progress.done}
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-label="Progress menerapkan proposal"
            >
              <div className="h-full bg-accent transition-all" style={{ width: `${percent}%` }} />
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-green-100 dark:bg-green-900/50">
              <Check className="h-6 w-6 text-green-600 dark:text-green-400" />
            </span>
            <h2 className="text-lg font-semibold">Selesai</h2>
            {result !== null ? (
              <p className="text-sm text-[rgb(var(--color-text-muted))]">
                Diterapkan {result.applied} dari {result.total} proposal.
                {result.skipped > 0 ? ` ${result.skipped} konflik dilewati (pilih manual).` : ''}
                {result.failed.length > 0
                  ? ` ${result.failed.length} gagal dan tetap menunggu.`
                  : ''}
              </p>
            ) : null}
            {result !== null && result.failed.length > 0 ? (
              <ul className="w-full list-disc pl-5 text-left text-sm text-[rgb(var(--color-text-muted))]">
                {result.failed.map((failure) => (
                  <li key={failure.id}>
                    {failure.title}: {failure.error}
                  </li>
                ))}
              </ul>
            ) : null}
            {coverErrors.length > 0 ? (
              <p className="text-sm text-[rgb(var(--color-text-muted))]">
                {coverErrors.length} cover gagal di-download (karya tetap dibuat):{' '}
                {coverErrors.map((item) => item.title).join(', ')}.
              </p>
            ) : null}
            <div className="mt-1 flex gap-2">
              <Button onClick={onClose}>Tutup</Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Halaman                                                             */
/* ------------------------------------------------------------------ */

export default function SyncArsip({ embedded = false }: { embedded?: boolean }) {
  const [proposals, setProposals] = useState<ArsipSyncProposal[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);
  const [actionSide, setActionSide] = useState<'arsip' | 'pfl' | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<ArsipRefreshResult | null>(null);
  const [applyAllResult, setApplyAllResult] = useState<ArsipApplyAllResult | null>(null);
  // v1.6.3: jendela Terapkan Semua — konfirmasi, lalu progress berjalan,
  // lalu ringkasan. 'idle' = jendela tertutup.
  const [applyAllPhase, setApplyAllPhase] = useState<ApplyAllPhase>('idle');
  const [applyAllProgress, setApplyAllProgress] = useState<ApplyAllProgress>({
    done: 0,
    total: 0,
    currentTitle: null,
  });
  const [applyAllCoverErrors, setApplyAllCoverErrors] = useState<
    { title: string; error: string }[]
  >([]);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { items } = await listArsipProposals();
      setProposals(items);
      setSelected(new Set());
    } catch (err) {
      setError(errorMessage(err, 'Gagal memuat proposal'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const handleRefresh = async () => {
    setRefreshing(true);
    setError(null);
    setNotice(null);
    setResult(null);
    try {
      const res = await refreshArsip();
      setResult(res);
      await reload();
    } catch (err) {
      setError(errorMessage(err, 'Gagal refresh dari Arsip'));
    } finally {
      setRefreshing(false);
    }
  };

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleApply = async (proposal: ArsipSyncProposal, side?: 'arsip' | 'pfl') => {
    setActionId(proposal.id);
    setActionSide(side ?? 'arsip');
    setError(null);
    setNotice(null);
    try {
      const res = await applyArsipProposal(proposal.id, side);
      if (res.applied) {
        setNotice(
          `Proposal "${proposal.title}" diterapkan.` +
            (res.coverError ? ` Cover gagal di-download: ${res.coverError}` : ''),
        );
        await reload();
      } else {
        // v1.6.3: reload juga saat gagal — server menyimpan error ke
        // last_error proposal, dan kartu menampilkannya langsung.
        setError(res.error ?? 'Proposal tidak bisa diterapkan');
        await reload();
      }
    } catch (err) {
      setError(errorMessage(err, 'Gagal menerapkan proposal'));
    } finally {
      setActionId(null);
      setActionSide(null);
    }
  };

  const handleReject = async (proposal: ArsipSyncProposal) => {
    setActionId(proposal.id);
    setError(null);
    setNotice(null);
    try {
      const res = await rejectArsipProposal(proposal.id);
      if (res.rejected) {
        setNotice(`Proposal "${proposal.title}" ditolak.`);
        await reload();
      } else {
        setError(res.error ?? 'Proposal tidak bisa ditolak');
      }
    } catch (err) {
      setError(errorMessage(err, 'Gagal menolak proposal'));
    } finally {
      setActionId(null);
    }
  };

  // v1.6.3: Terapkan Semua TIDAK jalan sebelum user menekan Terapkan
  // di jendela konfirmasi (bukan window.confirm lagi). Setelah
  // dikonfirmasi, loop jalan per proposal dari client — bukan satu
  // request apply-all ke server — supaya jendela bisa menunjukkan
  // progress live ("Menerapkan X dari N…"). Semantiknya sama dengan
  // endpoint apply-all: konflik dilewati, yang gagal tetap pending,
  // tidak ada rollback. Endpoint server tetap ada untuk pemakaian API.
  const openApplyAllConfirm = () => {
    if (proposals.length === 0) return;
    setApplyAllPhase('confirm');
  };

  const runApplyAll = async () => {
    const targets = proposals.filter((p) => p.kind !== 'conflict');
    const skipped = proposals.length - targets.length;
    if (targets.length === 0) {
      // Semua proposal adalah konflik — tidak ada yang bisa diterapkan
      // sekaligus; tampilkan ringkasan langsung tanpa fase berjalan.
      setApplyAllResult({ applied: 0, failed: [], skipped, total: proposals.length });
      setApplyAllCoverErrors([]);
      setApplyAllPhase('done');
      return;
    }
    setApplyAllPhase('running');
    setBulkBusy(true);
    setError(null);
    setNotice(null);
    setApplyAllResult(null);
    setApplyAllCoverErrors([]);
    setApplyAllProgress({
      done: 0,
      total: targets.length,
      currentTitle: targets[0]?.title ?? null,
    });
    let applied = 0;
    const failed: ArsipApplyAllFailure[] = [];
    const coverErrors: { title: string; error: string }[] = [];
    try {
      for (const proposal of targets) {
        setApplyAllProgress({
          done: applied + failed.length,
          total: targets.length,
          currentTitle: proposal.title,
        });
        try {
          const res = await applyArsipProposal(proposal.id, 'arsip');
          if (res.applied) {
            applied += 1;
            if (res.coverError) {
              coverErrors.push({ title: proposal.title, error: res.coverError });
            }
          } else {
            failed.push({
              id: proposal.id,
              title: proposal.title,
              error: res.error ?? 'tidak bisa diterapkan',
            });
          }
        } catch (err) {
          failed.push({
            id: proposal.id,
            title: proposal.title,
            error: errorMessage(err, 'Gagal menerapkan proposal'),
          });
        }
        setApplyAllProgress({
          done: applied + failed.length,
          total: targets.length,
          currentTitle: proposal.title,
        });
      }
    } finally {
      setApplyAllResult({ applied, failed, skipped, total: proposals.length });
      setApplyAllCoverErrors(coverErrors);
      setBulkBusy(false);
      setApplyAllPhase('done');
    }
    await reload();
  };

  const handleBulkApply = async () => {
    const ids = proposals.filter((p) => selected.has(p.id)).map((p) => p.id);
    if (ids.length === 0) return;
    setBulkBusy(true);
    setError(null);
    setNotice(null);
    let applied = 0;
    let lastError: string | null = null;
    for (const id of ids) {
      // Kartu yang sedang diproses menampilkan loading (v1.6.3).
      setActionId(id);
      setActionSide('arsip');
      try {
        const res = await applyArsipProposal(id, 'arsip');
        if (res.applied) applied += 1;
        else lastError = res.error ?? 'Proposal tidak bisa diterapkan';
      } catch (err) {
        lastError = errorMessage(err, 'Gagal menerapkan proposal');
      }
    }
    setActionId(null);
    setActionSide(null);
    setBulkBusy(false);
    if (applied > 0) setNotice(`${applied} proposal diterapkan.`);
    if (lastError !== null) setError(lastError);
    await reload();
  };

  const handleBulkReject = async () => {
    const ids = proposals.filter((p) => selected.has(p.id)).map((p) => p.id);
    if (ids.length === 0) return;
    setBulkBusy(true);
    setError(null);
    setNotice(null);
    let rejected = 0;
    for (const id of ids) {
      try {
        const res = await rejectArsipProposal(id);
        if (res.rejected) rejected += 1;
      } catch {
        // Lanjut ke proposal berikutnya; reload menampilkan sisanya.
      }
    }
    setBulkBusy(false);
    if (rejected > 0) setNotice(`${rejected} proposal ditolak.`);
    await reload();
  };

  return (
    <div className="flex flex-col gap-4">
      {!embedded && (
        <PageHeader
          title="Sinkron Arsip"
          description="Refresh katalog dari Arsip Buku Gua (Supabase, hanya dibaca) — tiap judul yang mau ditambah atau diubah muncul sebagai proposal dengan bedanya apa. Tidak ada yang berubah otomatis sebelum kamu menekan Terapkan."
        />
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={handleRefresh} disabled={refreshing}>
          <RefreshCw className="h-4 w-4" />
          {refreshing ? 'Merefresh…' : 'Refresh dari Arsip'}
        </Button>
        {proposals.length > 0 ? (
          <Button variant="ghost" disabled={bulkBusy} onClick={openApplyAllConfirm}>
            Terapkan Semua ({proposals.length})
          </Button>
        ) : null}
        {selected.size > 0 ? (
          <>
            <Button variant="ghost" disabled={bulkBusy} onClick={handleBulkApply}>
              Terapkan yang dicentang ({selected.size})
            </Button>
            <Button variant="danger" disabled={bulkBusy} onClick={handleBulkReject}>
              Tolak yang dicentang ({selected.size})
            </Button>
          </>
        ) : null}
      </div>

      {result !== null ? (
        <Card>
          <p className="text-sm">
            Dicek {result.checked} judul: {result.added} baru, {result.updated} update,{' '}
            {result.conflicts} konflik.
          </p>
          {/* Statistik cover (v1.6.4): dari mana cover tiap judul
              yang dicek berasal — tautan, path, listing Storage, atau
              masih tanpa cover. */}
          {result.coverStats ? (
            <p className="mt-1 text-sm text-[rgb(var(--color-text-muted))]">
              Cover: {result.coverStats.fromCoverUrl} dari tautan,{' '}
              {result.coverStats.fromRelativePath} dari path, {result.coverStats.fromStorageListing}{' '}
              dari Storage, {result.coverStats.missing} tanpa cover.
            </p>
          ) : null}
          {result.failures.length > 0 ? (
            <ul className="mt-2 list-disc pl-5 text-sm text-[rgb(var(--color-text-muted))]">
              {result.failures.map((failure, index) => (
                <li key={`${failure.title}-${index}`}>
                  {failure.title === '' ? '(tanpa judul)' : failure.title}: {failure.error}
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      ) : null}

      {applyAllResult !== null ? (
        <Card>
          <p className="text-sm">
            Diterapkan {applyAllResult.applied} dari {applyAllResult.total} proposal.
            {applyAllResult.skipped > 0
              ? ` ${applyAllResult.skipped} konflik dilewati (pilih manual).`
              : ''}
            {applyAllResult.failed.length > 0
              ? ` ${applyAllResult.failed.length} gagal dan tetap menunggu.`
              : ''}
          </p>
          {applyAllResult.failed.length > 0 ? (
            <ul className="mt-2 list-disc pl-5 text-sm text-[rgb(var(--color-text-muted))]">
              {applyAllResult.failed.map((failure) => (
                <li key={failure.id}>
                  {failure.title}: {failure.error}
                </li>
              ))}
            </ul>
          ) : null}
          {applyAllCoverErrors.length > 0 ? (
            <p className="mt-1 text-sm text-[rgb(var(--color-text-muted))]">
              {applyAllCoverErrors.length} cover gagal di-download (karya tetap dibuat):{' '}
              {applyAllCoverErrors.map((item) => item.title).join(', ')}.
            </p>
          ) : null}
        </Card>
      ) : null}

      {error !== null ? (
        <Card>
          <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          {error.includes('belum dikonfigurasi') ? (
            <p className="mt-1 text-sm text-[rgb(var(--color-text-muted))]">
              Isi SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY di .env server (hanya di server, jangan
              di repo), lalu restart API.
            </p>
          ) : null}
        </Card>
      ) : null}
      {notice !== null ? (
        <Card>
          <p className="text-sm">{notice}</p>
        </Card>
      ) : null}

      {loading ? (
        <div className="flex justify-center py-8">
          <Spinner />
        </div>
      ) : proposals.length === 0 ? (
        <EmptyState
          title="Belum ada proposal"
          description="Tekan “Refresh dari Arsip” untuk menarik katalog terbaru dari Arsip Buku Gua."
        />
      ) : (
        <div className="flex flex-col gap-3">
          {proposals.map((proposal) => (
            <ProposalCard
              key={proposal.id}
              proposal={proposal}
              checked={selected.has(proposal.id)}
              onToggle={toggle}
              busy={actionId === proposal.id || bulkBusy}
              applying={actionId === proposal.id && actionSide !== null}
              applyingSide={actionId === proposal.id ? actionSide : null}
              onApply={handleApply}
              onReject={handleReject}
            />
          ))}
        </div>
      )}

      <ApplyAllDialog
        phase={applyAllPhase}
        pendingCount={proposals.length}
        conflictCount={proposals.filter((p) => p.kind === 'conflict').length}
        progress={applyAllProgress}
        result={applyAllResult}
        coverErrors={applyAllCoverErrors}
        onConfirm={() => void runApplyAll()}
        onClose={() => setApplyAllPhase('idle')}
      />
    </div>
  );
}
