import type Database from 'better-sqlite3';
import { getCoreDb, getMemoryDb } from './db';

/**
 * Inline migrations — no filesystem reads needed at runtime.
 * Vite bundles everything into a single JS file, so __dirname-based
 * file reads don't work. We embed the SQL directly.
 */

const MIGRATION_001_CORE = `
-- Migration 001: Core schema — message bus, agent health, sessions, config

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  msg_id TEXT UNIQUE NOT NULL,
  from_agent TEXT NOT NULL,
  to_agent TEXT,
  type TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 2,
  payload TEXT NOT NULL,
  request_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  processed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_messages_status ON messages(status, priority);
CREATE INDEX IF NOT EXISTS idx_messages_to ON messages(to_agent, status);
CREATE INDEX IF NOT EXISTS idx_messages_request ON messages(request_id);
CREATE INDEX IF NOT EXISTS idx_messages_created ON messages(created_at);

CREATE TABLE IF NOT EXISTS agent_health (
  agent_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'stopped',
  last_activity INTEGER,
  error_count INTEGER NOT NULL DEFAULT 0,
  circuit_state TEXT NOT NULL DEFAULT 'closed',
  circuit_opened_at INTEGER,
  queries_total INTEGER NOT NULL DEFAULT 0,
  queries_failed INTEGER NOT NULL DEFAULT 0,
  avg_response_ms REAL NOT NULL DEFAULT 0,
  started_at INTEGER,
  metadata TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  session_id TEXT PRIMARY KEY,
  session_name TEXT NOT NULL,
  project TEXT NOT NULL,
  branch TEXT,
  pid INTEGER NOT NULL,
  registered_at INTEGER NOT NULL,
  last_heartbeat INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
);
CREATE INDEX IF NOT EXISTS idx_sessions_status ON sessions(status);
CREATE INDEX IF NOT EXISTS idx_sessions_name ON sessions(session_name);

CREATE TABLE IF NOT EXISTS cross_messages (
  id INTEGER PRIMARY KEY,
  from_session_id TEXT NOT NULL,
  from_session_name TEXT,
  to_session_id TEXT,
  content TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'info',
  read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cross_messages_to ON cross_messages(to_session_id, read);
CREATE INDEX IF NOT EXISTS idx_cross_messages_created ON cross_messages(created_at);

CREATE TABLE IF NOT EXISTS config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS directive_log (
  id INTEGER PRIMARY KEY,
  directive_name TEXT NOT NULL,
  pattern_matched TEXT NOT NULL,
  input TEXT NOT NULL,
  result TEXT,
  success INTEGER NOT NULL DEFAULT 1,
  duration_ms INTEGER,
  executed_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_directive_log_name ON directive_log(directive_name);
CREATE INDEX IF NOT EXISTS idx_directive_log_time ON directive_log(executed_at);

CREATE TABLE IF NOT EXISTS actions (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  source TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  risk_level TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'pending-approval',
  payload TEXT NOT NULL,
  reasoning TEXT,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER,
  resolved_by TEXT,
  result TEXT,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_actions_status ON actions(status);
CREATE INDEX IF NOT EXISTS idx_actions_created ON actions(created_at);
`;

const MIGRATION_002_MEMORY = `
-- Migration 002: Memory schema — persistent memories with FTS5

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

CREATE VIRTUAL TABLE IF NOT EXISTS memories_fts USING fts5(
  key,
  value,
  category,
  content=memories,
  content_rowid=id,
  tokenize='porter unicode61'
);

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

CREATE TABLE IF NOT EXISTS session_data (
  id INTEGER PRIMARY KEY,
  session_id TEXT NOT NULL,
  type TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_session_data_session ON session_data(session_id, type);
CREATE INDEX IF NOT EXISTS idx_session_data_created ON session_data(created_at);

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
`;

const MIGRATION_003_V2 = `
-- Migration 003: v2 architecture — memory blocks, observation log, vision, tool attachments

CREATE TABLE IF NOT EXISTS memory_block_schemas (
  label TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  max_chars INTEGER NOT NULL,
  owner TEXT NOT NULL,
  readers TEXT NOT NULL,
  persistent INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS memory_block_state (
  label TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  char_count INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (label) REFERENCES memory_block_schemas(label)
);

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

CREATE TABLE IF NOT EXISTS vision_captures (
  id TEXT PRIMARY KEY,
  timestamp INTEGER NOT NULL,
  monitor_count INTEGER NOT NULL,
  active_window TEXT,
  ocr_text TEXT,
  analysis_summary TEXT,
  detected_entities TEXT,
  change_from_previous TEXT,
  confidence REAL
);
CREATE INDEX IF NOT EXISTS idx_vision_time ON vision_captures(timestamp);

CREATE TABLE IF NOT EXISTS tool_attachments (
  id INTEGER PRIMARY KEY,
  agent_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  attached_at INTEGER NOT NULL,
  detached_at INTEGER,
  reason TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tool_attach_agent ON tool_attachments(agent_id, detached_at);

CREATE TABLE IF NOT EXISTS output_cache (
  ref_id TEXT PRIMARY KEY,
  tool_name TEXT NOT NULL,
  preview TEXT NOT NULL,
  full_output TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  accessed_at INTEGER,
  access_count INTEGER NOT NULL DEFAULT 0,
  byte_size INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_output_cache_time ON output_cache(created_at);
`;

const MIGRATION_004_SUBPROCESS = `
-- Migration 004: Subprocess orchestration tracking

CREATE TABLE IF NOT EXISTS subprocesses (
  id TEXT PRIMARY KEY,
  repo TEXT NOT NULL,
  repo_name TEXT NOT NULL,
  task TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'spawning',
  pid INTEGER,
  spawned_at INTEGER NOT NULL,
  exited_at INTEGER,
  exit_code INTEGER,
  initiated_by TEXT NOT NULL DEFAULT 'orchestrator',
  conversation_log TEXT
);
CREATE INDEX IF NOT EXISTS idx_subprocess_status ON subprocesses(status);
CREATE INDEX IF NOT EXISTS idx_subprocess_spawned ON subprocesses(spawned_at);
`;

const MIGRATION_005_KNOWLEDGE = `
-- Migration 005: Knowledge hierarchy — items, categories, FTS5

CREATE TABLE IF NOT EXISTS knowledge_items (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK(type IN ('fact','preference','pattern','relationship','skill','decision')),
  content TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0.5,
  importance REAL NOT NULL DEFAULT 0.5,
  reinforcement_count INTEGER NOT NULL DEFAULT 1,
  source_refs TEXT NOT NULL DEFAULT '[]',
  related_items TEXT NOT NULL DEFAULT '[]',
  tags TEXT NOT NULL DEFAULT '[]',
  contradicts TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  last_reinforced INTEGER NOT NULL,
  last_accessed INTEGER,
  access_count INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_ki_importance ON knowledge_items(importance DESC);
CREATE INDEX IF NOT EXISTS idx_ki_type ON knowledge_items(type);
CREATE INDEX IF NOT EXISTS idx_ki_created ON knowledge_items(created_at);
CREATE INDEX IF NOT EXISTS idx_ki_reinforced ON knowledge_items(last_reinforced);

CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_items_fts USING fts5(
  content,
  tags,
  content=knowledge_items,
  content_rowid=rowid,
  tokenize='porter unicode61'
);

CREATE TRIGGER IF NOT EXISTS ki_ai AFTER INSERT ON knowledge_items BEGIN
  INSERT INTO knowledge_items_fts(rowid, content, tags)
  VALUES (new.rowid, new.content, new.tags);
END;

CREATE TRIGGER IF NOT EXISTS ki_ad AFTER DELETE ON knowledge_items BEGIN
  INSERT INTO knowledge_items_fts(knowledge_items_fts, rowid, content, tags)
  VALUES ('delete', old.rowid, old.content, old.tags);
END;

CREATE TRIGGER IF NOT EXISTS ki_au AFTER UPDATE ON knowledge_items BEGIN
  INSERT INTO knowledge_items_fts(knowledge_items_fts, rowid, content, tags)
  VALUES ('delete', old.rowid, old.content, old.tags);
  INSERT INTO knowledge_items_fts(rowid, content, tags)
  VALUES (new.rowid, new.content, new.tags);
END;

CREATE TABLE IF NOT EXISTS knowledge_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  item_ids TEXT NOT NULL DEFAULT '[]',
  salience REAL NOT NULL DEFAULT 0.0,
  last_active INTEGER NOT NULL,
  triggers TEXT NOT NULL DEFAULT '[]',
  proactive_for TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_kc_salience ON knowledge_categories(salience DESC);
CREATE INDEX IF NOT EXISTS idx_kc_active ON knowledge_categories(last_active);
`;

// Inline migration registry: name → { sql, targetDb }
const MIGRATIONS: { name: string; sql: string; db: 'core' | 'memory' }[] = [
  { name: '001-core-schema.sql', sql: MIGRATION_001_CORE, db: 'core' },
  { name: '002-memory-schema.sql', sql: MIGRATION_002_MEMORY, db: 'memory' },
  { name: '003-v2-architecture.sql', sql: MIGRATION_003_V2, db: 'core' },
  { name: '004-subprocess.sql', sql: MIGRATION_004_SUBPROCESS, db: 'core' },
  { name: '005-knowledge-hierarchy.sql', sql: MIGRATION_005_KNOWLEDGE, db: 'memory' },
];

function ensureMigrationsTable(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id INTEGER PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      applied_at INTEGER NOT NULL
    )
  `);
}

function getAppliedMigrations(db: Database.Database): Set<string> {
  ensureMigrationsTable(db);
  const rows = db.prepare('SELECT name FROM _migrations').all() as { name: string }[];
  return new Set(rows.map(r => r.name));
}

function applyMigration(db: Database.Database, name: string, sql: string): void {
  db.transaction(() => {
    db.exec(sql);
    db.prepare('INSERT INTO _migrations (name, applied_at) VALUES (?, ?)').run(name, Date.now());
  })();
  console.log(`  ✓ Applied migration: ${name}`);
}

export function migrateAll(): void {
  const coreDb = getCoreDb();
  const memDb = getMemoryDb();
  const coreApplied = getAppliedMigrations(coreDb);
  const memApplied = getAppliedMigrations(memDb);

  for (const m of MIGRATIONS) {
    const db = m.db === 'core' ? coreDb : memDb;
    const applied = m.db === 'core' ? coreApplied : memApplied;
    if (applied.has(m.name)) continue;
    console.log(`Running migration: ${m.name} (${m.db} db)`);
    applyMigration(db, m.name, m.sql);
  }

  console.log('All migrations complete.');
}

// Allow running standalone: tsx src/core/storage/migrate.ts
if (require.main === module) {
  migrateAll();
}
