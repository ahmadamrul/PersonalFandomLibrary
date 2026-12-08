import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Graph from "../pages/Graph";
import {
  clampZoom,
  computeLabelSides,
  countLabelOverlaps,
  hashString,
  layoutGraph,
  panViewBy,
  truncateLabel,
  zoomViewAround,
  type GraphData,
  type GraphNode,
  type GraphPosition,
} from "../lib/graph";
import type { ListPage } from "../lib/knowledge";
import type { WorksPage } from "../lib/works";

function createClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

function renderWithProviders(ui: React.ReactElement, initialEntries: string[]) {
  const client = createClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const graphData: GraphData = {
  nodes: [
    { id: "work-1", type: "work", label: "Overgeared" },
    { id: "char-1", type: "character", label: "Grid", workId: "work-1" },
    { id: "char-2", type: "character", label: "Kraugel", workId: "work-1" },
    { id: "uni-1", type: "universe", label: "Satisfy" },
  ],
  edges: [
    { id: "e-1", from: "char-1", to: "work-1", type: "appears_in" },
    { id: "e-2", from: "char-2", to: "work-1", type: "appears_in" },
    { id: "e-3", from: "char-1", to: "char-2", type: "rival", label: "rival" },
  ],
};

const worksPage: WorksPage = {
  items: [
    {
      id: "work-1",
      title: "Overgeared",
      description: "Novel tentang Grid.",
      mediaType: "novel",
      status: "reading",
      author: "Park Saenal",
      artist: "",
      studio: "",
      publisher: "",
    },
  ],
  total: 1,
  page: 1,
  limit: 100,
  totalPages: 1,
};

const universesPage: ListPage<{ id: string; name: string; description: string }> = {
  items: [{ id: "uni-1", name: "Satisfy", description: "Dunia game." }],
  total: 1,
  page: 1,
  limit: 100,
  totalPages: 1,
};

function mockFetch() {
  return vi.fn((url: string) => {
    const body = (data: unknown) => ({
      ok: true,
      status: 200,
      json: () => Promise.resolve(data),
    });
    if (url.includes("/api/graph")) return Promise.resolve(body(graphData));
    if (url.includes("/api/works")) return Promise.resolve(body(worksPage));
    if (url.includes("/api/universes")) return Promise.resolve(body(universesPage));
    return Promise.resolve(body({}));
  });
}

describe("Graph", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("merender node dan edge dari API sebagai SVG + tabel aksesibel", async () => {
    vi.stubGlobal("fetch", mockFetch());
    renderWithProviders(
      <Routes>
        <Route path="/graph" element={<Graph />} />
      </Routes>,
      ["/graph"],
    );

    // Node muncul sebagai teks SVG dan sebagai baris tabel.
    expect((await screen.findAllByText("Grid")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Kraugel").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Overgeared").length).toBeGreaterThan(0);
    expect(screen.getByText(/4 node · 3 relasi/)).toBeInTheDocument();
    // Legenda per tipe.
    expect(screen.getByText(/Karakter \(2\)/)).toBeInTheDocument();
  });

  it("klik node menampilkan panel detail dengan link ke halaman entitas", async () => {
    vi.stubGlobal("fetch", mockFetch());
    renderWithProviders(
      <Routes>
        <Route path="/graph" element={<Graph />} />
      </Routes>,
      ["/graph"],
    );

    await screen.findAllByText("Grid");
    fireEvent.click(screen.getByRole("button", { name: "Karakter: Grid" }));

    expect(screen.getByText("Buka Halaman Detail")).toBeInTheDocument();
    const detailLink = screen.getByText("Buka Halaman Detail").closest("a");
    expect(detailLink?.getAttribute("href")).toBe("/characters/char-1");
    // Relasi node terpilih tampil di panel.
    expect(screen.getByText(/Relasi \(2\)/)).toBeInTheDocument();
  });

  it("pencarian node menyorot yang cocok di tabel", async () => {
    vi.stubGlobal("fetch", mockFetch());
    renderWithProviders(
      <Routes>
        <Route path="/graph" element={<Graph />} />
      </Routes>,
      ["/graph"],
    );

    await screen.findAllByText("Grid");
    fireEvent.change(screen.getByLabelText("Cari node"), {
      target: { value: "kraugel" },
    });

    // Tabel hanya menampilkan node yang cocok.
    expect(screen.queryByRole("button", { name: "Grid" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Kraugel" })).toBeInTheDocument();
  });

  it("tombol zoom, Rapikan, dan Reset ada; zoom lalu Reset mengembalikan tampilan awal", async () => {
    vi.stubGlobal("fetch", mockFetch());
    const { container } = renderWithProviders(
      <Routes>
        <Route path="/graph" element={<Graph />} />
      </Routes>,
      ["/graph"],
    );

    await screen.findAllByText("Grid");
    const viewport = container.querySelector('[data-testid="graph-viewport"]');
    expect(viewport).not.toBeNull();
    expect(viewport?.getAttribute("transform")).toBe("translate(0 0) scale(1)");

    expect(screen.getByRole("button", { name: "Perbesar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Perkecil" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rapikan" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reset" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Perbesar" }));
    expect(viewport?.getAttribute("transform")).toContain("scale(1.25)");
    expect(screen.getByLabelText(/Zoom 125 persen/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(viewport?.getAttribute("transform")).toBe("translate(0 0) scale(1)");
  });

  it("Rapikan bisa diklik tanpa merusak graph", async () => {
    vi.stubGlobal("fetch", mockFetch());
    renderWithProviders(
      <Routes>
        <Route path="/graph" element={<Graph />} />
      </Routes>,
      ["/graph"],
    );

    await screen.findAllByText("Grid");
    fireEvent.click(screen.getByRole("button", { name: "Rapikan" }));
    // Node tetap tampil setelah layout dihitung ulang dari posisi saat ini.
    expect(screen.getAllByText("Grid").length).toBeGreaterThan(0);
    expect(screen.getByText(/4 node · 3 relasi/)).toBeInTheDocument();
  });

  it("drag node memindahkan node tanpa memilihnya; klik tanpa gerak memilih node", async () => {
    vi.stubGlobal("fetch", mockFetch());
    const { container } = renderWithProviders(
      <Routes>
        <Route path="/graph" element={<Graph />} />
      </Routes>,
      ["/graph"],
    );

    await screen.findAllByText("Grid");
    // jsdom tidak punya konstruktor PointerEvent: fireEvent.pointer*
    // menghasilkan event tanpa clientX/button. Dispatch MouseEvent
    // bertipe pointer* sebagai gantinya — React tetap memprosesnya
    // sebagai pointer event, dengan clientX/button yang benar.
    const firePointer = (
      target: Element,
      type: "pointerdown" | "pointermove" | "pointerup",
      clientX: number,
      clientY: number,
    ) => {
      fireEvent(
        target,
        new window.MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX,
          clientY,
          button: 0,
        }),
      );
    };
    const svg = screen.getByRole("img", { name: /Knowledge graph/ });
    const gridNode = screen.getByRole("button", { name: "Karakter: Grid" });
    const before = gridNode.getAttribute("transform");
    expect(container.querySelector('[data-testid="graph-viewport"]')).not.toBeNull();

    // Drag: pointerdown di node, gerak jauh, pointerup — node pindah,
    // panel detail TIDAK terbuka (klik vs drag dibedakan).
    firePointer(gridNode, "pointerdown", 100, 100);
    firePointer(svg, "pointermove", 160, 100);
    firePointer(svg, "pointerup", 160, 100);
    expect(gridNode.getAttribute("transform")).not.toBe(before);
    expect(screen.queryByText("Buka Halaman Detail")).not.toBeInTheDocument();

    // Klik murni (tanpa gerak berarti): node terpilih, panel detail terbuka.
    firePointer(gridNode, "pointerdown", 100, 100);
    firePointer(svg, "pointerup", 100, 100);
    expect(screen.getByText("Buka Halaman Detail")).toBeInTheDocument();
  });
});

describe("layoutGraph", () => {
  it("deterministik: posisi sama untuk input yang sama, berbeda untuk id berbeda", () => {
    const first = layoutGraph(graphData.nodes);
    const second = layoutGraph(graphData.nodes);
    for (const node of graphData.nodes) {
      expect(first.get(node.id)).toEqual(second.get(node.id));
    }
    // Hash id berbeda menghasilkan posisi berbeda (bukan posisi acak tiap render).
    expect(hashString("char-1")).not.toBe(hashString("char-2"));
    // Node fokus ego-graph di tengah viewBox 800x600.
    const ego = layoutGraph(graphData.nodes, "char-1");
    expect(ego.get("char-1")).toEqual({ x: 400, y: 300 });
  });

  it("warm start deterministik: posisi awal sama menghasilkan layout sama; fokus tetap di tengah", () => {
    const initial = new Map([
      ["work-1", { x: 100, y: 100 }],
      ["char-1", { x: 200, y: 200 }],
      ["char-2", { x: 300, y: 300 }],
      ["uni-1", { x: 400, y: 400 }],
    ]);
    const first = layoutGraph(graphData.nodes, null, 1000, 700, graphData.edges, initial);
    const second = layoutGraph(graphData.nodes, null, 1000, 700, graphData.edges, initial);
    for (const node of graphData.nodes) {
      expect(first.get(node.id)).toEqual(second.get(node.id));
    }
    const ego = layoutGraph(graphData.nodes, "char-1", 1000, 700, graphData.edges, initial);
    expect(ego.get("char-1")).toEqual({ x: 500, y: 350 });
  });
});

describe("graph view transform", () => {
  it("clampZoom membatasi 0.4x–2.5x", () => {
    expect(clampZoom(0.1)).toBe(0.4);
    expect(clampZoom(5)).toBe(2.5);
    expect(clampZoom(1)).toBe(1);
    expect(clampZoom(2.5)).toBe(2.5);
  });

  it("zoomViewAround menjaga titik di bawah kursor tetap di tempat", () => {
    const before = { scale: 1, x: 0, y: 0 };
    const after = zoomViewAround(before, 500, 350, 2);
    expect(after.scale).toBe(2);
    // Titik graph di bawah kursor (500, 350) sebelum zoom:
    // layar = 0 + 1*500 = 500; sesudah: x + 2*500 harus tetap 500.
    expect(after.x + after.scale * 500).toBe(before.x + before.scale * 500);
    expect(after.y + after.scale * 350).toBe(before.y + before.scale * 350);
    // Zoom yang mentok di batas mengembalikan transform yang sama.
    expect(zoomViewAround({ scale: 2.5, x: 0, y: 0 }, 500, 350, 2)).toEqual({
      scale: 2.5,
      x: 0,
      y: 0,
    });
  });

  it("panViewBy menggeser tampilan", () => {
    expect(panViewBy({ scale: 1, x: 10, y: 20 }, 5, -7)).toEqual({
      scale: 1,
      x: 15,
      y: 13,
    });
  });
});

describe("truncateLabel dan computeLabelSides", () => {
  it("truncateLabel memotong label panjang dan membiarkan label pendek", () => {
    expect(truncateLabel("Grid")).toBe("Grid");
    expect(truncateLabel("Karakter Dengan Nama Sangat Panjang")).toBe(
      "Karakter Deng…",
    );
    expect(truncateLabel(null)).toBe("");
    expect(truncateLabel("")).toBe("");
  });

  it("dua label bertumpuk di posisi sama tidak bertumpuk setelah compute", () => {
    const nodes: GraphNode[] = [
      { id: "a-1", type: "character", label: "Karakter Panjang Sekali" },
      { id: "a-2", type: "character", label: "Karakter Panjang Sekali" },
    ];
    const positions = new Map<string, GraphPosition>([
      ["a-1", { x: 400, y: 300 }],
      ["a-2", { x: 400, y: 300 }],
    ]);
    const sides = computeLabelSides(nodes, positions);
    expect(countLabelOverlaps(nodes, positions, sides)).toBe(0);
  });

  it("computeLabelSides deterministik", () => {
    const nodes: GraphNode[] = [
      { id: "a-1", type: "character", label: "Grid" },
      { id: "a-2", type: "character", label: "Kraugel" },
      { id: "a-3", type: "work", label: "Overgeared" },
    ];
    const positions = new Map<string, GraphPosition>([
      ["a-1", { x: 400, y: 300 }],
      ["a-2", { x: 410, y: 300 }],
      ["a-3", { x: 400, y: 310 }],
    ]);
    const first = computeLabelSides(nodes, positions);
    const second = computeLabelSides(nodes, positions);
    expect([...first.entries()]).toEqual([...second.entries()]);
  });

  it("45 node (posisi layoutGraph): tabrakan sisi awal teratasi jadi 0", () => {
    const nodes: GraphNode[] = Array.from({ length: 45 }, (_, i) => ({
      id: `node-${String(i).padStart(2, "0")}`,
      type: "character" as const,
      label: `Karakter Panjang Nomor ${i}`,
    }));
    // Posisi realistis dari layoutGraph (jarak minimum antar node 100px),
    // bukan klaster buatan yang lebih padat dari layout sebenarnya.
    const positions = layoutGraph(nodes);
    // Sisi awal (hash id) — kondisi sebelum perbaikan sisi.
    const initial = new Map<string, boolean>();
    for (const node of nodes) {
      initial.set(node.id, hashString(node.id) % 2 === 1);
    }
    const before = countLabelOverlaps(nodes, positions, initial);
    const after = countLabelOverlaps(
      nodes,
      positions,
      computeLabelSides(nodes, positions),
    );
    // eslint-disable-next-line no-console
    console.log(`label overlaps 45 node — sebelum: ${before}, sesudah: ${after}`);
    expect(before).toBeGreaterThan(0);
    expect(after).toBe(0);
  });
});
