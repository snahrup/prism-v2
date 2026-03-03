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

import { ipcMain } from 'electron';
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
  } = services;

  // ────────────────────────────────────────────────────────────────
  // 1. CHAT
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle('chat:send', async (_event, payload: { text: string; images?: unknown[]; files?: unknown[] }) => {
    try {
      const result = await agents.chat.handleMessage(payload.text, payload as any);
      return { success: true, response: result };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  });

  // Streaming chat — sets up a per-invocation stream channel
  ipcMain.handle('chat:stream', async (_event, payload: { text: string; images?: unknown[]; files?: unknown[] }) => {
    try {
      // The chat agent's streamQuery method emits StreamEvents.
      // We subscribe to the agent bus for stream events from chat agent
      // and forward them to the renderer.
      const result = await agents.chat.handleMessage(payload.text, payload as any);
      return { success: true, response: result };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      broadcast('chat:error', msg);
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
      capturing: !!agents.vision.previousCapture,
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
  // 11. BUS MESSAGES
  // ────────────────────────────────────────────────────────────────

  ipcMain.handle('bus:recent', (_event, count?: number) => {
    return bus.getRecentMessages(count ?? 50);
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
        broadcast('analyst:suggestion', payload);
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

    // Surface agent health changes
    if (msg.type === 'session-event') {
      const payload = msg.payload as any;
      if (payload?.type?.startsWith('agent:')) {
        broadcast('agent:lifecycle', payload);
      }
    }
  });
  onTeardown(() => busSubscription.unsubscribe());

  // Forward observation log entries to renderer in real-time
  observationLog.on('entry', (entry: unknown) => {
    broadcast('observation:new', entry);
  });

  // Forward memory block modifications to renderer
  // MemoryBlockManager emits 'modified' events (if it extends EventEmitter)
  if (typeof (memoryBlocks as any).on === 'function') {
    (memoryBlocks as any).on('modified', (modification: unknown) => {
      broadcast('block:modified', modification);
    });
  }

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
  ];

  for (const channel of channels) {
    ipcMain.removeHandler(channel);
  }

  console.log('[ipc-bridge] Teardown complete');
}
