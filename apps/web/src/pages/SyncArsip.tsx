import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Check, RefreshCw, X } from 'lucide-react';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import { resolveCoverSrc } from '../lib/covers';
import {
  applyAllArsipProposals,
  applyArsipProposal,
  listArsipProposals,
  refreshArsip,
  rejectArsipProposal,
  type ArsipApplyAllResult,
  type ArsipProposalKind,
  type ArsipRefreshResult,
  type ArsipSyncProposal,
} from '../lib/arsip-sync';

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
  return String(value).replaceAll('_', ' ');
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
  onApply,
  onReject,
}: {
  proposal: ArsipSyncProposal;
  checked: boolean;
  onToggle: (id: string) => void;
  busy: boolean;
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
              <span>{formatValue(proposal.oldStatus)}</span> →{' '}
              <strong>{formatValue(proposal.newStatus)}</strong>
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
      </dl>

      {showLinks ? (
        <div>
          <p className="text-xs font-medium text-[rgb(var(--color-text-muted))]">Link baca baru</p>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {linksToAdd.map((link) => (
              <li key={link.url}>
                <a
                  href={link.url}
                  target="_blank"
                  rel="noreferrer"
                  className="text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {showCover ? (
        <div className="grid grid-cols-2 gap-3">
          <figure>
            <figcaption className="mb-1 text-xs font-medium text-[rgb(var(--color-text-muted))]">
              Cover lama
            </figcaption>
            {oldCoverSrc ? (
              <img
                src={oldCoverSrc}
                alt={`Cover lama ${proposal.title}`}
                className="h-36 w-24 rounded object-cover"
              />
            ) : (
              <div className="flex h-36 w-24 items-center justify-center rounded bg-muted text-xl font-bold text-[rgb(var(--color-text-muted))]">
                {proposal.title.charAt(0).toUpperCase()}
              </div>
            )}
          </figure>
          <figure>
            <figcaption className="mb-1 text-xs font-medium text-[rgb(var(--color-text-muted))]">
              Cover baru
            </figcaption>
            {proposal.newCoverUrl ? (
              <img
                src={proposal.newCoverUrl}
                alt={`Cover baru ${proposal.title}`}
                className="h-36 w-24 rounded object-cover"
              />
            ) : (
              <div className="flex h-36 w-24 items-center justify-center rounded bg-muted text-xl font-bold text-[rgb(var(--color-text-muted))]">
                —
              </div>
            )}
          </figure>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {proposal.kind === 'conflict' ? (
          <>
            <Button disabled={busy} onClick={() => onApply(proposal, 'arsip')}>
              <Check className="h-4 w-4" /> Pakai Arsip
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => onApply(proposal, 'pfl')}>
              Pakai PFL
            </Button>
          </>
        ) : (
          <Button disabled={busy} onClick={() => onApply(proposal)}>
            <Check className="h-4 w-4" /> Terapkan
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
/* Halaman                                                             */
/* ------------------------------------------------------------------ */

export default function SyncArsip() {
  const [proposals, setProposals] = useState<ArsipSyncProposal[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionId, setActionId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<ArsipRefreshResult | null>(null);
  const [applyAllResult, setApplyAllResult] = useState<ArsipApplyAllResult | null>(null);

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
        setError(res.error ?? 'Proposal tidak bisa diterapkan');
      }
    } catch (err) {
      setError(errorMessage(err, 'Gagal menerapkan proposal'));
    } finally {
      setActionId(null);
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

  const handleApplyAll = async () => {
    const pendingCount = proposals.length;
    if (pendingCount === 0) return;
    const conflictCount = proposals.filter((p) => p.kind === 'conflict').length;
    const confirmed = window.confirm(
      `Terapkan ${pendingCount} proposal yang menunggu?` +
        (conflictCount > 0 ? ` ${conflictCount} konflik dilewati — harus dipilih manual.` : '') +
        ' Proposal yang gagal (mis. cover gagal di-download) tetap menunggu dan bisa dicoba lagi.',
    );
    if (!confirmed) return;
    setBulkBusy(true);
    setError(null);
    setNotice(null);
    setApplyAllResult(null);
    try {
      const res = await applyAllArsipProposals();
      setApplyAllResult(res);
      await reload();
    } catch (err) {
      setError(errorMessage(err, 'Gagal menerapkan semua proposal'));
    } finally {
      setBulkBusy(false);
    }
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
      try {
        const res = await applyArsipProposal(id, 'arsip');
        if (res.applied) applied += 1;
        else lastError = res.error ?? 'Proposal tidak bisa diterapkan';
      } catch (err) {
        lastError = errorMessage(err, 'Gagal menerapkan proposal');
      }
    }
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
      <PageHeader
        title="Sync Arsip"
        description="Refresh katalog dari Arsip Buku Gua (Supabase, hanya dibaca) — tiap judul yang mau ditambah atau diubah muncul sebagai proposal dengan bedanya apa. Tidak ada yang berubah otomatis sebelum kamu menekan Terapkan."
      />

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={handleRefresh} disabled={refreshing}>
          <RefreshCw className="h-4 w-4" />
          {refreshing ? 'Merefresh…' : 'Refresh dari Arsip'}
        </Button>
        {proposals.length > 0 ? (
          <Button variant="ghost" disabled={bulkBusy} onClick={handleApplyAll}>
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
              onApply={handleApply}
              onReject={handleReject}
            />
          ))}
        </div>
      )}
    </div>
  );
}
