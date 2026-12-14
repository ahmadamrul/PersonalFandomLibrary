import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * Filter/tab halaman list yang tersimpan di URL (v1.8.10) — pola yang
 * sama dengan tab Perpustakaan (`?tab=` di Library.tsx).
 *
 * Masalah yang diperbaiki (laporan user 14 Des 2026): filter halaman
 * Karakter hanya hidup di state halaman, tidak ditulis ke URL — jadi
 * BACK browser setelah buka detail me-reset filter ke "Semua".
 * Perpustakaan tidak kena karena tab-nya sudah sinkron ke URL.
 *
 * Cara pakai: nilai filter dibaca dari query param (URL adalah sumber
 * kebenaran) dan setiap perubahan menulis kembali ke URL dengan
 * `replace: true` — seperti Library — supaya satu klik filter tidak
 * menumpuk satu entri history. BACK/FORWARD browser otomatis
 * mengembalikan filter yang sama karena halaman me-render dari URL.
 * Nilai yang sama dengan default tidak ditulis ke URL (URL tetap
 * bersih, mis. `/characters` bukan `/characters?favorite=&page=1`).
 * Nilai yang tidak valid di URL (mis. `?sort=bogus`) harus divalidasi
 * di halaman pemakai — hook ini hanya mengembalikan string mentah.
 */
export type UrlFilterDefaults = Record<string, string>;

export interface UrlFilters<T extends UrlFilterDefaults> {
  /** Nilai filter saat ini, dibaca dari URL (default bila param absen). */
  values: T;
  /** Ubah satu filter (dan tulis ke URL). */
  setFilter: (key: Extract<keyof T, string>, value: string) => void;
  /** Ubah beberapa filter sekaligus dalam satu entri history. */
  setFilters: (patch: Partial<T>) => void;
  /** Kembalikan semua filter ke default (hapus paramnya dari URL). */
  resetFilters: () => void;
}

export function useUrlFilters<T extends UrlFilterDefaults>(defaults: T): UrlFilters<T> {
  const [searchParams, setSearchParams] = useSearchParams();

  const values = useMemo(() => {
    const out: Record<string, string> = { ...defaults };
    for (const key of Object.keys(defaults)) {
      const raw = searchParams.get(key);
      if (raw !== null) out[key] = raw;
    }
    return out as T;
    // `defaults` harus konstanta level modul supaya identitasnya stabil.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, defaults]);

  const write = useCallback(
    (patch: Partial<T>) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [key, value] of Object.entries(patch)) {
            const text = value as string;
            if (!text || text === defaults[key]) next.delete(key);
            else next.set(key, text);
          }
          return next;
        },
        { replace: true },
      );
    },
    [defaults, setSearchParams],
  );

  const setFilter = useCallback(
    (key: Extract<keyof T, string>, value: string) => write({ [key]: value } as Partial<T>),
    [write],
  );

  const resetFilters = useCallback(() => {
    const patch = {} as Partial<T>;
    for (const key of Object.keys(defaults)) {
      patch[key as keyof T] = '' as T[keyof T];
    }
    write(patch);
  }, [defaults, write]);

  return { values, setFilter, setFilters: write, resetFilters };
}

/** Nomor halaman dari query param — tidak valid atau < 1 jatuh ke fallback. */
export function parsePageParam(raw: string | undefined, fallback = 1): number {
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : fallback;
}
