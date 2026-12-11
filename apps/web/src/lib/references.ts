import { request } from './works';

// Link baca karya (external_references) + kesehatan link (v1.7.6) —
// client PRIVAT, hanya diimpor komponen yang disuntik router privat
// (bagian Link baca WorkDetail + hasil resolve halaman Pembaruan),
// jadi endpoint-nya tidak masuk bundle publik.

export interface WorkReference {
  id: string;
  entityType: string;
  entityId: string;
  label: string;
  url: string;
  createdAt: number;
  updatedAt: number;
}

export type LinkHealthStatus = 'alive' | 'dead' | 'unknown';

export interface LinkHealth {
  status: LinkHealthStatus;
  reason: string;
}

export function listWorkReferences(workId: string): Promise<{ items: WorkReference[] }> {
  return request<{ items: WorkReference[] }>(`/works/${encodeURIComponent(workId)}/references`);
}

/** Idempoten per URL di server: URL yang sudah ada dikembalikan apa adanya. */
export function addWorkReference(
  workId: string,
  input: { label: string; url: string },
): Promise<WorkReference> {
  return request<WorkReference>(`/works/${encodeURIComponent(workId)}/references`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
}

export function deleteWorkReference(workId: string, refId: string): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(
    `/works/${encodeURIComponent(workId)}/references/${encodeURIComponent(refId)}`,
    { method: 'DELETE' },
  );
}

/**
 * Cek kesehatan link. 403/bot-check = "unknown" (tidak bisa dicek),
 * BUKAN mati — yang mati hanya kegagalan jelas (404/5xx/DNS/timeout).
 */
export async function checkLinksHealth(urls: string[]): Promise<Record<string, LinkHealth>> {
  const data = await request<{
    results: { url: string; status: LinkHealthStatus; reason: string }[];
  }>('/links/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ urls }),
  });
  const map: Record<string, LinkHealth> = {};
  for (const result of data.results) {
    map[result.url] = { status: result.status, reason: result.reason };
  }
  return map;
}

export function linkHealthLabel(health: LinkHealth): string {
  switch (health.status) {
    case 'alive':
      return 'Link hidup';
    case 'dead':
      return 'Link mati';
    case 'unknown':
      return 'Tidak bisa dicek';
  }
}
