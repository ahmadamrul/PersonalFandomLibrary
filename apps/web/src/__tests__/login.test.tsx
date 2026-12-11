import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import AuthGuard from "../components/AuthGuard";
import Login from "../pages/Login";

/**
 * Tes web alur login varian private (round 3, integrator/QA).
 *
 * AuthGuard + halaman Login diuji di level web (render + fetch mock);
 * kontrak API-nya sendiri (401/429/cookie/logout) sudah diuji di
 * apps/api/src/__tests__/auth.test.ts — tidak diduplikasi di sini.
 *
 * Catatan: tes memakai MemoryRouter biasa (bukan createMemoryRouter /
 * RouterProvider), karena data router membuat Request undici dengan
 * AbortSignal jsdom dan itu melempar di lingkungan tes ini.
 */

function mockFetch(impl: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => Promise.resolve(impl(url, init))),
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}

function renderGuarded(statusBody: unknown | Error) {
  if (statusBody instanceof Error) {
    mockFetch(() => Promise.reject(statusBody));
  } else {
    mockFetch((url) => {
      if (url === "/api/auth/status") return jsonResponse(statusBody);
      return jsonResponse({}, 404);
    });
  }
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route
          path="/"
          element={
            <AuthGuard>
              <div>Konten Terlindungi</div>
            </AuthGuard>
          }
        />
        <Route path="/login" element={<div>Halaman Login</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

function renderLogin(loginStatus: 200 | 401 | 429) {
  mockFetch((url) => {
    if (url === "/api/auth/login") {
      if (loginStatus === 200) return jsonResponse({ ok: true }, 200);
      if (loginStatus === 429) return jsonResponse({ error: "too_many_requests" }, 429);
      return jsonResponse({ error: "unauthorized" }, 401);
    }
    return jsonResponse({}, 404);
  });
  return render(
    <MemoryRouter initialEntries={["/login"]}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/" element={<div>Beranda Private</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("AuthGuard", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("mengarahkan ke /login bila password aktif dan belum login", async () => {
    renderGuarded({ authenticated: false, passwordEnabled: true });
    await waitFor(() => expect(screen.getByText("Halaman Login")).toBeInTheDocument());
    expect(screen.queryByText("Konten Terlindungi")).toBeNull();
  });

  it("membuka konten bila sudah login", async () => {
    renderGuarded({ authenticated: true, passwordEnabled: true });
    await waitFor(() =>
      expect(screen.getByText("Konten Terlindungi")).toBeInTheDocument(),
    );
  });

  it("membuka konten bila password tidak diaktifkan di server", async () => {
    renderGuarded({ authenticated: false, passwordEnabled: false });
    await waitFor(() =>
      expect(screen.getByText("Konten Terlindungi")).toBeInTheDocument(),
    );
  });

  it("fail-open bila /api/auth/status tidak terjangkau", async () => {
    renderGuarded(new Error("API tidak terjangkau"));
    await waitFor(() =>
      expect(screen.getByText("Konten Terlindungi")).toBeInTheDocument(),
    );
  });
});

describe("Login", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("password salah menampilkan pesan dan tetap di /login", async () => {
    renderLogin(401);
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "salah" } });
    fireEvent.click(screen.getByRole("button", { name: "Masuk" }));
    await waitFor(() =>
      expect(screen.getByText("Password salah. Coba lagi.")).toBeInTheDocument(),
    );
    expect(screen.getByRole("button", { name: "Masuk" })).toBeInTheDocument();
  });

  it("password benar mengarahkan ke beranda", async () => {
    renderLogin(200);
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "benar" } });
    fireEvent.click(screen.getByRole("button", { name: "Masuk" }));
    await waitFor(() =>
      expect(screen.getByText("Beranda Private")).toBeInTheDocument(),
    );
  });

  it("rate limit menampilkan pesan tunggu", async () => {
    renderLogin(429);
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "benar" } });
    fireEvent.click(screen.getByRole("button", { name: "Masuk" }));
    await waitFor(() =>
      expect(screen.getByText(/Terlalu banyak percobaan gagal/)).toBeInTheDocument(),
    );
  });
});
