import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';
import type { VisionCapture } from '../../../shared/agent-types';
import type { VisionAgent } from '../../agents/vision-agent';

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

/**
 * Try to get the VisionAgent instance from the supervisor.
 * Returns null if supervisor or agent is unavailable.
 */
function getVisionAgent(deps: CoreDependencies): VisionAgent | null {
  if (deps.supervisor && typeof deps.supervisor.getAgent === 'function') {
    return deps.supervisor.getAgent('vision') as VisionAgent | null ?? null;
  }
  return null;
}

/**
 * Enrich a DB-sourced capture with the in-memory thumbnail if the capture ID matches
 * the vision agent's previousCapture (the most recent one held in memory).
 */
function enrichWithThumbnail(
  capture: Partial<VisionCapture> & { id: string; timestamp: number },
  visionAgent: VisionAgent | null,
): Partial<VisionCapture> & { id: string; timestamp: number } {
  if (!visionAgent?.previousCapture) return capture;
  if (visionAgent.previousCapture.id !== capture.id) return capture;

  // Copy thumbnail data from the in-memory capture's monitors
  const liveMonitors = visionAgent.previousCapture.monitors;
  if (liveMonitors.length > 0) {
    return {
      ...capture,
      monitors: liveMonitors.map((m) => ({
        monitorIndex: m.monitorIndex,
        width: m.width,
        height: m.height,
        screenshotPath: m.screenshotPath,
        thumbnailDataUrl: m.thumbnailDataUrl,
        ocrText: m.ocrText,
        activeWindow: m.activeWindow,
      })),
    };
  }

  return capture;
}

export function visionRoutes(deps: CoreDependencies): Hono {
  const app = new Hono();

  // GET /vision/status — current vision agent status
  app.get('/status', (c) => {
    try {
      const visionAgent = getVisionAgent(deps);

      // Check if vision agent is healthy via agent_health table
      const healthRow = deps.db.core
        .prepare("SELECT * FROM agent_health WHERE agent_id = 'vision'")
        .get() as { status: string } | undefined;

      const enabled = healthRow?.status === 'healthy' || healthRow?.status === 'starting';

      // Derive real-time capturing state from the live agent instance
      const capturing = visionAgent?.isCapturing ?? false;
      const running = visionAgent?.isRunning ?? false;

      // Get last capture from DB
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

      // Build last capture response — enrich with thumbnail if available
      const lastCapture = lastRow ? enrichWithThumbnail(rowToCapture(lastRow), visionAgent) : null;

      return c.json(ok({
        active: enabled && running,
        enabled,
        capturing,
        captureIntervalMs,
        lastCapture,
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
      const visionAgent = getVisionAgent(deps);

      return c.json(ok({
        captures: rows.map((row) => enrichWithThumbnail(rowToCapture(row), visionAgent)),
        total: rows.length,
      }));
    } catch (e) {
      return c.json(err(`Failed to get captures: ${e}`), 500);
    }
  });

  // POST /vision/captureNow — trigger an immediate capture and return the result
  app.post('/captureNow', async (c) => {
    try {
      const visionAgent = getVisionAgent(deps);
      if (!visionAgent) {
        return c.json(err('Vision agent is not available — register it with the supervisor first'), 503);
      }

      if (visionAgent.isCapturing) {
        return c.json(err('A capture is already in progress'), 409);
      }

      const capture = await visionAgent.captureAndAnalyze();

      return c.json(ok({
        capture: {
          id: capture.id,
          timestamp: capture.timestamp,
          monitors: capture.monitors.map((m) => ({
            monitorIndex: m.monitorIndex,
            width: m.width,
            height: m.height,
            screenshotPath: m.screenshotPath,
            thumbnailDataUrl: m.thumbnailDataUrl,
            ocrText: m.ocrText,
            activeWindow: m.activeWindow,
          })),
          analysis: capture.analysis,
        },
      }));
    } catch (e) {
      return c.json(err(`Capture failed: ${e}`), 500);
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
        // Update agent_health table to reflect enabled state
        deps.db.core.prepare(`
          UPDATE agent_health SET status = 'healthy', last_activity = ? WHERE agent_id = 'vision'
        `).run(Date.now());
      } else if (!targetEnabled && currentlyEnabled) {
        // Stop vision agent via supervisor
        if (deps.supervisor && typeof deps.supervisor.stop === 'function') {
          await deps.supervisor.stop('vision');
        }
        // Update agent_health table to reflect disabled state
        deps.db.core.prepare(`
          UPDATE agent_health SET status = 'stopped', last_activity = ? WHERE agent_id = 'vision'
        `).run(Date.now());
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
