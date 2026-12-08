import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import WorkDetail from "../pages/WorkDetail";
import {
  groupCharactersByRole,
  roleGroupLabel,
} from "../components/WorkWikiTab";
import type { ListPage, WikiPage } from "../lib/knowledge";
import type { Work, WorkCharacter } from "../lib/works";

function createClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

function renderWorkDetail(initialEntries: string[]) {
  const client = createClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={initialEntries}>
        <Routes>
          <Route path="/library/:id" element={<WorkDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const overgearedWork: Work = {
  id: "overgeared",
  title: "Overgeared",
  description: "Grid, pemain Satisfy yang jadi blacksmith legendaris.",
  mediaType: "novel",
  status: "completed",
  author: "Park Saenal",
  artist: "",
  studio: "Redice Studio",
  publisher: "",
  rating: 90,
  genres: ["Fantasy"],
  tags: [],
};

const firstFrostWork: Work = {
  id: "the-first-frost",
  title: "The First Frost",
  description: "Wen Yifan dan Sang Yan bertemu lagi setelah bertahun-tahun.",
  mediaType: "drama",
  status: "completed",
  author: "",
  artist: "",
  studio: "",
  publisher: "",
  genres: [],
  tags: [],
};

const overgearedCharacters: WorkCharacter[] = [
  {
    id: "app-1",
    characterId: "grid",
    name: "Grid",
    portraitPath: null,
    role: "main",
    firstAppearance: "Ch. 1",
  },
  {
    id: "app-2",
    characterId: "irene",
    name: "Irene",
    portraitPath: null,
    role: "supporting",
  },
  {
    id: "app-3",
    characterId: "jishuka",
    name: "Jishuka",
    portraitPath: null,
    role: "supporting",
  },
];

const firstFrostCharacters: WorkCharacter[] = [
  {
    id: "app-4",
    characterId: "wen-yifan",
    name: "Wen Yifan",
    portraitPath: null,
    role: "main",
  },
  {
    id: "app-5",
    characterId: "sang-yan",
    name: "Sang Yan",
    portraitPath: null,
    role: "main",
  },
];

const wikiPages: ListPage<WikiPage> = {
  items: [
    {
      id: "wiki-1",
      workId: "overgeared",
      title: "Grid dan Pagma",
      contentMarkdown: "Rahasia besar Grid sebagai pewaris Pagma.",
      spoilerLevel: "major",
      sourceVerification: "canon",
    },
  ],
  total: 1,
  page: 1,
  limit: 5,
};

const emptyPage = { items: [], total: 0, page: 1, limit: 5 };

function mockFetch() {
  return vi.fn((url: string) => {
    const body = (data: unknown, ok = true, status = 200) => ({
      ok,
      status,
      json: () => Promise.resolve(data),
    });
    if (url.includes("/api/works/overgeared/characters")) {
      return Promise.resolve(body(overgearedCharacters));
    }
    if (url.includes("/api/works/the-first-frost/characters")) {
      return Promise.resolve(body(firstFrostCharacters));
    }
    if (url.includes("/api/works/overgeared")) {
      return Promise.resolve(body(overgearedWork));
    }
    if (url.includes("/api/works/the-first-frost")) {
      return Promise.resolve(body(firstFrostWork));
    }
    if (url.includes("/api/wiki")) return Promise.resolve(body(wikiPages));
    if (url.includes("/api/characters")) {
      return Promise.resolve(body(emptyPage));
    }
    if (url.includes("/api/progress")) {
      return Promise.resolve(
        body({ error: { code: "NOT_FOUND", message: "not found" } }, false, 404),
      );
    }
    return Promise.resolve(body(emptyPage));
  });
}

describe("groupCharactersByRole", () => {
  it("mengelompokkan main/supporting/npc dan membuang grup kosong", () => {
    const groups = groupCharactersByRole([
      ...overgearedCharacters,
      {
        id: "app-9",
        characterId: "npc-1",
        name: "Pedagang",
        portraitPath: null,
        role: "npc",
      },
      // Role tak dikenal / null dibaca sebagai supporting.
      {
        id: "app-10",
        characterId: "mystery",
        name: "Misterius",
        portraitPath: null,
        role: "cameo" as WorkCharacter["role"],
      },
    ]);
    expect(groups.map((group) => group.role)).toEqual([
      "main",
      "supporting",
      "npc",
    ]);
    expect(
      groups.find((group) => group.role === "supporting")?.items.map((c) => c.name),
    ).toEqual(["Irene", "Jishuka", "Misterius"]);
  });

  it("label grup drama memakai istilah cast", () => {
    expect(roleGroupLabel("main", true)).toBe("Pemeran Utama");
    expect(roleGroupLabel("supporting", true)).toBe("Pemeran Pendukung");
    expect(roleGroupLabel("main", false)).toBe("Main Character");
  });
});

describe("WorkDetail — tab Wiki", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("menampilkan infobox, sinopsis, dan grid karakter per role dengan link ke detail karakter", async () => {
    vi.stubGlobal("fetch", mockFetch());
    renderWorkDetail(["/library/overgeared"]);

    expect(await screen.findByText("Overgeared")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Wiki" }));

    // Infobox + sinopsis.
    expect(await screen.findByText("Park Saenal")).toBeInTheDocument();
    expect(
      screen.getByText("Grid, pemain Satisfy yang jadi blacksmith legendaris."),
    ).toBeInTheDocument();

    // Grup karakter dari API, bukan hardcode.
    expect(await screen.findByText("Main Character (1)")).toBeInTheDocument();
    expect(screen.getByText("Supporting (2)")).toBeInTheDocument();
    expect(screen.queryByText(/NPC/)).not.toBeInTheDocument();

    const gridLink = screen.getByRole("link", { name: /Grid Main/ });
    expect(gridLink).toHaveAttribute("href", "/characters/grid");
    expect(screen.getByRole("link", { name: /Irene/ })).toHaveAttribute(
      "href",
      "/characters/irene",
    );
  });

  it("konten wiki bertanda spoiler major tetap collapsed sampai dibuka", async () => {
    vi.stubGlobal("fetch", mockFetch());
    renderWorkDetail(["/library/overgeared"]);

    expect(await screen.findByText("Overgeared")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Wiki" }));

    await screen.findByText("Main Character (1)");
    expect(
      screen.queryByText("Rahasia besar Grid sebagai pewaris Pagma."),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Tampilkan spoiler" }));
    await waitFor(() =>
      expect(
        screen.getByText("Rahasia besar Grid sebagai pewaris Pagma."),
      ).toBeInTheDocument(),
    );
  });

  it("drama memakai label Cast dan Pemeran Utama", async () => {
    vi.stubGlobal("fetch", mockFetch());
    renderWorkDetail(["/library/the-first-frost"]);

    expect(await screen.findByText("The First Frost")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Wiki" }));

    expect(await screen.findByText("Cast")).toBeInTheDocument();
    expect(await screen.findByText("Pemeran Utama (2)")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Wen Yifan/ })).toHaveAttribute(
      "href",
      "/characters/wen-yifan",
    );
  });
});
