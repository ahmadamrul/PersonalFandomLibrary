import { useEffect, useState } from 'react';
import {
  BookOpen,
  Bot,
  Building2,
  ChevronDown,
  FileText,
  GitBranch,
  Globe,
  LayoutDashboard,
  Library,
  Lightbulb,
  ListChecks,
  MapPin,
  Menu,
  MessagesSquare,
  Moon,
  NotebookPen,
  Search,
  Settings,
  Sun,
  Tags,
  Trophy,
  History,
  Users,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { cn } from '../lib/utils';
import { APP_VERSION } from '../lib/version';
import { IS_PUBLIC_BUILD } from '../lib/appMode';
import { getPendingCount, UPDATES_CHANGED_EVENT } from '../lib/updates';
import { fetchServerTheme, saveServerTheme, THEME_CHANGE_EVENT } from '../lib/settings';
import PelyPanel from './PelyPanel';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** Jumlah proposal pending — tampil sebagai badge bila > 0. */
  badge?: number | null;
}

interface NavGroup {
  /** Kunci stabil untuk localStorage keadaan buka/tutup. */
  key: string;
  title: string;
  items: NavItem[];
}

interface NavConfig {
  /** Menu utama yang selalu menonjol di atas. */
  main: NavItem[];
  /** Sub-menu collapsible (menu yang jarang dipencet). */
  groups: NavGroup[];
  /** Item tetap di bawah (Pengaturan); null di build publik. */
  bottom: NavItem | null;
}

/**
 * Navigasi per varian build (dipilih saat BUILD, bukan runtime),
 * struktur v1.8.0: sidebar hanya menu harian — utama menonjol
 * (Dasbor, Perpustakaan, List Saya, Ranking, Wiki, Karakter, Koleksi,
 * PELY) + sub-menu collapsible Ensiklopedia / Pengetahuan. Menu
 * Sistem TIDAK ada lagi di sidebar: Pembaruan, Sync Arsip, Impor,
 * Aktivitas, Log, Kesehatan Data semua jadi tab di Pengaturan
 * (badge proposal pending ikut pindah ke item Pengaturan). Search
 * tidak di sidebar (sudah ada search bar di header). Label Bahasa
 * Indonesia.
 *
 * Dipisah jadi dua konfigurasi supaya string rute privat ("/list",
 * "/ranking", "/pely", ...) tidak ikut ter-bundle di varian publik.
 * `pendingUpdates` hanya dipakai konfigurasi privat (badge
 * Pengaturan).
 */
function navConfig(pendingUpdates?: number | null): NavConfig {
  if (IS_PUBLIC_BUILD) {
    return {
      main: [
        { to: '/', label: 'Beranda', icon: LayoutDashboard, end: true },
        { to: '/library', label: 'Perpustakaan', icon: Library },
        { to: '/wiki', label: 'Wiki', icon: FileText },
        { to: '/characters', label: 'Karakter', icon: Users },
      ],
      groups: [
        {
          key: 'ensiklopedia',
          title: 'Ensiklopedia',
          items: [
            { to: '/universes', label: 'Semesta', icon: Globe },
            { to: '/locations', label: 'Lokasi', icon: MapPin },
            { to: '/organizations', label: 'Organisasi', icon: Building2 },
            { to: '/timeline', label: 'Linimasa', icon: History },
            { to: '/graph', label: 'Grafik Relasi', icon: GitBranch },
          ],
        },
      ],
      bottom: null,
    };
  }
  return {
    main: [
      { to: '/', label: 'Dasbor', icon: LayoutDashboard, end: true },
      { to: '/library', label: 'Perpustakaan', icon: Library },
      { to: '/list', label: 'List Saya', icon: ListChecks },
      { to: '/ranking', label: 'Ranking', icon: Trophy },
      { to: '/wiki', label: 'Wiki', icon: FileText },
      { to: '/characters', label: 'Karakter', icon: Users },
      { to: '/collections', label: 'Koleksi', icon: Tags },
      { to: '/pely', label: 'PELY', icon: Bot },
    ],
    groups: [
      {
        key: 'ensiklopedia',
        title: 'Ensiklopedia',
        items: [
          { to: '/universes', label: 'Semesta', icon: Globe },
          { to: '/locations', label: 'Lokasi', icon: MapPin },
          { to: '/organizations', label: 'Organisasi', icon: Building2 },
          // Daftar pemeran (v1.8.6) — privat saja, tidak ada di nav publik.
          { to: '/persons', label: 'Pemeran', icon: Users },
          { to: '/timeline', label: 'Linimasa', icon: History },
          { to: '/graph', label: 'Grafik Relasi', icon: GitBranch },
        ],
      },
      {
        key: 'pengetahuan',
        title: 'Pengetahuan',
        items: [
          { to: '/notes', label: 'Catatan', icon: NotebookPen },
          { to: '/theories', label: 'Teori', icon: Lightbulb },
          { to: '/discussions', label: 'Diskusi', icon: MessagesSquare },
        ],
      },
    ],
    bottom: {
      to: '/settings',
      label: 'Pengaturan',
      icon: Settings,
      badge: pendingUpdates,
    },
  };
}

const NAV_GROUPS_KEY = 'pfl-sidebar-groups';

/** Keadaan buka/tutup sub-menu tersimpan: { [groupKey]: boolean }. */
function loadOpenGroups(): Record<string, boolean> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(NAV_GROUPS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

function isRouteActive(pathname: string, to: string): boolean {
  if (to === '/') return pathname === '/';
  return pathname === to || pathname.startsWith(`${to}/`);
}

/**
 * Judul tab browser per rute (prefix terpanjang menang). Dipisah
 * publik/privat seperti nav supaya label rute privat tidak ikut
 * ter-bundle di varian publik.
 */
const PUBLIC_PAGE_TITLES: Array<[string, string]> = [
  ['/library', 'Perpustakaan'],
  ['/wiki', 'Wiki'],
  ['/characters', 'Karakter'],
  ['/persons', 'Pemeran'],
  ['/universes', 'Semesta'],
  ['/locations', 'Lokasi'],
  ['/organizations', 'Organisasi'],
  ['/timeline', 'Linimasa'],
  ['/events', 'Peristiwa'],
  ['/graph', 'Grafik Relasi'],
  ['/search', 'Pencarian'],
  ['/changelog', 'Log Pembaruan'],
];

const PRIVATE_PAGE_TITLES: Array<[string, string]> = [
  ...PUBLIC_PAGE_TITLES,
  ['/list', 'List Saya'],
  ['/ranking', 'Ranking'],
  ['/notes', 'Catatan'],
  ['/theories', 'Teori'],
  ['/discussions', 'Diskusi'],
  ['/collections', 'Koleksi'],
  ['/pely', 'PELY'],
  ['/settings', 'Pengaturan'],
  ['/tracker', 'List Saya'],
];

function pageTitle(pathname: string): string {
  if (pathname === '/') return IS_PUBLIC_BUILD ? 'Beranda · PFL' : 'Dasbor · PFL';
  const titles = IS_PUBLIC_BUILD ? PUBLIC_PAGE_TITLES : PRIVATE_PAGE_TITLES;
  const match = titles
    .filter(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`))
    .sort((a, b) => b[0].length - a[0].length)[0];
  return match ? `${match[1]} · PFL` : 'PFL';
}

type Theme = 'dark' | 'light';

function getInitialTheme(): Theme {
  if (typeof window === 'undefined') return 'dark';
  return window.localStorage.getItem('pfl-theme') === 'light' ? 'light' : 'dark';
}

const SIDEBAR_COLLAPSED_KEY = 'pfl-sidebar-collapsed';

function getInitialCollapsed(): boolean {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
}

export default function Layout() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [searchQuery, setSearchQuery] = useState('');
  // Jumlah proposal pending untuk badge nav Pengaturan (proposal Pembaruan pending) (privat saja).
  // null = belum dimuat / endpoint gagal -> badge disembunyikan.
  const [pendingUpdates, setPendingUpdates] = useState<number | null>(null);
  // Sidebar desktop: sembunyi total (konten jadi lega), pilihan tersimpan.
  const [collapsed, setCollapsed] = useState<boolean>(getInitialCollapsed);
  // Sidebar mobile: drawer off-canvas, default tersembunyi (auto-hide).
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Sub-menu collapsible: keadaan buka/tutup diingat di localStorage.
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(loadOpenGroups);
  const navigate = useNavigate();
  const location = useLocation();
  const nav = navConfig(pendingUpdates);

  const toggleGroup = (key: string) => {
    setOpenGroups((prev) => {
      const next = { ...prev, [key]: !(prev[key] ?? false) };
      window.localStorage.setItem(NAV_GROUPS_KEY, JSON.stringify(next));
      return next;
    });
  };

  // Grup yang berisi route aktif otomatis terbuka (mis. buka /notes
  // langsung -> Pengetahuan terbuka). User tetap bisa menutupnya
  // manual sesudah itu; navigasi berikutnya membukanya lagi.
  useEffect(() => {
    const activeGroup = nav.groups.find((group) =>
      group.items.some((item) => isRouteActive(location.pathname, item.to)),
    );
    if (activeGroup) {
      setOpenGroups((prev) => {
        if (prev[activeGroup.key]) return prev;
        const next = { ...prev, [activeGroup.key]: true };
        window.localStorage.setItem(NAV_GROUPS_KEY, JSON.stringify(next));
        return next;
      });
    }
    // nav dibangun ulang tiap render; yang relevan hanya pathname.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  // Tema server (build privat saja): muat sekali saat mount; tema
  // server menang atas localStorage. Tema awal dari localStorage sudah
  // diterapkan sinkron lewat useState, jadi tidak ada flash kasar —
  // hanya satu pergantian class bila server menyimpan tema lain.
  // Gagal fetch (404/401/jaringan) = tetap pakai localStorage, diam-diam.
  useEffect(() => {
    if (IS_PUBLIC_BUILD) return;
    let cancelled = false;
    fetchServerTheme().then((serverTheme) => {
      if (!cancelled && serverTheme !== null) setTheme(serverTheme);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Badge Pengaturan: muat sekali saat mount + refresh tiap kali
  // tab Pembaruan di Pengaturan selesai cek/terapkan/tolak (event
  // UPDATES_CHANGED_EVENT). Gagal fetch = badge disembunyikan saja,
  // halaman tidak boleh crash. Di build publik tidak di-fetch sama sekali.
  useEffect(() => {
    if (IS_PUBLIC_BUILD) return;
    let cancelled = false;
    const load = () => {
      getPendingCount()
        .then((result) => {
          if (!cancelled && typeof result.count === 'number') {
            setPendingUpdates(result.count);
          }
        })
        .catch(() => {
          if (!cancelled) setPendingUpdates(null);
        });
    };
    load();
    window.addEventListener(UPDATES_CHANGED_EVENT, load);
    return () => {
      cancelled = true;
      window.removeEventListener(UPDATES_CHANGED_EVENT, load);
    };
  }, []);

  useEffect(() => {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? '1' : '0');
  }, [collapsed]);

  // Tutup drawer dengan Escape, dan otomatis saat layar membesar ke desktop.
  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(min-width: 768px)');
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setDrawerOpen(false);
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    window.localStorage.setItem('pfl-theme', theme);
  }, [theme]);

  // Sinkron bila tema diubah dari halaman Settings.
  useEffect(() => {
    const handler = (event: Event) => {
      const next = (event as CustomEvent<Theme>).detail;
      if (next === 'dark' || next === 'light') setTheme(next);
    };
    window.addEventListener(THEME_CHANGE_EVENT, handler);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, handler);
  }, []);

  useEffect(() => {
    // Tab Pengaturan ikut judul tab browser (privat saja).
    if (!IS_PUBLIC_BUILD && location.pathname === '/settings') {
      const tab = new URLSearchParams(location.search).get('tab');
      const tabLabels: Record<string, string> = {
        data: 'Data & Backup',
        pembaruan: 'Pembaruan',
        'sync-arsip': 'Sync Arsip',
        impor: 'Impor',
        aktivitas: 'Aktivitas',
        log: 'Log',
        kesehatan: 'Kesehatan Data',
        pely: 'PELY',
      };
      document.title =
        tab && tabLabels[tab] ? `${tabLabels[tab]} · Pengaturan · PFL` : 'Pengaturan · PFL';
      return;
    }
    document.title = pageTitle(location.pathname);
  }, [location.pathname, location.search]);

  const toggleTheme = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    // Fire-and-forget: gagal simpan ke server = diam saja, toggle
    // tetap jalan (localStorage ditulis efek [theme] seperti biasa).
    // Perubahan tema dari Settings TIDAK lewat sini — Settings menyimpan
    // sendiri ke server (handleThemeChange), lalu event
    // THEME_CHANGE_EVENT hanya menggeser state Layout, jadi tidak ada
    // dobel-save.
    void saveServerTheme(next);
  };

  const renderNavItem = ({ to, label, icon: Icon, end, badge }: NavItem) => (
    <NavLink
      key={to}
      to={to}
      end={end ?? false}
      onClick={() => setDrawerOpen(false)}
      className={({ isActive }) =>
        cn(
          'flex min-h-11 items-center gap-2 rounded-md px-3 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
          isActive
            ? 'bg-muted text-current'
            : 'text-[rgb(var(--color-text-muted))] hover:bg-muted hover:text-current',
        )
      }
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      {label}
      {badge !== undefined && badge !== null && badge > 0 ? (
        <span
          aria-label={`${badge} proposal pending`}
          className="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-accent px-1.5 py-0.5 text-[11px] font-semibold text-white"
        >
          {badge}
        </span>
      ) : null}
    </NavLink>
  );

  return (
    <div className="flex min-h-screen flex-col bg-background md:flex-row">
      {/* Backdrop drawer mobile */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 md:hidden"
          aria-hidden="true"
          onClick={() => setDrawerOpen(false)}
        />
      )}

      {/* Sidebar: drawer off-canvas di mobile (default tersembunyi),
          sidebar sticky di desktop yang bisa di-hide total. */}
      <aside
        aria-label="Navigasi utama"
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-[rgb(var(--color-border))] bg-surface transition-transform duration-200 md:sticky md:top-0 md:z-auto md:h-screen md:overflow-y-auto md:transition-none',
          drawerOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0',
          collapsed ? 'md:hidden' : 'md:flex',
        )}
      >
        <div className="flex items-center gap-2 px-4 py-4">
          <BookOpen className="h-6 w-6 shrink-0 text-accent" />
          <span className="flex-1 text-lg font-bold tracking-tight" title="Personal Fandom Library">
            PFL
          </span>
          {/* Tutup drawer (mobile saja) */}
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Tutup menu"
            className="inline-flex rounded-md p-1.5 hover:bg-muted md:hidden"
          >
            <X className="h-5 w-5" />
          </button>
          {/* Hide sidebar (desktop saja) */}
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            aria-label="Sembunyikan sidebar"
            title="Sembunyikan sidebar"
            className="hidden rounded-md p-1.5 hover:bg-muted md:inline-flex"
          >
            <Menu className="h-5 w-5" />
          </button>
        </div>
        <nav aria-label="Menu" className="flex flex-col gap-1 overflow-y-auto px-3 pb-3 md:pb-4">
          {/* Menu utama — selalu menonjol */}
          <div className="flex flex-col gap-1">{nav.main.map(renderNavItem)}</div>

          {/* Sub-menu collapsible */}
          {nav.groups.map((group) => {
            const open = openGroups[group.key] ?? false;
            const containsActive = group.items.some((item) =>
              isRouteActive(location.pathname, item.to),
            );
            return (
              <div key={group.key} className="mt-2">
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={`nav-group-${group.key}`}
                  onClick={() => toggleGroup(group.key)}
                  className={cn(
                    'flex min-h-11 w-full items-center gap-2 rounded-md px-3 py-2 text-[11px] font-semibold uppercase tracking-wider transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                    containsActive
                      ? 'text-current'
                      : 'text-[rgb(var(--color-text-muted))] hover:text-current',
                  )}
                >
                  {group.title}
                  {containsActive && !open ? (
                    <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
                  ) : null}
                  <ChevronDown
                    aria-hidden="true"
                    className={cn('ml-auto h-4 w-4 transition-transform', open ? 'rotate-180' : '')}
                  />
                </button>
                {open ? (
                  <div
                    id={`nav-group-${group.key}`}
                    className="ml-3 flex flex-col gap-1 border-l border-[rgb(var(--color-border))] pl-2"
                  >
                    {group.items.map(renderNavItem)}
                  </div>
                ) : null}
              </div>
            );
          })}

          {/* Pengaturan tetap terlihat di bawah (privat saja) */}
          {nav.bottom ? (
            <div className="mt-2 border-t border-[rgb(var(--color-border))] pt-2">
              {renderNavItem(nav.bottom)}
            </div>
          ) : null}
        </nav>
        {/* Footer sidebar: versi aplikasi, klik -> log update.
            Versi info publik, tampil di build privat DAN publik. */}
        <div className="mt-auto border-t border-[rgb(var(--color-border))] px-4 py-3">
          <Link
            to="/changelog"
            onClick={() => setDrawerOpen(false)}
            title="Lihat log update"
            className="text-xs text-[rgb(var(--color-text-muted))] hover:text-current"
          >
            PFL v{APP_VERSION}
          </Link>
        </div>
      </aside>

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-[rgb(var(--color-border))] bg-surface px-4 py-3 md:px-6">
          <div className="flex shrink-0 items-center gap-2">
            {/* Buka drawer (mobile saja — sidebar auto-hide di layar kecil) */}
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Buka menu"
              aria-expanded={drawerOpen}
              className="inline-flex shrink-0 rounded-md p-1.5 hover:bg-muted md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            {/* Tampilkan lagi sidebar yang di-hide (desktop saja) */}
            {collapsed && (
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                aria-label="Tampilkan sidebar"
                title="Tampilkan sidebar"
                className="hidden shrink-0 rounded-md p-1.5 hover:bg-muted md:inline-flex"
              >
                <Menu className="h-5 w-5" />
              </button>
            )}
          </div>
          {/* Search rata kiri, tepat setelah tombol menu */}
          <form
            role="search"
            className="flex min-w-0 items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const query = searchQuery.trim();
              navigate(query ? `/search?q=${encodeURIComponent(query)}` : '/search');
            }}
          >
            <Search className="h-4 w-4 shrink-0 text-[rgb(var(--color-text-muted))]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Cari di seluruh library…"
              aria-label="Cari di seluruh library"
              className="w-40 min-w-0 rounded-md border border-[rgb(var(--color-border))] bg-background px-3 py-1.5 text-sm outline-none placeholder:text-[rgb(var(--color-text-muted))] focus:ring-2 focus:ring-accent sm:w-56 lg:w-72"
            />
          </form>
          {/* Spacer: tombol tema tetap di kanan */}
          <div className="min-w-0 flex-1" aria-hidden="true" />
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Ganti ke tema terang' : 'Ganti ke tema gelap'}
              className="inline-flex items-center gap-2 rounded-md border border-[rgb(var(--color-border))] px-3 py-1.5 text-sm hover:bg-muted"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              {theme === 'dark' ? 'Terang' : 'Gelap'}
            </button>
          </div>
        </header>
        <main className="flex-1 px-4 py-6 md:px-6">
          <Outlet />
        </main>
      </div>
      {/* Panel floating PELY hanya ada di build private — di build publik
          komponen ini tidak ikut ter-bundle (IS_PUBLIC_BUILD di-inline
          Vite sebagai literal saat build). */}
      {!IS_PUBLIC_BUILD && <PelyPanel />}
    </div>
  );
}
