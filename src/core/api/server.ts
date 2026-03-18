import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { serve } from '@hono/node-server';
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
}

// ── Server Factory ───────────────────────────────────────────

export function createServer(deps: CoreDependencies): Hono {
  const app = new Hono();

  // ── Global Middleware ─────────────────────────────────────
  app.use('*', cors());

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

  // ── 404 Fallback ──────────────────────────────────────────
  app.notFound((c) => {
    return c.json({
      ok: false,
      error: `Route not found: ${c.req.method} ${c.req.path}`,
      timestamp: Date.now(),
    }, 404);
  });

  // ── Global Error Handler ──────────────────────────────────
  app.onError((e, c) => {
    console.error(`[API] Unhandled error on ${c.req.method} ${c.req.path}:`, e);
    return c.json({
      ok: false,
      error: e instanceof Error ? e.message : String(e),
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
