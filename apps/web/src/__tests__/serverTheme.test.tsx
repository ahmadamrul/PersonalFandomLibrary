import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Layout from "../components/Layout";
import { fetchServerTheme, saveServerTheme } from "../lib/settings";

/**
 * Sinkronisasi tema via server (build privat).
 *
 * Kontrak API (dikerjakan pekerja API): GET /api/settings -> { theme },
 * PUT /api/settings body { theme }. Keduanya privat (404 di public mode,
 * 401 tanpa sesi) — helper di lib/settings tidak pernah throw untuk
 * kasus itu, melainkan null / false supaya Layout diam-diam memakai
 * localStorage.
 */

type FetchMock = ReturnType<typeof vi.fn>;

function okJson(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) };
}

function errJson(status: number) {
  return {
    ok: false,
    status,
    json: () =>
      Promise.resolve({ error: { code: "ERR", message: `status ${status}` } }),
  };
}

describe("fetchServerTheme / saveServerTheme", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("GET /api/settings mengembalikan tema server", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(okJson({ theme: "light" })));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchServerTheme()).resolves.toBe("light");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/settings", undefined);
  });

  it("GET 404 / 401 / gagal jaringan mengembalikan null, bukan throw", async () => {
    for (const response of [
      errJson(404),
      errJson(401),
      errJson(500),
    ]) {
      const fetchMock = vi.fn(() => Promise.resolve(response));
      vi.stubGlobal("fetch", fetchMock);
      await expect(fetchServerTheme()).resolves.toBeNull();
    }

    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
    await expect(fetchServerTheme()).resolves.toBeNull();
  });

  it("respons tanpa tema valid mengembalikan null", async () => {
    for (const body of [{}, { theme: "blue" }, { theme: null }, null]) {
      const fetchMock = vi.fn(() => Promise.resolve(okJson(body)));
      vi.stubGlobal("fetch", fetchMock);
      await expect(fetchServerTheme()).resolves.toBeNull();
    }
  });

  it("PUT /api/settings mengirim { theme } dan mengembalikan true", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(okJson({ theme: "dark" })));
    vi.stubGlobal("fetch", fetchMock);

    await expect(saveServerTheme("dark")).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/settings",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ theme: "dark" }),
      }),
    );
  });

  it("PUT gagal mengembalikan false, bukan throw", async () => {
    const fetchMock = vi.fn(() => Promise.resolve(errJson(401)));
    vi.stubGlobal("fetch", fetchMock);
    await expect(saveServerTheme("light")).resolves.toBe(false);

    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
    await expect(saveServerTheme("light")).resolves.toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* Layout                                                              */
/* ------------------------------------------------------------------ */

function renderLayout() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/"]}>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<div>Home</div>} />
            <Route path="library" element={<div>Library page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Mock fetch: /api/settings dijawab tema server, endpoint lain {}. */
function mockFetchForLayout(
  serverTheme: unknown,
  serverStatus = 200,
): FetchMock {
  return vi.fn((url: string, init?: RequestInit) => {
    if (String(url).includes("/api/settings")) {
      if (init?.method === "PUT") {
        return Promise.resolve(okJson({ theme: "dark" }));
      }
      if (serverStatus !== 200) {
        return Promise.resolve(errJson(serverStatus));
      }
      return Promise.resolve(okJson(serverTheme));
    }
    return Promise.resolve(okJson({}));
  });
}

function settingsCalls(fetchMock: FetchMock) {
  return fetchMock.mock.calls.filter(([url]) =>
    String(url).includes("/api/settings"),
  );
}

describe("Layout: tema server", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.documentElement.classList.remove("dark");
  });

  it("fetch-on-load menerapkan tema server (menang atas localStorage)", async () => {
    window.localStorage.setItem("pfl-theme", "light");
    const fetchMock = mockFetchForLayout({ theme: "dark" });
    vi.stubGlobal("fetch", fetchMock);
    renderLayout();

    await screen.findByText("PFL");
    // Tema server "dark": tombol berubah ke "Ganti ke tema terang".
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Ganti ke tema terang" }),
      ).toBeInTheDocument(),
    );
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem("pfl-theme")).toBe("dark");

    // GET sekali saat mount, tanpa PUT (load tidak menyimpan balik).
    const calls = settingsCalls(fetchMock);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[1]).toBeUndefined();
  });

  it("toggle tema menyimpan ke server (PUT) dan tetap jalan bila PUT gagal", async () => {
    window.localStorage.setItem("pfl-theme", "dark");
    const fetchMock = mockFetchForLayout({ theme: "dark" });
    vi.stubGlobal("fetch", fetchMock);
    renderLayout();

    await screen.findByText("PFL");
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Ganti ke tema terang" }),
      ).toBeInTheDocument(),
    );
    // Load saja tidak PUT.
    expect(
      settingsCalls(fetchMock).filter(([, init]) => init?.method === "PUT"),
    ).toHaveLength(0);

    fireEvent.click(
      screen.getByRole("button", { name: "Ganti ke tema terang" }),
    );

    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Ganti ke tema gelap" }),
      ).toBeInTheDocument(),
    );
    expect(window.localStorage.getItem("pfl-theme")).toBe("light");
    const puts = settingsCalls(fetchMock).filter(
      ([, init]) => init?.method === "PUT",
    );
    expect(puts).toHaveLength(1);
    expect(puts[0]?.[1]).toMatchObject({
      method: "PUT",
      body: JSON.stringify({ theme: "light" }),
    });
  });

  it("GET gagal (404) -> tetap pakai localStorage, tidak crash", async () => {
    window.localStorage.setItem("pfl-theme", "light");
    const fetchMock = mockFetchForLayout({ theme: "dark" }, 404);
    vi.stubGlobal("fetch", fetchMock);
    renderLayout();

    await screen.findByText("PFL");
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/settings", undefined),
    );
    // Tema lokal "light" dipertahankan.
    expect(
      screen.getByRole("button", { name: "Ganti ke tema gelap" }),
    ).toBeInTheDocument();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(window.localStorage.getItem("pfl-theme")).toBe("light");
  });

  it("GET gagal jaringan -> tetap pakai localStorage, tidak crash", async () => {
    window.localStorage.setItem("pfl-theme", "light");
    const fetchMock = vi.fn((url: string) => {
      if (String(url).includes("/api/settings")) {
        return Promise.reject(new Error("offline"));
      }
      return Promise.resolve(okJson({}));
    });
    vi.stubGlobal("fetch", fetchMock);
    renderLayout();

    await screen.findByText("PFL");
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/settings", undefined),
    );
    expect(
      screen.getByRole("button", { name: "Ganti ke tema gelap" }),
    ).toBeInTheDocument();
    expect(window.localStorage.getItem("pfl-theme")).toBe("light");
  });
});
