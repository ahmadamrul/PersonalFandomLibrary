import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, FolderOpen, SearchX } from 'lucide-react';
import {
  getCollection,
  listCollections,
  type Collection,
  type CollectionItem,
} from '../lib/works';
import {
  formatCharacterStatusLabel,
  formatLabel,
  formatMediaCountryLabel,
  formatWorkStatusLabel,
} from '../lib/labels';
import { resolveCoverSrc, resolvePortraitSrc } from '../lib/covers';
import { Button, Card, EmptyState, PageHeader } from '../components/ui';

/**
 * Halaman Koleksi (v1.8.0, upgrade tampilan v1.8.1) — daftar kartu
 * kolase thumbnail + detail grid item.
 *
 * Halaman ini sendiri hanya-baca: kontrol CRUD (buat/edit/hapus
 * koleksi, tambah/hapus/urutan item) di-inject router privat lewat
 * prop `admin` (pola galeri), jadi kode admin tidak masuk bundle
 * publik dan mode normal bersih tanpa kontrol hapus.
 *
 * Kontrak item dari API: {id (baris koleksi), entityType, entityId,
 * title, mediaType, status, coverPath, portraitPath, missing}.
 * Halaman ini sengaja defensif terhadap data kosong/aneh (item bentuk
 * lama tanpa title/mediaType, entity terhapus, field bukan string):
 * tidak ada satu pun field yang diasumsikan ada, jadi data buruk
 * menghasilkan fallback jujur, bukan crash halaman blank.
 */

/** Rute detail per entityType item koleksi (sesuai router.tsx).
 *  Tipe tak dikenal / entity hilang -> null (kartu tanpa tautan). */
const ENTITY_ROUTES: Record<string, string> = {
  work: '/library',
  works: '/library',
  character: '/characters',
  characters: '/characters',
  person: '/persons',
  persons: '/persons',
  universe: '/universes',
  universes: '/universes',
  location: '/locations',
  locations: '/locations',
  organization: '/organizations',
  organizations: '/organizations',
  event: '/events',
  events: '/events',
  wiki: '/wiki',
  wiki_page: '/wiki',
  wiki_pages: '/wiki',
  note: '/notes',
  notes: '/notes',
  theory: '/theories',
  theories: '/theories',
  discussion: '/discussions',
  discussions: '/discussions',
};

const ENTITY_LABELS_ID: Record<string, string> = {
  work: 'Karya',
  works: 'Karya',
  character: 'Karakter',
  characters: 'Karakter',
  person: 'Pemeran',
  persons: 'Pemeran',
  universe: 'Universe',
  universes: 'Universe',
  location: 'Lokasi',
  locations: 'Lokasi',
  organization: 'Organisasi',
  organizations: 'Organisasi',
  event: 'Event',
  events: 'Event',
  wiki: 'Halaman Wiki',
  wiki_page: 'Halaman Wiki',
  wiki_pages: 'Halaman Wiki',
  note: 'Catatan',
  notes: 'Catatan',
  theory: 'Teori',
  theories: 'Teori',
  discussion: 'Diskusi',
  discussions: 'Diskusi',
};

/** Cincin fokus keyboard yang terlihat di tema terang maupun gelap. */
const FOCUS_RING =
  'rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-[rgb(var(--color-background))]';

export interface CollectionsAdminRenderers {
  /** Aksi utama daftar (tombol Buat Koleksi + form-nya). */
  renderListActions?: () => ReactNode;
  /** Panel admin detail: toggle Edit, form edit/hapus, tambah item. */
  renderDetailAdmin?: (props: {
    collection: Collection;
    items: CollectionItem[];
    editMode: boolean;
    setEditMode: (next: boolean) => void;
  }) => ReactNode;
  /** Aksi per item di mode Edit (hapus, naik/turun). */
  renderItemActions?: (props: {
    collection: Collection;
    items: CollectionItem[];
    item: CollectionItem;
    index: number;
    editMode: boolean;
  }) => ReactNode;
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function itemHref(item: CollectionItem): string | null {
  const entityType = asText(item.entityType);
  const entityId = asText(item.entityId);
  if (item.missing || !entityType || !entityId) return null;
  const base = ENTITY_ROUTES[entityType];
  if (!base) return null;
  return `${base}/${encodeURIComponent(entityId)}`;
}

function itemTitle(item: CollectionItem): string {
  const title = asText(item.title);
  if (title) return title;
  const entityType = asText(item.entityType);
  const label = entityType
    ? (ENTITY_LABELS_ID[entityType] ?? formatLabel(entityType, 'Item'))
    : 'Item';
  return item.missing ? `${label} (sudah dihapus)` : `${label} (tanpa judul)`;
}

/** Baris label kecil di bawah judul: tipe media (karya) / jenis entity,
 *  lalu status bila ada. Semua lewat helper aman null. */
function itemSubtitle(item: CollectionItem): string {
  const parts: string[] = [];
  const mediaType = asText(item.mediaType);
  const entityType = asText(item.entityType);
  const status = asText(item.status);
  if (mediaType) {
    parts.push(formatMediaCountryLabel(mediaType, asText(item.country)));
  } else if (entityType) {
    parts.push(ENTITY_LABELS_ID[entityType] ?? formatLabel(entityType));
  }
  if (status) {
    // Status karya (planned/completed/...) diterjemahkan; status
    // karakter bebas (Hidup/alive) lewat helper karakter.
    parts.push(
      mediaType ? formatWorkStatusLabel(status) : formatCharacterStatusLabel(status),
    );
  }
  return parts.join(' · ');
}

function initials(title: string): string {
  return title
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}

/** Thumbnail kotak kecil: lazy-load, ukuran tetap (tanpa layout shift),
 *  alt bermakna, dan fallback inisial bila gambar gagal dimuat. */
function ItemThumbnail({
  item,
  title,
  className = 'h-16 w-16 shrink-0',
  decorative = false,
}: {
  item: CollectionItem;
  title: string;
  className?: string;
  /** Kolase kartu: gambar dekoratif (judul koleksi sudah terbaca). */
  decorative?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const src = resolveCoverSrc(asText(item.coverPath)) ?? resolvePortraitSrc(asText(item.portraitPath));
  const entityType = asText(item.entityType);
  const alt =
    entityType === 'character' ||
    entityType === 'characters' ||
    entityType === 'person' ||
    entityType === 'persons'
      ? `Foto ${title}`
      : `Cover ${title}`;

  if (!src || failed) {
    return (
      <div
        role={decorative ? undefined : 'img'}
        aria-label={decorative ? undefined : alt}
        aria-hidden={decorative || undefined}
        className={`flex items-center justify-center rounded bg-muted text-lg font-bold text-[rgb(var(--color-text-muted))] ${className}`}
      >
        {initials(title)}
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={decorative ? '' : alt}
      width={64}
      height={64}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`rounded bg-muted object-cover ${className}`}
    />
  );
}

function CollectionItemCard({ item }: { item: CollectionItem }) {
  const title = itemTitle(item);
  const subtitle = itemSubtitle(item);
  const href = itemHref(item);

  const card = (
    <Card
      className={
        href
          ? 'h-full overflow-hidden p-0 transition-shadow hover:shadow-md'
          : 'h-full overflow-hidden border-dashed p-0 opacity-80'
      }
    >
      <ItemThumbnail item={item} title={title} className="aspect-square w-full" />
      <div className="p-3">
        <p className="line-clamp-2 break-words font-medium leading-snug">{title}</p>
        {subtitle !== '' && (
          <p className="mt-1 break-words text-sm text-[rgb(var(--color-text-muted))]">
            {subtitle}
          </p>
        )}
        {item.missing && (
          <p className="mt-1 text-xs text-[rgb(var(--color-text-muted))]">
            Sudah tidak ada di library.
          </p>
        )}
      </div>
    </Card>
  );

  if (!href) return card;
  return (
    <Link to={href} className={`block h-full ${FOCUS_RING}`}>
      {card}
    </Link>
  );
}

/** Item awal untuk kolase kartu daftar — defensif terhadap bentuk
 *  API: thumbnails/previewItems/items, atau satu thumbnailPath. */
function collageItems(collection: Collection): CollectionItem[] {
  const candidates = [collection.thumbnails, collection.previewItems, collection.items];
  for (const candidate of candidates) {
    if (Array.isArray(candidate) && candidate.length > 0) {
      return candidate
        .filter((item): item is CollectionItem => item !== null && typeof item === 'object')
        .slice(0, 4);
    }
  }
  const single = asText(collection.thumbnailPath) ?? asText(collection.coverPath);
  if (single) {
    return [{ id: 'thumbnail', title: collection.name, coverPath: single }];
  }
  return [];
}

/** Kolase 2x2 cover item (kotak, lazy-load); slot kosong/ tanpa
 *  cover jadi placeholder inisial judul koleksi. */
function CollectionCollage({ collection, name }: { collection: Collection; name: string }) {
  const items = collageItems(collection);
  const slots: Array<CollectionItem | null> = [0, 1, 2, 3].map(
    (index) => items[index] ?? null,
  );
  return (
    <div
      className="grid aspect-[2/1] grid-cols-4 gap-0.5 overflow-hidden rounded-t-lg bg-muted"
      aria-hidden="true"
    >
      {slots.map((item, index) =>
        item ? (
          <ItemThumbnail
            key={asText(item.id) ?? index}
            item={item}
            title={itemTitle(item)}
            className="h-full w-full rounded-none"
            decorative
          />
        ) : (
          <div
            key={`kosong-${index}`}
            className="flex h-full w-full items-center justify-center bg-muted text-lg font-bold text-[rgb(var(--color-text-muted))]"
          >
            {index === 0 && items.length === 0 ? initials(name) : ''}
          </div>
        ),
      )}
    </div>
  );
}

/** Skeleton loading berbentuk sama dengan grid kartu aslinya, supaya
 *  halaman tidak melompat saat data datang. Token warna tema dipakai
 *  agar tetap bagus di dark mode. */
function CollectionsSkeleton({ label }: { label: string }) {
  return (
    <div aria-busy="true">
      <span role="status" className="sr-only">
        {label}
      </span>
      <div
        aria-hidden="true"
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      >
        {Array.from({ length: 6 }, (_, index) => (
          <div
            key={index}
            className="flex items-center gap-3 rounded-lg border border-[rgb(var(--color-border))] bg-surface p-4 shadow-sm"
          >
            <div className="h-16 w-16 shrink-0 rounded bg-muted motion-safe:animate-pulse" />
            <div className="min-w-0 flex-1">
              <div className="h-4 w-3/4 rounded bg-muted motion-safe:animate-pulse" />
              <div className="mt-2 h-3 w-1/2 rounded bg-muted motion-safe:animate-pulse" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function errorStatus(error: unknown): number | null {
  if (error instanceof Error) {
    const status = (error as Error & { status?: unknown }).status;
    if (typeof status === 'number') return status;
  }
  return null;
}

function CollectionList() {
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['collections'],
    queryFn: listCollections,
  });

  if (isPending) {
    return <CollectionsSkeleton label="Memuat koleksi…" />;
  }

  if (isError) {
    return (
      <EmptyState
        title="Gagal memuat koleksi"
        description="Koleksimu belum bisa dimuat. Periksa koneksi ke server, lalu coba lagi."
        action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
      />
    );
  }

  const collections = Array.isArray(data) ? data.filter(Boolean) : [];

  if (collections.length === 0) {
    return (
      <EmptyState
        icon={<FolderOpen className="h-8 w-8" aria-hidden="true" />}
        title="Belum ada koleksi"
        description="Buat koleksi untuk mengelompokkan judul favorit kamu."
      />
    );
  }

  return (
    <ul className="grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
      {collections.map((collection, index) => {
        const name = asText(collection.name) ?? 'Koleksi (tanpa nama)';
        const description = asText(collection.description);
        const itemCount =
          typeof collection.itemCount === 'number' && Number.isFinite(collection.itemCount)
            ? collection.itemCount
            : Array.isArray(collection.workIds)
              ? collection.workIds.length
              : 0;
        return (
          <li key={asText(collection.id) ?? `koleksi-${index}`}>
            <Link
              to={`/collections/${encodeURIComponent(String(collection.id ?? ''))}`}
              className={`block h-full ${FOCUS_RING}`}
            >
              <Card className="h-full overflow-hidden p-0 transition-shadow hover:shadow-md">
                <CollectionCollage collection={collection} name={name} />
                <div className="p-4">
                  <p className="line-clamp-2 break-words font-medium">{name}</p>
                  {description && (
                    <p className="mt-1 line-clamp-2 break-words text-sm text-[rgb(var(--color-text-muted))]">
                      {description}
                    </p>
                  )}
                  <p className="mt-3 text-sm text-[rgb(var(--color-text-muted))]">
                    {itemCount} item
                  </p>
                </div>
              </Card>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function CollectionDetail({
  id,
  admin,
}: {
  id: string;
  admin?: CollectionsAdminRenderers;
}) {
  const [editMode, setEditMode] = useState(false);
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ['collection', id],
    queryFn: () => getCollection(id),
  });

  if (isPending) {
    return (
      <div>
        <div aria-hidden="true" className="mb-6">
          <div className="h-8 w-56 max-w-full rounded bg-muted motion-safe:animate-pulse" />
          <div className="mt-2 h-4 w-80 max-w-full rounded bg-muted motion-safe:animate-pulse" />
        </div>
        <CollectionsSkeleton label="Memuat isi koleksi…" />
      </div>
    );
  }

  if (isError || !data) {
    // 404 dibedakan dari error lain: pesannya ramah, tanpa membocorkan
    // pesan mentah API berbahasa Inggris ke user.
    if (errorStatus(error) === 404) {
      return (
        <EmptyState
          icon={<SearchX className="h-8 w-8" aria-hidden="true" />}
          title="Koleksi tidak ditemukan"
          description="Koleksi ini mungkin sudah dihapus, atau tautannya salah. Koleksi lainmu tetap aman."
          action={
            <Link to="/collections" className={FOCUS_RING}>
              <Button>Kembali ke Koleksi</Button>
            </Link>
          }
        />
      );
    }
    return (
      <EmptyState
        title="Gagal memuat koleksi"
        description="Isi koleksi ini belum bisa dimuat. Periksa koneksi ke server, lalu coba lagi."
        action={
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button onClick={() => void refetch()}>Coba lagi</Button>
            <Link to="/collections" className={FOCUS_RING}>
              <Button variant="ghost">Kembali ke Koleksi</Button>
            </Link>
          </div>
        }
      />
    );
  }

  const items = (Array.isArray(data.items) ? data.items : []).filter(
    (item): item is CollectionItem =>
      item !== null && typeof item === 'object',
  );
  const name = asText(data.name) ?? 'Koleksi (tanpa nama)';
  const description = asText(data.description) ?? undefined;

  return (
    <div>
      <PageHeader
        title={name}
        description={description}
        actions={
          <Link to="/collections" className={FOCUS_RING}>
            <Button variant="ghost">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Semua Koleksi
            </Button>
          </Link>
        }
      />
      <p className="-mt-2 mb-4 text-sm text-[rgb(var(--color-text-muted))]">
        {items.length} item
        {typeof data.itemCount === 'number' &&
        Number.isFinite(data.itemCount) &&
        data.itemCount !== items.length
          ? ` dari ${data.itemCount} total`
          : ''}
      </p>

      {admin?.renderDetailAdmin?.({
        collection: data,
        items,
        editMode,
        setEditMode,
      })}

      {items.length === 0 ? (
        <EmptyState
          icon={<FolderOpen className="h-8 w-8" aria-hidden="true" />}
          title="Koleksi ini masih kosong"
          description="Belum ada item di dalam koleksi ini."
        />
      ) : (
        <ul className="grid list-none gap-4 p-0 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((item, index) => (
            <li
              key={
                asText(item.id) ??
                `${asText(item.entityType) ?? 'item'}-${asText(item.entityId) ?? index}`
              }
            >
              <CollectionItemCard item={item} />
              {editMode &&
                admin?.renderItemActions?.({
                  collection: data,
                  items,
                  item,
                  index,
                  editMode,
                })}
            </li>
          ))}
        </ul>
      )}

    </div>
  );
}

export default function Collections({
  admin,
}: {
  admin?: CollectionsAdminRenderers;
} = {}) {
  const { id } = useParams<{ id: string }>();

  if (id) {
    return <CollectionDetail id={id} admin={admin} />;
  }

  return (
    <div>
      <PageHeader
        title="Koleksi"
        description="Kumpulan judul yang kamu kurasi sendiri."
        actions={admin?.renderListActions?.()}
      />
      <CollectionList />
    </div>
  );
}
