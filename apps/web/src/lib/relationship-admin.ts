import { request } from './works';
import type { RelationshipLabel } from './relationships';

/**
 * Client tambah/edit/hapus relationship berlabel (v1.7.8) — PRIVAT,
 * hanya untuk build privat. Hanya diimpor CharacterRelationshipAdmin
 * (komponen privat yang dirender router privat lewat prop di
 * CharacterDetail), tidak boleh masuk bundle publik.
 */
export function addCharacterRelationship(
  characterId: string,
  body: { toCharacterId: string; label: RelationshipLabel; description?: string | null },
): Promise<{ id: string; type: string; label: string }> {
  return request(`/characters/${characterId}/relationships`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function updateCharacterRelationship(
  characterId: string,
  relId: string,
  body: { label?: RelationshipLabel; description?: string | null },
): Promise<{ id: string; updated: boolean }> {
  return request(`/characters/${characterId}/relationships/${relId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export async function deleteCharacterRelationship(
  characterId: string,
  relId: string,
): Promise<void> {
  await request<void>(`/characters/${characterId}/relationships/${relId}`, {
    method: 'DELETE',
  });
}
