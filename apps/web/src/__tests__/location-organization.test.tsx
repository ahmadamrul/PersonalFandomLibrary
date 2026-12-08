import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import LocationDetail from "../pages/LocationDetail";
import OrganizationDetail from "../pages/OrganizationDetail";
import { graphNodePath } from "../lib/graph";
import type { GraphNode } from "../lib/graph";
import type { ListPage, Location, Organization } from "../lib/knowledge";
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

const worksPage: WorksPage = {
  items: [
    {
      id: "overgeared",
      title: "Overgeared",
      description: "Dunia game Satisfy.",
      mediaType: "manhwa",
      status: "reading",
      author: "",
      artist: "",
      studio: "",
      publisher: "",
    },
    {
      id: "legendary-hero-academy-honors-student",
      title: "The Legendary Hero is an Academy Honors Student",
      description: "Sekolah pahlawan.",
      mediaType: "manhwa",
      status: "reading",
      author: "",
      artist: "",
      studio: "",
      publisher: "",
    },
  ],
  total: 2,
  page: 1,
  limit: 100,
  totalPages: 1,
};

const satisfy: Location = {
  id: "satisfy",
  name: "Satisfy",
  description: "Dunia game tempat Grid bermain.",
  universeId: "overgeared-universe",
  parentId: null,
  workId: "overgeared",
};

const limaPahlawan: Organization = {
  id: "lima-pahlawan",
  name: "Lima Pahlawan",
  description: "Lima pahlawan legendaris yang melawan Erebos.",
  universeId: "legendary-hero-universe",
  parentId: null,
  workId: "legendary-hero-academy-honors-student",
};

const emptyPage: ListPage<Location | Organization> = {
  items: [],
  total: 0,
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
    const notFound = () => ({
      ok: false,
      status: 404,
      json: () =>
        Promise.resolve({
          error: { code: "NOT_FOUND", message: "not found" },
        }),
    });
    if (url.includes("/api/works")) return Promise.resolve(body(worksPage));
    if (url === "/api/locations/satisfy") return Promise.resolve(body(satisfy));
    if (url === "/api/organizations/lima-pahlawan")
      return Promise.resolve(body(limaPahlawan));
    if (url.includes("/api/locations")) {
      if (url.includes("parentId=")) return Promise.resolve(body(emptyPage));
      return Promise.resolve(notFound());
    }
    if (url.includes("/api/organizations")) {
      if (url.includes("parentId=")) return Promise.resolve(body(emptyPage));
      return Promise.resolve(notFound());
    }
    return Promise.resolve(body({}));
  });
}

describe("LocationDetail", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("menampilkan data lokasi seed + link karya dan universe", async () => {
    vi.stubGlobal("fetch", mockFetch());
    renderWithProviders(
      <Routes>
        <Route path="/locations/:id" element={<LocationDetail />} />
      </Routes>,
      ["/locations/satisfy"],
    );

    expect(await screen.findByText("Satisfy")).toBeInTheDocument();
    expect(
      screen.getByText("Dunia game tempat Grid bermain."),
    ).toBeInTheDocument();
    const workLink = screen.getByRole("link", { name: "Overgeared" });
    expect(workLink.getAttribute("href")).toBe("/library/overgeared");
    const universeLink = screen.getByRole("link", { name: "Universe" });
    expect(universeLink.getAttribute("href")).toBe(
      "/universes/overgeared-universe",
    );
    expect(
      screen.getByText("Tidak ada sub-lokasi tercatat di dalam lokasi ini."),
    ).toBeInTheDocument();
  });

  it("menampilkan EmptyState untuk lokasi yang tidak ada", async () => {
    vi.stubGlobal("fetch", mockFetch());
    renderWithProviders(
      <Routes>
        <Route path="/locations/:id" element={<LocationDetail />} />
      </Routes>,
      ["/locations/tidak-ada"],
    );

    expect(await screen.findByText("Lokasi tidak ditemukan")).toBeInTheDocument();
  });
});

describe("OrganizationDetail", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("menampilkan data organisasi seed + link karya dan universe", async () => {
    vi.stubGlobal("fetch", mockFetch());
    renderWithProviders(
      <Routes>
        <Route path="/organizations/:id" element={<OrganizationDetail />} />
      </Routes>,
      ["/organizations/lima-pahlawan"],
    );

    expect(await screen.findByText("Lima Pahlawan")).toBeInTheDocument();
    expect(
      screen.getByText("Lima pahlawan legendaris yang melawan Erebos."),
    ).toBeInTheDocument();
    const workLink = screen.getByRole("link", {
      name: "The Legendary Hero is an Academy Honors Student",
    });
    expect(workLink.getAttribute("href")).toBe(
      "/library/legendary-hero-academy-honors-student",
    );
    expect(
      screen.getByText("Tidak ada sub-organisasi tercatat di bawah organisasi ini."),
    ).toBeInTheDocument();
  });

  it("menampilkan EmptyState untuk organisasi yang tidak ada", async () => {
    vi.stubGlobal("fetch", mockFetch());
    renderWithProviders(
      <Routes>
        <Route path="/organizations/:id" element={<OrganizationDetail />} />
      </Routes>,
      ["/organizations/tidak-ada"],
    );

    expect(
      await screen.findByText("Organisasi tidak ditemukan"),
    ).toBeInTheDocument();
  });
});

describe("graphNodePath untuk lokasi dan organisasi", () => {
  it("mengembalikan rute detail, bukan null", () => {
    const locationNode = {
      id: "satisfy",
      type: "location",
      label: "Satisfy",
    } as GraphNode;
    const orgNode = {
      id: "lima-pahlawan",
      type: "organization",
      label: "Lima Pahlawan",
    } as GraphNode;
    expect(graphNodePath(locationNode)).toBe("/locations/satisfy");
    expect(graphNodePath(orgNode)).toBe("/organizations/lima-pahlawan");
  });
});
