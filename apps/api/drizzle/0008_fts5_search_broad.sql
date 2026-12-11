-- Personal Fandom Library — widen the FTS5 search index (Phase 6 follow-up).
--
-- Migration 0004 indexed only five entity types (work, character, wiki,
-- note, theory). Universes, locations, organizations, discussions and
-- events were not searchable at all: GET /api/search rejected those types
-- with 400. This migration adds the same trigger trio (INSERT / UPDATE /
-- DELETE) plus a backfill for each of the five missing tables, following
-- the exact pattern of 0004. The index stays index-only: no schema.ts
-- change (search_fts is not a Drizzle entity), and routes/search.ts reads
-- it through the raw node:sqlite handle.
--
-- Title/body mapping (same rule as 0004 — the row's own title/name and
-- its main body text):
-- - universes: name / description
-- - locations: name / description
-- - organizations: name / description
-- - discussions: title / content
-- - events: title / description
--
-- Backfill is a no-op for the new types on a fresh database (the seed
-- runs after migrate, so the triggers index those rows as inserted).
-- Re-running is safe only via the _migrations guard (each file runs
-- once); the backfill itself inserts only the five new entity types,
-- so it can never duplicate the 0004 rows.

-- universes ---------------------------------------------------------------
CREATE TRIGGER universes_search_ai AFTER INSERT ON universes BEGIN
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('universe', NEW.id, NEW.name, NEW.description);
END;

CREATE TRIGGER universes_search_ad AFTER DELETE ON universes BEGIN
  DELETE FROM search_fts WHERE entity_type = 'universe' AND entity_id = OLD.id;
END;

CREATE TRIGGER universes_search_au AFTER UPDATE ON universes BEGIN
  DELETE FROM search_fts WHERE entity_type = 'universe' AND entity_id = OLD.id;
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('universe', NEW.id, NEW.name, NEW.description);
END;

-- locations ---------------------------------------------------------------
CREATE TRIGGER locations_search_ai AFTER INSERT ON locations BEGIN
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('location', NEW.id, NEW.name, NEW.description);
END;

CREATE TRIGGER locations_search_ad AFTER DELETE ON locations BEGIN
  DELETE FROM search_fts WHERE entity_type = 'location' AND entity_id = OLD.id;
END;

CREATE TRIGGER locations_search_au AFTER UPDATE ON locations BEGIN
  DELETE FROM search_fts WHERE entity_type = 'location' AND entity_id = OLD.id;
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('location', NEW.id, NEW.name, NEW.description);
END;

-- organizations -----------------------------------------------------------
CREATE TRIGGER organizations_search_ai AFTER INSERT ON organizations BEGIN
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('organization', NEW.id, NEW.name, NEW.description);
END;

CREATE TRIGGER organizations_search_ad AFTER DELETE ON organizations BEGIN
  DELETE FROM search_fts WHERE entity_type = 'organization' AND entity_id = OLD.id;
END;

CREATE TRIGGER organizations_search_au AFTER UPDATE ON organizations BEGIN
  DELETE FROM search_fts WHERE entity_type = 'organization' AND entity_id = OLD.id;
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('organization', NEW.id, NEW.name, NEW.description);
END;

-- discussions -------------------------------------------------------------
CREATE TRIGGER discussions_search_ai AFTER INSERT ON discussions BEGIN
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('discussion', NEW.id, NEW.title, NEW.content);
END;

CREATE TRIGGER discussions_search_ad AFTER DELETE ON discussions BEGIN
  DELETE FROM search_fts WHERE entity_type = 'discussion' AND entity_id = OLD.id;
END;

CREATE TRIGGER discussions_search_au AFTER UPDATE ON discussions BEGIN
  DELETE FROM search_fts WHERE entity_type = 'discussion' AND entity_id = OLD.id;
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('discussion', NEW.id, NEW.title, NEW.content);
END;

-- events ------------------------------------------------------------------
CREATE TRIGGER events_search_ai AFTER INSERT ON events BEGIN
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('event', NEW.id, NEW.title, NEW.description);
END;

CREATE TRIGGER events_search_ad AFTER DELETE ON events BEGIN
  DELETE FROM search_fts WHERE entity_type = 'event' AND entity_id = OLD.id;
END;

CREATE TRIGGER events_search_au AFTER UPDATE ON events BEGIN
  DELETE FROM search_fts WHERE entity_type = 'event' AND entity_id = OLD.id;
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('event', NEW.id, NEW.title, NEW.description);
END;

-- Backfill for rows that predate this migration (no-op on a fresh DB).
INSERT INTO search_fts (entity_type, entity_id, title, body)
SELECT 'universe', id, name, description FROM universes
UNION ALL
SELECT 'location', id, name, description FROM locations
UNION ALL
SELECT 'organization', id, name, description FROM organizations
UNION ALL
SELECT 'discussion', id, title, content FROM discussions
UNION ALL
SELECT 'event', id, title, description FROM events;
