import type { QueryClient } from '@tanstack/react-query';

/**
 * Sinkronisasi cache status favorit (v1.8.9).
 *
 * Bug laporan user 14 Des 2026: toggle favorit di halaman detail
 * karakter, lalu BACK ke daftar — hati tampil kosong (harus diklik
 * ulang). Server SUDAH menyimpan (PATCH + GET teruji di API v1.8.4),
 * tapi mutasi lama hanya `invalidateQueries`: query daftar yang sedang
 * tidak aktif hanya ditandai usang, tidak di-refetch. Saat BACK,
 * daftar me-mount ulang dan menampilkan cache lama (isFavorite=0)
 * selama refetch berjalan — user melihat hati kosong.
 *
 * Perbaikan: toggle favorit kini meng-update SEMUA cache yang
 * menampilkan status itu secara sinkron (optimistic) — query detail
 * + semua query list di bawah prefix yang sama (daftar, filter
 * Favorit, Dasbor "Karakter Favorit" / "Pemeran Favorit") — lalu
 * invalidasi saat selesai untuk mengonfirmasi kebenaran server.
 * Rollback mengembalikan snapshot bila PATCH gagal.
 */

type FavoriteItem = { id: string; isFavorite?: number };

type ListPageLike = {
  items?: FavoriteItem[];
  [key: string]: unknown;
};

function mapPageFavorite(page: unknown, id: string, value: number): unknown {
  if (typeof page !== 'object' || page === null) return page;
  const items = (page as ListPageLike).items;
  if (!Array.isArray(items)) return page;
  if (!items.some((item) => item.id === id)) return page;
  return {
    ...(page as Record<string, unknown>),
    items: items.map((item) => (item.id === id ? { ...item, isFavorite: value } : item)),
  };
}

function applyFavoriteOptimistic(
  queryClient: QueryClient,
  detailKey: readonly unknown[],
  listPrefix: readonly unknown[],
  id: string,
  isFavorite: boolean,
): () => void {
  const value = isFavorite ? 1 : 0;
  const previousDetail = queryClient.getQueryData(detailKey);
  const previousLists = queryClient.getQueriesData({ queryKey: listPrefix });

  const detail = queryClient.getQueryData(detailKey) as FavoriteItem | undefined;
  if (detail !== undefined) {
    queryClient.setQueryData(detailKey, { ...detail, isFavorite: value });
  }
  for (const [key, data] of previousLists) {
    queryClient.setQueryData(key, mapPageFavorite(data, id, value));
  }

  return () => {
    queryClient.setQueryData(detailKey, previousDetail);
    for (const [key, data] of previousLists) {
      queryClient.setQueryData(key, data);
    }
  };
}

/** Update sinkron cache favorit satu karakter (detail + semua list). */
export function applyCharacterFavoriteOptimistic(
  queryClient: QueryClient,
  id: string,
  isFavorite: boolean,
): () => void {
  return applyFavoriteOptimistic(queryClient, ['character', id], ['characters'], id, isFavorite);
}

/** Update sinkron cache favorit satu pemeran (detail + semua list). */
export function applyPersonFavoriteOptimistic(
  queryClient: QueryClient,
  id: string,
  isFavorite: boolean,
): () => void {
  return applyFavoriteOptimistic(queryClient, ['person', id], ['persons'], id, isFavorite);
}

/** Invalidasi pasca-toggle karakter: detail + semua list karakter. */
export function invalidateCharacterFavorite(queryClient: QueryClient, id: string): void {
  void queryClient.invalidateQueries({ queryKey: ['character', id] });
  void queryClient.invalidateQueries({ queryKey: ['characters'] });
}

/** Invalidasi pasca-toggle pemeran: detail + semua list pemeran. */
export function invalidatePersonFavorite(queryClient: QueryClient, id: string): void {
  void queryClient.invalidateQueries({ queryKey: ['person', id] });
  void queryClient.invalidateQueries({ queryKey: ['persons'] });
}
