import { useMemo } from 'react';
import { parsePageParam, useUrlFilters } from '../lib/urlFilters';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ScrollText } from 'lucide-react';
import { Badge, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import { CHANGELOG } from '../lib/changelog';
import { listActivity, type ActivityEntry } from '../lib/settings';

/**
 * Menu Log (v1.7.6) — PRIVAT (hanya ada di router privat; tidak
 * masuk build publik). Isinya LOG PERUBAHAN sistem secara
 * keseluruhan, BUKAN log rating (log rating ada di halaman karya
 * masing-masing):
 *
 * - History edit + penambahan + penghapusan karya/karakter/entitas
 *   lain dari Activity Log yang sudah ada — tiap entri menampilkan
 *   detail lengkap: field yang diubah, nilai lama → baru, siapa yang
 *   mengubah (actor), kapan, dan entitas terkait (tautan ke
 *   halamannya bila ada).
 * - Milestone rilis (fitur/perbaikan/bug per versi) dari changelog
 *   yang sudah ada, disisipkan kronologis di antara entri activity.
 *
 * Jenis entri: Penambahan / Edit / Penghapusan / Rilis. Filter jenis
 * + tipe entitas diterapkan di server (v1.7.7) supaya total halaman
 * pagination mengikuti hasil terfilter. Entri activity lama (sebelum
 * detail old/new per field dicatat) tetap tampil dengan ringkasan
 * yang tersedia; judul entitasnya di-resolve server bila entitasnya
 * masih ada.
 */
type LogKind = 'penambahan' | 'edit' | 'penghapusan' | 'rilis';

const KIND_LABELS: Record<LogKind, string> = {
  penambahan: 'Penambahan',
  edit: 'Edit',
  penghapusan: 'Penghapusan',
  rilis: 'Rilis',
};

const ENTITY_LABELS: Record<string, string> = {
  work: 'Karya',
  works: 'Karya',
  character: 'Karakter',
  universe: 'Universe',
  location: 'Lokasi',
  organization: 'Organisasi',
  event: 'Event',
  note: 'Catatan',
  theory: 'Teori',
  discussion: 'Diskusi',
  collection: 'Koleksi',
  wiki: 'Wiki',
  person: 'Orang',
  attachment: 'Lampiran',
  library: 'Library',
  reading_progress: 'Progress',
  collection_item: 'Item koleksi',
};

const ENTITY_PATHS: Record<string, string> = {
  work: '/library',
  works: '/library',
  character: '/characters',
  universe: '/universes',
  location: '/locations',
  organization: '/organizations',
  event: '/events',
  note: '/notes',
  theory: '/theories',
  discussion: '/discussions',
  collection: '/collections',
  wiki: '/wiki',
  person: '/persons',
};

const ENTITY_FILTERS = [
  'work',
  'character',
  'universe',
  'location',
  'organization',
  'event',
  'note',
  'theory',
  'discussion',
  'collection',
  'wiki',
] as const;

interface FieldChange {
  field: string;
  old: unknown;
  new: unknown;
}

// Klasifikasi jenis dari action — WAJIB sama persis dengan kondisi
// SQL filter ?kind= di apps/api/src/routes/activity.ts (v1.7.7),
// supaya badge di UI selalu cocok dengan hasil filter server.
function entryKind(entry: ActivityEntry): LogKind {
  const action = entry.action;
  if (
    action === 'create' ||
    action.endsWith('_add') ||
    action.endsWith('.create') ||
    action === 'import' ||
    action === 'cast_confirm'
  ) {
    return 'penambahan';
  }
  if (action === 'arsip_refresh_apply') {
    return entry.detail?.kind === 'add' ? 'penambahan' : 'edit';
  }
  if (action === 'delete' || action.endsWith('_delete') || action.endsWith('.delete')) {
    return 'penghapusan';
  }
  return 'edit';
}

function entryActor(entry: ActivityEntry): string {
  const actor = entry.detail?.actor;
  if (typeof actor === 'string' && actor !== '') return actor;
  switch (entry.action) {
    case 'arsip_refresh_apply':
      return 'Arsip Refresh';
    case 'update_apply':
      return 'Pembaruan';
    case 'import':
      return 'Import';
    default:
      return 'pengguna';
  }
}

function entryTitle(entry: ActivityEntry): string | null {
  const title = entry.detail?.title;
  if (typeof title === 'string' && title !== '') return title;
  // Entri lama tanpa judul di detail: pakai judul hasil resolve
  // server dari entity_type + entity_id (v1.7.7).
  return typeof entry.entityTitle === 'string' && entry.entityTitle !== ''
    ? entry.entityTitle
    : null;
}

function entryChanges(entry: ActivityEntry): FieldChange[] {
  const changes = entry.detail?.changes;
  if (Array.isArray(changes)) {
    return changes.filter(
      (change): change is FieldChange =>
        typeof change === 'object' &&
        change !== null &&
        typeof (change as FieldChange).field === 'string',
    );
  }
  // Entri lama (mis. update_apply): satu field + old/new di detail.
  const detail = entry.detail;
  if (detail && typeof detail.field === 'string') {
    return [{ field: detail.field, old: detail.oldValue ?? null, new: detail.newValue ?? null }];
  }
  return [];
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

function entryTime(entry: ActivityEntry): number {
  const raw = entry.createdAt;
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

type FeedItem =
  | { type: 'activity'; at: number; entry: ActivityEntry }
  | { type: 'milestone'; at: number; version: string; date: string; changes: string[] };

/** Default filter URL Log (v1.8.10, menempel di ?tab=log). */
const LOG_FILTER_DEFAULTS = { logKind: '', logType: '', logPage: '1' };

const LOG_KINDS: ReadonlyArray<LogKind> = ['penambahan', 'edit', 'penghapusan', 'rilis'];

export default function Log({ embedded = false }: { embedded?: boolean }) {
  // Filter di URL (v1.8.10, pola tab Perpustakaan) — BACK/FORWARD
  // mengembalikan filter yang sama.
  const { values: urlFilters, setFilter, setFilters } = useUrlFilters(LOG_FILTER_DEFAULTS);
  const kind: '' | LogKind = LOG_KINDS.includes(urlFilters.logKind as LogKind)
    ? (urlFilters.logKind as LogKind)
    : '';
  const entityType = urlFilters.logType;
  const page = parsePageParam(urlFilters.logPage);

  const activityQuery = useQuery({
    queryKey: ['log-activity', kind, entityType, page],
    queryFn: () =>
      listActivity({
        entityType: entityType || undefined,
        // Filter jenis di server (v1.7.7): total/totalPages yang
        // kembali sudah terfilter, jadi label pagination benar.
        kind: kind === '' || kind === 'rilis' ? undefined : kind,
        page,
        limit: 20,
      }),
    enabled: kind !== 'rilis',
  });

  const feed = useMemo<FeedItem[]>(() => {
    const milestones: FeedItem[] = CHANGELOG.map((entry) => ({
      type: 'milestone' as const,
      // Changelog hanya punya tanggal — perlakukan tengah hari supaya
      // urutan kronologisnya masuk akal di antara entri activity.
      at: Date.parse(`${entry.date}T12:00:00`),
      version: entry.version,
      date: entry.date,
      changes: entry.changes,
    }));

    if (kind === 'rilis') return milestones;

    const items = activityQuery.data?.items ?? [];
    // Item sudah terfilter jenis oleh server — tidak ada filter
    // client lagi di sini (v1.7.7).
    const activityItems: FeedItem[] = items.map((entry) => ({
      type: 'activity' as const,
      at: entryTime(entry),
      entry,
    }));

    // Milestone disisipkan hanya bila tanggalnya berada dalam rentang
    // waktu halaman activity saat ini (dan tidak sedang memfilter
    // jenis/tipenya) — halaman 1 menampilkan rilis terbaru di atas.
    const showMilestones = kind === '' && entityType === '' && items.length > 0;
    const merged = [...activityItems];
    if (showMilestones) {
      const newest = Math.max(...items.map(entryTime));
      const oldest = Math.min(...items.map(entryTime));
      for (const milestone of milestones) {
        const inRange =
          page === 1 ? milestone.at >= oldest : milestone.at >= oldest && milestone.at <= newest;
        if (inRange) merged.push(milestone);
      }
    }
    merged.sort((a, b) => b.at - a.at);
    return merged;
  }, [activityQuery.data, kind, entityType, page]);

  const totalPages = activityQuery.data?.totalPages ?? 1;

  return (
    <div>
      {!embedded && (
        <PageHeader
          title="Log"
          description="Log perubahan sistem: history edit, penambahan, penghapusan, dan rilis (fitur/perbaikan/bug) — kronologis, dengan detail field lama → baru. Log rating ada di halaman karya masing-masing."
        />
      )}

      <div className="mb-6 flex flex-wrap items-end gap-3">
        <label className="flex min-w-52 flex-col gap-1 text-sm">
          <span className="font-medium">Jenis</span>
          <select
            aria-label="Filter jenis log"
            value={kind}
            onChange={(event) => {
              setFilters({ logKind: event.target.value, logPage: '1' });
            }}
            className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
          >
            <option value="">Semua jenis</option>
            <option value="penambahan">Penambahan</option>
            <option value="edit">Edit</option>
            <option value="penghapusan">Penghapusan</option>
            <option value="rilis">Rilis</option>
          </select>
        </label>
        <label className="flex min-w-52 flex-col gap-1 text-sm">
          <span className="font-medium">Tipe entitas</span>
          <select
            aria-label="Filter tipe entitas log"
            value={entityType}
            onChange={(event) => {
              setFilters({ logType: event.target.value, logPage: '1' });
            }}
            className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
          >
            <option value="">Semua tipe</option>
            {ENTITY_FILTERS.map((type) => (
              <option key={type} value={type}>
                {ENTITY_LABELS[type] ?? type}
              </option>
            ))}
          </select>
        </label>
      </div>

      {kind !== 'rilis' && activityQuery.isPending ? (
        <div className="flex items-center gap-2 text-sm text-[rgb(var(--color-text-muted))]">
          <Spinner /> Memuat log…
        </div>
      ) : kind !== 'rilis' && activityQuery.isError ? (
        <p className="text-sm text-red-500">
          Gagal memuat log:{' '}
          {activityQuery.error instanceof Error
            ? activityQuery.error.message
            : 'error tidak dikenal'}
        </p>
      ) : feed.length === 0 ? (
        <EmptyState
          icon={<ScrollText className="h-8 w-8" />}
          title="Belum ada entri log"
          description="Perubahan data (edit/penambahan/penghapusan) dan rilis akan muncul di sini."
        />
      ) : (
        <div className="space-y-3">
          {feed.map((item) =>
            item.type === 'milestone' ? (
              <Card key={`milestone-${item.version}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge>{KIND_LABELS.rilis}</Badge>
                  <span className="font-semibold">PFL v{item.version}</span>
                  <span className="text-xs text-[rgb(var(--color-text-muted))]">
                    {new Date(item.at).toLocaleDateString('id-ID', {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                    })}
                  </span>
                </div>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                  {item.changes.map((change, index) => (
                    <li key={index}>{change}</li>
                  ))}
                </ul>
              </Card>
            ) : (
              <ActivityCard key={item.entry.id} entry={item.entry} />
            ),
          )}
        </div>
      )}

      {kind !== 'rilis' && totalPages > 1 && (
        <div className="mt-6 flex items-center gap-3 text-sm">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setFilter('logPage', String(Math.max(1, page - 1)))}
            className="font-medium text-accent hover:underline disabled:opacity-50"
          >
            Sebelumnya
          </button>
          <span className="text-[rgb(var(--color-text-muted))]">
            Halaman {page} dari {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setFilter('logPage', String(Math.min(totalPages, page + 1)))}
            className="font-medium text-accent hover:underline disabled:opacity-50"
          >
            Berikutnya
          </button>
        </div>
      )}
    </div>
  );
}

function ActivityCard({ entry }: { entry: ActivityEntry }) {
  const kind = entryKind(entry);
  const title = entryTitle(entry);
  const changes = entryChanges(entry);
  const entityLabel = ENTITY_LABELS[entry.entityType] ?? entry.entityType;
  const basePath = ENTITY_PATHS[entry.entityType];
  const entityLink =
    basePath !== undefined && entry.entityId ? `${basePath}/${entry.entityId}` : null;
  const when = new Date(entryTime(entry)).toLocaleString('id-ID');

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{KIND_LABELS[kind]}</Badge>
        <span className="font-medium">
          {entityLabel}
          {title !== null ? `: ${title}` : ''}
        </span>
        {entityLink !== null && kind !== 'penghapusan' && (
          <Link to={entityLink} className="text-sm font-medium text-accent hover:underline">
            buka
          </Link>
        )}
        <span className="text-xs text-[rgb(var(--color-text-muted))]">
          {when} · oleh {entryActor(entry)} · {entry.action}
        </span>
      </div>
      {changes.length > 0 ? (
        <ul className="mt-2 space-y-0.5 text-sm">
          {changes.map((change, index) => (
            <li key={index}>
              <span className="font-medium">{change.field}</span>:{' '}
              <span className="text-[rgb(var(--color-text-muted))]">{formatValue(change.old)}</span>{' '}
              → {formatValue(change.new)}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-[rgb(var(--color-text-muted))]">
          Detail perubahan tidak tercatat untuk entri lama ini.
        </p>
      )}
    </Card>
  );
}
