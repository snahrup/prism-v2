import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';
import type { ActionCard } from '../../../shared/types';

interface ActionRow {
  id: string;
  type: string;
  source: string;
  title: string;
  description: string;
  risk_level: string;
  status: string;
  payload: string;
  reasoning: string | null;
  created_at: number;
  resolved_at: number | null;
  resolved_by: string | null;
  result: string | null;
  error: string | null;
}

function rowToAction(row: ActionRow): ActionCard {
  return {
    id: row.id,
    type: row.type as ActionCard['type'],
    source: row.source as ActionCard['source'],
    title: row.title,
    description: row.description,
    riskLevel: row.risk_level as ActionCard['riskLevel'],
    status: row.status as ActionCard['status'],
    payload: JSON.parse(row.payload),
    reasoning: row.reasoning ?? undefined,
    created: row.created_at,
    resolved: row.resolved_at ?? undefined,
    resolvedBy: (row.resolved_by as ActionCard['resolvedBy']) ?? undefined,
    result: row.result ?? undefined,
    error: row.error ?? undefined,
  };
}

export function actionRoutes(deps: CoreDependencies): Hono {
  const app = new Hono();

  // GET /actions — list actions with optional status filter
  app.get('/', (c) => {
    try {
      const status = c.req.query('status');
      const limit = parseInt(c.req.query('limit') || '50', 10);
      const source = c.req.query('source');

      let sql = 'SELECT * FROM actions';
      const conditions: string[] = [];
      const params: unknown[] = [];

      if (status) { conditions.push('status = ?'); params.push(status); }
      if (source) { conditions.push('source = ?'); params.push(source); }

      if (conditions.length) sql += ' WHERE ' + conditions.join(' AND ');
      sql += ' ORDER BY created_at DESC LIMIT ?';
      params.push(limit);

      const rows = deps.db.core.prepare(sql).all(...params) as ActionRow[];
      const actions = rows.map(rowToAction);

      // Get total count with same filters
      let countSql = 'SELECT COUNT(*) as total FROM actions';
      if (conditions.length) countSql += ' WHERE ' + conditions.join(' AND ');
      const countParams = params.slice(0, -1);
      const countRow = deps.db.core.prepare(countSql).get(...countParams) as { total: number };

      return c.json(ok({ actions, total: countRow.total }));
    } catch (e) {
      return c.json(err(`Failed to list actions: ${e}`), 500);
    }
  });

  // GET /actions/:id — get a single action
  app.get('/:id', (c) => {
    try {
      const id = c.req.param('id');
      const row = deps.db.core
        .prepare('SELECT * FROM actions WHERE id = ?')
        .get(id) as ActionRow | undefined;

      if (!row) {
        return c.json(err('Action not found', 404), 404);
      }

      return c.json(ok(rowToAction(row)));
    } catch (e) {
      return c.json(err(`Failed to get action: ${e}`), 500);
    }
  });

  // POST /actions — create a new action card
  app.post('/', async (c) => {
    try {
      const body = await c.req.json() as {
        type: string;
        source?: string;
        title: string;
        description: string;
        riskLevel?: string;
        payload?: Record<string, unknown>;
        reasoning?: string;
      };

      if (!body.type || !body.title || !body.description) {
        return c.json(err('Missing required fields: type, title, description', 400), 400);
      }

      if (deps.actionExecutor) {
        const action = deps.actionExecutor.createAction({
          type: body.type,
          source: body.source ?? 'chat',
          title: body.title,
          description: body.description,
          riskLevel: body.riskLevel ?? 'medium',
          payload: body.payload ?? {},
          reasoning: body.reasoning,
        });
        return c.json(ok(action), 201);
      }

      // Fallback: direct DB insert if ActionExecutor not wired
      const id = `act-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const now = Date.now();
      deps.db.core.prepare(`
        INSERT INTO actions (id, type, source, title, description, risk_level, status, payload, reasoning, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'pending-approval', ?, ?, ?)
      `).run(id, body.type, body.source ?? 'chat', body.title, body.description,
        body.riskLevel ?? 'medium', JSON.stringify(body.payload ?? {}), body.reasoning ?? null, now);

      const row = deps.db.core.prepare('SELECT * FROM actions WHERE id = ?').get(id) as ActionRow;
      return c.json(ok(rowToAction(row)), 201);
    } catch (e) {
      return c.json(err(`Failed to create action: ${e}`), 500);
    }
  });

  // POST /actions/:id/approve — approve a pending action and execute it
  app.post('/:id/approve', async (c) => {
    try {
      const id = c.req.param('id');

      const row = deps.db.core
        .prepare('SELECT * FROM actions WHERE id = ?')
        .get(id) as ActionRow | undefined;

      if (!row) {
        return c.json(err('Action not found', 404), 404);
      }

      if (row.status !== 'pending-approval') {
        return c.json(err(`Action is in status "${row.status}", cannot approve`, 409), 409);
      }

      // If ActionExecutor is available, use it for approve + execute
      if (deps.actionExecutor) {
        await deps.actionExecutor.approveAndExecute(id);
        const updated = deps.db.core.prepare('SELECT * FROM actions WHERE id = ?').get(id) as ActionRow;
        return c.json(ok(rowToAction(updated)));
      }

      // Fallback: just update status
      const now = Date.now();
      deps.db.core.prepare(`
        UPDATE actions SET status = 'approved', resolved_at = ?, resolved_by = 'human'
        WHERE id = ?
      `).run(now, id);

      return c.json(ok({ id, status: 'approved', resolvedAt: now }));
    } catch (e) {
      return c.json(err(`Failed to approve action: ${e}`), 500);
    }
  });

  // POST /actions/:id/reject — reject a pending action
  app.post('/:id/reject', async (c) => {
    try {
      const id = c.req.param('id');
      const body = await c.req.json().catch(() => ({})) as { reason?: string };
      const now = Date.now();

      const row = deps.db.core
        .prepare('SELECT * FROM actions WHERE id = ?')
        .get(id) as ActionRow | undefined;

      if (!row) {
        return c.json(err('Action not found', 404), 404);
      }

      if (row.status !== 'pending-approval') {
        return c.json(err(`Action is in status "${row.status}", cannot reject`, 409), 409);
      }

      deps.db.core.prepare(`
        UPDATE actions SET status = 'rejected', resolved_at = ?, resolved_by = 'human', error = ?
        WHERE id = ?
      `).run(now, body.reason ?? 'Rejected by user', id);

      return c.json(ok({ id, status: 'rejected', resolvedAt: now }));
    } catch (e) {
      return c.json(err(`Failed to reject action: ${e}`), 500);
    }
  });

  return app;
}
