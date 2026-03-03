/**
 * Prism v2 Core Bootstrap — Single entrypoint for the entire agent system.
 *
 * ZERO Electron dependencies. This module creates every core subsystem in the
 * correct dependency order, wires them together via dependency injection, and
 * returns a CoreServices bag that the Electron main process (or a standalone
 * server, tests, or CLI) can use to interact with the system.
 *
 * Initialization sequence:
 *   1. Database migrations
 *   2. Storage layers (WorkingMemory, SessionStore, PersistentStore, OutputCachePersistence)
 *   3. Observation log (anti-black-box audit trail)
 *   4. Memory blocks (schemas + persisted state loaded into working memory)
 *   5. Agent bus (EventEmitter + SQLite persistence)
 *   6. Tool registry + manager (builtin tools registered)
 *   7. Directive registry (all plugins registered)
 *   8. Integration clients (Claude required, others optional)
 *   9. Agent team (6 agents created via factory, registered with supervisor)
 *  10. HTTP API server (Hono — not started here, but created)
 *  11. MCP server (optional, based on config)
 *  12. Agent supervisor started (health polling begins)
 *  13. Periodic tasks (WAL checkpoint, output cache prune)
 *
 * Shutdown is equally orderly: supervisor stops all agents, memory blocks
 * are persisted, WAL is checkpointed, DB connections are closed, and all
 * periodic timers are cleared.
 */

import type Database from 'better-sqlite3';
import type { PrismSettings } from '../shared/types';
import type { AgentId } from '../shared/agent-types';
import { DEFAULT_MEMORY_BLOCKS } from '../shared/agent-types';

// Storage
import { getCoreDb, getMemoryDb, closeAll as closeAllDbs, walCheckpoint } from './storage/db';
import { migrateAll } from './storage/migrate';
import { WorkingMemory } from './storage/working-memory';
import { MemoryBlockManager } from './storage/memory-blocks';
import { ObservationLog } from './storage/observation-log';
import { SessionStore } from './storage/session-store';
import { PersistentStore } from './storage/persistent-store';

// Bus
import { AgentBus } from './bus/agent-bus';

// Tools
import { ToolRegistry } from './tools/registry';
import { ToolManager, OutputCachePersistence } from './tools/tool-manager';
import { jiraTools } from './tools/builtin/jira';
import { calendarTools } from './tools/builtin/calendar';
import { outlookTools } from './tools/builtin/outlook';
import { teamsTools } from './tools/builtin/teams';
import { notionTools } from './tools/builtin/notion';
import { desktopTools } from './tools/builtin/desktop';
import { workflowTools } from './tools/builtin/workflow';

// Directives
import { DirectiveRegistry } from './directives/registry';
import { allDirectivePlugins } from './directives/plugins/index';

// Agents
import { createAllAgents, AgentSupervisor } from './agents/index';
import type { AgentTeam } from './agents/index';
import type { ScreenshotService } from './agents/vision-agent';

// Integration clients
import { ClaudeClient } from './integrations/claude';
import { DeepgramClient } from './integrations/deepgram';
import { NotionClient } from './integrations/notion';
import { JiraClient } from './integrations/jira';
import { MSGraphClient } from './integrations/ms-graph';
import { MockScreenshotService } from './integrations/screenshot';
import type { ScreenshotService as ScreenshotServiceInterface } from './integrations/screenshot';

// MCP
import { PrismMCPServer } from './api/mcp-server';

// ── CoreServices interface ─────────────────────────────────────────

export interface CoreServices {
  // Databases
  db: { core: Database.Database; memory: Database.Database };

  // Storage layers
  workingMemory: WorkingMemory;
  memoryBlocks: MemoryBlockManager;
  observationLog: ObservationLog;
  sessionStore: SessionStore;
  persistentStore: PersistentStore;
  outputCache: OutputCachePersistence;

  // Communication
  bus: AgentBus;

  // Tools & Directives
  toolRegistry: ToolRegistry;
  toolManager: ToolManager;
  directiveRegistry: DirectiveRegistry;

  // Agents
  agents: AgentTeam;
  supervisor: AgentSupervisor;

  // Integration clients
  claude: ClaudeClient;
  deepgram?: DeepgramClient;
  notion?: NotionClient;
  jira?: JiraClient;
  msGraph?: MSGraphClient;
  screenshot: ScreenshotServiceInterface;

  // Servers
  mcpServer?: PrismMCPServer;

  // Periodic task handles (for shutdown cleanup)
  _timers: ReturnType<typeof setInterval>[];
}

// ── Bootstrap ──────────────────────────────────────────────────────

export async function bootstrapCore(config: PrismSettings): Promise<CoreServices> {
  console.log('[Prism v2] Core bootstrap starting...');
  const t0 = Date.now();

  // Track timers for cleanup
  const timers: ReturnType<typeof setInterval>[] = [];

  // ── 1. Database migrations ───────────────────────────────────
  console.log('[Prism v2] Running database migrations...');
  migrateAll();

  // ── 2. Get database handles ──────────────────────────────────
  const coreDb = getCoreDb();
  const memoryDb = getMemoryDb();
  console.log('[Prism v2] Database connections established.');

  // ── 3. Initialize storage layers ──────────────────────────────
  const workingMemory = new WorkingMemory();
  const sessionStore = new SessionStore(coreDb);
  const persistentStore = new PersistentStore(memoryDb);
  const outputCache = new OutputCachePersistence();
  console.log('[Prism v2] Storage layers initialized.');

  // ── 4. Initialize observation log (anti-black-box) ────────────
  const observationLog = new ObservationLog();
  console.log('[Prism v2] Observation log ready.');

  // ── 5. Initialize memory blocks ──────────────────────────────
  const memoryBlocks = new MemoryBlockManager(workingMemory);
  memoryBlocks.initialize(DEFAULT_MEMORY_BLOCKS);
  console.log(`[Prism v2] Memory blocks initialized: ${DEFAULT_MEMORY_BLOCKS.length} schemas loaded.`);

  // ── 6. Initialize agent bus ──────────────────────────────────
  const bus = new AgentBus(coreDb);
  console.log('[Prism v2] Agent bus ready.');

  // ── 7. Initialize tool registry + manager ────────────────────
  const toolRegistry = new ToolRegistry(coreDb);

  // Register all builtin tools
  toolRegistry.registerAll([
    ...jiraTools,
    ...calendarTools,
    ...outlookTools,
    ...teamsTools,
    ...notionTools,
    ...desktopTools,
    ...workflowTools,
  ]);

  const toolManager = new ToolManager(toolRegistry);
  console.log(`[Prism v2] Tool registry: ${toolRegistry.getAll().length} tools registered.`);

  // ── 8. Initialize directive registry ──────────────────────────
  const directiveRegistry = new DirectiveRegistry();
  directiveRegistry.registerAll(allDirectivePlugins);
  console.log(`[Prism v2] Directive registry: ${directiveRegistry.getAll().length} plugins registered.`);

  // ── 9. Initialize integration clients ─────────────────────────
  //
  // Claude is required (all agents depend on it).
  // Everything else is optional — we check for API keys in config
  // and gracefully skip clients whose credentials are missing.

  const claude = new ClaudeClient(process.env.ANTHROPIC_API_KEY);
  console.log('[Prism v2] Claude client initialized.');

  // Deepgram — optional, needs API key
  let deepgram: DeepgramClient | undefined;
  if (config.deepgramApiKey) {
    deepgram = new DeepgramClient({ apiKey: config.deepgramApiKey });
    console.log('[Prism v2] Deepgram client initialized.');
  } else {
    console.log('[Prism v2] Deepgram: skipped (no API key).');
  }

  // Notion — optional, needs API key
  let notion: NotionClient | undefined;
  if (config.notionApiKey) {
    notion = new NotionClient(config.notionApiKey);
    console.log('[Prism v2] Notion client initialized.');
  } else {
    console.log('[Prism v2] Notion: skipped (no API key).');
  }

  // Jira — optional, needs baseUrl + email + apiToken
  let jira: JiraClient | undefined;
  if (config.jiraBaseUrl && config.jiraEmail && config.jiraApiToken) {
    jira = new JiraClient({
      baseUrl: config.jiraBaseUrl,
      email: config.jiraEmail,
      apiToken: config.jiraApiToken,
    });
    console.log(`[Prism v2] Jira client initialized (${config.jiraBaseUrl}).`);
  } else {
    console.log('[Prism v2] Jira: skipped (missing credentials).');
  }

  // MS Graph — optional, needs clientId + tenantId
  let msGraph: MSGraphClient | undefined;
  if (config.outlookClientId && config.outlookTenantId) {
    msGraph = new MSGraphClient({
      clientId: config.outlookClientId,
      tenantId: config.outlookTenantId,
    });
    console.log('[Prism v2] MS Graph client initialized.');
  } else {
    console.log('[Prism v2] MS Graph: skipped (missing clientId/tenantId).');
  }

  // Screenshot service — always available (mock if not in Electron)
  const screenshot: ScreenshotServiceInterface = new MockScreenshotService();
  console.log('[Prism v2] Screenshot service initialized (mock — replace in Electron main).');

  // ── 10. Create all 6 agents via factory ───────────────────────
  //
  // createAllAgents expects BaseAgentDeps + directiveRegistry.
  // We need to construct a ContextBudget placeholder for the shared deps
  // (the factory creates per-agent budgets internally), plus the rest of the
  // shared infrastructure.

  // Import ContextBudget for the shared deps placeholder
  const { ContextBudget } = await import('./agents/context-budget');

  const agentDeps = {
    bus,
    workingMemory,
    observationLog,
    toolManager,
    memoryBlocks,
    contextBudget: new ContextBudget({ maxTokens: 64_000, reserveForResponse: 4_096 }),
    directiveRegistry,
  };

  const visionOptions: {
    screenshotService?: ScreenshotService;
    captureIntervalMs?: number;
  } = {
    screenshotService: screenshot as unknown as ScreenshotService,
    captureIntervalMs: config.visionEnabled ? 120_000 : undefined, // 2 min default, undefined disables
  };

  const agents = createAllAgents(agentDeps, config.visionEnabled ? visionOptions : undefined);
  console.log('[Prism v2] Agent team created: chat, listener, memory, summary, task, vision.');

  // ── 11. Register agents with supervisor ───────────────────────
  const supervisor = new AgentSupervisor({ bus, db: coreDb });

  // Register each agent from the team
  const agentEntries: Array<[string, { agentId: AgentId }]> = [
    ['chat', agents.chat],
    ['listener', agents.listener],
    ['memory', agents.memory],
    ['summary', agents.summary],
    ['task', agents.task],
    ['vision', agents.vision],
  ];

  for (const [, agent] of agentEntries) {
    supervisor.register(agent as any);
  }

  console.log(`[Prism v2] Supervisor: ${agentEntries.length} agents registered.`);

  // ── 12. Start agent supervisor (begins health polling) ────────
  await supervisor.startAll();
  console.log('[Prism v2] Supervisor started — all agents healthy, health polling active.');

  // ── 13. Optionally start MCP server ──────────────────────────
  let mcpServer: PrismMCPServer | undefined;
  // MCP server is created but not auto-started — caller decides transport mode
  mcpServer = new PrismMCPServer({
    db: coreDb,
    persistentStore,
    sessionStore,
    workingMemory,
    memoryBlocks,
    bus,
    supervisor,
    observationLog,
  });
  console.log('[Prism v2] MCP server created (call mcpServer.start() to activate).');

  // ── 14. Start periodic tasks ──────────────────────────────────

  // WAL checkpoint every 5 minutes
  const walTimer = setInterval(() => {
    try {
      walCheckpoint();
    } catch (err) {
      console.error('[Prism v2] WAL checkpoint failed:', err);
    }
  }, 5 * 60_000);
  timers.push(walTimer);

  // Output cache prune every hour
  const cacheTimer = setInterval(() => {
    try {
      const pruned = outputCache.prune(3600_000);
      if (pruned > 0) {
        console.log(`[Prism v2] Output cache pruned: ${pruned} entries removed.`);
      }
      workingMemory.pruneOutputCache(3600_000);
    } catch (err) {
      console.error('[Prism v2] Output cache prune failed:', err);
    }
  }, 60 * 60_000);
  timers.push(cacheTimer);

  console.log('[Prism v2] Periodic tasks started (WAL checkpoint: 5min, cache prune: 1hr).');

  // ── Done ──────────────────────────────────────────────────────

  const elapsed = Date.now() - t0;
  console.log(`[Prism v2] Core bootstrap complete in ${elapsed}ms.`);

  observationLog.log({
    agentId: 'chat',
    type: 'agent-decision',
    summary: `Prism v2 core bootstrap complete in ${elapsed}ms`,
    detail: JSON.stringify({
      elapsed,
      agents: agentEntries.map(([name]) => name),
      tools: toolRegistry.getAll().length,
      directives: directiveRegistry.getAll().length,
      memoryBlocks: DEFAULT_MEMORY_BLOCKS.length,
      integrations: {
        claude: true,
        deepgram: !!deepgram,
        notion: !!notion,
        jira: !!jira,
        msGraph: !!msGraph,
      },
    }),
  });

  return {
    db: { core: coreDb, memory: memoryDb },
    workingMemory,
    memoryBlocks,
    observationLog,
    sessionStore,
    persistentStore,
    outputCache,
    bus,
    toolRegistry,
    toolManager,
    directiveRegistry,
    agents,
    supervisor,
    claude,
    deepgram,
    notion,
    jira,
    msGraph,
    screenshot,
    mcpServer,
    _timers: timers,
  };
}

// ── Graceful Shutdown ─────────────────────────────────────────────

export async function shutdownCore(services: CoreServices): Promise<void> {
  console.log('[Prism v2] Graceful shutdown starting...');
  const t0 = Date.now();

  // 1. Stop MCP server if running
  if (services.mcpServer?.running) {
    try {
      await services.mcpServer.stop();
      console.log('[Prism v2] MCP server stopped.');
    } catch (err) {
      console.error('[Prism v2] MCP server stop failed:', err);
    }
  }

  // 2. Stop supervisor (stops all agents, halts health polling)
  try {
    await services.supervisor.stopAll();
    services.supervisor.dispose();
    console.log('[Prism v2] Supervisor stopped — all agents halted.');
  } catch (err) {
    console.error('[Prism v2] Supervisor stop failed:', err);
  }

  // 3. Persist memory blocks to SQLite
  try {
    services.memoryBlocks.persistAll();
    console.log('[Prism v2] Memory blocks persisted.');
  } catch (err) {
    console.error('[Prism v2] Memory block persistence failed:', err);
  }

  // 4. Disconnect Deepgram if connected
  if (services.deepgram) {
    try {
      services.deepgram.disconnect();
      console.log('[Prism v2] Deepgram disconnected.');
    } catch (err) {
      console.error('[Prism v2] Deepgram disconnect failed:', err);
    }
  }

  // 5. WAL checkpoint before closing
  try {
    walCheckpoint();
    console.log('[Prism v2] Final WAL checkpoint complete.');
  } catch (err) {
    console.error('[Prism v2] Final WAL checkpoint failed:', err);
  }

  // 6. Close database connections
  try {
    closeAllDbs();
    console.log('[Prism v2] Database connections closed.');
  } catch (err) {
    console.error('[Prism v2] DB close failed:', err);
  }

  // 7. Clear all periodic timers
  for (const timer of services._timers) {
    clearInterval(timer);
  }
  services._timers.length = 0;
  console.log('[Prism v2] Periodic timers cleared.');

  const elapsed = Date.now() - t0;
  console.log(`[Prism v2] Graceful shutdown complete in ${elapsed}ms.`);
}
