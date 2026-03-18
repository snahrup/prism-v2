import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';

export function knowledgeRoutes(deps: CoreDependencies & { knowledgeStore?: any; contextAssembler?: any }): Hono {
  const app = new Hono();
  const store = (deps as any).knowledgeStore;
  const assembler = (deps as any).contextAssembler;

  if (!store) {
    app.all('*', (c) => c.json({ ok: false, error: 'KnowledgeStore not available' }, 503));
    return app;
  }

  // GET /items — list items (optionally filtered by type)
  app.get('/items', (c) => {
    try {
      const type = c.req.query('type');
      const limit = parseInt(c.req.query('limit') || '50', 10);
      const minImportance = parseFloat(c.req.query('minImportance') || '0');

      let items;
      if (type) {
        items = store.listByType(type, limit);
      } else if (minImportance > 0) {
        items = store.listByImportance(minImportance, limit);
      } else {
        items = store.listItems(limit);
      }

      return c.json(ok({ items, total: items.length }));
    } catch (e) {
      return c.json(err(`Failed to list items: ${e}`), 500);
    }
  });

  // GET /items/search?q= — FTS5 search
  app.get('/items/search', (c) => {
    try {
      const q = c.req.query('q');
      if (!q) return c.json(err('Query parameter q is required'), 400);
      const limit = parseInt(c.req.query('limit') || '20', 10);
      const items = store.searchItems(q, limit);
      return c.json(ok({ items, total: items.length }));
    } catch (e) {
      return c.json(err(`Search failed: ${e}`), 500);
    }
  });

  // GET /items/:id — get single item
  app.get('/items/:id', (c) => {
    try {
      const item = store.getItem(c.req.param('id'));
      if (!item) return c.json(err('Item not found'), 404);
      return c.json(ok(item));
    } catch (e) {
      return c.json(err(`Failed to get item: ${e}`), 500);
    }
  });

  // DELETE /items/:id — delete item
  app.delete('/items/:id', (c) => {
    try {
      store.deleteItem(c.req.param('id'));
      return c.json(ok({ deleted: true }));
    } catch (e) {
      return c.json(err(`Failed to delete item: ${e}`), 500);
    }
  });

  // GET /categories — list categories
  app.get('/categories', (c) => {
    try {
      const limit = parseInt(c.req.query('limit') || '50', 10);
      const minSalience = parseFloat(c.req.query('minSalience') || '0');
      const categories = minSalience > 0
        ? store.listBySalience(minSalience, limit)
        : store.listCategories(limit);
      return c.json(ok({ categories, total: categories.length }));
    } catch (e) {
      return c.json(err(`Failed to list categories: ${e}`), 500);
    }
  });

  // GET /categories/:id — get category with its items
  app.get('/categories/:id', (c) => {
    try {
      const cat = store.getCategory(c.req.param('id'));
      if (!cat) return c.json(err('Category not found'), 404);
      const items = (cat.itemIds as string[])
        .map((id: string) => store.getItem(id))
        .filter(Boolean);
      return c.json(ok({ category: cat, items }));
    } catch (e) {
      return c.json(err(`Failed to get category: ${e}`), 500);
    }
  });

  // DELETE /categories/:id — delete category
  app.delete('/categories/:id', (c) => {
    try {
      store.deleteCategory(c.req.param('id'));
      return c.json(ok({ deleted: true }));
    } catch (e) {
      return c.json(err(`Failed to delete category: ${e}`), 500);
    }
  });

  // GET /soul/:agentId — get agent soul document
  app.get('/soul/:agentId', (c) => {
    try {
      const record = deps.persistentStore.get('soul', c.req.param('agentId'));
      if (!record) return c.json(err('Soul not found'), 404);
      return c.json(ok(JSON.parse(record.value)));
    } catch (e) {
      return c.json(err(`Failed to get soul: ${e}`), 500);
    }
  });

  // GET /souls — get all agent soul documents
  app.get('/souls', (c) => {
    try {
      const records = deps.persistentStore.getByCategory('soul', 10);
      const souls = records.map((r: any) => ({ agentId: r.key, ...JSON.parse(r.value) }));
      return c.json(ok({ souls }));
    } catch (e) {
      return c.json(err(`Failed to get souls: ${e}`), 500);
    }
  });

  // GET /packets — get current assembled context packets
  app.get('/packets', (c) => {
    try {
      if (!assembler) return c.json(err('ContextAssembler not available'), 503);
      const packets: any[] = [];
      for (const [agentId, packet] of assembler.getAllPackets()) {
        packets.push({
          agentId,
          totalTokens: packet.totalTokens,
          itemCount: packet.recentItems.length,
          categoryCount: packet.relevantCategories.length,
          hasSoul: !!packet.soul,
          contradictionCount: packet.contradictions.length,
          assembledAt: packet.assembledAt,
          reason: packet.reason,
        });
      }
      return c.json(ok({ packets }));
    } catch (e) {
      return c.json(err(`Failed to get packets: ${e}`), 500);
    }
  });

  // GET /stats — aggregate statistics
  app.get('/stats', (c) => {
    try {
      const itemStats = store.getStats();
      const catCount = store.listCategories(200).length;
      const soulCount = deps.persistentStore.getByCategory('soul', 10).length;
      return c.json(ok({
        items: itemStats,
        categoryCount: catCount,
        soulCount,
      }));
    } catch (e) {
      return c.json(err(`Failed to get stats: ${e}`), 500);
    }
  });

  return app;
}
