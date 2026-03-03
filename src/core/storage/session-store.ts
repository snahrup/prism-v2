import type Database from 'better-sqlite3';
import type { TranscriptEntry, ChatMessage } from '../../shared/types';

/**
 * Tier 2: Session Store — per-session data persisted to SQLite.
 * Stores transcripts, chat history, digests, and metadata in the session_data table
 * with type discrimination. Data is JSON-serialized in the 'data' column.
 * Supports FTS5 full-text search on transcripts via session_data_fts.
 */
export class SessionStore {
  private stmts: {
    insert: Database.Statement;
    selectByType: Database.Statement;
    selectOneByType: Database.Statement;
    deleteByType: Database.Statement;
    searchFts: Database.Statement;
    listSessions: Database.Statement;
    countSessions: Database.Statement;
  };

  constructor(private db: Database.Database) {
    this.stmts = {
      insert: db.prepare(
        `INSERT INTO session_data (session_id, type, data, created_at) VALUES (?, ?, ?, ?)`
      ),
      selectByType: db.prepare(
        `SELECT data FROM session_data WHERE session_id = ? AND type = ? ORDER BY created_at ASC`
      ),
      selectOneByType: db.prepare(
        `SELECT data FROM session_data WHERE session_id = ? AND type = ? ORDER BY created_at DESC LIMIT 1`
      ),
      deleteByType: db.prepare(
        `DELETE FROM session_data WHERE session_id = ? AND type = ?`
      ),
      searchFts: db.prepare(
        `SELECT sd.session_id, snippet(session_data_fts, 0, '<mark>', '</mark>', '...', 32) AS snippet
         FROM session_data_fts
         JOIN session_data sd ON sd.id = session_data_fts.rowid
         WHERE session_data_fts MATCH ? AND session_data_fts.type = 'transcript'
         ORDER BY rank
         LIMIT ?`
      ),
      listSessions: db.prepare(
        `SELECT data FROM session_data WHERE type = 'metadata' ORDER BY created_at DESC LIMIT ? OFFSET ?`
      ),
      countSessions: db.prepare(
        `SELECT COUNT(DISTINCT session_id) AS count FROM session_data WHERE type = 'metadata'`
      ),
    };
  }

  // ── Transcript ──────────────────────────────────────────────

  saveTranscript(sessionId: string, entries: TranscriptEntry[]): void {
    const now = Date.now();
    const insertMany = this.db.transaction((items: TranscriptEntry[]) => {
      for (const entry of items) {
        this.stmts.insert.run(sessionId, 'transcript', JSON.stringify(entry), now);
      }
    });
    insertMany(entries);
  }

  getTranscript(sessionId: string): TranscriptEntry[] {
    const rows = this.stmts.selectByType.all(sessionId, 'transcript') as Array<{ data: string }>;
    return rows.map(r => JSON.parse(r.data) as TranscriptEntry);
  }

  // ── Chat History ────────────────────────────────────────────

  saveChatHistory(sessionId: string, messages: ChatMessage[]): void {
    const now = Date.now();
    const insertMany = this.db.transaction((items: ChatMessage[]) => {
      for (const msg of items) {
        this.stmts.insert.run(sessionId, 'chat', JSON.stringify(msg), now);
      }
    });
    insertMany(messages);
  }

  getChatHistory(sessionId: string): ChatMessage[] {
    const rows = this.stmts.selectByType.all(sessionId, 'chat') as Array<{ data: string }>;
    return rows.map(r => JSON.parse(r.data) as ChatMessage);
  }

  // ── Digest ──────────────────────────────────────────────────

  saveDigest(sessionId: string, digest: string): void {
    // Replace any existing digest for this session
    const tx = this.db.transaction(() => {
      this.stmts.deleteByType.run(sessionId, 'digest');
      this.stmts.insert.run(sessionId, 'digest', JSON.stringify(digest), Date.now());
    });
    tx();
  }

  getDigest(sessionId: string): string | null {
    const row = this.stmts.selectOneByType.get(sessionId, 'digest') as { data: string } | undefined;
    if (!row) return null;
    return JSON.parse(row.data) as string;
  }

  // ── Session Metadata ────────────────────────────────────────

  saveSessionMetadata(sessionId: string, meta: object): void {
    const tx = this.db.transaction(() => {
      this.stmts.deleteByType.run(sessionId, 'metadata');
      this.stmts.insert.run(
        sessionId,
        'metadata',
        JSON.stringify({ sessionId, ...meta }),
        Date.now()
      );
    });
    tx();
  }

  listSessions(limit = 50, offset = 0): Array<Record<string, unknown>> {
    const rows = this.stmts.listSessions.all(limit, offset) as Array<{ data: string }>;
    return rows.map(r => JSON.parse(r.data) as Record<string, unknown>);
  }

  /** Alias for listSessions — used by IPC bridge */
  list(limit?: number): Array<Record<string, unknown>> {
    return this.listSessions(limit ?? 50, 0);
  }

  /** Get a session by ID — returns metadata + digest */
  get(sessionId: string): Record<string, unknown> | null {
    const row = this.stmts.selectOneByType.get(sessionId, 'metadata') as { data: string } | undefined;
    if (!row) return null;
    const meta = JSON.parse(row.data) as Record<string, unknown>;
    const digest = this.getDigest(sessionId);
    if (digest) {
      meta.digest = digest;
    }
    return meta;
  }

  // ── Full-Text Search ────────────────────────────────────────

  searchTranscripts(query: string, limit = 20): Array<{ sessionId: string; snippet: string }> {
    // FTS5 requires quoting terms for safety; wrap each word in double quotes
    const safeQuery = query
      .split(/\s+/)
      .filter(Boolean)
      .map(term => `"${term.replace(/"/g, '""')}"`)
      .join(' ');

    if (!safeQuery) return [];

    const rows = this.stmts.searchFts.all(safeQuery, limit) as Array<{
      session_id: string;
      snippet: string;
    }>;

    return rows.map(r => ({
      sessionId: r.session_id,
      snippet: r.snippet,
    }));
  }
}
