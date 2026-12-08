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
  MessagesSquare,
  Moon,
  NotebookPen,
  Search,
  Settings,
  Sun,
  Tags,
  Target,
  History,
  Users,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { cn } from "../lib/utils";
import { IS_PUBLIC_BUILD } from "../lib/appMode";
import { THEME_CHANGE_EVENT } from "../lib/settings";
import PelyPanel from "./PelyPanel";

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

/**
 * Navigasi per varian build (dipilih saat BUILD, bukan runtime).
 * Dipisah jadi dua daftar supaya string rute privat ("/tracker",
 * "/pely", ...) tidak ikut ter-bundle di varian publik.
 */
function navSections(): NavSection[] {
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

export default function Layout() {
  const [theme, setTheme] = useState<Theme>(getInitialTheme);
  const [searchQuery, setSearchQuery] = useState("");
  const navigate = useNavigate();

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

  const toggleTheme = () => setTheme((t) => (t === "dark" ? "light" : "dark"));

  return (
    <div className="flex min-h-screen flex-col bg-background md:flex-row">
      {/* Sidebar / topbar */}
      <aside className="w-full shrink-0 border-b border-[rgb(var(--color-border))] bg-surface md:w-64 md:border-b-0 md:border-r">
        <div className="flex items-center gap-2 px-4 py-4">
          <BookOpen className="h-6 w-6 text-accent" />
          <span className="text-lg font-bold tracking-tight" title="Personal Fandom Library">
            PFL
          </span>
        </div>
        <nav className="flex flex-col gap-4 px-3 pb-3 md:pb-4">
          {navSections().map((section) => (
            <div key={section.title}>
              <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-[rgb(var(--color-text-muted))]">
                {section.title}
              </p>
              <div className="flex flex-row flex-wrap gap-1 md:flex-col">
                {section.items.map(({ to, label, icon: Icon, end }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={end ?? false}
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
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
      </aside>

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-[rgb(var(--color-border))] bg-surface px-4 py-3 md:px-6">
          <form
            role="search"
            className="flex min-w-0 flex-1 items-center gap-2"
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
              className="w-full max-w-xs rounded-md border border-[rgb(var(--color-border))] bg-background px-3 py-1.5 text-sm outline-none placeholder:text-[rgb(var(--color-text-muted))] focus:ring-2 focus:ring-accent"
            />
          </form>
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
