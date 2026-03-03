-- Migration 003: v2 architecture — memory blocks, observation log, vision, tool attachments

-- ── Memory Blocks ────────────────────────────────────────────

-- Block schemas (what blocks exist and their constraints)
CREATE TABLE IF NOT EXISTS memory_block_schemas (
  label TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  max_chars INTEGER NOT NULL,
  owner TEXT NOT NULL,
  readers TEXT NOT NULL,           -- JSON array of agent IDs
  persistent INTEGER NOT NULL DEFAULT 0
);

-- Block state (current value of each block)
CREATE TABLE IF NOT EXISTS memory_block_state (
  label TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  char_count INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (label) REFERENCES memory_block_schemas(label)
);

-- Block modification history (anti-black-box: full audit trail)
CREATE TABLE IF NOT EXISTS memory_block_history (
  id INTEGER PRIMARY KEY,
  label TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  old_value TEXT NOT NULL,
  new_value TEXT NOT NULL,
  reason TEXT NOT NULL,
  timestamp INTEGER NOT NULL,
  version INTEGER NOT NULL,
  FOREIGN KEY (label) REFERENCES memory_block_schemas(label)
);
CREATE INDEX IF NOT EXISTS idx_block_history_label ON memory_block_history(label, timestamp);
CREATE INDEX IF NOT EXISTS idx_block_history_agent ON memory_block_history(agent_id, timestamp);

-- ── Observation Log ──────────────────────────────────────────

CREATE TABLE IF NOT EXISTS observations (
  id TEXT PRIMARY KEY,
  timestamp INTEGER NOT NULL,
  agent_id TEXT NOT NULL,
  type TEXT NOT NULL,
  summary TEXT NOT NULL,
  detail TEXT NOT NULL,
  reasoning TEXT
);
CREATE INDEX IF NOT EXISTS idx_observations_agent ON observations(agent_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_observations_type ON observations(type, timestamp);
CREATE INDEX IF NOT EXISTS idx_observations_time ON observations(timestamp);

-- FTS5 on observations for searchability
CREATE VIRTUAL TABLE IF NOT EXISTS observations_fts USING fts5(
  summary,
  detail,
  reasoning,
  content=observations,
  content_rowid=rowid,
  tokenize='porter unicode61'
);

CREATE TRIGGER IF NOT EXISTS observations_ai AFTER INSERT ON observations BEGIN
  INSERT INTO observations_fts(rowid, summary, detail, reasoning)
  VALUES (new.rowid, new.summary, new.detail, new.reasoning);
END;

-- ── Vision Captures ──────────────────────────────────────────

CREATE TABLE IF NOT EXISTS vision_captures (
  id TEXT PRIMARY KEY,
  timestamp INTEGER NOT NULL,
  monitor_count INTEGER NOT NULL,
  active_window TEXT,
  ocr_text TEXT,
  analysis_summary TEXT,
  detected_entities TEXT,          -- JSON array
  change_from_previous TEXT,
  confidence REAL
);
CREATE INDEX IF NOT EXISTS idx_vision_time ON vision_captures(timestamp);

-- ── Tool Attachments (dynamic tool management) ───────────────

CREATE TABLE IF NOT EXISTS tool_attachments (
  id INTEGER PRIMARY KEY,
  agent_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  attached_at INTEGER NOT NULL,
  detached_at INTEGER,
  reason TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tool_attach_agent ON tool_attachments(agent_id, detached_at);

-- ── Tool Output Cache (reference caching for large outputs) ──

CREATE TABLE IF NOT EXISTS output_cache (
  ref_id TEXT PRIMARY KEY,
  tool_name TEXT NOT NULL,
  preview TEXT NOT NULL,           -- first 160 chars
  full_output TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  accessed_at INTEGER,
  access_count INTEGER NOT NULL DEFAULT 0,
  byte_size INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_output_cache_time ON output_cache(created_at);
