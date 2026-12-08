import { createBrowserRouter } from "react-router-dom";
import Layout from "./components/Layout";
import Dashboard from "./pages/Dashboard";
import Library from "./pages/Library";
import Placeholder from "./pages/Placeholder";

export const router = createBrowserRouter([
  {
    path: "/",
    element: <Layout />,
    children: [
      { index: true, element: <Dashboard /> },
      { path: "library", element: <Library /> },
      {
        path: "characters",
        element: (
          <Placeholder
            title="Characters"
            description="Kelola karakter dari semua judul yang kamu ikuti."
          />
        ),
      },
      {
        path: "universes",
        element: (
          <Placeholder
            title="Universes"
            description="Dunia, aturan, dan lore dari setiap universe."
          />
        ),
      },
      {
        path: "timeline",
        element: (
          <Placeholder
            title="Timeline"
            description="Kronologi event lintas judul dan universe."
          />
        ),
      },
      {
        path: "tracker",
        element: (
          <Placeholder
            title="Tracker"
            description="Lacak progres baca dan tonton kamu."
          />
        ),
      },
      {
        path: "notes",
        element: (
          <Placeholder
            title="Notes"
            description="Catatan pribadi tentang judul, karakter, dan lore."
          />
        ),
      },
      {
        path: "theories",
        element: (
          <Placeholder
            title="Theories"
            description="Teori dan prediksi, beserta status kebenarannya."
          />
        ),
      },
      {
        path: "discussions",
        element: (
          <Placeholder
            title="Discussions"
            description="Arsip diskusi dengan Muse dan AI assistant lain."
          />
        ),
      },
      {
        path: "collections",
        element: (
          <Placeholder
            title="Collections"
            description="Kumpulan judul yang kamu kurasi sendiri."
          />
        ),
      },
      {
        path: "search",
        element: (
          <Placeholder
            title="Search"
            description="Cari judul, karakter, catatan, dan teori."
          />
        ),
      },
      {
        path: "graph",
        element: (
          <Placeholder
            title="Graph"
            description="Visualisasi relasi antar karakter dan judul."
          />
        ),
      },
      {
        path: "settings",
        element: (
          <Placeholder
            title="Settings"
            description="Pengaturan aplikasi dan data."
          />
        ),
      },
    ],
  },
]);
