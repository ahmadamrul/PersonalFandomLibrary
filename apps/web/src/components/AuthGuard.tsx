import { useEffect, useState, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { getAuthStatus } from "../lib/auth";
import { Spinner } from "./ui";

type AuthState = "checking" | "authed" | "anon";

/**
 * Penjaga build PRIVATE: cek status login sekali saat aplikasi dimuat.
 *
 * Kontrak API (docs/PRIVATE_AUTH.md):
 *   GET /api/auth/status → { authenticated: boolean, passwordEnabled: boolean }
 *   - password tidak diaktifkan di server → { authenticated: true,
 *     passwordEnabled: false } — aplikasi terbuka, tanpa login.
 *   - password aktif + ada sesi (cookie HttpOnly) → authenticated: true.
 *   - password aktif + tanpa sesi → authenticated: false → arahkan ke /login.
 *
 * Status dicek lewat `getAuthStatus()` dari lib/auth.ts (dibuat agent
 * paralel, round 3). Bila endpoint belum didukung API / API tidak
 * terjangkau, helper itu throw dan guard fail-open (dianggap terbuka)
 * supaya dev lokal tanpa password dan tanpa API tetap bisa dibuka —
 * sama seperti sebelum ada login.
 *
 * Hanya dipakai router privat; build publik tidak mengimpor file ini
 * sama sekali (tidak ada rute/wiring login di varian publik).
 */
export default function AuthGuard({ children }: { children: ReactNode }) {
  const location = useLocation();
  const [state, setState] = useState<AuthState>("checking");

  useEffect(() => {
    let alive = true;
    getAuthStatus()
      .then((status) => {
        if (!alive) return;
        setState(
          status.authenticated || !status.passwordEnabled ? "authed" : "anon",
        );
      })
      .catch(() => {
        if (alive) setState("authed");
      });
    return () => {
      alive = false;
    };
  }, []);

  if (state === "checking") {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner className="h-6 w-6" />
      </div>
    );
  }

  if (state === "anon") {
    return (
      <Navigate to="/login" replace state={{ from: location.pathname }} />
    );
  }

  return <>{children}</>;
}
