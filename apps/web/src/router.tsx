import { createBrowserRouter } from "react-router-dom";
import Layout from "./components/Layout";
import Activity from "./pages/Activity";
import CharacterDetail from "./pages/CharacterDetail";
import CharacterForm from "./pages/CharacterForm";
import Characters from "./pages/Characters";
import Collections from "./pages/Collections";
import Dashboard from "./pages/Dashboard";
import DiscussionDetail from "./pages/DiscussionDetail";
import DiscussionForm from "./pages/DiscussionForm";
import Discussions from "./pages/Discussions";
import Graph from "./pages/Graph";
import Health from "./pages/Health";
import Library from "./pages/Library";
import LocationDetail from "./pages/LocationDetail";
import Locations from "./pages/Locations";
import NoteDetail from "./pages/NoteDetail";
import NoteForm from "./pages/NoteForm";
import Notes from "./pages/Notes";
import OrganizationDetail from "./pages/OrganizationDetail";
import Organizations from "./pages/Organizations";
import Pely from "./pages/Pely";
import ProgressForm from "./pages/ProgressForm";
import Search from "./pages/Search";
import Settings from "./pages/Settings";
import Theories from "./pages/Theories";
import TheoryDetail from "./pages/TheoryDetail";
import TheoryForm from "./pages/TheoryForm";
import Timeline from "./pages/Timeline";
import Tracker from "./pages/Tracker";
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
      { path: "locations", element: <Locations /> },
      { path: "locations/:id", element: <LocationDetail /> },
      { path: "organizations", element: <Organizations /> },
      { path: "organizations/:id", element: <OrganizationDetail /> },
      { path: "universes", element: <Universes /> },
      { path: "universes/new", element: <UniverseForm /> },
      { path: "universes/:id", element: <UniverseDetail /> },
      { path: "universes/:id/edit", element: <UniverseForm /> },
      { path: "timeline", element: <Timeline /> },
      { path: "tracker", element: <Tracker /> },
      { path: "tracker/new", element: <ProgressForm /> },
      { path: "tracker/:id/edit", element: <ProgressForm /> },
      { path: "notes", element: <Notes /> },
      { path: "notes/new", element: <NoteForm /> },
      { path: "notes/:id", element: <NoteDetail /> },
      { path: "notes/:id/edit", element: <NoteForm /> },
      { path: "theories", element: <Theories /> },
      { path: "theories/new", element: <TheoryForm /> },
      { path: "theories/:id", element: <TheoryDetail /> },
      { path: "theories/:id/edit", element: <TheoryForm /> },
      { path: "discussions", element: <Discussions /> },
      { path: "discussions/new", element: <DiscussionForm /> },
      { path: "discussions/:id", element: <DiscussionDetail /> },
      { path: "discussions/:id/edit", element: <DiscussionForm /> },
      { path: "collections", element: <Collections /> },
      { path: "collections/:id", element: <Collections /> },
      { path: "search", element: <Search /> },
      { path: "graph", element: <Graph /> },
      { path: "health", element: <Health /> },
      { path: "pely", element: <Pely /> },
      { path: "settings", element: <Settings /> },
      { path: "activity", element: <Activity /> },
    ],
  },
]);
