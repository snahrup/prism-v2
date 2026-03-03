import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';
import type { ToolInfo } from '../../../shared/api-types';
import type { Tool, ToolAttachment } from '../../tools/types';

function toolToInfo(tool: Tool, healthMap: Record<string, boolean>): ToolInfo {
  return {
    name: tool.name,
    description: tool.description,
    enabled: tool.enabled,
    healthy: healthMap[tool.name] ?? true,
    permissions: tool.permissions,
    useCount: 0, // Will be enriched from attachment history
  };
}

export function toolRoutes(deps: CoreDependencies): Hono {
  const app = new Hono();

  // GET /tools — list all registered tools with health status
  app.get('/', async (c) => {
    try {
      const allTools = deps.toolRegistry.getAll();
      const healthMap = await deps.toolRegistry.healthCheckAll();

      // Get use counts from attachment table
      const useCounts = deps.db.core.prepare(`
        SELECT tool_name, COUNT(*) as use_count
        FROM tool_attachments
        GROUP BY tool_name
      `).all() as Array<{ tool_name: string; use_count: number }>;

      const useCountMap: Record<string, number> = {};
      for (const row of useCounts) {
        useCountMap[row.tool_name] = row.use_count;
      }

      const tools: ToolInfo[] = allTools.map(tool => {
        const info = toolToInfo(tool, healthMap);
        info.useCount = useCountMap[tool.name] ?? 0;

        // Get last used timestamp
        const lastUsed = deps.db.core.prepare(
          'SELECT MAX(attached_at) as last FROM tool_attachments WHERE tool_name = ?'
        ).get(tool.name) as { last: number | null } | undefined;
        if (lastUsed?.last) {
          info.lastUsed = lastUsed.last;
        }

        return info;
      });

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

      return c.json(ok({
        name: toolName,
        enabled: deps.toolRegistry.isEnabled(toolName),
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
