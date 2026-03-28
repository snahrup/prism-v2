/**
 * Notion API Routes — Page read/write, search.
 */
import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';
import type { NotionClient } from '../../integrations/notion';

interface NotionDeps extends CoreDependencies {
  notion?: NotionClient;
  notionFeedPageId?: string;
}

/** Notion page ID format: 32 hex chars or UUID with hyphens */
const NOTION_ID_RE = /^[a-f0-9]{32}$|^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

const MAX_SEARCH_LIMIT = 50;

function isValidNotionId(id: string): boolean {
  return NOTION_ID_RE.test(id);
}

export function notionRoutes(deps: NotionDeps): Hono {
  const app = new Hono();

  // GET /notion/status — connection check
  app.get('/status', async (c) => {
    if (!deps.notion) {
      return c.json(ok({ configured: false, message: 'Notion not configured. Set notionApiKey in settings.' }));
    }
    try {
      const connected = await deps.notion.checkConnection();
      return c.json(ok({ configured: true, connected, feedPageId: deps.notionFeedPageId || null }));
    } catch {
      return c.json(err('Notion connection check failed', 500), 500);
    }
  });

  // GET /notion/feed — get the configured Feed page as markdown
  app.get('/feed', async (c) => {
    if (!deps.notion) return c.json(err('Notion not configured', 503), 503);
    const pageId = c.req.query('pageId') || deps.notionFeedPageId;
    if (!pageId) return c.json(err('No Feed page ID configured or provided'), 400);
    if (!isValidNotionId(pageId)) return c.json(err('Invalid Notion page ID format'), 400);
    try {
      const markdown = await deps.notion.getPageMarkdown(pageId);
      return c.json(ok({ pageId, markdown }));
    } catch {
      return c.json(err('Failed to fetch Notion page', 500), 500);
    }
  });

  // POST /notion/feed — append content to the Feed page
  app.post('/feed', async (c) => {
    if (!deps.notion) return c.json(err('Notion not configured', 503), 503);
    try {
      const body = await c.req.json() as { content: string; pageId?: string };
      if (!body.content) return c.json(err('Missing required field: content'), 400);
      const pageId = body.pageId || deps.notionFeedPageId;
      if (!pageId) return c.json(err('No Feed page ID configured or provided'), 400);
      if (!isValidNotionId(pageId)) return c.json(err('Invalid Notion page ID format'), 400);
      await deps.notion.appendToPage(pageId, body.content);
      return c.json(ok({ appended: true, pageId }));
    } catch {
      return c.json(err('Failed to append to Notion page', 500), 500);
    }
  });

  // GET /notion/pages/:id — get page content as markdown
  app.get('/pages/:id', async (c) => {
    if (!deps.notion) return c.json(err('Notion not configured', 503), 503);
    const id = c.req.param('id');
    if (!isValidNotionId(id)) return c.json(err('Invalid Notion page ID format'), 400);
    try {
      const markdown = await deps.notion.getPageMarkdown(id);
      return c.json(ok({ pageId: id, markdown }));
    } catch {
      return c.json(err('Failed to fetch page', 500), 500);
    }
  });

  // POST /notion/pages/:id/append — append to a specific page
  app.post('/pages/:id/append', async (c) => {
    if (!deps.notion) return c.json(err('Notion not configured', 503), 503);
    const id = c.req.param('id');
    if (!isValidNotionId(id)) return c.json(err('Invalid Notion page ID format'), 400);
    try {
      const body = await c.req.json() as { content: string };
      if (!body.content) return c.json(err('Missing required field: content'), 400);
      await deps.notion.appendToPage(id, body.content);
      return c.json(ok({ appended: true }));
    } catch {
      return c.json(err('Failed to append to page', 500), 500);
    }
  });

  // GET /notion/search?q=...&limit=...
  app.get('/search', async (c) => {
    if (!deps.notion) return c.json(err('Notion not configured', 503), 503);
    const query = c.req.query('q');
    if (!query) return c.json(err('Missing query param: q'), 400);
    const limit = Math.min(
      c.req.query('limit') ? parseInt(c.req.query('limit')!, 10) || 10 : 10,
      MAX_SEARCH_LIMIT,
    );
    try {
      const pages = await deps.notion.search(query, limit);
      return c.json(ok({ pages }));
    } catch {
      return c.json(err('Notion search failed', 500), 500);
    }
  });

  return app;
}
