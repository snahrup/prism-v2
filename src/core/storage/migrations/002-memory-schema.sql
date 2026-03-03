-- Migration 002: Memory schema — persistent memories with FTS5

-- Persistent memories (Tier 3 — cross-session knowledge)
CREATE TABLE IF NOT EXISTS memories (
  id INTEGER PRIMARY KEY,
  category TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  source TEXT,
  confidence REAL NOT NULL DEFAULT 1.0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  accessed_at INTEGER,
  access_count INTEGER NOT NULL DEFAULT 0,
  ttl_seconds INTEGER,
  embedding BLOB
);
CREATE INDEX IF NOT EXISTS idx_memories_category ON memories(category);
CREATE INDEX IF NOT EXISTS idx_memories_key ON memories(key);
CREATE INDEX IF NOT EXISTS idx_memories_source ON memories(source);
CREATE INDEX IF NOT EXISTS idx_memories_updated ON memories(updated_at);

-- Full-text search index on memories
CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
  key,
  value,
  category,
  content=memories,
  content_rowid=id,
  tokenize='porter unicode61'
);

-- Triggers to keep FTS in sync
CREATE TRIGGER IF NOT EXISTS memories_ai AFTER INSERT ON memories BEGIN
  INSERT INTO memories_fts(rowid, key, value, category)
  VALUES (new.id, new.key, new.value, new.category);
END;

CREATE TRIGGER IF NOT EXISTS memories_ad AFTER DELETE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, key, value, category)
  VALUES ('delete', old.id, old.key, old.value, old.category);
END;

CREATE TRIGGER IF NOT EXISTS memories_au AFTER UPDATE ON memories BEGIN
  INSERT INTO memories_fts(memories_fts, rowid, key, value, category)
  VALUES ('delete', old.id, old.key, old.value, old.category);
  INSERT INTO memories_fts(rowid, key, value, category)
  VALUES (new.id, new.key, new.value, new.category);
END;

-- Session store (Tier 2 — per-session data, kept for archive)
CREATE TABLE IF NOT EXISTS session_data (
  id INTEGER PRIMARY KEY,
  session_id TEXT NOT NULL,
  type TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_session_data_session ON session_data(session_id, type);
CREATE INDEX IF NOT EXISTS idx_session_data_created ON session_data(created_at);

-- Full-text search on session data (transcripts, digests)
CREATE VIRTUAL TABLE IF NOT EXISTS session_data_fts USING fts5(
  data,
  type,
  content=session_data,
  content_rowid=id,
  tokenize='porter unicode61'
);

CREATE TRIGGER IF NOT EXISTS session_data_ai AFTER INSERT ON session_data BEGIN
  INSERT INTO session_data_fts(rowid, data, type)
  VALUES (new.id, new.data, new.type);
END;

CREATE TRIGGER IF NOT EXISTS session_data_ad AFTER DELETE ON session_data BEGIN
  INSERT INTO session_data_fts(session_data_fts, rowid, data, type)
  VALUES ('delete', old.id, old.data, old.type);
END;
