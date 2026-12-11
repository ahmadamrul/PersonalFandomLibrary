import type { DashboardStats } from '@pfl/shared';
import { getDashboard } from './api';
import { IS_PUBLIC_BUILD } from './appMode';
import { request } from './works';

/**
 * Fase 8 — Settings & Data.
 *
 * Preferensi aplikasi disimpan LOKAL di browser (localStorage), bukan di
 * server: tema, jumlah item per halaman, dan tampil/sembunyi spoiler.
 * Kunci "pfl-theme" dipakai bersama Layout (toggle tema di header);
 * perubahan tema dari Settings disiarkan lewat event "pfl-theme-change"
 * supaya state Layout ikut sinkron.
 *
 * Pengecualian: TEMA juga disinkronkan ke server di build privat
 * (GET/PUT endpoint settings, lihat fetchServerTheme/saveServerTheme di
 * bawah) supaya tema mengikuti user di semua perangkat. localStorage
 * tetap jadi fallback bila server tidak bisa dijangkau, dan build
 * publik tidak pernah memanggil endpoint itu (guard IS_PUBLIC_BUILD).
 *
 * Data & Backup memakai endpoint API: GET /api/export (unduh JSON),
 * POST /api/import (JSON), GET /api/backup (unduh file .db),
 * GET /api/activity (log aktivitas).
 */

export interface AppPreferences {
  /** "dark" | "light" — default "dark". */
  theme: 'dark' | 'light';
  /** Jumlah item per halaman default — default 20. */
  pageSize: number;
  /** Tampilkan konten yang ditandai spoiler — default true. */
  showSpoilers: boolean;
}

export const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'dark',
  pageSize: 20,
  showSpoilers: true,
};

export const PREFERENCES_STORAGE_KEY = 'pfl-settings';
export const THEME_STORAGE_KEY = 'pfl-theme';
export const THEME_CHANGE_EVENT = 'pfl-theme-change';

export function loadPreferences(): AppPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!raw) {
      // Fallback: tema yang sudah disimpan Layout sebelum Settings ada.
      const theme = window.localStorage.getItem(THEME_STORAGE_KEY);
      return {
        ...DEFAULT_PREFERENCES,
        theme: theme === 'light' ? 'light' : 'dark',
      };
    }
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object') return DEFAULT_PREFERENCES;
    const prefs = parsed as Partial<AppPreferences>;
    return {
      theme: prefs.theme === 'light' || prefs.theme === 'dark' ? prefs.theme : 'dark',
      pageSize:
        typeof prefs.pageSize === 'number' && prefs.pageSize > 0
          ? prefs.pageSize
          : DEFAULT_PREFERENCES.pageSize,
      showSpoilers:
        typeof prefs.showSpoilers === 'boolean'
          ? prefs.showSpoilers
          : DEFAULT_PREFERENCES.showSpoilers,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: AppPreferences): void {
  window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(prefs));
  applyTheme(prefs.theme);
}

/** Terapkan tema ke <html> + localStorage Layout + siarkan ke Layout. */
export function applyTheme(theme: 'dark' | 'light'): void {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: theme }));
}

/* ------------------------------------------------------------------ */
/* Tema server (sinkronisasi tema via server, build privat saja)       */
/* ------------------------------------------------------------------ */

/**
 * Ambil tema dari server (GET endpoint settings). Dipakai Layout sekali
 * saat mount; tema server menang atas localStorage.
 *
 * Tidak pernah throw: 404 (public mode) / 401 (tanpa sesi) / gagal
 * jaringan / respons tanpa tema valid semuanya menghasilkan null,
 * supaya pemanggil diam-diam memakai localStorage sebagai fallback.
 *
 * Path ditulis "/settings" (bukan path API lengkap): prefix "/api"
 * ditambahkan helper `request`, jadi string endpoint lengkap tidak
 * ada di source ini. Guard IS_PUBLIC_BUILD di dalam fungsi (dan di
 * pemanggil) memastikan build publik tidak pernah memanggil server —
 * Vite meng-inline flag itu sebagai literal, jadi cabang fetch bisa
 * dihapus dari bundle publik saat build.
 */
export async function fetchServerTheme(): Promise<'dark' | 'light' | null> {
  if (IS_PUBLIC_BUILD) return null;
  try {
    const data = await request<{ theme?: unknown }>('/settings');
    const theme = data === null || typeof data !== 'object' ? undefined : data.theme;
    return theme === 'dark' || theme === 'light' ? theme : null;
  } catch {
    return null;
  }
}

/**
 * Simpan tema ke server (PUT endpoint settings, body { theme }).
 * Fire-and-forget dari pemanggil: false kalau gagal (404/401/jaringan)
 * — toggle tema tetap jalan, localStorage tetap jadi sumber lokal.
 */
export async function saveServerTheme(theme: 'dark' | 'light'): Promise<boolean> {
  if (IS_PUBLIC_BUILD) return false;
  try {
    await request('/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ theme }),
    });
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Data & Backup                                                       */
/* ------------------------------------------------------------------ */

/** Unduh blob sebagai file lewat anchor sementara. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function exportData(): Promise<void> {
  const res = await fetch('/api/export');
  if (!res.ok) {
    throw new Error(`Export gagal (status ${res.status}).`);
  }
  const blob = await res.blob();
  downloadBlob(blob, 'pfl-export.json');
}

export async function backupDatabase(): Promise<void> {
  const res = await fetch('/api/backup');
  if (!res.ok) {
    throw new Error(`Backup gagal (status ${res.status}).`);
  }
  const blob = await res.blob();
  downloadBlob(blob, 'pfl-backup.db');
}

export interface ImportSummary {
  imported: number;
  skipped: number;
  /** Pesan/ringkasan tambahan dari API, bila ada. */
  message?: string;
}

function normalizeImportSummary(data: unknown): ImportSummary {
  if (data === null || typeof data !== 'object') {
    return { imported: 0, skipped: 0 };
  }
  const record = data as Record<string, unknown>;
  const imported = typeof record.imported === 'number' ? record.imported : 0;
  const skipped = typeof record.skipped === 'number' ? record.skipped : 0;
  return {
    imported,
    skipped,
    message: typeof record.message === 'string' ? record.message : undefined,
  };
}

/**
 * Import data dari file JSON yang dipilih user. File dibaca sebagai teks,
 * di-parse sebagai JSON, lalu dikirim apa adanya ke POST /api/import.
 */
/**
 * Baca isi file sebagai teks. `File.text()` dipakai bila ada; fallback ke
 * FileReader untuk environment lama (dan jsdom di test).
 */
function readFileText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Gagal membaca file.'));
    reader.readAsText(file);
  });
}

export async function importData(file: File): Promise<ImportSummary> {
  const text = await readFileText(file);
  let payload: unknown;
  try {
    payload = JSON.parse(text) as unknown;
  } catch {
    throw new Error('File bukan JSON yang valid.');
  }
  const data = await request<unknown>('/api/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return normalizeImportSummary(data);
}

/* ------------------------------------------------------------------ */
/* Activity Log                                                        */
/* ------------------------------------------------------------------ */

export interface ActivityEntry {
  id: string;
  entityType: string;
  entityId?: string | null;
  action: string;
  description?: string | null;
  // Detail JSON dari server (v1.7.6 menu Log): { actor, title,
  // changes: [{ field, old, new }] } untuk edit/penambahan/
  // penghapusan; entri lama bisa berbentuk lain (mis. proposalId).
  detail?: Record<string, unknown> | null;
  // Judul entitas hasil resolve server (v1.7.7) untuk entri lama yang
  // detail-nya tidak menyimpan judul; null bila detail.title sudah ada
  // atau entitasnya sudah tidak ada.
  entityTitle?: string | null;
  createdAt?: number | string;
}

export interface ActivityPage {
  items: ActivityEntry[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

function normalizeActivityPage(data: unknown): ActivityPage {
  if (Array.isArray(data)) {
    return {
      items: data as ActivityEntry[],
      total: data.length,
      page: 1,
      limit: data.length,
      totalPages: 1,
    };
  }
  const page = data as Partial<ActivityPage>;
  const items = Array.isArray(page.items) ? page.items : [];
  return {
    items,
    total: typeof page.total === 'number' ? page.total : items.length,
    page: typeof page.page === 'number' ? page.page : 1,
    limit: typeof page.limit === 'number' ? page.limit : 20,
    totalPages: typeof page.totalPages === 'number' ? page.totalPages : 1,
  };
}

export async function listActivity(params: {
  entityType?: string;
  // Filter jenis menu Log (v1.7.7) — diterapkan di server supaya
  // total/totalPages mengikuti hasil terfilter.
  kind?: 'penambahan' | 'edit' | 'penghapusan';
  page?: number;
  limit?: number;
}): Promise<ActivityPage> {
  const search = new URLSearchParams();
  if (params.entityType) search.set('entityType', params.entityType);
  if (params.kind) search.set('kind', params.kind);
  if (params.page !== undefined) search.set('page', String(params.page));
  if (params.limit !== undefined) search.set('limit', String(params.limit));
  const query = search.toString();
  const data = await request<unknown>(`/activity${query ? `?${query}` : ''}`);
  return normalizeActivityPage(data);
}

/** Jumlah data per entitas untuk seksi "Data & Backup" di Settings. */
export function getDataCounts(): Promise<DashboardStats> {
  return getDashboard();
}
