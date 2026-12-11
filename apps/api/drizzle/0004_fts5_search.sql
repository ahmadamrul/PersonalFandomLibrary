-- Personal Fandom Library — Phase 6: global search index (FTS5).
--
-- One FTS5 virtual table, `search_fts`, indexes the five searchable
-- entity types: works (title + description), characters (name +
-- description), wiki_pages (title + content_markdown), notes (title +
-- body_markdown) and theories (title + body).
--
-- Design:
-- - `entity_type` / `entity_id` are UNINDEXED: they are never searched
--   themselves, they only identify which row a match belongs to, so the
--   API can filter by type and link a hit back to its source row.
-- - `title` and `body` are the indexed columns, tokenized with the
--   default unicode61 tokenizer (case-insensitive, Unicode-aware).
-- - DB-level AFTER INSERT / UPDATE / DELETE triggers on each source
--   table keep the index in sync, so rows written by Drizzle, the seed,
--   or any later writer are indexed the same way — the API never has to
--   remember to update the index.
-- - The backfill INSERT ... SELECT at the end populates the index for
--   rows that already exist when this migration runs (e.g. a database
--   seeded before Phase 6). On a fresh database it inserts nothing and
--   the triggers index the seed rows as they are inserted.
-- - No schema.ts change: search_fts is an index-only structure, not a
--   Drizzle entity; the search route reads it through the raw
--   node:sqlite handle (see routes/search.ts).
-- - Verified against node:sqlite on this VM (Node 24): FTS5, MATCH,
--   snippet() and bm25() all work — no LIKE fallback is in use.

CREATE VIRTUAL TABLE search_fts USING fts5(
  entity_type UNINDEXED,
  entity_id UNINDEXED,
  title,
  body,
  tokenize='unicode61'
);

-- works -------------------------------------------------------------------
CREATE TRIGGER works_search_ai AFTER INSERT ON works BEGIN
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('work', NEW.id, NEW.title, NEW.description);
END;

CREATE TRIGGER works_search_ad AFTER DELETE ON works BEGIN
  DELETE FROM search_fts WHERE entity_type = 'work' AND entity_id = OLD.id;
END;

CREATE TRIGGER works_search_au AFTER UPDATE ON works BEGIN
  DELETE FROM search_fts WHERE entity_type = 'work' AND entity_id = OLD.id;
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('work', NEW.id, NEW.title, NEW.description);
END;

-- characters --------------------------------------------------------------
CREATE TRIGGER characters_search_ai AFTER INSERT ON characters BEGIN
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('character', NEW.id, NEW.name, NEW.description);
END;

CREATE TRIGGER characters_search_ad AFTER DELETE ON characters BEGIN
  DELETE FROM search_fts WHERE entity_type = 'character' AND entity_id = OLD.id;
END;

CREATE TRIGGER characters_search_au AFTER UPDATE ON characters BEGIN
  DELETE FROM search_fts WHERE entity_type = 'character' AND entity_id = OLD.id;
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('character', NEW.id, NEW.name, NEW.description);
END;

-- wiki_pages --------------------------------------------------------------
CREATE TRIGGER wiki_pages_search_ai AFTER INSERT ON wiki_pages BEGIN
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('wiki', NEW.id, NEW.title, NEW.content_markdown);
END;

CREATE TRIGGER wiki_pages_search_ad AFTER DELETE ON wiki_pages BEGIN
  DELETE FROM search_fts WHERE entity_type = 'wiki' AND entity_id = OLD.id;
END;

CREATE TRIGGER wiki_pages_search_au AFTER UPDATE ON wiki_pages BEGIN
  DELETE FROM search_fts WHERE entity_type = 'wiki' AND entity_id = OLD.id;
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('wiki', NEW.id, NEW.title, NEW.content_markdown);
END;

-- notes -------------------------------------------------------------------
CREATE TRIGGER notes_search_ai AFTER INSERT ON notes BEGIN
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('note', NEW.id, NEW.title, NEW.body_markdown);
END;

CREATE TRIGGER notes_search_ad AFTER DELETE ON notes BEGIN
  DELETE FROM search_fts WHERE entity_type = 'note' AND entity_id = OLD.id;
END;

CREATE TRIGGER notes_search_au AFTER UPDATE ON notes BEGIN
  DELETE FROM search_fts WHERE entity_type = 'note' AND entity_id = OLD.id;
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('note', NEW.id, NEW.title, NEW.body_markdown);
END;

-- theories ----------------------------------------------------------------
CREATE TRIGGER theories_search_ai AFTER INSERT ON theories BEGIN
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('theory', NEW.id, NEW.title, NEW.body);
END;

CREATE TRIGGER theories_search_ad AFTER DELETE ON theories BEGIN
  DELETE FROM search_fts WHERE entity_type = 'theory' AND entity_id = OLD.id;
END;

CREATE TRIGGER theories_search_au AFTER UPDATE ON theories BEGIN
  DELETE FROM search_fts WHERE entity_type = 'theory' AND entity_id = OLD.id;
  INSERT INTO search_fts (entity_type, entity_id, title, body)
  VALUES ('theory', NEW.id, NEW.title, NEW.body);
END;

-- Backfill for rows that predate this migration (no-op on a fresh DB:
-- the seed runs after migrate, so the triggers above index those rows).
INSERT INTO search_fts (entity_type, entity_id, title, body)
SELECT 'work', id, title, description FROM works
UNION ALL
SELECT 'character', id, name, description FROM characters
UNION ALL
SELECT 'wiki', id, title, content_markdown FROM wiki_pages
UNION ALL
SELECT 'note', id, title, body_markdown FROM notes
UNION ALL
SELECT 'theory', id, title, body FROM theories;
