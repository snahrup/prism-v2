import type Database from 'better-sqlite3';
import type { AgentId } from '../../shared/agent-types';
import type { Tool } from './types';
import { DEFAULT_AGENT_PERMISSIONS } from './types';

const CONFIG_KEY = 'tool-states';

export class ToolRegistry {
  private tools = new Map<string, Tool>();
  private db: Database.Database;
  private persistedState: Record<string, boolean> = {};

  constructor(db: Database.Database) {
    this.db = db;
    this._loadPersistedState();
  }

  // ── Registration ──────────────────────────────────────────────

  register(tool: Tool): void {
    // Apply persisted enabled/disabled override if one exists
    if (tool.name in this.persistedState) {
      tool.enabled = this.persistedState[tool.name];
    }
    this.tools.set(tool.name, tool);
  }

  registerAll(tools: Tool[]): void {
    for (const tool of tools) {
      this.register(tool);
    }
  }

  // ── Lookup ────────────────────────────────────────────────────

  get(name: string): Tool | undefined {
    return this.tools.get(name);
  }

  getAll(): Tool[] {
    return Array.from(this.tools.values());
  }

  getForAgent(agentId: AgentId): Tool[] {
    const agentPerms = DEFAULT_AGENT_PERMISSIONS[agentId] ?? [];
    return this.getAll().filter((tool) => {
      if (!tool.enabled) return false;
      return tool.permissions.some((perm) => agentPerms.includes(perm));
    });
  }

  getCategories(): string[] {
    const cats = new Set<string>();
    for (const tool of this.tools.values()) {
      cats.add(tool.category);
    }
    return Array.from(cats).sort();
  }

  // ── Enable / Disable ─────────────────────────────────────────

  enable(name: string): void {
    const tool = this.tools.get(name);
    if (tool) {
      tool.enabled = true;
      this._persistState();
    }
  }

  disable(name: string): void {
    const tool = this.tools.get(name);
    if (tool) {
      tool.enabled = false;
      this._persistState();
    }
  }

  isEnabled(name: string): boolean {
    return this.tools.get(name)?.enabled ?? false;
  }

  // ── Health Checks ─────────────────────────────────────────────

  async healthCheck(name: string): Promise<boolean> {
    const tool = this.tools.get(name);
    if (!tool) return false;
    if (!tool.healthCheck) return true;
    try {
      return await tool.healthCheck();
    } catch {
      return false;
    }
  }

  async healthCheckAll(): Promise<Record<string, boolean>> {
    const results: Record<string, boolean> = {};
    const entries = Array.from(this.tools.entries());
    await Promise.all(
      entries.map(async ([name, tool]) => {
        if (!tool.healthCheck) {
          results[name] = true;
        } else {
          try {
            results[name] = await tool.healthCheck();
          } catch {
            results[name] = false;
          }
        }
      }),
    );
    return results;
  }

  // ── System Prompt Builder ─────────────────────────────────────

  buildToolDescriptions(agentId: AgentId): string {
    const tools = this.getForAgent(agentId);
    if (tools.length === 0) return '';

    const lines: string[] = ['## Available Tools', ''];
    for (const tool of tools) {
      lines.push(`### ${tool.name}`);
      lines.push(tool.description);
      const paramEntries = Object.entries(tool.parameters);
      if (paramEntries.length > 0) {
        const paramStr = paramEntries
          .map(([k, v]) => `${k} (${v.type}${v.required ? ', required' : ''})`)
          .join(', ');
        lines.push(`Parameters: ${paramStr}`);
      }
      lines.push('');
    }
    return lines.join('\n');
  }

  // ── Persistence ───────────────────────────────────────────────

  private _persistState(): void {
    const state: Record<string, boolean> = {};
    for (const [name, tool] of this.tools) {
      state[name] = tool.enabled;
    }
    const stmt = this.db.prepare(
      'INSERT OR REPLACE INTO config (key, value, updated_at) VALUES (?, ?, ?)',
    );
    stmt.run(CONFIG_KEY, JSON.stringify(state), Date.now());
  }

  private _loadPersistedState(): void {
    try {
      const row = this.db
        .prepare('SELECT value FROM config WHERE key = ?')
        .get(CONFIG_KEY) as { value: string } | undefined;
      if (row) {
        this.persistedState = JSON.parse(row.value);
      }
    } catch {
      // Config table may not exist yet or value corrupt — ignore
    }
  }
}
