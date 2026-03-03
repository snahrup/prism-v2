import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';
import type { MemoryEntry } from '../../../shared/api-types';
import type { MemoryRecord } from '../../storage/persistent-store';

function recordToEntry(r: MemoryRecord): MemoryEntry {
  return {
    id: r.id,
    category: r.category,
    key: r.key,
    value: r.value,
    source: r.source ?? undefined,
    confidence: r.confidence,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    accessCount: r.accessCount,
  };
}

export function memoryRoutes(deps: CoreDependencies): Hono {
  const app = new Hono();

  // GET /memory/search?q= — full-text search across memories
  app.get('/search', (c) => {
    try {
      const q = c.req.query('q');
      if (!q) {
        return c.json(err('Query parameter q is required'), 400);
      }

      const category = c.req.query('category');
      const limit = parseInt(c.req.query('limit') || '20', 10);

      let results: MemoryRecord[];
      if (category) {
        // Filter by category first, then search within
        const allInCat = deps.persistentStore.getByCategory(category, 500);
        const lowerQ = q.toLowerCase();
        results = allInCat
          .filter(r => r.key.toLowerCase().includes(lowerQ) || r.value.toLowerCase().includes(lowerQ))
          .slice(0, limit);
      } else {
        results = deps.persistentStore.search(q, limit);
      }

      return c.json(ok({
        results: results.map(recordToEntry),
        total: results.length,
      }));
    } catch (e) {
      return c.json(err(`Search failed: ${e}`), 500);
    }
  });

  // GET /memory/context — aggregated context (replaces Nexus getContext)
  app.get('/context', (c) => {
    try {
      const context = deps.persistentStore.getContext();
      const stats = deps.persistentStore.getStats();
      return c.json(ok({
        context,
        stats,
      }));
    } catch (e) {
      return c.json(err(`Failed to get context: ${e}`), 500);
    }
  });

  // POST /memory — store a new memory
  app.post('/', async (c) => {
    try {
      const body = await c.req.json() as {
        category: string;
        key: string;
        value: string;
        source?: string;
        confidence?: number;
      };

      if (!body.category || !body.key || !body.value) {
        return c.json(err('category, key, and value are required'), 400);
      }

      const id = deps.persistentStore.save(
        body.category,
        body.key,
        body.value,
        body.source,
        body.confidence ?? 1.0,
      );

      return c.json(ok({ id, stored: true }));
    } catch (e) {
      return c.json(err(`Failed to store memory: ${e}`), 500);
    }
  });

  // GET /memory — list recent memories (default sorted by updated_at)
  app.get('/', (c) => {
    try {
      const category = c.req.query('category');
      const limit = parseInt(c.req.query('limit') || '50', 10);

      let results: MemoryRecord[];
      if (category) {
        results = deps.persistentStore.getByCategory(category, limit);
      } else {
        results = deps.persistentStore.getRecent(limit);
      }

      return c.json(ok({
        results: results.map(recordToEntry),
        total: results.length,
      }));
    } catch (e) {
      return c.json(err(`Failed to list memories: ${e}`), 500);
    }
  });

  // DELETE /memory/:id — delete a memory by ID
  app.delete('/:id', (c) => {
    try {
      const id = parseInt(c.req.param('id'), 10);
      if (isNaN(id)) {
        return c.json(err('Invalid memory ID'), 400);
      }
      deps.persistentStore.delete(id);
      return c.json(ok({ deleted: true }));
    } catch (e) {
      return c.json(err(`Failed to delete memory: ${e}`), 500);
    }
  });

  return app;
}
