import { index, integer, sqliteTable, text, unique } from 'drizzle-orm/sqlite-core';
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
    status: text('status').notNull(),
    releaseYear: integer('release_year'),
    author: text('author').notNull().default(''),
    artist: text('artist').notNull().default(''),
    studio: text('studio').notNull().default(''),
    publisher: text('publisher').notNull().default(''),
    rating: integer('rating'),
    coverPath: text('cover_path'),
    ...timestamps(),
  },
  (t) => [
    index('works_media_type_idx').on(t.mediaType),
    index('works_status_idx').on(t.status),
  ],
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
    ...timestamps(),
  },
  (t) => [
    index('characters_work_id_idx').on(t.workId),
    index('characters_name_idx').on(t.name),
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
    parentId: text('parent_id').references((): AnySQLiteColumn => locations.id, { onDelete: 'set null' }),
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
    parentId: text('parent_id').references((): AnySQLiteColumn => organizations.id, { onDelete: 'set null' }),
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
    ...timestamps(),
  },
  (t) => [
    index('theories_work_id_idx').on(t.workId),
    index('theories_status_idx').on(t.status),
  ],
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
    startedAt: integer('started_at'),
    completedAt: integer('completed_at'),
    rating: integer('rating'),
    notes: text('notes'),
    ...timestamps(),
  },
  (t) => [index('reading_progress_status_idx').on(t.status)],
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
export type Attachment = typeof attachments.$inferSelect;
export type NewAttachment = typeof attachments.$inferInsert;
export type ExternalReference = typeof externalReferences.$inferSelect;
export type NewExternalReference = typeof externalReferences.$inferInsert;
export type ActivityLog = typeof activityLogs.$inferSelect;
export type NewActivityLog = typeof activityLogs.$inferInsert;
