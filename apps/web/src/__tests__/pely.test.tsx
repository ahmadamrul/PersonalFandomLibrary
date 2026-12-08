import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import PelyChat from "../components/PelyChat";
import PelyPanel from "../components/PelyPanel";
import Pely from "../pages/Pely";
import { getProvider, listConversations } from "../lib/pely";
import type { PelyChatResponse, PelyMessage } from "../lib/pely";

function jsonResponse(data: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(data),
  };
}

const pelyReply: PelyMessage = {
  id: "m-2",
  role: "pely",
  content: "Overgeared ada di library kamu.",
  links: [{ label: "Overgeared", href: "/library/work-1" }],
  createdAt: "2026-12-08T12:00:00.000Z",
};

const chatResponse: PelyChatResponse = {
  conversationId: "conv-1",
  message: pelyReply,
  intent: "search",
};

const historyResponse = {
  conversation: {
    id: "conv-1",
    title: "Tanya Overgeared",
    createdAt: "2026-12-08T11:00:00.000Z",
    updatedAt: "2026-12-08T12:00:00.000Z",
  },
  messages: [
    {
      id: "m-1",
      role: "user",
      content: "Cari Overgeared",
      createdAt: "2026-12-08T11:59:00.000Z",
    },
    pelyReply,
  ],
};

let fetchMock: ReturnType<typeof vi.fn>;

function renderChat(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

describe("PelyChat", () => {
  beforeEach(() => {
    fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url === "/api/pely/chat" && init?.method === "POST") {
        return Promise.resolve(jsonResponse(chatResponse));
      }
      if (url === "/api/pely/chat/confirm" && init?.method === "POST") {
        return Promise.resolve(
          jsonResponse({
            ok: true,
            message: {
              id: "m-3",
              role: "pely",
              content: "Oke, sudah dijalankan.",
              createdAt: "2026-12-08T12:01:00.000Z",
            },
          }),
        );
      }
      if (url === "/api/pely/conversations/conv-1" && init?.method === "DELETE") {
        return Promise.resolve(jsonResponse(null, 204));
      }
      if (url === "/api/pely/conversations/conv-1") {
        return Promise.resolve(jsonResponse(historyResponse));
      }
      return Promise.resolve(jsonResponse({ error: { message: "not found" } }, 404));
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  it("menampilkan banner jujur dan suggested prompts saat kosong", () => {
    renderChat(<PelyChat conversationId={null} />);
    expect(
      screen.getByText(
        "PELY saat ini asisten lokal — jawabannya dari data library kamu.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByText("Halo, aku PELY 📚")).toBeInTheDocument();
    expect(screen.getByText("Cari Overgeared")).toBeInTheDocument();
    expect(screen.getByText("Ada teori yang belum terjawab?")).toBeInTheDocument();
  });

  it("memuat riwayat saat conversationId diberikan", async () => {
    renderChat(<PelyChat conversationId="conv-1" />);
    expect(await screen.findByText("Overgeared ada di library kamu.")).toBeInTheDocument();
    expect(screen.getByText("Cari Overgeared")).toBeInTheDocument();
  });

  it("kirim pesan menampilkan balasan PELY beserta link", async () => {
    const onCreated = vi.fn();
    renderChat(<PelyChat conversationId={null} onConversationCreated={onCreated} />);

    fireEvent.change(screen.getByLabelText("Tulis pesan untuk PELY"), {
      target: { value: "Cari Overgeared" },
    });
    fireEvent.click(screen.getByLabelText("Kirim pesan"));

    expect(await screen.findByText("Overgeared ada di library kamu.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Overgeared" })).toHaveAttribute(
      "href",
      "/library/work-1",
    );
    expect(onCreated).toHaveBeenCalledWith("conv-1");
  });

  it("menampilkan indikator mengetik saat menunggu balasan", async () => {
    let resolveChat!: (value: ReturnType<typeof jsonResponse>) => void;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<ReturnType<typeof jsonResponse>>((resolve) => {
          resolveChat = resolve;
        }),
    );
    renderChat(<PelyChat conversationId={null} />);

    fireEvent.change(screen.getByLabelText("Tulis pesan untuk PELY"), {
      target: { value: "Cari Overgeared" },
    });
    fireEvent.click(screen.getByLabelText("Kirim pesan"));

    expect(await screen.findByText("PELY sedang mengetik...")).toBeInTheDocument();
    resolveChat(jsonResponse(chatResponse));
    expect(await screen.findByText("Overgeared ada di library kamu.")).toBeInTheDocument();
  });

  it("suggested prompt mengisi input", () => {
    renderChat(<PelyChat conversationId={null} />);
    fireEvent.click(screen.getByText("Periksa library gue"));
    expect(screen.getByLabelText("Tulis pesan untuk PELY")).toHaveValue(
      "Periksa library gue",
    );
  });

  it("kartu konfirmasi muncul dan tombol Ya memanggil confirm", async () => {
    fetchMock.mockImplementation((url: string, init?: RequestInit) => {
      if (url === "/api/pely/chat" && init?.method === "POST") {
        return Promise.resolve(
          jsonResponse({
            ...chatResponse,
            pendingConfirmation: {
              actionId: "act-1",
              summary: "Tandai Overgeared sebagai selesai?",
              danger: false,
            },
          }),
        );
      }
      if (url === "/api/pely/chat/confirm" && init?.method === "POST") {
        return Promise.resolve(
          jsonResponse({
            ok: true,
            message: {
              id: "m-3",
              role: "pely",
              content: "Oke, sudah dijalankan.",
              createdAt: "2026-12-08T12:01:00.000Z",
            },
          }),
        );
      }
      if (url === "/api/pely/conversations/conv-1") {
        return Promise.resolve(jsonResponse(historyResponse));
      }
      return Promise.resolve(jsonResponse({ error: { message: "not found" } }, 404));
    });
    renderChat(<PelyChat conversationId="conv-1" />);

    // Tunggu riwayat selesai dimuat dulu.
    await screen.findByText("Overgeared ada di library kamu.");

    fireEvent.change(screen.getByLabelText("Tulis pesan untuk PELY"), {
      target: { value: "Tandai Overgeared selesai" },
    });
    fireEvent.click(screen.getByLabelText("Kirim pesan"));

    expect(
      await screen.findByText("Tandai Overgeared sebagai selesai?"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText("Ya, jalankan"));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/pely/chat/confirm",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            conversationId: "conv-1",
            actionId: "act-1",
            confirmed: true,
          }),
        }),
      );
    });
    expect(await screen.findByText("Oke, sudah dijalankan.")).toBeInTheDocument();
  });

  it("clear conversation memanggil DELETE setelah konfirmasi", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const onCleared = vi.fn();
    renderChat(
      <PelyChat conversationId="conv-1" onConversationCleared={onCleared} />,
    );
    await screen.findByText("Overgeared ada di library kamu.");

    fireEvent.click(screen.getByLabelText("Hapus percakapan"));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/pely/conversations/conv-1", {
        method: "DELETE",
      });
    });
    expect(onCleared).toHaveBeenCalled();
  });
});

describe("PelyPanel", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse({ items: [] })),
    );
  });

  it("tombol mengambang membuka dan menutup panel chat", async () => {
    renderChat(<PelyPanel />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Buka chat PELY"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(
      screen.getByText(
        "PELY saat ini asisten lokal — jawabannya dari data library kamu.",
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Tutup chat PELY"));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });
});

describe("halaman Pely", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({
          items: [
            {
              id: "conv-1",
              title: "Tanya Overgeared",
              createdAt: "2026-12-08T11:00:00.000Z",
              updatedAt: "2026-12-08T12:00:00.000Z",
            },
          ],
        }),
      ),
    );
  });

  it("menampilkan daftar percakapan dan tombol percakapan baru", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <Pely />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Tanya Overgeared")).toBeInTheDocument();
    expect(screen.getByText("Percakapan baru")).toBeInTheDocument();
  });
});

describe("lib/pely", () => {
  beforeEach(() => {
    fetchMock = vi.fn((url: string) => {
      if (url === "/api/pely/provider") {
        return Promise.resolve(jsonResponse({ provider: "local", available: true }));
      }
      if (url === "/api/pely/conversations") {
        return Promise.resolve(jsonResponse({ items: [] }));
      }
      return Promise.resolve(jsonResponse({ error: { message: "not found" } }, 404));
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  it("getProvider mengembalikan provider lokal", async () => {
    await expect(getProvider()).resolves.toEqual({
      provider: "local",
      available: true,
    });
  });

  it("listConversations mengembalikan items", async () => {
    await expect(listConversations()).resolves.toEqual([]);
  });
});
