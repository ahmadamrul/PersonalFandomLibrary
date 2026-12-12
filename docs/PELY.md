# PELY — Personal Encyclopedia & Library Yielder

PELY adalah asisten bawaan Personal Fandom Library (PFL): teman ngobrol
untuk bertanya soal isi library, mengecek progres baca/tonton, menemukan
data yang belum lengkap, dan meminta PELY menyiapkan perubahan kecil
(catatan, teori, update progres) — semuanya dijawab dari **data library
asli di database**, bukan dari teks yang dikarang.

> **PELY v1 adalah asisten LOKAL.** Tidak ada panggilan ke AI eksternal,
> tidak ada API key, tidak ada data yang keluar dari server. Semua jawaban
> dirangkai dari baris database yang benar-benar ada; kalau tidak ada yang
> cocok, PELY bilang tidak ada — tidak mengarang.

## Persona

- **Nama:** PELY (Personal Encyclopedia & Library Yielder).
- **Karakter:** cewek kutu buku awal 20-an — ramah, kalem, rapi.
- **Bahasa:** Bahasa Indonesia natural dan santai, jawaban singkat.
- **Prinsip jawaban:** setiap nama, angka, dan tautan berasal dari baris
  database. PELY tidak pernah mengarang judul, karakter, atau angka.
  Kalau tidak yakin, ia bilang belum paham dan memberi contoh pertanyaan.

## Arsitektur

Alur satu pesan, dari chat sampai jawaban:

```text
Pengguna
  │  POST /api/pely/chat { conversationId?, message }
  ▼
apps/api/src/routes/pely.ts
  │  simpan pesan user ke pely_messages
  ▼
apps/api/src/lib/pely/service.ts  — handlePelyMessage()
  │  1. cek permintaan hapus → ditolak (lihat Keamanan)
  │  2. detectIntent() → intent + query + quoted + filters (kombinasi)
  │  3. executeIntent() → baca DB, susun jawaban (+ usulan aksi bila mutasi);
  │     bila intent UNKNOWN → fallbackSearch() dulu (FTS5 10 tipe),
  │     UNKNOWN hanya bila pencarian itu juga kosong
  ▼
apps/api/src/lib/pely/provider.ts — LocalProvider.generateResponse()
  │  provider lokal: meneruskan hasil service apa adanya,
  │  tanpa menghasilkan teks baru
  ▼
routes/pely.ts — simpan balasan ke pely_messages, kembalikan ke pengguna
```

### Provider interface (`apps/api/src/lib/pely/provider.ts`)

```ts
interface AIProvider {
  readonly name: string;
  isAvailable(): Promise<boolean>;
  generateResponse(request: AIRequest): Promise<AIResponse>;
}
```

- **`LocalProvider`** (`name: 'local'`) — satu-satunya implementasi saat
  ini. `isAvailable()` selalu `true` (tidak butuh jaringan/key), dan
  `generateResponse()` hanya meneruskan `content`/`links`/`pendingAction`
  yang sudah dihitung service dari data asli. Provider lokal **tidak
  menghasilkan teks**: yang dilihat pengguna persis yang diverifikasi
  service.
- **`AIRequest` / `AIResponse`** — request membawa `conversationId`,
  `message`, dan `context` (`intent`, `entities`, `data`); response
  membawa `content`, `links` (tautan `{ label, href }` ke halaman
  terkait), `intent`, dan `pendingAction` bila ada usulan mutasi.
- **Pilihan provider** disimpan di tabel `application_settings` dengan
  key `pely_provider` (lihat [API](#routes-appsapisrcroutespelyts) di bawah). Hari ini hanya
  `'local'` yang diterima — `PUT /api/pely/provider` menolak nilai lain
  dengan 400. Service saat ini selalu memakai `LocalProvider`; setting
  provider adalah tempat pilihan masa depan akan disimpan, bukan saklar
  yang sudah mengubah perilaku service. Provider lain (mis. LYRA API
  atau API yang kompatibel dengan OpenAI) **tidak di-hardwire** dan belum
  tersedia — lihat [Rencana integrasi AI](#rencana-integrasi-ai-di-masa-depan).

### Intent engine (`apps/api/src/lib/pely/intents.ts`)

Deteksi intent berbasis **keyword + pola regex** atas pesan yang sudah
dinormalisasi (huruf kecil, tanpa tanda baca, slang Indonesia
diperluas). Urutan aturan penting:
intent yang spesifik (mutasi, pencarian teori/diskusi/catatan) dicek
lebih dulu daripada `SEARCH_WORK` yang generik, supaya "cari teori
tentang X" jatuh ke `SEARCH_THEORY`, bukan ke pencarian karya. Di antara
aturan awal dan aturan akhir ada pemeriksaan **filter kombinasi** (lihat
di bawah), supaya "manhwa fantasi ongoing yang belum selesai" jatuh ke
pencarian karya berfilter, bukan ke `GET_PROGRESS`.

#### Normalisasi + kamus slang

`normalizeText(text)` melakukan, berurutan: lowercase, buang tanda baca,
rapikan spasi berlebih, lalu ganti kata slang/typo per kata penuh
(`SLANG_MAP`, 40+ entri) — mis. `mahwa` → `manhwa`, `blum`/`blm` →
`belum`, `udh` → `sudah`, `gue`/`gua` → `aku`, `lg` → `lagi`, `yg` →
`yang`, `ntn` → `nonton`, `bca` → `baca`, `eps` → `episode`, `ch` →
`chapter`. Normalisasi diterapkan **sebelum** intent matching dan
sebelum pencocokan entitas, jadi typo/slang tidak menggagalkan intent.
Sengaja tidak ada entri yang berisiko menimpa judul (mis. `dr` tidak
dipetakan, supaya "Dr. Stone" tetap utuh).

#### Fuzzy matching

`levenshtein(a, b)` + `fuzzyWordMatch(a, b)`: dua kata dianggap cocok
bila sama, yang satu mengandung yang lain, atau jarak editnya ≤
`max(1, floor(panjangTerpanjang / 4))` — jadi "Overgared" tetap
menemukan Overgeared, tapi kata pendek tidak asal cocok. Dipakai saat
ekstraksi entitas (`findMentioned`, `searchByName`); hasil yang cocok
tetap baris database asli, bukan nama karangan.

#### Filter kombinasi

`parseWorkFilters(normalized)` membaca satu query sebagai kombinasi
**media type + genre + status + progress**:

| Sinyal       | Contoh kata                                                                         | Filter                                                                                                  |
| ------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Media type   | `manhwa`, `novel`, `drama`, `light novel`                                           | `mediaTypes`                                                                                            |
| Genre        | `genre harem`, `fantasi`, `romance`                                                 | `genres`                                                                                                |
| Status karya | `ongoing`, `masih jalan`, `belum tamat`, `sudah tamat`, `watchlist`                 | `workStatuses` (`reading`/`watching` untuk ongoing, `completed` untuk tamat, `planned` untuk watchlist) |
| Progress     | `lagi baca`, `lagi nonton`, `belum selesai`, `belum dibaca`, `sudah selesai dibaca` | `progressStatuses` / `notFinished`                                                                      |
| Rekomendasi  | `rekomendasi …`, `minta saran`                                                      | `recommendation` (default: progress `planned`/`reading`/`watching`)                                     |

`detectIntent` memakai hasil parse ini bila pesannya membawa ≥ 2 sinyal
independen, atau satu sinyal yang berdiri sendiri (genre, rekomendasi,
"belum selesai", status karya) — dan bila pesannya tidak jelas-jelas
soal teori/diskusi/catatan/karakter/universe/event. Hasilnya intent
`SEARCH_WORK` dengan `filters` + `titleQuery` (sisa kata judul setelah
kata filter dibuang). Service (`searchWorksFiltered` di `service.ts`)
menerapkan filter itu ke `works` + `work_genres` + `reading_progress`;
hasil kosong dilaporkan jujur dengan menyebut filter yang dipakai
("Tidak ada karya manhwa bergenre Harem yang masih ongoing dan belum
selesai di library."), bukan UNKNOWN. Kata filter yang sudah dikonsumsi
tidak ikut dipakai sebagai kata judul.

Contoh: `"mahwa harem ongoing yang blum gua baca"` → normalisasi →
`"manhwa harem ongoing yang belum aku baca"` → filter manhwa + Harem +
ongoing + belum selesai. Di seed data saat ini tidak ada karya
bergenre Harem, jadi jawabannya jujur "tidak ada" — bukan UNKNOWN,
bukan karangan.

Fungsi-fungsi utama:

| Fungsi                                       | Tugas                                                                                                                                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `detectIntent(rawMessage)`                   | Kembalikan `{ intent, query, quoted, filters?, titleQuery? }`; `query` = pesan setelah kata pengisi dibuang, `quoted` = frasa pertama dalam tanda kutip (subjek eksplisit pengguna). |
| `normalizeText(text)`                        | Lowercase + buang tanda baca + rapikan spasi + perluas slang (`SLANG_MAP`).                                                                                                          |
| `extractQuoted(text)`                        | Ambil frasa `"..."` pertama, bila ada.                                                                                                                                               |
| `levenshtein(a, b)` / `fuzzyWordMatch(a, b)` | Jarak edit + kecocokan kata toleran typo (threshold proporsional panjang kata).                                                                                                      |
| `parseWorkFilters(normalized)`               | Baca kombinasi media type + genre + status + progress dari satu pesan; kembalikan `{ filters, consumed, signals }`.                                                                  |
| `findMentioned(rows, text)`                  | Cocokkan baris yang namanya disebut dalam teks bebas (nama penuh, run 2+ kata, kata khas ≥ 5 huruf, atau fuzzy); nama terpanjang didahulukan.                                        |
| `searchByName(rows, query)`                  | Cari baris yang namanya mengandung query (atau semua kata query ada di nama, toleran typo).                                                                                          |
| `searchByNameOrBody(rows, query)`            | Sama, tapi nama **atau** isi (dipakai untuk catatan/teori/event).                                                                                                                    |

Intent engine tidak menyentuh database: pencocokan entitas adalah fungsi
murni atas baris yang sudah dimuat service, jadi "cocok" selalu berarti
baris yang benar-benar ada.

### Service (`apps/api/src/lib/pely/service.ts`)

- `handlePelyMessage(conversationId, message)` — titik masuk: tolak
  permintaan hapus, deteksi intent, jalankan intent, render lewat
  provider. Bila intent `UNKNOWN`, jalankan dulu `fallbackSearch`
  (FTS5 + diskusi) sebelum menjawab tidak paham.
- `executeIntent(...)` — switch atas 20 intent (`SEARCH_FALLBACK`
  bukan case — ditangani lewat `fallbackSearch`, lihat di bawah); tiap
  handler membaca tabel yang relevan (works, characters, universes,
  events, notes, theories, discussions, readingProgress, collections,
  …) dan mengembalikan `{ content, links?, pendingAction? }`.
- `searchWorksFiltered(detected, all)` — pencarian karya berfilter
  kombinasi (`WorkFilters` dari `parseWorkFilters`): media type,
  genre (lewat `work_genres`), status karya, dan progress
  (`reading_progress`). `recommendation` tanpa sinyal progress lain
  memakai progress `planned`/`reading`/`watching`.
- `fallbackSearch(detected, raw)` — pencarian umum saat tidak ada
  intent yang cocok: query FTS5 yang sama seperti `/api/search`
  (kata kunci dikutip, di-OR, diurutkan `bm25`) atas 10 tipe entitas
  (works, karakter, wiki, catatan, teori, universe, lokasi,
  organisasi, diskusi, event — diskusi dan event masuk indeks lewat
  migrasi 0008). Diskusi tetap dicocokkan juga lewat substring atas
  judul/topik/isi (peninggalan dari sebelum migrasi 0008 — kini
  redundan karena diskusi sudah ada di indeks FTS5, dan bisa
  menghasilkan entri diskusi ganda). Mengembalikan hasil sebagai
  "Yang aku temukan"; `null` bila benar-benar tidak ada yang cocok.
- `unknownReply()` — jawaban UNKNOWN: bilang belum paham + pencarian
  juga kosong, sertakan 2–3 contoh pertanyaan yang bisa dicoba.
- `proposeAction(...)` — untuk intent mutasi: tulis baris
  `pely_action_logs` berstatus `pending` (payload JSON), kembalikan
  `pendingAction { actionId, summary, danger: false }`. **Tidak ada
  tulis ke tabel library di langkah ini.**
- `executePendingAction(actionLog)` — langkah konfirmasi: parse
  `payload_json`, validasi dengan Zod (`pendingPayloadSchema`, discriminated
  union 6 jenis payload), lalu jalankan tulisnya. Payload tidak valid →
  throw, route menjawab 500, tidak ada data sampah yang tertulis.
- `findActionLog(conversationId, actionId)` / `setActionStatus(...)` —
  bantu route konfirmasi; hanya aksi yang masih `pending` yang bisa
  di-confirm/dibatalkan.
- Setiap aksi yang dieksekusi juga dicatat ke `activity_logs` lewat
  `logActivity` (jejak aktivitas biasa, sama seperti perubahan lain).

### Routes (`apps/api/src/routes/pely.ts`)

| Method & path                        | Deskripsi                                                                                                                                                                                                                                          |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/pely/chat`                | Kirim pesan. Body `{ conversationId?, message }` (message 1–4000 karakter). Tanpa `conversationId`, percakapan baru dibuat; judulnya diambil dari 40 karakter pertama pesan. Balasan: `{ conversationId, message, intent, pendingConfirmation? }`. |
| `POST /api/pely/chat/confirm`        | Konfirmasi/batalkan usulan aksi. Body `{ conversationId, actionId, confirmed }`. `confirmed: true` → aksi dijalankan, status `executed`; `false` → status `cancelled`, tidak ada yang berubah. Aksi yang tidak `pending` lagi dijawab 404.         |
| `GET /api/pely/conversations`        | Daftar percakapan, terbaru dulu.                                                                                                                                                                                                                   |
| `GET /api/pely/conversations/:id`    | Satu percakapan + semua pesannya (urut kronologis).                                                                                                                                                                                                |
| `DELETE /api/pely/conversations/:id` | Hapus percakapan + pesannya (204). Pesan dan action log ikut terhapus lewat FK `ON DELETE CASCADE`.                                                                                                                                                |
| `GET /api/pely/provider`             | Provider aktif: `{ provider: 'local', available: true }`.                                                                                                                                                                                          |
| `PUT /api/pely/provider`             | Ganti provider. Hanya `'local'` yang diterima; nilai lain → 400.                                                                                                                                                                                   |

### Tabel

Lihat [docs/DATABASE.md](DATABASE.md) untuk detail kolom; ringkasnya:

| Tabel                  | Isi                                                                                                                                                                                      |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pely_conversations`   | Satu baris per percakapan (`id`, `title`, `created_at`, `updated_at`).                                                                                                                   |
| `pely_messages`        | Pesan user (`role: 'user'`) dan PELY (`role: 'pely'`), dengan `content`, `links_json` (tautan `{ label, href }[]`), dan `intent` yang terdeteksi. FK ke percakapan, `ON DELETE CASCADE`. |
| `pely_action_logs`     | Audit trail + penyimpanan aksi pending: `action`, `summary`, `payload_json`, `status` (`pending` \| `executed` \| `cancelled`), `created_at`. FK ke percakapan, `ON DELETE CASCADE`.     |
| `application_settings` | Key/value generik; PELY memakai key `pely_provider`.                                                                                                                                     |

## Daftar intent (21)

| Intent                 | Yang dilakukan                                                                                                                                                                                                 | Contoh pertanyaan                                                                                          |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `GET_RELATIONSHIPS`    | Pasangan romantis karakter dari `character_relationships` (tipe `partner`); "istri" vs "pacar" dibedakan dari deskripsi relasi di data ("bukan istri" = pacar, "Istri …; nikah ch. …" = istri) — tidak ditebak | "istri Grid ada berapa?", "pacar Leo siapa?", "pasangan Zheng Yu siapa?"                                   |
| `SEARCH_WORK`          | Cari karya berdasarkan judul/kata kunci, atau kombinasi filter media type + genre + status + progress                                                                                                          | "cari novel Overgeared", "manhwa harem ongoing yang belum gue baca", "drama romance yang belum gue tonton" |
| `SEARCH_FALLBACK`      | Tidak ada intent yang cocok, tapi pencarian umum (FTS5) menemukan sesuatu — tampilkan sebagai "yang aku temukan"                                                                                               | "Grid", "1312"                                                                                             |
| `SEARCH_CHARACTER`     | Cari karakter berdasarkan nama                                                                                                                                                                                 | "siapa Grid?", "cari karakter Luna"                                                                        |
| `SEARCH_UNIVERSE`      | Cari universe/semesta                                                                                                                                                                                          | "cari universe Astellia"                                                                                   |
| `SEARCH_EVENT`         | Cari event/timeline                                                                                                                                                                                            | "event apa aja di universe ini?", "kronologi perang besar"                                                 |
| `SEARCH_NOTE`          | Cari catatan                                                                                                                                                                                                   | "cari catatan tentang Grid"                                                                                |
| `SEARCH_DISCUSSION`    | Cari diskusi tersimpan                                                                                                                                                                                         | "diskusi tentang ending Overgeared"                                                                        |
| `SEARCH_THEORY`        | Cari teori                                                                                                                                                                                                     | "teori tentang identitas Yura"                                                                             |
| `GET_PROGRESS`         | Progres baca/tonton aktif                                                                                                                                                                                      | "lagi baca apa?", "udah sampai chapter berapa?"                                                            |
| `GET_LIBRARY_STATS`    | Statistik library (jumlah karya, karakter, teori, …)                                                                                                                                                           | "ada berapa judul di library?", "statistik library"                                                        |
| `FIND_INCOMPLETE_DATA` | Data yang belum lengkap (tanpa cover/deskripsi/rating, teori belum terjawab, …)                                                                                                                                | "karya apa yang belum ada cover?", "cek library, ada yang kurang?"                                         |
| `FIND_DUPLICATES`      | Karya yang judulnya sama setelah dinormalisasi                                                                                                                                                                 | "ada karya duplikat?"                                                                                      |
| `CREATE_NOTE`          | Usulkan catatan baru (mutasi, dua langkah)                                                                                                                                                                     | "tambah catatan buat Grid"                                                                                 |
| `UPDATE_PROGRESS`      | Usulkan update chapter/episode/volume/season (mutasi, dua langkah)                                                                                                                                             | "update chapter 120 buat Overgeared"                                                                       |
| `UPDATE_WORK_STATUS`   | Usulkan ubah status baca/tonton (mutasi, dua langkah)                                                                                                                                                          | "tandai Overgeared selesai"                                                                                |
| `CREATE_THEORY`        | Usulkan teori baru (mutasi, dua langkah)                                                                                                                                                                       | "tambah teori soal Yura"                                                                                   |
| `CREATE_DISCUSSION`    | Usulkan diskusi baru (mutasi, dua langkah)                                                                                                                                                                     | "mulai diskusi tentang endingnya"                                                                          |
| `ADD_TO_COLLECTION`    | Usulkan tambah item ke koleksi (mutasi, dua langkah)                                                                                                                                                           | "masukin Grid ke koleksi favorit"                                                                          |
| `HELP`                 | Daftar kemampuan PELY                                                                                                                                                                                          | "bantu", "kamu bisa apa aja?"                                                                              |
| `UNKNOWN`              | Tidak ada pola yang cocok **dan** pencarian umum (FTS5) juga kosong; PELY bilang belum paham + beri 2–3 contoh pertanyaan                                                                                      | (pesan apa pun di luar pola di atas dan di luar isi library)                                               |

Tips: sebut nama karya/karakter dengan jelas, atau pakai tanda kutip
untuk subjeknya — mis. `cari teori tentang "Yura"` — supaya PELY
memakai frasa itu sebagai subjek pencarian, bukan menebak-nebak.
Filter kombinasi bisa ditulis santai, typo/slang tetap dibaca:
`"mahwa harem ongoing yang blum gua baca"` dipahami sebagai manhwa +
genre Harem + ongoing + belum selesai.

## Alur mutasi dua langkah

Mutasi (membuat/mengubah data) **tidak pernah** langsung terjadi dari
satu pesan chat. Alurnya:

```text
1. PROPOSE   Pengguna: "update chapter 120 buat Overgeared"
             PELY: menampilkan ringkasan perubahan + tombol konfirmasi.
             → baris pely_action_logs status 'pending'; TIDAK ADA
               perubahan di tabel library.

2. CONFIRM   Pengguna: tekan "Ya, simpan" (POST /api/pely/chat/confirm,
             confirmed: true)
             → payload divalidasi Zod → tulis dijalankan → status
               'executed' → PELY membalas hasil + tautan ke halaman terkait.

   CANCEL    Pengguna: tekan "Batal" (confirmed: false)
             → status 'cancelled', PELY membalas "Oke, dibatalkan.
               Tidak ada yang aku ubah."
```

### Keamanan

- **Penghapusan ditolak PELY.** Pesan yang mengandung kata hapus/delete/
  buang/hilangkan dijawab penolakan sopan dan diarahkan ke halaman
  terkait ("penghapusan dilakukan langsung dari halaman terkait saja").
  Aksi yang diusulkan PELY tidak pernah destruktif: field `danger` pada
  `pendingAction` selalu `false` hari ini.
- **Audit trail.** Setiap usulan tercatat di `pely_action_logs` dengan
  `action`, `summary`, `payload_json`, dan `status`. Status hanya bisa
  berubah sekali (`pending` → `executed`/`cancelled`); aksi yang sudah
  resolved tidak bisa di-confirm lagi (route menjawab 404).
- **Payload divalidasi dua kali** — saat diusulkan dan saat dieksekusi —
  dengan skema Zod per jenis aksi (discriminated union 6 jenis:
  `CREATE_NOTE`, `UPDATE_PROGRESS`, `UPDATE_WORK_STATUS`,
  `CREATE_THEORY`, `CREATE_DISCUSSION`, `ADD_TO_COLLECTION`).
- **Tidak ada rahasia.** PELY lokal tidak memakai API key dan tidak
  mengirim apa pun ke luar server. Percakapan tersimpan di database lokal
  yang sama dengan library; perlakukan seperti data library lainnya
  (aplikasi ini single-user dengan kunci password opsional di mode
  privat sejak round 3 — lihat [PRIVATE_AUTH.md](PRIVATE_AUTH.md);
  jangan diekspos ke internet publik tanpa VPN/Tailscale).

## Cara pakai

### Halaman `/pely`

- Sidebar kiri: daftar percakapan + tombol "Percakapan baru". Pilih
  percakapan lewat query `?c=<id>`; hapus percakapan dengan ikon tempat
  sampah (ada konfirmasi browser dulu).
- Area chat: komponen `PelyChat` — pesan user dan PELY, tautan ke halaman
  terkait, dan kartu konfirmasi untuk usulan aksi (tombol Ya/Batal).
- Judul percakapan dibuat otomatis dari pesan pertama (40 karakter
  pertama, dipotong di spasi terakhir).

### Panel floating

`PelyPanel` dirender di `Layout`, jadi tombol chat PELY tersedia di
**semua halaman**. Buka panelnya untuk bertanya cepat tanpa pindah dari
halaman yang sedang dibuka; percakapan panel memakai percakapan yang sama
dengan halaman `/pely`.

### Provider

Halaman Pengaturan menampilkan provider aktif (`local`). Mengganti
provider lewat `PUT /api/pely/provider` saat ini hanya menerima
`'local'`; provider lain belum tersedia.

## Keterbatasan (jujur)

- **Keyword-based, bukan pemahaman bahasa.** Intent dikenali dari pola
  kata kunci Bahasa Indonesia kasual. Kalimat kompleks, pertanyaan
  multi-bagian ("bandingkan X dan Y, lalu…"), atau bahasa selain
  Indonesia kemungkinan besar jatuh ke `UNKNOWN` atau intent yang salah.
  Normalisasi slang dan fuzzy matching membantu typo/singkatan umum,
  tapi tidak memahami sinonim baru atau struktur kalimat yang belum
  ada polanya.
- **Filter kombinasi itu ketat, bukan tebak-tebakan.** Filter media
  type/genre/status/progress harus cocok persis dengan nilai di
  database (genre dicocokkan tanpa memperhatikan huruf besar/kecil).
  Kalau tidak ada karya yang memenuhi semua filter, PELY bilang tidak
  ada — ia tidak melonggarkan filter sendiri atau menebak karya
  "yang mirip". Kata "novel" sebagai media type berarti
  `media_type = 'novel'`; karya manhwa yang diadaptasi dari novel
  tidak ikut terhitung.
- **Tidak ada memori percakapan.** Setiap pesan diproses sendiri-sendiri;
  PELY tidak mengingat konteks dari pesan sebelumnya (mis. "terus yang
  kedua?" tidak merujuk ke jawaban sebelumnya). Riwayat percakapan hanya
  ditampilkan ulang, bukan dipakai sebagai konteks.
- **Jawaban template, bukan narasi bebas.** PELY merangkai jawaban dari
  potongan tetap + data baris; ia tidak bisa menjelaskan, meringkas
  bebas, atau menjawab pertanyaan "kenapa/mengapa" di luar data yang ada.
- **Pencarian PELY ≠ FTS5, kecuali fallback.** Pencarian chat memakai
  pencocokan nama/isi sederhana (`searchByName`/`searchByNameOrBody`,
  kini toleran typo) dan filter kombinasi — bukan indeks FTS5 seperti
  `/api/search`. FTS5 baru dipakai di fallback saat tidak ada intent
  yang cocok, dan fallback itu hanya mencocokkan kata kunci (OR),
  bukan memahami maksud pertanyaan.
- **Mutasi terbatas.** Hanya 6 jenis aksi yang bisa diusulkan; tidak ada
  edit/hapus lewat chat, tidak ada pembuatan karya/karakter/universe
  lewat chat, dan tidak ada pengeditan goal lewat chat.
- **Duplikat bersifat heuristik.** `FIND_DUPLICATES` membandingkan judul
  yang dinormalisasi (huruf kecil, buang semua karakter non-alfanumerik)
  — judul yang sama dengan ejaan berbeda tidak terdeteksi, dan judul
  yang kebetulan sama setelah normalisasi bisa jadi false positive.
- **Provider non-lokal belum tersedia.** Setting provider ada, tapi hanya
  `'local'` yang diterima dan service selalu memakai `LocalProvider`.

## Rencana integrasi AI di masa depan

(Tanpa janji tanggal — ini arah desain, bukan roadmap berkomitmen.)

1. **Provider baru lewat seam yang sudah ada.** Implementasikan
   `AIProvider` baru (mis. `LyraProvider` untuk LYRA API, atau provider
   yang kompatibel dengan OpenAI), dengan `name` sendiri dan
   `generateResponse()` yang memanggil layanan tersebut.
2. **Pendaftaran provider.** Daftarkan provider itu sebagai pilihan di
   `PUT /api/pely/provider` (dan di `GET /api/pely/provider` tampilkan
   `available` sesuai hasil `isAvailable()`), lalu ubah service agar
   memilih provider dari `application_settings`, bukan selalu
   `new LocalProvider()`.
3. **Local tetap default dan tetap bisa dipakai offline.** Provider lokal
   tidak dihapus; kalau provider eksternal tidak tersedia, PELY kembali
   ke `local`.
4. **Batasan yang tetap berlaku apa pun providernya:** jawaban harus
   tetap berakar pada data library (retrieval dari DB, bukan mengarang),
   mutasi tetap dua langkah dengan konfirmasi, hapus tetap ditolak, dan
   semua aksi tetap tercatat di `pely_action_logs`. Provider eksternal
   tidak boleh melewati pagar-pagar itu.
5. **Konfigurasi** (URL layanan, API key) akan masuk lewat environment
   (`apps/api/src/config.ts` / `.env`), tidak pernah di-hardcode dan
   tidak pernah di-commit.
