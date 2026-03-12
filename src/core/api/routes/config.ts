import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';

interface ConfigRow {
  key: string;
  value: string;
  updated_at: number;
}

/**
 * Validate a config key: non-empty, max 256 chars, alphanumeric + dots/underscores/hyphens.
 * Returns an error message if invalid, or null if valid.
 */
function validateConfigKey(key: unknown): string | null {
  if (typeof key !== 'string' || key.length === 0) {
    return 'Config key must be a non-empty string';
  }
  if (key.length > 256) {
    return `Config key must be 256 characters or fewer (got ${key.length})`;
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(key)) {
    return 'Config key may only contain alphanumeric characters, dots, underscores, and hyphens';
  }
  return null;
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

      const keyError = validateConfigKey(body.key);
      if (keyError) {
        return c.json(err(keyError), 400);
      }

      const serialized = typeof body.value === 'string'
        ? body.value
        : JSON.stringify(body.value);

      // Write to SQLite first — if this fails, in-memory stays untouched
      deps.db.core.prepare(`
        INSERT OR REPLACE INTO config (key, value, updated_at)
        VALUES (?, ?, ?)
      `).run(body.key, serialized, Date.now());

      // Only update in-memory after DB write succeeds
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

      const keyError = validateConfigKey(key);
      if (keyError) {
        return c.json(err(keyError), 400);
      }

      const body = await c.req.json() as { value: unknown };

      const serialized = typeof body.value === 'string'
        ? body.value
        : JSON.stringify(body.value);

      // Write to SQLite first — if this fails, in-memory stays untouched
      deps.db.core.prepare(`
        INSERT OR REPLACE INTO config (key, value, updated_at)
        VALUES (?, ?, ?)
      `).run(key, serialized, Date.now());

      // Only update in-memory after DB write succeeds
      if (deps.configStore && typeof deps.configStore.set === 'function') {
        deps.configStore.set(key, body.value);
      }

      return c.json(ok({ key, updated: true }));
    } catch (e) {
      return c.json(err(`Failed to update config: ${e}`), 500);
    }
  });

  // DELETE /config/:key — remove a config entry
  app.delete('/:key', (c) => {
    try {
      const key = c.req.param('key');

      const keyError = validateConfigKey(key);
      if (keyError) {
        return c.json(err(keyError), 400);
      }

      // Check if key exists
      const existing = deps.db.core
        .prepare('SELECT key FROM config WHERE key = ?')
        .get(key) as ConfigRow | undefined;

      if (!existing) {
        return c.json(err(`Config key "${key}" not found`, 404), 404);
      }

      // Delete from SQLite first — if this fails, in-memory stays untouched
      deps.db.core.prepare('DELETE FROM config WHERE key = ?').run(key);

      // Only remove from in-memory after DB delete succeeds
      if (deps.configStore && typeof deps.configStore.delete === 'function') {
        deps.configStore.delete(key);
      }

      return c.json(ok({ key, deleted: true }));
    } catch (e) {
      return c.json(err(`Failed to delete config: ${e}`), 500);
    }
  });

  return app;
}
