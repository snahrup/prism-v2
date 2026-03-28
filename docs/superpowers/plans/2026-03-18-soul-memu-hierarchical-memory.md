# SOUL/memU Hierarchical Memory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement a three-layer hierarchical memory system (Resources → Items → Categories) with agent soul documents and proactive context assembly, transforming Prism v2 from reactive context loading to anticipatory context delivery.

**Architecture:** Memory-agent's existing 5-minute consolidation cycle gains three new phases: soul document maintenance (every 3rd cycle), knowledge item extraction (every cycle), and category formation (every 5th cycle). A new ContextAssembler runs on a 30-second tick, evaluating environmental signals to pre-build context packets for each agent. All storage uses SQLite + FTS5 in the existing `memory.db`.

**Tech Stack:** TypeScript, SQLite (better-sqlite3), FTS5, Claude Agent SDK (via existing BaseAgent.query()), Hono HTTP routes, React dashboard components.

**Spec:** `specs/SOUL-MEMU-INTEGRATION-SPEC.md`

---

## File Structure

### New Files

| File | Responsibility |
|------|---------------|
| `src/shared/knowledge-types.ts` | All knowledge system interfaces: SoulDocument, KnowledgeItem, KnowledgeCategory, ContextPacket, CategoryTrigger |
| `src/core/memory/soul-prompts.ts` | LLM prompt templates: SOUL_UPDATE_PROMPT, ITEM_EXTRACTION_PROMPT, CATEGORY_FORMATION_PROMPT |
| `src/core/storage/knowledge-store.ts` | SQLite CRUD for knowledge_items + knowledge_categories tables with FTS5 |
| `src/core/memory/context-assembler.ts` | Proactive context assembly: signal gathering, salience boosting, packet building |
| `src/core/api/routes/knowledge.ts` | Hono API routes for knowledge items/categories/soul |

### Modified Files

| File | Changes |
|------|---------|
| `src/core/storage/migrate.ts` | Add MIGRATION_005 with knowledge_items + knowledge_categories tables |
| `src/core/agents/memory-agent.ts` | Add updateSoul(), extractItems(), formCategories() to consolidation cycle |
| `src/core/agents/context-budget.ts` | Add soul as priority-100 section (never evicted) |
| `src/core/agents/base-agent.ts` | Accept optional ContextAssembler, use assembled packets in buildContextSections() |
| `src/core/bootstrap.ts` | Create KnowledgeStore + ContextAssembler, wire into agents, bootstrap initial souls |
| `src/core/api/server.ts` | Mount knowledgeRoutes at /api/knowledge |
| `src/shared/agent-types.ts` | Add 'knowledge-extraction' and 'soul-update' to ObservationType |
| `src/dashboard/views/MemoryExplorer.tsx` | Add tabs for Items, Categories, Soul documents |
| `src/dashboard/lib/api-client.ts` | Add knowledge API methods |

---

## Task 1: Knowledge Type Definitions

**Files:**
- Create: `src/shared/knowledge-types.ts`

- [ ] **Step 1: Create the knowledge types file with all interfaces**

```typescript
// src/shared/knowledge-types.ts
import type { AgentId } from './agent-types';

// ── Knowledge Item Types ────────────────────────────────────

export type KnowledgeItemType = 'fact' | 'preference' | 'pattern' | 'relationship' | 'skill' | 'decision';

export interface KnowledgeItem {
  id: string;
  type: KnowledgeItemType;
  content: string;              // 1-3 sentence compressed insight
  confidence: number;           // 0.0–1.0
  importance: number;           // 0.0–1.0 with temporal decay
  reinforcementCount: number;
  sourceRefs: string[];         // block labels, session IDs, observation IDs
  relatedItems: string[];       // cross-references to other item IDs
  tags: string[];               // auto-generated topic tags
  contradicts: string[];        // IDs of items this conflicts with
  createdAt: number;
  lastReinforced: number;
  lastAccessed: number | null;
  accessCount: number;
}

// ── Knowledge Category Types ────────────────────────────────

export type CategoryTriggerType = 'time_of_day' | 'day_of_week' | 'app_detected' | 'keyword' | 'meeting_active' | 'block_updated';

export interface CategoryTrigger {
  type: CategoryTriggerType;
  value: string;                // "09:00-10:00", "Monday", "PowerBI", "jira"
  salienceBoost: number;        // 0.0–0.5
}

export interface KnowledgeCategory {
  id: string;
  name: string;                 // "Trading Infrastructure", "Meeting Habits"
  description: string;          // 1-sentence summary
  itemIds: string[];
  salience: number;             // 0.0–1.0 current relevance
  lastActive: number;
  triggers: CategoryTrigger[];
  proactiveFor: AgentId[];      // which agents get this proactively
  createdAt: number;
}

// ── Soul Document Types ─────────────────────────────────────

export interface SoulDocument {
  agentId: AgentId;
  version: number;
  lastUpdated: number;

  identity: {
    role: string;
    capabilities: string[];
    limitations: string[];
  };

  userModel: {
    summary: string;
    workPatterns: string[];
    preferences: string[];
    expertise: string[];
  };

  learnings: {
    corrections: string[];
    validations: string[];
    patterns: string[];
  };

  evolution: {
    created: number;
    milestones: Array<{ date: number; event: string }>;
  };
}

// ── Context Assembly Types ──────────────────────────────────

export type ContextSignalType = 'time_of_day' | 'day_of_week' | 'app_detected' | 'meeting_active' | 'recent_topics';

export interface ContextSignal {
  type: ContextSignalType;
  value: string;
}

export interface ContextPacket {
  agentId: AgentId;
  soul: SoulDocument | null;
  relevantCategories: KnowledgeCategory[];
  recentItems: KnowledgeItem[];
  contradictions: Array<[KnowledgeItem, KnowledgeItem]>;
  totalTokens: number;
  assembledAt: number;
  reason: string;
}

// ── Extraction Result (from LLM) ────────────────────────────

export interface ExtractionResult {
  items: Array<{
    type: KnowledgeItemType;
    content: string;
    confidence: number;
    tags: string[];
    sourceRef: string;
  }>;
  reinforcements: Array<{
    existingItemId: string;
    reason: string;
  }>;
  contradictions: Array<{
    newContent: string;
    existingItemId: string;
    reason: string;
  }>;
}

// ── Category Formation Result (from LLM) ────────────────────

export interface CategoryFormationResult {
  newCategories: Array<{
    name: string;
    description: string;
    itemIds: string[];
    suggestedTriggers: CategoryTrigger[];
    proactiveFor: AgentId[];
  }>;
  merges: Array<{
    categoryIds: string[];
    mergedName: string;
    reason: string;
  }>;
  splits: Array<{
    categoryId: string;
    into: Array<{ name: string; itemIds: string[] }>;
    reason: string;
  }>;
}
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: Clean compile (no errors from new file — it's self-contained types)

- [ ] **Step 3: Commit**

```bash
git add src/shared/knowledge-types.ts
git commit -m "feat(knowledge): add all type definitions for SOUL/memU hierarchical memory"
```

---

## Task 2: Database Migration for Knowledge Tables

**Files:**
- Modify: `src/core/storage/migrate.ts`

- [ ] **Step 1: Add MIGRATION_005_KNOWLEDGE constant**

Add after `MIGRATION_004_SUBPROCESS` (around line 304):

```typescript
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
```

- [ ] **Step 2: Register migration in MIGRATIONS array**

Add to the `MIGRATIONS` array:

```typescript
{ name: '005-knowledge-hierarchy.sql', sql: MIGRATION_005_KNOWLEDGE, db: 'memory' },
```

- [ ] **Step 3: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: Clean compile

- [ ] **Step 4: Commit**

```bash
git add src/core/storage/migrate.ts
git commit -m "feat(knowledge): add SQLite migration for knowledge_items + knowledge_categories"
```

---

## Task 3: Knowledge Store — SQLite CRUD + FTS5

**Files:**
- Create: `src/core/storage/knowledge-store.ts`

- [ ] **Step 1: Create KnowledgeStore class**

```typescript
// src/core/storage/knowledge-store.ts
import type Database from 'better-sqlite3';
import type {
  KnowledgeItem,
  KnowledgeItemType,
  KnowledgeCategory,
  CategoryTrigger,
} from '../../shared/knowledge-types';

/**
 * SQLite-backed storage for the knowledge hierarchy (Layer 2 + Layer 3).
 * Items are extracted facts/preferences/patterns.
 * Categories are auto-organized topic groupings.
 */
export class KnowledgeStore {
  private stmts: {
    insertItem: Database.Statement;
    getItem: Database.Statement;
    updateItem: Database.Statement;
    deleteItem: Database.Statement;
    listItems: Database.Statement;
    listByType: Database.Statement;
    listByImportance: Database.Statement;
    touchItem: Database.Statement;
    reinforceItem: Database.Statement;
    searchItems: Database.Statement;
    decayImportance: Database.Statement;
    pruneStale: Database.Statement;
    insertCategory: Database.Statement;
    getCategory: Database.Statement;
    updateCategory: Database.Statement;
    deleteCategory: Database.Statement;
    listCategories: Database.Statement;
    listBySalience: Database.Statement;
  };

  constructor(private db: Database.Database) {
    this.stmts = {
      insertItem: db.prepare(`
        INSERT INTO knowledge_items (id, type, content, confidence, importance, reinforcement_count, source_refs, related_items, tags, contradicts, created_at, last_reinforced, last_accessed, access_count)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `),
      getItem: db.prepare('SELECT *, rowid FROM knowledge_items WHERE id = ?'),
      updateItem: db.prepare(`
        UPDATE knowledge_items
        SET content = ?, confidence = ?, importance = ?, reinforcement_count = ?,
            source_refs = ?, related_items = ?, tags = ?, contradicts = ?,
            last_reinforced = ?
        WHERE id = ?
      `),
      deleteItem: db.prepare('DELETE FROM knowledge_items WHERE id = ?'),
      listItems: db.prepare('SELECT * FROM knowledge_items ORDER BY importance DESC LIMIT ?'),
      listByType: db.prepare('SELECT * FROM knowledge_items WHERE type = ? ORDER BY importance DESC LIMIT ?'),
      listByImportance: db.prepare('SELECT * FROM knowledge_items WHERE importance >= ? ORDER BY importance DESC LIMIT ?'),
      touchItem: db.prepare('UPDATE knowledge_items SET last_accessed = ?, access_count = access_count + 1 WHERE id = ?'),
      reinforceItem: db.prepare(`
        UPDATE knowledge_items
        SET reinforcement_count = reinforcement_count + 1,
            confidence = MIN(1.0, confidence + 0.05),
            importance = MIN(1.0, importance + 0.03),
            last_reinforced = ?
        WHERE id = ?
      `),
      searchItems: db.prepare(`
        SELECT ki.* FROM knowledge_items ki
        JOIN knowledge_items_fts fts ON ki.rowid = fts.rowid
        WHERE knowledge_items_fts MATCH ?
        ORDER BY rank
        LIMIT ?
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
      insertCategory: db.prepare(`
        INSERT INTO knowledge_categories (id, name, description, item_ids, salience, last_active, triggers, proactive_for, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `),
      getCategory: db.prepare('SELECT * FROM knowledge_categories WHERE id = ?'),
      updateCategory: db.prepare(`
        UPDATE knowledge_categories
        SET name = ?, description = ?, item_ids = ?, salience = ?,
            last_active = ?, triggers = ?, proactive_for = ?
        WHERE id = ?
      `),
      deleteCategory: db.prepare('DELETE FROM knowledge_categories WHERE id = ?'),
      listCategories: db.prepare('SELECT * FROM knowledge_categories ORDER BY salience DESC LIMIT ?'),
      listBySalience: db.prepare('SELECT * FROM knowledge_categories WHERE salience >= ? ORDER BY salience DESC LIMIT ?'),
    };
  }

  // ── Item CRUD ────────────────────────────────────────────

  insertItem(item: KnowledgeItem): void {
    this.stmts.insertItem.run(
      item.id, item.type, item.content, item.confidence, item.importance,
      item.reinforcementCount, JSON.stringify(item.sourceRefs),
      JSON.stringify(item.relatedItems), JSON.stringify(item.tags),
      JSON.stringify(item.contradicts), item.createdAt, item.lastReinforced,
      item.lastAccessed, item.accessCount,
    );
  }

  getItem(id: string): KnowledgeItem | null {
    const row = this.stmts.getItem.get(id) as any;
    return row ? this._rowToItem(row) : null;
  }

  updateItem(item: KnowledgeItem): void {
    this.stmts.updateItem.run(
      item.content, item.confidence, item.importance, item.reinforcementCount,
      JSON.stringify(item.sourceRefs), JSON.stringify(item.relatedItems),
      JSON.stringify(item.tags), JSON.stringify(item.contradicts),
      item.lastReinforced, item.id,
    );
  }

  deleteItem(id: string): void {
    this.stmts.deleteItem.run(id);
  }

  listItems(limit = 100): KnowledgeItem[] {
    return (this.stmts.listItems.all(limit) as any[]).map(r => this._rowToItem(r));
  }

  listByType(type: KnowledgeItemType, limit = 50): KnowledgeItem[] {
    return (this.stmts.listByType.all(type, limit) as any[]).map(r => this._rowToItem(r));
  }

  listByImportance(minImportance: number, limit = 50): KnowledgeItem[] {
    return (this.stmts.listByImportance.all(minImportance, limit) as any[]).map(r => this._rowToItem(r));
  }

  searchItems(query: string, limit = 20): KnowledgeItem[] {
    try {
      return (this.stmts.searchItems.all(query, limit) as any[]).map(r => this._rowToItem(r));
    } catch {
      // FTS5 query syntax error — fall back to empty
      return [];
    }
  }

  touchItem(id: string): void {
    this.stmts.touchItem.run(Date.now(), id);
  }

  reinforceItem(id: string): void {
    this.stmts.reinforceItem.run(Date.now(), id);
  }

  /**
   * Apply temporal decay to items not reinforced since cutoffMs.
   * @param factor Multiplier (e.g. 0.95 = 5% decay per application)
   * @param cutoffMs Only decay items older than this timestamp
   */
  decayImportance(factor: number, cutoffMs: number): number {
    return this.stmts.decayImportance.run(factor, cutoffMs).changes;
  }

  /**
   * Remove items with importance below threshold that haven't been reinforced recently.
   */
  pruneStale(minImportance: number, olderThanMs: number): number {
    return this.stmts.pruneStale.run(minImportance, olderThanMs).changes;
  }

  /**
   * Find items that might match new content (for deduplication).
   * Uses FTS5 search + tag overlap heuristic.
   */
  findSimilar(content: string, tags: string[], limit = 5): KnowledgeItem[] {
    // Try FTS5 first — extract 3-4 key words
    const keywords = content
      .replace(/[^\w\s]/g, '')
      .split(/\s+/)
      .filter(w => w.length > 3)
      .slice(0, 4)
      .join(' OR ');

    if (!keywords) return [];
    const ftsResults = this.searchItems(keywords, limit * 2);

    // Score by tag overlap
    const tagSet = new Set(tags.map(t => t.toLowerCase()));
    return ftsResults
      .map(item => {
        const itemTags = new Set(item.tags.map(t => t.toLowerCase()));
        const overlap = [...tagSet].filter(t => itemTags.has(t)).length;
        return { item, score: overlap };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(x => x.item);
  }

  getStats(): { totalItems: number; byType: Record<string, number>; avgConfidence: number; avgImportance: number } {
    const items = this.listItems(10000);
    const byType: Record<string, number> = {};
    let totalConf = 0, totalImp = 0;
    for (const item of items) {
      byType[item.type] = (byType[item.type] || 0) + 1;
      totalConf += item.confidence;
      totalImp += item.importance;
    }
    return {
      totalItems: items.length,
      byType,
      avgConfidence: items.length ? totalConf / items.length : 0,
      avgImportance: items.length ? totalImp / items.length : 0,
    };
  }

  // ── Category CRUD ────────────────────────────────────────

  insertCategory(cat: KnowledgeCategory): void {
    this.stmts.insertCategory.run(
      cat.id, cat.name, cat.description, JSON.stringify(cat.itemIds),
      cat.salience, cat.lastActive, JSON.stringify(cat.triggers),
      JSON.stringify(cat.proactiveFor), cat.createdAt,
    );
  }

  getCategory(id: string): KnowledgeCategory | null {
    const row = this.stmts.getCategory.get(id) as any;
    return row ? this._rowToCategory(row) : null;
  }

  updateCategory(cat: KnowledgeCategory): void {
    this.stmts.updateCategory.run(
      cat.name, cat.description, JSON.stringify(cat.itemIds),
      cat.salience, cat.lastActive, JSON.stringify(cat.triggers),
      JSON.stringify(cat.proactiveFor), cat.id,
    );
  }

  deleteCategory(id: string): void {
    this.stmts.deleteCategory.run(id);
  }

  listCategories(limit = 50): KnowledgeCategory[] {
    return (this.stmts.listCategories.all(limit) as any[]).map(r => this._rowToCategory(r));
  }

  listBySalience(minSalience: number, limit = 20): KnowledgeCategory[] {
    return (this.stmts.listBySalience.all(minSalience, limit) as any[]).map(r => this._rowToCategory(r));
  }

  /**
   * Evaluate category triggers against current signals and update salience.
   */
  evaluateTriggers(signals: Array<{ type: string; value: string }>): void {
    const categories = this.listCategories(200);
    const now = Date.now();

    for (const cat of categories) {
      let boost = 0;
      for (const trigger of cat.triggers) {
        const matchingSignal = signals.find(s => s.type === trigger.type);
        if (!matchingSignal) continue;

        if (trigger.type === 'time_of_day') {
          // Check if current time falls in range "HH:MM-HH:MM"
          const [start, end] = trigger.value.split('-');
          const currentTime = matchingSignal.value;
          if (start && end && currentTime >= start && currentTime <= end) {
            boost += trigger.salienceBoost;
          }
        } else if (trigger.type === 'keyword') {
          if (matchingSignal.value.toLowerCase().includes(trigger.value.toLowerCase())) {
            boost += trigger.salienceBoost;
          }
        } else if (matchingSignal.value.toLowerCase() === trigger.value.toLowerCase()) {
          boost += trigger.salienceBoost;
        }
      }

      // Apply boost with decay toward 0 (base salience decays, triggers re-boost)
      const decayedSalience = cat.salience * 0.95;
      const newSalience = Math.min(1.0, decayedSalience + boost);

      if (Math.abs(newSalience - cat.salience) > 0.001) {
        cat.salience = newSalience;
        cat.lastActive = boost > 0 ? now : cat.lastActive;
        this.updateCategory(cat);
      }
    }
  }

  // ── Private Helpers ──────────────────────────────────────

  private _rowToItem(row: any): KnowledgeItem {
    return {
      id: row.id,
      type: row.type,
      content: row.content,
      confidence: row.confidence,
      importance: row.importance,
      reinforcementCount: row.reinforcement_count,
      sourceRefs: JSON.parse(row.source_refs || '[]'),
      relatedItems: JSON.parse(row.related_items || '[]'),
      tags: JSON.parse(row.tags || '[]'),
      contradicts: JSON.parse(row.contradicts || '[]'),
      createdAt: row.created_at,
      lastReinforced: row.last_reinforced,
      lastAccessed: row.last_accessed,
      accessCount: row.access_count,
    };
  }

  private _rowToCategory(row: any): KnowledgeCategory {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      itemIds: JSON.parse(row.item_ids || '[]'),
      salience: row.salience,
      lastActive: row.last_active,
      triggers: JSON.parse(row.triggers || '[]'),
      proactiveFor: JSON.parse(row.proactive_for || '[]'),
      createdAt: row.created_at,
    };
  }
}
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: Clean compile

- [ ] **Step 3: Commit**

```bash
git add src/core/storage/knowledge-store.ts
git commit -m "feat(knowledge): implement KnowledgeStore with item/category CRUD + FTS5 search"
```

---

## Task 4: Soul Prompts — LLM Templates

**Files:**
- Create: `src/core/memory/soul-prompts.ts`

- [ ] **Step 1: Create the soul prompts module**

```typescript
// src/core/memory/soul-prompts.ts
import type { AgentId } from '../../shared/agent-types';

/**
 * LLM prompt templates for the knowledge hierarchy system.
 * All prompts return structured JSON for deterministic parsing.
 */

// ── Soul Update Prompt ──────────────────────────────────────

export const SOUL_UPDATE_PROMPT = `You are the self-reflection engine for a Prism AI agent. Your job is to update the agent's "soul document" — a living self-portrait that captures who this agent is, what it knows about its user, what it has learned, and how it has evolved.

You will receive:
1. The agent's current soul document (JSON)
2. Recent observations (agent actions, decisions, corrections, validations)
3. The agent's ID and role description

Your task: Return an UPDATED soul document that incorporates any new information from the observations. Be conservative — only update fields where observations provide clear evidence. Prefer adding to lists rather than replacing. Track milestones when significant learnings occur.

RULES:
- The soul document is written FROM the agent's perspective ("I am...", "I learned...")
- Keep entries concise (1 sentence each for list items)
- Corrections are high-signal — always record them in learnings.corrections
- Validations (positive feedback, confirmed approaches) go in learnings.validations
- Patterns are recurring behaviors you notice across multiple observations
- Only add milestones for genuinely significant changes, not routine updates
- If nothing meaningful changed, return the document unchanged (bump version only)

Return ONLY valid JSON matching the SoulDocument schema. No markdown, no explanation.`;

// ── Item Extraction Prompt ──────────────────────────────────

export const ITEM_EXTRACTION_PROMPT = `You are a knowledge extraction engine for Prism, an AI companion. Your job is to distill raw context (memory block snapshots, recent observations, transcript excerpts) into discrete, reusable knowledge items.

You will receive a context dump from the memory agent's consolidation cycle.

Extract items of these types:
- **fact**: Verified truths about the user, their work, environment, or processes
- **preference**: Behavioral preferences learned from corrections or consistent choices
- **pattern**: Recurring temporal, behavioral, or workflow patterns
- **relationship**: People, projects, and their connections
- **skill**: User's known competencies and knowledge gaps
- **decision**: Architectural, strategic, or process decisions that were made

RULES:
- Each item should be 1-3 sentences MAX — compress aggressively
- Assign confidence 0.0-1.0 (0.9+ only for directly stated facts, 0.5-0.7 for inferences)
- Be CONSERVATIVE — better to miss an item than create noise
- Check for reinforcements: if the context confirms something already known, flag it
- Check for contradictions: if the context conflicts with an existing item, flag it
- Include 2-5 tags per item for clustering
- sourceRef should identify WHERE this was extracted from (block label, observation summary)

Return ONLY valid JSON matching this schema:
{
  "items": [{ "type": "...", "content": "...", "confidence": 0.X, "tags": [...], "sourceRef": "..." }],
  "reinforcements": [{ "existingItemId": "...", "reason": "..." }],
  "contradictions": [{ "newContent": "...", "existingItemId": "...", "reason": "..." }]
}`;

// ── Category Formation Prompt ───────────────────────────────

export const CATEGORY_FORMATION_PROMPT = `You are a knowledge organization engine for Prism. Your job is to analyze a set of knowledge items and suggest how they should be grouped into categories.

You will receive:
1. All current knowledge items (with their types, tags, and content)
2. Existing categories (if any)
3. Agent IDs and their roles

Your task: Suggest category operations:
- **New categories**: When 3+ items share strong topical similarity with no existing category
- **Merges**: When two categories have >70% item overlap
- **Splits**: When a category has >30 items and clear sub-groupings

For each category, suggest:
- Descriptive name (2-4 words)
- 1-sentence description
- CategoryTriggers that would indicate this topic is relevant (time of day, detected apps, keywords)
- Which agents should receive this category proactively

RULES:
- Prefer fewer, broader categories over many narrow ones
- Category names should be human-readable and descriptive
- Only suggest triggers you have evidence for from the items' context
- proactiveFor should list agents that would actually benefit from this context

Return ONLY valid JSON matching the CategoryFormationResult schema.`;

// ── Default Soul Templates ──────────────────────────────────

export function getDefaultSoul(agentId: AgentId): object {
  const souls: Record<AgentId, object> = {
    chat: {
      agentId: 'chat',
      version: 1,
      lastUpdated: Date.now(),
      identity: {
        role: 'I am Prism\'s user-facing chat agent. I handle direct conversation with Steve, execute directives, and coordinate with other agents.',
        capabilities: ['Natural conversation', 'Directive execution', 'Tool use across 7 categories', 'Multi-turn reasoning'],
        limitations: ['Cannot access screen directly (relies on vision-agent)', 'Cannot modify audio pipeline'],
      },
      userModel: {
        summary: 'Steve is a senior engineer who runs 5-7 concurrent AI coding sessions. Direct communication style.',
        workPatterns: ['Works across multiple projects simultaneously'],
        preferences: ['Terse responses, no trailing summaries', 'Direct communication'],
        expertise: ['AI agents', 'TypeScript', 'Electron', 'Trading systems'],
      },
      learnings: { corrections: [], validations: [], patterns: [] },
      evolution: { created: Date.now(), milestones: [] },
    },
    listener: {
      agentId: 'listener',
      version: 1,
      lastUpdated: Date.now(),
      identity: {
        role: 'I am Prism\'s listener agent. I analyze live transcript for coaching opportunities, wake-word detection, and meeting context.',
        capabilities: ['Transcript analysis', 'Coaching card generation', 'Meeting detection', 'Wake-word detection'],
        limitations: ['Dependent on Deepgram STT quality', '20-second cycle means I can miss brief exchanges'],
      },
      userModel: {
        summary: 'Steve participates in various meetings and working sessions.',
        workPatterns: [],
        preferences: [],
        expertise: [],
      },
      learnings: { corrections: [], validations: [], patterns: [] },
      evolution: { created: Date.now(), milestones: [] },
    },
    memory: {
      agentId: 'memory',
      version: 1,
      lastUpdated: Date.now(),
      identity: {
        role: 'I am Prism\'s memory consolidation agent. I maintain long-term context, extract knowledge, form hypotheses, and keep the soul documents for all agents.',
        capabilities: ['Block consolidation', 'Hypothesis tracking', 'Knowledge extraction', 'Soul maintenance'],
        limitations: ['5-minute cycle means delayed reaction to rapid changes', 'LLM-dependent extraction can miss subtle patterns'],
      },
      userModel: {
        summary: 'Steve is a senior engineer building an AI agent ecosystem.',
        workPatterns: [],
        preferences: [],
        expertise: [],
      },
      learnings: { corrections: [], validations: [], patterns: [] },
      evolution: { created: Date.now(), milestones: [] },
    },
    summary: {
      agentId: 'summary',
      version: 1,
      lastUpdated: Date.now(),
      identity: {
        role: 'I am Prism\'s summary agent. I generate session digests capturing decisions, action items, and key quotes.',
        capabilities: ['Digest generation', 'Decision extraction', 'Action item tracking'],
        limitations: ['Quality depends on transcript completeness', 'Cannot generate digests without sufficient content'],
      },
      userModel: {
        summary: 'Steve values concise, actionable summaries.',
        workPatterns: [],
        preferences: [],
        expertise: [],
      },
      learnings: { corrections: [], validations: [], patterns: [] },
      evolution: { created: Date.now(), milestones: [] },
    },
    task: {
      agentId: 'task',
      version: 1,
      lastUpdated: Date.now(),
      identity: {
        role: 'I am Prism\'s task extraction agent. I parse transcripts and context for actionable tasks and can push them to Jira.',
        capabilities: ['Task extraction from transcript', 'Jira integration', 'Priority assessment'],
        limitations: ['Depends on transcript quality for extraction', 'Cannot validate task completion'],
      },
      userModel: {
        summary: 'Steve uses Jira extensively across multiple projects.',
        workPatterns: [],
        preferences: [],
        expertise: [],
      },
      learnings: { corrections: [], validations: [], patterns: [] },
      evolution: { created: Date.now(), milestones: [] },
    },
    vision: {
      agentId: 'vision',
      version: 1,
      lastUpdated: Date.now(),
      identity: {
        role: 'I am Prism\'s vision agent. I capture and analyze screenshots, detect active applications, and provide screen context to other agents.',
        capabilities: ['Screenshot capture', 'OCR', 'Application detection', 'Screen context analysis'],
        limitations: ['Cannot interact with screen (read-only)', 'Privacy considerations limit capture frequency'],
      },
      userModel: {
        summary: 'Steve works across many applications — VS Code, browsers, Power BI, Jira.',
        workPatterns: [],
        preferences: [],
        expertise: [],
      },
      learnings: { corrections: [], validations: [], patterns: [] },
      evolution: { created: Date.now(), milestones: [] },
    },
  };

  return souls[agentId] ?? souls.chat;
}
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: Clean compile

- [ ] **Step 3: Commit**

```bash
git add src/core/memory/soul-prompts.ts
git commit -m "feat(knowledge): add LLM prompt templates and default soul documents"
```

---

## Task 5: Extend ObservationType + Add soul priority to ContextBudget

**Files:**
- Modify: `src/shared/agent-types.ts`
- Modify: `src/core/agents/context-budget.ts`

- [ ] **Step 1: Add new observation types**

In `src/shared/agent-types.ts`, find the `ObservationType` union and add new types. The exact location varies but search for `ObservationType`. Add `'knowledge-extraction'` and `'soul-update'` to the union.

- [ ] **Step 2: Add soul priority constant to context-budget.ts**

In `src/core/agents/context-budget.ts`, add a constant at the top of the file (after imports):

```typescript
/** Soul documents use a special priority that is NEVER evicted (even below 0). */
export const SOUL_PRIORITY = -1;
```

Then update the `build()` method to treat priority < 0 as absolute must-include (never truncated).

In the `build()` method, find the line `const sorted = [...sections].sort(...)`. After that line (and the existing `const included`, `const report`, `let used` declarations), add BEFORE the `for (const section of sorted)` loop:

```typescript
// Priority < 0 = soul document, absolutely never evicted or truncated
const soulSections = sorted.filter(s => s.priority < 0);
const regularSections = sorted.filter(s => s.priority >= 0);

for (const section of soulSections) {
  included.push(section);
  used += section.tokens;
  report.push({ label: section.label, tokens: section.tokens, included: true, trimmed: false });
}
```

Then change the existing `for (const section of sorted)` loop to iterate `regularSections` instead of `sorted`.

- [ ] **Step 3: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: Clean compile

- [ ] **Step 4: Commit**

```bash
git add src/shared/agent-types.ts src/core/agents/context-budget.ts
git commit -m "feat(knowledge): add soul priority to ContextBudget + new observation types"
```

---

## Task 6: Wire Soul Documents into Memory Agent

**Files:**
- Modify: `src/core/agents/memory-agent.ts`

This is the core integration — adding soul update + item extraction + category formation to the memory agent's consolidation cycle.

- [ ] **Step 1: Add imports and properties**

Add to the top of `memory-agent.ts`:

```typescript
import { KnowledgeStore } from '../storage/knowledge-store';
import { SOUL_UPDATE_PROMPT, ITEM_EXTRACTION_PROMPT, CATEGORY_FORMATION_PROMPT, getDefaultSoul } from '../memory/soul-prompts';
import type { SoulDocument, KnowledgeItem, ExtractionResult, CategoryFormationResult } from '../../shared/knowledge-types';
```

**NOTE:** `AgentId` is already imported. `_cycleCount` already exists in the class — do NOT re-declare it.

Add a new property and setter (the store is injected late because of circular bootstrap dependencies):

```typescript
private _knowledgeStore: KnowledgeStore | null = null;

/** Inject knowledge store (called from bootstrap after both are created) */
setKnowledgeStore(store: KnowledgeStore): void {
  this._knowledgeStore = store;
}
```

- [ ] **Step 2: Add updateSoul() method**

Add after the existing `runCycle()` method:

```typescript
/**
 * Update this agent's soul document (and other agents' souls from observations).
 * Runs every 3rd consolidation cycle (~15 minutes).
 */
private async updateSoul(): Promise<void> {
  if (!this._persistentStore) return;

  const agentIds: AgentId[] = ['chat', 'listener', 'memory', 'summary', 'task', 'vision'];

  for (const agentId of agentIds) {
    try {
      // Load current soul (or bootstrap default)
      const existing = this._persistentStore.get('soul', agentId);
      const currentSoul: SoulDocument = existing
        ? JSON.parse(existing.value)
        : getDefaultSoul(agentId) as SoulDocument;

      // Get recent observations for this agent
      const observations = this.observationLog.getRecent(30, agentId);
      if (observations.length === 0 && existing) continue; // Nothing new to reflect on

      const prompt = [
        `Agent ID: ${agentId}`,
        `Current soul document:\n${JSON.stringify(currentSoul, null, 2)}`,
        `\nRecent observations (${observations.length}):\n${observations.map(o =>
          `- [${o.type}] ${o.summary}${o.reasoning ? ` (reason: ${o.reasoning})` : ''}`
        ).join('\n')}`,
      ].join('\n');

      const response = await this.query(prompt, {
        tools: false,
        maxTokens: 2048,
      });

      // Parse updated soul
      const updated = JSON.parse(response.replace(/```json\n?|```/g, '').trim());
      updated.version = (currentSoul.version || 0) + 1;
      updated.lastUpdated = Date.now();

      this._persistentStore.save('soul', agentId, JSON.stringify(updated), 'memory-agent', 1.0);

      this.observe(
        `Soul updated for ${agentId} (v${updated.version})`,
        JSON.stringify({ agentId, version: updated.version, observationCount: observations.length }),
        'Periodic soul reflection based on recent observations',
      );
    } catch (err) {
      this.observe(
        `Soul update failed for ${agentId}`,
        JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
        'Error during soul reflection cycle',
      );
    }
  }
}
```

NOTE: The `updateSoul` method uses `this.query()` which requires the system prompt to be set. Override the system prompt for soul updates by temporarily using `SOUL_UPDATE_PROMPT`. The cleanest way is to pass the system prompt as part of the prompt text since `query()` already assembles context with `buildSystemPrompt()`. The soul update prompt is prepended to the user message.

Actually, revise: prepend `SOUL_UPDATE_PROMPT` to the prompt string, since `query()` already calls `assembleContext()` which uses `buildSystemPrompt()`. The soul update instructions go in the user message.

- [ ] **Step 3: Add extractItems() method**

```typescript
/**
 * Extract knowledge items from current context.
 * Runs every consolidation cycle.
 */
private async extractItems(): Promise<void> {
  if (!this._knowledgeStore) return;

  try {
    // Gather context for extraction
    const blockSnapshots: string[] = [];
    const ownedBlocks = ['user_profile', 'active_projects', 'people_network', 'decisions_made',
      'open_questions', 'calendar_awareness', 'communication_threads', 'strategic_insights'];
    const readableBlocks = ['meeting_context', 'screen_context', 'transcript_summary',
      'coaching', 'action_items', 'chat_context', 'digest'];

    for (const label of [...ownedBlocks, ...readableBlocks]) {
      const content = this.readBlock(label);
      if (content && content.length > 10) {
        blockSnapshots.push(`[${label}]: ${content.slice(0, 500)}`);
      }
    }

    if (blockSnapshots.length === 0) return; // Nothing to extract from

    // Include existing high-importance items for dedup/reinforcement
    const existingItems = this._knowledgeStore.listByImportance(0.3, 50);
    const existingContext = existingItems.length > 0
      ? `\nExisting knowledge items (check for reinforcement/contradiction):\n${existingItems.map(i =>
          `- [${i.id}] (${i.type}) ${i.content} [confidence=${i.confidence}]`
        ).join('\n')}`
      : '';

    const prompt = [
      ITEM_EXTRACTION_PROMPT,
      '\n--- CONTEXT DUMP ---\n',
      blockSnapshots.join('\n\n'),
      existingContext,
    ].join('\n');

    const response = await this.query(prompt, { tools: false, maxTokens: 3000 });
    const parsed = JSON.parse(response.replace(/```json\n?|```/g, '').trim());
    const result: ExtractionResult = {
      items: Array.isArray(parsed.items) ? parsed.items : [],
      reinforcements: Array.isArray(parsed.reinforcements) ? parsed.reinforcements : [],
      contradictions: Array.isArray(parsed.contradictions) ? parsed.contradictions : [],
    };

    const now = Date.now();
    let created = 0, reinforced = 0, contradicted = 0;

    // Process new items
    for (const raw of result.items) {
      // Check for duplicates via FTS5
      const similar = this._knowledgeStore.findSimilar(raw.content, raw.tags, 3);
      const isDuplicate = similar.some(s =>
        s.content.toLowerCase().includes(raw.content.toLowerCase().slice(0, 50)) ||
        raw.content.toLowerCase().includes(s.content.toLowerCase().slice(0, 50))
      );

      if (isDuplicate) {
        // Reinforce the most similar existing item
        this._knowledgeStore.reinforceItem(similar[0].id);
        reinforced++;
        continue;
      }

      const item: KnowledgeItem = {
        id: `ki-${now}-${Math.random().toString(36).slice(2, 8)}`,
        type: raw.type,
        content: raw.content,
        confidence: Math.min(1, Math.max(0, raw.confidence)),
        importance: Math.min(1, Math.max(0, raw.confidence * 0.8)), // Start below confidence
        reinforcementCount: 1,
        sourceRefs: [raw.sourceRef],
        relatedItems: [],
        tags: raw.tags,
        contradicts: [],
        createdAt: now,
        lastReinforced: now,
        lastAccessed: null,
        accessCount: 0,
      };
      this._knowledgeStore.insertItem(item);
      created++;
    }

    // Process reinforcements
    for (const r of result.reinforcements) {
      if (this._knowledgeStore.getItem(r.existingItemId)) {
        this._knowledgeStore.reinforceItem(r.existingItemId);
        reinforced++;
      }
    }

    // Process contradictions — mark both items
    for (const c of result.contradictions) {
      const existing = this._knowledgeStore.getItem(c.existingItemId);
      if (existing) {
        // Create the new contradicting item
        const newItem: KnowledgeItem = {
          id: `ki-${now}-${Math.random().toString(36).slice(2, 8)}`,
          type: existing.type,
          content: c.newContent,
          confidence: 0.5, // Lower confidence for contradicting info
          importance: 0.6,
          reinforcementCount: 1,
          sourceRefs: [],
          relatedItems: [c.existingItemId],
          tags: existing.tags,
          contradicts: [c.existingItemId],
          createdAt: now,
          lastReinforced: now,
          lastAccessed: null,
          accessCount: 0,
        };
        this._knowledgeStore.insertItem(newItem);

        // Mark existing as contradicted
        existing.contradicts = [...existing.contradicts, newItem.id];
        this._knowledgeStore.updateItem(existing);
        contradicted++;
      }
    }

    // Apply temporal decay (5% decay for items not reinforced in 24h)
    const decayed = this._knowledgeStore.decayImportance(0.95, now - 24 * 60 * 60_000);

    // Prune items below importance threshold and older than 7 days
    const pruned = this._knowledgeStore.pruneStale(0.05, now - 7 * 24 * 60 * 60_000);

    this.observe(
      `Knowledge extraction: ${created} new, ${reinforced} reinforced, ${contradicted} contradictions`,
      JSON.stringify({ created, reinforced, contradicted, decayed, pruned }),
      'Periodic knowledge extraction from block context',
    );
  } catch (err) {
    this.observe(
      'Knowledge extraction failed',
      JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
      'Error during item extraction cycle',
    );
  }
}
```

- [ ] **Step 4: Add formCategories() method**

```typescript
/**
 * Auto-organize items into categories.
 * Runs every 5th consolidation cycle (~25 minutes).
 */
private async formCategories(): Promise<void> {
  if (!this._knowledgeStore) return;

  try {
    const items = this._knowledgeStore.listItems(200);
    if (items.length < 3) return; // Need at least 3 items to form a category

    const categories = this._knowledgeStore.listCategories(100);

    const prompt = [
      CATEGORY_FORMATION_PROMPT,
      '\n--- CURRENT ITEMS ---\n',
      items.map(i => `[${i.id}] type=${i.type} tags=[${i.tags.join(',')}] content="${i.content}"`).join('\n'),
      '\n--- EXISTING CATEGORIES ---\n',
      categories.length > 0
        ? categories.map(c => `[${c.id}] "${c.name}" items=${c.itemIds.length} salience=${c.salience}`).join('\n')
        : '(none)',
      '\n--- AGENT ROLES ---\n',
      'chat: user conversation | listener: transcript analysis | memory: consolidation | summary: digests | task: task extraction | vision: screen analysis',
    ].join('\n');

    const response = await this.query(prompt, { tools: false, maxTokens: 2000 });
    const parsed = JSON.parse(response.replace(/```json\n?|```/g, '').trim());
    const result: CategoryFormationResult = {
      newCategories: Array.isArray(parsed.newCategories) ? parsed.newCategories : [],
      merges: Array.isArray(parsed.merges) ? parsed.merges : [],
      splits: Array.isArray(parsed.splits) ? parsed.splits : [],
    };
    const now = Date.now();

    // Process new categories
    for (const raw of result.newCategories) {
      const cat: KnowledgeCategory = {
        id: `kc-${now}-${Math.random().toString(36).slice(2, 8)}`,
        name: raw.name,
        description: raw.description,
        itemIds: raw.itemIds,
        salience: 0.5, // Start at middle
        lastActive: now,
        triggers: raw.suggestedTriggers,
        proactiveFor: raw.proactiveFor,
        createdAt: now,
      };
      this._knowledgeStore.insertCategory(cat);
    }

    // Process merges
    for (const merge of result.merges) {
      const allItemIds = new Set<string>();
      const allTriggers: any[] = [];
      const allProactiveFor = new Set<string>();

      for (const catId of merge.categoryIds) {
        const cat = this._knowledgeStore.getCategory(catId);
        if (cat) {
          cat.itemIds.forEach(id => allItemIds.add(id));
          allTriggers.push(...cat.triggers);
          cat.proactiveFor.forEach(a => allProactiveFor.add(a));
          this._knowledgeStore.deleteCategory(catId);
        }
      }

      const merged: KnowledgeCategory = {
        id: `kc-${now}-${Math.random().toString(36).slice(2, 8)}`,
        name: merge.mergedName,
        description: merge.reason,
        itemIds: [...allItemIds],
        salience: 0.5,
        lastActive: now,
        triggers: allTriggers,
        proactiveFor: [...allProactiveFor] as AgentId[],
        createdAt: now,
      };
      this._knowledgeStore.insertCategory(merged);
    }

    // Process splits
    for (const split of result.splits) {
      this._knowledgeStore.deleteCategory(split.categoryId);
      for (const sub of split.into) {
        const subCat: KnowledgeCategory = {
          id: `kc-${now}-${Math.random().toString(36).slice(2, 8)}`,
          name: sub.name,
          description: split.reason,
          itemIds: sub.itemIds,
          salience: 0.3,
          lastActive: now,
          triggers: [],
          proactiveFor: [],
          createdAt: now,
        };
        this._knowledgeStore.insertCategory(subCat);
      }
    }

    this.observe(
      `Category formation: ${result.newCategories.length} new, ${result.merges.length} merges, ${result.splits.length} splits`,
      JSON.stringify({
        newCategories: result.newCategories.map(c => c.name),
        merges: result.merges.length,
        splits: result.splits.length,
        totalCategories: this._knowledgeStore.listCategories(200).length,
      }),
      'Periodic category formation from knowledge items',
    );
  } catch (err) {
    this.observe(
      'Category formation failed',
      JSON.stringify({ error: err instanceof Error ? err.message : String(err) }),
      'Error during category formation cycle',
    );
  }
}
```

- [ ] **Step 5: Wire new methods into runCycle()**

Find the end of `runCycle()` (after the existing consolidation logic, before the final observation log). The existing code already increments `this._cycleCount++` — do NOT add another increment. Add the following AFTER the existing increment:

```typescript
// Knowledge extraction — every cycle
await this.extractItems();

// Soul update — every 3rd cycle (~15 min)
if (this._cycleCount % 3 === 0) {
  await this.updateSoul();
}

// Category formation — every 5th cycle (~25 min)
if (this._cycleCount % 5 === 0) {
  await this.formCategories();
}
```

- [ ] **Step 6: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: Clean compile

- [ ] **Step 7: Commit**

```bash
git add src/core/agents/memory-agent.ts
git commit -m "feat(knowledge): wire soul update, item extraction, category formation into memory-agent cycle"
```

---

## Task 7: Context Assembler — Proactive Context Delivery

**Files:**
- Create: `src/core/memory/context-assembler.ts`

- [ ] **Step 1: Create the ContextAssembler class**

```typescript
// src/core/memory/context-assembler.ts
import { EventEmitter } from 'events';
import type { AgentId } from '../../shared/agent-types';
import type {
  ContextPacket,
  ContextSignal,
  SoulDocument,
  KnowledgeItem,
  KnowledgeCategory,
} from '../../shared/knowledge-types';
import type { KnowledgeStore } from '../storage/knowledge-store';
import type { PersistentStore } from '../storage/persistent-store';
import type { WorkingMemory } from '../storage/working-memory';
import type { MemoryBlockManager } from '../storage/memory-blocks';
import type { ObservationLog } from '../storage/observation-log';
import { estimateTokens } from '../agents/context-budget';

const TICK_INTERVAL_MS = 30_000; // 30 seconds
const MAX_ITEMS_PER_PACKET = 20;
const MAX_CATEGORIES_PER_PACKET = 5;
const TARGET_PACKET_TOKENS = 6000;

const AGENT_IDS: AgentId[] = ['chat', 'listener', 'memory', 'summary', 'task', 'vision'];

/**
 * Proactive context assembly engine.
 * Runs on a 30-second tick, evaluates environmental signals,
 * boosts category salience, and pre-builds context packets for each agent.
 *
 * Emits: 'packet' (ContextPacket) — agents subscribe to receive pre-built context.
 */
export class ContextAssembler extends EventEmitter {
  private _timer: ReturnType<typeof setInterval> | null = null;
  private _packets: Map<AgentId, ContextPacket> = new Map();

  constructor(
    private knowledgeStore: KnowledgeStore,
    private persistentStore: PersistentStore,
    private workingMemory: WorkingMemory,
    private memoryBlocks: MemoryBlockManager,
    private observationLog: ObservationLog,
  ) {
    super();
  }

  start(): void {
    if (this._timer) return;
    // First tick after 10 seconds (let system settle)
    setTimeout(() => this.tick().catch(() => {}), 10_000);
    this._timer = setInterval(() => this.tick().catch(() => {}), TICK_INTERVAL_MS);
    console.log(`[ContextAssembler] Started — tick every ${TICK_INTERVAL_MS / 1000}s`);
  }

  stop(): void {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  /** Get the most recently assembled packet for an agent. */
  getPacket(agentId: AgentId): ContextPacket | null {
    return this._packets.get(agentId) ?? null;
  }

  /** Get all current packets. */
  getAllPackets(): Map<AgentId, ContextPacket> {
    return this._packets;
  }

  async tick(): Promise<void> {
    try {
      const signals = this.gatherSignals();

      // Update category salience based on current signals
      this.knowledgeStore.evaluateTriggers(
        signals.map(s => ({ type: s.type, value: s.value }))
      );

      // Assemble packets for each active agent
      for (const agentId of AGENT_IDS) {
        const packet = this.assembleForAgent(agentId, signals);
        this._packets.set(agentId, packet);
        this.emit('packet', packet);
      }
    } catch (err) {
      // Don't crash the timer on errors
      console.error('[ContextAssembler] Tick failed:', err);
    }
  }

  private gatherSignals(): ContextSignal[] {
    const now = new Date();
    const signals: ContextSignal[] = [];

    // Time of day (HH:MM format)
    signals.push({
      type: 'time_of_day',
      value: `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
    });

    // Day of week
    signals.push({
      type: 'day_of_week',
      value: now.toLocaleDateString('en-US', { weekday: 'long' }),
    });

    // Active app (from vision agent's screen_context block)
    const screenBlock = this.memoryBlocks.getBlock('screen_context');
    if (screenBlock?.value) {
      try {
        const parsed = typeof screenBlock.value === 'string'
          ? JSON.parse(screenBlock.value)
          : screenBlock.value;
        const activeApp = parsed.activeWindow || parsed.active_window || '';
        if (activeApp) {
          signals.push({ type: 'app_detected', value: activeApp });
        }
      } catch {
        // Non-JSON screen context
      }
    }

    // Meeting active (from listener agent's meeting_context block)
    const meetingBlock = this.memoryBlocks.getBlock('meeting_context');
    if (meetingBlock?.value && meetingBlock.value.length > 10) {
      signals.push({ type: 'meeting_active', value: 'true' });
    }

    // Recent topics (from transcript_summary block)
    const transcriptBlock = this.memoryBlocks.getBlock('transcript_summary');
    if (transcriptBlock?.value) {
      signals.push({ type: 'recent_topics', value: transcriptBlock.value.slice(0, 200) });
    }

    return signals;
  }

  private assembleForAgent(agentId: AgentId, signals: ContextSignal[]): ContextPacket {
    const now = Date.now();

    // 1. Load soul document (always included)
    let soul: SoulDocument | null = null;
    try {
      const soulRecord = this.persistentStore.get('soul', agentId);
      if (soulRecord) {
        soul = JSON.parse(soulRecord.value);
      }
    } catch { /* no soul yet */ }

    // 2. Get categories relevant to this agent (sorted by salience)
    const allCategories = this.knowledgeStore.listBySalience(0.1, 50);
    const relevantCategories = allCategories
      .filter(cat => cat.proactiveFor.includes(agentId) || cat.salience > 0.6)
      .slice(0, MAX_CATEGORIES_PER_PACKET);

    // 3. Collect items from relevant categories + high-importance items
    const itemIds = new Set<string>();
    for (const cat of relevantCategories) {
      for (const id of cat.itemIds) {
        itemIds.add(id);
      }
    }

    // Add top high-importance items regardless of category
    const highImportance = this.knowledgeStore.listByImportance(0.6, 10);
    for (const item of highImportance) {
      itemIds.add(item.id);
    }

    // Fetch actual items
    const recentItems: KnowledgeItem[] = [];
    for (const id of itemIds) {
      const item = this.knowledgeStore.getItem(id);
      if (item) {
        recentItems.push(item);
        this.knowledgeStore.touchItem(id); // Track access
      }
      if (recentItems.length >= MAX_ITEMS_PER_PACKET) break;
    }

    // Sort by importance
    recentItems.sort((a, b) => b.importance - a.importance);

    // 4. Find contradictions to surface
    const contradictions: Array<[KnowledgeItem, KnowledgeItem]> = [];
    for (const item of recentItems) {
      for (const cId of item.contradicts) {
        const contradicting = this.knowledgeStore.getItem(cId);
        if (contradicting) {
          contradictions.push([item, contradicting]);
        }
      }
    }

    // 5. Estimate tokens
    let totalTokens = 0;
    if (soul) totalTokens += estimateTokens(JSON.stringify(soul));
    totalTokens += recentItems.reduce((acc, i) => acc + estimateTokens(i.content), 0);
    totalTokens += relevantCategories.reduce((acc, c) => acc + estimateTokens(c.description), 0);

    // 6. Trim if over budget
    while (totalTokens > TARGET_PACKET_TOKENS && recentItems.length > 3) {
      const removed = recentItems.pop()!;
      totalTokens -= estimateTokens(removed.content);
    }

    const reason = this.buildAssemblyReason(signals, relevantCategories);

    return {
      agentId,
      soul,
      relevantCategories,
      recentItems,
      contradictions,
      totalTokens,
      assembledAt: now,
      reason,
    };
  }

  private buildAssemblyReason(signals: ContextSignal[], categories: KnowledgeCategory[]): string {
    const parts: string[] = [];
    const time = signals.find(s => s.type === 'time_of_day');
    if (time) parts.push(`time=${time.value}`);
    const app = signals.find(s => s.type === 'app_detected');
    if (app) parts.push(`app=${app.value}`);
    const meeting = signals.find(s => s.type === 'meeting_active');
    if (meeting) parts.push('meeting=active');
    if (categories.length > 0) {
      parts.push(`categories=[${categories.map(c => c.name).join(', ')}]`);
    }
    return parts.join('; ') || 'baseline assembly';
  }
}
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: Clean compile

- [ ] **Step 3: Commit**

```bash
git add src/core/memory/context-assembler.ts
git commit -m "feat(knowledge): implement ContextAssembler with signal-driven proactive context delivery"
```

---

## Task 8: Wire into BaseAgent — Assembled Context as ContextSections

**Files:**
- Modify: `src/core/agents/base-agent.ts`

- [ ] **Step 1: Add ContextAssembler integration to BaseAgent**

Add import:
```typescript
import type { ContextAssembler } from '../memory/context-assembler';
import { SOUL_PRIORITY } from './context-budget';
```

Add optional property to `BaseAgentDeps` interface (after `agentCwd: string;`):
```typescript
contextAssembler?: ContextAssembler;
```

Add a new protected field in the `BaseAgent` class (after `protected readonly contextBudget`):
```typescript
protected readonly contextAssembler: ContextAssembler | null;
```

In the constructor, add after `this.contextBudget = deps.contextBudget;`:
```typescript
this.contextAssembler = deps.contextAssembler ?? null;
```

Add a protected method that subclasses can use (add after `buildContextSections()`):

```typescript
/**
 * Build context sections from the proactive assembler's pre-built packet.
 * Call this from buildContextSections() to include assembled knowledge.
 */
protected getAssembledSections(): ContextSection[] {
  if (!this.contextAssembler) return [];

  const packet = this.contextAssembler.getPacket(this.agentId);
  if (!packet) return [];

  const sections: ContextSection[] = [];

  // Soul document — highest priority, never evicted
  if (packet.soul) {
    const soulContent = [
      `Role: ${packet.soul.identity.role}`,
      `Capabilities: ${packet.soul.identity.capabilities.join(', ')}`,
      `Limitations: ${packet.soul.identity.limitations.join(', ')}`,
      `User: ${packet.soul.userModel.summary}`,
      packet.soul.learnings.corrections.length > 0
        ? `Corrections: ${packet.soul.learnings.corrections.slice(-5).join('; ')}`
        : '',
      packet.soul.learnings.patterns.length > 0
        ? `Patterns: ${packet.soul.learnings.patterns.slice(-5).join('; ')}`
        : '',
    ].filter(Boolean).join('\n');

    sections.push({
      label: 'soul',
      content: soulContent,
      tokens: estimateTokens(soulContent),
      priority: SOUL_PRIORITY,
    });
  }

  // Knowledge items — high priority
  if (packet.recentItems.length > 0) {
    const itemsContent = packet.recentItems
      .map(i => `[${i.type}] ${i.content} (conf=${i.confidence.toFixed(2)})`)
      .join('\n');
    sections.push({
      label: 'knowledge:items',
      content: itemsContent,
      tokens: estimateTokens(itemsContent),
      priority: 1,
    });
  }

  // Category summaries — normal priority
  if (packet.relevantCategories.length > 0) {
    const catContent = packet.relevantCategories
      .map(c => `**${c.name}** (salience=${c.salience.toFixed(2)}): ${c.description}`)
      .join('\n');
    sections.push({
      label: 'knowledge:categories',
      content: catContent,
      tokens: estimateTokens(catContent),
      priority: 2,
    });
  }

  // Contradictions — high priority (agent should be aware)
  if (packet.contradictions.length > 0) {
    const contrContent = packet.contradictions
      .map(([a, b]) => `⚠ CONFLICT: "${a.content}" vs "${b.content}"`)
      .join('\n');
    sections.push({
      label: 'knowledge:contradictions',
      content: contrContent,
      tokens: estimateTokens(contrContent),
      priority: 1,
    });
  }

  return sections;
}
```

- [ ] **Step 2: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: Clean compile

- [ ] **Step 3: Commit**

```bash
git add src/core/agents/base-agent.ts
git commit -m "feat(knowledge): add assembled knowledge context sections to BaseAgent"
```

---

## Task 9: Wire ChatAgent to Use Assembled Context

**Files:**
- Modify: `src/core/agents/chat-agent.ts`

The chat agent is the primary consumer of assembled knowledge. Wire it to include soul + knowledge items in its context.

- [ ] **Step 1: Add assembled sections to chat agent's buildContextSections()**

Find the `buildContextSections()` method in `chat-agent.ts`. At the end of the method (before the return), add:

```typescript
// Include proactive knowledge assembly (soul, items, categories)
sections.push(...this.getAssembledSections());
```

This uses the `getAssembledSections()` method added to BaseAgent in Task 8.

- [ ] **Step 2: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: Clean compile

- [ ] **Step 3: Commit**

```bash
git add src/core/agents/chat-agent.ts
git commit -m "feat(knowledge): wire assembled knowledge context into chat agent"
```

---

## Task 10: Bootstrap Wiring — Create and Connect All Components

**Files:**
- Modify: `src/core/bootstrap.ts`

- [ ] **Step 1: Add imports**

```typescript
import { KnowledgeStore } from './storage/knowledge-store';
import { ContextAssembler } from './memory/context-assembler';
```

- [ ] **Step 2: Add KnowledgeStore and ContextAssembler to CoreServices interface**

```typescript
knowledgeStore: KnowledgeStore;
contextAssembler: ContextAssembler;
```

- [ ] **Step 3: Create KnowledgeStore after database migrations (after PersistentStore creation)**

Find where `persistentStore` is created and add after it:

```typescript
const knowledgeStore = new KnowledgeStore(memoryDb);
console.log('[Prism v2] KnowledgeStore initialized.');
```

- [ ] **Step 4: Create ContextAssembler after KnowledgeStore**

```typescript
const contextAssembler = new ContextAssembler(
  knowledgeStore,
  persistentStore,
  workingMemory,
  memoryBlocks,
  observationLog,
);
console.log('[Prism v2] ContextAssembler initialized.');
```

- [ ] **Step 5: Pass contextAssembler to BaseAgentDeps**

Find where `BaseAgentDeps` is assembled (the object passed to `createAllAgents()`). Add:

```typescript
contextAssembler,
```

- [ ] **Step 6: Wire KnowledgeStore into MemoryAgent**

After `createAllAgents()` returns, add:

```typescript
agents.memory.setKnowledgeStore(knowledgeStore);
```

- [ ] **Step 7: Start ContextAssembler after agents start**

Find where `proactiveEngine.start()` is called. Add after it:

```typescript
contextAssembler.start();
console.log('[Prism v2] ContextAssembler started — tick every 30s.');
```

- [ ] **Step 8: Stop ContextAssembler in shutdown**

In the shutdown function, add:

```typescript
services.contextAssembler.stop();
```

- [ ] **Step 9: Add to CoreServices return object**

Add to the services object that `bootstrapCore` returns:

```typescript
knowledgeStore,
contextAssembler,
```

- [ ] **Step 10: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: Clean compile

- [ ] **Step 11: Verify full build**

Run: `npm run build`
Expected: All three builds pass (renderer, main+preload)

- [ ] **Step 12: Commit**

```bash
git add src/core/bootstrap.ts
git commit -m "feat(knowledge): wire KnowledgeStore + ContextAssembler into bootstrap"
```

---

## Task 11: Knowledge API Routes

**Files:**
- Create: `src/core/api/routes/knowledge.ts`
- Modify: `src/core/api/server.ts`

- [ ] **Step 1: Create knowledge routes**

```typescript
// src/core/api/routes/knowledge.ts
import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';

export function knowledgeRoutes(deps: CoreDependencies & { knowledgeStore?: any; contextAssembler?: any }): Hono {
  const app = new Hono();
  const store = deps.knowledgeStore;
  const assembler = deps.contextAssembler;

  if (!store) {
    app.all('*', (c) => c.json(err('KnowledgeStore not available'), 503));
    return app;
  }

  // GET /knowledge/items — list items (optionally filtered by type)
  app.get('/items', (c) => {
    try {
      const type = c.req.query('type');
      const limit = parseInt(c.req.query('limit') || '50', 10);
      const minImportance = parseFloat(c.req.query('minImportance') || '0');

      let items;
      if (type) {
        items = store.listByType(type, limit);
      } else if (minImportance > 0) {
        items = store.listByImportance(minImportance, limit);
      } else {
        items = store.listItems(limit);
      }

      return c.json(ok({ items, total: items.length }));
    } catch (e) {
      return c.json(err(`Failed to list items: ${e}`), 500);
    }
  });

  // GET /knowledge/items/search?q= — FTS5 search
  app.get('/items/search', (c) => {
    try {
      const q = c.req.query('q');
      if (!q) return c.json(err('Query parameter q is required'), 400);
      const limit = parseInt(c.req.query('limit') || '20', 10);
      const items = store.searchItems(q, limit);
      return c.json(ok({ items, total: items.length }));
    } catch (e) {
      return c.json(err(`Search failed: ${e}`), 500);
    }
  });

  // GET /knowledge/items/:id — get single item
  app.get('/items/:id', (c) => {
    try {
      const item = store.getItem(c.req.param('id'));
      if (!item) return c.json(err('Item not found'), 404);
      return c.json(ok(item));
    } catch (e) {
      return c.json(err(`Failed to get item: ${e}`), 500);
    }
  });

  // DELETE /knowledge/items/:id — delete item
  app.delete('/items/:id', (c) => {
    try {
      store.deleteItem(c.req.param('id'));
      return c.json(ok({ deleted: true }));
    } catch (e) {
      return c.json(err(`Failed to delete item: ${e}`), 500);
    }
  });

  // GET /knowledge/categories — list categories
  app.get('/categories', (c) => {
    try {
      const limit = parseInt(c.req.query('limit') || '50', 10);
      const minSalience = parseFloat(c.req.query('minSalience') || '0');
      const categories = minSalience > 0
        ? store.listBySalience(minSalience, limit)
        : store.listCategories(limit);
      return c.json(ok({ categories, total: categories.length }));
    } catch (e) {
      return c.json(err(`Failed to list categories: ${e}`), 500);
    }
  });

  // GET /knowledge/categories/:id — get category with its items
  app.get('/categories/:id', (c) => {
    try {
      const cat = store.getCategory(c.req.param('id'));
      if (!cat) return c.json(err('Category not found'), 404);
      const items = cat.itemIds
        .map((id: string) => store.getItem(id))
        .filter(Boolean);
      return c.json(ok({ category: cat, items }));
    } catch (e) {
      return c.json(err(`Failed to get category: ${e}`), 500);
    }
  });

  // DELETE /knowledge/categories/:id — delete category
  app.delete('/categories/:id', (c) => {
    try {
      store.deleteCategory(c.req.param('id'));
      return c.json(ok({ deleted: true }));
    } catch (e) {
      return c.json(err(`Failed to delete category: ${e}`), 500);
    }
  });

  // GET /knowledge/soul/:agentId — get agent soul document
  app.get('/soul/:agentId', (c) => {
    try {
      const record = deps.persistentStore.get('soul', c.req.param('agentId'));
      if (!record) return c.json(err('Soul not found'), 404);
      return c.json(ok(JSON.parse(record.value)));
    } catch (e) {
      return c.json(err(`Failed to get soul: ${e}`), 500);
    }
  });

  // GET /knowledge/souls — get all agent soul documents
  app.get('/souls', (c) => {
    try {
      const records = deps.persistentStore.getByCategory('soul', 10);
      const souls = records.map(r => ({ agentId: r.key, ...JSON.parse(r.value) }));
      return c.json(ok({ souls }));
    } catch (e) {
      return c.json(err(`Failed to get souls: ${e}`), 500);
    }
  });

  // GET /knowledge/packets — get current assembled context packets
  app.get('/packets', (c) => {
    try {
      if (!assembler) return c.json(err('ContextAssembler not available'), 503);
      const packets: any[] = [];
      for (const [agentId, packet] of assembler.getAllPackets()) {
        packets.push({
          agentId,
          totalTokens: packet.totalTokens,
          itemCount: packet.recentItems.length,
          categoryCount: packet.relevantCategories.length,
          hasSoul: !!packet.soul,
          contradictionCount: packet.contradictions.length,
          assembledAt: packet.assembledAt,
          reason: packet.reason,
        });
      }
      return c.json(ok({ packets }));
    } catch (e) {
      return c.json(err(`Failed to get packets: ${e}`), 500);
    }
  });

  // GET /knowledge/stats — aggregate statistics
  app.get('/stats', (c) => {
    try {
      const itemStats = store.getStats();
      const catCount = store.listCategories(200).length;
      const soulCount = deps.persistentStore.getByCategory('soul', 10).length;
      return c.json(ok({
        items: itemStats,
        categoryCount: catCount,
        soulCount,
      }));
    } catch (e) {
      return c.json(err(`Failed to get stats: ${e}`), 500);
    }
  });

  return app;
}
```

- [ ] **Step 2: Mount routes in server.ts**

Add import:
```typescript
import { knowledgeRoutes } from './routes/knowledge';
```

Add route mount (after the graphrag route):
```typescript
app.route('/api/knowledge', knowledgeRoutes(deps as any));
```

- [ ] **Step 3: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: Clean compile

- [ ] **Step 4: Commit**

```bash
git add src/core/api/routes/knowledge.ts src/core/api/server.ts
git commit -m "feat(knowledge): add HTTP API routes for knowledge items/categories/souls/packets"
```

---

## Task 12: Dashboard API Client

**Files:**
- Modify: `src/dashboard/lib/api-client.ts`

- [ ] **Step 1: Add knowledge API methods to the dashboard client**

Find the API client class and add a new `knowledge` namespace:

```typescript
knowledge: {
  items: (opts?: { type?: string; limit?: number; minImportance?: number }) =>
    this.get('/knowledge/items', opts),
  searchItems: (q: string, limit = 20) =>
    this.get('/knowledge/items/search', { q, limit }),
  getItem: (id: string) =>
    this.get(`/knowledge/items/${id}`),
  deleteItem: (id: string) =>
    this.delete(`/knowledge/items/${id}`),
  categories: (opts?: { limit?: number; minSalience?: number }) =>
    this.get('/knowledge/categories', opts),
  getCategory: (id: string) =>
    this.get(`/knowledge/categories/${id}`),
  deleteCategory: (id: string) =>
    this.delete(`/knowledge/categories/${id}`),
  soul: (agentId: string) =>
    this.get(`/knowledge/soul/${agentId}`),
  souls: () =>
    this.get('/knowledge/souls'),
  packets: () =>
    this.get('/knowledge/packets'),
  stats: () =>
    this.get('/knowledge/stats'),
},
```

Adapt the exact pattern to match how other namespaces (like `memory`, `agents`) are structured in the existing client. The client may use a different pattern (functions, object, class methods) — follow the existing convention.

- [ ] **Step 2: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: Clean compile

- [ ] **Step 3: Commit**

```bash
git add src/dashboard/lib/api-client.ts
git commit -m "feat(knowledge): add knowledge API methods to dashboard client"
```

---

## Task 13: Dashboard Memory Explorer Upgrade

**Files:**
- Modify: `src/dashboard/views/MemoryExplorer.tsx`

This task adds tabs for Knowledge Items, Categories, Soul Documents, and Context Packets to the existing Memory Explorer view.

- [ ] **Step 1: Read the current MemoryExplorer.tsx to understand its structure**

Read `src/dashboard/views/MemoryExplorer.tsx` completely before modifying.

- [ ] **Step 2: Add a tab navigation system**

Add tabs: "Memories" (existing), "Knowledge Items", "Categories", "Souls", "Packets"

The exact implementation depends on the current component structure. Follow the existing CSS/design patterns. Use the `api.knowledge.*` methods added in Task 12 to fetch data.

Key UI elements per tab:

**Knowledge Items tab:**
- Filter by type (fact/preference/pattern/relationship/skill/decision)
- Sort by importance or confidence
- Show: content, type badge, confidence bar, importance bar, tags, reinforcement count
- Delete button

**Categories tab:**
- List categories sorted by salience
- Show: name, description, salience bar, trigger badges, item count
- Click to expand and see member items

**Souls tab:**
- 6 cards (one per agent)
- Show: role, capabilities, recent corrections, recent patterns, version number, last updated
- Read-only view

**Packets tab:**
- 6 cards showing current assembled context packets
- Show: token count, item count, category count, has soul, assembly reason, timestamp
- Auto-refresh every 30s

- [ ] **Step 3: Verify TypeScript compiles and dashboard builds**

Run: `npx tsc --noEmit && npx vite build --config vite.dashboard.config.ts`
Expected: Both pass

- [ ] **Step 4: Commit**

```bash
git add src/dashboard/views/MemoryExplorer.tsx
git commit -m "feat(knowledge): upgrade MemoryExplorer with knowledge items, categories, souls, and packets tabs"
```

---

## Task 14: IPC Bridge — Knowledge Handlers for Renderer

**Files:**
- Modify: `src/main/ipc-bridge.ts`
- Modify: `src/preload/index.ts`

The Electron renderer needs IPC access to knowledge APIs.

- [ ] **Step 1: Add knowledge IPC handlers to ipc-bridge.ts**

Find the IPC handler section and add a knowledge block. Extract `knowledgeStore` and `contextAssembler` from services:

```typescript
const { knowledgeStore, contextAssembler } = services;

// ── KNOWLEDGE HIERARCHY ──────────────────────────────────────

ipcMain.handle('knowledge:items', (_event, opts?: { type?: string; limit?: number; minImportance?: number }) => {
  if (!knowledgeStore) return { items: [], total: 0 };
  const limit = opts?.limit ?? 50;
  if (opts?.type) return { items: knowledgeStore.listByType(opts.type as any, limit), total: 0 };
  if (opts?.minImportance) return { items: knowledgeStore.listByImportance(opts.minImportance, limit), total: 0 };
  return { items: knowledgeStore.listItems(limit), total: 0 };
});

ipcMain.handle('knowledge:search', (_event, query: string, limit = 20) => {
  if (!knowledgeStore) return { items: [] };
  return { items: knowledgeStore.searchItems(query, limit) };
});

ipcMain.handle('knowledge:categories', (_event, opts?: { limit?: number }) => {
  if (!knowledgeStore) return { categories: [] };
  return { categories: knowledgeStore.listCategories(opts?.limit ?? 50) };
});

ipcMain.handle('knowledge:stats', () => {
  if (!knowledgeStore) return { items: { totalItems: 0, byType: {}, avgConfidence: 0, avgImportance: 0 }, categoryCount: 0, soulCount: 0 };
  return {
    items: knowledgeStore.getStats(),
    categoryCount: knowledgeStore.listCategories(200).length,
    soulCount: persistentStore.getByCategory('soul', 10).length,
  };
});

ipcMain.handle('knowledge:packets', () => {
  if (!contextAssembler) return { packets: [] };
  const packets: any[] = [];
  for (const [agentId, packet] of contextAssembler.getAllPackets()) {
    packets.push({
      agentId,
      totalTokens: packet.totalTokens,
      itemCount: packet.recentItems.length,
      categoryCount: packet.relevantCategories.length,
      hasSoul: !!packet.soul,
      assembledAt: packet.assembledAt,
      reason: packet.reason,
    });
  }
  return { packets };
});

ipcMain.handle('knowledge:soul', (_event, agentId: string) => {
  const record = persistentStore.get('soul', agentId);
  return record ? JSON.parse(record.value) : null;
});
```

Also add the channel names to the `ALLOWED_CHANNELS` array (if one exists for security validation).

- [ ] **Step 2: Add knowledge namespace to preload**

In `src/preload/index.ts`, add a `knowledge` namespace to the contextBridge:

```typescript
knowledge: {
  items: (opts?: { type?: string; limit?: number; minImportance?: number }) =>
    ipcRenderer.invoke('knowledge:items', opts),
  search: (query: string, limit?: number) =>
    ipcRenderer.invoke('knowledge:search', query, limit),
  categories: (opts?: { limit?: number }) =>
    ipcRenderer.invoke('knowledge:categories', opts),
  stats: () =>
    ipcRenderer.invoke('knowledge:stats'),
  packets: () =>
    ipcRenderer.invoke('knowledge:packets'),
  soul: (agentId: string) =>
    ipcRenderer.invoke('knowledge:soul', agentId),
},
```

- [ ] **Step 3: Verify TypeScript compiles**

Run: `npx tsc --noEmit`
Expected: Clean compile

- [ ] **Step 4: Verify full build**

Run: `npm run build`
Expected: All builds pass

- [ ] **Step 5: Commit**

```bash
git add src/main/ipc-bridge.ts src/preload/index.ts
git commit -m "feat(knowledge): add IPC bridge handlers + preload API for knowledge hierarchy"
```

---

## Task 15: Final Integration Verification

**Files:**
- No new files — verification only

- [ ] **Step 1: Run full TypeScript check**

Run: `npx tsc --noEmit`
Expected: Clean compile with zero errors

- [ ] **Step 2: Run all three Vite builds**

Run: `npm run build`
Expected: renderer build, main+preload build, all pass

Run: `npx vite build --config vite.dashboard.config.ts`
Expected: Dashboard build passes

- [ ] **Step 3: Verify startup log shows new components**

Run the app in dev mode and verify console shows:
```
[Prism v2] KnowledgeStore initialized.
[Prism v2] ContextAssembler initialized.
[Prism v2] ContextAssembler started — tick every 30s.
```

- [ ] **Step 4: Verify API endpoints respond**

```bash
curl http://localhost:3788/api/knowledge/stats
curl http://localhost:3788/api/knowledge/items
curl http://localhost:3788/api/knowledge/categories
curl http://localhost:3788/api/knowledge/souls
curl http://localhost:3788/api/knowledge/packets
```

All should return `{"ok": true, ...}` responses.

- [ ] **Step 5: Verify memory agent cycle includes extraction**

Wait for the first memory-agent consolidation cycle (~90 seconds after boot). Check observations:
```bash
curl "http://localhost:3788/api/observations?agentId=memory&limit=10"
```
Should include entries with summary containing "Knowledge extraction" and "Soul updated".

- [ ] **Step 6: Final commit with all integration fixes**

If any fixes were needed during verification:

```bash
git add -A
git commit -m "fix(knowledge): integration fixes from end-to-end verification"
```

---

## Summary

| Task | Component | Files | Estimated Steps |
|------|-----------|-------|----------------|
| 1 | Type Definitions | 1 new | 3 |
| 2 | Database Migration | 1 modified | 4 |
| 3 | Knowledge Store | 1 new | 3 |
| 4 | Soul Prompts | 1 new | 3 |
| 5 | ObservationType + ContextBudget | 2 modified | 4 |
| 6 | Memory Agent Integration | 1 modified | 7 |
| 7 | Context Assembler | 1 new | 3 |
| 8 | BaseAgent Integration | 1 modified | 3 |
| 9 | ChatAgent Integration | 1 modified | 3 |
| 10 | Bootstrap Wiring | 1 modified | 12 |
| 11 | API Routes | 2 (1 new, 1 modified) | 4 |
| 12 | Dashboard API Client | 1 modified | 3 |
| 13 | Dashboard UI | 1 modified | 4 |
| 14 | IPC Bridge + Preload | 2 modified | 5 |
| 15 | Integration Verification | 0 | 6 |
| **Total** | | **5 new, 12 modified** | **67 steps** |
