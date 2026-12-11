import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import type { RouteObject } from 'react-router-dom';
import { resolveAppMode } from '../lib/appMode';
import { privateRoutes } from '../router';
import { PUBLIC_ROUTE_PATHS, publicRoutes } from '../router-public';
import PublicHome from '../pages/PublicHome';

/**
 * Tes pemisahan build public vs private (round 3, arah baru).
 *
 * Yang diuji di sini: flag build-time, daftar rute publik, dan fakta
 * bahwa beranda publik tidak menyediakan jalan kembali ke varian
 * private. Tes runtime toggle lama (viewModes.test.tsx) DIHAPUS
 * bersama lib/viewMode.tsx — toggle itu sudah tidak ada.
 */

const REQUIRED_PUBLIC_PATHS = [
  '/',
  '/library',
  '/library/:id',
  '/persons/:id',
  '/wiki',
  '/wiki/:id',
  '/characters',
  '/characters/:id',
  '/locations',
  '/locations/:id',
  '/organizations',
  '/organizations/:id',
  '/universes',
  '/universes/:id',
  '/timeline',
  '/events/:id',
  '/graph',
  '/search',
  '/changelog',
];

const FORBIDDEN_PUBLIC_PATHS = [
  '/login',
  '/tracker',
  '/tracker/new',
  '/notes',
  '/theories',
  '/discussions',
  '/collections',
  '/pely',
  '/activity',
  '/log',
  '/health',
  '/settings',
  '/list',
  '/ranking',
  '/updates',
  '/sync-arsip',
  '/import',
  '/activity',
  '/log',
  '/health',
  '/library/new',
  '/library/:id/edit',
  '/wiki/new',
  '/characters/new',
];

describe('resolveAppMode', () => {
  it('default private bila env tidak diisi', () => {
    expect(resolveAppMode(undefined)).toBe('private');
  });

  it('"public" menghasilkan public', () => {
    expect(resolveAppMode('public')).toBe('public');
  });

  it('"private" menghasilkan private', () => {
    expect(resolveAppMode('private')).toBe('private');
  });

  it('nilai lain jatuh ke private (aman)', () => {
    expect(resolveAppMode('bogus')).toBe('private');
    expect(resolveAppMode('')).toBe('private');
    expect(resolveAppMode('PUBLIC')).toBe('private');
  });
});

describe('PUBLIC_ROUTE_PATHS', () => {
  it('memuat tepat rute wiki read-only yang disyaratkan', () => {
    expect([...PUBLIC_ROUTE_PATHS].sort()).toEqual([...REQUIRED_PUBLIC_PATHS].sort());
  });

  it('tidak memuat rute privat, login, atau form tambah/edit', () => {
    for (const path of FORBIDDEN_PUBLIC_PATHS) {
      expect(PUBLIC_ROUTE_PATHS).not.toContain(path);
    }
  });
});

/**
 * Ratakan objek rute (termasuk children) menjadi path absolut, supaya
 * yang diuji adalah rute yang BENAR-BENAR terdaftar di router — bukan
 * cuma daftar konstanta PUBLIC_ROUTE_PATHS di atas.
 */
function flattenPaths(routes: RouteObject[], base = ''): string[] {
  const out: string[] = [];
  for (const route of routes) {
    if (route.path === undefined) {
      // Index route: path-nya sama dengan parent.
      out.push(base || '/');
    } else if (route.path === '*') {
      out.push('*');
    } else if (route.path.startsWith('/')) {
      out.push(route.path);
    } else {
      out.push(`${base}/${route.path}`.replace(/\/+/g, '/'));
    }
    if (route.children) {
      const childBase =
        route.path === undefined
          ? base
          : route.path.startsWith('/')
            ? route.path
            : `${base}/${route.path}`.replace(/\/+/g, '/');
      out.push(...flattenPaths(route.children, childBase));
    }
  }
  return out;
}

describe('route objects (yang benar-benar terdaftar)', () => {
  it('router publik hanya mendaftarkan rute publik + catch-all', () => {
    const paths = flattenPaths(publicRoutes);
    for (const path of paths) {
      expect([...PUBLIC_ROUTE_PATHS, '*']).toContain(path);
    }
    for (const forbidden of FORBIDDEN_PUBLIC_PATHS) {
      expect(paths).not.toContain(forbidden);
    }
  });

  it('router privat mendaftarkan /login dan semua rute privat', () => {
    const paths = flattenPaths(privateRoutes);
    for (const expected of [
      '/login',
      '/tracker',
      '/tracker/new',
      '/notes',
      '/theories',
      '/discussions',
      '/collections',
      '/pely',
      '/activity',
      '/log',
      '/health',
      '/settings',
      '/list',
      '/ranking',
      '/updates',
      '/sync-arsip',
      '/import',
      '/library/new',
      '/library/:id/edit',
    ]) {
      expect(paths).toContain(expected);
    }
  });
});

describe('PublicHome', () => {
  function createClient() {
    return new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
  }

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              items: [],
              total: 0,
              page: 1,
              limit: 8,
              totalPages: 0,
              works: 0,
              characters: 0,
              universes: 0,
              events: 0,
              recentlyAdded: [],
            }),
        }),
      ),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('tidak menyediakan tombol kembali ke varian private', async () => {
    render(
      <QueryClientProvider client={createClient()}>
        <MemoryRouter>
          <PublicHome />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByText('Personal Fandom Library')).toBeInTheDocument());
    expect(screen.queryByText(/Beralih ke Mode Private/i)).toBeNull();
    expect(screen.getByText(/Mode Publik/i)).toBeInTheDocument();
  });
});
