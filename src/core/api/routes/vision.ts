import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';
import type { VisionCapture } from '../../../shared/agent-types';

interface VisionRow {
  id: string;
  timestamp: number;
  monitor_count: number;
  active_window: string | null;
  ocr_text: string | null;
  analysis_summary: string | null;
  detected_entities: string | null;
  change_from_previous: string | null;
  confidence: number | null;
}

function rowToCapture(row: VisionRow): Partial<VisionCapture> & { id: string; timestamp: number } {
  return {
    id: row.id,
    timestamp: row.timestamp,
    monitors: [], // Monitor details are stored separately or embedded
    analysis: row.analysis_summary ? {
      applications: [],
      contextSummary: row.analysis_summary,
      detectedEntities: row.detected_entities ? JSON.parse(row.detected_entities) : [],
      changeFromPrevious: row.change_from_previous ?? '',
      confidence: row.confidence ?? 0,
    } : undefined,
  };
}

export function visionRoutes(deps: CoreDependencies): Hono {
  const app = new Hono();

  // GET /vision/status — current vision agent status
  app.get('/status', (c) => {
    try {
      // Check if vision agent is healthy via agent_health table
      const healthRow = deps.db.core
        .prepare("SELECT * FROM agent_health WHERE agent_id = 'vision'")
        .get() as { status: string } | undefined;

      const enabled = healthRow?.status === 'healthy' || healthRow?.status === 'starting';

      // Get last capture
      const lastRow = deps.db.core
        .prepare('SELECT * FROM vision_captures ORDER BY timestamp DESC LIMIT 1')
        .get() as VisionRow | undefined;

      // Get total capture count
      const countRow = deps.db.core
        .prepare('SELECT COUNT(*) as count FROM vision_captures')
        .get() as { count: number };

      // Read capture interval from config (default 30s)
      const configRow = deps.db.core
        .prepare("SELECT value FROM config WHERE key = 'vision.captureIntervalMs'")
        .get() as { value: string } | undefined;
      const captureIntervalMs = configRow ? parseInt(configRow.value, 10) : 30_000;

      return c.json(ok({
        enabled,
        captureIntervalMs,
        lastCapture: lastRow ? rowToCapture(lastRow) : undefined,
        captureCount: countRow.count,
      }));
    } catch (e) {
      return c.json(err(`Failed to get vision status: ${e}`), 500);
    }
  });

  // GET /vision/captures — recent captures
  app.get('/captures', (c) => {
    try {
      const limit = parseInt(c.req.query('limit') || '20', 10);
      const since = c.req.query('since') ? parseInt(c.req.query('since')!, 10) : undefined;

      let sql = 'SELECT * FROM vision_captures';
      const params: unknown[] = [];

      if (since) {
        sql += ' WHERE timestamp > ?';
        params.push(since);
      }

      sql += ' ORDER BY timestamp DESC LIMIT ?';
      params.push(limit);

      const rows = deps.db.core.prepare(sql).all(...params) as VisionRow[];
      return c.json(ok({
        captures: rows.map(rowToCapture),
        total: rows.length,
      }));
    } catch (e) {
      return c.json(err(`Failed to get captures: ${e}`), 500);
    }
  });

  // POST /vision/toggle — enable/disable vision agent
  app.post('/toggle', async (c) => {
    try {
      const body = await c.req.json().catch(() => ({})) as { enabled?: boolean };

      // Determine desired state
      const healthRow = deps.db.core
        .prepare("SELECT status FROM agent_health WHERE agent_id = 'vision'")
        .get() as { status: string } | undefined;

      const currentlyEnabled = healthRow?.status === 'healthy' || healthRow?.status === 'starting';
      const targetEnabled = typeof body.enabled === 'boolean' ? body.enabled : !currentlyEnabled;

      if (targetEnabled && !currentlyEnabled) {
        // Start vision agent via supervisor
        if (deps.supervisor && typeof deps.supervisor.start === 'function') {
          await deps.supervisor.start('vision');
        }
      } else if (!targetEnabled && currentlyEnabled) {
        // Stop vision agent via supervisor
        if (deps.supervisor && typeof deps.supervisor.stop === 'function') {
          await deps.supervisor.stop('vision');
        }
      }

      // Persist preference
      deps.db.core.prepare(`
        INSERT OR REPLACE INTO config (key, value, updated_at)
        VALUES ('vision.enabled', ?, ?)
      `).run(JSON.stringify(targetEnabled), Date.now());

      return c.json(ok({ enabled: targetEnabled }));
    } catch (e) {
      return c.json(err(`Failed to toggle vision: ${e}`), 500);
    }
  });

  return app;
}
