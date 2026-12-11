-- Personal Fandom Library — PELY tables (local assistant).
-- Mirrors apps/api/src/db/schema.ts exactly: same tables, columns, types,
-- defaults, foreign keys, unique constraints and index names.
-- All ids are TEXT (UUID strings); timestamps are INTEGER epoch ms (UTC).
-- JSON-valued columns (links_json, payload_json) are stored as TEXT
-- containing a JSON string (parsed in the app layer, no Drizzle json mode
-- — they are only read/written through the PELY routes/service).

CREATE TABLE IF NOT EXISTS pely_conversations (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pely_messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES pely_conversations (id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  links_json TEXT,
  intent TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS pely_messages_conversation_id_idx ON pely_messages (conversation_id);

CREATE TABLE IF NOT EXISTS pely_action_logs (
  id TEXT PRIMARY KEY,
  conversation_id TEXT REFERENCES pely_conversations (id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  payload_json TEXT,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS pely_action_logs_conversation_id_idx ON pely_action_logs (conversation_id);
CREATE INDEX IF NOT EXISTS pely_action_logs_status_idx ON pely_action_logs (status);

CREATE TABLE IF NOT EXISTS application_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
