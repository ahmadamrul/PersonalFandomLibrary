// Negara asal karya (v1.8.1) — wajib untuk drama & series, opsional
// untuk media lain. Nilai tersimpan slug konsisten; label Indonesia
// untuk tampilan (web punya labelnya sendiri, ini untuk PELY/API).

export const ORIGIN_COUNTRY_VALUES = [
  'south_korea',
  'china',
  'japan',
  'indonesia',
  'thailand',
  'taiwan',
  'hong_kong',
  'united_states',
  'united_kingdom',
  'india',
  'philippines',
  'vietnam',
  'malaysia',
  'other',
] as const;

export type OriginCountry = (typeof ORIGIN_COUNTRY_VALUES)[number];

export const ORIGIN_COUNTRY_LABELS: Record<string, string> = {
  south_korea: 'Korea Selatan',
  china: 'China',
  japan: 'Jepang',
  indonesia: 'Indonesia',
  thailand: 'Thailand',
  taiwan: 'Taiwan',
  hong_kong: 'Hong Kong',
  united_states: 'Amerika Serikat',
  united_kingdom: 'Inggris',
  india: 'India',
  philippines: 'Filipina',
  vietnam: 'Vietnam',
  malaysia: 'Malaysia',
  other: 'Lainnya',
};

export function isOriginCountry(value: unknown): value is OriginCountry {
  return (
    typeof value === 'string' &&
    (ORIGIN_COUNTRY_VALUES as readonly string[]).includes(value)
  );
}

export function originCountryLabel(value: string | null | undefined): string {
  if (value === null || value === undefined || value.trim() === '') return 'Belum diisi';
  return ORIGIN_COUNTRY_LABELS[value] ?? value;
}

/** Media yang wajib punya negara asal. */
export function requiresOriginCountry(mediaType: string): boolean {
  return mediaType === 'drama' || mediaType === 'series';
}

const ISO_TO_ORIGIN: Record<string, OriginCountry> = {
  KR: 'south_korea',
  CN: 'china',
  JP: 'japan',
  ID: 'indonesia',
  TH: 'thailand',
  TW: 'taiwan',
  HK: 'hong_kong',
  US: 'united_states',
  GB: 'united_kingdom',
  IN: 'india',
  PH: 'philippines',
  VN: 'vietnam',
  MY: 'malaysia',
};

/**
 * Kode ISO negara (TMDB origin_country / production_countries) ke
 * slug PFL. Kode ada tapi di luar daftar -> 'other' (jujur, bukan
 * tebakan negara spesifik); kode kosong -> null.
 */
export function originCountryFromIso(code: unknown): OriginCountry | null {
  if (typeof code !== 'string' || code.trim() === '') return null;
  return ISO_TO_ORIGIN[code.trim().toUpperCase()] ?? 'other';
}

const NAME_TO_ORIGIN: Record<string, OriginCountry> = {
  'korea selatan': 'south_korea',
  'south korea': 'south_korea',
  korea: 'south_korea',
  china: 'china',
  cina: 'china',
  tiongkok: 'china',
  jepang: 'japan',
  japan: 'japan',
  indonesia: 'indonesia',
  indo: 'indonesia',
  thailand: 'thailand',
  taiwan: 'taiwan',
  'hong kong': 'hong_kong',
  'amerika serikat': 'united_states',
  amerika: 'united_states',
  'united states': 'united_states',
  inggris: 'united_kingdom',
  'united kingdom': 'united_kingdom',
  india: 'india',
  filipina: 'philippines',
  philippines: 'philippines',
  vietnam: 'vietnam',
  malaysia: 'malaysia',
  lainnya: 'other',
  other: 'other',
};

/** Nama negara bebas (impor Arsip dll) ke slug; tak dikenal -> null. */
export function originCountryFromName(raw: unknown): OriginCountry | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  const value = raw.trim().toLowerCase();
  if (isOriginCountry(value)) return value;
  return NAME_TO_ORIGIN[value] ?? originCountryFromIso(value);
}
