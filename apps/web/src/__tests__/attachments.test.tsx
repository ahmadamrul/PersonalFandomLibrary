import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AttachmentsSection from "../components/AttachmentsSection";
import { validateAttachmentFile } from "../lib/attachments";

function createClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

function renderWithProviders(ui: React.ReactElement) {
  const client = createClient();
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

const attachmentsData = {
  items: [
    {
      id: "att-1",
      entityType: "work",
      entityId: "work-1",
      fileName: "cover-art.png",
      mimeType: "image/png",
      sizeBytes: 204800,
      createdAt: "2026-12-01T10:00:00.000Z",
    },
    {
      id: "att-2",
      entityType: "work",
      entityId: "work-1",
      fileName: "catatan.pdf",
      mimeType: "application/pdf",
      sizeBytes: 524288,
      createdAt: "2026-12-02T10:00:00.000Z",
    },
  ],
  total: 2,
};

function mockFetch() {
  return vi.fn((url: string, init?: RequestInit) => {
    if (url.includes("/api/attachments") && init?.method === "DELETE") {
      return Promise.resolve({ ok: true, status: 204, json: () => Promise.resolve(null) });
    }
    if (url.includes("/api/attachments") && init?.method === "POST") {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            id: "att-3",
            entityType: "work",
            entityId: "work-1",
            fileName: "baru.txt",
            sizeBytes: 100,
          }),
      });
    }
    if (url.includes("/api/attachments")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(attachmentsData),
      });
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      json: () => Promise.resolve({}),
    });
  });
}

describe("AttachmentsSection", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("menampilkan daftar lampiran dengan nama, ukuran, dan tautan unduh", async () => {
    vi.stubGlobal("fetch", mockFetch());
    renderWithProviders(
      <AttachmentsSection entityType="work" entityId="work-1" />,
    );

    expect(await screen.findByText("cover-art.png")).toBeInTheDocument();
    expect(screen.getByText("catatan.pdf")).toBeInTheDocument();
    expect(screen.getByText(/200\.0 KB/)).toBeInTheDocument();
    expect(screen.getByText(/512\.0 KB/)).toBeInTheDocument();
    const downloadLink = screen
      .getAllByText("Unduh")[0]
      ?.closest("a");
    expect(downloadLink?.getAttribute("href")).toBe(
      "/api/attachments/att-1/download",
    );
  });

  it("menolak file executable sebelum upload dengan pesan jelas", async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal("fetch", fetchMock);
    renderWithProviders(
      <AttachmentsSection entityType="work" entityId="work-1" />,
    );

    await screen.findByText("cover-art.png");
    const file = new File(["MZ"], "virus.exe", { type: "application/octet-stream" });
    fireEvent.change(screen.getByLabelText("Pilih file lampiran"), {
      target: { files: [file] },
    });

    expect(
      await screen.findByText(/File \.exe tidak boleh diunggah/),
    ).toBeInTheDocument();
    // Tidak ada POST upload yang terjadi.
    expect(
      fetchMock.mock.calls.some(
        ([, init]) => (init as RequestInit | undefined)?.method === "POST",
      ),
    ).toBe(false);
  });

  it("hapus meminta konfirmasi lalu memanggil DELETE", async () => {
    const fetchMock = mockFetch();
    vi.stubGlobal("fetch", fetchMock);
    renderWithProviders(
      <AttachmentsSection entityType="work" entityId="work-1" />,
    );

    await screen.findByText("cover-art.png");
    fireEvent.click(screen.getByLabelText("Hapus cover-art.png"));

    const confirmButton = await screen.findByText("Ya, hapus");
    fireEvent.click(confirmButton);

    await waitFor(() => {
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) =>
            String(url).includes("/api/attachments/att-1") &&
            (init as RequestInit | undefined)?.method === "DELETE",
        ),
      ).toBe(true);
    });
  });
});

describe("validateAttachmentFile", () => {
  it("menolak .exe/.sh dan file di atas 10 MB, menerima file biasa", () => {
    const exe = new File(["x"], "a.exe");
    expect(validateAttachmentFile(exe)).toMatch(/\.exe tidak boleh/);

    const sh = new File(["x"], "script.sh");
    expect(validateAttachmentFile(sh)).toMatch(/\.sh tidak boleh/);

    const huge = new File([new ArrayBuffer(11 * 1024 * 1024)], "big.pdf");
    expect(validateAttachmentFile(huge)).toMatch(/melebihi batas/);

    const ok = new File(["hello"], "notes.txt", { type: "text/plain" });
    expect(validateAttachmentFile(ok)).toBeNull();
  });
});
