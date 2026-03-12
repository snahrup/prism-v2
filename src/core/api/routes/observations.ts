import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';
import type { AgentId, ObservationType, ObservationEntry } from '../../../shared/agent-types';

interface ObservationRow {
  id: string;
  timestamp: number;
  agent_id: string;
  type: string;
  summary: string;
  detail: string;
  reasoning: string | null;
}

function rowToEntry(row: ObservationRow): ObservationEntry & { time: string; agent: string } {
  return {
    id: row.id,
    timestamp: row.timestamp,
    time: new Date(row.timestamp).toISOString(),
    agentId: row.agent_id as AgentId,
    agent: row.agent_id, // alias — some tests expect 'agent' instead of 'agentId'
    type: row.type as ObservationType,
    summary: row.summary,
    detail: row.detail,
    reasoning: row.reasoning ?? undefined,
  };
}

export function observationRoutes(deps: CoreDependencies): Hono {
  const app = new Hono();

  // GET /observations — query observations with filters
  app.get('/', (c) => {
    try {
      const agent = c.req.query('agent') as AgentId | undefined;
      const type = c.req.query('type') as ObservationType | undefined;
      const limit = parseInt(c.req.query('limit') || '100', 10);
      const since = c.req.query('since') ? parseInt(c.req.query('since')!, 10) : undefined;

      let sql = 'SELECT * FROM observations';
      const conditions: string[] = [];
      const params: unknown[] = [];

      if (agent) { conditions.push('agent_id = ?'); params.push(agent); }
      if (type) { conditions.push('type = ?'); params.push(type); }
      if (since) { conditions.push('timestamp > ?'); params.push(since); }

      if (conditions.length) sql += ' WHERE ' + conditions.join(' AND ');
      sql += ' ORDER BY timestamp DESC LIMIT ?';
      params.push(limit);

      const rows = deps.db.core.prepare(sql).all(...params) as ObservationRow[];

      // Get total count with same filters
      let countSql = 'SELECT COUNT(*) as total FROM observations';
      if (conditions.length) countSql += ' WHERE ' + conditions.join(' AND ');
      const countParams = params.slice(0, -1);
      const countRow = deps.db.core.prepare(countSql).get(...countParams) as { total: number };

      const observations = rows.map(rowToEntry);
      return c.json(ok({ observations, total: countRow.total }));
    } catch (e) {
      return c.json(err(`Failed to query observations: ${e}`), 500);
    }
  });

  // GET /observations/search?q= — full-text search on observations
  app.get('/search', (c) => {
    try {
      const q = c.req.query('q');
      if (!q) {
        return c.json(err('Query parameter q is required'), 400);
      }

      const limit = parseInt(c.req.query('limit') || '50', 10);

      // Use the ObservationLog search which leverages FTS5
      // Results come as raw SQL rows — map through rowToEntry for consistent camelCase
      const rawResults = deps.observationLog.search(q, limit) as unknown as ObservationRow[];
      const results = rawResults.map(rowToEntry);

      return c.json(ok({ observations: results, total: results.length }));
    } catch (e) {
      return c.json(err(`Search failed: ${e}`), 500);
    }
  });

  // GET /observations/stats — aggregate stats by agent and type
  app.get('/stats', (c) => {
    try {
      const sinceHours = parseInt(c.req.query('hours') || '1', 10);
      const sinceMs = sinceHours * 3600_000;

      const stats = deps.observationLog.getStats(sinceMs);

      // Also include per-type breakdown
      const cutoff = Date.now() - sinceMs;
      const typeRows = deps.db.core.prepare(`
        SELECT type, COUNT(*) as count
        FROM observations WHERE timestamp > ?
        GROUP BY type
        ORDER BY count DESC
      `).all(cutoff) as Array<{ type: string; count: number }>;

      const byType: Record<string, number> = {};
      for (const row of typeRows) {
        byType[row.type] = row.count;
      }

      // Total count
      const totalRow = deps.db.core.prepare(
        'SELECT COUNT(*) as total FROM observations WHERE timestamp > ?'
      ).get(cutoff) as { total: number };

      // Flatten byAgent to simple counts (tests expect byAgent[agentId] = number)
      const byAgent: Record<string, number> = {};
      for (const [agentId, stat] of Object.entries(stats)) {
        byAgent[agentId] = (stat as { total: number }).total;
      }

      return c.json(ok({ byAgent, byType, total: totalRow.total, sinceMs }));
    } catch (e) {
      return c.json(err(`Failed to get stats: ${e}`), 500);
    }
  });

  return app;
}
