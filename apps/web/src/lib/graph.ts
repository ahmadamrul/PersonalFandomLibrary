import { useQuery } from "@tanstack/react-query";
import { listUniverses, useWorkOptions } from "./knowledge";
import { request } from "./works";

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
  | "work"
  | "character"
  | "universe"
  | "location"
  | "organization"
  | "event"
  | "note"
  | "theory"
  | "discussion";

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
  if (params.workId) search.set("workId", params.workId);
  if (params.universeId) search.set("universeId", params.universeId);
  if (params.depth !== undefined) search.set("depth", String(params.depth));
  if (params.limit !== undefined) search.set("limit", String(params.limit));
  const query = search.toString();
  return request<GraphData>(`/graph${query ? `?${query}` : ""}`);
}

export function getCharacterGraph(characterId: string): Promise<GraphData> {
  return request<GraphData>(`/graph/character/${encodeURIComponent(characterId)}`);
}

export function useGraph(params: GraphParams, enabled = true) {
  return useQuery({
    queryKey: ["graph", params],
    queryFn: () => getGraph(params),
    enabled,
  });
}

export function useCharacterGraph(characterId: string | null) {
  return useQuery({
    queryKey: ["graph", "character", characterId],
    queryFn: () => getCharacterGraph(characterId ?? ""),
    enabled: Boolean(characterId),
  });
}

/** Hook bersama: opsi works + universes untuk filter Graph. */
export function useGraphFilterOptions() {
  const worksQuery = useWorkOptions();
  const universesQuery = useQuery({
    queryKey: ["universes", "options"],
    queryFn: () => listUniverses({ limit: 100 }),
    staleTime: 5 * 60 * 1000,
  });
  return { worksQuery, universesQuery };
}

/* ------------------------------------------------------------------ */
/* Warna + label per tipe node                                         */
/* ------------------------------------------------------------------ */

export const GRAPH_NODE_COLORS: Record<GraphNodeType, string> = {
  work: "#6366f1",
  character: "#10b981",
  universe: "#f59e0b",
  location: "#0ea5e9",
  organization: "#f43f5e",
  event: "#8b5cf6",
  note: "#64748b",
  theory: "#f97316",
  discussion: "#14b8a6",
};

export const GRAPH_NODE_TYPE_LABELS: Record<GraphNodeType, string> = {
  work: "Karya",
  character: "Karakter",
  universe: "Universe",
  location: "Lokasi",
  organization: "Organisasi",
  event: "Event",
  note: "Catatan",
  theory: "Teori",
  discussion: "Diskusi",
};

export function graphNodeColor(type: string): string {
  return (
    (GRAPH_NODE_COLORS as Record<string, string>)[type] ?? "#64748b"
  );
}

export function graphNodeTypeLabel(type: string): string {
  return (
    (GRAPH_NODE_TYPE_LABELS as Record<string, string>)[type] ?? type
  );
}

/** Route halaman detail untuk sebuah node, bila tipenya punya halaman. */
export function graphNodePath(node: GraphNode): string | null {
  switch (node.type) {
    case "work":
      return `/library/${node.id}`;
    case "character":
      return `/characters/${node.id}`;
    case "universe":
      return `/universes/${node.id}`;
    case "note":
      return `/notes/${node.id}`;
    case "theory":
      return `/theories/${node.id}`;
    case "discussion":
      return `/discussions/${node.id}`;
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ */
/* Layout deterministik (cincin konsentris per tipe)                   */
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
  "work",
  "character",
  "universe",
  "location",
  "organization",
  "event",
  "note",
  "theory",
  "discussion",
];

/**
 * Hitung posisi node dalam viewBox 800x600.
 *
 * - Node fokus (ego-graph) di tengah.
 * - Sisanya dikelompokkan per tipe pada cincin konsentris; di dalam satu
 *   tipe, node diurutkan berdasarkan label lalu disebar merata pada sudut
 *   yang di-offset oleh hash id — deterministik, tanpa iterasi force
 *   sehingga posisi tidak pernah berubah/bergetar.
 */
export function layoutGraph(
  nodes: GraphNode[],
  focusId?: string | null,
  width = 800,
  height = 600,
): Map<string, GraphPosition> {
  const positions = new Map<string, GraphPosition>();
  const cx = width / 2;
  const cy = height / 2;
  const maxRadius = Math.min(width, height) / 2 - 50;

  const remaining = nodes.filter((node) => node.id !== focusId);
  if (focusId) {
    positions.set(focusId, { x: cx, y: cy });
  }

  // Kelompokkan per tipe, urut stabil (label lalu id).
  const byType = new Map<GraphNodeType, GraphNode[]>();
  for (const node of remaining) {
    const group = byType.get(node.type) ?? [];
    group.push(node);
    byType.set(node.type, group);
  }
  for (const group of byType.values()) {
    group.sort((a, b) =>
      a.label.localeCompare(b.label) || a.id.localeCompare(b.id),
    );
  }

  const presentTypes = TYPE_RING_ORDER.filter((type) => byType.has(type));
  // Tipe yang tidak ada di daftar urutan tetap ditampilkan di cincin luar.
  for (const type of byType.keys()) {
    if (!presentTypes.includes(type)) presentTypes.push(type);
  }

  presentTypes.forEach((type, typeIndex) => {
    const group = byType.get(type) ?? [];
    if (group.length === 0) return;
    const ringCount = Math.max(presentTypes.length, 1);
    // Cincin tersebar merata antara 70px dan radius maksimum viewBox,
    // supaya cincin luar tidak bertumpuk di tepi.
    const radius =
      ringCount === 1
        ? Math.min(200, maxRadius)
        : 70 +
          (typeIndex / (ringCount - 1)) * (maxRadius - 70);
    const effectiveRadius = radius;
    const offset = (hashString(type) % 360) * (Math.PI / 180);
    group.forEach((node, index) => {
      const angle =
        offset + (index / group.length) * Math.PI * 2;
      positions.set(node.id, {
        x: cx + effectiveRadius * Math.cos(angle),
        y: cy + effectiveRadius * Math.sin(angle) * 0.85,
      });
    });
  });

  return positions;
}

/** Label node dipotong supaya muat di bawah lingkaran SVG. */
export function truncateLabel(label: string, maxLength = 16): string {
  return label.length > maxLength
    ? `${label.slice(0, maxLength - 1)}…`
    : label;
}
