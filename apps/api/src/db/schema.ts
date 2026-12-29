import { index, integer, real, sqliteTable, text, unique, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

// ---------------------------------------------------------------------------
// Personal Fandom Library — Drizzle schema (single source of truth for types)
// ---------------------------------------------------------------------------
// Conventions:
// - id is TEXT holding a UUID string (generated in the app layer with uuid).
// - created_at / updated_at are INTEGER epoch milliseconds (UTC). The app
//   layer sets them explicitly on insert/update; there is no DB default.
// - JSON-valued columns (alt_titles, alt_names, abilities, affiliations,
//   tags, detail) are stored as TEXT containing a JSON string. They use
//   mode: 'json', so Drizzle serializes on insert and parses on select;
//   the .$type() annotation only fixes the TypeScript type. (Phase 2 fix:
//   plain .$type() without mode: 'json' made JSON.stringify inserts
//   untypeable and left selects typed as arrays while actually returning
//   raw strings. DDL is unchanged — still TEXT — so drizzle/0001_init.sql
//   stays in sync.)
// - Rating columns are INTEGER 0-100; the range is validated in the app
//   layer (Zod) in Phase 2, not by a CHECK constraint, so this file and
//   drizzle/0001_init.sql stay exactly in sync.
// - work_types is a fixed vocabulary table (id e.g. 'novel', 'manga') with
//   no timestamps; works.media_type is plain TEXT (no FK) so a work never
//   breaks if a vocabulary row is renamed.
// - activity_logs is append-only, so it has created_at but no updated_at.

// Fresh timestamp columns per table (a column builder must not be shared
// between tables, hence the function instead of a shared object).
function timestamps() {
  return {
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  };
}

export const workTypes = sqliteTable('work_types', {
  id: text('id').primaryKey(),
  label: text('label').notNull(),
});

export const genres = sqliteTable('genres', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  ...timestamps(),
});

export const tags = sqliteTable('tags', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  ...timestamps(),
});

export const works = sqliteTable(
  'works',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    originalTitle: text('original_title'),
    altTitles: text('alt_titles', { mode: 'json' }).$type<string[] | null>(),
    description: text('description').notNull().default(''),
    mediaType: text('media_type').notNull(),
    // Negara asal (v1.8.1, migrasi 0023): slug lib/origin-countries.ts,
    // wajib untuk drama/series (validasi route), NULL = belum diisi.
    originCountry: text('origin_country'),
    status: text('status').notNull(),
    releaseYear: integer('release_year'),
    author: text('author').notNull().default(''),
    artist: text('artist').notNull().default(''),
    studio: text('studio').notNull().default(''),
    publisher: text('publisher').notNull().default(''),
    rating: integer('rating'),
    coverPath: text('cover_path'),
    // Added in migration 0009: known totals for progress %. NULL means
    // "total not known yet" — never a guessed number. The API validates
    // them as integers >= 0 or NULL; GET /api/progress/work/:workId
    // derives progressPercent from the first available current/total
    // pair (chapter, then episode, volume, season).
    totalChapter: integer('total_chapter'),
    totalEpisode: integer('total_episode'),
    totalVolume: integer('total_volume'),
    totalSeason: integer('total_season'),
    // Total halaman buku/novel (v1.7.8). NULL = belum diketahui.
    totalPage: integer('total_page'),
    // Added in migration 0011 ("Pembaruan" v1): the newest chapter /
    // episode a watched source reports. NULL means "not known yet" —
    // never a guessed number. Proposals (update_proposals) carry a
    // new value here; the works row only changes when the user applies
    // one (POST /api/updates/apply).
    latestChapter: integer('latest_chapter'),
    latestEpisode: integer('latest_episode'),
    ...timestamps(),
  },
  (t) => [index('works_media_type_idx').on(t.mediaType), index('works_status_idx').on(t.status)],
);

export const workTags = sqliteTable(
  'work_tags',
  {
    id: text('id').primaryKey(),
    workId: text('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    unique('work_tags_work_tag_unique').on(t.workId, t.tagId),
    index('work_tags_work_id_idx').on(t.workId),
    index('work_tags_tag_id_idx').on(t.tagId),
  ],
);

export const workGenres = sqliteTable(
  'work_genres',
  {
    id: text('id').primaryKey(),
    workId: text('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'cascade' }),
    genreId: text('genre_id')
      .notNull()
      .references(() => genres.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    unique('work_genres_work_genre_unique').on(t.workId, t.genreId),
    index('work_genres_work_id_idx').on(t.workId),
    index('work_genres_genre_id_idx').on(t.genreId),
  ],
);

export const characters = sqliteTable(
  'characters',
  {
    id: text('id').primaryKey(),
    // Nullable: a character can span several works (crossovers, shared
    // universes); the link to a primary work is optional.
    workId: text('work_id').references(() => works.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    altNames: text('alt_names', { mode: 'json' }).$type<string[] | null>(),
    portraitPath: text('portrait_path'),
    description: text('description').notNull().default(''),
    personality: text('personality').notNull().default(''),
    abilities: text('abilities', { mode: 'json' }).$type<string[] | null>(),
    affiliations: text('affiliations', { mode: 'json' }).$type<string[] | null>(),
    firstAppearance: text('first_appearance'),
    // Infobox ala Fandom (v1.7.8). birthDateText teks bebas (karakter
    // fiksi sering hanya tanggal/bulan atau tahun fiksi); status
    // mis. 'Hidup'/'Mati'; species ras/spesies; occupationTitle
    // pekerjaan/gelar. detailImportant 1 = karakter penting (detail
    // lengkap + nama bisa diklik); 0 = pendukung tidak terlalu
    // penting (cukup nama teks biasa, tidak bisa diklik).
    birthDateText: text('birth_date_text'),
    gender: text('gender'),
    ageText: text('age_text'),
    status: text('status'),
    species: text('species'),
    occupationTitle: text('occupation_title'),
    detailImportant: integer('detail_important').notNull().default(0),
    // Karakter favorit (v1.8.4, migrasi 0024): 1 = favorit user,
    // 0 = bukan. Data pribadi — API tidak mengirimkannya di mode
    // publik dan UI favorit hanya ada di build private.
    isFavorite: integer('is_favorite').notNull().default(0),
    ...timestamps(),
  },
  (t) => [index('characters_work_id_idx').on(t.workId), index('characters_name_idx').on(t.name)],
);

// Galeri foto karakter (v1.8.8, migrasi 0027): foto tambahan selain
// portrait utama (characters.portrait_path). Satu baris per foto;
// image_path = path lokal "portraits/<file>" hasil unduhan dari URL
// resmi lewat script apply-character-galleries — TIDAK pernah
// hotlink. source_url = URL halaman sumber, caption = deskripsi
// singkat, sort_order = urutan tampil.
export const characterGalleryImages = sqliteTable(
  'character_gallery_images',
  {
    id: text('id').primaryKey(),
    characterId: text('character_id')
      .notNull()
      .references(() => characters.id, { onDelete: 'cascade' }),
    imagePath: text('image_path').notNull(),
    sourceUrl: text('source_url'),
    /** URL gambar asli — kunci idempoten (lihat migrasi 0027). */
    sourceImageUrl: text('source_image_url'),
    caption: text('caption'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('character_gallery_images_character_id_idx').on(t.characterId)],
);

// Tanda "sudah dicari, tidak ketemu" per butir kekurangan (migrasi
// 0028, aturan upload 19 Des 2026; updated_at ditambah migrasi 0029 —
// note tanda bisa di-refresh lewat PATCH resmi, dan kapan refresh itu
// terjadi tercatat di updated_at): satu baris = satu butir yang
// penambah karya nyatakan sudah dicari tapi tidak ketemu, jadi butir
// itu tidak memblokir penandaan selesai — tapi tetap tercatat dan
// tampil di laporan kelengkapan (accepted). code HANYA dari
// MARKABLE_CODES di lib/completeness.ts; subject_id = id
// karakter/pemeran yang bersangkutan (NULL untuk butir level karya).
export const workCompletenessMarks = sqliteTable(
  'work_completeness_marks',
  {
    id: text('id').primaryKey(),
    workId: text('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    subjectId: text('subject_id'),
    subjectName: text('subject_name'),
    note: text('note'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (t) => [
    index('work_completeness_marks_work_id_idx').on(t.workId),
    uniqueIndex('work_completeness_marks_work_code_subject_unique').on(
      t.workId,
      t.code,
      t.subjectId,
    ),
  ],
);

export const characterRelationships = sqliteTable(
  'character_relationships',
  {
    id: text('id').primaryKey(),
    fromId: text('from_id')
      .notNull()
      .references(() => characters.id, { onDelete: 'cascade' }),
    toId: text('to_id')
      .notNull()
      .references(() => characters.id, { onDelete: 'cascade' }),
    // family | friend | enemy | rival | mentor | student | partner | other
    type: text('type').notNull(),
    // Subtype terstruktur (v1.7.8): wife | husband | concubine |
    // lover | girlfriend | boyfriend | fiancee | fiance | ex |
    // crush_unrequited | affection_unconfirmed | concubine_aspirant |
    // mother | father | sister | brother | cousin | grandchild |
    // grandparent | friend | ally | rival | mentor | other.
    // Label = peran toId terhadap fromId. Lihat lib/relationships.ts.
    // NULL = belum dilabeli (data lama sebelum v1.7.8).
    label: text('label'),
    description: text('description'),
    ...timestamps(),
  },
  (t) => [
    index('character_relationships_from_id_idx').on(t.fromId),
    index('character_relationships_to_id_idx').on(t.toId),
  ],
);

export const characterAppearances = sqliteTable(
  'character_appearances',
  {
    id: text('id').primaryKey(),
    characterId: text('character_id')
      .notNull()
      .references(() => characters.id, { onDelete: 'cascade' }),
    workId: text('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'cascade' }),
    // Role vocabulary: 'main' | 'supporting' | 'npc'. The column is
    // nullable in DDL (since 0001) but migration 0007 backfilled every
    // row to a vocabulary value, the seed inserts a role per character,
    // and the API validates + defaults to 'supporting' — so reads treat
    // NULL as 'supporting'. Enforced in the app layer (Zod), like
    // ratings, not by a CHECK constraint.
    role: text('role'),
    firstAppearance: text('first_appearance'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    unique('character_appearances_character_work_unique').on(t.characterId, t.workId),
    index('character_appearances_character_id_idx').on(t.characterId),
    index('character_appearances_work_id_idx').on(t.workId),
  ],
);

export const universes = sqliteTable(
  'universes',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    workId: text('work_id').references(() => works.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [index('universes_work_id_idx').on(t.workId)],
);

export const locations = sqliteTable(
  'locations',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    universeId: text('universe_id').references(() => universes.id, { onDelete: 'set null' }),
    parentId: text('parent_id').references((): AnySQLiteColumn => locations.id, {
      onDelete: 'set null',
    }),
    workId: text('work_id').references(() => works.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    index('locations_universe_id_idx').on(t.universeId),
    index('locations_parent_id_idx').on(t.parentId),
    index('locations_work_id_idx').on(t.workId),
  ],
);

export const organizations = sqliteTable(
  'organizations',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    // Added in Phase 4 (migration 0003): an organization can belong to a
    // universe directly, mirroring locations.universe_id. Nullable because
    // the seed does not map organizations to universes (NULL there).
    universeId: text('universe_id').references(() => universes.id, { onDelete: 'set null' }),
    parentId: text('parent_id').references((): AnySQLiteColumn => organizations.id, {
      onDelete: 'set null',
    }),
    workId: text('work_id').references(() => works.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [
    index('organizations_universe_id_idx').on(t.universeId),
    index('organizations_parent_id_idx').on(t.parentId),
    index('organizations_work_id_idx').on(t.workId),
  ],
);

export const events = sqliteTable(
  'events',
  {
    id: text('id').primaryKey(),
    universeId: text('universe_id').references(() => universes.id, { onDelete: 'set null' }),
    workId: text('work_id').references(() => works.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    dateText: text('date_text'),
    sortOrder: integer('sort_order').notNull().default(0),
    importance: integer('importance').notNull().default(0),
    // Added in migration 0006: spoiler/source metadata (see wikiPages).
    spoilerLevel: text('spoiler_level').notNull().default('none'),
    sourceChapter: text('source_chapter'),
    sourceEpisode: text('source_episode'),
    sourceUrl: text('source_url'),
    sourceVerification: text('source_verification').notNull().default('unverified'),
    ...timestamps(),
  },
  (t) => [
    index('events_universe_id_idx').on(t.universeId),
    index('events_work_id_idx').on(t.workId),
    index('events_sort_order_idx').on(t.sortOrder),
  ],
);

export const eventParticipants = sqliteTable(
  'event_participants',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id')
      .notNull()
      .references(() => events.id, { onDelete: 'cascade' }),
    characterId: text('character_id')
      .notNull()
      .references(() => characters.id, { onDelete: 'cascade' }),
    role: text('role'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    unique('event_participants_event_character_unique').on(t.eventId, t.characterId),
    index('event_participants_event_id_idx').on(t.eventId),
    index('event_participants_character_id_idx').on(t.characterId),
  ],
);

export const wikiPages = sqliteTable('wiki_pages', {
  id: text('id').primaryKey(),
  // At most one wiki page per work; nullable so standalone pages are
  // possible. Deleting the work deletes its page.
  workId: text('work_id')
    .unique()
    .references(() => works.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  contentMarkdown: text('content_markdown').notNull().default(''),
  // Added in migration 0006: spoiler_level none|mild|major|full;
  // source_verification unverified|canon|official|community|personal|
  // speculation. A page is never presented as canon when its source is
  // speculation — the web UI labels the verification status explicitly.
  spoilerLevel: text('spoiler_level').notNull().default('none'),
  sourceChapter: text('source_chapter'),
  sourceEpisode: text('source_episode'),
  sourceUrl: text('source_url'),
  sourceVerification: text('source_verification').notNull().default('unverified'),
  ...timestamps(),
});

export const notes = sqliteTable(
  'notes',
  {
    id: text('id').primaryKey(),
    // Polymorphic owner: entityType names the table (works, characters,
    // universes, ...) and entityId its row. No FK by design.
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    title: text('title').notNull(),
    bodyMarkdown: text('body_markdown').notNull().default(''),
    tags: text('tags', { mode: 'json' }).$type<string[] | null>(),
    ...timestamps(),
  },
  (t) => [index('notes_entity_idx').on(t.entityType, t.entityId)],
);

export const discussions = sqliteTable(
  'discussions',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    dateText: text('date_text'),
    workId: text('work_id').references(() => works.id, { onDelete: 'set null' }),
    topic: text('topic').notNull().default(''),
    content: text('content').notNull().default(''),
    conclusions: text('conclusions'),
    unresolved: text('unresolved'),
    source: text('source'),
    ...timestamps(),
  },
  (t) => [index('discussions_work_id_idx').on(t.workId)],
);

export const theories = sqliteTable(
  'theories',
  {
    id: text('id').primaryKey(),
    workId: text('work_id').references(() => works.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    body: text('body').notNull().default(''),
    // unconfirmed | confirmed | refuted | open
    status: text('status').notNull().default('open'),
    evidence: text('evidence'),
    counterarguments: text('counterarguments'),
    // Added in migration 0006: spoiler/source metadata (see wikiPages).
    spoilerLevel: text('spoiler_level').notNull().default('none'),
    sourceChapter: text('source_chapter'),
    sourceEpisode: text('source_episode'),
    sourceUrl: text('source_url'),
    sourceVerification: text('source_verification').notNull().default('unverified'),
    ...timestamps(),
  },
  (t) => [index('theories_work_id_idx').on(t.workId), index('theories_status_idx').on(t.status)],
);

export const collections = sqliteTable('collections', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  ...timestamps(),
});

export const collectionItems = sqliteTable(
  'collection_items',
  {
    id: text('id').primaryKey(),
    collectionId: text('collection_id')
      .notNull()
      .references(() => collections.id, { onDelete: 'cascade' }),
    // Polymorphic member: entityType + entityId, no FK by design.
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    // Urutan tampil item (v1.8.1, migrasi 0022): naik/turun dari UI.
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    unique('collection_items_collection_entity_unique').on(
      t.collectionId,
      t.entityType,
      t.entityId,
    ),
    index('collection_items_collection_id_idx').on(t.collectionId),
  ],
);

export const readingProgress = sqliteTable(
  'reading_progress',
  {
    id: text('id').primaryKey(),
    workId: text('work_id')
      .notNull()
      .unique()
      .references(() => works.id, { onDelete: 'cascade' }),
    // planned | reading | watching | completed | paused | dropped | on_hold
    status: text('status').notNull().default('planned'),
    currentChapter: integer('current_chapter'),
    currentEpisode: integer('current_episode'),
    currentVolume: integer('current_volume'),
    currentSeason: integer('current_season'),
    // Halaman terakhir dibaca untuk buku/novel (v1.7.8).
    currentPage: integer('current_page'),
    startedAt: integer('started_at'),
    completedAt: integer('completed_at'),
    rating: integer('rating'),
    notes: text('notes'),
    ...timestamps(),
  },
  (t) => [index('reading_progress_status_idx').on(t.status)],
);

// Added in migration 0006 (append-only: defined after readingProgress).
// progress_history is append-only: one snapshot row per progress change
// (chapter/episode/volume/season/status). Reading a progress row's
// history is newest-first; deleting the progress cascades its history.
export const progressHistory = sqliteTable(
  'progress_history',
  {
    id: text('id').primaryKey(),
    progressId: text('progress_id')
      .notNull()
      .references(() => readingProgress.id, { onDelete: 'cascade' }),
    chapter: integer('chapter'),
    episode: integer('episode'),
    volume: integer('volume'),
    season: integer('season'),
    page: integer('page'),
    status: text('status').notNull(),
    note: text('note'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('progress_history_progress_id_idx').on(t.progressId),
    index('progress_history_created_at_idx').on(t.createdAt),
  ],
);

// Goals are simple targets, no gamification: kind
// chapters_per_week | episodes_per_week | works_per_month | custom,
// period 'week' | 'month'. work_id is optional (a goal can be global).
export const goals = sqliteTable(
  'goals',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull(),
    targetValue: integer('target_value').notNull(),
    period: text('period').notNull().default('week'),
    workId: text('work_id').references(() => works.id, { onDelete: 'set null' }),
    ...timestamps(),
  },
  (t) => [index('goals_kind_idx').on(t.kind)],
);

export const attachments = sqliteTable(
  'attachments',
  {
    id: text('id').primaryKey(),
    // Polymorphic owner: entityType + entityId, no FK by design.
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    fileName: text('file_name').notNull(),
    storedPath: text('stored_path').notNull(),
    mimeType: text('mime_type').notNull().default(''),
    sizeBytes: integer('size_bytes').notNull().default(0),
    ...timestamps(),
  },
  (t) => [index('attachments_entity_idx').on(t.entityType, t.entityId)],
);

export const externalReferences = sqliteTable(
  'external_references',
  {
    id: text('id').primaryKey(),
    // Polymorphic owner: entityType + entityId, no FK by design.
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    label: text('label').notNull(),
    url: text('url').notNull(),
    ...timestamps(),
  },
  (t) => [index('external_references_entity_idx').on(t.entityType, t.entityId)],
);

export const activityLogs = sqliteTable(
  'activity_logs',
  {
    id: text('id').primaryKey(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    detail: text('detail', { mode: 'json' }).$type<Record<string, unknown> | null>(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('activity_logs_entity_idx').on(t.entityType, t.entityId),
    index('activity_logs_created_at_idx').on(t.createdAt),
  ],
);

// ---------------------------------------------------------------------------
// PELY — local assistant (no external AI). Tables added in migration
// 0005_pely.sql. pely_action_logs is the pending-action store: a mutation
// proposed by PELY sits here with status 'pending' until the user confirms
// it via POST /api/pely/chat/confirm; only then is it executed.
// application_settings is a generic key/value store; PELY uses it for the
// 'pely_provider' key ('local' is the only accepted value), and the
// server-synced theme setting uses it for the 'theme' key
// ('dark' | 'light', see routes/settings.ts).
// ---------------------------------------------------------------------------

export const pelyConversations = sqliteTable('pely_conversations', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  ...timestamps(),
});

export const pelyMessages = sqliteTable(
  'pely_messages',
  {
    id: text('id').primaryKey(),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => pelyConversations.id, { onDelete: 'cascade' }),
    // 'user' | 'pely'
    role: text('role').notNull(),
    content: text('content').notNull(),
    // JSON string of { label, href }[] (nullable).
    linksJson: text('links_json'),
    intent: text('intent'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('pely_messages_conversation_id_idx').on(t.conversationId)],
);

export const pelyActionLogs = sqliteTable(
  'pely_action_logs',
  {
    id: text('id').primaryKey(),
    conversationId: text('conversation_id').references(() => pelyConversations.id, {
      onDelete: 'cascade',
    }),
    // Intent that produced the action, e.g. 'CREATE_NOTE'.
    action: text('action').notNull(),
    summary: text('summary').notNull(),
    // JSON string of the validated mutation payload (nullable).
    payloadJson: text('payload_json'),
    // 'pending' | 'executed' | 'cancelled'
    status: text('status').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('pely_action_logs_conversation_id_idx').on(t.conversationId),
    index('pely_action_logs_status_idx').on(t.status),
  ],
);

export const applicationSettings = sqliteTable('application_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

// ---------------------------------------------------------------------------
// "Pembaruan" v1 — update watchlist + proposals (migration 0011).
// A watchlist row says "check this work on this source"; an
// update_proposals row is one detected difference (field old -> new)
// waiting for the user to apply or reject it. Nothing is applied
// automatically. source is 'mangadex' | 'jikan' | 'anilist'; field is
// 'latest_chapter' | 'latest_episode' | 'status' | 'total_chapter' |
// 'total_episode' | 'cover'; proposal status is
// 'pending' | 'applied' | 'rejected'. is_ending marks a status
// proposal whose new value is 'completed'. Vocabularies are enforced
// in the app layer (Zod), like ratings — see routes/updates.ts.
// ---------------------------------------------------------------------------

export const watchlist = sqliteTable(
  'watchlist',
  {
    id: text('id').primaryKey(),
    workId: text('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    externalId: text('external_id').notNull(),
    sourceUrl: text('source_url'),
    ...timestamps(),
  },
  (t) => [
    unique('watchlist_work_source_unique').on(t.workId, t.source),
    index('watchlist_work_id_idx').on(t.workId),
  ],
);

export const updateProposals = sqliteTable(
  'update_proposals',
  {
    id: text('id').primaryKey(),
    workId: text('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'cascade' }),
    watchlistId: text('watchlist_id').references(() => watchlist.id, {
      onDelete: 'set null',
    }),
    field: text('field').notNull(),
    oldValue: text('old_value'),
    newValue: text('new_value').notNull(),
    source: text('source').notNull(),
    sourceUrl: text('source_url'),
    status: text('status').notNull().default('pending'),
    isEnding: integer('is_ending').notNull().default(0),
    detectedAt: integer('detected_at').notNull(),
    decidedAt: integer('decided_at'),
    ...timestamps(),
  },
  (t) => [
    index('update_proposals_work_id_idx').on(t.workId),
    index('update_proposals_status_idx').on(t.status),
    index('update_proposals_detected_at_idx').on(t.detectedAt),
  ],
);

// ---------------------------------------------------------------------------
// Arsip chapter sync (migration 0012). One row links one Arsip comic id
// to one PFL work (both UNIQUE), so a chapter push from Arsip always
// lands on the same work even if the title it sends changes. PFL stores
// only the link; it never talks to Supabase — the Arsip client initiates
// the sync while on Tailscale (see routes/arsip-sync.ts).
// ---------------------------------------------------------------------------

export const arsipSyncLinks = sqliteTable(
  'arsip_sync_links',
  {
    id: text('id').primaryKey(),
    arsipComicId: text('arsip_comic_id').notNull().unique(),
    workId: text('work_id')
      .notNull()
      .unique()
      .references(() => works.id, { onDelete: 'cascade' }),
    ...timestamps(),
  },
  (t) => [index('arsip_sync_links_work_id_idx').on(t.workId)],
);

// ---------------------------------------------------------------------------
// Arsip refresh proposals (migration 0013). One row per Arsip comic a
// refresh proposes to add or change — kind 'add' | 'update' |
// 'conflict' (see docs/ARSIP_REFRESH.md for the AND merge rule).
// old_* is the PFL side, new_* is the Arsip side; the refresh itself
// never applies anything. work_id is NULL for 'add' proposals until
// the work is created by applying one.
// ---------------------------------------------------------------------------

export const arsipSyncProposals = sqliteTable(
  'arsip_sync_proposals',
  {
    id: text('id').primaryKey(),
    arsipComicId: text('arsip_comic_id').notNull(),
    workId: text('work_id').references(() => works.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    kind: text('kind').notNull(),
    oldChapter: integer('old_chapter'),
    newChapter: integer('new_chapter'),
    oldCoverPath: text('old_cover_path'),
    newCoverUrl: text('new_cover_url'),
    oldStatus: text('old_status'),
    newStatus: text('new_status'),
    // v1.6.2: full-data fields. Description is plain text; genres and
    // links are JSON strings (genres: string[], links:
    // { label, url }[]). NULL means "not carried by this proposal".
    // old_* is the PFL side (update/conflict diff), new_* is Arsip.
    newDescription: text('new_description'),
    oldDescription: text('old_description'),
    newGenres: text('new_genres'),
    oldGenres: text('old_genres'),
    newLinks: text('new_links'),
    oldLinks: text('old_links'),
    // v1.6.3: last apply failure message for a still-pending
    // proposal (NULL = never failed). Set on apply failure (single
    // or apply-all), cleared on apply/reject, and a proposal rebuilt
    // by refresh starts NULL again. Shown on the proposal card so
    // the reason survives a reload.
    lastError: text('last_error'),
    // v1.7.6: hasil cek kesehatan link (JSON string: { url:
    // { status, reason } } per URL di newLinks), dihitung saat
    // Refresh; NULL = belum dicek. Ditampilkan di kartu proposal.
    linkHealth: text('link_health'),
    // v1.7.0: rating (skala 0–100, sama seperti works.rating).
    // old_* is the PFL side, new_* is the Arsip side (0–5 dikali 20);
    // NULL means "proposal ini tidak membawa perubahan rating".
    oldRating: integer('old_rating'),
    newRating: integer('new_rating'),
    arsipUpdatedAt: integer('arsip_updated_at'),
    pflUpdatedAt: integer('pfl_updated_at'),
    status: text('status').notNull().default('pending'),
    decidedAt: integer('decided_at'),
    ...timestamps(),
  },
  (t) => [
    index('arsip_sync_proposals_arsip_comic_id_idx').on(t.arsipComicId),
    index('arsip_sync_proposals_status_idx').on(t.status),
    index('arsip_sync_proposals_work_id_idx').on(t.workId),
  ],
);

// ---------------------------------------------------------------------------
// Pemeran / cast drama (v1.7.0)
// ---------------------------------------------------------------------------
// persons: satu baris per aktor. Dikenali TMDB id-nya (tmdb_id,
// UNIQUE) dan/atau MyDramaList id-nya (mdl_id, UNIQUE) — MDL adalah
// sumber UTAMA (HTML publik, tanpa key/login), TMDB hanya cadangan
// opsional. Migrasi 0016 sempat memaksa minimal satu id terisi
// (CHECK); migrasi 0017 menghapus CHECK itu supaya orang yang
// ditambah manual tanpa link MDL (upsert by nama) tetap bisa
// disimpan — kedua id boleh NULL untuk entri manual.
// profile_path adalah path relatif "portraits/<file>" (foto diunduh
// ke storage lokal, seperti cover di covers/) atau NULL kalau foto
// tidak ada / gagal diunduh. biography boleh NULL (MDL tidak selalu
// punya).
export const persons = sqliteTable(
  'persons',
  {
    id: text('id').primaryKey(),
    tmdbId: integer('tmdb_id').unique(),
    mdlId: integer('mdl_id').unique(),
    name: text('name').notNull(),
    profilePath: text('profile_path'),
    biography: text('biography'),
    // Infobox aktor (v1.7.8): birthDate ISO YYYY-MM-DD (hanya bila
    // terverifikasi), birthPlace, nationality, occupation, altNames
    // (nama lain/panggung). detailImportant 1 = pemeran penting
    // (detail lengkap + nama bisa diklik + ikut backfill bio);
    // 0 = pendukung tidak terlalu penting (nama teks biasa saja).
    birthDate: text('birth_date'),
    birthPlace: text('birth_place'),
    nationality: text('nationality'),
    occupation: text('occupation'),
    altNames: text('alt_names', { mode: 'json' }).$type<string[] | null>(),
    detailImportant: integer('detail_important').notNull().default(0),
    // Pemeran favorit (v1.8.6): 1 = favorit user (privat saja),
    // 0 = bukan. Pola yang sama seperti characters.is_favorite
    // (migrasi 0024, v1.8.4).
    isFavorite: integer('is_favorite').notNull().default(0),
    ...timestamps(),
  },
  (t) => [index('persons_tmdb_id_idx').on(t.tmdbId), index('persons_mdl_id_idx').on(t.mdlId)],
);

// work_cast: siapa memerankan siapa di karya mana. order_index
// adalah urutan billing TMDB (0 = pemeran utama); entri manual
// menempel di akhir (max + 1). role ('main' | 'support' | 'guest',
// default 'support', migrasi 0017) adalah peran menurut sumber /
// pengetik. Satu orang bisa memerankan beberapa karakter di karya
// yang sama, jadi uniknya (work, person, character).
export const workCast = sqliteTable(
  'work_cast',
  {
    id: text('id').primaryKey(),
    workId: text('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'cascade' }),
    personId: text('person_id')
      .notNull()
      .references(() => persons.id, { onDelete: 'cascade' }),
    characterName: text('character_name').notNull(),
    role: text('role').notNull().default('support'),
    orderIndex: integer('order_index').notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    unique('work_cast_work_person_character_unique').on(t.workId, t.personId, t.characterName),
    index('work_cast_work_id_idx').on(t.workId),
    index('work_cast_person_id_idx').on(t.personId),
  ],
);

// person_credits: filmografi EKSTERNAL per orang — maks 40
// teratas per orang (v1.8.6; dulu 20). Filmografi karya LIBRARY
// tidak disimpan di sini: GET /api/persons/:id menggabungkan
// tabel ini dengan work_cast saat dibaca (lib/filmography.ts),
// jadi cast library selalu tampil tanpa perlu diduplikasi.
// Urut seperti di sumber (MDL: terbaru dulu; TMDB: popularitas).
// `source` ('mydramalist' | 'tmdb' | 'manual') + `external_show_id`
// (id acara di sumber itu). poster_path adalah path poster TMDB ("/abc.jpg"),
// TIDAK diunduh; untuk kredit MDL poster_path selalu NULL (tidak
// hotlink gambar MDL — hanya judul + karakter + tahun).
// v1.8.6 (migrasi 0026): poster_local_path = path lokal
// "covers/<file>" hasil unduhan poster MDL/TMDB lewat script
// apply-person-credits — inilah yang ditampilkan kartu filmografi,
// bukan poster_path mentah (tidak pernah hotlink). ratings_json =
// JSON array [{source, value, scale}] rating multi-sumber per
// judul (mis. MyDramaList + TMDB). Keduanya NULL-able: baris lama
// tetap valid, script backfill yang mengisinya.
export const personCredits = sqliteTable(
  'person_credits',
  {
    id: text('id').primaryKey(),
    personId: text('person_id')
      .notNull()
      .references(() => persons.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    externalShowId: integer('external_show_id').notNull(),
    mediaType: text('media_type').notNull(),
    title: text('title').notNull(),
    character: text('character'),
    year: integer('year'),
    posterPath: text('poster_path'),
    posterLocalPath: text('poster_local_path'),
    ratingsJson: text('ratings_json'),
    ...timestamps(),
  },
  (t) => [
    unique('person_credits_person_source_show_unique').on(t.personId, t.source, t.externalShowId),
    index('person_credits_person_id_idx').on(t.personId),
  ],
);

// person_social_links: tautan media sosial per orang (v1.7.4) —
// Instagram, Weibo, Douyin, Xiaohongshu, X, TikTok, YouTube, atau
// 'other'. Diisi manual lewat UI halaman orang (mode privat); TIDAK
// ada fetch otomatis — user mengetik URL-nya dan mencentang
// "terverifikasi" hanya untuk akun resmi yang sudah dicek (bukan akun
// fans). platform divalidasi di app layer (Zod), bukan CHECK.
// verified INTEGER 0/1. Unique (person, platform, url).
export const personSocialLinks = sqliteTable(
  'person_social_links',
  {
    id: text('id').primaryKey(),
    personId: text('person_id')
      .notNull()
      .references(() => persons.id, { onDelete: 'cascade' }),
    platform: text('platform').notNull(),
    handle: text('handle'),
    url: text('url').notNull(),
    verified: integer('verified').notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    unique('person_social_links_person_platform_url_unique').on(t.personId, t.platform, t.url),
    index('person_social_links_person_id_idx').on(t.personId),
  ],
);

// ---------------------------------------------------------------------------
// Multi-sumber rating (v1.7.6)
// ---------------------------------------------------------------------------
// work_external_ratings: rating dari sumber luar per karya.
// - Otomatis (manual = 0): TMDB (opsional, butuh key), AniList,
//   Jikan/MAL, MangaDex — di-fetch lewat POST
//   /api/works/:id/ratings/refresh, READ-ONLY (tidak bisa diedit/
//   dihapus manual; hanya berubah lewat fetch ulang).
// - Manual (manual = 1): Netflix, WeTV, MyDramaList, Webtoon,
//   lainnya — diketik user lewat form (sumber, nilai, skala, URL);
//   BOLEH diedit/dihapus. Netflix TIDAK terhubung API apa pun: rating
//   dicari user lalu diketik manual + URL sumbernya (keputusan user).
// value REAL dalam skala `scale` (mis. 8.6 dari 10, 92 dari 100);
// url wajib. Unique (work_id, source, url) membuat fetch otomatis
// meng-upsert baris yang sama, bukan menumpuk duplikat. Rating
// personal TIDAK ada di sini — tetap works.rating 0–100 (bintang
// 1–5 dikali 20), satu sumber kebenaran dengan rating Arsip.
export const workExternalRatings = sqliteTable(
  'work_external_ratings',
  {
    id: text('id').primaryKey(),
    workId: text('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    value: real('value').notNull(),
    scale: real('scale').notNull(),
    url: text('url').notNull(),
    manual: integer('manual').notNull().default(0),
    fetchedAt: integer('fetched_at').notNull(),
    ...timestamps(),
  },
  (t) => [
    unique('work_external_ratings_work_source_url_unique').on(t.workId, t.source, t.url),
    index('work_external_ratings_work_id_idx').on(t.workId),
  ],
);

// rating_history: riwayat perubahan nilai rating per karya (log
// rating di bawah bagian rating halaman karya). kind 'personal'
// (source NULL, skala 100) | 'external' (source = nama sumber,
// skala baris eksternalnya). old_value NULL = sebelumnya kosong,
// new_value NULL = dihapus. actor: 'pengguna' (edit UI), 'Arsip
// Refresh' (apply proposal), 'fetch' (fetch otomatis). Baris HANYA
// ditulis saat nilai berubah — fetch yang nilainya sama tidak
// menulis log. Append-only seperti activity_logs.
export const ratingHistory = sqliteTable(
  'rating_history',
  {
    id: text('id').primaryKey(),
    workId: text('work_id')
      .notNull()
      .references(() => works.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    source: text('source'),
    oldValue: real('old_value'),
    newValue: real('new_value'),
    scale: real('scale'),
    actor: text('actor').notNull().default('pengguna'),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [
    index('rating_history_work_id_idx').on(t.workId),
    index('rating_history_created_at_idx').on(t.createdAt),
  ],
);

// ---------------------------------------------------------------------------
// Inferred row types (select / insert)
// ---------------------------------------------------------------------------

export type WorkType = typeof workTypes.$inferSelect;
export type NewWorkType = typeof workTypes.$inferInsert;
export type Genre = typeof genres.$inferSelect;
export type NewGenre = typeof genres.$inferInsert;
export type Tag = typeof tags.$inferSelect;
export type NewTag = typeof tags.$inferInsert;
export type Work = typeof works.$inferSelect;
export type NewWork = typeof works.$inferInsert;
export type WorkTag = typeof workTags.$inferSelect;
export type NewWorkTag = typeof workTags.$inferInsert;
export type WorkGenre = typeof workGenres.$inferSelect;
export type NewWorkGenre = typeof workGenres.$inferInsert;
export type Character = typeof characters.$inferSelect;
export type NewCharacter = typeof characters.$inferInsert;
export type CharacterRelationship = typeof characterRelationships.$inferSelect;
export type NewCharacterRelationship = typeof characterRelationships.$inferInsert;
export type CharacterAppearance = typeof characterAppearances.$inferSelect;
export type NewCharacterAppearance = typeof characterAppearances.$inferInsert;
export type Universe = typeof universes.$inferSelect;
export type NewUniverse = typeof universes.$inferInsert;
export type Location = typeof locations.$inferSelect;
export type NewLocation = typeof locations.$inferInsert;
export type Organization = typeof organizations.$inferSelect;
export type NewOrganization = typeof organizations.$inferInsert;
export type Event = typeof events.$inferSelect;
export type NewEvent = typeof events.$inferInsert;
export type EventParticipant = typeof eventParticipants.$inferSelect;
export type NewEventParticipant = typeof eventParticipants.$inferInsert;
export type WikiPage = typeof wikiPages.$inferSelect;
export type NewWikiPage = typeof wikiPages.$inferInsert;
export type Note = typeof notes.$inferSelect;
export type NewNote = typeof notes.$inferInsert;
export type Discussion = typeof discussions.$inferSelect;
export type NewDiscussion = typeof discussions.$inferInsert;
export type Theory = typeof theories.$inferSelect;
export type NewTheory = typeof theories.$inferInsert;
export type Collection = typeof collections.$inferSelect;
export type NewCollection = typeof collections.$inferInsert;
export type CollectionItem = typeof collectionItems.$inferSelect;
export type NewCollectionItem = typeof collectionItems.$inferInsert;
export type ReadingProgress = typeof readingProgress.$inferSelect;
export type NewReadingProgress = typeof readingProgress.$inferInsert;
export type ProgressHistory = typeof progressHistory.$inferSelect;
export type NewProgressHistory = typeof progressHistory.$inferInsert;
export type Goal = typeof goals.$inferSelect;
export type NewGoal = typeof goals.$inferInsert;
export type Attachment = typeof attachments.$inferSelect;
export type NewAttachment = typeof attachments.$inferInsert;
export type ExternalReference = typeof externalReferences.$inferSelect;
export type NewExternalReference = typeof externalReferences.$inferInsert;
export type ActivityLog = typeof activityLogs.$inferSelect;
export type NewActivityLog = typeof activityLogs.$inferInsert;
export type PelyConversation = typeof pelyConversations.$inferSelect;
export type NewPelyConversation = typeof pelyConversations.$inferInsert;
export type PelyMessage = typeof pelyMessages.$inferSelect;
export type NewPelyMessage = typeof pelyMessages.$inferInsert;
export type PelyActionLog = typeof pelyActionLogs.$inferSelect;
export type NewPelyActionLog = typeof pelyActionLogs.$inferInsert;
export type ApplicationSetting = typeof applicationSettings.$inferSelect;
export type NewApplicationSetting = typeof applicationSettings.$inferInsert;
export type WatchlistEntry = typeof watchlist.$inferSelect;
export type NewWatchlistEntry = typeof watchlist.$inferInsert;
export type UpdateProposal = typeof updateProposals.$inferSelect;
export type NewUpdateProposal = typeof updateProposals.$inferInsert;
export type ArsipSyncLink = typeof arsipSyncLinks.$inferSelect;
export type NewArsipSyncLink = typeof arsipSyncLinks.$inferInsert;
export type ArsipSyncProposal = typeof arsipSyncProposals.$inferSelect;
export type NewArsipSyncProposal = typeof arsipSyncProposals.$inferInsert;
export type Person = typeof persons.$inferSelect;
export type NewPerson = typeof persons.$inferInsert;
export type PersonSocialLink = typeof personSocialLinks.$inferSelect;
export type NewPersonSocialLink = typeof personSocialLinks.$inferInsert;
export type WorkCast = typeof workCast.$inferSelect;
export type NewWorkCast = typeof workCast.$inferInsert;
export type PersonCredit = typeof personCredits.$inferSelect;
export type NewPersonCredit = typeof personCredits.$inferInsert;
export type CharacterGalleryImage = typeof characterGalleryImages.$inferSelect;
export type NewCharacterGalleryImage = typeof characterGalleryImages.$inferInsert;
export type WorkCompletenessMark = typeof workCompletenessMarks.$inferSelect;
export type NewWorkCompletenessMark = typeof workCompletenessMarks.$inferInsert;
export type WorkExternalRating = typeof workExternalRatings.$inferSelect;
export type NewWorkExternalRating = typeof workExternalRatings.$inferInsert;
export type RatingHistory = typeof ratingHistory.$inferSelect;
export type NewRatingHistory = typeof ratingHistory.$inferInsert;
