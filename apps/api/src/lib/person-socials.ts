// Bulk apply media sosial orang — sekali-pakai (v1.7.4).
//
// Dipakai script sekali-pakai apply-person-socials (bukan endpoint):
// baca daftar {person, aliases?, socials: [{platform, handle, url,
// verified, source}]} dari apps/api/src/db/person-socials.json (akun
// resmi / terverifikasi hasil riset per drama), cocokkan orang by
// nama persis — jatuh ke nama ternormalisasi (huruf kecil, tanpa
// spasi / tanda baca: "Yang Chao Yue" cocok dengan "Yang Chaoyue"),
// lalu ke tiap alias bila ada (nama panggung / nama asli: "Winwin"
// cocok dengan "Dong Sicheng") — lalu simpan tiap tautan ke
// person_social_links. Idempotent: tautan (orang, platform, url)
// yang sudah ada dilewati ('skipped') supaya script boleh
// dijalankan ulang; yang gagal validasi / orangnya tidak ketemu
// dilaporkan dan tidak mengubah data yang sudah ada.
//
// Validasi di sini sengaja lebih ketat dari endpoint POST (yang
// hanya mengecek bentuk URL): host URL harus cocok dengan
// platformnya (instagram.com untuk instagram, weibo.com/weibo.cn
// untuk weibo, dst.) supaya salah tempel platform di data riset
// ketahuan sebelum masuk DB, bukan sesudahnya.

import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { personSocialLinks, persons, type NewPersonSocialLink } from '../db/schema.js';

// Daftar platform — harus sama dengan socialPlatformSchema di
// routes/cast.ts dan SOCIAL_PLATFORMS di apps/web/src/lib/cast.ts.
export const PERSON_SOCIAL_PLATFORMS = [
  'instagram',
  'weibo',
  'douyin',
  'xiaohongshu',
  'x',
  'tiktok',
  'youtube',
  'other',
] as const;
export type PersonSocialPlatform = (typeof PERSON_SOCIAL_PLATFORMS)[number];

/** Host yang diterima per platform (exact atau subdomain). */
const PLATFORM_HOSTS: Record<string, string[]> = {
  instagram: ['instagram.com'],
  weibo: ['weibo.com', 'weibo.cn'],
  douyin: ['douyin.com'],
  xiaohongshu: ['xiaohongshu.com'],
  x: ['x.com', 'twitter.com'],
  tiktok: ['tiktok.com'],
  youtube: ['youtube.com', 'youtu.be'],
};

export interface PersonSocialInput {
  platform: string;
  handle?: string | null;
  url: string;
  verified?: boolean;
  /** URL sumber verifikasi (bukti akun resmi) — dokumentasi, tidak disimpan. */
  source?: string;
}

export interface PersonSocialEntry {
  person: string;
  /** Nama lain (nama panggung / nama asli) — dicoba bila nama utama
   *  tidak cocok dengan siapa pun di tabel persons. */
  aliases?: string[];
  socials: PersonSocialInput[];
}

export type PersonSocialStatus = 'ok' | 'skipped' | 'not-found' | 'failed';

export interface PersonSocialResult {
  person: string;
  platform: string;
  handle: string | null;
  url: string;
  verified: boolean;
  status: PersonSocialStatus;
  error: string | null;
}

/** Normalisasi nama untuk pencocokan longgar: huruf kecil, buang
 *  spasi dan tanda baca ("Yang Chao Yue" -> "yangchaoyue"). */
export function normalizePersonName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, '');
}

/** Varian nama ternormalisasi untuk pencocokan orang.
 *
 * Nama di DB kadang berbentuk "Nama Panggung (Nama Asli)" — mis.
 * "Winwin (Dong Si Cheng)" — sedangkan data riset memakai salah satu
 * bagiannya saja ("Dong Sicheng" / alias "Winwin"), jadi normalisasi
 * utuh tidak akan pernah cocok. Fungsi ini mengembalikan semua
 * varian yang masuk akal: nama utuh, nama tanpa bagian kurung, dan
 * tiap isi kurung (dipecah per ; , /), termasuk bagian latin saja
 * dan bagian CJK saja dari isi kurung seperti
 * "nama asli Dong Si Cheng 董思成". Pencocokan tetap persis per
 * varian — tidak ada fuzzy/tebakan; bila varian cocok ke lebih dari
 * satu orang, pemanggil memperlakukannya ambigu (not-found). */
export function personNameVariants(name: string): string[] {
  const variants = new Set<string>();
  const add = (raw: string) => {
    const normalized = normalizePersonName(raw);
    if (normalized !== '') variants.add(normalized);
    // Bagian latin saja dan CJK saja (nama campuran latin + hanzi).
    const latin = normalizePersonName(raw.replace(/[\u4e00-\u9fff]/g, ' '));
    if (latin !== '') variants.add(latin);
    const cjk = raw.replace(/[^\u4e00-\u9fff]/g, '');
    if (cjk !== '') variants.add(cjk);
  };
  add(name);
  const parenGroups = [...name.matchAll(/\(([^)]*)\)/g)].map((m) => m[1] ?? '');
  if (parenGroups.length > 0) {
    add(name.replace(/\([^)]*\)/g, ' '));
    for (const group of parenGroups) {
      for (const part of group.split(/[;,/]/)) {
        const cleaned = part
          .trim()
          .replace(/^(nama asli|nama panggung|also known as|aka|born)\s+/i, '');
        if (cleaned !== '') add(cleaned);
      }
    }
  }
  return [...variants];
}

type PersonMatch = { id: string } | null | 'ambiguous';

/** Cari orang by nama persis, lalu nama ternormalisasi; bila tidak
 *  ketemu, coba tiap alias (nama panggung / nama asli) dengan cara
 *  yang sama. Alias yang cocok ambigu dilewati, bukan gagal — alias
 *  berikutnya tetap dicoba. */
async function findPersonId(name: string, aliases: string[] = []): Promise<PersonMatch> {
  const exact = await db
    .select({ id: persons.id })
    .from(persons)
    .where(eq(persons.name, name))
    .limit(1);
  if (exact[0] !== undefined) return exact[0];
  const all = await db.select({ id: persons.id, name: persons.name }).from(persons);
  const rowVariants = all.map((row) => ({ row, variants: personNameVariants(row.name) }));
  const matchByVariants = (wantedName: string) => {
    const wanted = new Set(personNameVariants(wantedName));
    return rowVariants
      .filter(({ variants }) => variants.some((v) => wanted.has(v)))
      .map(({ row }) => row);
  };
  const matches = matchByVariants(name);
  if (matches.length === 1) return matches[0] as { id: string };
  if (matches.length > 1) return 'ambiguous';
  for (const alias of aliases) {
    const aliasExact = all.find((row) => row.name === alias);
    if (aliasExact !== undefined) return aliasExact as { id: string };
    const aliasMatches = matchByVariants(alias);
    if (aliasMatches.length === 1) return aliasMatches[0] as { id: string };
    // Ambigu: lewati alias ini, coba alias berikutnya.
  }
  return null;
}

function hostMatches(url: string, hosts: string[]): boolean {
  let hostname: string;
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return hosts.some((host) => hostname === host || hostname.endsWith(`.${host}`));
}

/** Kembalikan pesan error bila input tidak valid, null bila valid. */
export function validatePersonSocialInput(input: PersonSocialInput): string | null {
  if (!(PERSON_SOCIAL_PLATFORMS as readonly string[]).includes(input.platform)) {
    return `unknown platform: ${input.platform}`;
  }
  let parsed: URL;
  try {
    parsed = new URL(input.url);
  } catch {
    return `invalid url: ${input.url}`;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return `url must use http(s): ${input.url}`;
  }
  const hosts = PLATFORM_HOSTS[input.platform];
  if (hosts !== undefined && !hostMatches(input.url, hosts)) {
    return `url host does not match platform ${input.platform}: ${input.url}`;
  }
  if (input.handle !== undefined && input.handle !== null && input.handle.trim().length > 200) {
    return 'handle too long (max 200)';
  }
  return null;
}

export async function bulkApplyPersonSocials(
  entries: PersonSocialEntry[],
): Promise<PersonSocialResult[]> {
  const results: PersonSocialResult[] = [];
  for (const entry of entries) {
    for (const input of entry.socials) {
      const base: PersonSocialResult = {
        person: entry.person,
        platform: input.platform,
        handle: input.handle?.trim() ? input.handle.trim() : null,
        url: input.url.trim(),
        verified: input.verified === true,
        status: 'failed',
        error: null,
      };
      const validationError = validatePersonSocialInput(input);
      if (validationError !== null) {
        results.push({ ...base, error: validationError });
        continue;
      }
      const found = await findPersonId(entry.person, entry.aliases ?? []);
      if (found === null) {
        results.push({ ...base, status: 'not-found', error: 'person not found' });
        continue;
      }
      if (found === 'ambiguous') {
        results.push({ ...base, status: 'not-found', error: 'ambiguous person name' });
        continue;
      }
      const dup = await db
        .select({ id: personSocialLinks.id })
        .from(personSocialLinks)
        .where(
          and(
            eq(personSocialLinks.personId, found.id),
            eq(personSocialLinks.platform, base.platform),
            eq(personSocialLinks.url, base.url),
          ),
        )
        .limit(1);
      if (dup[0] !== undefined) {
        results.push({ ...base, status: 'skipped' });
        continue;
      }
      const now = Date.now();
      const values: NewPersonSocialLink = {
        id: randomUUID(),
        personId: found.id,
        platform: base.platform,
        handle: base.handle,
        url: base.url,
        verified: base.verified ? 1 : 0,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(personSocialLinks).values(values);
      results.push({ ...base, status: 'ok' });
    }
  }
  return results;
}
