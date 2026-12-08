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
  | 'GET_PROGRESS'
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

export interface DetectedIntent {
  intent: PelyIntent;
  /** Message with intent keywords + filler words stripped (search subject). */
  query: string;
  /** First "..." (or '...') quoted phrase, if any — the user's explicit subject. */
  quoted: string | null;
}

export interface NamedRow {
  id: string;
  name: string;
}

const FILLER_WORDS = new Set([
  'tolong', 'dong', 'ya', 'kak', 'pely', 'hai', 'halo', 'yang', 'tentang',
  'buat', 'untuk', 'dari', 'di', 'ke', 'dan', 'atau', 'apa', 'aja', 'saja',
  'sih', 'nih', 'tuh', 'gue', 'gua', 'aku', 'saya', 'ku', 'kamu', 'cari',
  'carikan', 'tampilin', 'tampilkan', 'tunjukin', 'tunjukkan', 'ada', 'judul',
  'karya', 'buku', 'komik', 'novel', 'manhwa', 'manhua', 'drama', 'anime',
  'film', 'karakter', 'tokoh', 'teori', 'diskusi', 'catatan', 'note', 'event',
  'universe', 'semesta', 'dunia', 'kejadian', 'peristiwa', 'timeline',
  'kronologi', 'siapa', 'berapa', 'banyak', 'koleksi', 'library', 'tambah',
  'tambahin', 'masukin', 'masukkan', 'bikin', 'tulis', 'baru', 'list', 'semua',
  'lagi', 'udah', 'sudah', 'belum', 'tanpa',
]);

// Each rule is tried in order; the first match wins. Patterns run against
// the normalized (lowercased, punctuation-free) message.
const RULES: { intent: PelyIntent; patterns: RegExp[] }[] = [
  {
    intent: 'HELP',
    patterns: [
      /\bbantu\b/, /\bhelp\b/, /bisa apa/, /apa (aja|saja) yang bisa/,
      /apa yang bisa kamu/, /\bperintah\b/, /cara pakai/, /cara pake/,
      /gimana cara/, /bagaimana cara/,
    ],
  },
  {
    intent: 'FIND_DUPLICATES',
    patterns: [
      /\bduplikat\b/, /\bdobel\b/, /\bganda\b/, /\brangkap\b/,
      /ada yang sama/, /sama persis/,
    ],
  },
  {
    intent: 'FIND_INCOMPLETE_DATA',
    patterns: [
      /tanpa cover/, /tidak ada cover/, /tanpa deskripsi/,
      /tidak ada deskripsi/, /belum lengkap/, /data kosong/,
      /data yang kurang/, /yang belum ada/, /tanpa rating/, /tanpa gambar/,
      /tidak ada gambar/, /belum diisi/,
      /periksa (library|koleksi|pustaka)/, /cek (library|koleksi|pustaka)/,
      /kesehatan (library|data)/, /ada yang kurang/,
      /library.*(kurang|lengkap|berantakan)/,
      /teori.*belum (terjawab|terpecahkan|tuntas)/, /belum terjawab/,
      /belum terpecahkan/, /teori.*(unresolved|terbuka)/,
    ],
  },
  {
    intent: 'CREATE_NOTE',
    patterns: [
      /tambah catatan/, /tambahin catatan/, /buat catatan/,
      /bikin catatan/, /catatan baru/, /tulis catatan/,
    ],
  },
  {
    intent: 'UPDATE_PROGRESS',
    patterns: [
      /update progress/, /ubah progress/, /update chapter/, /update episode/,
      /lanjut chapter/, /lanjut episode/,
      /sampai chapter \d+/, /sampai episode \d+/,
      /chapter \d+/, /episode \d+/, /volume \d+/, /season \d+/,
    ],
  },
  {
    intent: 'UPDATE_WORK_STATUS',
    patterns: [
      /ubah status/, /ganti status/, /tandai selesai/, /tandai tamat/,
      /tandai (selesai|tamat|drop|pause)/, /selesai baca/, /selesai nonton/,
      /status.*(jadi|ke) (selesai|tamat|reading|completed|planned|paused|dropped)/,
    ],
  },
  {
    intent: 'CREATE_THEORY',
    patterns: [
      /tambah teori/, /tambahin teori/, /buat teori/, /bikin teori/,
      /teori baru/, /punya teori/,
    ],
  },
  {
    intent: 'CREATE_DISCUSSION',
    patterns: [
      /tambah diskusi/, /tambahin diskusi/, /buat diskusi/,
      /bikin diskusi/, /diskusi baru/, /mulai diskusi/,
    ],
  },
  {
    intent: 'ADD_TO_COLLECTION',
    patterns: [
      /tambah ke koleksi/, /tambahin ke koleksi/, /masukin koleksi/,
      /masukkan koleksi/, /tambah .*ke koleksi/, /ke koleksi/,
    ],
  },
  {
    intent: 'GET_PROGRESS',
    patterns: [
      /lagi baca/, /lagi nonton/, /sedang baca/, /sedang nonton/,
      /udah sampai/, /sudah sampai/, /chapter berapa/, /episode berapa/,
      /\bprogress\b/, /status baca/, /lagi .*apa/, /udah baca/, /udah nonton/,
      /lagi\b.*\bbaca\b/, /lagi\b.*\bnonton\b/, /apa yang lagi/,
      /sudah\b.*\b(nonton|baca)\b/, /terakhir (baca|nonton)/,
      /total (episode|chapter|volume)\b/, /sampai (chapter|episode)/,
    ],
  },
  {
    intent: 'GET_LIBRARY_STATS',
    patterns: [
      /\bstatistik\b/, /berapa banyak/, /berapa judul/, /jumlah (karya|novel|karakter|koleksi|teori|catatan|diskusi|universe|event)/,
      /\btotal\b/, /ringkasan library/, /seberapa banyak/, /ada berapa/,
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
    patterns: [
      /\bevent\b/, /\bkejadian\b/, /\bperistiwa\b/, /\btimeline\b/,
      /\bkronologi\b/,
    ],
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
      /\bcari\b/, /\bcarikan\b/, /\btampilin\b/, /\btampilkan\b/,
      /\btunjukin\b/, /\btunjukkan\b/, /\bjudul\b/, /\bkarya\b/,
      /\bbuku\b/, /\bkomik\b/, /\bnovel\b/, /\bmanhwa\b/, /\bmanhua\b/,
      /\bdrama\b/, /\banime\b/, /\bfilm\b/, /\bada\b/,
    ],
  },
];

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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

export function detectIntent(rawMessage: string): DetectedIntent {
  const normalized = normalizeText(rawMessage);
  const quoted = extractQuoted(rawMessage);
  for (const rule of RULES) {
    if (rule.patterns.some((pattern) => pattern.test(normalized))) {
      return { intent: rule.intent, query: stripFiller(normalized), quoted };
    }
  }
  return { intent: 'UNKNOWN', query: stripFiller(normalized), quoted };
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
          (w, i) =>
            w.length >= 5 || nameWords.length === 1 || (i === 0 && w.length >= 4),
        );
        const hit = distinctive.find((w) => normText.includes(` ${w} `));
        if (hit !== undefined) score = hit.length;
      }
    }
    if (score > 0) scored.push({ row, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.row);
}

/**
 * Rows whose name contains the (already stripped) search query, or whose
 * name words all appear in the query. Used for SEARCH_* intents.
 */
export function searchByName(rows: NamedRow[], query: string): NamedRow[] {
  const normQuery = normalizeText(query);
  if (normQuery === '') return [...rows];
  const queryWords = wordsOf(normQuery);
  return rows.filter((row) => {
    const normName = normalizeText(row.name);
    if (normName.includes(normQuery)) return true;
    return queryWords.every((w) => normName.includes(w));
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
