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
import os from 'os';
import fs from 'fs';
import path from 'path';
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
import { TaskStore } from './storage/task-store';
import { EmailTemplateStore } from './storage/email-template-store';
import { InterventionStore } from './storage/intervention-store';
import { ApprovalStore } from './storage/approval-store';
import { KnowledgeStore } from './storage/knowledge-store';
import { ContextAssembler } from './memory/context-assembler';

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
import { subprocessTools } from './tools/builtin/subprocess';
import { graphragTools } from './tools/builtin/graphrag';

// Subprocess orchestration
import { SubprocessManager } from './subprocess';

// Proactive rules engine
import { ProactiveEngine } from './proactive';
import type { ProactiveState } from './proactive';

// Directives
import { DirectiveRegistry } from './directives/registry';
import { allDirectivePlugins } from './directives/plugins/index';

// Agents
import { createAllAgents, AgentSupervisor, ContextBudget } from './agents/index';
import type { AgentTeam } from './agents/index';
import type { ScreenshotService } from './agents/vision-agent';

// Integration clients
import { ClaudeVisionClient } from './integrations/claude';
import { DeepgramClient } from './integrations/deepgram';
import { NotionClient } from './integrations/notion';
import { JiraClient } from './integrations/jira';
import { MSGraphClient } from './integrations/ms-graph';
import { MockScreenshotService } from './integrations/screenshot';
import type { ScreenshotService as ScreenshotServiceInterface } from './integrations/screenshot';
import { GraphRAGClient } from './integrations/graphrag';

// MCP
import { PrismMCPServer } from './api/mcp-server';

// HTTP API
import { createServer, startServer } from './api/server';

// ── Claude Agent SDK Runtime Helpers ──────────────────────────────

/** Env vars safe to pass to Agent SDK subprocesses */
const ENV_ALLOW_LIST = [
  'HOME', 'USERPROFILE', 'PATH',
  'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY',
  'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP',
  'SystemRoot', 'COMSPEC', 'windir',
];

/** Filter process.env to only safe vars for Agent SDK subprocesses */
function buildSafeEnv(): Record<string, string> {
  const safe: Record<string, string> = {};
  for (const key of ENV_ALLOW_LIST) {
    if (process.env[key]) {
      safe[key] = process.env[key]!;
    }
  }
  return safe;
}

/** Resolve path to claude CLI executable (Windows) */
function resolveClaudeCliPath(): string {
  const home = os.homedir();
  const candidates = [
    path.join(home, '.local', 'bin', 'claude.exe'),
    path.join(home, 'AppData', 'Local', 'Programs', 'claude', 'claude.exe'),
    path.join(home, 'AppData', 'Local', '@anthropic-ai', 'claude-code', 'claude.exe'),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        console.log(`[Prism v2] Claude CLI found: ${p}`);
        return p;
      }
    } catch { /* skip */ }
  }
  console.log('[Prism v2] Claude CLI: using PATH fallback "claude"');
  return 'claude';
}

/** Get or create temp directory for Agent SDK sessions */
function getAgentCwd(): string {
  const dir = path.join(os.tmpdir(), 'prism-sessions');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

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
  claude: ClaudeVisionClient;
  deepgram?: DeepgramClient;
  notion?: NotionClient;
  jira?: JiraClient;
  msGraph?: MSGraphClient;
  screenshot: ScreenshotServiceInterface;
  graphrag?: GraphRAGClient;

  // Task management
  taskStore: TaskStore;

  // Email templates
  emailTemplateStore: EmailTemplateStore;

  // Proactive rules engine
  proactiveEngine: ProactiveEngine;

  // Intervention ledger + approvals
  interventionStore: InterventionStore;
  approvalStore: ApprovalStore;

  // Subprocess orchestration
  subprocessManager: SubprocessManager;

  // Knowledge store + context assembler (SOUL/memU hierarchical memory)
  knowledgeStore: KnowledgeStore;
  contextAssembler: ContextAssembler;

  // Servers
  mcpServer?: PrismMCPServer;

  // GraphRAG export service (for shutdown cleanup)
  _graphragExportService?: { stop: () => void };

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
  workingMemory.setCache('session-start', Date.now(), 24 * 60 * 60_000); // session-start timestamp
  const sessionStore = new SessionStore(memoryDb);
  const persistentStore = new PersistentStore(memoryDb);
  const outputCache = new OutputCachePersistence();
  const taskStore = new TaskStore(persistentStore);
  const emailTemplateStore = new EmailTemplateStore(persistentStore);
  const interventionStore = new InterventionStore(persistentStore);
  const approvalStore = new ApprovalStore(persistentStore);
  const knowledgeStore = new KnowledgeStore(memoryDb);
  console.log('[Prism v2] KnowledgeStore initialized.');
  console.log('[Prism v2] Storage layers initialized.');

  // ── 4. Initialize observation log (anti-black-box) ────────────
  const observationLog = new ObservationLog();
  console.log('[Prism v2] Observation log ready.');

  // ── 5. Initialize memory blocks ──────────────────────────────
  const memoryBlocks = new MemoryBlockManager(workingMemory);
  memoryBlocks.initialize(DEFAULT_MEMORY_BLOCKS);
  console.log(`[Prism v2] Memory blocks initialized: ${DEFAULT_MEMORY_BLOCKS.length} schemas loaded.`);

  // ── 5.5. Initialize ContextAssembler (SOUL/memU hierarchical memory) ──
  const contextAssembler = new ContextAssembler(
    knowledgeStore,
    persistentStore,
    workingMemory,
    memoryBlocks,
    observationLog,
  );
  console.log('[Prism v2] ContextAssembler initialized.');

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
    ...subprocessTools,
    ...graphragTools,
  ]);

  const toolManager = new ToolManager(toolRegistry);
  console.log(`[Prism v2] Tool registry: ${toolRegistry.getAll().length} tools registered.`);

  // ── 8. Initialize directive registry ──────────────────────────
  const directiveRegistry = new DirectiveRegistry();
  directiveRegistry.registerAll(allDirectivePlugins);
  console.log(`[Prism v2] Directive registry: ${directiveRegistry.getAll().length} plugins registered.`);

  // ── 9. Initialize integration clients ─────────────────────────
  //
  // ClaudeVisionClient is used ONLY for direct image analysis (VisionAgent).
  // All agent queries go through the Claude Agent SDK (subprocess-based, OAuth via Max).
  // No Anthropic API key needed — we read the OAuth token from ~/.claude/.credentials.json.

  // Read OAuth token from Claude Code credentials file
  let oauthToken = process.env.CLAUDE_CODE_OAUTH_TOKEN || process.env.ANTHROPIC_AUTH_TOKEN || '';
  if (!oauthToken) {
    try {
      const credPath = path.join(os.homedir(), '.claude', '.credentials.json');
      if (fs.existsSync(credPath)) {
        const creds = JSON.parse(fs.readFileSync(credPath, 'utf-8'));
        oauthToken = creds.claudeAiOauth?.accessToken || creds.accessToken || '';
        if (oauthToken) {
          console.log('[Prism v2] OAuth token loaded from ~/.claude/.credentials.json');
        }
      }
    } catch (err) {
      console.warn('[Prism v2] Failed to read OAuth credentials:', err);
    }
  }

  const claude = new ClaudeVisionClient({
    authToken: oauthToken || undefined,
  });
  console.log(`[Prism v2] Claude vision client initialized (OAuth: ${oauthToken ? 'yes' : 'NO — vision image analysis will be text-only fallback'}).`);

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

  // ── 9.4. GraphRAG Workbench — optional, needs baseUrl ───────────
  let graphrag: GraphRAGClient | undefined;
  const graphragBaseUrl = config.graphragBaseUrl || process.env.GRAPHRAG_BASE_URL;
  if (graphragBaseUrl) {
    graphrag = new GraphRAGClient({ baseUrl: graphragBaseUrl });
    console.log(`[Prism v2] GraphRAG client initialized (${graphragBaseUrl}).`);

    // Wire tool stubs to real GraphRAGClient
    const gQueryTool = toolRegistry.get('graphrag.query');
    if (gQueryTool) {
      gQueryTool.execute = async (params) => {
        return await graphrag!.query(
          params.message as string,
          (params.method as string | undefined) as any || 'local',
        );
      };
    }

    const gEntitiesTool = toolRegistry.get('graphrag.entities');
    if (gEntitiesTool) {
      gEntitiesTool.execute = async (params) => {
        let entities = await graphrag!.getEntities();
        if (params.type) {
          entities = entities.filter(e =>
            e.type?.toLowerCase() === (params.type as string).toLowerCase(),
          );
        }
        const limit = (params.limit as number) || 100;
        return entities.slice(0, limit);
      };
    }

    const gRelsTool = toolRegistry.get('graphrag.relationships');
    if (gRelsTool) {
      gRelsTool.execute = async (params) => {
        let rels = await graphrag!.getRelationships();
        if (params.entity) {
          const name = (params.entity as string).toLowerCase();
          rels = rels.filter(r =>
            r.source.toLowerCase().includes(name) ||
            r.target.toLowerCase().includes(name),
          );
        }
        const limit = (params.limit as number) || 100;
        return rels.slice(0, limit);
      };
    }

    const gCommunitiesTool = toolRegistry.get('graphrag.communities');
    if (gCommunitiesTool) {
      gCommunitiesTool.execute = async (params) => {
        const communities = await graphrag!.getCommunities();
        const limit = (params.limit as number) || 50;
        return communities.slice(0, limit);
      };
    }

    const gStateTool = toolRegistry.get('graphrag.state');
    if (gStateTool) {
      gStateTool.execute = async () => {
        return await graphrag!.getState();
      };
    }

    const gIngestTool = toolRegistry.get('graphrag.ingest');
    if (gIngestTool) {
      gIngestTool.execute = async (params) => {
        await graphrag!.uploadDocument(params.name as string, params.content as string);
        return { uploaded: true, name: params.name };
      };
    }

    const gReindexTool = toolRegistry.get('graphrag.reindex');
    if (gReindexTool) {
      gReindexTool.execute = async () => {
        await graphrag!.triggerIndex();
        return { triggered: true, message: 'Re-indexing started. Check corpus state for progress.' };
      };
    }
  } else {
    console.log('[Prism v2] GraphRAG: skipped (no baseUrl configured).');
  }

  // ── 9.5. Initialize subprocess manager ─────────────────────────
  const subprocessManager = new SubprocessManager({
    claudeCliPath: resolveClaudeCliPath(),
    safeEnv: buildSafeEnv(),
    observationLog,
    bus,
  });

  // Wire subprocess tool stubs to real SubprocessManager
  const spawnTool = toolRegistry.get('subprocess.spawn');
  if (spawnTool) {
    spawnTool.execute = async (params) => {
      const info = await subprocessManager.spawn({
        repo: params.repo as string,
        task: params.task as string,
        initialPrompt: params.initialPrompt as string | undefined,
      });
      return { id: info.id, repo: info.repo, repoName: info.repoName, status: info.status };
    };
  }
  const sendMsgTool = toolRegistry.get('subprocess.sendMessage');
  if (sendMsgTool) {
    sendMsgTool.execute = async (params) => {
      const sent = subprocessManager.sendMessage(params.id as string, params.text as string);
      return { success: sent };
    };
  }
  const listTool = toolRegistry.get('subprocess.list');
  if (listTool) {
    listTool.execute = async () => {
      return subprocessManager.list().map(s => ({
        id: s.id, repo: s.repoName, task: s.task, status: s.status,
        messages: s.conversationLog.length, lastActivity: s.lastActivity,
      }));
    };
  }
  const getOutputTool = toolRegistry.get('subprocess.getOutput');
  if (getOutputTool) {
    getOutputTool.execute = async (params) => {
      const tail = params.tail as number | undefined;
      return subprocessManager.getConversationLog(params.id as string, tail || 10);
    };
  }
  const killTool = toolRegistry.get('subprocess.kill');
  if (killTool) {
    killTool.execute = async (params) => {
      const killed = subprocessManager.kill(params.id as string);
      return { success: killed };
    };
  }

  console.log('[Prism v2] SubprocessManager initialized.');

  // ── 9.6. Initialize proactive rules engine ────────────────────
  const proactiveEngine = new ProactiveEngine({
    observationLog,
    bus,
    persistentStore,
    getState: (): ProactiveState => {
      // Calendar awareness: check for upcoming events
      const calEvents = workingMemory.getCalendarEvents();
      const now = Date.now();
      let hasCalendarUpcoming = false;
      let minutesToNextMeeting: number | null = null;

      if (calEvents.length > 0) {
        // Find the next upcoming event
        const upcoming = calEvents
          .filter((e: any) => {
            const start = typeof e.start === 'number' ? e.start : new Date(e.start).getTime();
            return start > now;
          })
          .sort((a: any, b: any) => {
            const aStart = typeof a.start === 'number' ? a.start : new Date(a.start).getTime();
            const bStart = typeof b.start === 'number' ? b.start : new Date(b.start).getTime();
            return aStart - bStart;
          });

        if (upcoming.length > 0) {
          const nextStart = typeof upcoming[0].start === 'number'
            ? upcoming[0].start
            : new Date(upcoming[0].start).getTime();
          minutesToNextMeeting = Math.round((nextStart - now) / 60_000);
          hasCalendarUpcoming = minutesToNextMeeting <= 60; // within the hour
        }
      }

      // Agent health: read from supervisor (available in closure scope after step 11)
      let agentHealthSummary: Record<string, string> = {};
      try {
        // supervisor is defined later, but getState is called lazily at runtime
        const healthList = supervisor.getAllHealth();
        for (const h of healthList) {
          agentHealthSummary[h.agentId] = h.status;
        }
      } catch { /* supervisor not ready yet */ }

      // Active window from screen_context memory block
      const screenBlock = memoryBlocks.getBlock('screen_context');
      let activeWindow = '';
      if (screenBlock?.value) {
        try {
          const parsed = typeof screenBlock.value === 'string'
            ? JSON.parse(screenBlock.value)
            : screenBlock.value;
          activeWindow = parsed.activeWindow || parsed.active_window || '';
        } catch {
          // value might be a plain string description
          activeWindow = typeof screenBlock.value === 'string'
            ? screenBlock.value.slice(0, 100)
            : '';
        }
      }

      return {
        isListening: workingMemory.getCache<boolean>('is-listening') ?? false,
        transcriptLength: workingMemory.getTranscript().length,
        sessionDurationMs: now - (workingMemory.getCache<number>('session-start') ?? now),
        assistantMode: workingMemory.getCache<string>('assistant-mode') ?? 'attentive',
        hasCalendarUpcoming,
        minutesToNextMeeting,
        agentHealthSummary,
        activeWindow,
        unreadTaskCount: taskStore.getAll().filter(t => t.status === 'inbox').length,
      };
    },
  });
  console.log('[Prism v2] ProactiveEngine initialized.');

  // ── 10. Create all 6 agents via factory ───────────────────────
  //
  // createAllAgents expects BaseAgentDeps + directiveRegistry.
  // We resolve the Claude CLI path, build safe env, and create a temp CWD
  // for Agent SDK subprocesses.

  // ContextBudget is imported statically at top of file via agents/index

  // Claude Agent SDK runtime config
  const claudeCliPath = resolveClaudeCliPath();
  const safeEnv = buildSafeEnv();
  const agentCwd = getAgentCwd();
  console.log(`[Prism v2] Agent SDK config: CLI=${claudeCliPath}, CWD=${agentCwd}, env keys=${Object.keys(safeEnv).length}`);

  const agentDeps = {
    bus,
    workingMemory,
    observationLog,
    toolManager,
    memoryBlocks,
    contextBudget: new ContextBudget({ maxTokens: 64_000, reserveForResponse: 4_096 }),
    directiveRegistry,
    claudeCliPath,
    safeEnv,
    agentCwd,
    contextAssembler,
  };

  const visionOptions: {
    screenshotService?: ScreenshotService;
    captureIntervalMs?: number;
  } = {
    screenshotService: screenshot as unknown as ScreenshotService,
    captureIntervalMs: config.visionEnabled ? 30_000 : undefined, // 30s default when enabled
  };

  // Always create vision agent with options — main process injects real services after bootstrap
  const agents = createAllAgents(agentDeps, visionOptions, persistentStore);
  console.log('[Prism v2] Agent team created: chat, listener, memory, summary, task, vision.');

  // Wire KnowledgeStore into MemoryAgent (SOUL/memU: consolidation writes to knowledge store)
  agents.memory.setKnowledgeStore(knowledgeStore);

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

  // Start memory agent background cycles (consolidation, insights, hypotheses)
  agents.memory.start();
  console.log('[Prism v2] Memory agent started — first cycle in 90s, then every 10min.');

  // Start proactive engine
  proactiveEngine.start();

  // Start context assembler (ticks every 30s to assemble hierarchical memory context)
  contextAssembler.start();
  console.log('[Prism v2] ContextAssembler started — tick every 30s.');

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

  // ── 13b. Start HTTP API server ──────────────────────────────────
  const apiApp = createServer({
    db: { core: coreDb, memory: memoryDb },
    workingMemory,
    memoryBlocks,
    observationLog,
    bus,
    toolRegistry,
    toolManager,
    directiveRegistry,
    supervisor,
    outputCache,
    sessionStore,
    persistentStore,
    configStore: null,
  });
  startServer(apiApp, 3788);

  // ── 14. Start periodic tasks ──────────────────────────────────

  let graphragExportServiceRef: { stop: () => void } | undefined;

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

  // GraphRAG context warming — every 5 min, enrich memory blocks from knowledge graph
  // Circuit breaker: backs off on consecutive failures, resets on success
  if (graphrag && config.graphragWarmingEnabled) {
    let lastWarmingVersions: Record<string, number> = {};
    let warmingFailures = 0;
    const MAX_WARMING_FAILURES = 3;

    const warmingTimer = setInterval(async () => {
      // Circuit breaker: skip if too many consecutive failures
      if (warmingFailures >= MAX_WARMING_FAILURES) {
        // Reset every 6 cycles (30 min) to allow a retry
        warmingFailures++;
        if (warmingFailures % 6 === 0) {
          warmingFailures = 0;
          console.log('[Prism v2] GraphRAG warming: circuit breaker reset, retrying...');
        } else {
          return;
        }
      }

      try {
        const meetingBlock = memoryBlocks.getBlock('meeting_context');
        const screenBlock = memoryBlocks.getBlock('screen_context');

        const currentVersions: Record<string, number> = {
          meeting: meetingBlock?.version ?? 0,
          screen: screenBlock?.version ?? 0,
        };

        const changed = currentVersions.meeting !== lastWarmingVersions.meeting
          || currentVersions.screen !== lastWarmingVersions.screen;

        if (!changed) return;
        lastWarmingVersions = { ...currentVersions };

        const parts: string[] = [];
        if (meetingBlock?.value) parts.push(`Meeting: ${meetingBlock.value.slice(0, 500)}`);
        if (screenBlock?.value) parts.push(`Screen: ${screenBlock.value.slice(0, 500)}`);
        if (parts.length === 0) return;

        const queryText = `Given this context, what relevant entities, people, projects, and decisions are related?\n\n${parts.join('\n\n')}`;
        const result = await graphrag!.query(queryText, 'local');

        if (result.answer) {
          memoryBlocks.writeBlock('graphrag_context', result.answer.slice(0, 3000), 'chat' as AgentId,
            'Context warming: enriched from meeting/screen context via GraphRAG');
        }

        // Success — reset circuit breaker
        warmingFailures = 0;

        observationLog.log({
          agentId: 'chat',
          type: 'agent-decision',
          summary: `GraphRAG context warming: enriched from ${parts.length} sources`,
          detail: JSON.stringify({ queryLen: queryText.length, answerLen: result.answer?.length ?? 0, highlights: result.highlights?.length ?? 0 }),
          reasoning: 'Periodic warming detected changed meeting/screen context blocks',
        });
      } catch (err) {
        warmingFailures++;
        const msg = err instanceof Error ? err.message : String(err);
        if (warmingFailures >= MAX_WARMING_FAILURES) {
          console.error(`[Prism v2] GraphRAG warming: circuit breaker OPEN after ${warmingFailures} failures. Last error: ${msg}`);
        } else {
          console.error(`[Prism v2] GraphRAG context warming failed (${warmingFailures}/${MAX_WARMING_FAILURES}):`, msg);
        }
      }
    }, 5 * 60_000);
    timers.push(warmingTimer);
    console.log('[Prism v2] GraphRAG context warming: active (5 min interval, circuit breaker enabled).');
  }

  // GraphRAG document export — periodic batch export of Prism knowledge to corpus
  if (graphrag) {
    const { GraphRAGExportService } = await import('./integrations/graphrag-export');
    const exportService = new GraphRAGExportService({
      client: graphrag,
      memoryBlocks,
      observationLog,
      workingMemory,
      exportIntervalMs: config.graphragExportIntervalMs ?? 30 * 60_000,
      autoReindexOnExport: true,
    });
    exportService.start();
    graphragExportServiceRef = exportService;
    console.log('[Prism v2] GraphRAG export service: active.');
  }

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
        graphrag: !!graphrag,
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
    taskStore,
    emailTemplateStore,
    proactiveEngine,
    interventionStore,
    approvalStore,
    knowledgeStore,
    contextAssembler,
    claude,
    deepgram,
    notion,
    jira,
    msGraph,
    screenshot,
    graphrag,
    subprocessManager,
    mcpServer,
    _graphragExportService: graphragExportServiceRef,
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

  // 1.5. Shutdown all subprocesses
  try {
    await services.subprocessManager.shutdownAll();
    console.log('[Prism v2] Subprocesses shut down.');
  } catch (err) {
    console.error('[Prism v2] Subprocess shutdown failed:', err);
  }

  // 1.6. Stop proactive engine
  try {
    services.proactiveEngine.stop();
    console.log('[Prism v2] Proactive engine stopped.');
  } catch (err) {
    console.error('[Prism v2] Proactive engine stop failed:', err);
  }

  // 1.65. Stop context assembler
  try {
    services.contextAssembler.stop();
    console.log('[Prism v2] ContextAssembler stopped.');
  } catch (err) {
    console.error('[Prism v2] ContextAssembler stop failed:', err);
  }

  // 1.7. Stop GraphRAG export service
  if (services._graphragExportService) {
    try {
      services._graphragExportService.stop();
      console.log('[Prism v2] GraphRAG export service stopped.');
    } catch (err) {
      console.error('[Prism v2] GraphRAG export service stop failed:', err);
    }
  }

  // 1.8. Stop memory agent background cycles
  try {
    services.agents.memory.stop();
    console.log('[Prism v2] Memory agent stopped.');
  } catch (err) {
    console.error('[Prism v2] Memory agent stop failed:', err);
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
