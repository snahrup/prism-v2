import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';
import type { AgentId, AgentHealth } from '../../../shared/agent-types';

interface HealthRow {
  agent_id: string;
  status: string;
  last_activity: number | null;
  error_count: number;
  circuit_state: string;
  circuit_opened_at: number | null;
  queries_total: number;
  queries_failed: number;
  avg_response_ms: number;
  started_at: number | null;
}

function rowToHealth(row: HealthRow): AgentHealth {
  const now = Date.now();
  return {
    agentId: row.agent_id as AgentId,
    status: row.status as AgentHealth['status'],
    lastActivity: row.last_activity ?? 0,
    errorCount: row.error_count,
    circuitState: row.circuit_state as AgentHealth['circuitState'],
    circuitOpenedAt: row.circuit_opened_at ?? undefined,
    uptime: row.started_at ? now - row.started_at : 0,
    queriesTotal: row.queries_total,
    queriesFailed: row.queries_failed,
    avgResponseMs: row.avg_response_ms,
  };
}

export function agentRoutes(deps: CoreDependencies): Hono {
  const app = new Hono();

  // GET /agents — list all agents with health info
  app.get('/', (c) => {
    try {
      const rows = deps.db.core
        .prepare('SELECT * FROM agent_health ORDER BY agent_id')
        .all() as HealthRow[];

      const agents = rows.map(rowToHealth);
      return c.json(ok({ agents }));
    } catch (e) {
      return c.json(err(`Failed to list agents: ${e}`), 500);
    }
  });

  // GET /agents/:id — single agent health
  app.get('/:id', (c) => {
    const agentId = c.req.param('id');
    try {
      const row = deps.db.core
        .prepare('SELECT * FROM agent_health WHERE agent_id = ?')
        .get(agentId) as HealthRow | undefined;

      if (!row) {
        return c.json(err(`Agent ${agentId} not found`, 404), 404);
      }
      return c.json(ok(rowToHealth(row)));
    } catch (e) {
      return c.json(err(`Failed to get agent: ${e}`), 500);
    }
  });

  // POST /agents/:id/restart — trigger agent restart via supervisor
  app.post('/:id/restart', async (c) => {
    const agentId = c.req.param('id') as AgentId;
    try {
      if (deps.supervisor && typeof deps.supervisor.restart === 'function') {
        await deps.supervisor.restart(agentId);
        return c.json(ok({ agentId, restarted: true }));
      }
      return c.json(err('Supervisor not available', 503), 503);
    } catch (e) {
      return c.json(err(`Failed to restart agent ${agentId}: ${e}`), 500);
    }
  });

  return app;
}
