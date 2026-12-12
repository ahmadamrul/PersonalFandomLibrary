import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  addCollectionItem,
  createCollection,
  deleteCollection,
  removeCollectionItem,
  reorderCollectionItems,
  updateCollection,
} from '../lib/collections';
import type { Collection, CollectionItem } from '../lib/works';
import { searchAll } from '../lib/tracking';
import { formatLabel } from '../lib/labels';
import { Button, Card, Input } from './ui';

/**
 * Admin Koleksi (v1.8.1) — HANYA diimpor router privat dan di-inject
 * ke halaman Collections lewat prop `admin`, jadi kontrol CRUD ini
 * tidak masuk bundle publik. Mode normal bersih; semua kontrol
 * muncul di mode Edit (tombol Buat Koleksi di daftar adalah aksi
 * utama halaman privat).
 */

const ENTITY_LABELS: Record<string, string> = {
  work: 'Karya',
  character: 'Karakter',
  person: 'Pemeran',
};

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function useInvalidateCollections(collectionId?: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ['collections'] });
    if (collectionId) {
      void queryClient.invalidateQueries({ queryKey: ['collection', collectionId] });
    }
  };
}

/* ------------------------------------------------------------------ */
/* Buat koleksi (daftar)                                               */
/* ------------------------------------------------------------------ */

export function CollectionCreateButton() {
  const navigate = useNavigate();
  const invalidate = useInvalidateCollections();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: () =>
      createCollection({
        name: name.trim(),
        description: description.trim() || null,
      }),
    onSuccess: (created) => {
      invalidate();
      setOpen(false);
      setName('');
      setDescription('');
      if (created?.id) navigate(`/collections/${encodeURIComponent(created.id)}`);
    },
    onError: (mutationError) =>
      setError(errorText(mutationError, 'Gagal membuat koleksi.')),
  });

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" aria-hidden="true" /> Buat Koleksi
      </Button>
    );
  }

  return (
    <Card className="w-full max-w-md text-left">
      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (!name.trim()) {
            setError('Judul koleksi wajib diisi.');
            return;
          }
          setError(null);
          mutation.mutate();
        }}
        className="space-y-3"
      >
        <div>
          <label htmlFor="collection-new-name" className="mb-1 block text-sm font-medium">
            Judul koleksi *
          </label>
          <Input
            id="collection-new-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Mis. Watchlist dracin"
            autoFocus
          />
        </div>
        <div>
          <label
            htmlFor="collection-new-description"
            className="mb-1 block text-sm font-medium"
          >
            Deskripsi
          </label>
          <Input
            id="collection-new-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Opsional"
          />
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <div className="flex gap-2">
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Membuat…' : 'Buat Koleksi'}
          </Button>
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            Batal
          </Button>
        </div>
      </form>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Tambah item lewat pencarian karya/karakter/pemeran                  */
/* ------------------------------------------------------------------ */

function AddItemSearch({
  collection,
  items,
}: {
  collection: Collection;
  items: CollectionItem[];
}) {
  const invalidate = useInvalidateCollections(collection.id);
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const searchQuery = useQuery({
    queryKey: ['collection-add-search', debounced],
    queryFn: () => searchAll({ q: debounced, limit: 20 }),
    enabled: debounced.length > 0,
  });
  const results = (searchQuery.data?.results ?? []).filter((result) =>
    ['work', 'character', 'person'].includes(result.entityType),
  );
  const existingKeys = new Set(
    items.map((item) => `${item.entityType ?? ''}:${item.entityId ?? ''}`),
  );

  const mutation = useMutation({
    mutationFn: (input: { entityType: string; entityId: string; title: string }) =>
      addCollectionItem(collection.id, input),
    onSuccess: (_data, input) => {
      invalidate();
      setError(null);
      setNotice(`"${input.title}" ditambahkan ke koleksi.`);
    },
    onError: (mutationError) => {
      setNotice(null);
      // Duplikat ditolak API — tampilkan pesannya apa adanya (ramah).
      setError(errorText(mutationError, 'Gagal menambahkan item.'));
    },
  });

  return (
    <div>
      <label htmlFor="collection-add-search" className="mb-1 block text-sm font-medium">
        Tambah item
      </label>
      <Input
        id="collection-add-search"
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Cari karya, karakter, atau pemeran…"
        aria-label="Cari karya, karakter, atau pemeran untuk ditambah"
      />
      {debounced.length > 0 && (
        <ul
          className="mt-2 max-h-64 divide-y divide-[rgb(var(--color-border))] overflow-y-auto rounded-md border border-[rgb(var(--color-border))]"
          aria-label="Hasil pencarian"
        >
          {searchQuery.isPending ? (
            <li className="px-3 py-2 text-sm text-[rgb(var(--color-text-muted))]">
              Mencari…
            </li>
          ) : results.length === 0 ? (
            <li className="px-3 py-2 text-sm text-[rgb(var(--color-text-muted))]">
              Tidak ada hasil untuk "{debounced}".
            </li>
          ) : (
            results.map((result) => {
              const already = existingKeys.has(`${result.entityType}:${result.id}`);
              return (
                <li
                  key={`${result.entityType}-${result.id}`}
                  className="flex items-center gap-2 px-3 py-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{result.title}</span>
                    <span className="block text-xs text-[rgb(var(--color-text-muted))]">
                      {ENTITY_LABELS[result.entityType] ?? formatLabel(result.entityType)}
                    </span>
                  </span>
                  <Button
                    variant="ghost"
                    className="px-2 py-1 text-xs"
                    disabled={already || mutation.isPending}
                    aria-label={`Tambah ${result.title} ke koleksi`}
                    onClick={() =>
                      mutation.mutate({
                        entityType: result.entityType,
                        entityId: result.id,
                        title: result.title,
                      })
                    }
                  >
                    {already ? 'Sudah ada' : 'Tambah'}
                  </Button>
                </li>
              );
            })
          )}
        </ul>
      )}
      {notice && (
        <p role="status" className="mt-2 text-sm text-emerald-700 dark:text-emerald-300">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Panel admin detail: toggle Edit + edit/hapus + tambah item          */
/* ------------------------------------------------------------------ */

export function CollectionDetailAdmin({
  collection,
  items,
  editMode,
  setEditMode,
}: {
  collection: Collection;
  items: CollectionItem[];
  editMode: boolean;
  setEditMode: (next: boolean) => void;
}) {
  const navigate = useNavigate();
  const invalidate = useInvalidateCollections(collection.id);
  const [name, setName] = useState(collection.name ?? '');
  const [description, setDescription] = useState(collection.description ?? '');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(collection.name ?? '');
    setDescription(collection.description ?? '');
  }, [collection.id, collection.name, collection.description]);

  const updateMutation = useMutation({
    mutationFn: () =>
      updateCollection(collection.id, {
        name: name.trim(),
        description: description.trim() || null,
      }),
    onSuccess: () => {
      invalidate();
      setError(null);
    },
    onError: (mutationError) =>
      setError(errorText(mutationError, 'Gagal menyimpan koleksi.')),
  });

  const deleteMutation = useMutation({
    mutationFn: () => deleteCollection(collection.id),
    onSuccess: () => {
      invalidate();
      navigate('/collections');
    },
    onError: (mutationError) =>
      setError(errorText(mutationError, 'Gagal menghapus koleksi.')),
  });

  if (!editMode) {
    return (
      <div className="mb-4">
        <Button variant="ghost" onClick={() => setEditMode(true)}>
          <Pencil className="h-4 w-4" aria-hidden="true" /> Edit
        </Button>
      </div>
    );
  }

  return (
    <Card className="mb-6 space-y-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Edit Koleksi</h2>
        <Button variant="ghost" onClick={() => setEditMode(false)}>
          Selesai
        </Button>
      </div>

      <form
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          if (!name.trim()) {
            setError('Judul koleksi wajib diisi.');
            return;
          }
          updateMutation.mutate();
        }}
        className="space-y-3"
      >
        <div>
          <label htmlFor="collection-edit-name" className="mb-1 block text-sm font-medium">
            Judul koleksi *
          </label>
          <Input
            id="collection-edit-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div>
          <label
            htmlFor="collection-edit-description"
            className="mb-1 block text-sm font-medium"
          >
            Deskripsi
          </label>
          <Input
            id="collection-edit-description"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        <Button type="submit" disabled={updateMutation.isPending}>
          {updateMutation.isPending ? 'Menyimpan…' : 'Simpan Perubahan'}
        </Button>
      </form>

      <AddItemSearch collection={collection} items={items} />

      <div className="border-t border-[rgb(var(--color-border))] pt-4">
        {confirmDelete ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm">
              Hapus koleksi "{collection.name}"? Item di dalamnya tidak ikut terhapus dari
              library.
            </p>
            <Button
              variant="danger"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate()}
            >
              {deleteMutation.isPending ? 'Menghapus…' : 'Ya, Hapus Koleksi'}
            </Button>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Batal
            </Button>
          </div>
        ) : (
          <Button variant="danger" onClick={() => setConfirmDelete(true)}>
            <Trash2 className="h-4 w-4" aria-hidden="true" /> Hapus Koleksi
          </Button>
        )}
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Aksi per item: hapus + urutan naik/turun                            */
/* ------------------------------------------------------------------ */

export function CollectionItemActions({
  collection,
  items,
  item,
  index,
}: {
  collection: Collection;
  items: CollectionItem[];
  item: CollectionItem;
  index: number;
}) {
  const invalidate = useInvalidateCollections(collection.id);
  const [error, setError] = useState<string | null>(null);
  const title = item.title ?? 'Item';

  const removeMutation = useMutation({
    mutationFn: () => removeCollectionItem(collection.id, item.id),
    onSuccess: invalidate,
    onError: (mutationError) =>
      setError(errorText(mutationError, 'Gagal menghapus item.')),
  });

  const reorderMutation = useMutation({
    mutationFn: (itemIds: string[]) => reorderCollectionItems(collection.id, itemIds),
    onSuccess: invalidate,
    onError: (mutationError) => {
      setError(errorText(mutationError, 'Gagal mengubah urutan item.'));
      invalidate();
    },
  });

  function move(direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= items.length) return;
    const ids = items.map((candidate) => candidate.id);
    const [moved] = ids.splice(index, 1);
    if (!moved) return;
    ids.splice(target, 0, moved);
    reorderMutation.mutate(ids);
  }

  return (
    <div className="mt-2">
      <div className="flex flex-wrap gap-1.5">
        <Button
          variant="ghost"
          className="px-2 py-1 text-xs"
          disabled={index === 0 || reorderMutation.isPending}
          aria-label={`Naikkan ${title}`}
          onClick={() => move(-1)}
        >
          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" /> Naik
        </Button>
        <Button
          variant="ghost"
          className="px-2 py-1 text-xs"
          disabled={index >= items.length - 1 || reorderMutation.isPending}
          aria-label={`Turunkan ${title}`}
          onClick={() => move(1)}
        >
          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /> Turun
        </Button>
        <Button
          variant="danger"
          className="px-2 py-1 text-xs"
          disabled={removeMutation.isPending}
          aria-label={`Hapus ${title} dari koleksi`}
          onClick={() => removeMutation.mutate()}
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Hapus
        </Button>
      </div>
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
