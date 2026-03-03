import type Database from 'better-sqlite3';

/**
 * Tier 3: Persistent Store — cross-session knowledge persisted to SQLite.
 * Long-lived memories with category+key addressing, confidence scoring,
 * access tracking, and FTS5 full-text search. Replaces Nexus getContext().
 */

export interface MemoryRecord {
  id: number;
  category: string;
  key: string;
  value: string;
  source: string | null;
  confidence: number;
  createdAt: number;
  updatedAt: number;
  accessedAt: number | null;
  accessCount: number;
}

interface MemoryRow {
  id: number;
  category: string;
  key: string;
  value: string;
  source: string | null;
  confidence: number;
  created_at: number;
  updated_at: number;
  accessed_at: number | null;
  access_count: number;
}

function rowToRecord(row: MemoryRow): MemoryRecord {
  return {
    id: row.id,
    category: row.category,
    key: row.key,
    value: row.value,
    source: row.source,
    confidence: row.confidence,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    accessedAt: row.accessed_at,
    accessCount: row.access_count,
  };
}

export class PersistentStore {
  private stmts: {
    upsertDelete: Database.Statement;
    insert: Database.Statement;
    getByKey: Database.Statement;
    getByCategory: Database.Statement;
    getRecent: Database.Statement;
    searchFts: Database.Statement;
    touch: Database.Statement;
    deleteById: Database.Statement;
    totalCount: Database.Statement;
    categoryCounts: Database.Statement;
    allByCategory: Database.Statement;
  };

  constructor(private db: Database.Database) {
    this.stmts = {
      upsertDelete: db.prepare(
        `DELETE FROM memories WHERE category = ? AND key = ?`
      ),
      insert: db.prepare(
        `INSERT INTO memories (category, key, value, source, confidence, created_at, updated_at, accessed_at, access_count)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0)`
      ),
      getByKey: db.prepare(
        `SELECT * FROM memories WHERE category = ? AND key = ? LIMIT 1`
      ),
      getByCategory: db.prepare(
        `SELECT * FROM memories WHERE category = ? ORDER BY updated_at DESC LIMIT ?`
      ),
      getRecent: db.prepare(
        `SELECT * FROM memories ORDER BY updated_at DESC LIMIT ?`
      ),
      searchFts: db.prepare(
        `SELECT m.*
         FROM memories_fts
         JOIN memories m ON m.id = memories_fts.rowid
         WHERE memories_fts MATCH ?
         ORDER BY rank
         LIMIT ?`
      ),
      touch: db.prepare(
        `UPDATE memories SET accessed_at = ?, access_count = access_count + 1 WHERE id = ?`
      ),
      deleteById: db.prepare(
        `DELETE FROM memories WHERE id = ?`
      ),
      totalCount: db.prepare(
        `SELECT COUNT(*) AS count FROM memories`
      ),
      categoryCounts: db.prepare(
        `SELECT category, COUNT(*) AS count FROM memories GROUP BY category`
      ),
      allByCategory: db.prepare(
        `SELECT * FROM memories ORDER BY category, updated_at DESC`
      ),
    };
  }

  // ── CRUD ────────────────────────────────────────────────────

  /**
   * Upsert a memory by category+key. If a record with the same category+key
   * exists, it is replaced (preserving the insert trigger for FTS sync).
   * Returns the new row id.
   */
  save(
    category: string,
    key: string,
    value: string,
    source?: string,
    confidence = 1.0
  ): number {
    const now = Date.now();
    const tx = this.db.transaction(() => {
      this.stmts.upsertDelete.run(category, key);
      const result = this.stmts.insert.run(
        category,
        key,
        value,
        source ?? null,
        confidence,
        now,
        now
      );
      return Number(result.lastInsertRowid);
    });
    return tx();
  }

  get(category: string, key: string): MemoryRecord | null {
    const row = this.stmts.getByKey.get(category, key) as MemoryRow | undefined;
    if (!row) return null;
    return rowToRecord(row);
  }

  // ── Search ──────────────────────────────────────────────────

  /**
   * Full-text search across all memories using FTS5.
   * Each term is quoted to prevent FTS5 syntax injection.
   */
  search(query: string, limit = 20): MemoryRecord[] {
    const safeQuery = query
      .split(/\s+/)
      .filter(Boolean)
      .map(term => `"${term.replace(/"/g, '""')}"`)
      .join(' ');

    if (!safeQuery) return [];

    const rows = this.stmts.searchFts.all(safeQuery, limit) as MemoryRow[];
    return rows.map(rowToRecord);
  }

  getByCategory(category: string, limit = 50): MemoryRecord[] {
    const rows = this.stmts.getByCategory.all(category, limit) as MemoryRow[];
    return rows.map(rowToRecord);
  }

  getRecent(limit = 50): MemoryRecord[] {
    const rows = this.stmts.getRecent.all(limit) as MemoryRow[];
    return rows.map(rowToRecord);
  }

  // ── Access Tracking ─────────────────────────────────────────

  touch(id: number): void {
    this.stmts.touch.run(Date.now(), id);
  }

  delete(id: number): void {
    this.stmts.deleteById.run(id);
  }

  // ── Stats ───────────────────────────────────────────────────

  getStats(): { totalMemories: number; byCategory: Record<string, number> } {
    const total = this.stmts.totalCount.get() as { count: number };
    const categories = this.stmts.categoryCounts.all() as Array<{
      category: string;
      count: number;
    }>;

    const byCategory: Record<string, number> = {};
    for (const row of categories) {
      byCategory[row.category] = row.count;
    }

    return {
      totalMemories: total.count,
      byCategory,
    };
  }

  // ── Context Aggregation ─────────────────────────────────────

  /**
   * Build an aggregated context string for Claude sessions.
   * Replaces the old Nexus getContext() — pulls all memories grouped by category
   * and formats them as a markdown-ish block for system prompt injection.
   */
  getContext(): string {
    const rows = this.stmts.allByCategory.all() as MemoryRow[];

    if (rows.length === 0) return '';

    const grouped = new Map<string, MemoryRow[]>();
    for (const row of rows) {
      const list = grouped.get(row.category) || [];
      list.push(row);
      grouped.set(row.category, list);
    }

    const sections: string[] = [];
    for (const [category, memories] of grouped) {
      const lines = memories.map(m => `- **${m.key}**: ${m.value}`);
      sections.push(`## ${category}\n${lines.join('\n')}`);
    }

    return `# Persistent Memory\n\n${sections.join('\n\n')}`;
  }
}
