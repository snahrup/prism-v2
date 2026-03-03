import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';
import type { DirectiveInfo } from '../../../shared/api-types';

interface DirectiveLogRow {
  id: number;
  directive_name: string;
  pattern_matched: string;
  input: string;
  result: string | null;
  success: number;
  duration_ms: number | null;
  executed_at: number;
}

export function directiveRoutes(deps: CoreDependencies): Hono {
  const app = new Hono();

  // GET /directives — list all registered directives
  app.get('/', (c) => {
    try {
      if (!deps.directiveRegistry) {
        return c.json(ok({ directives: [] }));
      }

      // directiveRegistry is expected to expose a getAll() method
      const registered = typeof deps.directiveRegistry.getAll === 'function'
        ? deps.directiveRegistry.getAll()
        : [];

      const directives: DirectiveInfo[] = registered.map((d: any) => ({
        name: d.name ?? d.directive ?? 'unknown',
        pattern: d.pattern ?? d.regex?.toString() ?? '',
        description: d.description ?? '',
        riskLevel: d.riskLevel ?? 'medium',
        enabled: d.enabled ?? true,
      }));

      return c.json(ok({ directives }));
    } catch (e) {
      return c.json(err(`Failed to list directives: ${e}`), 500);
    }
  });

  // GET /directives/log — execution history
  app.get('/log', (c) => {
    try {
      const limit = parseInt(c.req.query('limit') || '50', 10);
      const name = c.req.query('name');

      let sql = 'SELECT * FROM directive_log';
      const params: unknown[] = [];

      if (name) {
        sql += ' WHERE directive_name = ?';
        params.push(name);
      }

      sql += ' ORDER BY executed_at DESC LIMIT ?';
      params.push(limit);

      const rows = deps.db.core.prepare(sql).all(...params) as DirectiveLogRow[];

      const log = rows.map(row => ({
        id: row.id,
        directiveName: row.directive_name,
        patternMatched: row.pattern_matched,
        input: row.input,
        result: row.result,
        success: row.success === 1,
        durationMs: row.duration_ms,
        executedAt: row.executed_at,
      }));

      return c.json(ok({ log, total: log.length }));
    } catch (e) {
      return c.json(err(`Failed to get directive log: ${e}`), 500);
    }
  });

  return app;
}
