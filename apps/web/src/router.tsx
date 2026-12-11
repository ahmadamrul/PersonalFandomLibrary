import { createBrowserRouter, type RouteObject } from 'react-router-dom';
import Layout from './components/Layout';
import AuthGuard from './components/AuthGuard';
import Activity from './pages/Activity';
import CharacterDetail from './pages/CharacterDetail';
import CharacterForm from './pages/CharacterForm';
import Characters from './pages/Characters';
import Changelog from './pages/Changelog';
import Collections from './pages/Collections';
import Dashboard from './pages/Dashboard';
import DiscussionDetail from './pages/DiscussionDetail';
import DiscussionForm from './pages/DiscussionForm';
import Discussions from './pages/Discussions';
import EventDetail from './pages/EventDetail';
import Graph from './pages/Graph';
import Health from './pages/Health';
import Import from './pages/Import';
import Library from './pages/Library';
import LocationDetail from './pages/LocationDetail';
import Locations from './pages/Locations';
// Login.tsx + lib/auth.ts dibuat agent paralel (kontrak password/login,
// round 3). Halaman ini hanya me-register rutenya di bawah.
import Login from './pages/Login';
import NoteDetail from './pages/NoteDetail';
import NoteForm from './pages/NoteForm';
import Notes from './pages/Notes';
import OrganizationDetail from './pages/OrganizationDetail';
import Organizations from './pages/Organizations';
import Pely from './pages/Pely';
import ProgressForm from './pages/ProgressForm';
import Search from './pages/Search';
import Settings from './pages/Settings';
import SyncArsip from './pages/SyncArsip';
import Theories from './pages/Theories';
import TheoryDetail from './pages/TheoryDetail';
import TheoryForm from './pages/TheoryForm';
import Timeline from './pages/Timeline';
import Tracker from './pages/Tracker';
import UniverseDetail from './pages/UniverseDetail';
import UniverseForm from './pages/UniverseForm';
import Universes from './pages/Universes';
import Updates from './pages/Updates';
import Wiki from './pages/Wiki';
import WikiDetail from './pages/WikiDetail';
import WikiForm from './pages/WikiForm';
import WorkDetail from './pages/WorkDetail';
import WorkForm from './pages/WorkForm';
import PersonDetail from './pages/PersonDetail';
import CastFetchPanel from './components/CastFetchPanel';
import CastManualPanel, {
  CastDeleteButton,
  PersonImportanceToggle,
} from './components/CastManualPanel';
import PersonSocialsPanel, { PersonSocialDeleteButton } from './components/PersonSocialsPanel';
import PersonDetailAdmin from './components/PersonDetailAdmin';
import CastBackfillPanel from './components/CastBackfillPanel';
import CharacterRelationshipAdmin from './components/CharacterRelationshipAdmin';
import RatingsPanel from './components/RatingsPanel';
import WorkLinksSection from './components/WorkLinksSection';
import Log from './pages/Log';

/**
 * Router varian PRIVATE (lengkap) — dipakai entry `main.tsx` saja.
 * Semua rute di bawah Layout dijaga AuthGuard: bila API
 * /api/auth/status mengembalikan authenticated:false dan password
 * diaktifkan di server, pengguna diarahkan ke /login. Rute /login
 * sendiri di luar guard (kalau tidak, redirect akan berputar).
 * Tanpa password di server, guard fail-open dan aplikasi terbuka
 * seperti sebelum ada login.
 */
export const privateRoutes: RouteObject[] = [
  {
    path: '/',
    element: (
      <AuthGuard>
        <Layout />
      </AuthGuard>
    ),
    children: [
      { index: true, element: <Dashboard /> },
      { path: 'library', element: <Library /> },
      { path: 'library/new', element: <WorkForm /> },
      {
        path: 'library/:id',
        element: (
          <WorkDetail
            renderCastAdmin={(workId) => (
              <>
                <CastFetchPanel workId={workId} />
                <CastManualPanel workId={workId} />
                <CastBackfillPanel />
              </>
            )}
            renderCastRowActions={(workId, member) => (
              <>
                <PersonImportanceToggle workId={workId} member={member} />
                <CastDeleteButton workId={workId} castId={member.id} name={member.name} />
              </>
            )}
            renderRatingsSection={(workId, editable) => (
              <RatingsPanel workId={workId} editable={editable} />
            )}
            renderLinksSection={(workId, editable) => (
              <WorkLinksSection workId={workId} editable={editable} />
            )}
          />
        ),
      },
      { path: 'library/:id/edit', element: <WorkForm /> },
      {
        path: 'persons/:id',
        element: (
          <PersonDetail
            renderDetailAdmin={(person) => <PersonDetailAdmin person={person} />}
            renderSocialsAdmin={(personId) => <PersonSocialsPanel personId={personId} />}
            renderSocialRowActions={(personId, link) => (
              <PersonSocialDeleteButton
                personId={personId}
                socialId={link.id}
                label={link.platform}
              />
            )}
          />
        ),
      },
      { path: 'wiki', element: <Wiki /> },
      { path: 'wiki/new', element: <WikiForm /> },
      { path: 'wiki/:id', element: <WikiDetail /> },
      { path: 'wiki/:id/edit', element: <WikiForm /> },
      { path: 'characters', element: <Characters /> },
      { path: 'characters/new', element: <CharacterForm /> },
      {
        path: 'characters/:id',
        element: (
          <CharacterDetail
            renderRelationshipAdmin={(characterId, relationships) => (
              <CharacterRelationshipAdmin
                characterId={characterId}
                relationships={relationships}
              />
            )}
          />
        ),
      },
      { path: 'characters/:id/edit', element: <CharacterForm /> },
      { path: 'locations', element: <Locations /> },
      { path: 'locations/:id', element: <LocationDetail /> },
      { path: 'organizations', element: <Organizations /> },
      { path: 'organizations/:id', element: <OrganizationDetail /> },
      { path: 'universes', element: <Universes /> },
      { path: 'universes/new', element: <UniverseForm /> },
      { path: 'universes/:id', element: <UniverseDetail /> },
      { path: 'universes/:id/edit', element: <UniverseForm /> },
      { path: 'timeline', element: <Timeline /> },
      { path: 'events/:id', element: <EventDetail /> },
      { path: 'tracker', element: <Tracker /> },
      { path: 'tracker/new', element: <ProgressForm /> },
      { path: 'tracker/:id/edit', element: <ProgressForm /> },
      { path: 'notes', element: <Notes /> },
      { path: 'notes/new', element: <NoteForm /> },
      { path: 'notes/:id', element: <NoteDetail /> },
      { path: 'notes/:id/edit', element: <NoteForm /> },
      { path: 'theories', element: <Theories /> },
      { path: 'theories/new', element: <TheoryForm /> },
      { path: 'theories/:id', element: <TheoryDetail /> },
      { path: 'theories/:id/edit', element: <TheoryForm /> },
      { path: 'discussions', element: <Discussions /> },
      { path: 'discussions/new', element: <DiscussionForm /> },
      { path: 'discussions/:id', element: <DiscussionDetail /> },
      { path: 'discussions/:id/edit', element: <DiscussionForm /> },
      { path: 'collections', element: <Collections /> },
      { path: 'collections/:id', element: <Collections /> },
      { path: 'search', element: <Search /> },
      { path: 'graph', element: <Graph /> },
      { path: 'health', element: <Health /> },
      { path: 'import', element: <Import /> },
      { path: 'updates', element: <Updates /> },
      { path: 'sync-arsip', element: <SyncArsip /> },
      { path: 'pely', element: <Pely /> },
      { path: 'settings', element: <Settings /> },
      { path: 'activity', element: <Activity /> },
      { path: 'log', element: <Log /> },
      { path: 'changelog', element: <Changelog /> },
    ],
  },
  { path: '/login', element: <Login /> },
];

export const router = createBrowserRouter(privateRoutes);
