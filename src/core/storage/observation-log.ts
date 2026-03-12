import type Database from 'better-sqlite3';
import { EventEmitter } from 'events';
import { getCoreDb } from './db';
import type { AgentId, ObservationType, ObservationEntry } from '../../shared/agent-types';

export class ObservationLog extends EventEmitter {
  private db: Database.Database;
  private insertStmt: Database.Statement;

  constructor() {
    super();
    this.setMaxListeners(30); // 6 agents + routes + IPC bridge + SSE listeners
    this.db = getCoreDb();
    this.insertStmt = this.db.prepare(`
      INSERT INTO observations (id, timestamp, agent_id, type, summary, detail, reasoning)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
  }

  /** Log an observation. Persists to SQLite AND emits for real-time SSE streaming. */
  log(entry: Omit<ObservationEntry, 'id' | 'timestamp'>): ObservationEntry {
    const full: ObservationEntry = {
      ...entry,
      id: `obs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
    };
    this.insertStmt.run(full.id, full.timestamp, full.agentId, full.type, full.summary, full.detail, full.reasoning ?? null);
    this.emit('observation', full);
    return full;
  }

  // ── Convenience methods for common observation types ──────────

  blockModified(agentId: AgentId, label: string, reason: string, oldLength: number, newLength: number): void {
    this.log({
      agentId,
      type: 'block-modified',
      summary: `${agentId} updated [${label}] (${oldLength}\u2192${newLength} chars): ${reason}`,
      detail: JSON.stringify({ label, oldLength, newLength }),
      reasoning: reason,
    });
  }

  agentMessage(fromAgent: AgentId, toAgent: AgentId | 'broadcast', messageType: string, summary: string): void {
    this.log({
      agentId: fromAgent,
      type: 'agent-message',
      summary: `${fromAgent}\u2192${toAgent}: ${summary}`,
      detail: JSON.stringify({ from: fromAgent, to: toAgent, messageType }),
    });
  }

  toolInvoked(agentId: AgentId, toolName: string, params: Record<string, unknown>): void {
    this.log({
      agentId,
      type: 'tool-invoked',
      summary: `${agentId} invoked ${toolName}`,
      detail: JSON.stringify({ toolName, params }),
    });
  }

  toolResult(agentId: AgentId, toolName: string, success: boolean, resultPreview: string): void {
    this.log({
      agentId,
      type: 'tool-result',
      summary: `${toolName} ${success ? 'succeeded' : 'FAILED'}: ${resultPreview.slice(0, 100)}`,
      detail: JSON.stringify({ toolName, success, preview: resultPreview.slice(0, 500) }),
    });
  }

  agentDecision(agentId: AgentId, decision: string, reasoning: string): void {
    this.log({
      agentId,
      type: 'agent-decision',
      summary: `${agentId} decided: ${decision}`,
      detail: JSON.stringify({ decision }),
      reasoning,
    });
  }

  failure(agentId: AgentId, error: string, context: string): void {
    this.log({
      agentId,
      type: 'failure',
      summary: `${agentId} FAILURE: ${error.slice(0, 100)}`,
      detail: JSON.stringify({ error, context }),
    });
  }

  recovery(agentId: AgentId, strategy: string, success: boolean): void {
    this.log({
      agentId,
      type: 'recovery',
      summary: `${agentId} recovery (${strategy}): ${success ? 'OK' : 'FAILED'}`,
      detail: JSON.stringify({ strategy, success }),
    });
  }

  visionCapture(applications: string[], contextSummary: string): void {
    this.log({
      agentId: 'vision',
      type: 'vision-capture',
      summary: `Vision: ${contextSummary.slice(0, 100)}`,
      detail: JSON.stringify({ applications, contextSummary }),
    });
  }

  contextTrim(agentId: AgentId, droppedSections: string[], reason: string): void {
    this.log({
      agentId,
      type: 'context-budget-trim',
      summary: `${agentId} context trimmed: dropped ${droppedSections.join(', ')}`,
      detail: JSON.stringify({ droppedSections }),
      reasoning: reason,
    });
  }

  // ── Query methods for dashboard ───────────────────────────────

  /** Map a raw SQLite row (snake_case) to an ObservationEntry (camelCase). */
  private rowToEntry(row: Record<string, unknown>): ObservationEntry {
    return {
      id: row.id as string,
      timestamp: row.timestamp as number,
      agentId: row.agent_id as AgentId,
      type: row.type as ObservationType,
      summary: row.summary as string,
      detail: row.detail as string,
      reasoning: row.reasoning as string | undefined,
    };
  }

  getRecent(limit = 100, agentFilter?: AgentId, typeFilter?: ObservationType): ObservationEntry[] {
    let sql = 'SELECT * FROM observations';
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (agentFilter) { conditions.push('agent_id = ?'); params.push(agentFilter); }
    if (typeFilter) { conditions.push('type = ?'); params.push(typeFilter); }
    if (conditions.length) sql += ' WHERE ' + conditions.join(' AND ');
    sql += ' ORDER BY timestamp DESC LIMIT ?';
    params.push(limit);
    return (this.db.prepare(sql).all(...params) as any[]).map(r => this.rowToEntry(r as any));
  }

  search(query: string, limit = 50): ObservationEntry[] {
    return (this.db.prepare(`
      SELECT o.* FROM observations o
      JOIN observations_fts f ON o.rowid = f.rowid
      WHERE observations_fts MATCH ?
      ORDER BY o.timestamp DESC LIMIT ?
    `).all(query, limit) as any[]).map(r => this.rowToEntry(r as any));
  }

  getStats(sinceMs = 3600_000): Record<AgentId, { total: number; failures: number; decisions: number }> {
    const cutoff = Date.now() - sinceMs;
    const rows = this.db.prepare(`
      SELECT agent_id, type, COUNT(*) as cnt
      FROM observations WHERE timestamp > ?
      GROUP BY agent_id, type
    `).all(cutoff) as Array<{ agent_id: string; type: string; cnt: number }>;

    const stats: Record<string, { total: number; failures: number; decisions: number }> = {};
    for (const row of rows) {
      if (!stats[row.agent_id]) stats[row.agent_id] = { total: 0, failures: 0, decisions: 0 };
      stats[row.agent_id].total += row.cnt;
      if (row.type === 'failure') stats[row.agent_id].failures += row.cnt;
      if (row.type === 'agent-decision') stats[row.agent_id].decisions += row.cnt;
    }
    return stats as Record<AgentId, { total: number; failures: number; decisions: number }>;
  }
}
