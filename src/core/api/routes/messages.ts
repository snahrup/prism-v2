import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';
import type { BusMessage, CrossSessionMessage } from '../../../shared/message-types';

interface MessageRow {
  id: number;
  msg_id: string;
  from_agent: string;
  to_agent: string | null;
  type: string;
  priority: number;
  payload: string;
  request_id: string | null;
  status: string;
  created_at: number;
  processed_at: number | null;
}

function rowToBusMessage(row: MessageRow): BusMessage {
  return {
    msgId: row.msg_id,
    fromAgent: row.from_agent as BusMessage['fromAgent'],
    toAgent: (row.to_agent as BusMessage['toAgent']) ?? null,
    type: row.type as BusMessage['type'],
    priority: row.priority as BusMessage['priority'],
    payload: JSON.parse(row.payload),
    requestId: row.request_id ?? undefined,
    status: row.status as BusMessage['status'],
    createdAt: row.created_at,
    processedAt: row.processed_at ?? undefined,
  };
}

interface CrossMessageRow {
  id: number;
  from_session_id: string;
  from_session_name: string | null;
  to_session_id: string | null;
  content: string;
  type: string;
  read: number;
  created_at: number;
}

function rowToCrossMessage(row: CrossMessageRow): CrossSessionMessage {
  return {
    id: String(row.id),
    fromSessionId: row.from_session_id,
    fromSessionName: row.from_session_name ?? undefined,
    toSessionId: row.to_session_id ?? undefined,
    content: row.content,
    type: row.type as CrossSessionMessage['type'],
    read: row.read === 1,
    created: row.created_at,
  };
}

export function messageRoutes(deps: CoreDependencies): Hono {
  const app = new Hono();

  // GET /messages — query agent bus messages with optional filters
  app.get('/', (c) => {
    try {
      const agentId = c.req.query('agentId');
      const type = c.req.query('type');
      const limit = parseInt(c.req.query('limit') || '100', 10);
      const offset = parseInt(c.req.query('offset') || '0', 10);
      const since = c.req.query('since') ? parseInt(c.req.query('since')!, 10) : undefined;

      let sql = 'SELECT * FROM messages';
      const conditions: string[] = [];
      const params: unknown[] = [];

      if (agentId) { conditions.push('(from_agent = ? OR to_agent = ?)'); params.push(agentId, agentId); }
      if (type) { conditions.push('type = ?'); params.push(type); }
      if (since) { conditions.push('created_at > ?'); params.push(since); }

      if (conditions.length) sql += ' WHERE ' + conditions.join(' AND ');
      sql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
      params.push(limit, offset);

      const rows = deps.db.core.prepare(sql).all(...params) as MessageRow[];
      const messages = rows.map(rowToBusMessage);

      // Get total count for pagination
      let countSql = 'SELECT COUNT(*) as total FROM messages';
      if (conditions.length) countSql += ' WHERE ' + conditions.join(' AND ');
      const countParams = params.slice(0, -2); // exclude limit/offset
      const countRow = deps.db.core.prepare(countSql).get(...countParams) as { total: number };

      return c.json(ok({ messages, total: countRow.total }));
    } catch (e) {
      return c.json(err(`Failed to query messages: ${e}`), 500);
    }
  });

  // POST /messages — send a cross-session message (Nexus replacement)
  app.post('/', async (c) => {
    try {
      const body = await c.req.json() as {
        content: string;
        type: string;
        fromSession: string;
        toSession?: string;
      };

      if (!body.content || !body.fromSession) {
        return c.json(err('content and fromSession are required'), 400);
      }

      // Look up the sender session name
      const senderRow = deps.db.core
        .prepare('SELECT session_name FROM sessions WHERE session_id = ?')
        .get(body.fromSession) as { session_name: string } | undefined;

      const result = deps.db.core.prepare(`
        INSERT INTO cross_messages (from_session_id, from_session_name, to_session_id, content, type, read, created_at)
        VALUES (?, ?, ?, ?, ?, 0, ?)
      `).run(
        body.fromSession,
        senderRow?.session_name ?? null,
        body.toSession ?? null,
        body.content,
        body.type || 'info',
        Date.now()
      );

      return c.json(ok({
        id: String(result.lastInsertRowid),
        delivered: true,
      }));
    } catch (e) {
      return c.json(err(`Failed to send message: ${e}`), 500);
    }
  });

  // GET /messages/unread/:sessionId — get unread messages for a session
  app.get('/unread/:sessionId', (c) => {
    try {
      const sessionId = c.req.param('sessionId');
      const rows = deps.db.core.prepare(`
        SELECT * FROM cross_messages
        WHERE (to_session_id = ? OR to_session_id IS NULL)
          AND read = 0
        ORDER BY created_at ASC
      `).all(sessionId) as CrossMessageRow[];

      const messages = rows.map(rowToCrossMessage);

      // Mark as read
      if (rows.length > 0) {
        deps.db.core.prepare(`
          UPDATE cross_messages SET read = 1
          WHERE (to_session_id = ? OR to_session_id IS NULL) AND read = 0
        `).run(sessionId);
      }

      return c.json(ok({ messages }));
    } catch (e) {
      return c.json(err(`Failed to get unread messages: ${e}`), 500);
    }
  });

  return app;
}
