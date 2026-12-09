import { useEffect, useState } from "react";
import {
  Activity,
  BookOpen,
  Bot,
  Building2,
  FileText,
  GitBranch,
  Globe,
  HeartPulse,
  LayoutDashboard,
  Library,
  Lightbulb,
  MapPin,
  Menu,
  MessagesSquare,
  Moon,
  NotebookPen,
  RefreshCw,
  Search,
  Settings,
  Sun,
  Tags,
  Target,
  History,
  Upload,
  Users,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { cn } from "../lib/utils";
import { APP_VERSION } from "../lib/version";
import { IS_PUBLIC_BUILD } from "../lib/appMode";
import { getPendingCount, UPDATES_CHANGED_EVENT } from "../lib/updates";
import {
  fetchServerTheme,
  saveServerTheme,
  THEME_CHANGE_EVENT,
} from "../lib/settings";
import PelyPanel from "./PelyPanel";

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /** Jumlah proposal pending — tampil sebagai badge bila > 0. */
  badge?: number | null;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

/**
 * Navigasi per varian build (dipilih saat BUILD, bukan runtime).
 * Dipisah jadi dua daftar supaya string rute privat ("/tracker",
 * "/pely", ...) tidak ikut ter-bundle di varian publik.
 * `pendingUpdates` hanya dipakai daftar privat (badge "Pembaruan").
 */
function navSections(pendingUpdates?: number | null): NavSection[] {
  if (IS_PUBLIC_BUILD) {
    return [
      {
        title: "Utama",
        items: [
          { to: "/", label: "Beranda", icon: LayoutDashboard, end: true },
          { to: "/library", label: "Library", icon: Library },
        ],
      },
      {
        title: "Ensiklopedia",
        items: [
          { to: "/wiki", label: "Wiki", icon: FileText },
          { to: "/characters", label: "Characters", icon: Users },
          { to: "/universes", label: "Universes", icon: Globe },
          { to: "/locations", label: "Locations", icon: MapPin },
          { to: "/organizations", label: "Organizations", icon: Building2 },
          { to: "/timeline", label: "Timeline", icon: History },
        ],
      },
      {
        title: "Knowledge",
        items: [{ to: "/graph", label: "Knowledge Graph", icon: GitBranch }],
      },
      {
        title: "Sistem",
        items: [{ to: "/search", label: "Search", icon: Search }],
      },
    ];
  }
  return [
    {
      title: "Utama",
      items: [
        { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
        { to: "/library", label: "Library", icon: Library },
        { to: "/tracker", label: "Tracker", icon: Target },
        { to: "/collections", label: "Collections", icon: Tags },
      ],
    },
    {
      title: "Ensiklopedia",
      items: [
        { to: "/wiki", label: "Wiki", icon: FileText },
        { to: "/characters", label: "Characters", icon: Users },
        { to: "/universes", label: "Universes", icon: Globe },
        { to: "/locations", label: "Locations", icon: MapPin },
        { to: "/organizations", label: "Organizations", icon: Building2 },
        { to: "/timeline", label: "Timeline", icon: History },
      ],
    },
    {
      title: "Knowledge",
      items: [
        { to: "/notes", label: "Notes", icon: NotebookPen },
        { to: "/theories", label: "Theories", icon: Lightbulb },
        { to: "/discussions", label: "Discussions", icon: MessagesSquare },
        { to: "/graph", label: "Graph", icon: GitBranch },
      ],
    },
    {
      title: "Asisten",
      items: [{ to: "/pely", label: "PELY", icon: Bot }],
    },
    {
      title: "Sistem",
      items: [
        { to: "/activity", label: "Activity", icon: Activity },
        { to: "/health", label: "Health", icon: HeartPulse },
        { to: "/import", label: "Import", icon: Upload },
        {
          to: "/updates",
          label: "Pembaruan",
          icon: RefreshCw,
          badge: pendingUpdates,
        },
        { to: "/sync-arsip", label: "Sync Arsip", icon: RefreshCw },
        { to: "/search", label: "Search", icon: Search },
        { to: "/settings", label: "Settings", icon: Settings },
      ],
    },
  ];
}

type Theme = "dark" | "light";

function getInitialTheme(): Theme {
  if (typeof window === "undefined") return "dark";
  return window.localStorage.getItem("pfl-theme") === "light" ? "light" : "dark";
}

const SIDEBAR_COLLAPSED_KEY = "pfl-sidebar-collapsed";

function getInitialCollapsed(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1";
}

export default function Layout() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [searchQuery, setSearchQuery] = useState("");
  // Jumlah proposal pending untuk badge nav "Pembaruan" (privat saja).
  // null = belum dimuat / endpoint gagal -> badge disembunyikan.
  const [pendingUpdates, setPendingUpdates] = useState<number | null>(null);
  // Sidebar desktop: sembunyi total (konten jadi lega), pilihan tersimpan.
  const [collapsed, setCollapsed] = useState<boolean>(getInitialCollapsed);
  // Sidebar mobile: drawer off-canvas, default tersembunyi (auto-hide).
  const [drawerOpen, setDrawerOpen] = useState(false);
  const navigate = useNavigate();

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

  // Badge "Pembaruan": muat sekali saat mount + refresh tiap kali
  // halaman Pembaruan selesai cek/terapkan/tolak (event
  // UPDATES_CHANGED_EVENT). Gagal fetch = badge disembunyikan saja,
  // halaman tidak boleh crash. Di build publik tidak di-fetch sama sekali.
  useEffect(() => {
    if (IS_PUBLIC_BUILD) return;
    let cancelled = false;
    const load = () => {
      getPendingCount()
        .then((result) => {
          if (!cancelled && typeof result.count === "number") {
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
    window.localStorage.setItem(
      SIDEBAR_COLLAPSED_KEY,
      collapsed ? "1" : "0",
    );
  }, [collapsed]);

  // Tutup drawer dengan Escape, dan otomatis saat layar membesar ke desktop.
  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(min-width: 768px)");
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) setDrawerOpen(false);
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    window.localStorage.setItem("pfl-theme", theme);
  }, [theme]);

  // Sinkron bila tema diubah dari halaman Settings.
  useEffect(() => {
    const handler = (event: Event) => {
      const next = (event as CustomEvent<Theme>).detail;
      if (next === "dark" || next === "light") setTheme(next);
    };
    window.addEventListener(THEME_CHANGE_EVENT, handler);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, handler);
  }, []);

  const toggleTheme = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    // Fire-and-forget: gagal simpan ke server = diam saja, toggle
    // tetap jalan (localStorage ditulis efek [theme] seperti biasa).
    // Perubahan tema dari Settings TIDAK lewat sini — Settings menyimpan
    // sendiri ke server (handleThemeChange), lalu event
    // THEME_CHANGE_EVENT hanya menggeser state Layout, jadi tidak ada
    // dobel-save.
    void saveServerTheme(next);
  };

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
          "fixed inset-y-0 left-0 z-40 flex w-64 shrink-0 flex-col border-r border-[rgb(var(--color-border))] bg-surface transition-transform duration-200 md:sticky md:top-0 md:z-auto md:h-screen md:overflow-y-auto md:transition-none",
          drawerOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0",
          collapsed ? "md:hidden" : "md:flex",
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
        <nav className="flex flex-col gap-4 px-3 pb-3 md:pb-4">
          {navSections(pendingUpdates).map((section) => (
            <div key={section.title}>
              <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-[rgb(var(--color-text-muted))]">
                {section.title}
              </p>
              <div className="flex flex-col gap-1">
                {section.items.map(({ to, label, icon: Icon, end, badge }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={end ?? false}
                    onClick={() => setDrawerOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        "flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                        isActive
                          ? "bg-muted text-current"
                          : "text-[rgb(var(--color-text-muted))] hover:bg-muted hover:text-current",
                      )
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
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
                ))}
              </div>
            </div>
          ))}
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
              navigate(query ? `/search?q=${encodeURIComponent(query)}` : "/search");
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
              aria-label={theme === "dark" ? "Ganti ke tema terang" : "Ganti ke tema gelap"}
              className="inline-flex items-center gap-2 rounded-md border border-[rgb(var(--color-border))] px-3 py-1.5 text-sm hover:bg-muted"
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
              {theme === "dark" ? "Light" : "Dark"}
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
