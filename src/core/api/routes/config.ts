import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';

interface ConfigRow {
  key: string;
  value: string;
  updated_at: number;
}

export function configRoutes(deps: CoreDependencies): Hono {
  const app = new Hono();

  // GET /config — get all configuration key-value pairs
  app.get('/', (c) => {
    try {
      const rows = deps.db.core
        .prepare('SELECT * FROM config ORDER BY key')
        .all() as ConfigRow[];

      const config: Record<string, unknown> = {};
      for (const row of rows) {
        try {
          config[row.key] = JSON.parse(row.value);
        } catch {
          config[row.key] = row.value;
        }
      }

      return c.json(ok({ config }));
    } catch (e) {
      return c.json(err(`Failed to get config: ${e}`), 500);
    }
  });

  // GET /config/:key — get a single config value
  app.get('/:key', (c) => {
    try {
      const key = c.req.param('key');
      const row = deps.db.core
        .prepare('SELECT * FROM config WHERE key = ?')
        .get(key) as ConfigRow | undefined;

      if (!row) {
        return c.json(err(`Config key "${key}" not found`, 404), 404);
      }

      let value: unknown;
      try {
        value = JSON.parse(row.value);
      } catch {
        value = row.value;
      }

      return c.json(ok({ key: row.key, value, updatedAt: row.updated_at }));
    } catch (e) {
      return c.json(err(`Failed to get config: ${e}`), 500);
    }
  });

  // PUT /config — set a config value
  app.put('/', async (c) => {
    try {
      const body = await c.req.json() as { key: string; value: unknown };

      if (!body.key) {
        return c.json(err('key is required'), 400);
      }

      const serialized = typeof body.value === 'string'
        ? body.value
        : JSON.stringify(body.value);

      deps.db.core.prepare(`
        INSERT OR REPLACE INTO config (key, value, updated_at)
        VALUES (?, ?, ?)
      `).run(body.key, serialized, Date.now());

      // Also update the in-memory config store if available
      if (deps.configStore && typeof deps.configStore.set === 'function') {
        deps.configStore.set(body.key, body.value);
      }

      return c.json(ok({ key: body.key, updated: true }));
    } catch (e) {
      return c.json(err(`Failed to update config: ${e}`), 500);
    }
  });

  // PUT /config/:key — set a single config value (convenience)
  app.put('/:key', async (c) => {
    try {
      const key = c.req.param('key');
      const body = await c.req.json() as { value: unknown };

      const serialized = typeof body.value === 'string'
        ? body.value
        : JSON.stringify(body.value);

      deps.db.core.prepare(`
        INSERT OR REPLACE INTO config (key, value, updated_at)
        VALUES (?, ?, ?)
      `).run(key, serialized, Date.now());

      if (deps.configStore && typeof deps.configStore.set === 'function') {
        deps.configStore.set(key, body.value);
      }

      return c.json(ok({ key, updated: true }));
    } catch (e) {
      return c.json(err(`Failed to update config: ${e}`), 500);
    }
  });

  return app;
}
