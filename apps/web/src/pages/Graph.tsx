import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { GitBranch, Search } from "lucide-react";
import {
  GRAPH_DEFAULT_VIEW,
  GRAPH_DRAG_THRESHOLD_PX,
  GRAPH_VIEW_CENTER_X,
  GRAPH_VIEW_CENTER_Y,
  computeLabelSides,
  graphNodeColor,
  graphNodePath,
  graphNodeTypeLabel,
  layoutGraph,
  panViewBy,
  truncateLabel,
  useCharacterGraph,
  useGraph,
  useGraphFilterOptions,
  zoomViewAround,
  type GraphData,
  type GraphNode,
  type GraphPosition,
  type GraphViewTransform,
} from "../lib/graph";
import { Badge, Button, Card, EmptyState, Input, PageHeader, Spinner } from "../components/ui";

const NODE_RADIUS = 14;

function nodeLabel(node: GraphNode): string {
  return node.label;
}

export default function Graph() {
  const [searchParams, setSearchParams] = useSearchParams();
  const characterParam = searchParams.get("character") ?? "";
  const workParam = searchParams.get("work") ?? "";
  const universeParam = searchParams.get("universe") ?? "";

  const [workId, setWorkId] = useState(workParam);
  const [universeId, setUniverseId] = useState(universeParam);
  const [depth, setDepth] = useState<1 | 2>(2);
  const [nodeSearch, setNodeSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showEdgeLabels, setShowEdgeLabels] = useState(false);

  const { worksQuery, universesQuery } = useGraphFilterOptions();
  const works = worksQuery.data?.items ?? [];
  const universes = universesQuery.data?.items ?? [];

  const fullGraphQuery = useGraph(
    { workId: workId || undefined, universeId: universeId || undefined, depth },
    !characterParam,
  );
  const egoQuery = useCharacterGraph(characterParam || null);

  const query = characterParam ? egoQuery : fullGraphQuery;
  const data: GraphData | undefined = query.data;
  const nodes = data?.nodes ?? [];
  const edges = data?.edges ?? [];

  // Ego-graph: karakter fokus di tengah.
  const focusId = characterParam || null;
  const basePositions = useMemo(
    () => layoutGraph(nodes, focusId, 1000, 700, edges),
    [nodes, focusId, edges],
  );

  // Posisi node yang digeser user (state komponen saja, bukan DB).
  // Digabung di atas layout dasar; override untuk node yang sudah tidak
  // ada (mis. setelah ganti filter) diabaikan.
  const [positionOverrides, setPositionOverrides] = useState<
    Map<string, GraphPosition>
  >(new Map());
  const positions = useMemo(() => {
    if (positionOverrides.size === 0) return basePositions;
    const merged = new Map(basePositions);
    for (const [id, pos] of positionOverrides) {
      if (merged.has(id)) merged.set(id, pos);
    }
    return merged;
  }, [basePositions, positionOverrides]);

  // Transform tampilan (pan/zoom), diterapkan ke <g> pembungkus SVG.
  const [view, setView] = useState<GraphViewTransform>(GRAPH_DEFAULT_VIEW);
  const viewRef = useRef(view);
  viewRef.current = view;

  const svgRef = useRef<SVGSVGElement | null>(null);

  // Status drag yang sedang berjalan (ref, supaya tidak memicu render
  // tiap gerakan pointer). Klik vs drag dibedakan dengan ambang gerakan
  // GRAPH_DRAG_THRESHOLD_PX.
  type DragState = {
    kind: "node" | "pan";
    id?: string;
    startClientX: number;
    startClientY: number;
    lastClientX: number;
    lastClientY: number;
    moved: boolean;
  };
  const dragRef = useRef<DragState | null>(null);
  // Setelah drag node, event click yang menyusul wajib diabaikan supaya
  // node yang digeser tidak ikut terpilih.
  const suppressClickRef = useRef(false);

  // Konversi koordinat client (px layar) ke koordinat viewBox (1000x700).
  // Di jsdom getBoundingClientRect() mengembalikan 0 — fallback skala 1
  // supaya drag tetap terhitung di test.
  const clientToViewBox = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: clientX, y: clientY };
    const rect = svg.getBoundingClientRect();
    const scaleX = rect.width > 0 ? 1000 / rect.width : 1;
    const scaleY = rect.height > 0 ? 700 / rect.height : 1;
    return {
      x: (clientX - rect.left) * scaleX,
      y: (clientY - rect.top) * scaleY,
    };
  };

  const capturePointer = (event: React.PointerEvent) => {
    const target = event.currentTarget as unknown as {
      setPointerCapture?: (pointerId: number) => void;
    };
    try {
      target.setPointerCapture?.(event.pointerId);
    } catch {
      // jsdom / pointer tidak aktif — drag tetap jalan lewat bubbling.
    }
  };

  const handleNodePointerDown = (
    event: React.PointerEvent,
    nodeId: string,
  ) => {
    // button undefined (mis. pointer event sintetis) dianggap klik primer.
    if (event.button !== undefined && event.button !== 0) return;
    suppressClickRef.current = false;
    dragRef.current = {
      kind: "node",
      id: nodeId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      lastClientX: event.clientX,
      lastClientY: event.clientY,
      moved: false,
    };
    capturePointer(event);
  };

  const handleSvgPointerDown = (event: React.PointerEvent) => {
    if (event.button !== undefined && event.button !== 0) return;
    // Pointerdown node sudah lebih dulu mengisi dragRef (bubbling) —
    // jangan mulai pan di atas node.
    if (dragRef.current) return;
    dragRef.current = {
      kind: "pan",
      startClientX: event.clientX,
      startClientY: event.clientY,
      lastClientX: event.clientX,
      lastClientY: event.clientY,
      moved: false,
    };
    capturePointer(event);
  };

  const handleSvgPointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const current = clientToViewBox(event.clientX, event.clientY);
    const last = clientToViewBox(drag.lastClientX, drag.lastClientY);
    drag.lastClientX = event.clientX;
    drag.lastClientY = event.clientY;
    if (
      !drag.moved &&
      Math.hypot(
        event.clientX - drag.startClientX,
        event.clientY - drag.startClientY,
      ) > GRAPH_DRAG_THRESHOLD_PX
    ) {
      drag.moved = true;
    }
    const dx = current.x - last.x;
    const dy = current.y - last.y;
    if (dx === 0 && dy === 0) return;
    if (drag.kind === "pan") {
      setView((prev) => panViewBy(prev, dx, dy));
      return;
    }
    if (!drag.id) return;
    // Posisi node dalam koordinat graph: delta layar dibagi skala zoom.
    const scale = viewRef.current.scale;
    const nodeId = drag.id;
    setPositionOverrides((prev) => {
      const next = new Map(prev);
      const currentPos = prev.get(nodeId) ?? basePositions.get(nodeId);
      if (!currentPos) return prev;
      next.set(nodeId, {
        x: currentPos.x + dx / scale,
        y: currentPos.y + dy / scale,
      });
      return next;
    });
  };

  const handleSvgPointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || drag.kind !== "node" || !drag.id) return;
    if (drag.moved) {
      // Drag selesai — abaikan click yang menyusul pointerup.
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
      return;
    }
    // Klik murni (gerakan di bawah ambang): pilih node.
    setSelectedId(drag.id);
  };

  const handleSvgPointerCancel = () => {
    dragRef.current = null;
  };

  // Zoom roda mouse di sekitar posisi kursor. Listener native dengan
  // passive: false supaya preventDefault() menahan scroll halaman.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.15 : 1 / 1.15;
      const rect = svg.getBoundingClientRect();
      const pointX =
        rect.width > 0
          ? (event.clientX - rect.left) * (1000 / rect.width)
          : GRAPH_VIEW_CENTER_X;
      const pointY =
        rect.height > 0
          ? (event.clientY - rect.top) * (700 / rect.height)
          : GRAPH_VIEW_CENTER_Y;
      setView((prev) => zoomViewAround(prev, pointX, pointY, factor));
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [query.isPending]);

  // Zoom tombol +/− di sekitar tengah tampilan.
  const zoomBy = (factor: number) => {
    setView((prev) =>
      zoomViewAround(
        prev,
        prev.x + prev.scale * GRAPH_VIEW_CENTER_X,
        prev.y + prev.scale * GRAPH_VIEW_CENTER_Y,
        factor,
      ),
    );
  };

  // Reset: layout default deterministik + zoom/pan awal.
  const handleReset = () => {
    setPositionOverrides(new Map());
    setView(GRAPH_DEFAULT_VIEW);
  };

  // Rapikan: jalankan ulang layout force-directed dengan posisi saat ini
  // sebagai titik awal (warm start). Dipilih supaya susunan manual user
  // tidak dibuang sia-sia — layout hanya merapikan (mengurai tumpukan,
  // menyeimbangkan jarak), bukan mengacak dari nol. Deterministik untuk
  // posisi awal yang sama.
  const handleTidy = () => {
    setPositionOverrides(
      layoutGraph(nodes, focusId, 1000, 700, edges, positions),
    );
  };

  const labelAbove = useMemo(
    () => computeLabelSides(nodes, positions),
    [nodes, positions],
  );

  const searchLower = nodeSearch.trim().toLowerCase();
  const matchesSearch = (node: GraphNode): boolean =>
    searchLower === "" || nodeLabel(node).toLowerCase().includes(searchLower);

  const selectedNode = selectedId
    ? nodes.find((node) => node.id === selectedId) ?? null
    : null;
  const selectedEdges = selectedNode
    ? edges.filter((edge) => edge.from === selectedNode.id || edge.to === selectedNode.id)
    : [];

  const nodeById = useMemo(
    () => new Map(nodes.map((node) => [node.id, node] as const)),
    [nodes],
  );

  const applyFilters = () => {
    const next = new URLSearchParams();
    if (characterParam) next.set("character", characterParam);
    if (workId) next.set("work", workId);
    if (universeId) next.set("universe", universeId);
    setSearchParams(next, { replace: true });
    setSelectedId(null);
  };

  const clearCharacterFocus = () => {
    setSearchParams({}, { replace: true });
    setSelectedId(null);
  };

  const focusCharacter = characterParam
    ? nodes.find((node) => node.id === characterParam)
    : null;

  const typeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of nodes) {
      counts.set(node.type, (counts.get(node.type) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [nodes]);

  return (
    <div>
      <PageHeader
        title="Knowledge Graph"
        description="Relasi antar karya, karakter, universe, dan entitas lainnya."
      />

      {/* Filter */}
      <Card className="mb-6">
        <div className="flex flex-wrap items-end gap-3">
          {characterParam && (
            <div className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm">
              <span>
                Ego-graph:{" "}
                <strong>{focusCharacter?.label ?? characterParam}</strong>
              </span>
              <Button variant="ghost" className="px-2 py-1" onClick={clearCharacterFocus}>
                Tampilkan semua
              </Button>
            </div>
          )}
          <label className="flex min-w-44 flex-col gap-1 text-sm">
            <span className="font-medium">Karya</span>
            <select
              aria-label="Filter karya"
              value={workId}
              onChange={(event) => setWorkId(event.target.value)}
              className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
            >
              <option value="">Semua karya</option>
              {works.map((work) => (
                <option key={work.id} value={work.id}>
                  {work.title}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-44 flex-col gap-1 text-sm">
            <span className="font-medium">Universe</span>
            <select
              aria-label="Filter universe"
              value={universeId}
              onChange={(event) => setUniverseId(event.target.value)}
              className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
            >
              <option value="">Semua universe</option>
              {universes.map((universe) => (
                <option key={universe.id} value={universe.id}>
                  {universe.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Kedalaman</span>
            <select
              aria-label="Kedalaman graph"
              value={depth}
              onChange={(event) => setDepth(Number(event.target.value) as 1 | 2)}
              className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
            >
              <option value={1}>1 langkah</option>
              <option value={2}>2 langkah</option>
            </select>
          </label>
          <Button onClick={applyFilters}>Terapkan Filter</Button>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={showEdgeLabels}
              onChange={(event) => setShowEdgeLabels(event.target.checked)}
              className="h-4 w-4 accent-[rgb(var(--color-accent))]"
            />
            <span className="font-medium">Label relasi</span>
          </label>
          <label className="flex min-w-56 flex-1 flex-col gap-1 text-sm">
            <span className="font-medium">Cari node</span>
            <span className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[rgb(var(--color-text-muted))]" />
              <Input
                value={nodeSearch}
                onChange={(event) => setNodeSearch(event.target.value)}
                placeholder="Nama node…"
                aria-label="Cari node"
                className="pl-9"
              />
            </span>
          </label>
        </div>

        {/* Legenda */}
        {typeCounts.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-2" aria-label="Legenda tipe node">
            {typeCounts.map(([type, count]) => (
              <span key={type} className="inline-flex items-center gap-1.5 text-xs">
                <span
                  className="inline-block h-3 w-3 rounded-full"
                  style={{ backgroundColor: graphNodeColor(type) }}
                />
                {graphNodeTypeLabel(type)} ({count})
              </span>
            ))}
          </div>
        )}
      </Card>

      {query.isPending ? (
        <div className="flex items-center justify-center py-16">
          <Spinner className="h-8 w-8" />
        </div>
      ) : query.isError || !data ? (
        <EmptyState
          icon={<GitBranch className="h-8 w-8" />}
          title="Gagal memuat graph"
          description={
            query.error instanceof Error
              ? query.error.message
              : "Terjadi kesalahan."
          }
        />
      ) : nodes.length === 0 ? (
        <EmptyState
          icon={<GitBranch className="h-8 w-8" />}
          title="Graph kosong"
          description="Belum ada relasi untuk filter ini. Coba longgarkan filter atau tambah data dulu."
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
          {/* SVG graph */}
          <Card className="overflow-x-auto p-2">
            <div className="relative">
              {/* Kontrol tampilan di pojok kanan atas area graph */}
              <div className="pointer-events-none absolute right-2 top-2 z-10 flex items-center gap-1">
                <span
                  className="pointer-events-auto rounded-md border border-[rgb(var(--color-border))] bg-surface px-2 py-1 text-xs tabular-nums"
                  aria-label={`Zoom ${Math.round(view.scale * 100)} persen`}
                >
                  {Math.round(view.scale * 100)}%
                </span>
                <button
                  type="button"
                  aria-label="Perkecil"
                  title="Perkecil (zoom out)"
                  onClick={() => zoomBy(1 / 1.25)}
                  className="pointer-events-auto rounded-md border border-[rgb(var(--color-border))] bg-surface px-2 py-1 text-xs font-bold shadow-sm"
                >
                  −
                </button>
                <button
                  type="button"
                  aria-label="Perbesar"
                  title="Perbesar (zoom in)"
                  onClick={() => zoomBy(1.25)}
                  className="pointer-events-auto rounded-md border border-[rgb(var(--color-border))] bg-surface px-2 py-1 text-xs font-bold shadow-sm"
                >
                  +
                </button>
                <button
                  type="button"
                  onClick={handleTidy}
                  title="Jalankan ulang layout dari posisi saat ini"
                  className="pointer-events-auto rounded-md border border-[rgb(var(--color-border))] bg-surface px-2 py-1 text-xs shadow-sm"
                >
                  Rapikan
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  title="Kembalikan ke layout default dan zoom/pan awal"
                  className="pointer-events-auto rounded-md border border-[rgb(var(--color-border))] bg-surface px-2 py-1 text-xs shadow-sm"
                >
                  Reset
                </button>
              </div>
              <svg
                ref={svgRef}
                viewBox="0 0 1000 700"
                role="img"
                aria-label={`Knowledge graph dengan ${nodes.length} node dan ${edges.length} relasi`}
                className="min-w-[560px] w-full"
                style={{ touchAction: "none" }}
                onPointerDown={handleSvgPointerDown}
                onPointerMove={handleSvgPointerMove}
                onPointerUp={handleSvgPointerUp}
                onPointerCancel={handleSvgPointerCancel}
              >
                <g
                  data-testid="graph-viewport"
                  transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}
                >
                  {edges.map((edge) => {
                const from = positions.get(edge.from);
                const to = positions.get(edge.to);
                if (!from || !to) return null;
                const highlighted =
                  !selectedNode ||
                  edge.from === selectedNode.id ||
                  edge.to === selectedNode.id;
                // Label relasi hanya muncul kalau toggle nyala, atau untuk
                // edge yang nyambung ke node terpilih — kalau semua
                // ditampilkan, tengah graph ketutup teks.
                const showLabel =
                  edge.label &&
                  (showEdgeLabels ||
                    (selectedNode !== null && highlighted));
                return (
                  <g key={edge.id} opacity={highlighted ? 1 : 0.25}>
                    <line
                      x1={from.x}
                      y1={from.y}
                      x2={to.x}
                      y2={to.y}
                      stroke="rgb(var(--color-text-muted))"
                      strokeWidth={selectedNode && highlighted ? 2 : 1}
                    />
                    {showLabel ? (
                      <text
                        x={(from.x + to.x) / 2}
                        y={(from.y + to.y) / 2 - 4}
                        textAnchor="middle"
                        fontSize={10}
                        fill="rgb(var(--color-text-muted))"
                        style={{
                          paintOrder: "stroke",
                          stroke: "rgb(var(--color-surface))",
                          strokeWidth: 3,
                        }}
                      >
                        {truncateLabel(edge.label, 26)}
                      </text>
                    ) : null}
                  </g>
                );
              })}
              {nodes.map((node) => {
                const pos = positions.get(node.id);
                if (!pos) return null;
                const isSelected = node.id === selectedId;
                const dimmed =
                  !matchesSearch(node) ||
                  (selectedNode !== null && !isSelected &&
                    !selectedEdges.some(
                      (edge) => edge.from === node.id || edge.to === node.id,
                    ));
                return (
                  <g
                    key={node.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    opacity={dimmed ? 0.25 : 1}
                    onPointerDown={(event) => handleNodePointerDown(event, node.id)}
                    onClick={() => {
                      // Abaikan click yang menyusul drag node.
                      if (suppressClickRef.current) {
                        suppressClickRef.current = false;
                        return;
                      }
                      setSelectedId(node.id);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setSelectedId(node.id);
                      }
                    }}
                    tabIndex={0}
                    role="button"
                    aria-label={`${graphNodeTypeLabel(node.type)}: ${node.label}`}
                    style={{ cursor: "grab" }}
                  >
                    <circle
                      r={isSelected ? NODE_RADIUS + 4 : NODE_RADIUS}
                      fill={graphNodeColor(node.type)}
                      stroke={isSelected ? "white" : "transparent"}
                      strokeWidth={isSelected ? 2 : 0}
                    />
                    {/* Label selang-seling di atas/bawah node (lihat
                        computeLabelSides) supaya label node yang berdekatan
                        tidak saling menimpa. */}
                    <text
                      y={
                        labelAbove.get(node.id)
                          ? -(NODE_RADIUS + 8)
                          : NODE_RADIUS + 15
                      }
                      textAnchor="middle"
                      fontSize={11}
                      fontWeight={isSelected ? 700 : 400}
                      fill="rgb(var(--color-text))"
                      style={{
                        paintOrder: "stroke",
                        stroke: "rgb(var(--color-surface))",
                        strokeWidth: 3,
                      }}
                    >
                      {truncateLabel(node.label)}
                    </text>
                    <title>{`${graphNodeTypeLabel(node.type)}: ${node.label}`}</title>
                  </g>
                );
              })}
                </g>
              </svg>
            </div>
            <p className="px-2 pb-1 text-xs text-[rgb(var(--color-text-muted))]">
              Seret node untuk memindah, seret latar untuk menggeser tampilan,
              scroll untuk zoom. Klik node (atau tekan Enter saat node
              terfokus) untuk melihat detail.
              {nodes.length} node · {edges.length} relasi
            </p>
          </Card>

          {/* Panel detail node */}
          <Card>
            <h2 className="mb-3 text-base font-semibold">Detail Node</h2>
            {selectedNode ? (
              <div>
                <span
                  className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium"
                  style={{ backgroundColor: graphNodeColor(selectedNode.type), color: "white" }}
                >
                  {graphNodeTypeLabel(selectedNode.type)}
                </span>
                <p className="mt-2 text-lg font-bold">{selectedNode.label}</p>
                {selectedNode.workId && (
                  <p className="mt-1 text-xs text-[rgb(var(--color-text-muted))]">
                    Karya: {selectedNode.workId}
                  </p>
                )}
                {graphNodePath(selectedNode) ? (
                  <Link to={graphNodePath(selectedNode) ?? "#"}>
                    <Button className="mt-3 w-full">Buka Halaman Detail</Button>
                  </Link>
                ) : (
                  <p className="mt-3 text-sm text-[rgb(var(--color-text-muted))]">
                    Tipe ini belum punya halaman detail.
                  </p>
                )}
                <h3 className="mb-2 mt-5 text-sm font-semibold">
                  Relasi ({selectedEdges.length})
                </h3>
                {selectedEdges.length === 0 ? (
                  <p className="text-sm text-[rgb(var(--color-text-muted))]">
                    Tidak ada relasi.
                  </p>
                ) : (
                  <ul className="space-y-2 text-sm">
                    {selectedEdges.map((edge) => {
                      const otherId =
                        edge.from === selectedNode.id ? edge.to : edge.from;
                      const other = nodeById.get(otherId);
                      const direction =
                        edge.from === selectedNode.id ? "→" : "←";
                      return (
                        <li key={edge.id}>
                          <span className="text-[rgb(var(--color-text-muted))]">
                            {edge.type} {direction}{" "}
                          </span>
                          {other ? (
                            <button
                              type="button"
                              className="font-medium text-accent underline underline-offset-2"
                              onClick={() => setSelectedId(other.id)}
                            >
                              {other.label}
                            </button>
                          ) : (
                            <span>{otherId}</span>
                          )}
                          {edge.label ? (
                            <span className="text-[rgb(var(--color-text-muted))]">
                              {" "}
                              ({edge.label})
                            </span>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ) : (
              <p className="text-sm text-[rgb(var(--color-text-muted))]">
                Klik sebuah node di graph untuk melihat detail dan relasinya.
              </p>
            )}
          </Card>
        </div>
      )}

      {/* Tabel aksesibel: daftar node & edge */}
      {nodes.length > 0 && (
        <Card className="mt-6">
          <h2 className="mb-3 text-base font-semibold">Daftar Node &amp; Relasi</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[rgb(var(--color-border))]">
                  <th className="py-2 pr-4 font-semibold">Node</th>
                  <th className="py-2 pr-4 font-semibold">Tipe</th>
                  <th className="py-2 font-semibold">Relasi</th>
                </tr>
              </thead>
              <tbody>
                {nodes
                  .filter(matchesSearch)
                  .map((node) => {
                    const nodeEdges = edges.filter(
                      (edge) => edge.from === node.id || edge.to === node.id,
                    );
                    return (
                      <tr
                        key={node.id}
                        className="border-b border-[rgb(var(--color-border))]"
                      >
                        <td className="py-2 pr-4">
                          <button
                            type="button"
                            className="font-medium text-accent underline underline-offset-2"
                            onClick={() => setSelectedId(node.id)}
                          >
                            {node.label}
                          </button>
                        </td>
                        <td className="py-2 pr-4">{graphNodeTypeLabel(node.type)}</td>
                        <td className="py-2">
                          {nodeEdges.length === 0
                            ? "—"
                            : nodeEdges
                                .map((edge) => {
                                  const otherId =
                                    edge.from === node.id ? edge.to : edge.from;
                                  const other = nodeById.get(otherId);
                                  return `${edge.type}: ${other?.label ?? otherId}`;
                                })
                                .join(" · ")}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
