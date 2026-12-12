import { useQuery } from '@tanstack/react-query';
import { listUniverses, useWorkOptions } from './knowledge';
import { request } from './works';
import { formatLabel } from './labels';

/**
 * Tipe + API client Fase 7 (Knowledge Graph).
 *
 * Kontrak API: GET /api/graph?workId=&universeId=&depth=1|2&limit= dan
 * GET /api/graph/character/:id (ego-graph). Respons:
 * { nodes: [{ id, type, label, workId? }], edges: [{ id, from, to, type, label? }] }
 *
 * Layout graph TIDAK memakai library visualisasi: posisi node dihitung
 * deterministik dari id (hash) dan dikelompokkan per tipe dalam cincin
 * konsentris, jadi tidak pernah bergetar/berubah tiap render.
 */

export type GraphNodeType =
  | 'work'
  | 'character'
  | 'universe'
  | 'location'
  | 'organization'
  | 'event'
  | 'note'
  | 'theory'
  | 'discussion';

export interface GraphNode {
  id: string;
  type: GraphNodeType;
  label: string;
  workId?: string | null;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  type: string;
  label?: string | null;
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface GraphParams {
  workId?: string;
  universeId?: string;
  depth?: 1 | 2;
  limit?: number;
}

export function getGraph(params: GraphParams = {}): Promise<GraphData> {
  const search = new URLSearchParams();
  if (params.workId) search.set('workId', params.workId);
  if (params.universeId) search.set('universeId', params.universeId);
  if (params.depth !== undefined) search.set('depth', String(params.depth));
  if (params.limit !== undefined) search.set('limit', String(params.limit));
  const query = search.toString();
  return request<GraphData>(`/graph${query ? `?${query}` : ''}`);
}

export function getCharacterGraph(characterId: string): Promise<GraphData> {
  return request<GraphData>(`/graph/character/${encodeURIComponent(characterId)}`);
}

export function useGraph(params: GraphParams, enabled = true) {
  return useQuery({
    queryKey: ['graph', params],
    queryFn: () => getGraph(params),
    enabled,
  });
}

export function useCharacterGraph(characterId: string | null) {
  return useQuery({
    queryKey: ['graph', 'character', characterId],
    queryFn: () => getCharacterGraph(characterId ?? ''),
    enabled: Boolean(characterId),
  });
}

/** Hook bersama: opsi works + universes untuk filter Graph. */
export function useGraphFilterOptions() {
  const worksQuery = useWorkOptions();
  const universesQuery = useQuery({
    queryKey: ['universes', 'options'],
    queryFn: () => listUniverses({ limit: 100 }),
    staleTime: 5 * 60 * 1000,
  });
  return { worksQuery, universesQuery };
}

/* ------------------------------------------------------------------ */
/* Warna + label per tipe node                                         */
/* ------------------------------------------------------------------ */

export const GRAPH_NODE_COLORS: Record<GraphNodeType, string> = {
  work: '#6366f1',
  character: '#10b981',
  universe: '#f59e0b',
  location: '#0ea5e9',
  organization: '#f43f5e',
  event: '#8b5cf6',
  note: '#64748b',
  theory: '#f97316',
  discussion: '#14b8a6',
};

export const GRAPH_NODE_TYPE_LABELS: Record<GraphNodeType, string> = {
  work: 'Karya',
  character: 'Karakter',
  universe: 'Universe',
  location: 'Lokasi',
  organization: 'Organisasi',
  event: 'Event',
  note: 'Catatan',
  theory: 'Teori',
  discussion: 'Diskusi',
};

export function graphNodeColor(type: string): string {
  return (GRAPH_NODE_COLORS as Record<string, string>)[type] ?? '#64748b';
}

export function graphNodeTypeLabel(type: string): string {
  return (GRAPH_NODE_TYPE_LABELS as Record<string, string>)[type] ?? formatLabel(type);
}

const GRAPH_EDGE_TYPE_LABELS: Record<string, string> = {
  belongs_to: 'bagian dari',
  appears_in: 'muncul di',
  participates_in: 'ikut serta di',
  in_universe: 'di semesta',
  about: 'tentang',
  contains: 'berisi',
  relationship: 'berelasi dengan',
};

/** Label Bahasa Indonesia untuk tipe relasi graph; nilai tak dikenal
 *  diteruskan dengan underscore jadi spasi (tidak mentah). */
export function graphEdgeTypeLabel(type: string): string {
  return GRAPH_EDGE_TYPE_LABELS[type] ?? formatLabel(type);
}

/** Route halaman detail untuk sebuah node, bila tipenya punya halaman. */
export function graphNodePath(node: GraphNode): string | null {
  switch (node.type) {
    case 'work':
      return `/library/${node.id}`;
    case 'character':
      return `/characters/${node.id}`;
    case 'universe':
      return `/universes/${node.id}`;
    case 'location':
      return `/locations/${node.id}`;
    case 'organization':
      return `/organizations/${node.id}`;
    case 'event':
      return `/events/${node.id}`;
    case 'note':
      return `/notes/${node.id}`;
    case 'theory':
      return `/theories/${node.id}`;
    case 'discussion':
      return `/discussions/${node.id}`;
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ */
/* Layout force-directed deterministik                               */
/* ------------------------------------------------------------------ */

export interface GraphPosition {
  x: number;
  y: number;
}

/** Hash string sederhana (FNV-1a) — stabil antar render dan antar sesi. */
export function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

const TYPE_RING_ORDER: GraphNodeType[] = [
  'work',
  'character',
  'universe',
  'location',
  'organization',
  'event',
  'note',
  'theory',
  'discussion',
];

/** Jarak minimum antar pusat node — diameter node + ruang label. */
const MIN_NODE_DISTANCE = 100;

/**
 * Hitung posisi node dalam viewBox (default 800x600).
 *
 * Force-directed deterministik (Fruchterman-Reingold):
 * - Posisi awal di lingkaran, urut per tipe lalu label, dengan jitter
 *   dari hash id — stabil antar render dan antar sesi. Bila
 *   `initialPositions` diisi, posisi awal diambil dari sana (warm start:
 *   dipakai "Rapikan" supaya susunan yang sudah dirapikan user tidak
 *   dibuang) — tetap deterministik untuk input yang sama.
 * - Gaya tolak antar node + gaya tarik sepanjang edge + gravitasi ringan
 *   ke tengah, 400 iterasi dengan temperatur mendingin. Tidak ada
 *   randomness: hasil sama untuk input yang sama.
 * - Node fokus (ego-graph) dikunci di tengah dan tidak bergerak.
 * - Posisi dijaga di dalam viewBox dengan margin, dan node tidak boleh
 *   lebih dekat dari MIN_NODE_DISTANCE supaya label tidak bertumpuk.
 */
export function layoutGraph(
  nodes: GraphNode[],
  focusId?: string | null,
  width = 800,
  height = 600,
  edges: GraphEdge[] = [],
  initialPositions?: Map<string, GraphPosition>,
): Map<string, GraphPosition> {
  const positions = new Map<string, GraphPosition>();
  const cx = width / 2;
  const cy = height / 2;
  const margin = 48;

  if (nodes.length === 0) return positions;
  if (focusId) {
    positions.set(focusId, { x: cx, y: cy });
  }

  const moving = nodes.filter((node) => node.id !== focusId);
  if (moving.length === 0) return positions;

  // Urutan awal stabil: per tipe (sesuai TYPE_RING_ORDER), lalu label, lalu id.
  const typeRank = (type: GraphNodeType): number => {
    const index = TYPE_RING_ORDER.indexOf(type);
    return index === -1 ? TYPE_RING_ORDER.length : index;
  };
  const ordered = [...moving].sort(
    (a, b) =>
      typeRank(a.type) - typeRank(b.type) ||
      a.label.localeCompare(b.label) ||
      a.id.localeCompare(b.id),
  );

  // Posisi awal: lingkaran dengan radius 40% sisi terpendek + jitter hash,
  // kecuali node yang sudah punya posisi awal (warm start).
  const startRadius = Math.min(width, height) * 0.38;
  const pos = new Map<string, { x: number; y: number }>();
  ordered.forEach((node, index) => {
    const initial = initialPositions?.get(node.id);
    if (initial) {
      pos.set(node.id, { x: initial.x, y: initial.y });
      return;
    }
    const angle = (index / ordered.length) * Math.PI * 2 + ((hashString(node.id) % 60) / 60) * 0.6;
    pos.set(node.id, {
      x: cx + startRadius * Math.cos(angle),
      y: cy + startRadius * Math.sin(angle) * (height / width),
    });
  });

  const area = width * height;
  const k = Math.sqrt(area / Math.max(nodes.length, 1)) * 0.75;
  const adjacency = new Map<string, string[]>();
  for (const edge of edges) {
    if (!pos.has(edge.from) && edge.from !== focusId) continue;
    if (!pos.has(edge.to) && edge.to !== focusId) continue;
    const list = adjacency.get(edge.from) ?? [];
    list.push(edge.to);
    adjacency.set(edge.from, list);
    const back = adjacency.get(edge.to) ?? [];
    back.push(edge.from);
    adjacency.set(edge.to, back);
  }

  const iterations = 500;
  const repulsionCutoff = 2.5 * k;
  for (let step = 0; step < iterations; step += 1) {
    const temperature = 42 * (1 - step / iterations) + 0.5;
    const disp = new Map<string, { x: number; y: number }>();
    for (const node of ordered) disp.set(node.id, { x: 0, y: 0 });

    // Tolak-menolak antar semua pasangan node (termasuk fokus sebagai jangkar).
    // Hanya dalam radius cutoff, supaya node tidak terus-menerus terdorong
    // ke dinding dan menumpuk di sudut.
    const all = [...ordered];
    if (focusId) {
      const focusNode = nodes.find((node) => node.id === focusId);
      if (focusNode) all.push(focusNode);
    }
    for (let i = 0; i < all.length; i += 1) {
      for (let j = i + 1; j < all.length; j += 1) {
        const a = all[i];
        const b = all[j];
        if (!a || !b) continue;
        const pa = a.id === focusId ? { x: cx, y: cy } : pos.get(a.id);
        const pb = b.id === focusId ? { x: cx, y: cy } : pos.get(b.id);
        if (!pa || !pb) continue;
        let dx = pa.x - pb.x;
        let dy = pa.y - pb.y;
        let dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
        if (dist > repulsionCutoff) continue;
        // Jarak minimum: dorong lebih keras kalau terlalu dekat.
        const minDist = MIN_NODE_DISTANCE;
        const force = dist < minDist ? (k * k) / dist + (minDist - dist) * 2 : (k * k) / dist;
        dx /= dist;
        dy /= dist;
        if (a.id !== focusId) {
          const d = disp.get(a.id);
          if (d) {
            d.x += dx * force;
            d.y += dy * force;
          }
        }
        if (b.id !== focusId) {
          const d = disp.get(b.id);
          if (d) {
            d.x -= dx * force;
            d.y -= dy * force;
          }
        }
      }
    }

    // Tarik-menarik sepanjang edge.
    for (const [from, neighbors] of adjacency) {
      for (const to of neighbors) {
        const pa = from === focusId ? { x: cx, y: cy } : pos.get(from);
        const pb = to === focusId ? { x: cx, y: cy } : pos.get(to);
        if (!pa || !pb) continue;
        let dx = pa.x - pb.x;
        let dy = pa.y - pb.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 0.01;
        const force = Math.min((dist * dist) / k, 60);
        dx /= dist;
        dy /= dist;
        if (from !== focusId) {
          const d = disp.get(from);
          if (d) {
            d.x -= dx * force;
            d.y -= dy * force;
          }
        }
        if (to !== focusId) {
          const d = disp.get(to);
          if (d) {
            d.x += dx * force;
            d.y += dy * force;
          }
        }
      }
    }

    // Gravitasi ke tengah + dorongan masuk dari dinding (supaya node
    // tidak menumpuk di sudut), lalu terapkan perpindahan (dibatasi temperatur).
    for (const node of ordered) {
      const p = pos.get(node.id);
      const d = disp.get(node.id);
      if (!p || !d) continue;
      d.x += (cx - p.x) * 0.05;
      d.y += (cy - p.y) * 0.05;
      const wall = 90;
      if (p.x < wall) d.x += (wall - p.x) * 0.15;
      if (p.x > width - wall) d.x -= (p.x - (width - wall)) * 0.15;
      if (p.y < wall) d.y += (wall - p.y) * 0.15;
      if (p.y > height - wall) d.y -= (p.y - (height - wall)) * 0.15;
      const len = Math.sqrt(d.x * d.x + d.y * d.y) || 0.01;
      const capped = Math.min(len, temperature);
      p.x += (d.x / len) * capped;
      p.y += (d.y / len) * capped;
      p.x = Math.min(Math.max(p.x, margin), width - margin);
      p.y = Math.min(Math.max(p.y, margin), height - margin);
    }
  }

  for (const [id, p] of pos) positions.set(id, { x: p.x, y: p.y });
  return positions;
}

/** Label node dipotong supaya muat di bawah lingkaran SVG. */
export function truncateLabel(label: string | null | undefined, maxLength = 14): string {
  if (!label) return '';
  return label.length > maxLength ? `${label.slice(0, maxLength - 1)}…` : label;
}

/**
 * Tentukan sisi label tiap node (atas/bawah) supaya label yang berdekatan
 * tidak saling menimpa. Mulai dari hash id (selang-seling), lalu perbaiki
 * pasangan yang masih bertabrakan dengan membalik sisi salah satunya —
 * deterministik, urut berdasar id.
 */
export function computeLabelSides(
  nodes: GraphNode[],
  positions: Map<string, GraphPosition>,
): Map<string, boolean> {
  const above = new Map<string, boolean>();
  for (const node of nodes) {
    above.set(node.id, hashString(node.id) % 2 === 1);
  }
  const box = (node: GraphNode) => {
    const p = positions.get(node.id);
    // Estimasi lebar konservatif 7px/karakter (font 11px, label bisa
    // tebal/terpilih) supaya kotak tabrakan tidak kekecilan.
    const w = truncateLabel(node.label).length * 7;
    if (!p) return { x1: 0, x2: 0, y1: 0, y2: 0 };
    const isAbove = above.get(node.id) ?? false;
    return {
      x1: p.x - w / 2,
      x2: p.x + w / 2,
      y1: isAbove ? p.y - 30 : p.y + 16,
      y2: isAbove ? p.y - 8 : p.y + 30,
    };
  };
  const overlaps = (a: ReturnType<typeof box>, b: ReturnType<typeof box>): boolean =>
    a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

  // Ulangi beberapa pass: membalik satu pasangan bisa menciptakan tabrakan
  // baru dengan pasangan yang sudah diproses — ulangi sampai stabil.
  // 10 pass (dulu 4): pasangan yang baru bertabrakan setelah pass awal
  // masih sempat diperbaiki tanpa mengubah layout/drag/zoom.
  const sorted = [...nodes].sort((a, b) => a.id.localeCompare(b.id));
  for (let pass = 0; pass < 10; pass += 1) {
    let changed = false;
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        const a = sorted[i];
        const b = sorted[j];
        if (!a || !b || !overlaps(box(a), box(b))) continue;
        const origA = above.get(a.id) ?? false;
        const origB = above.get(b.id) ?? false;
        // Coba balik sisi b.
        above.set(b.id, !origB);
        if (!overlaps(box(a), box(b))) {
          changed = true;
          continue;
        }
        // Coba balik sisi a saja.
        above.set(b.id, origB);
        above.set(a.id, !origA);
        if (!overlaps(box(a), box(b))) {
          changed = true;
          continue;
        }
        // Coba balik keduanya.
        above.set(b.id, !origB);
        if (!overlaps(box(a), box(b))) {
          changed = true;
          continue;
        }
        // Tidak ada yang berhasil — kembalikan seperti semula.
        above.set(a.id, origA);
        above.set(b.id, origB);
      }
    }
    if (!changed) break;
  }
  return above;
}

/**
 * Jumlah pasangan label yang bertumpuk menurut kotak yang sama dengan
 * computeLabelSides — dipakai test untuk mengukur tabrakan sebelum dan
 * sesudah perbaikan sisi. Sisi label hanya atas/bawah, jadi klaster
 * yang sangat padat tetap bisa menyisakan tabrakan (bukan 0).
 */
export function countLabelOverlaps(
  nodes: GraphNode[],
  positions: Map<string, GraphPosition>,
  above: Map<string, boolean>,
): number {
  const box = (node: GraphNode) => {
    const p = positions.get(node.id);
    const w = truncateLabel(node.label).length * 7;
    if (!p) return { x1: 0, x2: 0, y1: 0, y2: 0 };
    const isAbove = above.get(node.id) ?? false;
    return {
      x1: p.x - w / 2,
      x2: p.x + w / 2,
      y1: isAbove ? p.y - 30 : p.y + 16,
      y2: isAbove ? p.y - 8 : p.y + 30,
    };
  };
  let count = 0;
  const sorted = [...nodes].sort((a, b) => a.id.localeCompare(b.id));
  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length; j += 1) {
      const a = sorted[i];
      const b = sorted[j];
      if (!a || !b) continue;
      const boxA = box(a);
      const boxB = box(b);
      if (boxA.x1 < boxB.x2 && boxB.x1 < boxA.x2 && boxA.y1 < boxB.y2 && boxB.y1 < boxA.y2) {
        count += 1;
      }
    }
  }
  return count;
}

/* ------------------------------------------------------------------ */
/* Transform tampilan (pan/zoom) + drag — murni, bisa di-unit-test     */
/* ------------------------------------------------------------------ */

/**
 * Transform tampilan graph: `scale` memperbesar/memperkecil, `x`/`y`
 * menggeser tampilan. Diterapkan sebagai
 * `translate(x y) scale(scale)` pada <g> pembungkus SVG, jadi semua
 * koordinat di bawah ini dalam satuan viewBox (1000x700).
 */
export interface GraphViewTransform {
  scale: number;
  x: number;
  y: number;
}

export const GRAPH_ZOOM_MIN = 0.4;
export const GRAPH_ZOOM_MAX = 2.5;
/** Gerakan pointer di bawah ambang ini dihitung klik, bukan drag. */
export const GRAPH_DRAG_THRESHOLD_PX = 5;
/** Titik tengah viewBox — pusat zoom tombol +/−. */
export const GRAPH_VIEW_CENTER_X = 500;
export const GRAPH_VIEW_CENTER_Y = 350;

export const GRAPH_DEFAULT_VIEW: GraphViewTransform = {
  scale: 1,
  x: 0,
  y: 0,
};

/** Batasi zoom ke 0.4x–2.5x. */
export function clampZoom(scale: number): number {
  return Math.min(GRAPH_ZOOM_MAX, Math.max(GRAPH_ZOOM_MIN, scale));
}

/**
 * Zoom di sekitar satu titik layar (koordinat viewBox): titik graph yang
 * ada di bawah kursor tetap di tempat yang sama setelah zoom.
 * Mengembalikan transform lama bila zoom sudah mentok di batas.
 */
export function zoomViewAround(
  transform: GraphViewTransform,
  pointX: number,
  pointY: number,
  factor: number,
): GraphViewTransform {
  const scale = clampZoom(transform.scale * factor);
  if (scale === transform.scale) return transform;
  const ratio = scale / transform.scale;
  return {
    scale,
    x: pointX - (pointX - transform.x) * ratio,
    y: pointY - (pointY - transform.y) * ratio,
  };
}

/** Geser tampilan sejauh (dx, dy) dalam satuan viewBox. */
export function panViewBy(
  transform: GraphViewTransform,
  dx: number,
  dy: number,
): GraphViewTransform {
  return { scale: transform.scale, x: transform.x + dx, y: transform.y + dy };
}
