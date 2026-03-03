import { EventEmitter } from 'events';
import type Database from 'better-sqlite3';
import type {
  BusMessage,
  MessagePriority,
  MessageType,
  MessageStatus,
  AgentReport,
} from '../../shared/message-types';
import type { AgentId } from '../../shared/agent-types';
import type { RequestOptions, BusSubscription, MessageFilter } from './types';

/**
 * Hybrid AgentBus — every message is both emitted on EventEmitter (real-time)
 * AND persisted to SQLite (durable log). Agents subscribe for live delivery;
 * the SQLite table provides replay, audit, and unprocessed-message queries.
 *
 * Event channels:
 *   'message'           — all messages (for subscribeAll)
 *   'message:{agentId}' — targeted messages (for subscribe)
 *   'response:{reqId}'  — request/response correlation
 */
export class AgentBus extends EventEmitter {
  private _db: Database.Database;
  private _msgSeq = 0;

  // Prepared statements (lazily cached)
  private _stmtInsert!: Database.Statement;
  private _stmtMarkProcessed!: Database.Statement;
  private _stmtUnprocessed!: Database.Statement;

  constructor(db: Database.Database) {
    super();
    this.setMaxListeners(30);
    this._db = db;
    this._prepareStatements();
  }

  // ── Public API ──────────────────────────────────────────────

  /**
   * Post a structured report from a sub-agent to orchestrator.
   * Priority is derived from report kind:
   *   analyst-report → 2 (normal), cortex-report → 3 (low),
   *   digest-report → 3 (low), task-report → 2 (normal)
   */
  postReport(from: AgentId, report: AgentReport): void {
    const priority = this._reportPriority(report.kind);
    const msg = this._buildMessage(from, 'orchestrator', 'report', priority, report);
    this._persist(msg);
    this.emit('message', msg);
    this.emit(`message:orchestrator`, msg);
  }

  /** Shortcut for a critical-priority alert broadcast to orchestrator */
  postAlert(from: AgentId, summary: string, detail?: string): void {
    const msg = this._buildMessage(from, 'orchestrator', 'alert', 0, { summary, detail });
    this._persist(msg);
    this.emit('message', msg);
    this.emit('message:orchestrator', msg);
  }

  /** Send a targeted message to a specific agent */
  sendTo(
    from: string,
    to: string,
    type: MessageType,
    payload: unknown,
    priority: MessagePriority = 2,
  ): void {
    const msg = this._buildMessage(from, to, type, priority, payload);
    this._persist(msg);
    this.emit('message', msg);
    this.emit(`message:${to}`, msg);
  }

  /** Broadcast a message to all listeners (to_agent = null) */
  broadcast(
    from: string,
    type: MessageType,
    payload: unknown,
    priority: MessagePriority = 2,
  ): void {
    const msg = this._buildMessage(from, null, type, priority, payload);
    this._persist(msg);
    this.emit('message', msg);
  }

  /**
   * Request/response round-trip. Sends a request message and returns a
   * Promise that resolves when a matching response arrives (correlated by
   * requestId). Rejects on timeout (default 30s).
   */
  request(
    from: string,
    to: string,
    payload: unknown,
    options?: RequestOptions,
  ): Promise<unknown> {
    const timeout = options?.timeout ?? 30_000;
    const priority = options?.priority ?? 2;
    const requestId = this._nextId();

    return new Promise<unknown>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | null = null;

      const responseChannel = `response:${requestId}`;

      const onResponse = (responseMsg: BusMessage): void => {
        if (timer) clearTimeout(timer);
        resolve(responseMsg.payload);
      };

      this.once(responseChannel, onResponse);

      timer = setTimeout(() => {
        this.removeListener(responseChannel, onResponse);
        reject(new Error(`AgentBus request timed out after ${timeout}ms (requestId=${requestId})`));
      }, timeout);

      const msg = this._buildMessage(from, to, 'request', priority, payload, requestId);
      this._persist(msg);
      this.emit('message', msg);
      this.emit(`message:${to}`, msg);
    });
  }

  /** Send a response linked to a prior requestId */
  respond(to: string, requestId: string, payload: unknown): void {
    const msg = this._buildMessage('system', to, 'response', 2, payload, requestId);
    this._persist(msg);
    this.emit('message', msg);
    this.emit(`message:${to}`, msg);
    this.emit(`response:${requestId}`, msg);
  }

  /** Subscribe to messages targeted at a specific agent */
  subscribe(agentId: string, handler: (msg: BusMessage) => void): BusSubscription {
    const channel = `message:${agentId}`;
    this.on(channel, handler);
    return {
      unsubscribe: (): void => {
        this.removeListener(channel, handler);
      },
    };
  }

  /** Subscribe to ALL messages (targeted + broadcast) */
  subscribeAll(handler: (msg: BusMessage) => void): BusSubscription {
    this.on('message', handler);
    return {
      unsubscribe: (): void => {
        this.removeListener('message', handler);
      },
    };
  }

  /**
   * Query persisted messages from SQLite with optional filters.
   * Returns most recent first (ORDER BY created_at DESC).
   */
  getRecentMessages(count = 50, filters?: MessageFilter): BusMessage[] {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filters?.fromAgent) {
      conditions.push('from_agent = ?');
      params.push(filters.fromAgent);
    }
    if (filters?.toAgent) {
      conditions.push('to_agent = ?');
      params.push(filters.toAgent);
    }
    if (filters?.type) {
      conditions.push('type = ?');
      params.push(filters.type);
    }
    if (filters?.priority !== undefined) {
      conditions.push('priority = ?');
      params.push(filters.priority);
    }
    if (filters?.since !== undefined) {
      conditions.push('created_at >= ?');
      params.push(filters.since);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const sql = `SELECT msg_id, from_agent, to_agent, type, priority, payload, request_id, status, created_at, processed_at FROM messages ${where} ORDER BY created_at DESC LIMIT ?`;
    params.push(count);

    const rows = this._db.prepare(sql).all(...params) as RawRow[];
    return rows.map(rowToMessage);
  }

  /** Get unprocessed messages for a specific agent (pending status) */
  getUnprocessed(agentId: string): BusMessage[] {
    const rows = this._stmtUnprocessed.all(agentId) as RawRow[];
    return rows.map(rowToMessage);
  }

  /** Mark a message as processed */
  markProcessed(msgId: string): void {
    this._stmtMarkProcessed.run(Date.now(), msgId);
  }

  // ── Internal ────────────────────────────────────────────────

  private _prepareStatements(): void {
    this._stmtInsert = this._db.prepare(
      `INSERT INTO messages (msg_id, from_agent, to_agent, type, priority, payload, request_id, status, created_at, processed_at)
       VALUES (@msgId, @fromAgent, @toAgent, @type, @priority, @payload, @requestId, @status, @createdAt, @processedAt)`,
    );

    this._stmtMarkProcessed = this._db.prepare(
      `UPDATE messages SET status = 'processed', processed_at = ? WHERE msg_id = ?`,
    );

    this._stmtUnprocessed = this._db.prepare(
      `SELECT msg_id, from_agent, to_agent, type, priority, payload, request_id, status, created_at, processed_at
       FROM messages WHERE to_agent = ? AND status = 'pending' ORDER BY priority ASC, created_at ASC`,
    );
  }

  private _nextId(): string {
    return `msg-${Date.now()}-${++this._msgSeq}`;
  }

  private _buildMessage(
    from: string,
    to: string | null,
    type: MessageType,
    priority: MessagePriority,
    payload: unknown,
    requestId?: string,
  ): BusMessage {
    return {
      msgId: this._nextId(),
      fromAgent: from as BusMessage['fromAgent'],
      toAgent: (to ?? null) as BusMessage['toAgent'],
      type,
      priority,
      payload,
      requestId,
      status: 'pending' as MessageStatus,
      createdAt: Date.now(),
    };
  }

  private _persist(msg: BusMessage): void {
    try {
      this._stmtInsert.run({
        msgId: msg.msgId,
        fromAgent: msg.fromAgent,
        toAgent: msg.toAgent,
        type: msg.type,
        priority: msg.priority,
        payload: JSON.stringify(msg.payload),
        requestId: msg.requestId ?? null,
        status: msg.status,
        createdAt: msg.createdAt,
        processedAt: msg.processedAt ?? null,
      });
    } catch (err) {
      // Log but don't crash — EventEmitter delivery is primary,
      // SQLite persistence is best-effort for durability
      console.error('[AgentBus] Failed to persist message:', msg.msgId, err);
    }
  }

  private _reportPriority(kind: AgentReport['kind']): MessagePriority {
    switch (kind) {
      case 'analyst-report':
        return 2;
      case 'task-report':
        return 2;
      case 'cortex-report':
        return 3;
      case 'digest-report':
        return 3;
      case 'vision-report':
        return 2;
      default:
        return 2;
    }
  }
}

// ── SQLite row → BusMessage mapper ──────────────────────────

interface RawRow {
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

function rowToMessage(row: RawRow): BusMessage {
  let payload: unknown;
  try {
    payload = JSON.parse(row.payload);
  } catch {
    payload = row.payload;
  }

  return {
    msgId: row.msg_id,
    fromAgent: row.from_agent as BusMessage['fromAgent'],
    toAgent: (row.to_agent ?? null) as BusMessage['toAgent'],
    type: row.type as MessageType,
    priority: row.priority as MessagePriority,
    payload,
    requestId: row.request_id ?? undefined,
    status: row.status as MessageStatus,
    createdAt: row.created_at,
    processedAt: row.processed_at ?? undefined,
  };
}
