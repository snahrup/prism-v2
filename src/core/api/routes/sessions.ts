import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';
import type { SessionRegistration } from '../../../shared/message-types';

// Animal names for auto-assignment (matches Nexus pattern)
const ANIMAL_NAMES = [
  'silver-bear', 'solar-pike', 'crimson-wolf', 'amber-fox', 'jade-hawk',
  'cobalt-owl', 'coral-lynx', 'onyx-crane', 'pearl-viper', 'ruby-stag',
  'azure-raven', 'golden-orca', 'iron-falcon', 'sage-puma', 'bronze-elk',
  'violet-mantis', 'scarlet-ibis', 'copper-swan', 'teal-mink', 'ivory-heron',
  'slate-condor', 'ember-otter', 'frost-jaguar', 'dusk-sparrow', 'moss-badger',
];

function generateSessionName(db: any): string {
  // Get names already in use
  const activeNames = db.prepare(
    "SELECT session_name FROM sessions WHERE status != 'ended'"
  ).all() as Array<{ session_name: string }>;
  const usedNames = new Set(activeNames.map(r => r.session_name));

  // Find an unused animal name
  for (const name of ANIMAL_NAMES) {
    if (!usedNames.has(name)) return name;
  }

  // Fallback: timestamp-based
  return `session-${Date.now().toString(36)}`;
}

interface SessionRow {
  session_id: string;
  session_name: string;
  project: string;
  branch: string | null;
  pid: number;
  registered_at: number;
  last_heartbeat: number;
  status: string;
}

function rowToRegistration(row: SessionRow): SessionRegistration {
  return {
    sessionId: row.session_id,
    sessionName: row.session_name,
    project: row.project,
    branch: row.branch ?? undefined,
    pid: row.pid,
    registeredAt: row.registered_at,
    lastHeartbeat: row.last_heartbeat,
    status: row.status as SessionRegistration['status'],
  };
}

export function sessionRoutes(deps: CoreDependencies): Hono {
  const app = new Hono();

  // POST /sessions/register — register a new external session
  app.post('/register', async (c) => {
    try {
      const body = await c.req.json() as {
        sessionId?: string;
        project: string;
        branch?: string;
        pid: number;
        clientType?: string;
      };

      if (!body.project || !body.pid) {
        return c.json(err('project and pid are required'), 400);
      }

      const sessionId = body.sessionId || `ext-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const sessionName = generateSessionName(deps.db.core);
      const now = Date.now();

      deps.db.core.prepare(`
        INSERT OR REPLACE INTO sessions (session_id, session_name, project, branch, pid, registered_at, last_heartbeat, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'active')
      `).run(sessionId, sessionName, body.project, body.branch ?? null, body.pid, now, now);

      return c.json(ok({
        sessionId,
        sessionName,
        registeredAt: now,
      }));
    } catch (e) {
      return c.json(err(`Failed to register session: ${e}`), 500);
    }
  });

  // POST /sessions/:id/heartbeat — keep session alive
  app.post('/:id/heartbeat', (c) => {
    try {
      const sessionId = c.req.param('id');
      const now = Date.now();

      const result = deps.db.core.prepare(`
        UPDATE sessions SET last_heartbeat = ?, status = 'active'
        WHERE session_id = ?
      `).run(now, sessionId);

      if (result.changes === 0) {
        return c.json(err('Session not found', 404), 404);
      }

      // Mark stale sessions as idle (no heartbeat in 3 minutes)
      deps.db.core.prepare(`
        UPDATE sessions SET status = 'idle'
        WHERE status = 'active' AND last_heartbeat < ?
      `).run(now - 180_000);

      return c.json(ok({ sessionId, heartbeat: now }));
    } catch (e) {
      return c.json(err(`Heartbeat failed: ${e}`), 500);
    }
  });

  // GET /sessions — list all sessions (with optional status filter)
  app.get('/', (c) => {
    try {
      const status = c.req.query('status');

      let sql = 'SELECT * FROM sessions';
      const params: unknown[] = [];

      if (status) {
        sql += ' WHERE status = ?';
        params.push(status);
      }

      sql += ' ORDER BY last_heartbeat DESC';

      const rows = deps.db.core.prepare(sql).all(...params) as SessionRow[];
      return c.json(ok({ sessions: rows.map(rowToRegistration) }));
    } catch (e) {
      return c.json(err(`Failed to list sessions: ${e}`), 500);
    }
  });

  // GET /sessions/by-name/:name — look up a session by animal name
  app.get('/by-name/:name', (c) => {
    try {
      const name = c.req.param('name');
      const row = deps.db.core
        .prepare('SELECT * FROM sessions WHERE session_name = ?')
        .get(name) as SessionRow | undefined;

      if (!row) {
        return c.json(err(`Session "${name}" not found`, 404), 404);
      }
      return c.json(ok(rowToRegistration(row)));
    } catch (e) {
      return c.json(err(`Failed to find session: ${e}`), 500);
    }
  });

  // DELETE /sessions/:id — end a session
  app.delete('/:id', (c) => {
    try {
      const sessionId = c.req.param('id');
      const result = deps.db.core.prepare(`
        UPDATE sessions SET status = 'ended' WHERE session_id = ?
      `).run(sessionId);

      if (result.changes === 0) {
        return c.json(err('Session not found', 404), 404);
      }
      return c.json(ok({ sessionId, ended: true }));
    } catch (e) {
      return c.json(err(`Failed to end session: ${e}`), 500);
    }
  });

  return app;
}
