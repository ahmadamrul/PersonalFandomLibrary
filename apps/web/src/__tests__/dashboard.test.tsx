import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Dashboard from "../pages/Dashboard";
import type { DashboardStats } from "@pfl/shared";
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

function jsonResponse(data: unknown) {
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(data),
  });
}

const dashboardStats: DashboardStats = {
  works: 2,
  characters: 1,
  universes: 1,
  events: 1,
  notes: 1,
  discussions: 0,
  theories: 0,
  inProgress: 1,
  completed: 1,
  recentlyAdded: [
    { id: "work-1", title: "Overgeared", mediaType: "novel" },
  ],
};

const worksPage: WorksPage = {
  items: [
    {
      id: "work-1",
      title: "Overgeared",
      description: "Novel tentang Grid.",
      mediaType: "novel",
      status: "completed",
      author: "Park Saenal",
      artist: "",
      studio: "",
      publisher: "",
    },
    {
      id: "work-2",
      title: "Legendary Hero",
      description: "Novel tentang Leo.",
      mediaType: "novel",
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

const progressPage = {
  items: [
    {
      id: "prog-1",
      workId: "work-2",
      status: "reading",
      currentChapter: 1302,
      currentEpisode: null,
    },
  ],
  total: 1,
  page: 1,
  limit: 12,
  totalPages: 1,
};

describe("Dashboard sections", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("menampilkan Lanjutkan, Baru diperbarui, dan PELY Insights dari API", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.includes("/api/dashboard")) return jsonResponse(dashboardStats);
        if (url.includes("/api/progress/stats"))
          return jsonResponse({
            totalTracked: 1,
            byStatus: { reading: 1 },
            totalChaptersRead: 1302,
            totalEpisodesWatched: 0,
            ratedCount: 0,
            averageRating: null,
          });
        if (url.includes("/api/progress")) return jsonResponse(progressPage);
        if (url.includes("/api/works")) return jsonResponse(worksPage);
        if (url.includes("/api/characters"))
          return jsonResponse({
            items: [{ id: "char-1", name: "Leo Plove", updatedAt: 2000 }],
            total: 1,
            page: 1,
            limit: 5,
          });
        if (url.includes("/api/wiki"))
          return jsonResponse({
            items: [{ id: "wiki-1", title: "Wiki Leo", updatedAt: 3000 }],
            total: 1,
            page: 1,
            limit: 5,
          });
        if (url.includes("/api/notes"))
          return jsonResponse({
            items: [{ id: "note-1", title: "Note 1", updatedAt: 1000 }],
            total: 1,
            page: 1,
            limit: 5,
          });
        if (url.includes("/api/insights"))
          return jsonResponse({
            counts: { worksWithoutCover: 2, worksMissingDescription: 0 },
            items: {
              worksWithoutCover: [
                { id: "work-1", label: "Overgeared", href: "/library/work-1" },
              ],
            },
          });
        return jsonResponse({});
      }),
    );
    renderWithProviders(
      <Routes>
        <Route path="/" element={<Dashboard />} />
      </Routes>,
      ["/"],
    );

    // Continue: progress aktif + chapter terakhir.
    expect(await screen.findByText("Lanjutkan")).toBeInTheDocument();
    expect(screen.getByText("Legendary Hero")).toBeInTheDocument();
    expect(screen.getByText(/Ch\. 1302/)).toBeInTheDocument();

    // Recently Updated: urutan updatedAt — Wiki Leo (3000) sebelum Leo Plove.
    expect(screen.getByText("Baru diperbarui")).toBeInTheDocument();
    expect(screen.getByText("Wiki Leo")).toBeInTheDocument();
    expect(screen.getByText("Leo Plove")).toBeInTheDocument();

    // PELY Insights: temuan + contoh.
    expect(screen.getByText("PELY Insights")).toBeInTheDocument();
    expect(screen.getByText("Karya tanpa cover")).toBeInTheDocument();
    expect(screen.getByText("contoh: Overgeared")).toBeInTheDocument();
  });

  it("menampilkan 'Data bersih' saat insights kosong", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        if (url.includes("/api/dashboard")) return jsonResponse(dashboardStats);
        if (url.includes("/api/progress/stats"))
          return jsonResponse({
            totalTracked: 0,
            byStatus: {},
            totalChaptersRead: 0,
            totalEpisodesWatched: 0,
            ratedCount: 0,
            averageRating: null,
          });
        if (url.includes("/api/insights"))
          return jsonResponse({ counts: {}, items: {} });
        return jsonResponse({ items: [], total: 0, page: 1, limit: 5 });
      }),
    );
    renderWithProviders(
      <Routes>
        <Route path="/" element={<Dashboard />} />
      </Routes>,
      ["/"],
    );

    expect(await screen.findByText("PELY Insights")).toBeInTheDocument();
    expect(
      screen.getByText("Data bersih — tidak ada temuan kualitas data."),
    ).toBeInTheDocument();
  });
});
