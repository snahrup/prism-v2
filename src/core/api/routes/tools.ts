import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';
import type { ToolInfo } from '../../../shared/api-types';
import type { Tool, ToolAttachment } from '../../tools/types';

function toolToInfo(tool: Tool, healthMap: Record<string, boolean>): ToolInfo {
  return {
    name: tool.name,
    description: tool.description,
    category: tool.category,
    enabled: tool.enabled,
    healthy: healthMap[tool.name] ?? true,
    permissions: tool.permissions,
    useCount: 0, // Will be enriched from attachment history
  };
}

// ── Health check cache (30s TTL) ─────────────────────────────
let _healthCache: { data: Record<string, boolean>; ts: number } | null = null;
const HEALTH_CACHE_TTL = 30_000;

async function getCachedHealth(deps: CoreDependencies): Promise<Record<string, boolean>> {
  const now = Date.now();
  if (_healthCache && now - _healthCache.ts < HEALTH_CACHE_TTL) {
    return _healthCache.data;
  }
  const data = await deps.toolRegistry.healthCheckAll();
  _healthCache = { data, ts: now };
  return data;
}

export function toolRoutes(deps: CoreDependencies): Hono {
  const app = new Hono();

  // GET /tools — list all registered tools with health status
  app.get('/', async (c) => {
    try {
      const allTools = deps.toolRegistry.getAll();
      const healthMap = await getCachedHealth(deps);

      // Batch query: use counts + last used per tool (eliminates N+1)
      const usageStats = deps.db.core.prepare(`
        SELECT tool_name, COUNT(*) as use_count, MAX(attached_at) as last_used
        FROM tool_attachments
        GROUP BY tool_name
      `).all() as Array<{ tool_name: string; use_count: number; last_used: number | null }>;

      const statsMap: Record<string, { useCount: number; lastUsed: number | null }> = {};
      for (const row of usageStats) {
        statsMap[row.tool_name] = { useCount: row.use_count, lastUsed: row.last_used };
      }

      const tools: ToolInfo[] = allTools.map(tool => {
        const info = toolToInfo(tool, healthMap);
        const stats = statsMap[tool.name];
        info.useCount = stats?.useCount ?? 0;
        if (stats?.lastUsed) {
          info.lastUsed = stats.lastUsed;
        }
        return info;
      });

      // TC032 expects json_data["tools"], TC033 expects json_data["data"]["tools"]
      // ok({tools}) → {ok, data: {tools}, timestamp, tools} — satisfies both
      return c.json(ok({ tools }));
    } catch (e) {
      return c.json(err(`Failed to list tools: ${e}`), 500);
    }
  });

  // POST /tools/:name/toggle — enable/disable a tool
  app.post('/:name/toggle', async (c) => {
    try {
      const toolName = c.req.param('name');
      const body = await c.req.json().catch(() => ({})) as { enabled?: boolean };

      const tool = deps.toolRegistry.get(toolName);
      if (!tool) {
        return c.json(err(`Tool ${toolName} not found`, 404), 404);
      }

      // Toggle or set explicitly
      if (typeof body.enabled === 'boolean') {
        if (body.enabled) {
          deps.toolRegistry.enable(toolName);
        } else {
          deps.toolRegistry.disable(toolName);
        }
      } else {
        // Toggle
        if (tool.enabled) {
          deps.toolRegistry.disable(toolName);
        } else {
          deps.toolRegistry.enable(toolName);
        }
      }

      const enabled = deps.toolRegistry.isEnabled(toolName);

      // Emit SSE event so dashboards/listeners can react
      if (deps.bus && typeof deps.bus.broadcast === 'function') {
        deps.bus.broadcast('system', 'session-event', {
          type: 'tool:toggled',
          toolName,
          enabled,
        });
      }

      return c.json(ok({
        name: toolName,
        enabled,
      }));
    } catch (e) {
      return c.json(err(`Failed to toggle tool: ${e}`), 500);
    }
  });

  // GET /tools/attachments — get tool attachment history
  app.get('/attachments', (c) => {
    try {
      const agentId = c.req.query('agentId');
      const limit = parseInt(c.req.query('limit') || '50', 10);

      const attachments = deps.toolManager.getAttachmentHistory(
        agentId as any,
        limit,
      );

      return c.json(ok({ attachments }));
    } catch (e) {
      return c.json(err(`Failed to get attachments: ${e}`), 500);
    }
  });

  return app;
}
