import { describe, expect, it } from 'vitest';
import {
  COUNTRY_OPTIONS,
  countryForMediaType,
  formatCharacterRoleLabel,
  formatCountryLabel,
  formatMediaCountryLabel,
  formatCharacterStatusLabel,
  formatLabel,
  formatMediaTypeLabel,
  formatRelationshipTypeLabel,
  formatWorkStatusLabel,
  toTitleCase,
} from '../lib/labels';
import { mediaFilterOptions, mediaFilterOptionsFromCounts } from '../lib/mediaFilter';
import { canonicalOptionName, mergeOptions, STANDARD_GENRES } from '../lib/genreTagOptions';

// Helper label bersama — satu-satunya tempat mengubah enum mentah
// jadi tampilan. v1.8.1: SEMUA label tampil Title Case / Bahasa
// Indonesia, tidak ada label mentah huruf kecil ("light novel",
// "completed", "planned") di tampilan mana pun.
describe('formatLabel', () => {
  it('underscore jadi spasi + Title Case', () => {
    expect(formatLabel('light_novel')).toBe('Light Novel');
    expect(formatLabel('on_hold')).toBe('On Hold');
    expect(formatLabel('drama')).toBe('Drama');
    expect(formatLabel('isekai')).toBe('Isekai');
    expect(formatLabel('overpowered')).toBe('Overpowered');
    expect(formatLabel('sci-fi')).toBe('Sci-Fi');
  });

  it('null/undefined/kosong jadi fallback, tidak crash', () => {
    expect(formatLabel(undefined)).toBe('—');
    expect(formatLabel(null)).toBe('—');
    expect(formatLabel('')).toBe('—');
    expect(formatLabel('   ')).toBe('—');
    expect(formatLabel(undefined, 'Tanpa tipe')).toBe('Tanpa tipe');
    expect(formatLabel(null, '')).toBe('');
  });
});

describe('toTitleCase', () => {
  it('kapital depan tiap kata, kapital tengah dibiarkan', () => {
    expect(toTitleCase('light novel')).toBe('Light Novel');
    expect(toTitleCase('MangaDex')).toBe('MangaDex');
    expect(toTitleCase('martial arts')).toBe('Martial Arts');
  });
});

describe('formatMediaTypeLabel', () => {
  it('semua tipe media Title Case / Indonesia', () => {
    expect(formatMediaTypeLabel('novel')).toBe('Novel');
    expect(formatMediaTypeLabel('light_novel')).toBe('Light Novel');
    expect(formatMediaTypeLabel('manga')).toBe('Manga');
    expect(formatMediaTypeLabel('manhwa')).toBe('Manhwa');
    expect(formatMediaTypeLabel('manhua')).toBe('Manhua');
    expect(formatMediaTypeLabel('webtoon')).toBe('Webtoon');
    expect(formatMediaTypeLabel('anime')).toBe('Anime');
    expect(formatMediaTypeLabel('movie')).toBe('Film');
    expect(formatMediaTypeLabel('film')).toBe('Film');
    expect(formatMediaTypeLabel('series')).toBe('Series');
    expect(formatMediaTypeLabel('drama')).toBe('Drama');
    expect(formatMediaTypeLabel('game')).toBe('Game');
    expect(formatMediaTypeLabel('other')).toBe('Lainnya');
  });

  it('tipe tak dikenal jatuh ke formatLabel Title Case, kosong ke fallback', () => {
    expect(formatMediaTypeLabel('web_series')).toBe('Web Series');
    expect(formatMediaTypeLabel(undefined)).toBe('—');
    expect(formatMediaTypeLabel(null)).toBe('—');
  });
});

describe('countryForMediaType', () => {
  it('manga/manhwa/manhua tersirat negaranya; webtoon/novel tidak', () => {
    expect(countryForMediaType('manga')).toBe('japan');
    expect(countryForMediaType('manhwa')).toBe('south_korea');
    expect(countryForMediaType('manhua')).toBe('china');
    expect(countryForMediaType('webtoon')).toBeNull();
    expect(countryForMediaType('novel')).toBeNull();
    expect(countryForMediaType('light_novel')).toBeNull();
    expect(countryForMediaType('drama')).toBeNull();
    expect(countryForMediaType(undefined)).toBeNull();
    expect(countryForMediaType('')).toBeNull();
  });
});

describe('formatWorkStatusLabel', () => {
  it('label Bahasa Indonesia untuk status yang dikenal', () => {
    expect(formatWorkStatusLabel('planned')).toBe('Rencana');
    expect(formatWorkStatusLabel('watching')).toBe('Lagi Ditonton');
    expect(formatWorkStatusLabel('reading')).toBe('Lagi Dibaca');
    expect(formatWorkStatusLabel('completed')).toBe('Selesai');
    expect(formatWorkStatusLabel('paused')).toBe('Ditahan');
    expect(formatWorkStatusLabel('on_hold')).toBe('Ditahan');
    expect(formatWorkStatusLabel('dropped')).toBe('Di-drop');
  });

  it('status bebas diteruskan Title Case, kosong ke fallback', () => {
    expect(formatWorkStatusLabel('Hidup')).toBe('Hidup');
    expect(formatWorkStatusLabel(undefined)).toBe('—');
    expect(formatWorkStatusLabel(null, '')).toBe('');
  });
});

describe('formatCharacterStatusLabel', () => {
  it('Hidup/Mati dari slug maupun teks lama', () => {
    expect(formatCharacterStatusLabel('alive')).toBe('Hidup');
    expect(formatCharacterStatusLabel('Hidup')).toBe('Hidup');
    expect(formatCharacterStatusLabel('dead')).toBe('Mati');
    expect(formatCharacterStatusLabel('mati')).toBe('Mati');
    expect(formatCharacterStatusLabel(undefined)).toBe('—');
  });
});

describe('formatRelationshipTypeLabel + formatCharacterRoleLabel', () => {
  it('tipe relasi dan role Bahasa Indonesia kapital', () => {
    expect(formatRelationshipTypeLabel('partner')).toBe('Pasangan');
    expect(formatRelationshipTypeLabel('family')).toBe('Keluarga');
    expect(formatRelationshipTypeLabel('other')).toBe('Lainnya');
    expect(formatCharacterRoleLabel('main')).toBe('Utama');
    expect(formatCharacterRoleLabel('supporting')).toBe('Pendukung');
    expect(formatCharacterRoleLabel('npc')).toBe('NPC');
  });
});

describe('chip filter media (mediaFilterOptions)', () => {
  it('manhua sejajar manga/manhwa + hitungan per chip', () => {
    const options = mediaFilterOptions([
      { mediaType: 'manhua' },
      { mediaType: 'manhua' },
      { mediaType: 'manga' },
      { mediaType: 'manhwa' },
      { mediaType: 'drama' },
      { mediaType: 'light_novel' },
    ]);
    expect(options.map((option) => option.label)).toEqual([
      'Semua (6)',
      'Drama (1)',
      'Manga (1)',
      'Manhwa (1)',
      'Manhua (2)',
      'Light Novel (1)',
    ]);
    expect(options.find((option) => option.value === 'manhua')?.count).toBe(2);
  });

  it('webtoon sejajar manhua, setelahnya di urutan chip', () => {
    const options = mediaFilterOptions([
      { mediaType: 'webtoon' },
      { mediaType: 'webtoon' },
      { mediaType: 'manhua' },
      { mediaType: 'manga' },
    ]);
    expect(options.map((option) => option.label)).toEqual([
      'Semua (4)',
      'Manga (1)',
      'Manhua (1)',
      'Webtoon (2)',
    ]);
    expect(options.find((option) => option.value === 'webtoon')?.count).toBe(2);
  });

  it('dari hitungan API: hanya tipe berisi, total Semua bisa override', () => {
    const options = mediaFilterOptionsFromCounts(
      new Map([
        ['manhwa', 3],
        ['manhua', 0],
        ['novel', 2],
      ]),
      7,
    );
    expect(options.map((option) => option.label)).toEqual(['Semua (7)', 'Manhwa (3)', 'Novel (2)']);
  });
});

describe('opsi genre/tag', () => {
  it('merge standar + DB dedupe case-insensitive, ejaan DB menang', () => {
    const merged = mergeOptions(STANDARD_GENRES, ['isekai', 'Wuxia', 'Genre Baru'], ['harem']);
    expect(merged.filter((name) => name.toLowerCase() === 'isekai')).toEqual(['isekai']);
    expect(merged).toContain('Genre Baru');
    expect(merged).toContain('Action');
    expect(merged.filter((name) => name.toLowerCase() === 'harem')).toHaveLength(1);
  });

  it('canonical: cocok ke ejaan lama, baru jadi Title Case', () => {
    expect(canonicalOptionName('ISEKAI', ['isekai'])).toBe('isekai');
    expect(canonicalOptionName('dark fantasy', [])).toBe('Dark Fantasy');
  });
});

describe('negara asal', () => {
  it('slug API -> label Indonesia Title Case', () => {
    expect(formatCountryLabel('south_korea')).toBe('Korea Selatan');
    expect(formatCountryLabel('china')).toBe('China');
    expect(formatCountryLabel('united_states')).toBe('Amerika Serikat');
    expect(formatCountryLabel('hong_kong')).toBe('Hong Kong');
    expect(formatCountryLabel('other')).toBe('Lainnya');
    expect(formatCountryLabel(null)).toBe('—');
    expect(COUNTRY_OPTIONS).toHaveLength(14);
  });

  it('badge gabungan tipe + negara', () => {
    expect(formatMediaCountryLabel('drama', 'china')).toBe('Drama · China');
    expect(formatMediaCountryLabel('series', 'south_korea')).toBe('Series · Korea Selatan');
    expect(formatMediaCountryLabel('manhwa', null)).toBe('Manhwa');
  });
});
