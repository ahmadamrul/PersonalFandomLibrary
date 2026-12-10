import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom';
import Layout from './components/Layout';
import CharacterDetail from './pages/CharacterDetail';
import Characters from './pages/Characters';
import Changelog from './pages/Changelog';
import EventDetail from './pages/EventDetail';
import Graph from './pages/Graph';
import Library from './pages/Library';
import LocationDetail from './pages/LocationDetail';
import Locations from './pages/Locations';
import OrganizationDetail from './pages/OrganizationDetail';
import Organizations from './pages/Organizations';
import PersonDetail from './pages/PersonDetail';
import PublicHome from './pages/PublicHome';
import Search from './pages/Search';
import Timeline from './pages/Timeline';
import UniverseDetail from './pages/UniverseDetail';
import Universes from './pages/Universes';
import Wiki from './pages/Wiki';
import WikiDetail from './pages/WikiDetail';
import WorkDetail from './pages/WorkDetail';

/**
 * Daftar path rute varian PUBLIK — satu-satunya rute yang ada di build
 * publik. Dipakai tes (buildModes.test.tsx) + docs/BUILD_MODES.md.
 * Sengaja TIDAK ada: /login, /tracker, /notes, /theories, /discussions,
 * /collections, /pely, /activity, /health, /settings, dan semua
 * /new + /:id/edit. Path tak dikenal (mis. link lama ke rute privat)
 * dialihkan ke "/" lewat catch-all di bawah.
 */
export const PUBLIC_ROUTE_PATHS = [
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
] as const;

export const publicRoutes: RouteObject[] = [
  {
    path: '/',
    element: <Layout />,
    children: [
      { index: true, element: <PublicHome /> },
      { path: 'library', element: <Library /> },
      { path: 'library/:id', element: <WorkDetail /> },
      { path: 'persons/:id', element: <PersonDetail /> },
      { path: 'wiki', element: <Wiki /> },
      { path: 'wiki/:id', element: <WikiDetail /> },
      { path: 'characters', element: <Characters /> },
      { path: 'characters/:id', element: <CharacterDetail /> },
      { path: 'locations', element: <Locations /> },
      { path: 'locations/:id', element: <LocationDetail /> },
      { path: 'organizations', element: <Organizations /> },
      { path: 'organizations/:id', element: <OrganizationDetail /> },
      { path: 'universes', element: <Universes /> },
      { path: 'universes/:id', element: <UniverseDetail /> },
      { path: 'timeline', element: <Timeline /> },
      { path: 'events/:id', element: <EventDetail /> },
      { path: 'graph', element: <Graph /> },
      { path: 'search', element: <Search /> },
      { path: 'changelog', element: <Changelog /> },
    ],
  },
  // Path apa pun di luar daftar publik (termasuk rute privat lama)
  // kembali ke beranda — tidak ada halaman privat yang bisa dibuka.
  { path: '*', element: <Navigate to="/" replace /> },
];

export const publicRouter = createBrowserRouter(publicRoutes);
