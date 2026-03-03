/**
 * Prism MCP Server — Exposes Prism's core capabilities as MCP tools.
 *
 * Supports both stdio and SSE transport modes so that any MCP-compatible client
 * (Claude Code, Claude Desktop, Cursor, etc.) can register as a session,
 * exchange messages, share memory, and search the archive.
 *
 * Each tool maps to the same core service methods that the internal agents
 * and HTTP API use — no separate codepath for MCP consumers.
 *
 * Requires: `npm install @modelcontextprotocol/sdk` (added to package.json)
 *
 * Usage:
 *   const mcp = new PrismMCPServer(services);
 *   await mcp.start('stdio');  // or mcp.start('sse', { port: 3778 });
 *   // ...
 *   await mcp.stop();
 */

import type { PersistentStore, MemoryRecord } from '../storage/persistent-store';
import type { SessionStore } from '../storage/session-store';
import type { WorkingMemory } from '../storage/working-memory';
import type { MemoryBlockManager } from '../storage/memory-blocks';
import type { AgentBus } from '../bus/agent-bus';
import type { AgentSupervisor } from '../agents/runtime';
import type { ObservationLog } from '../storage/observation-log';
import type Database from 'better-sqlite3';
import type { SessionRegistration, CrossSessionMessage } from '../../shared/message-types';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Dependencies injected from bootstrap */
export interface MCPServerDeps {
  db: Database.Database;
  persistentStore: PersistentStore;
  sessionStore: SessionStore;
  workingMemory: WorkingMemory;
  memoryBlocks: MemoryBlockManager;
  bus: AgentBus;
  supervisor: AgentSupervisor;
  observationLog: ObservationLog;
}

type TransportMode = 'stdio' | 'sse';

interface SSETransportOptions {
  port?: number;
  host?: string;
}

// ---------------------------------------------------------------------------
// Tool Input / Output Schemas (JSON Schema for MCP tool definitions)
// ---------------------------------------------------------------------------

interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Session & Message SQL helpers
// ---------------------------------------------------------------------------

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

interface CrossSessionRow {
  id: string;
  from_session_id: string;
  from_session_name: string | null;
  to_session_id: string | null;
  content: string;
  type: string;
  read: number;
  created: number;
}

function rowToSession(row: SessionRow): SessionRegistration {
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

function rowToCrossSessionMessage(row: CrossSessionRow): CrossSessionMessage {
  return {
    id: row.id,
    fromSessionId: row.from_session_id,
    fromSessionName: row.from_session_name ?? undefined,
    toSessionId: row.to_session_id ?? undefined,
    content: row.content,
    type: row.type as CrossSessionMessage['type'],
    read: row.read === 1,
    created: row.created,
  };
}

// ---------------------------------------------------------------------------
// PrismMCPServer
// ---------------------------------------------------------------------------

export class PrismMCPServer {
  private deps: MCPServerDeps;
  private _running = false;

  // Prepared statements for session/message CRUD (lazy-initialized)
  private _stmts: {
    upsertSession: Database.Statement;
    heartbeat: Database.Statement;
    endSession: Database.Statement;
    getActiveSessions: Database.Statement;
    getSessionById: Database.Statement;
    getSessionByName: Database.Statement;
    insertMessage: Database.Statement;
    getUnread: Database.Statement;
    markRead: Database.Statement;
    getAllMessages: Database.Statement;
  } | null = null;

  constructor(deps: MCPServerDeps) {
    this.deps = deps;
  }

  // ── Lifecycle ─────────────────────────────────────────────────

  /**
   * Start the MCP server in the specified transport mode.
   * - 'stdio': reads JSON-RPC from stdin, writes to stdout (for Claude Code / subprocess)
   * - 'sse':   starts an HTTP+SSE server on a separate port (for Claude Desktop / network)
   */
  async start(mode: TransportMode = 'stdio', options?: SSETransportOptions): Promise<void> {
    if (this._running) {
      console.warn('[PrismMCP] Server already running');
      return;
    }

    this._ensureStatements();
    this._running = true;

    if (mode === 'stdio') {
      await this._startStdio();
    } else {
      await this._startSSE(options);
    }
  }

  async stop(): Promise<void> {
    if (!this._running) return;
    this._running = false;
    console.log('[PrismMCP] Server stopped');
  }

  get running(): boolean {
    return this._running;
  }

  // ── Tool Definitions ──────────────────────────────────────────

  getToolDefinitions(): ToolDefinition[] {
    return [
      {
        name: 'prism:register',
        description:
          'Register as an active session in the Prism network. Returns a session ID and confirms registration. ' +
          'Call this first before using other tools.',
        inputSchema: {
          type: 'object',
          properties: {
            sessionName: {
              type: 'string',
              description: 'A unique human-readable name for this session (e.g. "solar-pike")',
            },
            project: {
              type: 'string',
              description: 'The project this session is working on (e.g. "prism-v2")',
            },
            branch: {
              type: 'string',
              description: 'Optional git branch name',
            },
            clientType: {
              type: 'string',
              enum: ['claude-code', 'claude-desktop', 'cursor', 'other'],
              description: 'Type of MCP client connecting',
            },
            pid: {
              type: 'number',
              description: 'Process ID of the connecting client',
            },
          },
          required: ['sessionName', 'project', 'pid'],
        },
      },
      {
        name: 'prism:send_message',
        description:
          'Send a message to another session or broadcast to all active sessions. ' +
          'Use for cross-session communication, alerts, handoffs, and discovery sharing.',
        inputSchema: {
          type: 'object',
          properties: {
            content: {
              type: 'string',
              description: 'Message content',
            },
            type: {
              type: 'string',
              enum: ['info', 'alert', 'discovery', 'request', 'response'],
              description: 'Message type categorization',
            },
            fromSession: {
              type: 'string',
              description: 'Session ID of the sender (your session ID from register)',
            },
            toSession: {
              type: 'string',
              description: 'Target session ID (omit for broadcast to all)',
            },
          },
          required: ['content', 'type', 'fromSession'],
        },
      },
      {
        name: 'prism:read_messages',
        description:
          'Get unread messages for a session. Returns all messages that have not been marked as read.',
        inputSchema: {
          type: 'object',
          properties: {
            sessionId: {
              type: 'string',
              description: 'Your session ID to fetch unread messages for',
            },
          },
          required: ['sessionId'],
        },
      },
      {
        name: 'prism:share_memory',
        description:
          'Write a memory entry to the persistent store. Memories are organized by category and key. ' +
          'If a memory with the same category+key exists, it will be updated. ' +
          'Use for sharing facts, decisions, patterns, context, and discoveries across sessions.',
        inputSchema: {
          type: 'object',
          properties: {
            category: {
              type: 'string',
              description: 'Memory category (e.g. "fact", "decision", "pattern", "context", "discovery")',
            },
            key: {
              type: 'string',
              description: 'Unique key within the category (e.g. "auth-flow", "state-mgmt")',
            },
            value: {
              type: 'string',
              description: 'The memory content',
            },
            source: {
              type: 'string',
              description: 'Source attribution (e.g. project name, session name)',
            },
            confidence: {
              type: 'number',
              description: 'Confidence score 0-1 (default 1.0)',
              minimum: 0,
              maximum: 1,
            },
          },
          required: ['category', 'key', 'value'],
        },
      },
      {
        name: 'prism:get_context',
        description:
          'Pull aggregated context from the persistent memory store. Returns all memories grouped by ' +
          'category, formatted as a markdown document. This is the equivalent of the old Nexus getContext().',
        inputSchema: {
          type: 'object',
          properties: {},
        },
      },
      {
        name: 'prism:list_sessions',
        description:
          'List all active sessions in the Prism network. Shows session names, projects, and status.',
        inputSchema: {
          type: 'object',
          properties: {
            status: {
              type: 'string',
              enum: ['active', 'idle', 'ended', 'all'],
              description: 'Filter sessions by status (default: "active")',
            },
          },
        },
      },
      {
        name: 'prism:search_memory',
        description:
          'Full-text search (FTS5) across all persistent memories. Returns matching memory records ' +
          'ranked by relevance. Use for finding specific facts, decisions, or patterns.',
        inputSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Search query (supports FTS5 syntax)',
            },
            category: {
              type: 'string',
              description: 'Optional: restrict search to a specific category',
            },
            limit: {
              type: 'number',
              description: 'Max results to return (default 20)',
            },
          },
          required: ['query'],
        },
      },
      {
        name: 'prism:search_archive',
        description:
          'Search past session transcripts and digests. Uses FTS5 full-text search across all ' +
          'archived session data. Returns matching snippets with session IDs.',
        inputSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Search query for transcript/session content',
            },
            limit: {
              type: 'number',
              description: 'Max results to return (default 20)',
            },
          },
          required: ['query'],
        },
      },
    ];
  }

  // ── Tool Execution ─────────────────────────────────────────────

  /**
   * Execute an MCP tool by name with the provided input.
   * Returns a JSON-serializable result object.
   */
  async executeTool(toolName: string, input: Record<string, unknown>): Promise<unknown> {
    this._ensureStatements();

    switch (toolName) {
      case 'prism:register':
        return this._executeRegister(input);

      case 'prism:send_message':
        return this._executeSendMessage(input);

      case 'prism:read_messages':
        return this._executeReadMessages(input);

      case 'prism:share_memory':
        return this._executeShareMemory(input);

      case 'prism:get_context':
        return this._executeGetContext();

      case 'prism:list_sessions':
        return this._executeListSessions(input);

      case 'prism:search_memory':
        return this._executeSearchMemory(input);

      case 'prism:search_archive':
        return this._executeSearchArchive(input);

      default:
        return { error: `Unknown tool: ${toolName}` };
    }
  }

  // ── Tool Implementations ───────────────────────────────────────

  private _executeRegister(input: Record<string, unknown>): unknown {
    const sessionName = String(input.sessionName ?? '');
    const project = String(input.project ?? '');
    const branch = input.branch ? String(input.branch) : null;
    const pid = Number(input.pid ?? process.pid);
    const sessionId = `mcp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const now = Date.now();

    this._stmts!.upsertSession.run({
      sessionId,
      sessionName,
      project,
      branch,
      pid,
      registeredAt: now,
      lastHeartbeat: now,
      status: 'active',
    });

    // Log to observation log
    this.deps.observationLog.log({
      agentId: 'chat',
      type: 'agent-message',
      summary: `MCP session registered: ${sessionName} (${project})`,
      detail: JSON.stringify({ sessionId, sessionName, project, branch, pid }),
    });

    return {
      sessionId,
      sessionName,
      project,
      registeredAt: now,
      status: 'active',
      message: `Session "${sessionName}" registered successfully.`,
    };
  }

  private _executeSendMessage(input: Record<string, unknown>): unknown {
    const content = String(input.content ?? '');
    const type = String(input.type ?? 'info') as CrossSessionMessage['type'];
    const fromSession = String(input.fromSession ?? '');
    const toSession = input.toSession ? String(input.toSession) : null;
    const msgId = `xmsg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const now = Date.now();

    // Look up sender name for attribution
    let fromName: string | null = null;
    try {
      const senderRow = this._stmts!.getSessionById.get(fromSession) as SessionRow | undefined;
      fromName = senderRow?.session_name ?? null;
    } catch { /* ignore */ }

    this._stmts!.insertMessage.run({
      id: msgId,
      fromSessionId: fromSession,
      fromSessionName: fromName,
      toSessionId: toSession,
      content,
      type,
      read: 0,
      created: now,
    });

    // Also heartbeat the sender
    this._stmts!.heartbeat.run(now, fromSession);

    return {
      messageId: msgId,
      delivered: true,
      broadcast: toSession === null,
      timestamp: now,
    };
  }

  private _executeReadMessages(input: Record<string, unknown>): unknown {
    const sessionId = String(input.sessionId ?? '');

    const rows = this._stmts!.getUnread.all(sessionId, sessionId) as CrossSessionRow[];
    const messages = rows.map(rowToCrossSessionMessage);

    // Mark them all as read
    for (const row of rows) {
      this._stmts!.markRead.run(Date.now(), row.id);
    }

    // Heartbeat the reader
    const now = Date.now();
    this._stmts!.heartbeat.run(now, sessionId);

    return {
      messages,
      count: messages.length,
    };
  }

  private _executeShareMemory(input: Record<string, unknown>): unknown {
    const category = String(input.category ?? 'fact');
    const key = String(input.key ?? '');
    const value = String(input.value ?? '');
    const source = input.source ? String(input.source) : undefined;
    const confidence = input.confidence !== undefined ? Number(input.confidence) : 1.0;

    const id = this.deps.persistentStore.save(category, key, value, source, confidence);

    return {
      id,
      category,
      key,
      saved: true,
      message: `Memory "${category}/${key}" saved.`,
    };
  }

  private _executeGetContext(): unknown {
    const context = this.deps.persistentStore.getContext();
    const stats = this.deps.persistentStore.getStats();

    return {
      context,
      stats,
    };
  }

  private _executeListSessions(input: Record<string, unknown>): unknown {
    const statusFilter = String(input.status ?? 'active');

    let rows: SessionRow[];
    if (statusFilter === 'all') {
      rows = this.deps.db.prepare(
        'SELECT * FROM sessions ORDER BY last_heartbeat DESC LIMIT 50'
      ).all() as SessionRow[];
    } else {
      rows = this._stmts!.getActiveSessions.all(statusFilter) as SessionRow[];
    }

    return {
      sessions: rows.map(rowToSession),
      count: rows.length,
    };
  }

  private _executeSearchMemory(input: Record<string, unknown>): unknown {
    const query = String(input.query ?? '');
    const limit = Number(input.limit ?? 20);
    const category = input.category ? String(input.category) : undefined;

    if (!query.trim()) {
      return { results: [], count: 0, error: 'Query cannot be empty' };
    }

    let results: MemoryRecord[];
    if (category) {
      // Search within category — use FTS then filter
      results = this.deps.persistentStore.search(query, limit * 2)
        .filter(r => r.category === category)
        .slice(0, limit);
    } else {
      results = this.deps.persistentStore.search(query, limit);
    }

    return {
      results: results.map(r => ({
        id: r.id,
        category: r.category,
        key: r.key,
        value: r.value,
        source: r.source,
        confidence: r.confidence,
        updatedAt: r.updatedAt,
        accessCount: r.accessCount,
      })),
      count: results.length,
    };
  }

  private _executeSearchArchive(input: Record<string, unknown>): unknown {
    const query = String(input.query ?? '');
    const limit = Number(input.limit ?? 20);

    if (!query.trim()) {
      return { results: [], count: 0, error: 'Query cannot be empty' };
    }

    const results = this.deps.sessionStore.searchTranscripts(query, limit);

    return {
      results,
      count: results.length,
    };
  }

  // ── Transport: stdio ──────────────────────────────────────────

  /**
   * Start stdio transport: reads JSON-RPC messages from stdin,
   * dispatches tool calls, writes responses to stdout.
   * This is the standard MCP transport for subprocess-based integrations.
   */
  private async _startStdio(): Promise<void> {
    console.error('[PrismMCP] Starting stdio transport');

    // Buffer for accumulating partial input lines
    let buffer = '';

    process.stdin.setEncoding('utf-8');
    process.stdin.on('data', (chunk: string) => {
      buffer += chunk;

      // Process complete lines (JSON-RPC messages are newline-delimited)
      let newlineIdx: number;
      while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newlineIdx).trim();
        buffer = buffer.slice(newlineIdx + 1);

        if (line.length === 0) continue;

        try {
          const message = JSON.parse(line);
          this._handleJsonRpcMessage(message);
        } catch (err) {
          this._writeStdout({
            jsonrpc: '2.0',
            error: {
              code: -32700,
              message: `Parse error: ${err instanceof Error ? err.message : String(err)}`,
            },
            id: null,
          });
        }
      }
    });

    process.stdin.on('end', () => {
      console.error('[PrismMCP] stdin closed — stopping');
      this._running = false;
    });
  }

  /**
   * Handle a single JSON-RPC message. Supports:
   *   - initialize
   *   - tools/list
   *   - tools/call
   *   - shutdown
   */
  private async _handleJsonRpcMessage(message: any): Promise<void> {
    const { method, params, id } = message;

    switch (method) {
      case 'initialize': {
        this._writeStdout({
          jsonrpc: '2.0',
          result: {
            protocolVersion: '2024-11-05',
            capabilities: {
              tools: {},
            },
            serverInfo: {
              name: 'prism-v2',
              version: '2.0.0',
            },
          },
          id,
        });
        break;
      }

      case 'notifications/initialized': {
        // Client acknowledged initialization — no response needed
        break;
      }

      case 'tools/list': {
        const tools = this.getToolDefinitions().map(t => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        }));

        this._writeStdout({
          jsonrpc: '2.0',
          result: { tools },
          id,
        });
        break;
      }

      case 'tools/call': {
        const toolName = params?.name;
        const toolInput = params?.arguments ?? {};

        try {
          const result = await this.executeTool(toolName, toolInput);
          this._writeStdout({
            jsonrpc: '2.0',
            result: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify(result, null, 2),
                },
              ],
            },
            id,
          });
        } catch (err) {
          this._writeStdout({
            jsonrpc: '2.0',
            result: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    error: err instanceof Error ? err.message : String(err),
                  }),
                },
              ],
              isError: true,
            },
            id,
          });
        }
        break;
      }

      case 'shutdown': {
        this._writeStdout({
          jsonrpc: '2.0',
          result: null,
          id,
        });
        await this.stop();
        break;
      }

      default: {
        if (id !== undefined) {
          this._writeStdout({
            jsonrpc: '2.0',
            error: {
              code: -32601,
              message: `Method not found: ${method}`,
            },
            id,
          });
        }
        // Notifications (no id) for unknown methods are silently ignored per spec
        break;
      }
    }
  }

  private _writeStdout(response: unknown): void {
    try {
      process.stdout.write(JSON.stringify(response) + '\n');
    } catch (err) {
      console.error('[PrismMCP] Failed to write to stdout:', err);
    }
  }

  // ── Transport: SSE ────────────────────────────────────────────

  /**
   * Start SSE transport: spins up a minimal HTTP server that accepts
   * JSON-RPC POST requests and can establish an SSE stream for push notifications.
   * Uses Node's built-in http module to avoid framework dependency.
   */
  private async _startSSE(options?: SSETransportOptions): Promise<void> {
    const port = options?.port ?? 3778;
    const host = options?.host ?? '127.0.0.1';
    const http = await import('http');

    const server = http.createServer(async (req, res) => {
      // CORS headers
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      const url = new URL(req.url ?? '/', `http://${host}:${port}`);

      // GET /sse — SSE stream (for server-to-client push; currently keepalive only)
      if (req.method === 'GET' && url.pathname === '/sse') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });

        // Send endpoint info as first event
        res.write(`event: endpoint\ndata: /message\n\n`);

        // Keepalive
        const keepalive = setInterval(() => {
          if (res.writable) {
            res.write(': keepalive\n\n');
          } else {
            clearInterval(keepalive);
          }
        }, 30_000);

        req.on('close', () => clearInterval(keepalive));
        return;
      }

      // POST /message — JSON-RPC handler
      if (req.method === 'POST' && url.pathname === '/message') {
        let body = '';
        req.on('data', (chunk: Buffer) => {
          body += chunk.toString();
        });
        req.on('end', async () => {
          try {
            const message = JSON.parse(body);
            const result = await this._handleJsonRpcSSE(message);
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify(result));
          } catch (err) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
              jsonrpc: '2.0',
              error: {
                code: -32700,
                message: `Parse error: ${err instanceof Error ? err.message : String(err)}`,
              },
              id: null,
            }));
          }
        });
        return;
      }

      // GET /health — quick status check
      if (req.method === 'GET' && url.pathname === '/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          ok: true,
          server: 'prism-mcp',
          tools: this.getToolDefinitions().length,
          timestamp: Date.now(),
        }));
        return;
      }

      // GET / — tool listing
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          name: 'prism-v2-mcp',
          version: '2.0.0',
          tools: this.getToolDefinitions().map(t => t.name),
        }));
        return;
      }

      res.writeHead(404);
      res.end('Not Found');
    });

    server.listen(port, host, () => {
      console.log(`[PrismMCP] SSE transport listening on http://${host}:${port}`);
      console.log(`[PrismMCP]   SSE endpoint: http://${host}:${port}/sse`);
      console.log(`[PrismMCP]   Message endpoint: http://${host}:${port}/message`);
    });
  }

  /**
   * Handle JSON-RPC for SSE transport (same dispatch as stdio but returns the response
   * synchronously instead of writing to stdout).
   */
  private async _handleJsonRpcSSE(message: any): Promise<unknown> {
    const { method, params, id } = message;

    switch (method) {
      case 'initialize':
        return {
          jsonrpc: '2.0',
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: {} },
            serverInfo: { name: 'prism-v2', version: '2.0.0' },
          },
          id,
        };

      case 'tools/list': {
        const tools = this.getToolDefinitions().map(t => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        }));
        return { jsonrpc: '2.0', result: { tools }, id };
      }

      case 'tools/call': {
        const toolName = params?.name;
        const toolInput = params?.arguments ?? {};
        try {
          const result = await this.executeTool(toolName, toolInput);
          return {
            jsonrpc: '2.0',
            result: {
              content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
            },
            id,
          };
        } catch (err) {
          return {
            jsonrpc: '2.0',
            result: {
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    error: err instanceof Error ? err.message : String(err),
                  }),
                },
              ],
              isError: true,
            },
            id,
          };
        }
      }

      case 'shutdown':
        await this.stop();
        return { jsonrpc: '2.0', result: null, id };

      default:
        if (id !== undefined) {
          return {
            jsonrpc: '2.0',
            error: { code: -32601, message: `Method not found: ${method}` },
            id,
          };
        }
        return {};
    }
  }

  // ── SQL Statements (lazy init) ─────────────────────────────────

  private _ensureStatements(): void {
    if (this._stmts) return;

    const db = this.deps.db;

    // Ensure the sessions and cross_session_messages tables exist
    // (These should be created by migrations, but belt-and-suspenders for the MCP standalone case)
    db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        session_id TEXT PRIMARY KEY,
        session_name TEXT NOT NULL,
        project TEXT NOT NULL,
        branch TEXT,
        pid INTEGER NOT NULL,
        registered_at INTEGER NOT NULL,
        last_heartbeat INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'active'
      )
    `);

    db.exec(`
      CREATE TABLE IF NOT EXISTS cross_session_messages (
        id TEXT PRIMARY KEY,
        from_session_id TEXT NOT NULL,
        from_session_name TEXT,
        to_session_id TEXT,
        content TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'info',
        read INTEGER NOT NULL DEFAULT 0,
        created INTEGER NOT NULL
      )
    `);

    this._stmts = {
      upsertSession: db.prepare(`
        INSERT INTO sessions (session_id, session_name, project, branch, pid, registered_at, last_heartbeat, status)
        VALUES (@sessionId, @sessionName, @project, @branch, @pid, @registeredAt, @lastHeartbeat, @status)
        ON CONFLICT(session_id) DO UPDATE SET
          session_name = @sessionName,
          project = @project,
          branch = @branch,
          pid = @pid,
          last_heartbeat = @lastHeartbeat,
          status = @status
      `),

      heartbeat: db.prepare(
        'UPDATE sessions SET last_heartbeat = ?, status = \'active\' WHERE session_id = ?'
      ),

      endSession: db.prepare(
        'UPDATE sessions SET status = \'ended\' WHERE session_id = ?'
      ),

      getActiveSessions: db.prepare(
        'SELECT * FROM sessions WHERE status = ? ORDER BY last_heartbeat DESC LIMIT 50'
      ),

      getSessionById: db.prepare(
        'SELECT * FROM sessions WHERE session_id = ?'
      ),

      getSessionByName: db.prepare(
        'SELECT * FROM sessions WHERE session_name = ? ORDER BY registered_at DESC LIMIT 1'
      ),

      insertMessage: db.prepare(`
        INSERT INTO cross_session_messages (id, from_session_id, from_session_name, to_session_id, content, type, read, created)
        VALUES (@id, @fromSessionId, @fromSessionName, @toSessionId, @content, @type, @read, @created)
      `),

      getUnread: db.prepare(
        'SELECT * FROM cross_session_messages WHERE read = 0 AND (to_session_id = ? OR to_session_id IS NULL) AND from_session_id != ? ORDER BY created ASC'
      ),

      markRead: db.prepare(
        'UPDATE cross_session_messages SET read = 1 WHERE id = ?'
      ),

      getAllMessages: db.prepare(
        'SELECT * FROM cross_session_messages ORDER BY created DESC LIMIT ?'
      ),
    };
  }
}
