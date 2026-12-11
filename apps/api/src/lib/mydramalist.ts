import { matchWork } from './resolve.js';

// ---------------------------------------------------------------------------
// MyDramaList — sumber UTAMA data pemeran / cast drama (v1.7.0)
// ---------------------------------------------------------------------------
// MDL tidak punya API resmi dan tidak butuh key/login: semua data
// diambil dari HTML publik (server-rendered). Dipakai routes/cast.ts:
//   1. cari drama lewat halaman search,
//      GET https://mydramalist.com/search?q=<judul>
//   2. ambil daftar pemeran dari halaman cast khusus,
//      GET https://mydramalist.com/{id}-{slug}/cast
//   3. per orang terpilih: halaman orang
//      GET https://mydramalist.com/people/{id}-{slug}
//      (foto profil + filmografi).
//
// Pola URL terverifikasi dari halaman MDL asli 10 Des 2026:
// - drama:  mydramalist.com/760711-solar-rain-today (Sunshine),
//           /722171-first-frost, /767383-zhui-luo, /760407-ye-gou-gu-tou,
//           /754413-hou-hui-you-qi, /68429-the-lighter-and-the-princess-gown,
//           /49241-falling-into-your-smile, /767813-chi-fan-pao-bu-he-lian-ai
// - orang:  mydramalist.com/people/20399-yang-chao-yue
// - search: mydramalist.com/search?q=<judul>
// - cast:   mydramalist.com/{id}-{slug}/cast ("Full Cast & Crew")
// URL numerik saja (mydramalist.com/760711) mengembalikan HTTP 500,
// jadi slug WAJIB ada — externalId MDL selalu segmen "{id}-{slug}".
//
// Foto: semua gambar MDL ada di i.mydramalist.com (terverifikasi dari
// halaman asli). Foto profil di halaman orang (og:image, mis.
// zvvgBO_5c.jpg); di halaman cast, tiap pemeran punya thumbnail
// (…_5s.jpg, kode gambar sama). Preview BOLEH menampilkan URL MDL
// langsung, tapi yang TERSIMPAN harus file lokal (storage/portraits/)
// — download dilakukan routes/cast.ts saat confirm, bukan di sini.
//
// Cloudflare: MDL diblokir dari VM (HTTP 403, terverifikasi 10 Des
// 2026); dari IP residensial (homelab) kemungkinan lolos seperti
// Komiku dulu — TIDAK DIJAMIN. Semua fetch di sini gagal graceful
// (MdlError, bukan crash): caller (routes/cast.ts) mencatatnya dan
// mencoba TMDB sebagai cadangan kalau key-nya ada.
// Parser defensif: HTML MDL bisa berubah; kalau pola yang dicari
// tidak ketemu, kembalikan error yang jelas (bukan data karangan).
// Tidak ada yang ditebak — judul yang tidak cocok dengan hasil
// pencarian berarti "tidak ketemu".

export const MDL_TIMEOUT_MS = 15_000;
const MDL_BASE = 'https://mydramalist.com';

const MDL_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

export const MDL_CLOUDFLARE_MARKERS = ['Attention Required', 'cf-challenge', 'Just a moment'];

export class MdlError extends Error {
  readonly code: 'BLOCKED' | 'NOT_FOUND' | 'PARSE_ERROR' | 'UPSTREAM_ERROR';

  constructor(code: 'BLOCKED' | 'NOT_FOUND' | 'PARSE_ERROR' | 'UPSTREAM_ERROR', message: string) {
    super(message);
    this.name = 'MdlError';
    this.code = code;
  }
}

type FetchImpl = typeof globalThis.fetch;

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

function metaContent(html: string, property: string): string | undefined {
  const re = new RegExp(`<meta\\s+property="${property}"\\s+content="([^"]+)"`, 'i');
  const match = re.exec(html);
  if (match?.[1] === undefined) return undefined;
  const value = decodeHtmlEntities(match[1]).trim();
  return value === '' ? undefined : value;
}

async function fetchMdlHtml(url: string, fetchImpl: FetchImpl): Promise<string> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      signal: AbortSignal.timeout(MDL_TIMEOUT_MS),
      headers: { Accept: 'text/html', 'User-Agent': MDL_USER_AGENT },
    });
  } catch (err) {
    const timedOut =
      typeof err === 'object' && err !== null && 'name' in err && err.name === 'TimeoutError';
    throw new MdlError(
      'UPSTREAM_ERROR',
      timedOut
        ? `request to ${url} timed out after ${MDL_TIMEOUT_MS / 1000}s`
        : `request to ${url} failed: ${err instanceof Error ? err.message : 'unknown error'}`,
    );
  }
  if (res.status === 404) {
    throw new MdlError('NOT_FOUND', `MyDramaList page not found: ${url}`);
  }
  if (!res.ok) {
    throw new MdlError(
      'BLOCKED',
      `MyDramaList refused access from this server (HTTP ${res.status}) — ` +
        'likely a Cloudflare block; try again later or from another network',
    );
  }
  let html: string;
  try {
    html = await res.text();
  } catch {
    throw new MdlError('UPSTREAM_ERROR', `request to ${url} returned unreadable data`);
  }
  if (MDL_CLOUDFLARE_MARKERS.some((marker) => html.includes(marker))) {
    throw new MdlError(
      'BLOCKED',
      'MyDramaList refused access from this server (Cloudflare challenge) — ' +
        'try again later or from another network',
    );
  }
  return html;
}

export function mdlDramaUrl(externalId: string): string {
  return `${MDL_BASE}/${externalId}`;
}

export function mdlPersonUrl(mdlPersonId: number, slug?: string): string {
  return `${MDL_BASE}/people/${mdlPersonId}${slug !== undefined && slug !== '' ? `-${slug}` : ''}`;
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export interface MdlSearchCandidate {
  mdlId: number;
  slug: string;
  title: string;
  url: string;
}

// Anchor judul di halaman search: href="/{id}-{slug}" TANPA subpath.
// Pola ini otomatis mengecualikan /people/..., /profile/..., /list/...,
// /search?... dan subpath judul (/cast, /episodes, /statistics, ...).
// Satu drama bisa muncul dua kali (tautan poster + tautan judul) —
// dedupe per mdlId, ambil yang pertama.
const SEARCH_TITLE_LINK_RE = /<a[^>]+href="\/(\d+)-([a-z0-9-]+)"[^>]*>([\s\S]*?)<\/a>/gi;

export function parseMdlSearchResults(html: string): MdlSearchCandidate[] {
  const seen = new Set<number>();
  const out: MdlSearchCandidate[] = [];
  for (const match of html.matchAll(SEARCH_TITLE_LINK_RE)) {
    const mdlId = Number.parseInt(match[1] ?? '', 10);
    const slug = match[2] ?? '';
    if (!Number.isInteger(mdlId) || slug === '') continue;
    if (seen.has(mdlId)) continue;
    const title = stripTags(match[3] ?? '');
    if (title === '') continue;
    seen.add(mdlId);
    out.push({ mdlId, slug, title, url: `${MDL_BASE}/${mdlId}-${slug}` });
  }
  return out;
}

export async function searchMdlTitles(
  query: string,
  fetchImpl: FetchImpl = globalThis.fetch,
): Promise<MdlSearchCandidate[]> {
  const url = `${MDL_BASE}/search?q=${encodeURIComponent(query)}`;
  const html = await fetchMdlHtml(url, fetchImpl);
  return parseMdlSearchResults(html);
}

/**
 * Pilih kandidat yang judulnya cocok. Skor pakai matchWork yang sama
 * seperti resolve link (100 persis, 85 mengandung, token-overlap) —
 * tapi ambang di sini 85, bukan 60: pemeran dari judul yang salah
 * lebih buruk daripada tidak ketemu sama sekali. Mengembalikan null
 * kalau tidak ada yang cukup cocok — caller lalu mencoba TMDB (kalau
 * key ada) atau menjawab tidak ketemu.
 */
export function pickMdlTitleMatch(
  title: string,
  candidates: MdlSearchCandidate[],
): MdlSearchCandidate | null {
  if (candidates.length === 0) return null;
  let best: { candidate: MdlSearchCandidate; score: number } | null = null;
  for (const candidate of candidates) {
    const match = matchWork(candidate.title, [{ id: String(candidate.mdlId), title }]);
    if (match === null) continue;
    if (best === null || match.score > best.score) {
      best = { candidate, score: match.score };
    }
  }
  if (best === null || best.score < 85) return null;
  return best.candidate;
}

// ---------------------------------------------------------------------------
// Halaman cast (/cast)
// ---------------------------------------------------------------------------

export type MdlCastRole = 'main' | 'support' | 'guest';

export interface MdlCastMember {
  mdlPersonId: number;
  personSlug: string;
  personUrl: string;
  name: string;
  character: string;
  role: MdlCastRole;
  order: number;
  /** URL foto thumbnail MDL (…_5s.jpg) — preview saja; yang disimpan harus file lokal. */
  photoUrl: string | null;
}

const ROLE_HEADING_RE = />\s*(Main Role|Support Role|Guest Role|Guest|Regular Member)\s*</g;
const CREW_HEADING_RE =
  />\s*(Director|Screenwriter|Scriptwriter|Producer|Writer|Editor|Music|Cinematography|Crew|Staff)\s*</g;
const PEOPLE_LINK_RE = /<a[^>]+href="\/people\/(\d+)-([a-z0-9-]+)"[^>]*>([\s\S]*?)<\/a>/gi;
const MDL_IMAGE_RE = /https:\/\/i\.mydramalist\.com\/[^"'\s<>]+/g;

function normalizeRoleLabel(label: string): MdlCastRole | null {
  const value = label.trim().toLowerCase();
  if (value === 'main role') return 'main';
  if (value === 'support role') return 'support';
  if (value === 'guest role' || value === 'guest') return 'guest';
  if (value === 'regular member') return 'guest';
  return null;
}

// Label peran di teks mentah sebuah entri ("… Support Role", "… Guest
// Role"). Dipakai kalau tidak ada heading seksi di atas entri itu.
function roleLabelInText(text: string): MdlCastRole | null {
  const match = /(Main Role|Support Role|Guest Role|Regular Member)/.exec(text);
  return match?.[1] === undefined ? null : normalizeRoleLabel(match[1]);
}

// Pecah segmen HTML menjadi baris-baris teks (tag penutup dan <br>
// jadi pemisah baris; tag lain jadi spasi). Dipakai untuk membaca
// nama karakter: tiap baris adalah satu potong teks yang berdiri
// sendiri di halaman.
function textLines(htmlSegment: string): string[] {
  return htmlSegment
    .replace(/<\/(div|p|li|span|a|h\d)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .split('\n')
    .map((line) => decodeHtmlEntities(line).replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '');
}

// Nama karakter dari baris-baris setelah tautan nama: baris pertama
// yang bukan label peran, dengan penanda episode "(Ep. 1-2)" di ujung
// dibuang. Contoh: "Cheng Xiu Lin [Professor] (Ep. 1-2)" ->
// "Cheng Xiu Lin [Professor]"; "[Dean of discipline] (Ep. 14)" ->
// "[Dean of discipline]". Kosong = entri tidak bisa dipakai (bukan
// pemeran — mis. kru yang lolos filter).
function characterFromLines(lines: string[]): string {
  for (const line of lines) {
    if (/^(Main Role|Support Role|Guest Role|Guest|Regular Member)$/.test(line)) continue;
    const cleaned = line
      .replace(/\s*\(Ep\.[^)]*\)\s*$/i, '')
      .replace(/\s*\(Ep\.[^)]*\)\s*/gi, ' ')
      .trim();
    if (cleaned !== '') return cleaned;
  }
  return '';
}

/**
 * Parse halaman "Full Cast & Crew" MDL. Strategi (defensif, tanpa
 * bergantung pada class CSS yang bisa berubah):
 * - wilayah cast berakhir di heading kru pertama (Director,
 *   Screenwriter, …) — tautan orang setelah itu bukan pemeran;
 * - tiap tautan /people/{id}-{slug} yang teksnya berisi nama adalah
 *   satu pemeran; urutan = urutan dokumen (billing MDL);
 * - peran = heading seksi terdekat di atasnya (Main/Support/Guest),
 *   kalau tidak ada = label peran di teks entri, kalau tetap tidak
 *   ada = 'support' (netral; peran hanya info tampilan);
 * - karakter = baris pertama setelah nama yang bukan label peran;
 * - foto = URL i.mydramalist.com terdekat SEBELUM tautan nama.
 * Nol pemeran = PARSE_ERROR (struktur halaman berubah), bukan daftar
 * kosong — preview kosong akan menyesatkan user.
 */
export function parseMdlCastPage(html: string): MdlCastMember[] {
  const crewStart = [...html.matchAll(CREW_HEADING_RE)].map((m) => m.index ?? 0);
  const castEnd = crewStart.length > 0 ? Math.min(...crewStart) : html.length;
  const region = html.slice(0, castEnd);

  const headings = [...region.matchAll(ROLE_HEADING_RE)].map((m) => ({
    index: m.index ?? 0,
    role: normalizeRoleLabel(m[1] ?? '') ?? 'support',
  }));

  const links = [...region.matchAll(PEOPLE_LINK_RE)];
  const members: MdlCastMember[] = [];
  for (let i = 0; i < links.length; i += 1) {
    const link = links[i];
    const mdlPersonId = Number.parseInt(link?.[1] ?? '', 10);
    const personSlug = link?.[2] ?? '';
    if (link === undefined || !Number.isInteger(mdlPersonId) || personSlug === '') continue;
    const name = stripTags(link[3] ?? '');
    if (name === '') continue; // tautan gambar (inner-nya <img>), bukan tautan nama
    const linkStart = link.index ?? 0;
    const linkEnd = linkStart + link[0].length;
    const nextStart = links[i + 1]?.index ?? region.length;
    const trailingRaw = region.slice(linkEnd, nextStart);
    const trailingLines = textLines(trailingRaw);
    const character = characterFromLines(trailingLines);
    if (character === '') continue;
    let role: MdlCastRole = 'support';
    let headingRole: MdlCastRole | null = null;
    for (const heading of headings) {
      if (heading.index < linkStart) headingRole = heading.role;
      else break;
    }
    if (headingRole !== null) role = headingRole;
    else {
      const labelRole = roleLabelInText(trailingRaw);
      if (labelRole !== null) role = labelRole;
    }
    const before = region.slice(Math.max(0, linkStart - 1200), linkStart);
    const images = [...before.matchAll(MDL_IMAGE_RE)];
    const photoUrl = images.length > 0 ? (images[images.length - 1]?.[0] ?? null) : null;
    members.push({
      mdlPersonId,
      personSlug,
      personUrl: mdlPersonUrl(mdlPersonId, personSlug),
      name,
      character,
      role,
      order: members.length,
      photoUrl,
    });
  }
  if (members.length === 0) {
    throw new MdlError(
      'PARSE_ERROR',
      'no cast members found on the MyDramaList cast page (unexpected structure)',
    );
  }
  return members;
}

export async function fetchMdlCast(
  dramaUrl: string,
  fetchImpl: FetchImpl = globalThis.fetch,
): Promise<MdlCastMember[]> {
  const base = dramaUrl.replace(/\/+$/, '');
  const html = await fetchMdlHtml(`${base}/cast`, fetchImpl);
  return parseMdlCastPage(html);
}

// ---------------------------------------------------------------------------
// Halaman orang (/people/...)
// ---------------------------------------------------------------------------

export interface MdlPersonCredit {
  mdlShowId: number;
  title: string;
  /** 'tv' untuk drama/special, 'movie' untuk film. Acara TV Show (variety) dilewati. */
  mediaKind: 'tv' | 'movie';
  character: string | null;
  year: number | null;
}

export interface MdlPersonDetail {
  mdlPersonId: number;
  name: string;
  biography: string | null;
  /** Tanggal lahir ISO YYYY-MM-DD dari field Born (v1.7.8), null bila tidak ada/tidak terbaca. */
  birthDate: string | null;
  birthPlace: string | null;
  nationality: string | null;
  /** Nama lain dari field Also Known As (v1.7.8). */
  altNames: string[];
  /** URL foto profil MDL (og:image) — preview saja; yang disimpan harus file lokal. */
  photoUrl: string | null;
  /** Filmografi, urut seperti di halaman (terbaru dulu), maks 20. */
  credits: MdlPersonCredit[];
}

function parseMdlPersonName(html: string): string | undefined {
  const ogTitle = metaContent(html, 'og:title');
  if (ogTitle !== undefined) {
    const cleaned = ogTitle.replace(/\s*-\s*MyDramaList\s*$/i, '').trim();
    if (cleaned !== '') return cleaned;
  }
  const titleTag = /<title[^>]*>\s*(.+?)\s*<\/title>/is.exec(html);
  if (titleTag?.[1] !== undefined) {
    const cleaned = decodeHtmlEntities(titleTag[1])
      .replace(/\s*-\s*MyDramaList\s*$/i, '')
      .trim();
    if (cleaned !== '') return cleaned;
  }
  return undefined;
}

function parseMdlPersonPhoto(html: string): string | null {
  const ogImage = metaContent(html, 'og:image');
  if (ogImage !== undefined) {
    try {
      if (new URL(ogImage).hostname.toLowerCase() === 'i.mydramalist.com') return ogImage;
    } catch {
      // jatuh ke pencarian gambar pertama di body
    }
  }
  const first = /https:\/\/i\.mydramalist\.com\/[^"'\s<>]+/.exec(html);
  return first?.[0] ?? null;
}

function parseMdlPersonBiography(html: string): string | null {
  // Body dulu (v1.7.8): paragraf di bawah heading Biography lebih
  // lengkap daripada meta description (yang sering terpotong).
  // Ambil <p> sesudah heading sampai heading berikutnya; gabung
  // paragraf yang cukup panjang saja (buang sisa navigasi).
  const heading = /<h[1-6][^>]*>\s*Biography\s*<\/h[1-6]>/i.exec(html);
  if (heading !== null) {
    const rest = html.slice(heading.index + heading[0].length);
    const end = rest.search(/<h[1-6][^>]*>/i);
    const section = end >= 0 ? rest.slice(0, end) : rest;
    const paragraphs = [...section.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
      .map((match) => stripTags(match[1] ?? ''))
      .filter((text) => text.length >= 40);
    if (paragraphs.length > 0) return paragraphs.join('\n\n');
  }
  const desc =
    /<meta\s+name="description"\s+content="([^"]+)"/i.exec(html)?.[1] ??
    metaContent(html, 'og:description');
  if (desc === undefined) return null;
  const value = decodeHtmlEntities(desc).trim();
  return value === '' ? null : value;
}

// ---------------------------------------------------------------------------
// Fakta infobox halaman orang (v1.7.8): Born / Birthplace /
// Nationality / Also Known As dari daftar detail di body halaman.
// MDL menampilkannya sebagai pasangan label: nilai (mis. "Born:
// July 31, 1998", "Nationality: Chinese"). Parser membaca teks
// halaman yang sudah dibuang tag-nya; label yang tidak ketemu =
// null/kosong — tidak ada yang ditebak dari biografi.
// ---------------------------------------------------------------------------

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

/** "July 31, 1998" / "31 July 1998" / "1998-07-31" -> "1998-07-31"; selain itu null. */
export function parseMdlBornDate(value: string): string | null {
  const text = value.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (iso?.[1] !== undefined && iso[2] !== undefined && iso[3] !== undefined) {
    const month = Number.parseInt(iso[2], 10);
    const day = Number.parseInt(iso[3], 10);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return `${iso[1]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  const monthFirst = /^([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/.exec(text);
  const dayFirst = /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+)\s+(\d{4})/.exec(text);
  const monthName = (monthFirst?.[1] ?? dayFirst?.[2] ?? '').toLowerCase();
  const dayRaw = monthFirst?.[2] ?? dayFirst?.[1];
  const yearRaw = monthFirst?.[3] ?? dayFirst?.[3];
  const month = MONTHS[monthName];
  if (month === undefined || dayRaw === undefined || yearRaw === undefined) return null;
  const day = Number.parseInt(dayRaw, 10);
  if (day < 1 || day > 31) return null;
  return `${yearRaw}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export interface MdlPersonFacts {
  birthDate: string | null;
  birthPlace: string | null;
  nationality: string | null;
  altNames: string[];
}

const FACT_LABELS = [
  'First Name', 'Family Name', 'Native name', 'Also Known As',
  'Nationality', 'Gender', 'Born', 'Birthplace', 'Birth Place',
  'Place of Birth', 'Age', 'Biography',
];

export function parseMdlPersonFacts(html: string): MdlPersonFacts {
  const lines = textLines(html);
  const valueAfterLabel = (labels: string[]): string | null => {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i] ?? '';
      for (const label of labels) {
        // Bentuk "Born: July 31, 1998" dalam satu baris.
        const inline = new RegExp(`^${label}\\s*:\\s*(.+)$`, 'i').exec(line);
        if (inline?.[1] !== undefined && inline[1].trim() !== '') {
          return inline[1].trim();
        }
        // Bentuk label sendiri, nilai di baris berikutnya.
        if (line.toLowerCase() === `${label.toLowerCase()}:` || line.toLowerCase() === label.toLowerCase()) {
          const next = lines[i + 1]?.trim();
          if (next !== undefined && next !== '' && !FACT_LABELS.some(
            (known) => next.toLowerCase() === known.toLowerCase() ||
              next.toLowerCase().startsWith(`${known.toLowerCase()}:`),
          )) {
            return next;
          }
        }
      }
    }
    return null;
  };
  const born = valueAfterLabel(['Born']);
  const altRaw = valueAfterLabel(['Also Known As']);
  return {
    birthDate: born === null ? null : parseMdlBornDate(born),
    birthPlace: valueAfterLabel(['Birthplace', 'Birth Place', 'Place of Birth']),
    nationality: valueAfterLabel(['Nationality']),
    altNames: altRaw === null
      ? []
      : altRaw.split(',').map((name) => name.trim()).filter((name) => name !== ''),
  };
}

// Filmografi halaman orang: tabel-tabel | Year | Title | # | Role |
// Rating | (drama) dan | Year | Title | Role | Rating | (film).
// Satu baris dihitung kalau punya tautan judul /{id}-{slug}.
// - tahun: sel pertama (4 digit; "TBA" -> null)
// - karakter: sel Role (sel kedua-terakhir) tanpa label peran di
//   ujungnya; kosong -> null (tetap disimpan sebagai kredit)
// - media: sel Title mengandung "Movie" -> movie; "TV Show" -> baris
//   dilewati (variety, bukan drama yang dimainkan); sisanya tv.
const ROW_RE = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
const CELL_RE = /<td[^>]*>([\s\S]*?)<\/td>/gi;
const TITLE_LINK_RE = /<a[^>]+href="\/(\d+)-([a-z0-9-]+)"[^>]*>([\s\S]*?)<\/a>/i;

export function parseMdlPersonCredits(html: string, limit = 20): MdlPersonCredit[] {
  const credits: MdlPersonCredit[] = [];
  for (const rowMatch of html.matchAll(ROW_RE)) {
    const row = rowMatch[1] ?? '';
    const titleLink = TITLE_LINK_RE.exec(row);
    if (titleLink === null) continue;
    const mdlShowId = Number.parseInt(titleLink[1] ?? '', 10);
    if (!Number.isInteger(mdlShowId)) continue;
    const title = stripTags(titleLink[3] ?? '');
    if (title === '') continue;
    const cells = [...row.matchAll(CELL_RE)].map((cell) => stripTags(cell[1] ?? ''));
    if (cells.length < 3) continue;
    const titleCell = cells[1] ?? '';
    if (/TV Show/i.test(titleCell)) continue;
    const mediaKind: 'tv' | 'movie' = /Movie/i.test(titleCell) ? 'movie' : 'tv';
    const yearMatch = /^(\d{4})/.exec(cells[0] ?? '');
    const year = yearMatch?.[1] === undefined ? null : Number.parseInt(yearMatch[1], 10);
    const roleCell = cells[cells.length - 2] ?? '';
    const character = roleCell
      // Label peran di ujung sel: "Zheng Yu Main Role" maupun
      // "Zheng Yu (Main Role)" (format MDL yang sebenarnya) — keduanya
      // dibuang, yang disimpan hanya nama karakternya.
      .replace(/\s*\(?\s*(Main Role|Support Role|Guest Role|Regular Member)\s*\)?\s*$/i, '')
      .replace(/\s*\(Ep\.[^)]*\)\s*/gi, ' ')
      .trim();
    credits.push({
      mdlShowId,
      title,
      mediaKind,
      character: character === '' ? null : character,
      year: year !== null && Number.isInteger(year) ? year : null,
    });
    if (credits.length >= limit) break;
  }
  return credits;
}

export function parseMdlPersonPage(html: string): MdlPersonDetail {
  const name = parseMdlPersonName(html);
  if (name === undefined) {
    throw new MdlError(
      'PARSE_ERROR',
      'no recognizable name on the MyDramaList person page (unexpected structure)',
    );
  }
  // ID orang diambil dari URL halaman (og:url) kalau ada; kalau tidak
  // ada, caller mengisi dari preview. Di sini -1 = "tidak diketahui
  // dari HTML" — parseMdlPersonPage dipakai dengan id dari caller.
  const ogUrl = metaContent(html, 'og:url');
  let mdlPersonId = -1;
  if (ogUrl !== undefined) {
    const idMatch = /\/people\/(\d+)-/.exec(ogUrl);
    if (idMatch?.[1] !== undefined) mdlPersonId = Number.parseInt(idMatch[1], 10);
  }
  const facts = parseMdlPersonFacts(html);
  return {
    mdlPersonId,
    name,
    biography: parseMdlPersonBiography(html),
    birthDate: facts.birthDate,
    birthPlace: facts.birthPlace,
    nationality: facts.nationality,
    altNames: facts.altNames,
    photoUrl: parseMdlPersonPhoto(html),
    credits: parseMdlPersonCredits(html),
  };
}

export async function fetchMdlPerson(
  personUrl: string,
  fetchImpl: FetchImpl = globalThis.fetch,
): Promise<MdlPersonDetail> {
  const html = await fetchMdlHtml(personUrl, fetchImpl);
  return parseMdlPersonPage(html);
}
