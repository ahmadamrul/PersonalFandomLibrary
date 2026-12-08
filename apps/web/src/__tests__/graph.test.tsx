import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Graph from "../pages/Graph";
import {
  hashString,
  layoutGraph,
  type GraphData,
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
});
