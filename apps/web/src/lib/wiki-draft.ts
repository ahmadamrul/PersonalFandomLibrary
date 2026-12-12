import {
  createWikiPage,
  getCharacter,
  listCharacters,
  listEvents,
  relationshipTarget,
  type WikiPage,
} from './knowledge';
import { listWorkCast } from './cast';
import type { Work } from './works';
import { formatCharacterStatusLabel, formatLabel, formatMediaTypeLabel } from './labels';

/**
 * Draf wiki dari data yang sudah ada (v1.7.8) — untuk karya di luar
 * 11 karya utama yang halaman ensiklopedianya sudah diriset. Draf
 * disusun HANYA dari data PFL sendiri (deskripsi, karakter,
 * relationship berlabel, cast, event); tidak ada fakta baru yang
 * dikarang. Hasilnya halaman wiki biasa yang bisa diedit user.
 */
export async function buildWikiDraftMarkdown(work: Work): Promise<string> {
  const [charactersPage, cast, eventsPage] = await Promise.all([
    listCharacters({ workId: work.id, page: 1, limit: 50 }).catch(() => null),
    listWorkCast(work.id).catch(() => ({ items: [] })),
    listEvents({ workId: work.id, page: 1, limit: 50 }).catch(() => null),
  ]);
  const characters = charactersPage?.items ?? [];
  const events = eventsPage?.items ?? [];

  const lines: string[] = [`# ${work.title}`, ''];
  const meta: string[] = [`Tipe: ${formatMediaTypeLabel(work.mediaType)}`];
  if (work.originalTitle) meta.push(`Judul asli: ${work.originalTitle}`);
  if (work.releaseYear) meta.push(`Tahun: ${work.releaseYear}`);
  if (work.author) meta.push(`Penulis: ${work.author}`);
  if (work.artist) meta.push(`Artis: ${work.artist}`);
  if (work.genres && work.genres.length > 0)
    meta.push(`Genre: ${work.genres.map((genre) => formatLabel(genre)).join(', ')}`);
  lines.push(meta.join(' · '), '', '## Ringkasan', '');
  lines.push(work.description?.trim() ? work.description.trim() : '_Belum ada deskripsi — isi di sini._', '');

  if (cast.items.length > 0) {
    lines.push('## Pemeran', '');
    for (const member of cast.items) {
      lines.push(`- **${member.name}** sebagai ${member.characterName} (${member.role})`);
    }
    lines.push('');
  }

  if (characters.length > 0) {
    lines.push('## Karakter', '');
    for (const character of characters) {
      lines.push(`### ${character.name}`, '');
      const facts = [
        character.occupationTitle,
        character.species,
        character.status ? formatCharacterStatusLabel(character.status) : null,
      ].filter(Boolean);
      if (facts.length > 0) lines.push(facts.join(' · '), '');
      if (character.description?.trim()) lines.push(character.description.trim(), '');
      if (character.personality?.trim()) lines.push(`Kepribadian: ${character.personality.trim()}`, '');
    }

    // Relationship dari detail karakter penting/utama saja, dedupe
    // per pasangan supaya tidak dobel dua arah.
    const seen = new Set<string>();
    const relLines: string[] = [];
    for (const character of characters.slice(0, 20)) {
      const detail = await getCharacter(character.id).catch(() => null);
      for (const rel of detail?.relationships ?? []) {
        const target = relationshipTarget(rel, character.id);
        if (!target) continue;
        const key = [character.id, target.id].sort().join('|');
        if (seen.has(key)) continue;
        seen.add(key);
        const label = rel.displayLabelId ?? rel.label ?? rel.type;
        relLines.push(
          `- **${character.name} → ${target.title}** — ${label}${rel.description ? `: ${rel.description}` : ''}`,
        );
      }
    }
    if (relLines.length > 0) {
      lines.push('## Relationship', '', ...relLines, '');
    }
  }

  if (events.length > 0) {
    lines.push('## Timeline / event penting', '');
    for (const event of events) {
      lines.push(
        `- **${event.title}**${event.dateText ? ` (${event.dateText})` : ''}${event.description ? ` — ${event.description}` : ''}`,
      );
    }
    lines.push('');
  }

  lines.push(
    '## Trivia & catatan',
    '',
    '_Draf otomatis dari data PFL — lengkapi dan periksa lagi sebelum dianggap final._',
    '',
    '## Sumber',
    '',
    '- Data library PFL (deskripsi, karakter, relationship, cast, event yang sudah tercatat).',
    '',
  );
  return lines.join('\n');
}

export async function createWikiDraftFromData(work: Work): Promise<WikiPage> {
  const contentMarkdown = await buildWikiDraftMarkdown(work);
  return createWikiPage({
    title: `${work.title} — Wiki`,
    contentMarkdown,
    workId: work.id,
    spoilerLevel: 'mild',
    sourceVerification: 'personal',
  });
}
