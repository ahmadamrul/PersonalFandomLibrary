import { eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { persons } from '../db/schema.js';
import { personNameVariants } from './person-socials.js';
import type { PortraitDownloadResult } from './storage.js';

// ---------------------------------------------------------------------------
// Bulk apply foto profil pemeran (v1.8.5)
// ---------------------------------------------------------------------------
// Dipakai script sekali-pakai apply-person-photos (bukan endpoint):
// baca daftar {person, mdlId, imageUrl} dari
// apps/api/src/db/person-photos.json, cocokkan orang by mdlId dulu
// lalu varian nama (personNameVariants — pola work-additions
// v1.8.4), unduh tiap foto lewat downloadPortraitToStorage, lalu
// set persons.profilePath. Idempotent: orang yang fotonya sudah
// terisi dilewati ('skipped') supaya script boleh dijalankan ulang;
// yang gagal unduh dilaporkan dan tidak mengubah foto yang sudah
// ada (atau tetap kosong bila belum pernah berhasil).
//
// mdlId: entri membawa mdlId MyDramaList yang terverifikasi. Bila
// baris orang yang cocok belum punya mdlId, mdlId diisi (field
// kosong saja yang diisi, yang terisi tidak ditimpa — pola
// work-additions). Ini yang mengisi mdlId Tian Xiwei (28627) yang
// selama ini kosong di DB live, plus mdlId Kong Xue'er (40759),
// Deng Kai (20380), dan Cao Yanning (161188) yang belum ada di
// work-additions.json v1.8.4. Zhang Linghe sudah punya mdlId 34991
// dari v1.8.4, jadi tidak berubah.
//
// AWAS nama kembar: ada aktor lain bernama Deng Kai (lahir 1988) —
// yang benar pemeran Qi Min lahir 1995, mdlId 20380. Pencocokan by
// mdlId dulu melindungi dari salah orang; bila varian nama cocok ke
// lebih dari satu orang, dilaporkan not-found (ambigu), tidak ditebak.

export interface PersonPhotoEntry {
  person: string;
  aliases?: string[];
  mdlId?: number | null;
  imageUrl: string;
  sourceUrl?: string;
}

export type PersonPhotoStatus = 'ok' | 'skipped' | 'not-found' | 'failed';

export interface PersonPhotoResult extends PersonPhotoEntry {
  status: PersonPhotoStatus;
  profilePath: string | null;
  /** true bila mdlId entri mengisi mdlId yang tadinya kosong. */
  mdlIdFilled: boolean;
  error: string | null;
}

export type PersonPhotoDownloader = (url: string) => Promise<PortraitDownloadResult>;

export async function bulkApplyPersonPhotos(
  entries: PersonPhotoEntry[],
  download: PersonPhotoDownloader,
  options: { dryRun?: boolean } = {},
): Promise<PersonPhotoResult[]> {
  const dryRun = options.dryRun === true;
  const results: PersonPhotoResult[] = [];
  const allPersons = await db
    .select({
      id: persons.id,
      name: persons.name,
      mdlId: persons.mdlId,
      profilePath: persons.profilePath,
    })
    .from(persons);
  // Varian nama ternormalisasi -> id orang (pola buildContext work-additions).
  const personIdByVariant = new Map<string, string>();
  for (const person of allPersons) {
    for (const variant of personNameVariants(person.name)) {
      if (!personIdByVariant.has(variant)) personIdByVariant.set(variant, person.id);
    }
  }

  for (const entry of entries) {
    const base: PersonPhotoResult = {
      ...entry,
      status: 'failed',
      profilePath: null,
      mdlIdFilled: false,
      error: null,
    };
    let matched: { id: string; mdlId: number | null; profilePath: string | null } | null = null;
    let ambiguous = false;
    if (entry.mdlId !== null && entry.mdlId !== undefined) {
      const byMdl = allPersons.filter((row) => row.mdlId === entry.mdlId);
      if (byMdl.length === 1) {
        const found = byMdl[0];
        if (found !== undefined) matched = found;
      } else if (byMdl.length > 1) ambiguous = true;
    }
    if (matched === null && !ambiguous) {
      const wanted = new Set(
        [entry.person, ...(entry.aliases ?? [])].flatMap((n) => personNameVariants(n)),
      );
      const ids = new Set<string>();
      for (const variant of wanted) {
        const id = personIdByVariant.get(variant);
        if (id !== undefined) ids.add(id);
      }
      if (ids.size === 1) {
        const found = allPersons.find((row) => row.id === [...ids][0]);
        // Pengaman nama kembar (v1.8.7, sama seperti work-additions):
        // entri membawa mdlId tapi nama cocok ke baris yang mdlId-nya
        // terisi dan berbeda = orang lain dengan nama sama (mis. aktor
        // Chen Kang 95011 vs aktor lain bernama Chen Kang; aktor Wang
        // Yi Zhe 19296 vs aktris Wang Yizhe). Jangan tempel foto ke
        // orang yang salah.
        if (
          found !== undefined &&
          entry.mdlId !== null &&
          entry.mdlId !== undefined &&
          found.mdlId !== null &&
          found.mdlId !== entry.mdlId
        ) {
          ambiguous = true;
        } else if (found !== undefined) {
          matched = found;
        }
      } else if (ids.size > 1) {
        ambiguous = true;
      }
    }
    if (ambiguous) {
      results.push({
        ...base,
        status: 'not-found',
        error: 'nama/mdlId cocok ke lebih dari satu orang (ambigu)',
      });
      continue;
    }
    if (matched === null) {
      results.push({ ...base, status: 'not-found', error: 'person not found' });
      continue;
    }
    const mdlIdToFill = entry.mdlId !== null && entry.mdlId !== undefined && matched.mdlId === null;
    if (matched.profilePath !== null && matched.profilePath !== '') {
      if (mdlIdToFill && !dryRun) {
        await db
          .update(persons)
          .set({ mdlId: entry.mdlId, updatedAt: Date.now() })
          .where(eq(persons.id, matched.id));
      }
      results.push({
        ...base,
        status: 'skipped',
        profilePath: matched.profilePath,
        mdlIdFilled: mdlIdToFill,
        error: 'sudah punya foto — tidak ditimpa',
      });
      continue;
    }
    if (dryRun) {
      results.push({ ...base, status: 'ok', mdlIdFilled: mdlIdToFill });
      continue;
    }
    const downloaded = await download(entry.imageUrl);
    if (!('portraitPath' in downloaded)) {
      results.push({ ...base, status: 'failed', error: downloaded.error });
      continue;
    }
    const patch: { profilePath: string; updatedAt: number; mdlId?: number } = {
      profilePath: downloaded.portraitPath,
      updatedAt: Date.now(),
    };
    if (mdlIdToFill) patch.mdlId = entry.mdlId as number;
    await db.update(persons).set(patch).where(eq(persons.id, matched.id));
    results.push({
      ...base,
      status: 'ok',
      profilePath: downloaded.portraitPath,
      mdlIdFilled: mdlIdToFill,
    });
  }
  return results;
}

export function summarizePersonPhotoResults(results: PersonPhotoResult[]): {
  applied: number;
  skipped: number;
  notFound: number;
  failed: number;
  mdlIdFilled: number;
} {
  return {
    applied: results.filter((r) => r.status === 'ok').length,
    skipped: results.filter((r) => r.status === 'skipped').length,
    notFound: results.filter((r) => r.status === 'not-found').length,
    failed: results.filter((r) => r.status === 'failed').length,
    mdlIdFilled: results.filter((r) => r.mdlIdFilled).length,
  };
}
