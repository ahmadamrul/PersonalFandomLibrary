import { request, type Collection, type CollectionItem } from './works';

/**
 * Client CRUD Koleksi (v1.8.1) — hanya diimpor komponen admin privat
 * (components/CollectionsAdmin.tsx via router privat), tidak masuk
 * bundle publik. Bentuk API yang diasumsikan (koordinator/API builder
 * menyelaraskan):
 * - POST   /api/collections                     {name, description?} -> Collection
 * - PATCH  /api/collections/:id                 {name?, description?} -> Collection
 * - DELETE /api/collections/:id                 -> 204
 * - POST   /api/collections/:id/items           {entityType, entityId} -> item
 *          (duplikat ditolak API, mis. 409 + pesan ramah)
 * - DELETE /api/collections/:id/items/:itemId   -> 204
 * - PATCH  /api/collections/:id/items/reorder   {itemIds: string[]} -> Collection
 * - GET    /api/collections                     -> Collection[] + itemCount
 *          + thumbnails item awal untuk kolase kartu
 */

export interface CollectionInput {
  name: string;
  description?: string | null;
}

export function createCollection(input: CollectionInput): Promise<Collection> {
  return request<Collection>('/collections', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function updateCollection(
  id: string,
  input: Partial<CollectionInput>,
): Promise<Collection> {
  return request<Collection>(`/collections/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function deleteCollection(id: string): Promise<void> {
  await request<void>(`/collections/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function addCollectionItem(
  collectionId: string,
  input: { entityType: string; entityId: string },
): Promise<CollectionItem> {
  return request<CollectionItem>(`/collections/${encodeURIComponent(collectionId)}/items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export async function removeCollectionItem(
  collectionId: string,
  itemId: string,
): Promise<void> {
  await request<void>(
    `/collections/${encodeURIComponent(collectionId)}/items/${encodeURIComponent(itemId)}`,
    { method: 'DELETE' },
  );
}

export function reorderCollectionItems(
  collectionId: string,
  itemIds: string[],
): Promise<Collection> {
  return request<Collection>(`/collections/${encodeURIComponent(collectionId)}/items/reorder`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ itemIds }),
  });
}
