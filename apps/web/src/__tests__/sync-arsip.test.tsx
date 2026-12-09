import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import SyncArsip from "../pages/SyncArsip";

function renderSyncArsip() {
  return render(
    <MemoryRouter>
      <SyncArsip />
    </MemoryRouter>,
  );
}

const pendingProposals = [
  {
    id: "prop-update",
    arsipComicId: "arsip-damn",
    workId: "damn-reincarnation",
    title: "Damn Reincarnation",
    kind: "update",
    oldChapter: 21,
    newChapter: 32,
    oldCoverPath: null,
    newCoverUrl: "https://example.supabase.co/storage/v1/object/public/covers/damn.jpg",
    oldStatus: "reading",
    newStatus: null,
    arsipUpdatedAt: 1800000001000,
    pflUpdatedAt: 1797000000000,
    status: "pending",
    createdAt: 1800000002000,
  },
  {
    id: "prop-add",
    arsipComicId: "arsip-solo",
    workId: null,
    title: "Solo Leveling",
    kind: "add",
    oldChapter: null,
    newChapter: 179,
    oldCoverPath: null,
    newCoverUrl: null,
    oldStatus: null,
    newStatus: "reading",
    arsipUpdatedAt: 1800000001000,
    pflUpdatedAt: null,
    status: "pending",
    createdAt: 1800000002000,
  },
  {
    id: "prop-conflict",
    arsipComicId: "arsip-overgeared",
    workId: "overgeared",
    title: "Overgeared",
    kind: "conflict",
    oldChapter: 2059,
    newChapter: 2000,
    oldCoverPath: null,
    newCoverUrl: null,
    oldStatus: "completed",
    newStatus: null,
    arsipUpdatedAt: 1800000001000,
    pflUpdatedAt: 1797000000000,
    status: "pending",
    createdAt: 1800000002000,
  },
];

const refreshResponse = {
  checked: 9,
  added: 1,
  updated: 1,
  conflicts: 1,
  failures: [{ title: "Solo Leveling", error: "duplicate title in Arsip catalog — skipped" }],
};

function mockFetch() {
  return vi.fn((url: string, init?: RequestInit) => {
    if (url.includes("/api/sync/arsip/proposals") && (init as RequestInit | undefined)?.method === "POST") {
      // apply / reject — route by URL suffix
      if (url.includes("/apply")) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ applied: true, proposalId: "prop-update", kind: "update" }),
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ rejected: true, proposalId: "prop-update" }),
      });
    }
    if (url.includes("/api/sync/arsip/proposals")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ items: pendingProposals }),
      });
    }
    if (url.includes("/api/sync/arsip/refresh")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(refreshResponse),
      });
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
    });
  });
}

describe("Halaman Sync Arsip — proposal pending", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("render daftar proposal + badge kind + diff lama/baru tampil", async () => {
    vi.stubGlobal("fetch", mockFetch());
    renderSyncArsip();

    expect(await screen.findByText("Damn Reincarnation")).toBeInTheDocument();
    expect(screen.getByText("Solo Leveling")).toBeInTheDocument();
    expect(screen.getByText("Overgeared")).toBeInTheDocument();
    // Badge kind.
    expect(screen.getByText("Baru")).toBeInTheDocument();
    expect(screen.getByText("Update")).toBeInTheDocument();
    expect(screen.getByText("Konflik")).toBeInTheDocument();
    // Diff chapter: lama 21, baru 32.
    expect(screen.getByText("21")).toBeInTheDocument();
    expect(screen.getByText("32")).toBeInTheDocument();
    // Cover baru tampil sebagai thumbnail.
    expect(screen.getByAltText("Cover baru Damn Reincarnation")).toBeInTheDocument();
    // Catatan: tidak ada yang berubah otomatis.
    expect(screen.getByText(/Tidak ada yang berubah otomatis/)).toBeInTheDocument();
  });

  it("proposal konflik menampilkan tombol pilih sisi (Pakai Arsip / Pakai PFL)", async () => {
    vi.stubGlobal("fetch", mockFetch());
    renderSyncArsip();

    await screen.findByText("Overgeared");
    expect(screen.getByRole("button", { name: "Pakai Arsip" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pakai PFL" })).toBeInTheDocument();
    expect(
      screen.getByText(/Chapter dan waktu berlawanan arah/),
    ).toBeInTheDocument();
  });

  it("tombol Refresh dari Arsip memanggil endpoint + menampilkan ringkasan", async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal("fetch", fetchMock);
    renderSyncArsip();

    await screen.findByText("Damn Reincarnation");
    fireEvent.click(screen.getByRole("button", { name: "Refresh dari Arsip" }));

    expect(
      await screen.findByText(/Dicek 9 judul: 1 baru, 1 update, 1 konflik/),
    ).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(
        ([url, init]) =>
          typeof url === "string" &&
          url.includes("/api/sync/arsip/refresh") &&
          (init as RequestInit | undefined)?.method === "POST",
      ),
    ).toBe(true);
  });

  it("centang satu proposal -> Terapkan mengirim ID itu ke endpoint", async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal("fetch", fetchMock);
    renderSyncArsip();

    await screen.findByText("Damn Reincarnation");
    fireEvent.click(screen.getByLabelText("Pilih proposal Damn Reincarnation"));
    fireEvent.click(screen.getByRole("button", { name: /Terapkan yang dicentang \(1\)/ }));

    await waitFor(() => {
      const applyCall = fetchMock.mock.calls.find(
        ([url, init]) =>
          typeof url === "string" &&
          url.includes("/api/sync/arsip/proposals/prop-update/apply") &&
          (init as RequestInit | undefined)?.method === "POST",
      );
      expect(applyCall).toBeDefined();
    });
  });

  it("tombol Pakai PFL pada konflik mengirim side 'pfl'", async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal("fetch", fetchMock);
    renderSyncArsip();

    await screen.findByText("Overgeared");
    fireEvent.click(screen.getByRole("button", { name: "Pakai PFL" }));

    await waitFor(() => {
      const applyCall = fetchMock.mock.calls.find(
        ([url, init]) =>
          typeof url === "string" &&
          url.includes("/api/sync/arsip/proposals/prop-conflict/apply") &&
          (init as RequestInit | undefined)?.method === "POST",
      );
      expect(applyCall).toBeDefined();
      const body = JSON.parse(String((applyCall?.[1] as RequestInit | undefined)?.body ?? "{}")) as {
        side?: string;
      };
      expect(body.side).toBe("pfl");
    });
  });
});
