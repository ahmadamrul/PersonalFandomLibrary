import type { ApiError, DashboardStats } from "@pfl/shared";

const API_BASE = "/api";

async function parseJson<T>(res: Response): Promise<T> {
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      data !== null &&
      typeof data === "object" &&
      "error" in data &&
      (data as ApiError).error !== null &&
      typeof (data as ApiError).error === "object" &&
      typeof (data as ApiError).error.message === "string"
        ? (data as ApiError).error.message
        : `Request failed with status ${res.status}`;
    throw new Error(message);
  }
  return data as T;
}

export async function apiGet<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`);
  return parseJson<T>(res);
}

export async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return parseJson<T>(res);
}

export async function apiDelete<T>(path: string): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { method: "DELETE" });
  return parseJson<T>(res);
}

export function getDashboard(): Promise<DashboardStats> {
  return apiGet<DashboardStats>("/dashboard");
}

export function getHealth(): Promise<{ status: string; version?: string }> {
  return apiGet<{ status: string; version?: string }>("/health");
}
