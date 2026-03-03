/**
 * Prism v2 Preload — Context Bridge exposing window.prism API to the renderer.
 *
 * Every method here is a thin IPC wrapper. The renderer calls window.prism.*,
 * which invokes ipcRenderer.invoke/send/on under the hood. The main process
 * IPC bridge (src/main/ipc-bridge.ts) handles the actual logic.
 *
 * Namespaced by feature domain for clean separation.
 */

import { contextBridge, ipcRenderer } from 'electron';

// ── Helper: register a listener and return a disposer ──────────────

function onChannel<T = unknown>(channel: string, cb: (data: T) => void): () => void {
  const handler = (_e: Electron.IpcRendererEvent, data: T) => cb(data);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

// ── Expose window.prism ────────────────────────────────────────────

contextBridge.exposeInMainWorld('prism', {

  // ── Chat ─────────────────────────────────────────────────────────
  chat: {
    /** Send a chat message (text, optional images/files). Returns response. */
    send: (payload: { text: string; images?: unknown[]; files?: unknown[] }) =>
      ipcRenderer.invoke('chat:send', payload),

    /** Send a chat message with streaming response. */
    stream: (payload: { text: string; images?: unknown[]; files?: unknown[] }) =>
      ipcRenderer.invoke('chat:stream', payload),

    /** Subscribe to streaming text deltas from the chat agent. */
    onStream: (cb: (delta: string) => void) =>
      onChannel<string>('chat:stream-delta', cb),

    /** Subscribe to chat errors. */
    onError: (cb: (error: string) => void) =>
      onChannel<string>('chat:error', cb),
  },

  // ── Audio / Transcription ────────────────────────────────────────
  audio: {
    /** Connect to Deepgram and start transcription. */
    start: () => ipcRenderer.invoke('audio:start'),

    /** Disconnect from Deepgram. */
    stop: () => ipcRenderer.invoke('audio:stop'),

    /** Send a PCM audio buffer to Deepgram (fire-and-forget). */
    sendData: (buffer: ArrayBuffer) =>
      ipcRenderer.send('audio:data', buffer),

    /** Get current Deepgram connection status. */
    status: () => ipcRenderer.invoke('audio:status'),

    /** Subscribe to transcript events (interim + final). */
    onTranscript: (cb: (event: unknown) => void) =>
      onChannel('transcript:event', cb),

    /** Subscribe to Deepgram connection status changes. */
    onStatus: (cb: (status: string) => void) =>
      onChannel<string>('deepgram:status', cb),

    /** Subscribe to Deepgram errors. */
    onError: (cb: (error: string) => void) =>
      onChannel<string>('deepgram:error', cb),
  },

  // ── Vision ───────────────────────────────────────────────────────
  vision: {
    /** Toggle vision agent on/off. */
    toggle: (enabled: boolean) =>
      ipcRenderer.invoke('vision:toggle', enabled),

    /** Get current vision status (capturing, last capture). */
    getStatus: () =>
      ipcRenderer.invoke('vision:status'),

    /** Trigger an immediate capture and analysis. */
    captureNow: () =>
      ipcRenderer.invoke('vision:captureNow'),

    /** Subscribe to new vision captures. */
    onCapture: (cb: (capture: unknown) => void) =>
      onChannel('vision:capture', cb),
  },

  // ── Memory Blocks ────────────────────────────────────────────────
  blocks: {
    /** Get all memory blocks with current values. */
    getAll: () =>
      ipcRenderer.invoke('blocks:getAll'),

    /** Get a specific block by label. */
    get: (label: string) =>
      ipcRenderer.invoke('blocks:get', label),

    /** Get modification history for a block. */
    getHistory: (label: string, limit?: number) =>
      ipcRenderer.invoke('blocks:getHistory', label, limit),

    /** Subscribe to block modification events. */
    onChange: (cb: (modification: unknown) => void) =>
      onChannel('block:modified', cb),
  },

  // ── Settings ─────────────────────────────────────────────────────
  settings: {
    /** Get all current settings. */
    get: () =>
      ipcRenderer.invoke('settings:get'),

    /** Update settings (partial merge). */
    set: (settings: Record<string, unknown>) =>
      ipcRenderer.invoke('settings:set', settings),
  },

  // ── Agent Health & Supervisor ────────────────────────────────────
  agents: {
    /** Get health report for all agents. */
    health: () =>
      ipcRenderer.invoke('agents:health'),

    /** Get health for a specific agent. */
    healthSingle: (agentId: string) =>
      ipcRenderer.invoke('agents:healthSingle', agentId),

    /** Restart a specific agent. */
    restart: (agentId: string) =>
      ipcRenderer.invoke('agents:restart', agentId),

    /** Subscribe to agent lifecycle events (started, stopped, health changes). */
    onLifecycle: (cb: (event: unknown) => void) =>
      onChannel('agent:lifecycle', cb),

    /** Subscribe to all bus messages (for debug/monitoring). */
    onMessage: (cb: (msg: unknown) => void) =>
      onChannel('agent:message', cb),
  },

  // ── Observations (anti-black-box audit trail) ────────────────────
  observations: {
    /** Get recent observation entries. */
    recent: (opts?: { limit?: number; agentId?: string; type?: string }) =>
      ipcRenderer.invoke('observations:recent', opts),

    /** Full-text search observation entries. */
    search: (query: string, limit?: number) =>
      ipcRenderer.invoke('observations:search', query, limit),

    /** Subscribe to new observation entries in real-time. */
    onNew: (cb: (entry: unknown) => void) =>
      onChannel('observation:new', cb),
  },

  // ── Directives ───────────────────────────────────────────────────
  directives: {
    /** List all registered directive plugins. */
    list: () =>
      ipcRenderer.invoke('directives:list'),
  },

  // ── Tools ────────────────────────────────────────────────────────
  tools: {
    /** List all registered tools. */
    list: () =>
      ipcRenderer.invoke('tools:list'),
  },

  // ── Sessions ─────────────────────────────────────────────────────
  sessions: {
    /** List recent sessions. */
    list: (limit?: number) =>
      ipcRenderer.invoke('sessions:list', limit),

    /** Get a specific session by ID. */
    get: (sessionId: string) =>
      ipcRenderer.invoke('sessions:get', sessionId),
  },

  // ── Analyst Suggestions ──────────────────────────────────────────
  analyst: {
    /** Subscribe to analyst suggestion reports. */
    onSuggestion: (cb: (report: unknown) => void) =>
      onChannel('analyst:suggestion', cb),
  },

  // ── Digest ───────────────────────────────────────────────────────
  digest: {
    /** Subscribe to digest completion events. */
    onComplete: (cb: (data: unknown) => void) =>
      onChannel('digest:complete', cb),
  },

  // ── Bus Messages ─────────────────────────────────────────────────
  bus: {
    /** Get recent bus messages. */
    recent: (count?: number) =>
      ipcRenderer.invoke('bus:recent', count),
  },

  // ── Window Management ────────────────────────────────────────────
  window: {
    /** Switch window mode (main, widget, bar). */
    setMode: (mode: 'main' | 'widget' | 'bar') =>
      ipcRenderer.invoke('window:setMode', mode),

    /** Minimize the main window. */
    minimize: () =>
      ipcRenderer.send('window:minimize'),

    /** Close the main window (hides to tray). */
    close: () =>
      ipcRenderer.send('window:close'),

    /** Maximize/restore the main window. */
    maximize: () =>
      ipcRenderer.send('window:maximize'),

    /** Open the dashboard (main window). */
    openDashboard: () =>
      ipcRenderer.send('window:open-dashboard'),

    /** Expand or collapse the widget. */
    setWidgetExpanded: (expanded: boolean) =>
      ipcRenderer.send('window:widget-expand', expanded),

    /** Show or hide the widget. */
    setWidgetVisible: (visible: boolean) =>
      ipcRenderer.send('window:widget-visible', visible),

    /** Show or hide the status bar. */
    setBarVisible: (visible: boolean) =>
      ipcRenderer.send('window:bar-visible', visible),
  },

  // ── Global Events ────────────────────────────────────────────────
  global: {
    /** Subscribe to global mic mute toggle (Ctrl+Shift+M). */
    onToggleMicMute: (cb: () => void) =>
      onChannel('prism:toggle-mic-mute', cb),
  },
});
