import { createBrowserRouter } from "react-router-dom";
import Layout from "./components/Layout";
import CharacterDetail from "./pages/CharacterDetail";
import CharacterForm from "./pages/CharacterForm";
import Characters from "./pages/Characters";
import Collections from "./pages/Collections";
import Dashboard from "./pages/Dashboard";
import Library from "./pages/Library";
import Placeholder from "./pages/Placeholder";
import Theories from "./pages/Theories";
import TheoryDetail from "./pages/TheoryDetail";
import TheoryForm from "./pages/TheoryForm";
import Timeline from "./pages/Timeline";
import UniverseDetail from "./pages/UniverseDetail";
import UniverseForm from "./pages/UniverseForm";
import Universes from "./pages/Universes";
import Wiki from "./pages/Wiki";
import WikiDetail from "./pages/WikiDetail";
import WikiForm from "./pages/WikiForm";
import WorkDetail from "./pages/WorkDetail";
import WorkForm from "./pages/WorkForm";

export const router = createBrowserRouter([
  {
    path: "/",
    element: <Layout />,
    children: [
      { index: true, element: <Dashboard /> },
      { path: "library", element: <Library /> },
      { path: "library/new", element: <WorkForm /> },
      { path: "library/:id", element: <WorkDetail /> },
      { path: "library/:id/edit", element: <WorkForm /> },
      { path: "wiki", element: <Wiki /> },
      { path: "wiki/new", element: <WikiForm /> },
      { path: "wiki/:id", element: <WikiDetail /> },
      { path: "wiki/:id/edit", element: <WikiForm /> },
      { path: "characters", element: <Characters /> },
      { path: "characters/new", element: <CharacterForm /> },
      { path: "characters/:id", element: <CharacterDetail /> },
      { path: "characters/:id/edit", element: <CharacterForm /> },
      { path: "universes", element: <Universes /> },
      { path: "universes/new", element: <UniverseForm /> },
      { path: "universes/:id", element: <UniverseDetail /> },
      { path: "universes/:id/edit", element: <UniverseForm /> },
      { path: "timeline", element: <Timeline /> },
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
      { path: "theories", element: <Theories /> },
      { path: "theories/new", element: <TheoryForm /> },
      { path: "theories/:id", element: <TheoryDetail /> },
      { path: "theories/:id/edit", element: <TheoryForm /> },
      {
        path: "discussions",
        element: (
          <Placeholder
            title="Discussions"
            description="Arsip diskusi dengan Muse dan AI assistant lain."
          />
        ),
      },
      { path: "collections", element: <Collections /> },
      { path: "collections/:id", element: <Collections /> },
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
