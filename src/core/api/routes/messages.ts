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
  let payload: unknown;
  try {
    payload = JSON.parse(row.payload);
  } catch {
    payload = row.payload;
  }

  return {
    msgId: row.msg_id,
    fromAgent: row.from_agent as BusMessage['fromAgent'],
    toAgent: (row.to_agent as BusMessage['toAgent']) ?? null,
    type: row.type as BusMessage['type'],
    priority: row.priority as BusMessage['priority'],
    payload,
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

  // GET /messages — query messages (bus + cross-session) with optional filters
  app.get('/', (c) => {
    try {
      const agentId = c.req.query('agentId');
      const fromSession = c.req.query('fromSession') || c.req.query('from_session');
      const type = c.req.query('type');
      const limit = parseInt(c.req.query('limit') || '100', 10);
      const offset = parseInt(c.req.query('offset') || '0', 10);
      const since = c.req.query('since') ? parseInt(c.req.query('since')!, 10) : undefined;

      // ── Count totals first (separate from paginated data queries) ──
      let busTotal = 0;
      let crossTotal = 0;

      // Collect bus messages (skip when filtering by fromSession — bus msgs are agent-to-agent)
      let busMessages: BusMessage[] = [];
      if (!fromSession) {
        const busConditions: string[] = [];
        const busParams: unknown[] = [];

        if (agentId) { busConditions.push('(from_agent = ? OR to_agent = ?)'); busParams.push(agentId, agentId); }
        if (type) { busConditions.push('type = ?'); busParams.push(type); }
        if (since) { busConditions.push('created_at > ?'); busParams.push(since); }

        const busWhere = busConditions.length ? ' WHERE ' + busConditions.join(' AND ') : '';

        // Total count query
        const countRow = deps.db.core.prepare(
          `SELECT COUNT(*) as cnt FROM messages${busWhere}`
        ).get(...busParams) as { cnt: number };
        busTotal = countRow.cnt;

        // Fetch enough rows to cover the merged pagination window (limit + offset)
        const fetchLimit = limit + offset;
        const dataParams = [...busParams, fetchLimit];
        const busSql = `SELECT * FROM messages${busWhere} ORDER BY created_at DESC LIMIT ?`;
        const busRows = deps.db.core.prepare(busSql).all(...dataParams) as MessageRow[];
        busMessages = busRows.map(rowToBusMessage);
      }

      // Also collect cross-session messages
      const crossConditions: string[] = [];
      const crossParams: unknown[] = [];

      if (fromSession) { crossConditions.push('from_session_id = ?'); crossParams.push(fromSession); }
      if (type) { crossConditions.push('type = ?'); crossParams.push(type); }
      if (since) { crossConditions.push('created_at > ?'); crossParams.push(since); }

      const crossWhere = crossConditions.length ? ' WHERE ' + crossConditions.join(' AND ') : '';

      // Total count query for cross-session messages
      const crossCountRow = deps.db.core.prepare(
        `SELECT COUNT(*) as cnt FROM cross_messages${crossWhere}`
      ).get(...crossParams) as { cnt: number };
      crossTotal = crossCountRow.cnt;

      // Fetch enough rows to cover the merged pagination window (limit + offset)
      const crossFetchLimit = limit + offset;
      const crossDataParams = [...crossParams, crossFetchLimit];
      const crossSql = `SELECT * FROM cross_messages${crossWhere} ORDER BY created_at DESC LIMIT ?`;
      const crossRows = deps.db.core.prepare(crossSql).all(...crossDataParams) as CrossMessageRow[];
      const crossMessages = crossRows.map(r => ({
        ...rowToCrossMessage(r),
        fromSession: r.from_session_id,
      }));

      // Merge all messages, sort by time, then apply unified pagination
      const allMessages = [
        ...busMessages,
        ...crossMessages,
      ].sort((a, b) => {
        const aTime = 'createdAt' in a ? (a as BusMessage).createdAt : (a as CrossSessionMessage & { fromSession: string }).created;
        const bTime = 'createdAt' in b ? (b as BusMessage).createdAt : (b as CrossSessionMessage & { fromSession: string }).created;
        return (bTime || 0) - (aTime || 0);
      }).slice(offset, offset + limit);

      const total = busTotal + crossTotal;

      return c.json(ok({ messages: allMessages, total }));
    } catch (e) {
      return c.json(err(`Failed to query messages: ${e}`), 500);
    }
  });

  // POST /messages — send a cross-session message (Nexus replacement)
  app.post('/', async (c) => {
    try {
      const body = await c.req.json() as {
        content?: string;
        text?: string;
        type: string;
        fromSession?: string;
        toSession?: string;
      };

      const content = body.content || body.text;
      if (!content) {
        return c.json(err('content (or text) is required'), 400);
      }

      // Look up the sender session name (if provided)
      const fromSessionId = body.fromSession || 'anonymous';
      const senderRow = body.fromSession
        ? deps.db.core
            .prepare('SELECT session_name FROM sessions WHERE session_id = ?')
            .get(body.fromSession) as { session_name: string } | undefined
        : undefined;

      const result = deps.db.core.prepare(`
        INSERT INTO cross_messages (from_session_id, from_session_name, to_session_id, content, type, read, created_at)
        VALUES (?, ?, ?, ?, ?, 0, ?)
      `).run(
        fromSessionId,
        senderRow?.session_name ?? null,
        body.toSession ?? null,
        content,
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

      // Add fromSession alias for test compatibility
      const messages = rows.map(r => ({
        ...rowToCrossMessage(r),
        fromSession: r.from_session_id,
      }));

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
