-- Personal Fandom Library — initial schema (Phase 1).
-- Mirrors apps/api/src/db/schema.ts exactly: same tables, columns, types,
-- defaults, foreign keys, unique constraints and index names.
-- All ids are TEXT (UUID strings); timestamps are INTEGER epoch ms (UTC).
-- JSON-valued columns (alt_titles, alt_names, abilities, affiliations,
-- tags, detail) are stored as TEXT containing a JSON string.

CREATE TABLE IF NOT EXISTS work_types (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS genres (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS works (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  original_title TEXT,
  alt_titles TEXT,
  description TEXT NOT NULL DEFAULT '',
  media_type TEXT NOT NULL,
  status TEXT NOT NULL,
  release_year INTEGER,
  author TEXT NOT NULL DEFAULT '',
  artist TEXT NOT NULL DEFAULT '',
  studio TEXT NOT NULL DEFAULT '',
  publisher TEXT NOT NULL DEFAULT '',
  rating INTEGER,
  cover_path TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS works_media_type_idx ON works (media_type);
CREATE INDEX IF NOT EXISTS works_status_idx ON works (status);

CREATE TABLE IF NOT EXISTS work_tags (
  id TEXT PRIMARY KEY,
  work_id TEXT NOT NULL REFERENCES works (id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tags (id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  UNIQUE (work_id, tag_id)
);
CREATE INDEX IF NOT EXISTS work_tags_work_id_idx ON work_tags (work_id);
CREATE INDEX IF NOT EXISTS work_tags_tag_id_idx ON work_tags (tag_id);

CREATE TABLE IF NOT EXISTS characters (
  id TEXT PRIMARY KEY,
  work_id TEXT REFERENCES works (id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  alt_names TEXT,
  portrait_path TEXT,
  description TEXT NOT NULL DEFAULT '',
  personality TEXT NOT NULL DEFAULT '',
  abilities TEXT,
  affiliations TEXT,
  first_appearance TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS characters_work_id_idx ON characters (work_id);
CREATE INDEX IF NOT EXISTS characters_name_idx ON characters (name);

CREATE TABLE IF NOT EXISTS character_relationships (
  id TEXT PRIMARY KEY,
  from_id TEXT NOT NULL REFERENCES characters (id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES characters (id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  description TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS character_relationships_from_id_idx ON character_relationships (from_id);
CREATE INDEX IF NOT EXISTS character_relationships_to_id_idx ON character_relationships (to_id);

CREATE TABLE IF NOT EXISTS character_appearances (
  id TEXT PRIMARY KEY,
  character_id TEXT NOT NULL REFERENCES characters (id) ON DELETE CASCADE,
  work_id TEXT NOT NULL REFERENCES works (id) ON DELETE CASCADE,
  role TEXT,
  first_appearance TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (character_id, work_id)
);
CREATE INDEX IF NOT EXISTS character_appearances_character_id_idx ON character_appearances (character_id);
CREATE INDEX IF NOT EXISTS character_appearances_work_id_idx ON character_appearances (work_id);

CREATE TABLE IF NOT EXISTS universes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  work_id TEXT REFERENCES works (id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS universes_work_id_idx ON universes (work_id);

CREATE TABLE IF NOT EXISTS locations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  universe_id TEXT REFERENCES universes (id) ON DELETE SET NULL,
  parent_id TEXT REFERENCES locations (id) ON DELETE SET NULL,
  work_id TEXT REFERENCES works (id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS locations_universe_id_idx ON locations (universe_id);
CREATE INDEX IF NOT EXISTS locations_parent_id_idx ON locations (parent_id);
CREATE INDEX IF NOT EXISTS locations_work_id_idx ON locations (work_id);

CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  parent_id TEXT REFERENCES organizations (id) ON DELETE SET NULL,
  work_id TEXT REFERENCES works (id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS organizations_parent_id_idx ON organizations (parent_id);
CREATE INDEX IF NOT EXISTS organizations_work_id_idx ON organizations (work_id);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  universe_id TEXT REFERENCES universes (id) ON DELETE SET NULL,
  work_id TEXT REFERENCES works (id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  date_text TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  importance INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS events_universe_id_idx ON events (universe_id);
CREATE INDEX IF NOT EXISTS events_work_id_idx ON events (work_id);
CREATE INDEX IF NOT EXISTS events_sort_order_idx ON events (sort_order);

CREATE TABLE IF NOT EXISTS event_participants (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  character_id TEXT NOT NULL REFERENCES characters (id) ON DELETE CASCADE,
  role TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (event_id, character_id)
);
CREATE INDEX IF NOT EXISTS event_participants_event_id_idx ON event_participants (event_id);
CREATE INDEX IF NOT EXISTS event_participants_character_id_idx ON event_participants (character_id);

CREATE TABLE IF NOT EXISTS wiki_pages (
  id TEXT PRIMARY KEY,
  work_id TEXT UNIQUE REFERENCES works (id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content_markdown TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body_markdown TEXT NOT NULL DEFAULT '',
  tags TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS notes_entity_idx ON notes (entity_type, entity_id);

CREATE TABLE IF NOT EXISTS discussions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  date_text TEXT,
  work_id TEXT REFERENCES works (id) ON DELETE SET NULL,
  topic TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  conclusions TEXT,
  unresolved TEXT,
  source TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS discussions_work_id_idx ON discussions (work_id);

CREATE TABLE IF NOT EXISTS theories (
  id TEXT PRIMARY KEY,
  work_id TEXT REFERENCES works (id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  evidence TEXT,
  counterarguments TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS theories_work_id_idx ON theories (work_id);
CREATE INDEX IF NOT EXISTS theories_status_idx ON theories (status);

CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS collection_items (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL REFERENCES collections (id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (collection_id, entity_type, entity_id)
);
CREATE INDEX IF NOT EXISTS collection_items_collection_id_idx ON collection_items (collection_id);

CREATE TABLE IF NOT EXISTS reading_progress (
  id TEXT PRIMARY KEY,
  work_id TEXT NOT NULL UNIQUE REFERENCES works (id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'planned',
  current_chapter INTEGER,
  current_episode INTEGER,
  current_volume INTEGER,
  current_season INTEGER,
  started_at INTEGER,
  completed_at INTEGER,
  rating INTEGER,
  notes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reading_progress_status_idx ON reading_progress (status);

CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  stored_path TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT '',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS attachments_entity_idx ON attachments (entity_type, entity_id);

CREATE TABLE IF NOT EXISTS external_references (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  label TEXT NOT NULL,
  url TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS external_references_entity_idx ON external_references (entity_type, entity_id);

CREATE TABLE IF NOT EXISTS activity_logs (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  detail TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS activity_logs_entity_idx ON activity_logs (entity_type, entity_id);
CREATE INDEX IF NOT EXISTS activity_logs_created_at_idx ON activity_logs (created_at);
