/**
 * IPC Bridge — maps window.prism.* renderer API calls to core services.
 *
 * Two responsibilities:
 *   1. Register ipcMain.handle/on handlers that the renderer invokes
 *   2. Forward core events (bus messages, observations, blocks, transcripts)
 *      to all renderer windows via webContents.send()
 *
 * NO business logic here — every handler delegates to the appropriate
 * core service from the CoreServices bag.
 */

import { ipcMain, Notification } from 'electron';
import type { CoreServices } from '../core/bootstrap';
import type { PrismSettings } from '../shared/types';
import type { AgentId, ObservationType } from '../shared/agent-types';
import type { BusMessage } from '../shared/message-types';
import type { StreamEvent } from '../core/agents/index';
import {
  getAllWindows,
  getMainWindow,
  getWidgetWindow,
  setWidgetExpanded,
  setWidgetVisible,
  setWidgetToastVisible,
  setBarVisible,
  createMainWindow,
} from './windows';

// ── Broadcast Helper ───────────────────────────────────────────────

function broadcast(channel: string, data: unknown): void {
  for (const win of getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(channel, data);
    }
  }
}

// ── Event Subscriptions (teardown handles) ─────────────────────────

const teardownFns: Array<() => void> = [];

function onTeardown(fn: () => void): void {
  teardownFns.push(fn);
}

// ── Initialize ─────────────────────────────────────────────────────

/**
 * Wire up all IPC handlers and event forwarding.
 * Called once after bootstrapCore() returns and windows are created.
 *
 * @param services - The CoreServices bag from bootstrap
 * @param configStore - Functions to get/set persisted PrismSettings
 */
export function initIpcBridge(
  services: CoreServices,
  configStore: {
    getAll: () => PrismSettings;
    set: (settings: Partial<PrismSettings>) => void;
  },
): void {
  const {
    bus,
    memoryBlocks,
    observationLog,
    supervisor,
    agents,
    directiveRegistry,
    toolRegistry,
    sessionStore,
    persistentStore,
    taskStore,
    emailTemplateStore,
  } = services;

  // ────────────────────────────────────────────────────────────────
  // 1. CHAT (with SQLite persistence + cross-window sync)
  // ────────────────────────────────────────────────────────────────

  // Session ID for this app launch — used to key chat history in SQLite
  const chatSessionId = `session-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  /** Persist a message and broadcast to all windows for cross-window sync */
  function persistAndBroadcast(msg: {
    id: string; role: string; content: string; timestamp: number;
    thinking?: string; source?: string; images?: unknown[]; files?: unknown[];
    metadata?: Record<string, unknown>;
  }): void {
    try {
      sessionStore.saveChatHistory(chatSessionId, [msg as any]);
    } catch (err) {
      console.error('[ipc-bridge] Failed to persist chat message:', err);
    }
    broadcast('chat:message-added', msg);
  }

  // ── API Token (for renderer views that call the HTTP API directly) ──
  ipcMain.handle('api:getToken', () => {
    const { getApiToken } = require('../core/api/server');
    return getApiToken();
  });

  ipcMain.handle('chat:send', async (_event, payload: { text: string; images?: unknown[]; files?: unknown[] }) => {
    try {
      const result = await agents.chat.handleMessage(payload.text, payload as any);
      return { success: true, response: result };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  });

  // Streaming chat — persists user + assistant messages, broadcasts for sync
  ipcMain.handle('chat:stream', async (_event, payload: { text: string; images?: unknown[]; files?: unknown[] }) => {
    // Persist the user message immediately (including any image/file attachments)
    const userMsg = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'user' as const,
      content: payload.text,
      timestamp: Date.now(),
      source: 'chat',
      images: payload.images,
      files: payload.files,
    };
    persistAndBroadcast(userMsg);

    try {
      let fullText = '';
      let thinkingText = '';
      for await (const event of agents.chat.streamChat(payload.text, payload as any)) {
        switch (event.type) {
          case 'text-delta':
            fullText += event.data;
            broadcast('chat:stream-delta', { type: 'text-delta', data: event.data, agentId: event.agentId });
            break;
          case 'thinking-delta':
            thinkingText += event.data;
            broadcast('chat:stream-delta', { type: 'thinking-delta', data: event.data, agentId: event.agentId });
            break;
          case 'tool-use-start':
            broadcast('chat:stream-delta', { type: 'tool-use-start', data: event.data, toolName: event.toolName, agentId: event.agentId });
            break;
          case 'tool-use-end':
            broadcast('chat:stream-delta', { type: 'tool-use-end', data: '', agentId: event.agentId });
            break;
          case 'error':
            broadcast('chat:error', event.data);
            break;
          case 'complete':
            broadcast('chat:stream-delta', { type: 'complete', data: '', agentId: event.agentId });
            break;
        }
      }

      // Persist the assistant response
      if (fullText.trim()) {
        const assistantMsg = {
          id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'assistant' as const,
          content: fullText,
          timestamp: Date.now(),
          thinking: thinkingText || undefined,
          source: 'chat',
        };
        persistAndBroadcast(assistantMsg);
      }

      return { success: true, response: fullText };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      broadcast('chat:error', msg);
      return { success: false, error: msg };
    }
  });

  // Load chat history for cross-window sync
  ipcMain.handle('chat:getHistory', () => {
    try {
      return sessionStore.getChatHistory(chatSessionId);
    } catch (err) {
      console.error('[ipc-bridge] Failed to load chat history:', err);
      return [];
    }
  });

  // ────────────────────────────────────────────────────────────────
  // 1b. LISTENER (Transcript Analysis)
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle('listener:analyze', async (_event, text: string) => {
    try {
      const result = await agents.listener.analyze(text);
      // The listener agent internally posts an AnalystReport to the bus,
      // which gets forwarded as 'analyst:suggestion' via bus subscription below.
      return { success: true, response: result };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  });

  // ────────────────────────────────────────────────────────────────
  // 1c. DIGEST (Summary Agent)
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle('digest:generate', async (_event, payload: { transcript: string; conversation?: string }) => {
    try {
      // If the renderer passed transcript/conversation text, write it into the
      // transcript_summary block so the summary agent can access it during digest
      // generation. This ensures user-provided context is not silently dropped.
      if (payload?.transcript) {
        // Write as 'listener' (the block owner) since the IPC bridge acts on behalf of the user
        const existing = memoryBlocks.readBlock('transcript_summary', 'listener');
        const combined = existing
          ? `${existing}\n\n--- Renderer-supplied transcript ---\n${payload.transcript}`
          : payload.transcript;
        memoryBlocks.writeBlock('transcript_summary', combined, 'listener', 'IPC digest:generate — renderer-supplied transcript');
      }
      if (payload?.conversation) {
        // Write as 'chat' (the block owner) since the IPC bridge acts on behalf of the user
        const existing = memoryBlocks.readBlock('chat_context', 'chat');
        const combined = existing
          ? `${existing}\n\n--- Renderer-supplied conversation ---\n${payload.conversation}`
          : payload.conversation;
        memoryBlocks.writeBlock('chat_context', combined, 'chat', 'IPC digest:generate — renderer-supplied conversation');
      }

      // Use the full digest pipeline: reads 5 blocks, parses structured output,
      // writes digest block, posts DigestReport to bus → forwarded as 'digest:complete'
      const result = await agents.summary.generateDigest();
      return { success: true, response: result };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      broadcast('digest:complete', { error: msg });
      return { success: false, error: msg };
    }
  });

  // ────────────────────────────────────────────────────────────────
  // 2. SETTINGS
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle('settings:get', () => {
    return configStore.getAll();
  });

  ipcMain.handle('settings:set', (_event, settings: Partial<PrismSettings>) => {
    configStore.set(settings);
    return { success: true };
  });

  // ── Claude Max OAuth status ──
  ipcMain.handle('auth:status', async () => {
    try {
      const credPath = require('path').join(
        process.env.USERPROFILE || process.env.HOME || '',
        '.claude', '.credentials.json',
      );
      const fs = require('fs');
      if (!fs.existsSync(credPath)) {
        return { status: 'missing', message: 'No credentials file found' };
      }
      const raw = JSON.parse(fs.readFileSync(credPath, 'utf-8'));
      // The credentials file stores OAuth tokens with expiry
      const token = raw?.claudeAiOauth?.accessToken || raw?.oauth?.access_token || raw?.accessToken;
      const expiresAt = raw?.claudeAiOauth?.expiresAt || raw?.oauth?.expires_at || raw?.expiresAt;
      if (!token) {
        return { status: 'missing', message: 'No OAuth token in credentials file' };
      }
      if (expiresAt && Date.now() > expiresAt) {
        return { status: 'expired', message: `Token expired ${new Date(expiresAt).toLocaleDateString()}`, expiresAt };
      }
      return {
        status: 'active',
        message: 'Claude Max (OAuth)',
        expiresAt: expiresAt || null,
        subscription: 'max subscription',
      };
    } catch (err: unknown) {
      return { status: 'error', message: err instanceof Error ? err.message : 'Unknown error' };
    }
  });

  ipcMain.handle('auth:reauth', async () => {
    try {
      // Trigger claude login to refresh OAuth token (async to avoid blocking main process)
      const { execFile } = require('child_process');
      const { promisify } = require('util');
      const execFileAsync = promisify(execFile);
      await execFileAsync('claude', ['auth', 'login'], { timeout: 30_000, windowsHide: true });
      return { success: true };
    } catch (err: unknown) {
      return { success: false, error: err instanceof Error ? err.message : 'Auth failed' };
    }
  });

  // ────────────────────────────────────────────────────────────────
  // 3. MEMORY BLOCKS
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle('blocks:getAll', () => {
    return memoryBlocks.getAllBlocks();
  });

  ipcMain.handle('blocks:get', (_event, label: string) => {
    return memoryBlocks.getBlock(label);
  });

  ipcMain.handle('blocks:getHistory', (_event, label: string, limit?: number) => {
    return memoryBlocks.getBlockHistory(label, limit);
  });

  // ────────────────────────────────────────────────────────────────
  // 4. AGENT HEALTH & SUPERVISOR
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle('agents:health', () => {
    return supervisor.getAllHealth();
  });

  ipcMain.handle('agents:healthSingle', (_event, agentId: AgentId) => {
    return supervisor.getHealth(agentId);
  });

  ipcMain.handle('agents:restart', async (_event, agentId: AgentId) => {
    try {
      supervisor.restartAgent(agentId);
      return { success: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  });

  // ────────────────────────────────────────────────────────────────
  // 5. OBSERVATIONS (anti-black-box)
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle(
    'observations:recent',
    (_event, opts?: { limit?: number; agentId?: AgentId; type?: ObservationType }) => {
      return observationLog.getRecent(opts?.limit ?? 100, opts?.agentId, opts?.type);
    },
  );

  ipcMain.handle('observations:search', (_event, query: string, limit?: number) => {
    return observationLog.search(query, limit);
  });

  // ────────────────────────────────────────────────────────────────
  // 6. DIRECTIVES
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle('directives:list', () => {
    return directiveRegistry.getAll().map((d) => ({
      name: d.name,
      description: d.description,
      pattern: d.pattern?.toString(),
    }));
  });

  // ────────────────────────────────────────────────────────────────
  // 7. TOOLS
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle('tools:list', () => {
    return toolRegistry.getAll().map((t) => ({
      name: t.name,
      description: t.description,
      category: t.category,
    }));
  });

  // ────────────────────────────────────────────────────────────────
  // 8. SESSIONS
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle('sessions:list', (_event, limit?: number) => {
    return sessionStore.list(limit);
  });

  ipcMain.handle('sessions:get', (_event, sessionId: string) => {
    return sessionStore.get(sessionId);
  });

  // ────────────────────────────────────────────────────────────────
  // 9. VISION
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle('vision:toggle', (_event, enabled: boolean) => {
    if (enabled) {
      agents.vision.start();
    } else {
      agents.vision.stop();
    }
    return { success: true, enabled };
  });

  ipcMain.handle('vision:status', () => {
    return {
      capturing: agents.vision.isRunning,
      lastCapture: agents.vision.previousCapture ?? null,
    };
  });

  ipcMain.handle('vision:captureNow', async () => {
    try {
      const capture = await agents.vision.captureAndAnalyze();
      return { success: true, capture };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  });

  // ────────────────────────────────────────────────────────────────
  // 10. WINDOW MANAGEMENT
  // ────────────────────────────────────────────────────────────────

  ipcMain.on('window:minimize', () => {
    const win = getMainWindow();
    win?.minimize();
  });

  ipcMain.on('window:close', () => {
    const win = getMainWindow();
    win?.close();
  });

  ipcMain.on('window:maximize', () => {
    const win = getMainWindow();
    if (win?.isMaximized()) {
      win.unmaximize();
    } else {
      win?.maximize();
    }
  });

  ipcMain.on('window:widget-expand', (_event, expanded: boolean) => {
    setWidgetExpanded(expanded);
  });

  ipcMain.on('window:widget-visible', (_event, visible: boolean) => {
    setWidgetVisible(visible);
  });

  ipcMain.on('window:widget-toast', (_event, visible: boolean) => {
    setWidgetToastVisible(visible);
  });

  ipcMain.on('window:bar-visible', (_event, visible: boolean) => {
    setBarVisible(visible);
  });

  ipcMain.on('window:open-dashboard', () => {
    createMainWindow();
  });

  ipcMain.handle('window:setMode', (_event, mode: 'main' | 'widget' | 'bar') => {
    switch (mode) {
      case 'main':
        createMainWindow();
        setWidgetVisible(false);
        setBarVisible(false);
        break;
      case 'widget':
        setWidgetVisible(true);
        getMainWindow()?.hide();
        setBarVisible(false);
        break;
      case 'bar':
        setBarVisible(true);
        getMainWindow()?.hide();
        setWidgetVisible(false);
        break;
    }
    return { success: true, mode };
  });

  // ────────────────────────────────────────────────────────────────
  // 11. CORTEX (Strategic Intelligence — memory agent)
  // ────────────────────────────────────────────────────────────────

  // The memory agent provides cortex-like intelligence. These handlers
  // query the observation log and persistent store for insights/hypotheses,
  // and the memory agent can be triggered for strategic analysis.

  ipcMain.handle('cortex:getInsights', (_event, limit?: number) => {
    try {
      const records = persistentStore.getByCategory('cortex-insight', limit ?? 50);
      return records.map(r => { try { return JSON.parse(r.value); } catch { return null; } }).filter(Boolean);
    } catch {
      return [];
    }
  });

  ipcMain.handle('cortex:getHypotheses', () => {
    try {
      const records = persistentStore.getByCategory('cortex-hypothesis', 50);
      return records.map(r => { try { return JSON.parse(r.value); } catch { return null; } }).filter(Boolean);
    } catch {
      return [];
    }
  });

  ipcMain.handle('cortex:getStats', () => {
    try {
      const insights = persistentStore.getByCategory('cortex-insight', 1000);
      const hypotheses = persistentStore.getByCategory('cortex-hypothesis', 100);
      const runsRecord = persistentStore.get('cortex', 'analysis-runs');
      const lastRunRecord = persistentStore.get('cortex', 'last-run');
      return {
        total_insights: insights?.length ?? 0,
        total_hypotheses: hypotheses?.length ?? 0,
        total_analysis_runs: runsRecord ? Number(runsRecord.value) : 0,
        last_run: lastRunRecord ? Number(lastRunRecord.value) : null,
      };
    } catch {
      return { total_insights: 0, total_hypotheses: 0, total_analysis_runs: 0, last_run: null };
    }
  });

  ipcMain.handle('cortex:getInsight', (_event, id: string) => {
    try {
      return persistentStore.get('cortex-insight', id);
    } catch {
      return null;
    }
  });

  ipcMain.handle('cortex:trigger', async () => {
    try {
      // Run the full memory consolidation cycle: staleness check, reads 7 blocks,
      // writes 8 blocks, tracks hypotheses, persists insights, posts CortexReport to bus
      await agents.memory.runCycle(true);
      return { success: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  });

  // ────────────────────────────────────────────────────────────────
  // 11a. KNOWLEDGE HIERARCHY
  // ────────────────────────────────────────────────────────────────

  const knowledgeStore = (services as any).knowledgeStore;
  const contextAssembler = (services as any).contextAssembler;

  ipcMain.handle('knowledge:items', (_event, opts?: { type?: string; limit?: number; minImportance?: number }) => {
    if (!knowledgeStore) return { items: [], total: 0 };
    const limit = opts?.limit ?? 50;
    if (opts?.type) return { items: knowledgeStore.listByType(opts.type, limit), total: 0 };
    if (opts?.minImportance) return { items: knowledgeStore.listByImportance(opts.minImportance, limit), total: 0 };
    return { items: knowledgeStore.listItems(limit), total: 0 };
  });

  ipcMain.handle('knowledge:search', (_event, query: string, limit = 20) => {
    if (!knowledgeStore) return { items: [] };
    return { items: knowledgeStore.searchItems(query, limit) };
  });

  ipcMain.handle('knowledge:categories', (_event, opts?: { limit?: number }) => {
    if (!knowledgeStore) return { categories: [] };
    return { categories: knowledgeStore.listCategories(opts?.limit ?? 50) };
  });

  ipcMain.handle('knowledge:stats', () => {
    if (!knowledgeStore) return { items: { totalItems: 0, byType: {}, avgConfidence: 0, avgImportance: 0 }, categoryCount: 0, soulCount: 0 };
    return {
      items: knowledgeStore.getStats(),
      categoryCount: knowledgeStore.listCategories(200).length,
      soulCount: persistentStore.getByCategory('soul', 10).length,
    };
  });

  ipcMain.handle('knowledge:packets', () => {
    if (!contextAssembler) return { packets: [] };
    const packets: any[] = [];
    for (const [agentId, packet] of contextAssembler.getAllPackets()) {
      packets.push({
        agentId,
        totalTokens: packet.totalTokens,
        itemCount: packet.recentItems.length,
        categoryCount: packet.relevantCategories.length,
        hasSoul: !!packet.soul,
        assembledAt: packet.assembledAt,
        reason: packet.reason,
      });
    }
    return { packets };
  });

  ipcMain.handle('knowledge:soul', (_event, agentId: string) => {
    const record = persistentStore.get('soul', agentId);
    return record ? JSON.parse(record.value) : null;
  });

  // ────────────────────────────────────────────────────────────────
  // 11b. BUS MESSAGES
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle('bus:recent', (_event, count?: number) => {
    return bus.getRecentMessages(count ?? 50);
  });

  // ────────────────────────────────────────────────────────────────
  // 12. TASKS (Living Task Board)
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle('tasks:getAll', () => {
    return taskStore.getAll();
  });

  ipcMain.handle('tasks:update', (_event, taskId: string, patch: Record<string, unknown>) => {
    const updated = taskStore.update(taskId, patch as any);
    return updated;
  });

  ipcMain.handle('tasks:dismiss', (_event, taskId: string) => {
    return taskStore.dismiss(taskId);
  });

  ipcMain.handle('tasks:createManual', (_event, input: { title: string; detail: string; priority: string }) => {
    return taskStore.createManual(input as any);
  });

  ipcMain.handle('tasks:triggerExtraction', async () => {
    try {
      const tasks = await agents.task.triggerManual();
      if (tasks.length > 0) {
        taskStore.addTasks(tasks);
      }
      return { success: true, count: tasks.length };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  });

  ipcMain.handle('tasks:pushToJira', async (_event, taskId: string) => {
    // Push task to Jira via the chat agent's directive system
    const task = taskStore.get(taskId);
    if (!task) return null;
    try {
      const result = await agents.chat.handleMessage(
        `JIRA CREATE: ${task.title}\n\nDescription: ${task.detail}\nPriority: ${task.priority}`
      );
      // If Jira key is returned, persist it via TaskStore.update so it survives restart
      const jiraKeyMatch = typeof result === 'string' ? result.match(/[A-Z]+-\d+/) : null;
      if (jiraKeyMatch) {
        const updated = taskStore.update(taskId, { jiraKey: jiraKeyMatch[0] });
        return updated ?? task;
      }
      return task;
    } catch (err) {
      console.error('[ipc-bridge] Jira push failed:', err);
      return task;
    }
  });

  ipcMain.handle('tasks:syncJira', async () => {
    if (!services.jira) return { success: false, error: 'Jira not configured', synced: 0 };
    try {
      const tasks = taskStore.getAll().filter(t => t.jiraKey);
      let synced = 0;
      for (const task of tasks) {
        try {
          const issue = await services.jira.getIssue(task.jiraKey!);
          const jiraStatus = issue.status?.toLowerCase() ?? undefined;
          if (jiraStatus && jiraStatus !== task.jiraStatus) {
            taskStore.update(task.id, { jiraStatus });
            synced++;
          }
        } catch {
          // Skip individual failures (deleted issue, network blip, etc.)
        }
      }
      return { success: true, synced };
    } catch (err) {
      console.error('[ipc-bridge] tasks:syncJira failed:', err);
      return { success: false, error: String(err), synced: 0 };
    }
  });

  // Forward TaskStore events to renderer in real-time
  taskStore.on('new', (task: unknown) => {
    broadcast('tasks:new', task);
  });
  taskStore.on('updated', (task: unknown) => {
    broadcast('tasks:updated', task);
  });
  taskStore.on('removed', (taskId: string) => {
    broadcast('tasks:removed', taskId);
  });

  // ────────────────────────────────────────────────────────────────
  // 13. SUBPROCESS ORCHESTRATION
  // ────────────────────────────────────────────────────────────────

  const { subprocessManager } = services;

  ipcMain.handle('subprocess:spawn', async (_event, options: { repo: string; task: string; initialPrompt?: string }) => {
    try {
      const info = await subprocessManager.spawn(options);
      return { success: true, subprocess: info };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  });

  ipcMain.handle('subprocess:list', () => {
    return subprocessManager.list();
  });

  ipcMain.handle('subprocess:get', (_event, id: string) => {
    return subprocessManager.get(id);
  });

  ipcMain.handle('subprocess:sendMessage', async (_event, id: string, text: string) => {
    const sent = subprocessManager.sendMessage(id, text);
    return { success: sent };
  });

  ipcMain.handle('subprocess:kill', (_event, id: string) => {
    const killed = subprocessManager.kill(id);
    return { success: killed };
  });

  // Forward subprocess events to renderer
  subprocessManager.on('subprocess:spawned', (info: unknown) => {
    broadcast('subprocess:spawned', info);
  });
  subprocessManager.on('subprocess:output', (data: unknown) => {
    broadcast('subprocess:output', data);
  });
  subprocessManager.on('subprocess:status-changed', (data: unknown) => {
    broadcast('subprocess:status-changed', data);
  });
  subprocessManager.on('subprocess:exited', (data: unknown) => {
    broadcast('subprocess:exited', data);
  });

  // ────────────────────────────────────────────────────────────────
  // 14. EMAIL TEMPLATES
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle('emailTemplates:getAll', () => {
    return emailTemplateStore.getAll();
  });

  ipcMain.handle('emailTemplates:get', (_event, id: string) => {
    return emailTemplateStore.get(id) ?? null;
  });

  ipcMain.handle('emailTemplates:create', (_event, input: { name: string; subject: string; htmlBody: string }) => {
    return emailTemplateStore.create(input);
  });

  ipcMain.handle('emailTemplates:update', (_event, id: string, patch: { name?: string; subject?: string; htmlBody?: string }) => {
    return emailTemplateStore.update(id, patch);
  });

  ipcMain.handle('emailTemplates:delete', (_event, id: string) => {
    return emailTemplateStore.delete(id);
  });

  ipcMain.handle('emailTemplates:render', (_event, id: string, vars: Record<string, string>) => {
    return emailTemplateStore.render(id, vars);
  });

  // Forward email template events to renderer
  emailTemplateStore.on('created', (template: unknown) => {
    broadcast('emailTemplates:created', template);
  });
  emailTemplateStore.on('updated', (template: unknown) => {
    broadcast('emailTemplates:updated', template);
  });
  emailTemplateStore.on('deleted', (id: string) => {
    broadcast('emailTemplates:deleted', id);
  });

  // ────────────────────────────────────────────────────────────────
  // 15. PROACTIVE RULES ENGINE
  // ────────────────────────────────────────────────────────────────

  const { proactiveEngine } = services;

  ipcMain.handle('proactive:getRules', () => {
    return proactiveEngine.getAll();
  });

  ipcMain.handle('proactive:getRule', (_event, id: string) => {
    return proactiveEngine.get(id) ?? null;
  });

  ipcMain.handle('proactive:createRule', (_event, input: {
    name: string;
    description: string;
    condition: { type: string; params: Record<string, unknown> };
    action: { type: string; params: Record<string, unknown> };
    priority?: number;
    cooldownMs?: number;
  }) => {
    return proactiveEngine.createRule(input as any);
  });

  ipcMain.handle('proactive:toggleRule', (_event, id: string) => {
    return proactiveEngine.toggleRule(id);
  });

  ipcMain.handle('proactive:deleteRule', (_event, id: string) => {
    return proactiveEngine.deleteRule(id);
  });

  ipcMain.handle('proactive:getEventLog', () => {
    return proactiveEngine.getEventLog();
  });

  // Forward proactive events to renderer
  proactiveEngine.on('event', (event: unknown) => {
    broadcast('proactive:event', event);
  });
  proactiveEngine.on('rule-created', (rule: unknown) => {
    broadcast('proactive:rule-created', rule);
  });
  proactiveEngine.on('rule-toggled', (rule: unknown) => {
    broadcast('proactive:rule-toggled', rule);
  });
  proactiveEngine.on('rule-deleted', (id: string) => {
    broadcast('proactive:rule-deleted', id);
  });

  // Forward proactive notifications to native Notification API + inject into chat
  proactiveEngine.on('notify', (opts: { title: string; body: string; silent?: boolean }) => {
    if (Notification.isSupported()) {
      new Notification({ title: opts.title, body: opts.body, silent: opts.silent ?? false }).show();
    }
    // Also inject into chat so the user sees it in the UI
    const now = Date.now();
    persistAndBroadcast({
      id: `proactive-${now}-${Math.random().toString(36).slice(2, 6)}`,
      role: 'system',
      content: `🔔 **${opts.title}** — ${opts.body}`,
      timestamp: now,
      source: 'proactive:notification',
    });
  });

  // ────────────────────────────────────────────────────────────────
  // 16. INTERVENTION LEDGER
  // ────────────────────────────────────────────────────────────────

  const { interventionStore, approvalStore } = services;

  ipcMain.handle('interventions:getAll', (_event, limit?: number, offset?: number) => {
    return interventionStore.getAll(limit, offset);
  });

  ipcMain.handle('interventions:getStats', () => {
    return interventionStore.getStats();
  });

  ipcMain.handle('interventions:resolve', (_event, id: string, decision: string, modification?: string) => {
    return interventionStore.resolve(id, decision as any, modification);
  });

  interventionStore.on('new', (entry: unknown) => {
    broadcast('interventions:new', entry);
  });
  interventionStore.on('updated', (entry: unknown) => {
    broadcast('interventions:updated', entry);
  });

  // ────────────────────────────────────────────────────────────────
  // 17. APPROVALS QUEUE
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle('approvals:getAll', (_event, filter?: string) => {
    return approvalStore.getAll(filter as any);
  });

  ipcMain.handle('approvals:getPending', () => {
    return approvalStore.getPending();
  });

  ipcMain.handle('approvals:getStats', () => {
    return approvalStore.getStats();
  });

  ipcMain.handle('approvals:resolve', (_event, id: string, status: string) => {
    return approvalStore.resolve(id, status as 'approved' | 'rejected');
  });

  approvalStore.on('new', (item: unknown) => {
    broadcast('approvals:new', item);
  });
  approvalStore.on('updated', (item: unknown) => {
    broadcast('approvals:updated', item);
  });

  // ────────────────────────────────────────────────────────────────
  // 19. CALENDAR (Outlook via MS Graph)
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle('calendar:getEvents', async (_event, startDate: string, endDate: string) => {
    if (!services.msGraph) return [];
    try {
      return await services.msGraph.getEvents({ startDate, endDate });
    } catch (err) {
      console.error('[ipc-bridge] calendar:getEvents failed:', err);
      return [];
    }
  });

  ipcMain.handle('calendar:getUpcoming', async (_event, count?: number) => {
    if (!services.msGraph) return [];
    try {
      const now = new Date();
      const endDate = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const events = await services.msGraph.getEvents({
        startDate: now.toISOString(),
        endDate,
        top: count || 5,
      });
      return events;
    } catch (err) {
      console.error('[ipc-bridge] calendar:getUpcoming failed:', err);
      return [];
    }
  });

  ipcMain.handle('calendar:respond', async (_event, eventId: string, response: string) => {
    if (!services.msGraph) return { success: false, error: 'MS Graph not configured' };
    try {
      await services.msGraph.respondToEvent(eventId, response as 'accept' | 'tentative' | 'decline');
      return { success: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  });

  ipcMain.handle('calendar:create', async (_event, event: any) => {
    if (!services.msGraph) return { success: false, error: 'MS Graph not configured' };
    try {
      const created = await services.msGraph.createEvent(event);
      return { success: true, event: created };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  });

  // ────────────────────────────────────────────────────────────────
  // 20. JIRA
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle('jira:search', async (_event, jql: string, maxResults?: number) => {
    if (!services.jira) return [];
    try {
      return await services.jira.searchIssues(jql, maxResults);
    } catch (err) {
      console.error('[ipc-bridge] jira:search failed:', err);
      return [];
    }
  });

  ipcMain.handle('jira:get', async (_event, key: string) => {
    if (!services.jira) return null;
    try {
      return await services.jira.getIssue(key);
    } catch (err) {
      console.error('[ipc-bridge] jira:get failed:', err);
      return null;
    }
  });

  ipcMain.handle('jira:create', async (_event, fields: any) => {
    if (!services.jira) return { success: false, error: 'Jira not configured' };
    try {
      const issue = await services.jira.createIssue(fields);
      return { success: true, issue };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  });

  ipcMain.handle('jira:update', async (_event, key: string, fields: Record<string, unknown>) => {
    if (!services.jira) return { success: false, error: 'Jira not configured' };
    try {
      await services.jira.updateIssue(key, fields);
      return { success: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  });

  ipcMain.handle('jira:transition', async (_event, key: string, transitionId: string) => {
    if (!services.jira) return { success: false, error: 'Jira not configured' };
    try {
      await services.jira.transitionIssue(key, transitionId);
      return { success: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  });

  ipcMain.handle('jira:getTransitions', async (_event, key: string) => {
    if (!services.jira) return [];
    try {
      return await services.jira.getTransitions(key);
    } catch (err) {
      console.error('[ipc-bridge] jira:getTransitions failed:', err);
      return [];
    }
  });

  ipcMain.handle('jira:getProjects', async () => {
    if (!services.jira) return [];
    try {
      return await services.jira.getProjects();
    } catch (err) {
      console.error('[ipc-bridge] jira:getProjects failed:', err);
      return [];
    }
  });

  ipcMain.handle('jira:getProjectStatuses', async (_event, projectKey: string) => {
    if (!services.jira) return [];
    try {
      return await services.jira.getProjectStatuses(projectKey);
    } catch (err) {
      console.error('[ipc-bridge] jira:getProjectStatuses failed:', err);
      return [];
    }
  });

  ipcMain.handle('jira:addComment', async (_event, key: string, body: string) => {
    if (!services.jira) return { success: false, error: 'Jira not configured' };
    try {
      const comment = await services.jira.addComment(key, body);
      return { success: true, comment };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  });

  // ────────────────────────────────────────────────────────────────
  // 21. WORKFLOWS
  // ────────────────────────────────────────────────────────────────
  // TODO: Workflows are currently stub tools in src/core/tools/builtin/workflow.ts.
  // These handlers return empty data until a WorkflowEngine/WorkflowStore is implemented.

  ipcMain.handle('workflows:list', () => {
    // TODO: wire to WorkflowStore when implemented
    return [];
  });

  ipcMain.handle('workflows:get', (_event, _id: string) => {
    // TODO: wire to WorkflowStore when implemented
    return null;
  });

  ipcMain.handle('workflows:create', (_event, _workflow: unknown) => {
    // TODO: wire to WorkflowStore when implemented
    return { success: false, error: 'Workflow engine not yet implemented' };
  });

  ipcMain.handle('workflows:update', (_event, _id: string, _patch: Record<string, unknown>) => {
    // TODO: wire to WorkflowStore when implemented
    return { success: false, error: 'Workflow engine not yet implemented' };
  });

  ipcMain.handle('workflows:delete', (_event, _id: string) => {
    // TODO: wire to WorkflowStore when implemented
    return false;
  });

  ipcMain.handle('workflows:trigger', (_event, _id: string) => {
    // TODO: wire to WorkflowStore when implemented
    return { success: false, error: 'Workflow engine not yet implemented' };
  });

  ipcMain.handle('workflows:executions', (_event, _workflowId: string, _limit?: number) => {
    // TODO: wire to WorkflowStore when implemented
    return [];
  });

  // ────────────────────────────────────────────────────────────────
  // 22. MEETING (lifecycle control)
  // ────────────────────────────────────────────────────────────────
  // Meeting state is tracked here in ipc-bridge. The useMeeting hook already
  // receives phase changes via agent bus messages. These handlers provide
  // explicit start/end/status control.

  let meetingState: { phase: string; startedAt: number | null } = {
    phase: 'inactive',
    startedAt: null,
  };

  ipcMain.handle('meeting:start', (_event, info?: unknown) => {
    meetingState = { phase: 'active', startedAt: Date.now() };
    broadcast('meeting:phase-change', meetingState);

    // Publish to the agent bus so listener/memory agents can react
    bus.broadcast('chat', 'session-event', {
      type: 'meeting:phase-change',
      phase: 'active',
      info,
    });

    return { success: true, ...meetingState };
  });

  ipcMain.handle('meeting:end', () => {
    meetingState = { phase: 'debrief', startedAt: meetingState.startedAt };
    broadcast('meeting:phase-change', meetingState);

    bus.broadcast('chat', 'session-event', {
      type: 'meeting:phase-change',
      phase: 'debrief',
    });

    return { success: true, ...meetingState };
  });

  ipcMain.handle('meeting:status', () => {
    return meetingState;
  });

  // ────────────────────────────────────────────────────────────────
  // 23. ELEVENLABS VOICE AGENT
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle('elevenlabs:signed-url', async () => {
    const settings = configStore.getAll();
    const apiKey = settings.elevenLabsApiKey;
    const agentId = settings.elevenLabsAgentId;

    if (!apiKey) throw new Error('ElevenLabs API key not configured. Add it in Settings.');
    if (!agentId) throw new Error('ElevenLabs Agent ID not configured. Add it in Settings.');

    const response = await fetch(
      `https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(agentId)}`,
      { headers: { 'xi-api-key': apiKey } },
    );

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`ElevenLabs API error ${response.status}: ${body.substring(0, 200)}`);
    }

    const data = await response.json();
    return data.signed_url;
  });

  // ────────────────────────────────────────────────────────────────
  // 16. NOTIFICATIONS
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle('notify:show', (_event, opts: { title: string; body: string; silent?: boolean }) => {
    if (!Notification.isSupported()) return { success: false, error: 'Notifications not supported' };
    new Notification({ title: opts.title, body: opts.body, silent: opts.silent ?? false }).show();
    return { success: true };
  });

  // ────────────────────────────────────────────────────────────────
  // EVENT FORWARDING: Core → Renderer
  // ────────────────────────────────────────────────────────────────

  // Forward ALL bus messages to renderer (the renderer can filter client-side)
  const busSubscription = bus.subscribeAll((msg: BusMessage) => {
    broadcast('agent:message', {
      msgId: msg.msgId,
      from: msg.fromAgent,
      to: msg.toAgent,
      type: msg.type,
      priority: msg.priority,
      payload: msg.payload,
      timestamp: msg.createdAt,
    });

    // Surface analyst reports as dedicated suggestion events
    if (msg.type === 'report' && msg.fromAgent === 'listener') {
      const payload = msg.payload as any;
      if (payload?.kind === 'analyst-report' && payload.suggestions) {
        // Include flattened text for useAnalyst's simple text handler
        const text = payload.suggestions.map((s: any) => s.content).join('\n');
        broadcast('analyst:suggestion', { ...payload, text });
      }
    }

    // Surface vision reports
    if (msg.type === 'report' && msg.fromAgent === 'vision') {
      const payload = msg.payload as any;
      if (payload?.type === 'vision') {
        broadcast('vision:capture', payload.capture);
      }
    }

    // Surface digest completion
    if (msg.type === 'report' && msg.fromAgent === 'summary') {
      const payload = msg.payload as any;
      if (payload?.kind === 'digest-report') {
        broadcast('digest:complete', {
          sessionId: payload.sessionId,
          digest: payload.digest,
          contextUpdates: payload.contextUpdates,
          timestamp: payload.timestamp,
        });
      }
    }

    // Surface task extraction reports — ingest extracted tasks into TaskStore
    if (msg.type === 'report' && msg.fromAgent === 'task') {
      const payload = msg.payload as any;
      if (payload?.kind === 'task-report' && Array.isArray(payload.taskIds) && payload.taskIds.length > 0) {
        // The TaskAgent already returned the tasks via extractTasks()/triggerManual().
        // If tasks were extracted via the periodic cycle (not IPC-triggered),
        // we need to fetch and store them. The extraction result is on the agent.
        const lastResult = agents.task.getLastExtractionResult?.();
        if (lastResult?.new_tasks) {
          // Convert and add to store (addTasks deduplicates via Map)
          const now = Date.now();
          const newTasks = lastResult.new_tasks.map((t: any, i: number) => ({
            id: `task-${now}-${i}-${Math.random().toString(36).slice(2, 6)}`,
            title: (t.title || 'Untitled').slice(0, 120),
            detail: t.detail || '',
            source: t.source || 'transcript',
            sourceRef: t.sourceRef,
            status: 'inbox' as const,
            priority: t.priority || 'medium',
            created: now,
            updated: now,
            tags: t.tags || [],
            confidence: Math.min(1, Math.max(0, Number(t.confidence) || 0.7)),
            surfacedCount: 0,
            history: [{ timestamp: now, type: 'created' as const, detail: `Extracted from ${t.source || 'transcript'}`, actor: 'ai' as const }],
          }));
          taskStore.addTasks(newTasks);
        }
      }
    }

    // Surface cortex insights and hypotheses from memory agent
    if (msg.type === 'report' && msg.fromAgent === 'memory') {
      const payload = msg.payload as any;
      if (payload?.kind === 'cortex-report') {
        // Broadcast each insight individually for real-time UI updates
        if (Array.isArray(payload.insights)) {
          for (const insight of payload.insights) {
            broadcast('cortex:new-insight', insight);
          }
        }
        // Broadcast analysis status
        broadcast('cortex:analysis-status', {
          analysisRunId: payload.analysisRunId,
          insightCount: payload.insights?.length ?? 0,
          hypothesesUpdated: payload.hypothesesUpdated?.length ?? 0,
          timestamp: payload.timestamp,
        });
      }
      if (payload?.kind === 'cortex-insight') {
        broadcast('cortex:new-insight', payload.insight);
      }
      if (payload?.kind === 'cortex-hypothesis') {
        broadcast('cortex:hypothesis-update', payload.hypothesis);
      }
    }

    // ── Proactive triggers → inject chat messages so the UI sees them ──
    if (msg.type === 'digest-trigger') {
      const now = Date.now();
      persistAndBroadcast({
        id: `proactive-${now}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'system',
        content: '📋 **Auto-digest triggered** — generating a session summary based on your activity so far.',
        timestamp: now,
        source: 'proactive:digest-trigger',
      });
      // Actually kick off the digest
      try { agents.summary.generateDigest?.(); } catch { /* best-effort */ }
    }

    if (msg.type === 'meeting-prep-trigger') {
      const payload = msg.payload as any;
      const mins = payload?.minutesUntil ?? '?';
      const now = Date.now();
      persistAndBroadcast({
        id: `proactive-${now}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'system',
        content: `📅 **Meeting in ${mins} minutes** — want me to pull context or prep notes?`,
        timestamp: now,
        source: 'proactive:meeting-prep',
      });
    }

    if (msg.type === 'directive-trigger') {
      const payload = msg.payload as any;
      const directive = payload?.directive;
      if (directive) {
        const now = Date.now();
        persistAndBroadcast({
          id: `proactive-${now}-${Math.random().toString(36).slice(2, 6)}`,
          role: 'system',
          content: `⚡ **Proactive directive:** ${directive}`,
          timestamp: now,
          source: 'proactive:directive',
        });
        // Execute the directive through the chat agent
        agents.chat.handleMessage(directive).catch((err: unknown) => {
          console.error('[ipc-bridge] Proactive directive failed:', err);
        });
      }
    }

    if (msg.type === 'proactive-notify') {
      const payload = msg.payload as any;
      const now = Date.now();
      const ruleId = payload?.ruleId || 'unknown';
      // Store ruleId as metadata, not in visible content
      const content = payload?.message || payload?.body || 'Prism has a notification for you.';
      persistAndBroadcast({
        id: `proactive-${now}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'system',
        content,
        timestamp: now,
        source: 'proactive:notify',
        metadata: { ruleId, proactive: true },
      });
    }

    // Surface agent health changes
    if (msg.type === 'session-event') {
      const payload = msg.payload as any;
      if (payload?.type?.startsWith('agent:')) {
        broadcast('agent:lifecycle', payload);
      }
    }

    // Native notifications for critical bus events
    if (msg.type === 'report' && msg.fromAgent === 'task') {
      const payload = msg.payload as any;
      if (payload?.urgency === 'critical' && Notification.isSupported()) {
        new Notification({
          title: 'Prism — Urgent',
          body: payload.message || payload.title || 'Critical task alert',
          silent: false,
        }).show();
      }
    }

    // Notify on agent failures
    if (msg.type === 'report' && (msg.payload as any)?.kind === 'agent-error') {
      const payload = msg.payload as any;
      if (Notification.isSupported()) {
        new Notification({
          title: 'Prism — Agent Error',
          body: `${msg.fromAgent}: ${payload.error || 'Agent encountered an error'}`,
          silent: true,
        }).show();
      }
    }
  });
  onTeardown(() => busSubscription.unsubscribe());

  // Forward observation log entries to renderer in real-time
  observationLog.on('observation', (entry: unknown) => {
    broadcast('observation:new', entry);
  });

  // Forward memory block modifications to renderer
  // MemoryBlockManager emits 'modified' events (if it extends EventEmitter)
  if (typeof (memoryBlocks as any).on === 'function') {
    (memoryBlocks as any).on('modified', (modification: unknown) => {
      broadcast('block:modified', modification);
    });
  }

  // ── Status Jobs (MDM Weekly Status Report) ───────────────────────

  const STATUS_JOB_CONFIGS: Record<string, { path: string; label: string }> = {
    'weekly-update': {
      path: 'C:\\Users\\snahrup\\CascadeProjects\\MDM_Weekly_Status_Email\\weekly_update.bat',
      label: 'Weekly Update',
    },
    'status-slide': {
      path: 'C:\\Users\\snahrup\\CascadeProjects\\MDM_Weekly_Status_Email\\status_slide.bat',
      label: 'Status Slide',
    },
    'status-email': {
      path: 'C:\\Users\\snahrup\\CascadeProjects\\MDM_Weekly_Status_Email\\status_email.bat',
      label: 'Status Email',
    },
  };

  const statusJobProcesses = new Map<string, import('node:child_process').ChildProcess>();

  ipcMain.handle('status-jobs:run', async (_e, jobId: string, extraArgs?: string[]) => {
    const config = STATUS_JOB_CONFIGS[jobId];
    if (!config) throw new Error(`Unknown job: ${jobId}`);

    if (statusJobProcesses.has(jobId)) {
      throw new Error(`Job "${config.label}" is already running`);
    }

    const { spawn } = await import('node:child_process');
    const nodePath = await import('node:path');
    const jobDir = nodePath.dirname(config.path);

    // Separate --guidance value from CLI args (passed via env var to avoid shell quoting issues)
    const args: string[] = [];
    const envOverrides: Record<string, string> = {};
    if (extraArgs && extraArgs.length > 0) {
      for (let i = 0; i < extraArgs.length; i++) {
        if (extraArgs[i] === '--guidance' && i + 1 < extraArgs.length) {
          envOverrides.PRISM_GUIDANCE = extraArgs[i + 1];
          i++;
        } else {
          args.push(extraArgs[i]);
        }
      }
    }

    // Ensure ~/.local/bin is in PATH so spawned processes can find 'claude' CLI.
    // Electron inherits the Windows system PATH which may not include user-local bins.
    const homedir = (await import('node:os')).homedir();
    const localBin = (await import('node:path')).join(homedir, '.local', 'bin');
    const enhancedPath = `${localBin};${process.env.PATH || ''}`;

    const proc = spawn(config.path, args, {
      shell: true,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      cwd: jobDir,
      env: { ...process.env, ...envOverrides, PATH: enhancedPath, PRISM_SPAWNED: '1' },
    });

    statusJobProcesses.set(jobId, proc);
    console.log(`[StatusJobs] Started "${config.label}" (PID: ${proc.pid})`);

    proc.stdout?.on('data', (data: Buffer) => {
      const lines = data.toString().split(/\r?\n/).filter((l: string) => l.length > 0);
      for (const line of lines) {
        broadcast('status-jobs:output', { jobId, line, stream: 'stdout' });
      }
    });

    proc.stderr?.on('data', (data: Buffer) => {
      const lines = data.toString().split(/\r?\n/).filter((l: string) => l.length > 0);
      for (const line of lines) {
        broadcast('status-jobs:output', { jobId, line, stream: 'stderr' });
      }
    });

    proc.on('exit', (code, signal) => {
      statusJobProcesses.delete(jobId);
      console.log(`[StatusJobs] "${config.label}" exited (code: ${code}, signal: ${signal})`);
      broadcast('status-jobs:complete', { jobId, code });
    });

    proc.on('error', (err) => {
      statusJobProcesses.delete(jobId);
      console.error(`[StatusJobs] "${config.label}" error:`, err.message);
      broadcast('status-jobs:output', { jobId, line: `Error: ${err.message}`, stream: 'stderr' });
      broadcast('status-jobs:complete', { jobId, code: -1 });
    });
  });

  ipcMain.handle('status-jobs:kill', async (_e, jobId: string) => {
    const proc = statusJobProcesses.get(jobId);
    if (!proc) return;
    try {
      proc.kill();
      if (process.platform === 'win32' && proc.pid) {
        const { exec } = await import('node:child_process');
        exec(`taskkill /PID ${proc.pid} /T /F`, { windowsHide: true });
      }
    } catch { /* already dead */ }
    statusJobProcesses.delete(jobId);
  });

  ipcMain.handle('status-jobs:read-preview', async (_e, filePath: string) => {
    const nodePath = await import('node:path');
    const nodeFs = await import('node:fs');
    const resolved = nodePath.resolve(filePath);
    const allowedDir = nodePath.resolve('C:\\Users\\snahrup\\CascadeProjects\\MDM_Weekly_Status_Email');
    if (!resolved.startsWith(allowedDir)) {
      throw new Error('Preview file must be in MDM_Weekly_Status_Email directory');
    }
    if (!nodeFs.existsSync(resolved)) return null;
    return nodeFs.readFileSync(resolved, 'utf-8');
  });

  const SHAREPOINT_BASE =
    'https://interplasticcorporation.sharepoint.com/sites/IT/Shared%20Documents/PMO/Weekly%20Demand%20Management';
  ipcMain.handle('status-jobs:get-sharepoint-url', async (_e, fileName: string) => {
    const encoded = encodeURIComponent(fileName);
    return `${SHAREPOINT_BASE}/${encoded}`;
  });

  console.log('[ipc-bridge] All IPC handlers registered');
}

// ── Teardown ───────────────────────────────────────────────────────

/**
 * Remove all event subscriptions. Called during graceful shutdown.
 */
export function teardownIpcBridge(): void {
  for (const fn of teardownFns) {
    try {
      fn();
    } catch {
      // Best effort
    }
  }
  teardownFns.length = 0;

  // Remove all IPC handlers we registered
  const channels = [
    'chat:send',
    'chat:stream',
    'listener:analyze',
    'digest:generate',
    'settings:get',
    'settings:set',
    'blocks:getAll',
    'blocks:get',
    'blocks:getHistory',
    'agents:health',
    'agents:healthSingle',
    'agents:restart',
    'observations:recent',
    'observations:search',
    'directives:list',
    'tools:list',
    'sessions:list',
    'sessions:get',
    'vision:toggle',
    'vision:status',
    'vision:captureNow',
    'window:setMode',
    'bus:recent',
    'tasks:getAll',
    'tasks:update',
    'tasks:dismiss',
    'tasks:createManual',
    'tasks:triggerExtraction',
    'tasks:pushToJira',
    'tasks:syncJira',
    'cortex:getInsights',
    'cortex:getHypotheses',
    'cortex:getStats',
    'cortex:getInsight',
    'cortex:trigger',
    'subprocess:spawn',
    'subprocess:list',
    'subprocess:get',
    'subprocess:sendMessage',
    'subprocess:kill',
    'emailTemplates:getAll',
    'emailTemplates:get',
    'emailTemplates:create',
    'emailTemplates:update',
    'emailTemplates:delete',
    'emailTemplates:render',
    'interventions:getAll',
    'interventions:getStats',
    'interventions:resolve',
    'approvals:getAll',
    'approvals:getPending',
    'approvals:getStats',
    'approvals:resolve',
    'proactive:getRules',
    'proactive:getRule',
    'proactive:createRule',
    'proactive:toggleRule',
    'proactive:deleteRule',
    'proactive:getEventLog',
    'notify:show',
    'elevenlabs:signed-url',
    'calendar:getEvents',
    'calendar:getUpcoming',
    'calendar:respond',
    'calendar:create',
    'jira:search',
    'jira:get',
    'jira:create',
    'jira:update',
    'jira:transition',
    'jira:getTransitions',
    'jira:getProjects',
    'jira:getProjectStatuses',
    'jira:addComment',
    'workflows:list',
    'workflows:get',
    'workflows:create',
    'workflows:update',
    'workflows:delete',
    'workflows:trigger',
    'workflows:executions',
    'meeting:start',
    'meeting:end',
    'meeting:status',
    'status-jobs:run',
    'status-jobs:kill',
    'status-jobs:read-preview',
    'status-jobs:get-sharepoint-url',
  ];

  for (const channel of channels) {
    ipcMain.removeHandler(channel);
  }

  console.log('[ipc-bridge] Teardown complete');
}
