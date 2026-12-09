import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import Layout from "../components/Layout";
import { fetchServerTheme, saveServerTheme } from "../lib/settings";

/**
 * Build publik tidak boleh memanggil /api/settings sama sekali.
 *
 * File terpisah dari serverTheme.test.tsx karena vi.mock appMode
 * berlaku per file test: di sini IS_PUBLIC_BUILD di-mock true.
 */
vi.mock("../lib/appMode", () => ({
  APP_MODE: "public",
  IS_PUBLIC_BUILD: true,
  resolveAppMode: () => "public" as const,
}));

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

describe("build publik: tema server tidak pernah dipanggil", () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.documentElement.classList.remove("dark");
  });

  it("fetchServerTheme / saveServerTheme langsung null/false tanpa fetch", async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ theme: "light" }),
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchServerTheme()).resolves.toBeNull();
    await expect(saveServerTheme("light")).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Layout mount tidak memanggil fetch sama sekali", async () => {
    window.localStorage.setItem("pfl-theme", "light");
    const fetchMock = vi.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({}),
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    renderLayout();

    await screen.findByText("PFL");
    // Efek mount sudah jalan saat ini (render di-act); tidak ada fetch
    // — baik /api/settings maupun badge Pembaruan.
    expect(fetchMock).not.toHaveBeenCalled();
    // Tema lokal dipertahankan.
    expect(
      screen.getByRole("button", { name: "Ganti ke tema gelap" }),
    ).toBeInTheDocument();
    expect(window.localStorage.getItem("pfl-theme")).toBe("light");
  });
});
