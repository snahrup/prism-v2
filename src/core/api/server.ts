import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { serve } from '@hono/node-server';
import crypto from 'crypto';
import type Database from 'better-sqlite3';
import type { WorkingMemory } from '../storage/working-memory';
import type { MemoryBlockManager } from '../storage/memory-blocks';
import type { ObservationLog } from '../storage/observation-log';
import type { SessionStore } from '../storage/session-store';
import type { PersistentStore } from '../storage/persistent-store';
import type { ToolRegistry } from '../tools/registry';
import type { ToolManager } from '../tools/tool-manager';

import { agentRoutes } from './routes/agents';
import { messageRoutes } from './routes/messages';
import { memoryRoutes } from './routes/memory';
import { toolRoutes } from './routes/tools';
import { directiveRoutes } from './routes/directives';
import { sessionRoutes } from './routes/sessions';
import { configRoutes } from './routes/config';
import { actionRoutes } from './routes/actions';
import { observationRoutes } from './routes/observations';
import { visionRoutes } from './routes/vision';
import { blockRoutes } from './routes/blocks';
import { eventRoutes } from './routes/events';
import { graphragRoutes } from './routes/graphrag';
import { knowledgeRoutes } from './routes/knowledge';
import { jiraRoutes } from './routes/jira';
import { calendarRoutes } from './routes/calendar';
import { outlookRoutes } from './routes/outlook';
import { notionRoutes } from './routes/notion';

// ── Core Dependencies Interface ──────────────────────────────
// Passed to all route handlers via dependency injection.
// Each route function receives the services it needs without global state.

export interface CoreDependencies {
  db: {
    core: Database.Database;
    memory: Database.Database;
  };
  workingMemory: WorkingMemory;
  memoryBlocks: MemoryBlockManager;
  observationLog: ObservationLog;
  bus: any;                   // AgentBus EventEmitter
  toolRegistry: ToolRegistry;
  toolManager: ToolManager;
  directiveRegistry: any;    // DirectiveRegistry (flexible shape)
  supervisor: any;            // AgentSupervisor (start/stop/restart agents)
  outputCache: any;           // OutputCachePersistence
  sessionStore: SessionStore;
  persistentStore: PersistentStore;
  configStore: any;           // In-memory config (optional)

  // Action execution pipeline (optional — routes degrade gracefully when absent)
  actionExecutor?: any;       // ActionExecutor

  // Integration clients (optional — routes degrade gracefully when absent)
  jira?: any;                 // JiraClient
  msGraph?: any;              // MSGraphClient
  notion?: any;               // NotionClient
  graphrag?: any;             // GraphRAGClient
  notionFeedPageId?: string;  // Default Notion Feed page ID
}

// ── API Auth Token ───────────────────────────────────────────
// Generated once per process lifetime. Renderer gets it via IPC preload.
// Prevents cross-origin abuse (random website can't call localhost:3788).

let _apiToken: string | null = null;

export function getApiToken(): string {
  if (!_apiToken) {
    _apiToken = crypto.randomUUID();
    console.log('[Prism] API bearer token generated (pass to renderer via IPC).');
  }
  return _apiToken;
}

// Allowed CORS origins — Electron renderer + dashboard dev server
const ALLOWED_ORIGINS = [
  'http://localhost:5173',  // Vite dev (renderer)
  'http://localhost:3790',  // Dashboard dev
  'http://localhost:3788',  // Self (API)
  'app://.',                // Electron custom protocol
];

// ── Server Factory ───────────────────────────────────────────

export function createServer(deps: CoreDependencies): Hono {
  const app = new Hono();

  // ── Global Middleware ─────────────────────────────────────
  app.use('*', cors({
    origin: (origin) => {
      // Allow requests with no origin (Electron main process, curl, etc.)
      if (!origin) return '*';
      // Allow known origins
      if (ALLOWED_ORIGINS.includes(origin)) return origin;
      // Reject unknown origins
      return '';
    },
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  }));

  // Bearer token auth — protects against cross-origin abuse from random websites.
  // Skip for: OPTIONS preflight, health check, requests with no Origin header
  // (same-machine proxies like Vite dev server, curl, Electron main process).
  app.use('*', async (c, next) => {
    if (c.req.method === 'OPTIONS' || c.req.path === '/api/health') {
      return next();
    }
    const origin = c.req.header('Origin');
    // No origin = same-machine request (proxy, curl, Electron main) — allow
    if (!origin) return next();
    // Known origins with valid token — allow
    const authHeader = c.req.header('Authorization');
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (token === getApiToken()) return next();
    // Known origin without token — reject (cross-origin browser request)
    return c.json({ ok: false, error: 'Unauthorized' }, 401);
  });

  // Request logging (lightweight)
  app.use('*', async (c, next) => {
    const start = Date.now();
    await next();
    const ms = Date.now() - start;
    if (c.req.path !== '/api/stream/events' && ms > 100) {
      console.log(`[API] ${c.req.method} ${c.req.path} — ${c.res.status} (${ms}ms)`);
    }
  });

  // ── Health Check ──────────────────────────────────────────
  app.get('/api/health', (c) => {
    return c.json({
      ok: true,
      service: 'prism-v2',
      uptime: process.uptime(),
      timestamp: Date.now(),
    });
  });

  // ── Mount Route Groups ────────────────────────────────────
  app.route('/api/agents', agentRoutes(deps));
  app.route('/api/messages', messageRoutes(deps));
  app.route('/api/memory', memoryRoutes(deps));
  app.route('/api/tools', toolRoutes(deps));
  app.route('/api/directives', directiveRoutes(deps));
  app.route('/api/sessions', sessionRoutes(deps));
  app.route('/api/config', configRoutes(deps));
  app.route('/api/actions', actionRoutes(deps));
  app.route('/api/observations', observationRoutes(deps));
  app.route('/api/vision', visionRoutes(deps));
  app.route('/api/blocks', blockRoutes(deps));
  app.route('/api/stream', eventRoutes(deps));
  app.route('/api/events', eventRoutes(deps)); // Alias for /api/stream/events
  app.route('/api/graphrag', graphragRoutes(deps as any));
  app.route('/api/knowledge', knowledgeRoutes(deps as any));
  app.route('/api/jira', jiraRoutes(deps as any));
  app.route('/api/calendar', calendarRoutes(deps as any));
  app.route('/api/outlook', outlookRoutes(deps as any));
  app.route('/api/notion', notionRoutes(deps as any));

  // ── 404 Fallback ──────────────────────────────────────────
  app.notFound((c) => {
    return c.json({
      ok: false,
      error: 'Route not found',
      timestamp: Date.now(),
    }, 404);
  });

  // ── Global Error Handler ──────────────────────────────────
  app.onError((e, c) => {
    console.error(`[API] Unhandled error on ${c.req.method} ${c.req.path}:`, e);
    return c.json({
      ok: false,
      error: 'Internal server error',
      timestamp: Date.now(),
    }, 500);
  });

  return app;
}

// ── Server Startup ──────────────────────────────────────────

let serverRef: ReturnType<typeof serve> | null = null;

export function startServer(app: Hono, port = 3788): void {
  serverRef = serve({
    fetch: app.fetch,
    port,
  });
  console.log(`[Prism] API server running on http://localhost:${port}`);
}

export function stopServer(): void {
  if (serverRef && typeof serverRef.close === 'function') {
    serverRef.close();
    serverRef = null;
    console.log('[Prism] API server stopped');
  }
}
