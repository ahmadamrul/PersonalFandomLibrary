# Build modes: Public vs Private (round 3)

> Entry point operasional (cara build/deploy dua varian, set password,
> batasan keamanan): [deployment.md](deployment.md). Dokumen ini adalah
> referensi detail implementasi + hasil verifikasi bundle.

Personal Fandom Library dibangun dari **satu codebase yang sama** dalam
dua varian build. Tidak ada lagi runtime toggle (round 3 sebelumnya yang
memakai `ViewModeProvider` + `localStorage` + `?view=` sudah **dihapus**):
varian dipilih saat build lewat `VITE_APP_MODE`, dan tidak ada cara
berpindah varian dari dalam aplikasi yang sudah di-build.

## Varian

|         | Private (default)                        | Public                                                        |
| ------- | ---------------------------------------- | ------------------------------------------------------------- |
| Flag    | `VITE_APP_MODE=private` atau tidak diisi | `VITE_APP_MODE=public`                                        |
| Entry   | `apps/web/index.html` → `src/main.tsx`   | `apps/web/index-public.html` → `src/main-public.tsx`          |
| Router  | `src/router.tsx`                         | `src/router-public.tsx`                                       |
| Beranda | Dashboard                                | `PublicHome` (wiki Fandom)                                    |
| Rute    | Semua (di bawah)                         | Hanya 18 rute wiki read-only — keadaan yang dituju (di bawah) |
| Login   | Ya (`/login` + `AuthGuard`)              | Tidak ada rute/wiring login sama sekali                       |

### Rute publik (18 — keadaan yang dituju)

`/`, `/library`, `/library/:id`, `/wiki`, `/wiki/:id`, `/characters`,
`/characters/:id`, `/locations`, `/locations/:id`, `/organizations`,
`/organizations/:id`, `/universes`, `/universes/:id`, `/timeline`,
`/events/:id`, `/graph`, `/search`, `/changelog`.

> 9 Des 2026 (v1.0.0): tambah `/changelog` (halaman meta aplikasi, aman
> untuk publik) → 18 rute.

> Catatan hitung (8 Des 2026): dokumen lama menyebut "15 rute", tapi
> daftar yang dienumerasi — dan `PUBLIC_ROUTE_PATHS` di
> `router-public.tsx` serta `REQUIRED_PUBLIC_PATHS` di
> `buildModes.test.tsx` — sudah berisi **16** path tanpa
> `/events/:id`. Jadi penambahan `/events/:id` menghasilkan **17**,
> bukan 16. Sampai edit router dilakukan, yang aktif adalah 16 rute
> (daftar di atas tanpa `/events/:id`); halaman `EventDetail.tsx`
> sudah ada dan `Timeline.tsx` sudah menaut ke `/events/:id`, tapi
> kedua router (publik maupun privat) belum mendaftarkan path itu —
> tautan Timeline saat ini mengarah ke catch-all (publik: kembali ke
> `/`; privat: rute tidak dikenal). Edit pagi: tambahkan
> `{ path: "events/:id", element: <EventDetail /> }` ke
> `router-public.tsx` (dan `router.tsx`), tambahkan `/events/:id` ke
> `PUBLIC_ROUTE_PATHS` + `REQUIRED_PUBLIC_PATHS` di
> `buildModes.test.tsx`, lalu jalankan ulang tes web.

Path apa pun di luar daftar itu (termasuk link lama ke rute privat,
mis. `/tracker`) dialihkan ke `/` oleh catch-all di router publik.

### Rute yang HANYA ada di private

`/login`, `/library/new`, `/library/:id/edit`, `/wiki/new`,
`/wiki/:id/edit`, `/characters/new`, `/characters/:id/edit`,
`/universes/new`, `/universes/:id/edit`, `/tracker` (+ `/new`,
`/:id/edit`), `/notes` (+ `/new`, `/:id`, `/:id/edit`), `/theories`
(+ `/new`, `/:id`, `/:id/edit`), `/discussions` (+ `/new`, `/:id`,
`/:id/edit`), `/collections` (+ `/:id`), `/pely`, `/activity`,
`/health`, `/settings`.

## Cara build & dev

```sh
# Private (default — sama seperti sebelum round 3)
pnpm --filter @pfl/web build          # atau: pnpm build:private
pnpm --filter @pfl/web dev            # atau: pnpm dev:web

# Public
pnpm --filter @pfl/web build:public   # atau: pnpm build:public (root)
pnpm --filter @pfl/web dev:public     # atau: pnpm dev:web:public (root)
```

Catatan:

- **Build** publik memakai entry `index-public.html`, tapi output-nya
  tetap `dist/index.html` (script `build:public` me-rename hasil
  build; nginx menyajikan `index.html` — lihat `docker/nginx.conf`).
- **Dev** publik: Vite menyajikan `index.html` di `/`, jadi varian
  publik dibuka lewat **`http://localhost:5173/index-public.html`**
  (bukan `/`). Flag `VITE_APP_MODE=public` tetap diperlukan supaya
  komponen bersama (`Layout`, halaman detail/list) menyembunyikan
  tombol privat dan query data personal.
- `pnpm build` / `pnpm dev` (root, tanpa flag) tetap varian **private**
  seperti sekarang — perilaku default tidak berubah.
- Varian publik web harus dipasangkan dengan API mode publik
  (`PFL_MODE=public`, lihat `docs/PRIVATE_AUTH.md`): API publik
  menjawab 404 untuk endpoint privat, jadi kalaupun ada yang memanggil
  endpoint privat dari browser, tidak ada data yang kembali.

## Cara kerja (implementasi)

- **Dua entry Vite** (`main.tsx` privat, `main-public.tsx` publik)
  - dua modul router (`router.tsx`, `router-public.tsx`). Vite memilih
    entry lewat `build.rollupOptions.input` di `vite.config.ts`
    berdasarkan `process.env.VITE_APP_MODE`. Karena entry publik tidak
    pernah mengimpor modul privat, kode privat (halaman Tracker/Notes/
    PELY/…, `Login.tsx`, `AuthGuard`, `lib/pely.ts`) **tidak ada di
    module graph** build publik — bukan cuma disembunyikan, melainkan
    tidak ikut ter-bundle.
- **Flag build-time** `src/lib/appMode.ts`: `VITE_APP_MODE` di-inline
  Vite sebagai literal saat build (`IS_PUBLIC_BUILD`,
  `IS_PRIVATE_BUILD`). Halaman/nav bersama (Layout, Library,
  WorkDetail, Wiki, Characters, Universes, Search, …) memakai flag
  ini untuk menyembunyikan tombol tambah/edit/hapus, menyaring tipe
  pencarian, dan menonaktifkan query data personal (`enabled: false`
  — data personal tidak pernah di-fetch di build publik).
- **Auth (private saja)**: `src/components/AuthGuard.tsx` membungkus
  semua rute di bawah Layout. Sekali saat aplikasi dimuat, guard
  memanggil `getAuthStatus()` (`lib/auth.ts`, kontrak
  `GET /api/auth/status → { authenticated, passwordEnabled }`).
  Bila `authenticated: false` **dan** `passwordEnabled: true` →
  redirect ke `/login` (di luar guard, supaya tidak berputar).
  Bila password tidak diaktifkan, atau endpoint/API tidak terjangkau,
  guard fail-open — aplikasi terbuka seperti sebelum ada login.
  Halaman `Login.tsx` sendiri (dibuat agent paralel) me-register
  rutenya di `router.tsx` dan redirect ke `/` setelah login sukses.
  Build publik tidak mengandung rute/wiring login sama sekali.

## Hasil verifikasi bundle (8 Des 2026)

Dilakukan dengan build produksi kedua varian + grep atas file JS
`dist/assets/*.js` (satu chunk per varian).

**Build publik** — `dist/index.html` + `index-*.js` 439.567 byte
(vs privat 586.080 byte — 146.513 byte / ~146,5 kB lebih kecil).
Diukur ulang 8 Des 2026 dengan rebuild kedua varian (Vite
melaporkan 439,57 kB publik / 586,08 kB privat; angka lama 437.007 /
568.113 byte berasal dari build round 3 sebelum ada halaman/route
baru):

| Penanda                                                | Hasil di bundle publik                    |
| ------------------------------------------------------ | ----------------------------------------- |
| `PelyChat`, `PelyPanel`, `/pely`                       | 0 — kode PELY tidak ada                   |
| `/tracker`, `/login`, `auth/status`                    | 0 — tidak ada rute/wiring login & tracker |
| `PFL_PRIVATE`, `pfl-view-mode`, `viewMode`, `ViewMode` | 0 — toggle runtime benar-benar hilang     |
| `Mode Tampilan`, `Beralih ke Mode Private`             | 0 — tidak ada jalan pindah varian         |
| `Login`, `logout`, `password` (auth)                   | 0 — lihat catatan false positive di bawah |
| `/collections`, `/settings`, `/activity`, `/health`    | 0                                         |

**False positive yang perlu diketahui** (bukan kode privat):

- `Tracker` (1 hit): `stopTracking` / `_valueTracker` dari **React DOM**
  (input value tracker) — bukan halaman Tracker.
- `password` (2 hit): allowlist tipe input React DOM
  (`password: !0`, `e.type === "password"`) — bukan kode auth.
- `Dashboard` (1 hit): definisi ikon `LayoutDashboard` lucide-react
  (ikon nav "Beranda") — bukan halaman Dashboard.

**Batasan yang jujur — string endpoint privat yang MASIH ada di bundle
publik** (bukan klaim bersih 100%):

Bundle publik masih mengandung string path endpoint dari modul
`lib/tracking.ts` (dan `listTheories` di `lib/knowledge.ts`) yang
diimpor halaman bersama `Search.tsx` dan `WorkDetail.tsx`:
`/progress/work/${…}` (template literal), `/notes`, `/theories`,
`/discussions` (beserta query key `progress`/`notes`/`theories`/
`discussions` dan pemetaan link `searchResultLink`). Yang TIDAK ada:
komponen halaman privat, rute privat, tombol tambah/edit/hapus, PELY,
dan login. **Catatan 8 Des 2026:** string `/events/` (4 hit) di bundle
publik berasal dari tautan `Timeline.tsx` ke `/events/:id` — bukan
kode privat; komponen `EventDetail` sendiri 0 hit karena rutenya
belum didaftarkan (lihat "Rute publik" di atas).

Kenapa ini inert (tidak membocorkan data/fitur):

- Query personal di `WorkDetail` (`progress`, `theories`, `notes`,
  `discussions`) memakai `enabled: Boolean(id) && !IS_PUBLIC_BUILD`
  — di build publik bernilai `false`, jadi **tidak pernah di-fetch**.
- `Search` menyaring tipe hasil ke `work`/`character`/`wiki` dan
  memfilter hasil personal sebelum render — pemetaan link privat
  tidak pernah dipakai.
- Tidak ada rute privat yang terdaftar, jadi kalaupun URL privat
  diketik manual, catch-all mengarahkan ke `/`.
- API mode publik (`PFL_MODE=public`) juga menjawab 404 untuk
  endpoint-endpoint tersebut (lihat `docs/PRIVATE_AUTH.md`).

Tindak lanjut (opsional, belum dikerjakan): pisah `lib/tracking.ts`
menjadi modul search (publik) vs modul personal, dan pindahkan
section personal + mutasi (hapus/upload cover) `WorkDetail` ke
komponen terpisah yang hanya diimpor build privat. Itu refactor
`WorkDetail` yang berisiko regresi, jadi sengaja tidak dilakukan di
round ini — batasan di atas didokumentasikan apa adanya.

## Tes

- `src/__tests__/buildModes.test.tsx` (menggantikan
  `viewModes.test.tsx` yang dihapus bersama `lib/viewMode.tsx`):
  `resolveAppMode` (default private, nilai lain → private),
  `PUBLIC_ROUTE_PATHS` tepat 16 rute saat ini (17 setelah
  `/events/:id` ditambahkan — lihat "Rute publik" di atas; tes
  `REQUIRED_PUBLIC_PATHS` harus ikut ditambah) + tidak memuat rute
  privat/ login/form, objek rute yang benar-benar terdaftar di kedua
  router (publik hanya rute publik + catch-all; privat memuat `/login`
  dan semua rute privat), dan `PublicHome` tidak me-render tombol kembali
  ke private.
- `src/__tests__/login.test.tsx` (integrator round 3): `AuthGuard`
  mengarahkan ke `/login` bila password aktif dan belum login, membuka
  konten bila sudah login / password tidak aktif / API tidak terjangkau
  (fail-open); halaman `Login` menampilkan pesan untuk password salah
  dan rate limit (429), dan mengarahkan ke beranda bila password benar.
- `src/__tests__/app.test.tsx`: menunggu `AuthGuard` selesai
  (cek `/api/auth/status`) sebelum assert — mock fetch menjawab
  tanpa `passwordEnabled` → guard fail-open.
- `pnpm --filter @pfl/web test`: **111/111 lolos** (16 file, per 8 Des
  2026; sebelumnya 85/85 dalam 13 file).
- `pnpm --filter @pfl/web typecheck`: **bersih**.
- Dev server varian publik: `VITE_APP_MODE=public vite --port 5199`
  → `http://localhost:5199/index-public.html` **HTTP 200** dan
  memuat `/src/main-public.tsx` (impor `router-public`); `/` juga
  200 tapi menyajikan entry privat (keterbatasan dev Vite, lihat
  di atas).

## File yang diubah/dibuat/dihapus (round 3)

Dibuat: `src/lib/appMode.ts`, `src/vite-env.d.ts`,
`src/components/AuthGuard.tsx`, `src/router-public.tsx`,
`src/main-public.tsx`, `index-public.html`,
`src/__tests__/buildModes.test.tsx`, `docs/BUILD_MODES.md` (file ini).

Diubah: `src/router.tsx` (kini router privat + `/login` + `AuthGuard`),
`src/main.tsx` (hapus `ViewModeProvider`), `vite.config.ts` (pilih
entry dari `VITE_APP_MODE`), `src/components/Layout.tsx` (hapus
toggle, nav per-varian, `PelyPanel` hanya di private),
`src/pages/Settings.tsx` (hapus section Mode Tampilan → kartu info
Varian Build), `src/pages/PublicHome.tsx` (hapus tombol kembali ke
private + banner notice guard lama), `src/pages/{Wiki,WikiDetail,
Characters,CharacterDetail,Universes,UniverseDetail,Search,Library,
WorkDetail}.tsx` (`useViewMode` → `IS_PUBLIC_BUILD`),
`src/__tests__/app.test.tsx` (tunggu AuthGuard),
`apps/web/package.json` + root `package.json` (script
`build:public`/`build:private`/`dev:public`), `.env.example`
(`VITE_APP_MODE`).

Dihapus: `src/lib/viewMode.tsx`, `src/__tests__/viewModes.test.tsx`.

Tidak disentuh: `apps/api` (termasuk skema DB/migrasi), `Login.tsx`
dan `lib/auth.ts` (milik agent paralel — sudah mendarat dan dipakai
`AuthGuard` + `router.tsx` apa adanya).

## Integrasi + QA round 3 (integrator, 8 Des 2026)

- `src/pages/Login.tsx`: komentar stale diperbaiki (rute `/login`
  memang terdaftar di `router.tsx`).
- `src/__tests__/login.test.tsx` (baru): AuthGuard + halaman Login.
- `src/__tests__/buildModes.test.tsx`: cek objek rute terdaftar
  (`flattenPaths` atas `publicRoutes`/`privateRoutes`).
- `apps/api/src/__tests__/auth.test.ts`: assertion tambahan — dashboard
  401 di private+hash tanpa sesi, logout 404 di mode publik.
- `docker-compose.yml` + `docker/web.Dockerfile`: wiring varian —
  `VITE_APP_MODE` sebagai build arg web, `PFL_MODE` /
  `PFL_PRIVATE_PASSWORD_HASH` / `PFL_AUTH_SECRET` / `PFL_COOKIE_SECURE`
  sebagai env API. Default tetap private tanpa password.
- `docs/deployment.md`: gabungan operasional BUILD_MODES +
  PRIVATE_AUTH (deploy publik saja, privat + password, ganti password,
  batasan keamanan jujur). Kedua dokumen ini tetap jadi referensi detail.
