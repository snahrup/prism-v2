import type Database from 'better-sqlite3';
import type {
  KnowledgeItem,
  KnowledgeItemType,
  KnowledgeCategory,
  CategoryTrigger,
  ContextSignal,
} from '../../shared/knowledge-types';

/**
 * KnowledgeStore — SQLite CRUD for knowledge_items + knowledge_categories.
 * Lives in memory.db (created by migration 005).
 * All statements are prepared in the constructor for performance.
 */

// ── Raw DB row types ────────────────────────────────────────────

interface KnowledgeItemRow {
  id: string;
  type: KnowledgeItemType;
  content: string;
  confidence: number;
  importance: number;
  reinforcement_count: number;
  source_refs: string;      // JSON array
  related_items: string;    // JSON array
  tags: string;             // JSON array
  contradicts: string;      // JSON array
  created_at: number;
  last_reinforced: number;
  last_accessed: number | null;
  access_count: number;
}

interface KnowledgeCategoryRow {
  id: string;
  name: string;
  description: string;
  item_ids: string;         // JSON array
  salience: number;
  last_active: number;
  triggers: string;         // JSON array of CategoryTrigger
  proactive_for: string;    // JSON array of AgentId
  created_at: number;
}

interface StatsRow {
  count: number;
}

interface TypeCountRow {
  type: string;
  count: number;
}

interface AvgRow {
  avg_confidence: number;
  avg_importance: number;
}

// ── Row mappers ─────────────────────────────────────────────────

function _rowToItem(row: KnowledgeItemRow): KnowledgeItem {
  return {
    id: row.id,
    type: row.type,
    content: row.content,
    confidence: row.confidence,
    importance: row.importance,
    reinforcementCount: row.reinforcement_count,
    sourceRefs: JSON.parse(row.source_refs),
    relatedItems: JSON.parse(row.related_items),
    tags: JSON.parse(row.tags),
    contradicts: JSON.parse(row.contradicts),
    createdAt: row.created_at,
    lastReinforced: row.last_reinforced,
    lastAccessed: row.last_accessed,
    accessCount: row.access_count,
  };
}

function _rowToCategory(row: KnowledgeCategoryRow): KnowledgeCategory {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    itemIds: JSON.parse(row.item_ids),
    salience: row.salience,
    lastActive: row.last_active,
    triggers: JSON.parse(row.triggers),
    proactiveFor: JSON.parse(row.proactive_for),
    createdAt: row.created_at,
  };
}

// ── KnowledgeStore ──────────────────────────────────────────────

export class KnowledgeStore {
  private stmts: {
    // Item CRUD
    insertItem: Database.Statement;
    getItem: Database.Statement;
    updateItem: Database.Statement;
    deleteItem: Database.Statement;
    listItems: Database.Statement;
    listByType: Database.Statement;
    listByImportance: Database.Statement;
    // Item lifecycle
    touchItem: Database.Statement;
    reinforceItem: Database.Statement;
    decayImportance: Database.Statement;
    pruneStale: Database.Statement;
    // Item search
    searchItemsFts: Database.Statement;
    // Category CRUD
    insertCategory: Database.Statement;
    getCategory: Database.Statement;
    updateCategory: Database.Statement;
    deleteCategory: Database.Statement;
    listCategories: Database.Statement;
    listBySalience: Database.Statement;
    updateCategorySalience: Database.Statement;
    // Stats
    totalItems: Database.Statement;
    itemsByType: Database.Statement;
    itemsAvg: Database.Statement;
  };

  constructor(private db: Database.Database) {
    this.stmts = {
      // ── Item CRUD ─────────────────────────────────────────────
      insertItem: db.prepare(`
        INSERT INTO knowledge_items
          (id, type, content, confidence, importance, reinforcement_count,
           source_refs, related_items, tags, contradicts,
           created_at, last_reinforced, last_accessed, access_count)
        VALUES
          (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0)
      `),

      getItem: db.prepare(`
        SELECT * FROM knowledge_items WHERE id = ? LIMIT 1
      `),

      updateItem: db.prepare(`
        UPDATE knowledge_items
        SET type = ?,
            content = ?,
            confidence = ?,
            importance = ?,
            source_refs = ?,
            related_items = ?,
            tags = ?,
            contradicts = ?,
            last_reinforced = ?
        WHERE id = ?
      `),

      deleteItem: db.prepare(`
        DELETE FROM knowledge_items WHERE id = ?
      `),

      listItems: db.prepare(`
        SELECT * FROM knowledge_items ORDER BY last_reinforced DESC LIMIT ?
      `),

      listByType: db.prepare(`
        SELECT * FROM knowledge_items WHERE type = ? ORDER BY importance DESC LIMIT ?
      `),

      listByImportance: db.prepare(`
        SELECT * FROM knowledge_items ORDER BY importance DESC LIMIT ?
      `),

      // ── Item lifecycle ────────────────────────────────────────
      touchItem: db.prepare(`
        UPDATE knowledge_items
        SET last_accessed = ?, access_count = access_count + 1
        WHERE id = ?
      `),

      reinforceItem: db.prepare(`
        UPDATE knowledge_items
        SET confidence = MIN(1.0, confidence + 0.05),
            importance = MIN(1.0, importance + 0.03),
            reinforcement_count = reinforcement_count + 1,
            last_reinforced = ?
        WHERE id = ?
      `),

      decayImportance: db.prepare(`
        UPDATE knowledge_items
        SET importance = MAX(0.01, importance * ?)
        WHERE last_reinforced < ?
      `),

      pruneStale: db.prepare(`
        DELETE FROM knowledge_items
        WHERE importance < ? AND last_reinforced < ?
      `),

      // ── Item FTS search ───────────────────────────────────────
      searchItemsFts: db.prepare(`
        SELECT ki.*
        FROM knowledge_items_fts
        JOIN knowledge_items ki ON ki.rowid = knowledge_items_fts.rowid
        WHERE knowledge_items_fts MATCH ?
        ORDER BY rank
        LIMIT ?
      `),

      // ── Category CRUD ─────────────────────────────────────────
      insertCategory: db.prepare(`
        INSERT INTO knowledge_categories
          (id, name, description, item_ids, salience, last_active,
           triggers, proactive_for, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `),

      getCategory: db.prepare(`
        SELECT * FROM knowledge_categories WHERE id = ? LIMIT 1
      `),

      updateCategory: db.prepare(`
        UPDATE knowledge_categories
        SET name = ?,
            description = ?,
            item_ids = ?,
            last_active = ?,
            triggers = ?,
            proactive_for = ?
        WHERE id = ?
      `),

      deleteCategory: db.prepare(`
        DELETE FROM knowledge_categories WHERE id = ?
      `),

      listCategories: db.prepare(`
        SELECT * FROM knowledge_categories ORDER BY last_active DESC LIMIT ?
      `),

      listBySalience: db.prepare(`
        SELECT * FROM knowledge_categories ORDER BY salience DESC LIMIT ?
      `),

      updateCategorySalience: db.prepare(`
        UPDATE knowledge_categories SET salience = ?, last_active = ? WHERE id = ?
      `),

      // ── Stats ─────────────────────────────────────────────────
      totalItems: db.prepare(`
        SELECT COUNT(*) AS count FROM knowledge_items
      `),

      itemsByType: db.prepare(`
        SELECT type, COUNT(*) AS count FROM knowledge_items GROUP BY type
      `),

      itemsAvg: db.prepare(`
        SELECT AVG(confidence) AS avg_confidence, AVG(importance) AS avg_importance
        FROM knowledge_items
      `),
    };
  }

  // ── Item CRUD ─────────────────────────────────────────────────

  insertItem(item: KnowledgeItem): void {
    const now = Date.now();
    this.stmts.insertItem.run(
      item.id,
      item.type,
      item.content,
      item.confidence,
      item.importance,
      item.reinforcementCount,
      JSON.stringify(item.sourceRefs),
      JSON.stringify(item.relatedItems),
      JSON.stringify(item.tags),
      JSON.stringify(item.contradicts),
      item.createdAt ?? now,
      item.lastReinforced ?? now
    );
  }

  getItem(id: string): KnowledgeItem | null {
    const row = this.stmts.getItem.get(id) as KnowledgeItemRow | undefined;
    if (!row) return null;
    return _rowToItem(row);
  }

  updateItem(item: KnowledgeItem): void {
    this.stmts.updateItem.run(
      item.type,
      item.content,
      item.confidence,
      item.importance,
      JSON.stringify(item.sourceRefs),
      JSON.stringify(item.relatedItems),
      JSON.stringify(item.tags),
      JSON.stringify(item.contradicts),
      item.lastReinforced,
      item.id
    );
  }

  deleteItem(id: string): void {
    this.stmts.deleteItem.run(id);
  }

  listItems(limit = 100): KnowledgeItem[] {
    const rows = this.stmts.listItems.all(limit) as KnowledgeItemRow[];
    return rows.map(_rowToItem);
  }

  listByType(type: KnowledgeItemType, limit = 50): KnowledgeItem[] {
    const rows = this.stmts.listByType.all(type, limit) as KnowledgeItemRow[];
    return rows.map(_rowToItem);
  }

  listByImportance(limit = 50): KnowledgeItem[] {
    const rows = this.stmts.listByImportance.all(limit) as KnowledgeItemRow[];
    return rows.map(_rowToItem);
  }

  // ── Item lifecycle ────────────────────────────────────────────

  touchItem(id: string): void {
    this.stmts.touchItem.run(Date.now(), id);
  }

  reinforceItem(id: string): void {
    this.stmts.reinforceItem.run(Date.now(), id);
  }

  /**
   * Decay importance for items not reinforced since `cutoffMs`.
   * importance = MAX(0.01, importance * factor)
   */
  decayImportance(factor: number, cutoffMs: number): void {
    this.stmts.decayImportance.run(factor, cutoffMs);
  }

  /**
   * Delete items with importance below threshold that haven't been
   * reinforced since olderThanMs.
   */
  pruneStale(minImportance: number, olderThanMs: number): void {
    this.stmts.pruneStale.run(minImportance, olderThanMs);
  }

  // ── Item search ───────────────────────────────────────────────

  /**
   * Full-text search across knowledge_items using FTS5.
   * Terms are quoted to prevent FTS5 syntax injection.
   */
  searchItems(query: string, limit = 20): KnowledgeItem[] {
    const safeQuery = query
      .split(/\s+/)
      .filter(Boolean)
      .map(term => `"${term.replace(/"/g, '""')}"`)
      .join(' ');

    if (!safeQuery) return [];

    const rows = this.stmts.searchItemsFts.all(safeQuery, limit) as KnowledgeItemRow[];
    return rows.map(_rowToItem);
  }

  /**
   * Find items similar to the given content string.
   * Strategy: extract 3-4 keywords from content, FTS5 search, then
   * re-rank by tag overlap with any provided reference tags.
   */
  findSimilar(content: string, referenceTags: string[] = [], limit = 10): KnowledgeItem[] {
    // Extract 3-4 keywords: strip stop words, pick longest unique tokens
    const stopWords = new Set([
      'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
      'of', 'with', 'by', 'from', 'is', 'was', 'are', 'were', 'be', 'been',
      'has', 'have', 'had', 'do', 'does', 'did', 'will', 'would', 'could',
      'should', 'may', 'might', 'can', 'that', 'this', 'it', 'its',
    ]);

    const keywords = content
      .toLowerCase()
      .replace(/[^\w\s]/g, ' ')
      .split(/\s+/)
      .filter(t => t.length > 3 && !stopWords.has(t))
      .filter((t, i, arr) => arr.indexOf(t) === i)  // deduplicate
      .sort((a, b) => b.length - a.length)           // prefer longer tokens
      .slice(0, 4);

    if (keywords.length === 0) return [];

    const candidates = this.searchItems(keywords.join(' '), limit * 3);

    if (candidates.length === 0) return [];
    if (referenceTags.length === 0) return candidates.slice(0, limit);

    // Score by tag overlap
    const refSet = new Set(referenceTags.map(t => t.toLowerCase()));
    const scored = candidates.map(item => {
      const overlap = item.tags.filter(t => refSet.has(t.toLowerCase())).length;
      return { item, score: overlap };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map(s => s.item);
  }

  // ── Category CRUD ─────────────────────────────────────────────

  insertCategory(cat: KnowledgeCategory): void {
    const now = Date.now();
    this.stmts.insertCategory.run(
      cat.id,
      cat.name,
      cat.description,
      JSON.stringify(cat.itemIds),
      cat.salience,
      cat.lastActive ?? now,
      JSON.stringify(cat.triggers),
      JSON.stringify(cat.proactiveFor),
      cat.createdAt ?? now
    );
  }

  getCategory(id: string): KnowledgeCategory | null {
    const row = this.stmts.getCategory.get(id) as KnowledgeCategoryRow | undefined;
    if (!row) return null;
    return _rowToCategory(row);
  }

  updateCategory(cat: KnowledgeCategory): void {
    this.stmts.updateCategory.run(
      cat.name,
      cat.description,
      JSON.stringify(cat.itemIds),
      cat.lastActive,
      JSON.stringify(cat.triggers),
      JSON.stringify(cat.proactiveFor),
      cat.id
    );
  }

  deleteCategory(id: string): void {
    this.stmts.deleteCategory.run(id);
  }

  listCategories(limit = 100): KnowledgeCategory[] {
    const rows = this.stmts.listCategories.all(limit) as KnowledgeCategoryRow[];
    return rows.map(_rowToCategory);
  }

  listBySalience(limit = 20): KnowledgeCategory[] {
    const rows = this.stmts.listBySalience.all(limit) as KnowledgeCategoryRow[];
    return rows.map(_rowToCategory);
  }

  // ── Category triggers ─────────────────────────────────────────

  /**
   * Evaluate all category triggers against the provided context signals.
   * Each category's salience is decayed by 0.95 first, then boosted for
   * every trigger that matches a signal. Results are written back to DB.
   *
   * Returns the list of categories that received a salience boost.
   */
  evaluateTriggers(signals: ContextSignal[]): KnowledgeCategory[] {
    const categories = this.listCategories(500);
    const boosted: KnowledgeCategory[] = [];
    const now = Date.now();

    for (const cat of categories) {
      // Exponential decay based on time since last active (half-life: 1 day)
      const ageMs = now - cat.lastActive;
      const halfLife = 24 * 60 * 60_000; // 1 day for category salience
      let salience = cat.salience * Math.pow(0.5, ageMs / halfLife);
      let triggered = false;

      for (const trigger of cat.triggers) {
        const matched = signals.some(sig => {
          // keyword triggers match against any signal's value text
          if (trigger.type === 'keyword') {
            return sig.value.toLowerCase().includes(trigger.value.toLowerCase());
          }

          // block_updated has no direct ContextSignalType equivalent;
          // skip unless a signal of a compatible type carries the block label
          if (trigger.type === 'block_updated') {
            return false;
          }

          // All remaining CategoryTriggerTypes have a 1:1 ContextSignalType
          if (sig.type !== (trigger.type as string)) return false;
          return sig.value === trigger.value;
        });

        if (matched) {
          salience = Math.min(1.0, salience + trigger.salienceBoost);
          triggered = true;
        }
      }

      salience = Math.max(0.0, Math.min(1.0, salience));

      // Always persist decayed salience; track boosted separately
      this.stmts.updateCategorySalience.run(salience, now, cat.id);

      if (triggered) {
        boosted.push({ ...cat, salience, lastActive: now });
      }
    }

    return boosted;
  }

  // ── Stats ─────────────────────────────────────────────────────

  getStats(): {
    totalItems: number;
    byType: Record<string, number>;
    avgConfidence: number;
    avgImportance: number;
  } {
    const total = this.stmts.totalItems.get() as StatsRow;
    const byTypeRows = this.stmts.itemsByType.all() as TypeCountRow[];
    const avgRow = this.stmts.itemsAvg.get() as AvgRow;

    const byType: Record<string, number> = {};
    for (const row of byTypeRows) {
      byType[row.type] = row.count;
    }

    return {
      totalItems: total.count,
      byType,
      avgConfidence: avgRow.avg_confidence ?? 0,
      avgImportance: avgRow.avg_importance ?? 0,
    };
  }
}
