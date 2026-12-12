// ---------------------------------------------------------------------------
// PELY intent detection — rule-based Bahasa Indonesia (no external AI).
// ---------------------------------------------------------------------------
// Keyword + pattern matching over a normalized message. Order matters:
// specific intents (mutations, theory/discussion/note search) are checked
// before the generic SEARCH_WORK catch-all, so "cari teori tentang X"
// lands on SEARCH_THEORY and "tambah catatan" lands on CREATE_NOTE, not
// on SEARCH_NOTE. Nothing here touches the database; entity matching
// against real rows lives in the helpers below (pure functions over rows
// the caller loaded), so a "match" is always a real record — PELY never
// invents an entity.

export type PelyIntent =
  | 'SEARCH_WORK'
  | 'SEARCH_CHARACTER'
  | 'SEARCH_UNIVERSE'
  | 'SEARCH_EVENT'
  | 'SEARCH_NOTE'
  | 'SEARCH_DISCUSSION'
  | 'SEARCH_THEORY'
  | 'SEARCH_FALLBACK'
  | 'GET_PROGRESS'
  | 'GET_RELATIONSHIPS'
  | 'GET_PERSON_DETAIL'
  | 'GET_LIBRARY_STATS'
  | 'FIND_INCOMPLETE_DATA'
  | 'FIND_DUPLICATES'
  | 'CREATE_NOTE'
  | 'UPDATE_PROGRESS'
  | 'UPDATE_WORK_STATUS'
  | 'CREATE_THEORY'
  | 'CREATE_DISCUSSION'
  | 'ADD_TO_COLLECTION'
  | 'HELP'
  | 'UNKNOWN';

/**
 * Combined work filters parsed from one message, e.g.
 * "manhwa harem ongoing yang belum gue baca" →
 * { mediaTypes: ['manhwa'], genres: ['Harem'],
 *   workStatuses: ['reading', 'watching'], notFinished: true }.
 * All fields are optional; a query is treated as a filtered work search
 * when it carries enough of them (see detectIntent).
 */
export interface WorkFilters {
  /** Media types as stored in works.media_type, e.g. 'manhwa'. */
  mediaTypes?: string[];
  /** Negara asal slug (works.origin_country), mis. 'china'. */
  originCountries?: string[];
  /** Genre names as the user wrote them (canonicalised when known). */
  genres?: string[];
  /** Work statuses, e.g. ['reading', 'watching'] for "ongoing". */
  workStatuses?: string[];
  /** Reading-progress statuses, e.g. ['reading'] for "lagi baca". */
  progressStatuses?: string[];
  /** True for "belum selesai / belum dibaca / belum ditonton". */
  notFinished?: boolean;
  /** True for "rekomendasi …" — planned/reading works are suggested. */
  recommendation?: boolean;
}

export interface DetectedIntent {
  intent: PelyIntent;
  /** Message with intent keywords + filler words stripped (search subject). */
  query: string;
  /** First "..." (or '...') quoted phrase, if any — the user's explicit subject. */
  quoted: string | null;
  /** Combined work filters, only when the message parses as one. */
  filters?: WorkFilters;
  /** Title words left after filter words were consumed ('' = none). */
  titleQuery?: string;
}

export interface NamedRow {
  id: string;
  name: string;
}

const FILLER_WORDS = new Set([
  'tolong',
  'dong',
  'ya',
  'kak',
  'pely',
  'hai',
  'halo',
  'yang',
  'tentang',
  'buat',
  'untuk',
  'dari',
  'di',
  'ke',
  'dan',
  'atau',
  'apa',
  'aja',
  'saja',
  'sih',
  'nih',
  'tuh',
  'gue',
  'gua',
  'aku',
  'saya',
  'ku',
  'kamu',
  'cari',
  'carikan',
  'tampilin',
  'tampilkan',
  'tunjukin',
  'tunjukkan',
  'ada',
  'judul',
  'karya',
  'buku',
  'komik',
  'novel',
  // v1.8.1: 'manga' dulu hilang dari stopwords — "ada manga apa aja"
  // mencari judul berisi kata manga, bukan filter tipe Manga.
  'manga',
  'manhwa',
  'manhua',
  'webtoon',
  'drama',
  'dracin',
  'drakor',
  'anime',
  'film',
  'karakter',
  'tokoh',
  'teori',
  'diskusi',
  'catatan',
  'note',
  'event',
  'universe',
  'semesta',
  'dunia',
  'kejadian',
  'peristiwa',
  'timeline',
  'kronologi',
  'siapa',
  'berapa',
  'banyak',
  'koleksi',
  'library',
  'tambah',
  'tambahin',
  'masukin',
  'masukkan',
  'bikin',
  'tulis',
  'baru',
  'list',
  'semua',
  'lagi',
  'udah',
  'sudah',
  'belum',
  'tanpa',
  // Kata hubungan — intent-nya sendiri, bukan nama entity.
  'istri',
  'suami',
  'pacar',
  'pasangan',
  'menikah',
  'nikah',
  'kekasih',
  'jodoh',
  'selir',
  'tunangan',
  'mantan',
  'naksir',
  'tanggal',
  'lahir',
  'umur',
  'bio',
  'biografi',
]);

// Each rule is tried in order; the first match wins. Patterns run against
// the normalized (lowercased, punctuation-free, slang-expanded) message.
// EARLY_RULES run before the combined-filter check, so a mutation or a
// specific check ("tandai X selesai", "karya tanpa cover") is never
// mistaken for a filtered work search. LATE_RULES run after it, so a
// message carrying media type + genre + status ("manhwa fantasi ongoing
// yang belum selesai") lands on the filtered search instead of the plain
// GET_PROGRESS / SEARCH_WORK catch-alls.
const EARLY_RULES: { intent: PelyIntent; patterns: RegExp[] }[] = [
  {
    intent: 'HELP',
    patterns: [
      /\bbantu\b/,
      /\bhelp\b/,
      /bisa apa/,
      /apa (aja|saja) yang bisa/,
      /apa yang bisa kamu/,
      /\bperintah\b/,
      /cara pakai/,
      /cara pake/,
      /gimana cara/,
      /bagaimana cara/,
    ],
  },
  {
    // Hubungan romantis karakter — dicek lebih dulu supaya "istri Grid
    // berapa" tidak jatuh ke GET_LIBRARY_STATS ("berapa") atau ke
    // pencarian karya ("istri" bukan kata kunci karya).
    intent: 'GET_RELATIONSHIPS',
    patterns: [
      /\bistri\b/,
      /\bsuami\b/,
      /\bpacar\b/,
      /\bpasangan\b/,
      /\bmenikah\b/,
      /\bnikah\b/,
      /\bkekasih\b/,
      /\bjodoh\b/,
      /\bselir\b/,
      /\btunangan\b/,
      /\bmantan\b/,
      /\bnaksir\b/,
    ],
  },
  {
    // Bio / tanggal lahir aktor & karakter (v1.7.8) — dicek setelah
    // relationship supaya "istri Grid berapa" tetap relationship.
    intent: 'GET_PERSON_DETAIL',
    patterns: [
      /tanggal lahir/,
      /tempat lahir/,
      /lahir kapan/,
      /kapan lahir/,
      /umur.*berapa/,
      /berapa umur/,
      /\bbiografi\b/,
      /\bbio\b/,
    ],
  },
  {
    intent: 'FIND_DUPLICATES',
    patterns: [
      /\bduplikat\b/,
      /\bdobel\b/,
      /\bganda\b/,
      /\brangkap\b/,
      /ada yang sama/,
      /sama persis/,
    ],
  },
  {
    intent: 'FIND_INCOMPLETE_DATA',
    patterns: [
      /tanpa cover/,
      /tidak ada cover/,
      /tanpa deskripsi/,
      /tidak ada deskripsi/,
      /belum lengkap/,
      /data kosong/,
      /data yang kurang/,
      /yang belum ada/,
      /tanpa rating/,
      /tanpa gambar/,
      /tidak ada gambar/,
      /belum diisi/,
      /periksa (library|koleksi|pustaka)/,
      /cek (library|koleksi|pustaka)/,
      /kesehatan (library|data)/,
      /ada yang kurang/,
      /library.*(kurang|lengkap|berantakan)/,
      /teori.*belum (terjawab|terpecahkan|tuntas)/,
      /belum terjawab/,
      /belum terpecahkan/,
      /teori.*(unresolved|terbuka)/,
    ],
  },
  {
    intent: 'CREATE_NOTE',
    patterns: [
      /tambah catatan/,
      /tambahin catatan/,
      /buat catatan/,
      /bikin catatan/,
      /catatan baru/,
      /tulis catatan/,
    ],
  },
  {
    intent: 'UPDATE_PROGRESS',
    patterns: [
      /update progress/,
      /ubah progress/,
      /update chapter/,
      /update episode/,
      /lanjut chapter/,
      /lanjut episode/,
      /sampai chapter \d+/,
      /sampai episode \d+/,
      /chapter \d+/,
      /episode \d+/,
      /volume \d+/,
      /season \d+/,
    ],
  },
  {
    intent: 'UPDATE_WORK_STATUS',
    patterns: [
      /ubah status/,
      /ganti status/,
      /tandai selesai/,
      /tandai tamat/,
      /tandai (selesai|tamat|drop|pause)/,
      /selesai baca/,
      /selesai nonton/,
      /status.*(jadi|ke) (selesai|tamat|reading|completed|planned|paused|dropped)/,
    ],
  },
  {
    intent: 'CREATE_THEORY',
    patterns: [
      /tambah teori/,
      /tambahin teori/,
      /buat teori/,
      /bikin teori/,
      /teori baru/,
      /punya teori/,
    ],
  },
  {
    intent: 'CREATE_DISCUSSION',
    patterns: [
      /tambah diskusi/,
      /tambahin diskusi/,
      /buat diskusi/,
      /bikin diskusi/,
      /diskusi baru/,
      /mulai diskusi/,
    ],
  },
  {
    intent: 'ADD_TO_COLLECTION',
    patterns: [
      /tambah ke koleksi/,
      /tambahin ke koleksi/,
      /masukin koleksi/,
      /masukkan koleksi/,
      /tambah .*ke koleksi/,
      /ke koleksi/,
    ],
  },
];

const LATE_RULES: { intent: PelyIntent; patterns: RegExp[] }[] = [
  {
    intent: 'GET_PROGRESS',
    patterns: [
      /lagi baca/,
      /lagi (nonton|tonton)/,
      /sedang baca/,
      /sedang (nonton|tonton)/,
      /udah sampai/,
      /sudah sampai/,
      /chapter berapa/,
      /episode berapa/,
      /\bprogress\b/,
      /status baca/,
      /lagi .*apa/,
      /udah baca/,
      /udah (nonton|tonton)/,
      /lagi\b.*\bbaca\b/,
      /lagi\b.*\b(nonton|tonton)\b/,
      /apa yang lagi/,
      /sudah\b.*\b(nonton|tonton|baca)\b/,
      /terakhir (baca|nonton|tonton)/,
      /total (episode|chapter|volume)\b/,
      /sampai (chapter|episode)/,
    ],
  },
  {
    intent: 'GET_LIBRARY_STATS',
    patterns: [
      /\bstatistik\b/,
      /berapa banyak/,
      /berapa judul/,
      /jumlah (karya|novel|karakter|koleksi|teori|catatan|diskusi|universe|event)/,
      /\btotal\b/,
      /ringkasan library/,
      /seberapa banyak/,
      /ada berapa/,
    ],
  },
  {
    intent: 'SEARCH_THEORY',
    patterns: [/\bteori\b/],
  },
  {
    intent: 'SEARCH_DISCUSSION',
    patterns: [/\bdiskusi\b/],
  },
  {
    intent: 'SEARCH_NOTE',
    patterns: [/\bcatatan\b/, /\bnote\b/],
  },
  {
    intent: 'SEARCH_EVENT',
    patterns: [/\bevent\b/, /\bkejadian\b/, /\bperistiwa\b/, /\btimeline\b/, /\bkronologi\b/],
  },
  {
    intent: 'SEARCH_UNIVERSE',
    patterns: [/\buniverse\b/, /\bsemesta\b/],
  },
  {
    intent: 'SEARCH_CHARACTER',
    patterns: [/\bkarakter\b/, /\btokoh\b/, /\bsiapa\b/],
  },
  {
    intent: 'SEARCH_WORK',
    patterns: [
      /\bcari\b/,
      /\bcarikan\b/,
      /\btampilin\b/,
      /\btampilkan\b/,
      /\btunjukin\b/,
      /\btunjukkan\b/,
      /\bjudul\b/,
      /\bkarya\b/,
      /\bbuku\b/,
      /\bkomik\b/,
      /\bnovel\b/,
      /\bmanga\b/,
      /\bmanhwa\b/,
      /\bmanhua\b/,
      /\bwebtoon\b/,
      /\bdrama\b/,
      /\bdracin\b/,
      /\bdrakor\b/,
      /\banime\b/,
      /\bfilm\b/,
      /\bada\b/,
    ],
  },
];

// ---------------------------------------------------------------------------
// Normalisation — lowercase, punctuation/spacing cleanup, slang dictionary.
// ---------------------------------------------------------------------------
// Slang/typo Indonesian, applied word-by-word BEFORE intent matching, so
// "mahwa harem ongoing yang blum gua baca" is read as
// "manhwa harem ongoing yang belum aku baca". Whole words only, so a
// title like "Dr. Stone" is never rewritten ("dr" is deliberately NOT
// in this map). Keep this list to common chat shorthand; adding a word
// here affects every matcher downstream, names included.

export const SLANG_MAP: Record<string, string> = {
  // Media / genre typos.
  mahwa: 'manhwa',
  manwha: 'manhwa',
  manhwaa: 'manhwa',
  manhuaa: 'manhua',
  mangaa: 'manga',
  webton: 'webtoon',
  webtoons: 'webtoon',
  anmie: 'anime',
  // Negation / completion.
  blum: 'belum',
  blom: 'belum',
  blm: 'belum',
  udh: 'sudah',
  dah: 'sudah',
  udah: 'sudah',
  gk: 'tidak',
  ga: 'tidak',
  nggak: 'tidak',
  ngga: 'tidak',
  // Pronouns / people.
  gue: 'aku',
  gua: 'aku',
  gw: 'aku',
  lo: 'kamu',
  lu: 'kamu',
  tmn: 'teman',
  // Connectors / fillers.
  lg: 'lagi',
  yg: 'yang',
  dgn: 'dengan',
  jg: 'juga',
  trs: 'terus',
  klo: 'kalau',
  kalo: 'kalau',
  knp: 'kenapa',
  gmn: 'gimana',
  dmn: 'di mana',
  ttg: 'tentang',
  utk: 'untuk',
  bgt: 'banget',
  skrg: 'sekarang',
  kmrn: 'kemarin',
  bsk: 'besok',
  aj: 'saja',
  // Reading / watching shorthand.
  bca: 'baca',
  ntn: 'nonton',
  eps: 'episode',
  ep: 'episode',
  ch: 'chapter',
  chap: 'chapter',
  vol: 'volume',
};

export function normalizeText(text: string): string {
  const cleaned = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned === '') return '';
  return cleaned
    .split(' ')
    .map((word) => SLANG_MAP[word] ?? word)
    .join(' ');
}

// ---------------------------------------------------------------------------
// Fuzzy matching — small Levenshtein so typos still find the real entity.
// ---------------------------------------------------------------------------
// Threshold scales with word length (a 1-letter typo is fine in a long
// word, fatal in a 3-letter one). Only used for entity extraction, never
// to invent a new name: a fuzzy hit still returns a real DB row.

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const curr = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min((curr[j - 1] ?? 0) + 1, (prev[j] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
    }
    prev = curr;
  }
  return prev[b.length] ?? 0;
}

/** True when two words are equal, one contains the other, or close by edit distance. */
export function fuzzyWordMatch(a: string, b: string): boolean {
  if (a === b) return true;
  if (a.includes(b) || b.includes(a)) return true;
  const longest = Math.max(a.length, b.length);
  if (longest < 4) return false;
  const threshold = Math.max(1, Math.floor(longest / 4));
  return levenshtein(a, b) <= threshold;
}

export function extractQuoted(text: string): string | null {
  const match = text.match(/["“”']([^"“”']+)["“”']/);
  if (match === null) return null;
  const quoted = match[1]?.trim();
  return quoted !== undefined && quoted !== '' ? quoted : null;
}

function stripFiller(normalized: string): string {
  return normalized
    .split(' ')
    .filter((word) => word !== '' && !FILLER_WORDS.has(word))
    .join(' ');
}

// ---------------------------------------------------------------------------
// Combined work filters — media type + genre + status + progress in one query.
// ---------------------------------------------------------------------------

/** Media-type words the user can write, mapped to works.media_type values. */
const MEDIA_TYPE_WORDS: Record<string, string> = {
  novel: 'novel',
  'light novel': 'light_novel',
  manga: 'manga',
  manhwa: 'manhwa',
  manhua: 'manhua',
  webtoon: 'webtoon',
  anime: 'anime',
  drama: 'drama',
  film: 'movie',
  movie: 'movie',
  series: 'series',
  game: 'game',
};

/** Genre words (Indonesian/English) mapped to canonical genre names. */
const GENRE_WORDS: Record<string, string> = {
  fantasi: 'Fantasy',
  fantasy: 'Fantasy',
  harem: 'Harem',
  romance: 'Romance',
  romansa: 'Romance',
  aksi: 'Action',
  action: 'Action',
  game: 'Game',
  academy: 'Academy',
  akademi: 'Academy',
  reinkarnasi: 'Reincarnation',
  reincarnation: 'Reincarnation',
  petualangan: 'Adventure',
  adventure: 'Adventure',
  komedi: 'Comedy',
  comedy: 'Comedy',
  horor: 'Horror',
  horror: 'Horror',
  misteri: 'Mystery',
  mystery: 'Mystery',
  thriller: 'Thriller',
  'sci fi': 'Sci-Fi',
  'fiksi ilmiah': 'Sci-Fi',
  sejarah: 'Historical',
  historical: 'Historical',
  isekai: 'Isekai',
  supernatural: 'Supernatural',
  militer: 'Military',
  psikologis: 'Psychological',
  olahraga: 'Sports',
  musik: 'Music',
};

/** Words that mean the user is asking about something else, not works. */
const NON_WORK_WORDS =
  /\b(teori|diskusi|catatan|note|karakter|tokoh|universe|semesta|event|kejadian|peristiwa|timeline|kronologi)\b/;

function capitalize(word: string): string {
  return word === '' ? word : word[0]?.toUpperCase() + word.slice(1);
}

function removePhrase(text: string, phrase: string, consumed: string[]): string {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const next = text.replace(new RegExp(`\\b${escaped}\\b`, 'g'), ' ');
  // Return the input untouched when nothing was removed: callers compare
  // before/after to tell whether the phrase was present, so an unconditional
  // trim/collapse here would fake a match on the first call.
  if (next === text) return text;
  consumed.push(phrase);
  return next.replace(/\s+/g, ' ').trim();
}

export function parseWorkFilters(normalized: string): {
  filters: WorkFilters;
  /** Filter words found, in the order they were consumed. */
  consumed: string[];
  /** How many independent filter signals the message carries. */
  signals: number;
} {
  const filters: WorkFilters = {};
  let rest = ` ${normalized} `;
  const consumed: string[] = [];
  let signals = 0;

  const take = (phrase: string): boolean => {
    const before = rest;
    rest = removePhrase(rest, phrase, consumed);
    return rest !== before;
  };

  // Media type ("manhwa", "light novel", "drama", …).
  for (const [word, value] of Object.entries(MEDIA_TYPE_WORDS)) {
    if (take(word)) {
      filters.mediaTypes = [...(filters.mediaTypes ?? []), value];
      signals += 1;
    }
  }

  // Negara asal drama/series (v1.8.1): dracin=drama China,
  // drakor=drama Korea Selatan, "drama china/korea/jepang/indo/...".
  // Kata negara hanya dikonsumsi dalam konteks drama/series/dracin/
  // drakor supaya judul yang mengandung nama negara tidak rusak.
  const COUNTRY_WORDS: Record<string, string> = {
    china: 'china',
    cina: 'china',
    tiongkok: 'china',
    'korea selatan': 'south_korea',
    korea: 'south_korea',
    jepang: 'japan',
    indonesia: 'indonesia',
    indo: 'indonesia',
    thailand: 'thailand',
    taiwan: 'taiwan',
    'hong kong': 'hong_kong',
    amerika: 'united_states',
    inggris: 'united_kingdom',
    india: 'india',
    filipina: 'philippines',
    vietnam: 'vietnam',
    malaysia: 'malaysia',
  };
  const addCountry = (slug: string) => {
    filters.originCountries = [...new Set([...(filters.originCountries ?? []), slug])];
  };
  if (take('dracin')) {
    filters.mediaTypes = [...new Set([...(filters.mediaTypes ?? []), 'drama'])];
    addCountry('china');
    signals += 2;
  }
  if (take('drakor')) {
    filters.mediaTypes = [...new Set([...(filters.mediaTypes ?? []), 'drama'])];
    addCountry('south_korea');
    signals += 2;
  }
  const wantsDramaCountry =
    (filters.mediaTypes ?? []).some((m) => m === 'drama' || m === 'series') ||
    (filters.originCountries?.length ?? 0) > 0;
  if (wantsDramaCountry) {
    for (const [word, slug] of Object.entries(COUNTRY_WORDS)) {
      if (take(word)) {
        addCountry(slug);
        signals += 1;
      }
    }
  }

  // Genre — explicit "genre X" first (any word counts, even one not in
  // the alias map; the service matches it against real genre names), then
  // known genre words standing alone. Only a phrase that is itself a
  // known genre may span two words ("sci fi"); otherwise just the first
  // word after "genre" is taken, so "genre harem ongoing" yields genre
  // Harem and leaves "ongoing" for the status parser.
  const genreMatch = rest.match(/\bgenre\s+([a-z]+(?:\s+[a-z]+)?)/);
  if (genreMatch !== null && genreMatch[1] !== undefined) {
    const twoWords = genreMatch[1].trim();
    const firstWord = twoWords.split(' ')[0] ?? '';
    const raw = GENRE_WORDS[twoWords] !== undefined ? twoWords : firstWord;
    const name = GENRE_WORDS[raw] ?? capitalize(raw);
    if (take(`genre ${raw}`)) {
      filters.genres = [...(filters.genres ?? []), name];
      signals += 1;
    }
  }
  for (const [word, name] of Object.entries(GENRE_WORDS)) {
    if (word === 'drama') continue; // bare "drama" is a media type, not a genre
    if (take(word)) {
      filters.genres = [...(filters.genres ?? []), name];
      signals += 1;
    }
  }

  // Work status: ongoing / completed / planned.
  if (/\bongoing\b/.test(rest) || /\bmasih (jalan|berjalan|lanjut|berlanjut)\b/.test(rest)) {
    if (take('ongoing')) {
      // fall through to the "masih …" phrase below
    }
    take('masih jalan');
    take('masih berjalan');
    take('masih lanjut');
    take('masih berlanjut');
    filters.workStatuses = ['reading', 'watching'];
    signals += 1;
  }
  if (/\bbelum tamat\b/.test(rest)) {
    take('belum tamat');
    filters.workStatuses = ['reading', 'watching'];
    filters.notFinished = true;
    signals += 1;
  }
  if (/\bsudah tamat\b/.test(rest) || /\btamat\b/.test(rest)) {
    take('sudah tamat');
    take('tamat');
    filters.workStatuses = ['completed'];
    signals += 1;
  } else if (/\bsudah selesai\b/.test(rest)) {
    take('sudah selesai');
    filters.workStatuses = ['completed'];
    signals += 1;
  }
  if (/\bplanned\b/.test(rest) || /\bwatchlist\b/.test(rest) || /\bbelum mulai\b/.test(rest)) {
    take('planned');
    take('watchlist');
    take('belum mulai');
    filters.workStatuses = ['planned'];
    signals += 1;
  }

  // Progress: currently reading/watching, or not finished yet.
  // (Slang turns "lagi gue baca" into "lagi aku baca", so the words are
  // not adjacent — consume the single words as well as the phrases.)
  if (
    /\blagi baca\b/.test(rest) ||
    /\bsedang baca\b/.test(rest) ||
    /\breading\b/.test(rest) ||
    /\blagi\b.*\bbaca\b/.test(rest)
  ) {
    take('lagi baca');
    take('sedang baca');
    take('reading');
    take('lagi');
    take('baca');
    take('sedang');
    filters.progressStatuses = [...(filters.progressStatuses ?? []), 'reading'];
    signals += 1;
  }
  if (
    /\blagi (nonton|tonton)\b/.test(rest) ||
    /\bsedang (nonton|tonton)\b/.test(rest) ||
    /\bwatching\b/.test(rest) ||
    /\blagi\b.*\b(nonton|tonton)\b/.test(rest)
  ) {
    take('lagi nonton');
    take('lagi tonton');
    take('sedang nonton');
    take('sedang tonton');
    take('watching');
    take('lagi');
    take('nonton');
    take('tonton');
    take('sedang');
    filters.progressStatuses = [...(filters.progressStatuses ?? []), 'watching'];
    signals += 1;
  }
  if (
    /\bbelum selesai\b/.test(rest) ||
    /\bbelum (baca|nonton|tonton|dibaca|ditonton)\b/.test(rest) ||
    /\bbelum\b.*\b(baca|nonton|tonton)\b/.test(rest)
  ) {
    take('belum selesai');
    take('belum baca');
    take('belum nonton');
    take('belum tonton');
    take('belum dibaca');
    take('belum ditonton');
    take('belum');
    take('baca');
    take('nonton');
    take('tonton');
    take('dibaca');
    take('ditonton');
    take('selesai');
    filters.notFinished = true;
    signals += 1;
  }
  if (/\bselesai (baca|nonton|tonton|dibaca|ditonton)\b/.test(rest)) {
    take('selesai baca');
    take('selesai nonton');
    take('selesai tonton');
    take('selesai dibaca');
    take('selesai ditonton');
    filters.progressStatuses = ['completed'];
    signals += 1;
  }

  // Recommendation: planned/reading works are suggested when nothing
  // more specific was said about progress.
  if (/\brekomend/.test(rest) || /\bminta saran\b/.test(rest)) {
    take('rekomendasi');
    take('rekomendasiin');
    take('minta saran');
    filters.recommendation = true;
    signals += 1;
  }

  return { filters, consumed, signals };
}

export function detectIntent(rawMessage: string): DetectedIntent {
  const normalized = normalizeText(rawMessage);
  const quoted = extractQuoted(rawMessage);
  const base = { query: stripFiller(normalized), quoted };

  for (const rule of EARLY_RULES) {
    if (rule.patterns.some((pattern) => pattern.test(normalized))) {
      return { intent: rule.intent, ...base };
    }
  }

  // Combined-filter work search, e.g. "manhwa harem ongoing yang belum
  // gue baca". Needs at least two independent signals (or a genre /
  // recommendation / not-finished signal on its own) so a plain title
  // search ("cari novel Overgeared") and a plain progress question
  // ("lagi baca apa") keep their old intents. Skipped when the message
  // is clearly about theories, notes, characters, … instead of works.
  if (!NON_WORK_WORDS.test(normalized)) {
    const { filters, consumed, signals } = parseWorkFilters(normalized);
    const hasStandaloneSignal =
      (filters.genres?.length ?? 0) > 0 ||
      filters.recommendation === true ||
      filters.notFinished === true ||
      (filters.workStatuses?.length ?? 0) > 0;
    let titleRest = normalized;
    for (const phrase of consumed) {
      titleRest = removePhrase(titleRest, phrase, []);
    }
    const titleQuery = stripFiller(titleRest);
    // v1.8.1: satu sinyal tipe media saja cukup bila tidak ada sisa
    // judul — "ada manga apa aja" / "ada manhwa apa aja" / "manhua
    // apa aja" harus beda hasil (filter tipe), bukan daftar semua
    // karya atau cari judul. "cari novel Overgeared" tetap pencarian
    // judul karena sisa judulnya tidak kosong.
    const mediaOnlySignal =
      (filters.mediaTypes?.length ?? 0) > 0 && titleQuery === '' && quoted === null;
    if (signals >= 2 || hasStandaloneSignal || mediaOnlySignal) {
      return {
        intent: 'SEARCH_WORK',
        ...base,
        filters,
        titleQuery: quoted ?? titleQuery,
      };
    }
  }

  for (const rule of LATE_RULES) {
    if (rule.patterns.some((pattern) => pattern.test(normalized))) {
      return { intent: rule.intent, ...base };
    }
  }
  return { intent: 'UNKNOWN', ...base };
}

// ---------------------------------------------------------------------------
// Entity matching (pure — the caller loads the rows, we only compare text)
// ---------------------------------------------------------------------------

function wordsOf(normalized: string): string[] {
  return normalized.split(' ').filter((w) => w !== '');
}

/**
 * Rows whose name the user mentioned in free text. A row matches when the
 * full normalized name appears in the text, when a run of 2+ consecutive
 * name words appears ("legendary hero" → "The Legendary Hero is an
 * Academy Honors Student"), or when a distinctive name word (5+ letters,
 * or the whole name when it is a single word, e.g. "Grid", "Yura") appears
 * as a whole word. Longest name first, so "Luna Rubinance" outranks a
 * shorter accidental match.
 */
export function findMentioned(rows: NamedRow[], text: string): NamedRow[] {
  const normText = ` ${normalizeText(text)} `;
  const scored: { row: NamedRow; score: number }[] = [];
  for (const row of rows) {
    const normName = normalizeText(row.name);
    const nameWords = wordsOf(normName);
    if (nameWords.length === 0) continue;
    let score = 0;
    if (normText.includes(` ${normName} `)) {
      score = normName.length + 100;
    } else {
      // Longest contiguous run of name words present in the text.
      let bestRun = 0;
      for (let start = 0; start < nameWords.length; start++) {
        for (let end = start + 2; end <= nameWords.length; end++) {
          const run = nameWords.slice(start, end).join(' ');
          if (normText.includes(` ${run} `)) bestRun = Math.max(bestRun, run.length);
        }
      }
      if (bestRun > 0) {
        score = bestRun + 50;
      } else {
        const distinctive = nameWords.filter(
          (w, i) => w.length >= 5 || nameWords.length === 1 || (i === 0 && w.length >= 3),
        );
        const hit = distinctive.find((w) => normText.includes(` ${w} `));
        if (hit !== undefined) {
          score = hit.length;
        } else {
          // Fuzzy fallback: a typo'd distinctive word ("overgared") still
          // finds the row, at a lower score than an exact mention.
          const textWords = wordsOf(normText).filter((tw) => !FILLER_WORDS.has(tw));
          const fuzzyHit = distinctive.find((w) => textWords.some((tw) => fuzzyWordMatch(tw, w)));
          if (fuzzyHit !== undefined) score = Math.max(1, fuzzyHit.length - 2);
        }
      }
    }
    if (score > 0) scored.push({ row, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.row);
}

/**
 * Rows whose name contains the (already stripped) search query, or whose
 * name words all appear in the query. Each query word may match a name
 * word exactly, as a substring, or fuzzily (typo-tolerant). Used for
 * SEARCH_* intents.
 */
export function searchByName(rows: NamedRow[], query: string): NamedRow[] {
  const normQuery = normalizeText(query);
  if (normQuery === '') return [...rows];
  const queryWords = wordsOf(normQuery);
  return rows.filter((row) => {
    const normName = normalizeText(row.name);
    if (normName.includes(normQuery)) return true;
    const nameWords = wordsOf(normName);
    return queryWords.every((qw) => nameWords.some((nw) => fuzzyWordMatch(qw, nw)));
  });
}

/** Rows whose name OR body text contains the query (notes/theories/events). */
export function searchByNameOrBody(
  rows: (NamedRow & { body?: string })[],
  query: string,
): (NamedRow & { body?: string })[] {
  const normQuery = normalizeText(query);
  if (normQuery === '') return [...rows];
  return rows.filter((row) => {
    const haystack = `${normalizeText(row.name)} ${normalizeText(row.body ?? '')}`;
    return haystack.includes(normQuery);
  });
}
