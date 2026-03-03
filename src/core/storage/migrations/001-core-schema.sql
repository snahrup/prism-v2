-- Migration 001: Core schema — message bus, agent health, sessions, config

-- Agent bus messages (hybrid EventEmitter + SQLite durable log)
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

-- Agent health tracking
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

-- Cross-session registry (replaces Nexus)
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

-- Cross-session messages (replaces Nexus messaging)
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

-- Key-value config store
CREATE TABLE IF NOT EXISTS config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Directive execution log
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

-- Action cards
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
