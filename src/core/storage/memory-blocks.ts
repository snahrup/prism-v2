import type Database from 'better-sqlite3';
import { EventEmitter } from 'events';
import { getCoreDb } from './db';
import type { WorkingMemory } from './working-memory';
import type { AgentId, MemoryBlockSchema, MemoryBlockModification } from '../../shared/agent-types';

// ── Row types matching SQLite schema ──────────────────────────

interface BlockStateRow {
  label: string;
  value: string;
  updated_at: number;
  updated_by: string;
  version: number;
  char_count: number;
}

interface BlockHistoryRow {
  id: number;
  label: string;
  agent_id: string;
  old_value: string;
  new_value: string;
  reason: string;
  timestamp: number;
  version: number;
}

function historyRowToModification(row: BlockHistoryRow): MemoryBlockModification {
  return {
    label: row.label,
    agentId: row.agent_id as AgentId,
    oldValue: row.old_value,
    newValue: row.new_value,
    reason: row.reason,
    timestamp: row.timestamp,
    version: row.version,
  };
}

// ── MemoryBlockManager ────────────────────────────────────────

/**
 * Persistence layer for memory blocks. Enforces ownership/reader permissions,
 * character limits, and maintains a full modification audit trail in SQLite.
 * All writes are transactional (state upsert + history log in one tx).
 * Keeps WorkingMemory in sync as the volatile mirror.
 */
export class MemoryBlockManager extends EventEmitter {
  private db: Database.Database;
  private workingMemory: WorkingMemory;
  private schemas = new Map<string, MemoryBlockSchema>();

  private stmts: {
    upsertSchema: Database.Statement;
    upsertState: Database.Statement;
    insertHistory: Database.Statement;
    getState: Database.Statement;
    getAllStates: Database.Statement;
    getBlockHistory: Database.Statement;
    getRecentHistory: Database.Statement;
  };

  constructor(workingMemory: WorkingMemory) {
    super();
    this.db = getCoreDb();
    this.workingMemory = workingMemory;

    // Prepare all statements once — reused for the lifetime of the app
    this.stmts = {
      upsertSchema: this.db.prepare(`
        INSERT INTO memory_block_schemas (label, description, max_chars, owner, readers, persistent)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(label) DO UPDATE SET
          description = excluded.description,
          max_chars = excluded.max_chars,
          owner = excluded.owner,
          readers = excluded.readers,
          persistent = excluded.persistent
      `),

      upsertState: this.db.prepare(`
        INSERT INTO memory_block_state (label, value, updated_at, updated_by, version, char_count)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(label) DO UPDATE SET
          value = excluded.value,
          updated_at = excluded.updated_at,
          updated_by = excluded.updated_by,
          version = excluded.version,
          char_count = excluded.char_count
      `),

      insertHistory: this.db.prepare(`
        INSERT INTO memory_block_history (label, agent_id, old_value, new_value, reason, timestamp, version)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `),

      getState: this.db.prepare(
        `SELECT * FROM memory_block_state WHERE label = ?`
      ),

      getAllStates: this.db.prepare(
        `SELECT * FROM memory_block_state`
      ),

      getBlockHistory: this.db.prepare(
        `SELECT * FROM memory_block_history WHERE label = ? ORDER BY timestamp DESC LIMIT ?`
      ),

      getRecentHistory: this.db.prepare(
        `SELECT * FROM memory_block_history ORDER BY timestamp DESC LIMIT ?`
      ),
    };
  }

  // ── Initialization ────────────────────────────────────────────

  /**
   * Initialize schemas and load persisted state into working memory.
   * Called once at app startup after migrations have run.
   */
  initialize(schemas: MemoryBlockSchema[]): void {
    const upsertSchemas = this.db.transaction(() => {
      for (const schema of schemas) {
        this.schemas.set(schema.label, schema);
        this.stmts.upsertSchema.run(
          schema.label,
          schema.description,
          schema.maxChars,
          schema.owner,
          JSON.stringify(schema.readers),
          schema.persistent ? 1 : 0
        );
      }
    });
    upsertSchemas();

    // Load existing persisted state into working memory
    const rows = this.stmts.getAllStates.all() as BlockStateRow[];
    const loadedLabels = new Set<string>();

    for (const row of rows) {
      if (this.schemas.has(row.label)) {
        this.workingMemory.setBlock(row.label, row.value, row.updated_by);
        loadedLabels.add(row.label);
      }
    }

    // Initialize any blocks that have no persisted state with empty string
    for (const [label] of this.schemas) {
      if (!loadedLabels.has(label)) {
        this.workingMemory.setBlock(label, '', 'memory');
      }
    }
  }

  // ── Write ─────────────────────────────────────────────────────

  /**
   * Write a block value. Enforces ownership, character limit, and requires a reason.
   * Persists to SQLite + updates working memory + logs to modification history.
   * State upsert and history insert are wrapped in a single transaction.
   */
  writeBlock(label: string, value: string, agentId: AgentId, reason: string): void {
    const schema = this.schemas.get(label);
    if (!schema) {
      throw new Error(`Unknown block: ${label}`);
    }

    // Ownership check: only the owning agent (or the 'memory' agent) can write
    if (schema.owner !== agentId && agentId !== 'memory') {
      throw new Error(
        `Agent ${agentId} cannot write to block ${label} (owner: ${schema.owner})`
      );
    }

    // Truncate if over character limit
    if (value.length > schema.maxChars) {
      console.warn(
        `[MemoryBlocks] Truncating block "${label}" from ${value.length} to ${schema.maxChars} chars`
      );
      value = value.slice(0, schema.maxChars);
    }

    // Capture old value and compute new version
    const oldValue = this.workingMemory.getBlock(label);
    const existingState = this.workingMemory.getBlockState(label);
    const version = (existingState?.version ?? 0) + 1;
    const now = Date.now();

    // Transactional write: state upsert + history log
    const writeTransaction = this.db.transaction(() => {
      this.stmts.upsertState.run(
        label,
        value,
        now,
        agentId,
        version,
        value.length
      );

      this.stmts.insertHistory.run(
        label,
        agentId,
        oldValue,
        value,
        reason,
        now,
        version
      );
    });
    writeTransaction();

    // Update volatile working memory mirror
    this.workingMemory.setBlock(label, value, agentId);

    // Notify listeners of block modification
    this.emit('modified', { label, agentId, newLength: value.length, timestamp: now });
  }

  // ── Read ──────────────────────────────────────────────────────

  /**
   * Read a block value. Checks that the requesting agent has reader permission
   * (listed in schema.readers) or is the owning agent.
   * Returns null if block doesn't exist or agent lacks access.
   */
  readBlock(label: string, agentId: AgentId): string | null {
    const schema = this.schemas.get(label);
    if (!schema) return null;
    if (!schema.readers.includes(agentId) && schema.owner !== agentId) return null;
    return this.workingMemory.getBlock(label);
  }

  /**
   * Get all blocks readable by the given agent, with their descriptions.
   * Used to build the memory block section of an agent's system prompt.
   */
  getAgentBlocks(agentId: AgentId): Array<{ label: string; description: string; value: string }> {
    const result: Array<{ label: string; description: string; value: string }> = [];
    for (const [label, schema] of this.schemas) {
      if (schema.readers.includes(agentId) || schema.owner === agentId) {
        result.push({
          label,
          description: schema.description,
          value: this.workingMemory.getBlock(label),
        });
      }
    }
    return result;
  }

  // ── History / Audit Trail ─────────────────────────────────────

  /**
   * Get modification history for a specific block, ordered newest-first.
   * Used by the dashboard to inspect how a block evolved over time.
   */
  getBlockHistory(label: string, limit = 50): MemoryBlockModification[] {
    const rows = this.stmts.getBlockHistory.all(label, limit) as BlockHistoryRow[];
    return rows.map(historyRowToModification);
  }

  /**
   * Get recent modifications across ALL blocks, ordered newest-first.
   * Used by the dashboard for the global activity feed.
   */
  getRecentModifications(limit = 100): MemoryBlockModification[] {
    const rows = this.stmts.getRecentHistory.all(limit) as BlockHistoryRow[];
    return rows.map(historyRowToModification);
  }

  // ── Lifecycle ─────────────────────────────────────────────────

  /**
   * Persist all current block states to SQLite. Called on graceful shutdown
   * to ensure volatile-only blocks (persistent=false) that accumulated data
   * during the session are saved for potential recovery.
   */
  persistAll(): void {
    const allBlocks = this.workingMemory.getAllBlocks();

    const persistTransaction = this.db.transaction(() => {
      for (const [label, state] of allBlocks) {
        if (!this.schemas.has(label)) continue;
        this.stmts.upsertState.run(
          label,
          state.value,
          state.updatedAt,
          state.updatedBy,
          state.version,
          state.value.length
        );
      }
    });
    persistTransaction();
  }

  /**
   * Load persisted block state on startup. Only loads blocks whose schema
   * is registered AND (persistent=true OR has existing data in SQLite).
   * Called by initialize() but also available standalone for hot-reload scenarios.
   */
  loadPersistedBlocks(): void {
    const rows = this.stmts.getAllStates.all() as BlockStateRow[];

    for (const row of rows) {
      const schema = this.schemas.get(row.label);
      if (!schema) continue;

      // Load if block is persistent, or if it has non-empty data (session recovery)
      if (schema.persistent || row.value.length > 0) {
        this.workingMemory.setBlock(row.label, row.value, row.updated_by);
      }
    }
  }

  // ── Introspection ─────────────────────────────────────────────

  /**
   * Get all blocks with their current state and schema metadata.
   * Used by the IPC bridge for the blocks:getAll handler.
   */
  getAllBlocks(): Array<{ label: string; description: string; value: string; owner: string; readers: string[]; version: number; updatedAt: number; updatedBy: string; charCount: number }> {
    const result: Array<{ label: string; description: string; value: string; owner: string; readers: string[]; version: number; updatedAt: number; updatedBy: string; charCount: number }> = [];
    for (const [label, schema] of this.schemas) {
      const state = this.workingMemory.getBlockState(label);
      const value = this.workingMemory.getBlock(label);
      result.push({
        label,
        description: schema.description,
        value,
        owner: schema.owner,
        readers: schema.readers,
        version: state?.version ?? 0,
        updatedAt: state?.updatedAt ?? 0,
        updatedBy: state?.updatedBy ?? schema.owner,
        charCount: value?.length ?? 0,
      });
    }
    return result;
  }

  /**
   * Get a specific block with its state and schema metadata.
   * Used by the IPC bridge for the blocks:get handler.
   */
  getBlock(label: string): { label: string; description: string; value: string; owner: string; readers: string[]; version: number; updatedAt: number; updatedBy: string } | null {
    const schema = this.schemas.get(label);
    if (!schema) return null;
    const state = this.workingMemory.getBlockState(label);
    return {
      label,
      description: schema.description,
      value: this.workingMemory.getBlock(label),
      owner: schema.owner,
      readers: schema.readers,
      version: state?.version ?? 0,
      updatedAt: state?.updatedAt ?? 0,
      updatedBy: state?.updatedBy ?? schema.owner,
    };
  }

  /** Get a schema by label (for external callers that need metadata) */
  getSchema(label: string): MemoryBlockSchema | undefined {
    return this.schemas.get(label);
  }

  /** Get all registered schemas */
  getAllSchemas(): MemoryBlockSchema[] {
    return Array.from(this.schemas.values());
  }

  /** Check if an agent has write access to a block */
  canWrite(label: string, agentId: AgentId): boolean {
    const schema = this.schemas.get(label);
    if (!schema) return false;
    return schema.owner === agentId || agentId === 'memory';
  }

  /** Check if an agent has read access to a block */
  canRead(label: string, agentId: AgentId): boolean {
    const schema = this.schemas.get(label);
    if (!schema) return false;
    return schema.readers.includes(agentId) || schema.owner === agentId;
  }
}
