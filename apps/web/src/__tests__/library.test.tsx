import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Library from "../pages/Library";
import WorkForm from "../pages/WorkForm";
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

function mockFetchForWorks(page: WorksPage) {
  return vi.fn((url: string) => {
    if (url.includes("/api/tags")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve([]),
      });
    }
    if (url.includes("/api/works")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(page),
      });
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
    });
  });
}

const samplePage: WorksPage = {
  items: [
    {
      id: "work-1",
      title: "Overgeared",
      description: "Novel tentang Grid.",
      mediaType: "novel",
      status: "reading",
      releaseYear: 2014,
      author: "Park Saenal",
      artist: "",
      studio: "",
      publisher: "",
      rating: 90,
      genres: ["Fantasy"],
      tags: ["game"],
    },
    {
      id: "work-2",
      title: "Solo Leveling",
      description: "Manhwa tentang Sung Jinwoo.",
      mediaType: "manhwa",
      status: "completed",
      releaseYear: 2018,
      author: "Chugong",
      artist: "DUBU",
      studio: "",
      publisher: "",
      rating: 95,
      genres: ["Action"],
      tags: ["hunter"],
    },
  ],
  total: 2,
  page: 1,
  limit: 12,
  totalPages: 1,
};

const emptyPage: WorksPage = {
  items: [],
  total: 0,
  page: 1,
  limit: 12,
  totalPages: 1,
};

describe("Library", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("menampilkan daftar karya dari API", async () => {
    vi.stubGlobal("fetch", mockFetchForWorks(samplePage));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ["/library"],
    );

    expect(await screen.findByText("Overgeared")).toBeInTheDocument();
    expect(screen.getByText("Solo Leveling")).toBeInTheDocument();
    expect(screen.getByText("Halaman 1 dari 1 · 2 karya")).toBeInTheDocument();
  });

  it("menampilkan EmptyState saat list kosong", async () => {
    vi.stubGlobal("fetch", mockFetchForWorks(emptyPage));
    renderWithProviders(
      <Routes>
        <Route path="/library" element={<Library />} />
      </Routes>,
      ["/library"],
    );

    expect(await screen.findByText("Belum ada judul di library")).toBeInTheDocument();
  });
});

describe("WorkForm", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("menampilkan error validasi saat title kosong", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderWithProviders(
      <Routes>
        <Route path="/library/new" element={<WorkForm />} />
      </Routes>,
      ["/library/new"],
    );

    fireEvent.click(screen.getByRole("button", { name: "Simpan" }));

    expect(await screen.findByText("Judul wajib diisi.")).toBeInTheDocument();
    // Tidak ada request create yang dikirim saat validasi gagal.
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
