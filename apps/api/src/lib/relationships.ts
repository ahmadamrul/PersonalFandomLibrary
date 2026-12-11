// Label relationship terstruktur (v1.7.8).
//
// character_relationships.label adalah subtype presisi dari kolom
// type lama (partner/family/other/...): label = peran to_id
// terhadap from_id (grid -> irene, label 'wife' = Irene istri Grid).
// Type lama tetap disimpan untuk kompatibilitas PELY/graph, dan
// label menentukan type-nya lewat typeForLabel — satu sumber
// kebenaran supaya keduanya tidak pernah bertabrakan.
//
// Aturan presisi romantis (penting untuk hitungan PELY):
// - partner HANYA wife/husband/concubine/lover/girlfriend/
//   boyfriend/fiancee/fiance (hubungan mutual yang terkonfirmasi).
// - crush_unrequited (naksir sepihak), affection_unconfirmed
//   (rasa suka mirip sayang tanpa konfirmasi), dan
//   concubine_aspirant (bercita-cita jadi selir) BUKAN partner —
//   tidak boleh dihitung istri/pacar.
// - ex (mantan) juga bukan partner aktif.
//
// Daftar ini harus sama dengan apps/web/src/lib/relationships.ts.

export const RELATIONSHIP_LABELS = [
  'wife',
  'husband',
  'concubine',
  'lover',
  'girlfriend',
  'boyfriend',
  'fiancee',
  'fiance',
  'ex',
  'crush_unrequited',
  'affection_unconfirmed',
  'concubine_aspirant',
  'mother',
  'father',
  'sister',
  'brother',
  'cousin',
  'grandchild',
  'grandparent',
  'friend',
  'ally',
  'rival',
  'mentor',
  'other',
] as const;

export type RelationshipLabel = (typeof RELATIONSHIP_LABELS)[number];

export const RELATIONSHIP_LABEL_ID: Record<RelationshipLabel, string> = {
  wife: 'Istri',
  husband: 'Suami',
  concubine: 'Selir',
  lover: 'Kekasih',
  girlfriend: 'Pacar',
  boyfriend: 'Pacar',
  fiancee: 'Tunangan',
  fiance: 'Tunangan',
  ex: 'Mantan',
  crush_unrequited: 'Naksir sepihak',
  affection_unconfirmed: 'Suka (belum terkonfirmasi)',
  concubine_aspirant: 'Bercita-cita jadi selir',
  mother: 'Ibu',
  father: 'Ayah',
  sister: 'Kakak/Adik perempuan',
  brother: 'Kakak/Adik laki-laki',
  cousin: 'Sepupu',
  grandchild: 'Cucu',
  grandparent: 'Kakek/Nenek',
  friend: 'Teman',
  ally: 'Sekutu',
  rival: 'Rival',
  mentor: 'Mentor',
  other: 'Lainnya',
};

const PARTNER_LABELS = new Set<RelationshipLabel>([
  'wife',
  'husband',
  'concubine',
  'lover',
  'girlfriend',
  'boyfriend',
  'fiancee',
  'fiance',
]);

const FAMILY_LABELS = new Set<RelationshipLabel>([
  'mother',
  'father',
  'sister',
  'brother',
  'cousin',
  'grandchild',
  'grandparent',
]);

export function isRelationshipLabel(value: unknown): value is RelationshipLabel {
  return (
    typeof value === 'string' && (RELATIONSHIP_LABELS as readonly string[]).includes(value)
  );
}

/** Type lama yang cocok untuk sebuah label. */
export function typeForLabel(label: RelationshipLabel): 'partner' | 'family' | 'other' {
  if (PARTNER_LABELS.has(label)) return 'partner';
  if (FAMILY_LABELS.has(label)) return 'family';
  return 'other';
}

export function isPartnerLabel(label: string | null | undefined): boolean {
  return isRelationshipLabel(label) && PARTNER_LABELS.has(label);
}

/**
 * Label dari sudut pandang sebaliknya (untuk baris incoming di
 * halaman karakter lawan): grid -> irene 'wife' tampil di halaman
 * Irene sebagai Grid = 'husband'. Label simetris (pacar, sepupu,
 * teman, ...) tetap. Naksir sepihak/aspirasi TIDAK dibalik jadi
 * label romantis — dari sisi yang ditaksir, labelnya tetap
 * menandai bahwa rasa itu sepihak.
 */
const INVERSE_LABEL: Partial<Record<RelationshipLabel, RelationshipLabel>> = {
  wife: 'husband',
  husband: 'wife',
  concubine: 'husband',
  girlfriend: 'boyfriend',
  boyfriend: 'girlfriend',
  fiancee: 'fiance',
  fiance: 'fiancee',
  mother: 'other',
  father: 'other',
  grandchild: 'grandparent',
  grandparent: 'grandchild',
  mentor: 'other',
};

export function inverseLabel(label: RelationshipLabel): RelationshipLabel {
  return INVERSE_LABEL[label] ?? label;
}

/** Label tampil Bahasa Indonesia; label tak dikenal dikembalikan apa adanya. */
export function relationshipLabelId(label: string | null | undefined): string | null {
  if (!isRelationshipLabel(label)) return null;
  return RELATIONSHIP_LABEL_ID[label];
}

/** Grup tampilan di halaman karakter: Pasangan / Keluarga / Lainnya. */
export function relationshipGroup(
  type: string,
  label: string | null | undefined,
): 'partner' | 'family' | 'other' {
  if (isRelationshipLabel(label)) return typeForLabel(label);
  if (type === 'partner') return 'partner';
  if (type === 'family') return 'family';
  return 'other';
}
