import { useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Lock } from "lucide-react";
import { Button, Card, Input } from "../components/ui";
import { login } from "../lib/auth";

/* ------------------------------------------------------------------ */
/* Login — private mode (round 3).                                     */
/*                                                                     */
/* Halaman login varian private; rutenya didaftarkan di router.tsx     */
/* (di luar AuthGuard supaya tidak berputar) dan redirect ke "/"       */
/* setelah login sukses. Hanya bicara ke API via ../lib/auth.          */
/* Build publik tidak mengimpor halaman ini sama sekali.               */
/* ------------------------------------------------------------------ */

export default function Login() {
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy || password.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const ok = await login(password);
      if (!ok) {
        setError("Password salah. Coba lagi.");
        return;
      }
      navigate("/", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login gagal. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-[70vh] items-center justify-center px-4">
      <Card className="w-full max-w-sm p-6">
        <div className="mb-5 flex flex-col items-center text-center">
          <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-muted text-[rgb(var(--color-text-muted))]">
            <Lock className="h-5 w-5" />
          </span>
          <h1 className="text-lg font-semibold">Masuk ke PFL</h1>
          <p className="mt-1 text-sm text-[rgb(var(--color-text-muted))]">
            Library ini dikunci. Masukkan password untuk melanjutkan.
          </p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="login-password" className="mb-1 block text-sm font-medium">
              Password
            </label>
            <Input
              id="login-password"
              type="password"
              autoComplete="current-password"
              autoFocus
              placeholder="Password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={busy}
            />
          </div>
          {error ? (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          ) : null}
          <Button type="submit" className="w-full" disabled={busy || password.length === 0}>
            {busy ? "Memeriksa…" : "Masuk"}
          </Button>
        </form>
      </Card>
    </div>
  );
}
