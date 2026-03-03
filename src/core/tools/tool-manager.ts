import type Database from 'better-sqlite3';
import { getCoreDb } from '../storage/db';
import type { AgentId } from '../../shared/agent-types';
import type { Tool, ToolAttachment } from './types';
import type { ToolRegistry } from './registry';

export class ToolManager {
  private db: Database.Database;
  private registry: ToolRegistry;
  // Track runtime attachments: agentId → Set of tool names
  private attachments = new Map<AgentId, Set<string>>();

  constructor(registry: ToolRegistry) {
    this.db = getCoreDb();
    this.registry = registry;
  }

  /** Attach a tool to an agent at runtime. Logs to SQLite for audit. */
  attach(agentId: AgentId, toolName: string, reason: string): boolean {
    const tool = this.registry.get(toolName);
    if (!tool) return false;

    let agentTools = this.attachments.get(agentId);
    if (!agentTools) {
      agentTools = new Set();
      this.attachments.set(agentId, agentTools);
    }
    agentTools.add(toolName);

    // Log to SQLite
    this.db
      .prepare(
        `INSERT INTO tool_attachments (agent_id, tool_name, attached_at, reason)
         VALUES (?, ?, ?, ?)`,
      )
      .run(agentId, toolName, Date.now(), reason);

    return true;
  }

  /** Detach a tool from an agent */
  detach(agentId: AgentId, toolName: string): void {
    this.attachments.get(agentId)?.delete(toolName);
    this.db
      .prepare(
        `UPDATE tool_attachments SET detached_at = ?
         WHERE agent_id = ? AND tool_name = ? AND detached_at IS NULL`,
      )
      .run(Date.now(), agentId, toolName);
  }

  /** Detach all tools from an agent */
  detachAll(agentId: AgentId): void {
    const tools = this.attachments.get(agentId);
    if (tools) {
      for (const toolName of tools) {
        this.detach(agentId, toolName);
      }
    }
  }

  /** Get all currently attached tools for an agent (static permissions + dynamic attachments) */
  getAvailableTools(agentId: AgentId): Tool[] {
    // Start with static permission-based tools from registry
    const staticTools = this.registry.getForAgent(agentId);
    const dynamicNames = this.attachments.get(agentId) ?? new Set();

    // Add dynamically attached tools
    const result = [...staticTools];
    for (const name of dynamicNames) {
      if (!result.find((t) => t.name === name)) {
        const tool = this.registry.get(name);
        if (tool) result.push(tool);
      }
    }
    return result;
  }

  /** Build tool descriptions string for system prompt (concise, token-efficient) */
  buildToolPrompt(agentId: AgentId): string {
    const tools = this.getAvailableTools(agentId);
    if (tools.length === 0) return 'No tools available.';
    return tools
      .map(
        (t) =>
          `- ${t.name}: ${t.description} (params: ${Object.keys(t.parameters).join(', ')})`,
      )
      .join('\n');
  }

  /** Get attachment history for dashboard */
  getAttachmentHistory(agentId?: AgentId, limit = 50): ToolAttachment[] {
    if (agentId) {
      return this.db
        .prepare(
          'SELECT * FROM tool_attachments WHERE agent_id = ? ORDER BY attached_at DESC LIMIT ?',
        )
        .all(agentId, limit) as ToolAttachment[];
    }
    return this.db
      .prepare(
        'SELECT * FROM tool_attachments ORDER BY attached_at DESC LIMIT ?',
      )
      .all(limit) as ToolAttachment[];
  }
}

// ── Output Cache Persistence ──────────────────────────────────

export class OutputCachePersistence {
  private db: Database.Database;

  constructor() {
    this.db = getCoreDb();
  }

  /** Save a cached output to SQLite for durability */
  save(
    refId: string,
    toolName: string,
    preview: string,
    fullOutput: string,
  ): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO output_cache (ref_id, tool_name, preview, full_output, created_at, byte_size)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(refId, toolName, preview, fullOutput, Date.now(), fullOutput.length);
  }

  /** Retrieve full output by reference ID */
  get(refId: string): string | null {
    const row = this.db
      .prepare('SELECT full_output FROM output_cache WHERE ref_id = ?')
      .get(refId) as { full_output: string } | undefined;
    if (row) {
      this.db
        .prepare(
          'UPDATE output_cache SET accessed_at = ?, access_count = access_count + 1 WHERE ref_id = ?',
        )
        .run(Date.now(), refId);
    }
    return row?.full_output ?? null;
  }

  /** Prune old cache entries */
  prune(maxAgeMs = 3600_000): number {
    const cutoff = Date.now() - maxAgeMs;
    const result = this.db
      .prepare('DELETE FROM output_cache WHERE created_at < ?')
      .run(cutoff);
    return result.changes;
  }
}
