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

    /** Subscribe to streaming events from the chat agent (text-delta, thinking-delta, tool-use, complete). */
    onStream: (cb: (event: { type: string; data: string; agentId?: string; toolName?: string }) => void) =>
      onChannel<{ type: string; data: string; agentId?: string; toolName?: string }>('chat:stream-delta', cb),

    /** Subscribe to chat errors. */
    onError: (cb: (error: string) => void) =>
      onChannel<string>('chat:error', cb),

    /** Load persisted chat history for this session. */
    getHistory: () =>
      ipcRenderer.invoke('chat:getHistory'),

    /** Subscribe to new messages (cross-window sync). */
    onMessageAdded: (cb: (msg: unknown) => void) =>
      onChannel<unknown>('chat:message-added', cb),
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

  // ── Authentication (Claude Max OAuth) ───────────────────────────
  auth: {
    /** Check Claude Max OAuth status. */
    status: () =>
      ipcRenderer.invoke('auth:status') as Promise<{ status: string; message: string; expiresAt?: number | null; subscription?: string }>,

    /** Re-authenticate (trigger claude auth login). */
    reauth: () =>
      ipcRenderer.invoke('auth:reauth') as Promise<{ success: boolean; error?: string }>,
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

  // ── Listener (Transcript Analysis) ──────────────────────────────
  listener: {
    /** Send a transcript chunk to the Listener Agent for analysis. */
    analyze: (text: string) =>
      ipcRenderer.invoke('listener:analyze', text),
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

    /** Generate a digest from transcript + conversation. */
    generate: (transcript: string, conversation?: string) =>
      ipcRenderer.invoke('digest:generate', { transcript, conversation }),
  },

  // ── Tasks (Living Task Board) ────────────────────────────────────
  tasks: {
    /** Get all tasks. */
    getAll: () => ipcRenderer.invoke('tasks:getAll'),

    /** Update a task's status/priority. Returns updated task. */
    update: (taskId: string, patch: Record<string, unknown>) =>
      ipcRenderer.invoke('tasks:update', taskId, patch),

    /** Dismiss (remove) a task. */
    dismiss: (taskId: string) =>
      ipcRenderer.invoke('tasks:dismiss', taskId),

    /** Create a task manually. */
    createManual: (input: { title: string; detail: string; priority: string }) =>
      ipcRenderer.invoke('tasks:createManual', input),

    /** Trigger AI task extraction from current context. */
    triggerExtraction: () =>
      ipcRenderer.invoke('tasks:triggerExtraction'),

    /** Push a task to Jira. */
    pushToJira: (taskId: string) =>
      ipcRenderer.invoke('tasks:pushToJira', taskId),

    /** Sync tasks with Jira. */
    syncJira: () =>
      ipcRenderer.invoke('tasks:syncJira'),

    /** Subscribe to new task events. */
    onNew: (cb: (task: unknown) => void) =>
      onChannel('tasks:new', cb),

    /** Subscribe to task update events. */
    onUpdated: (cb: (task: unknown) => void) =>
      onChannel('tasks:updated', cb),

    /** Subscribe to task removal events. */
    onRemoved: (cb: (taskId: string) => void) =>
      onChannel<string>('tasks:removed', cb),
  },

  // ── Subprocess Orchestration ────────────────────────────────────
  subprocess: {
    /** Spawn an interactive Claude Code session in a repo. */
    spawn: (options: { repo: string; task: string; initialPrompt?: string }) =>
      ipcRenderer.invoke('subprocess:spawn', options),

    /** List all subprocesses. */
    list: () =>
      ipcRenderer.invoke('subprocess:list'),

    /** Get a specific subprocess by ID. */
    get: (id: string) =>
      ipcRenderer.invoke('subprocess:get', id),

    /** Send a message to a running subprocess. */
    sendMessage: (id: string, text: string) =>
      ipcRenderer.invoke('subprocess:sendMessage', id, text),

    /** Kill a subprocess. */
    kill: (id: string) =>
      ipcRenderer.invoke('subprocess:kill', id),

    /** Subscribe to new subprocess spawn events. */
    onSpawned: (cb: (info: unknown) => void) =>
      onChannel('subprocess:spawned', cb),

    /** Subscribe to subprocess output (live stream). */
    onOutput: (cb: (data: { id: string; content: string; type: string; direction: string }) => void) =>
      onChannel<{ id: string; content: string; type: string; direction: string }>('subprocess:output', cb),

    /** Subscribe to subprocess status changes. */
    onStatusChanged: (cb: (data: { id: string; from: string; to: string }) => void) =>
      onChannel<{ id: string; from: string; to: string }>('subprocess:status-changed', cb),

    /** Subscribe to subprocess exit events. */
    onExited: (cb: (data: { id: string; exitCode: number | null; reason: string }) => void) =>
      onChannel<{ id: string; exitCode: number | null; reason: string }>('subprocess:exited', cb),
  },

  // ── Cortex (Strategic Intelligence) ─────────────────────────────
  cortex: {
    /** Get recent insights. */
    getInsights: (limit?: number) =>
      ipcRenderer.invoke('cortex:getInsights', limit),

    /** Get all hypotheses. */
    getHypotheses: () =>
      ipcRenderer.invoke('cortex:getHypotheses'),

    /** Get cortex stats (total insights, hypotheses, runs). */
    getStats: () =>
      ipcRenderer.invoke('cortex:getStats'),

    /** Get a specific insight by ID. */
    getInsight: (id: string) =>
      ipcRenderer.invoke('cortex:getInsight', id),

    /** Trigger a manual cortex analysis run. */
    trigger: () =>
      ipcRenderer.invoke('cortex:trigger'),

    /** Subscribe to new insight events. */
    onNewInsight: (cb: (insight: unknown) => void) =>
      onChannel('cortex:new-insight', cb),

    /** Subscribe to hypothesis status changes. */
    onHypothesisUpdate: (cb: (hypothesis: unknown) => void) =>
      onChannel('cortex:hypothesis-update', cb),

    /** Subscribe to analysis status events (running, skipped, error). */
    onAnalysisStatus: (cb: (status: unknown) => void) =>
      onChannel('cortex:analysis-status', cb),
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

    /** Temporarily resize widget window for toast notification. */
    setWidgetToastVisible: (visible: boolean) =>
      ipcRenderer.send('window:widget-toast', visible),

    /** Show or hide the status bar. */
    setBarVisible: (visible: boolean) =>
      ipcRenderer.send('window:bar-visible', visible),
  },

  // ── Email Templates ────────────────────────────────────────────
  emailTemplates: {
    /** Get all email templates. */
    getAll: () => ipcRenderer.invoke('emailTemplates:getAll'),

    /** Get a specific template by ID. */
    get: (id: string) => ipcRenderer.invoke('emailTemplates:get', id),

    /** Create a new template. */
    create: (input: { name: string; subject: string; htmlBody: string }) =>
      ipcRenderer.invoke('emailTemplates:create', input),

    /** Update an existing template. */
    update: (id: string, patch: { name?: string; subject?: string; htmlBody?: string }) =>
      ipcRenderer.invoke('emailTemplates:update', id, patch),

    /** Delete a template. */
    delete: (id: string) => ipcRenderer.invoke('emailTemplates:delete', id),

    /** Render a template with variable substitution. */
    render: (id: string, vars: Record<string, string>) =>
      ipcRenderer.invoke('emailTemplates:render', id, vars),

    /** Subscribe to template creation events. */
    onCreated: (cb: (template: unknown) => void) =>
      onChannel('emailTemplates:created', cb),

    /** Subscribe to template update events. */
    onUpdated: (cb: (template: unknown) => void) =>
      onChannel('emailTemplates:updated', cb),

    /** Subscribe to template deletion events. */
    onDeleted: (cb: (id: string) => void) =>
      onChannel<string>('emailTemplates:deleted', cb),
  },

  // ── Notifications ──────────────────────────────────────────────
  notify: {
    /** Show a native OS notification (Windows toast). */
    show: (title: string, body: string, silent?: boolean) =>
      ipcRenderer.invoke('notify:show', { title, body, silent }),
  },

  // ── Intervention Ledger ────────────────────────────────────────
  interventions: {
    /** Get intervention entries. */
    getAll: (limit?: number, offset?: number) =>
      ipcRenderer.invoke('interventions:getAll', limit, offset),

    /** Get intervention stats (autonomy rate, acceptance rate, etc). */
    getStats: () => ipcRenderer.invoke('interventions:getStats'),

    /** Resolve an intervention decision. */
    resolve: (id: string, decision: string, modification?: string) =>
      ipcRenderer.invoke('interventions:resolve', id, decision, modification),

    /** Subscribe to new intervention entries. */
    onNew: (cb: (entry: unknown) => void) =>
      onChannel('interventions:new', cb),

    /** Subscribe to intervention updates. */
    onUpdated: (cb: (entry: unknown) => void) =>
      onChannel('interventions:updated', cb),
  },

  // ── Approvals Queue ───────────────────────────────────────────
  approvals: {
    /** Get all approval items (optionally filtered by status). */
    getAll: (filter?: string) =>
      ipcRenderer.invoke('approvals:getAll', filter),

    /** Get only pending approvals. */
    getPending: () => ipcRenderer.invoke('approvals:getPending'),

    /** Get approval stats. */
    getStats: () => ipcRenderer.invoke('approvals:getStats'),

    /** Resolve an approval (approve or reject). */
    resolve: (id: string, status: 'approved' | 'rejected') =>
      ipcRenderer.invoke('approvals:resolve', id, status),

    /** Subscribe to new approvals. */
    onNew: (cb: (item: unknown) => void) =>
      onChannel('approvals:new', cb),

    /** Subscribe to approval updates. */
    onUpdated: (cb: (item: unknown) => void) =>
      onChannel('approvals:updated', cb),
  },

  // ── Proactive Rules Engine ─────────────────────────────────────
  proactive: {
    /** Get all proactive rules. */
    getRules: () => ipcRenderer.invoke('proactive:getRules'),

    /** Get a single rule. */
    getRule: (id: string) => ipcRenderer.invoke('proactive:getRule', id),

    /** Create a new declarative rule. */
    createRule: (input: {
      name: string;
      description: string;
      condition: { type: string; params: Record<string, unknown> };
      action: { type: string; params: Record<string, unknown> };
      priority?: number;
      cooldownMs?: number;
    }) => ipcRenderer.invoke('proactive:createRule', input),

    /** Toggle a rule enabled/disabled. */
    toggleRule: (id: string) => ipcRenderer.invoke('proactive:toggleRule', id),

    /** Delete a declarative rule. */
    deleteRule: (id: string) => ipcRenderer.invoke('proactive:deleteRule', id),

    /** Get event log. */
    getEventLog: () => ipcRenderer.invoke('proactive:getEventLog'),

    /** Subscribe to proactive engine events. */
    onEvent: (cb: (event: unknown) => void) =>
      onChannel('proactive:event', cb),

    /** Subscribe to rule creation. */
    onRuleCreated: (cb: (rule: unknown) => void) =>
      onChannel('proactive:rule-created', cb),

    /** Subscribe to rule toggle. */
    onRuleToggled: (cb: (rule: unknown) => void) =>
      onChannel('proactive:rule-toggled', cb),

    /** Subscribe to rule deletion. */
    onRuleDeleted: (cb: (id: string) => void) =>
      onChannel<string>('proactive:rule-deleted', cb),
  },

  // ── Calendar (Outlook via MS Graph) ──────────────────────────────
  calendar: {
    /** Fetch calendar events within a date range (ISO strings). */
    getEvents: (startDate: string, endDate: string) =>
      ipcRenderer.invoke('calendar:getEvents', startDate, endDate),

    /** Fetch the next N upcoming events. */
    getUpcoming: (count?: number) =>
      ipcRenderer.invoke('calendar:getUpcoming', count),

    /** Respond to a meeting invitation (accept, tentative, decline). */
    respondToMeeting: (eventId: string, response: 'accept' | 'tentative' | 'decline') =>
      ipcRenderer.invoke('calendar:respond', eventId, response),

    /** Create a new calendar event. */
    createEvent: (event: {
      subject: string;
      start: string;
      end: string;
      location?: string;
      body?: string;
      busyStatus?: string;
      reminder?: number;
      categories?: string[];
      isMeeting?: boolean;
      attendees?: { required?: string[]; optional?: string[] };
    }) =>
      ipcRenderer.invoke('calendar:create', event),
  },

  // ── Jira ─────────────────────────────────────────────────────────
  jira: {
    /** Search Jira issues via JQL. */
    search: (jql: string, maxResults?: number) =>
      ipcRenderer.invoke('jira:search', jql, maxResults),

    /** Get a single Jira issue by key. */
    getIssue: (key: string) =>
      ipcRenderer.invoke('jira:get', key),

    /** Create a new Jira issue. */
    createIssue: (fields: {
      project: string;
      summary: string;
      description?: string;
      issuetype?: string;
      labels?: string[];
      priority?: string;
    }) =>
      ipcRenderer.invoke('jira:create', fields),

    /** Update an existing Jira issue. */
    updateIssue: (key: string, fields: Record<string, unknown>) =>
      ipcRenderer.invoke('jira:update', key, fields),

    /** Transition an issue to a new status. */
    transition: (key: string, transitionId: string) =>
      ipcRenderer.invoke('jira:transition', key, transitionId),

    /** Get available transitions for an issue. */
    getTransitions: (key: string) =>
      ipcRenderer.invoke('jira:getTransitions', key),

    /** Get all projects visible to the authenticated user. */
    getProjects: () =>
      ipcRenderer.invoke('jira:getProjects'),

    /** Get all statuses for a project. */
    getProjectStatuses: (projectKey: string) =>
      ipcRenderer.invoke('jira:getProjectStatuses', projectKey),

    /** Add a comment to an issue. */
    addComment: (key: string, body: string) =>
      ipcRenderer.invoke('jira:addComment', key, body),
  },

  // ── Workflows ──────────────────────────────────────────────────
  workflows: {
    /** List all workflows. */
    list: () =>
      ipcRenderer.invoke('workflows:list'),

    /** Get a single workflow by ID. */
    get: (id: string) =>
      ipcRenderer.invoke('workflows:get', id),

    /** Create a new workflow. */
    create: (workflow: unknown) =>
      ipcRenderer.invoke('workflows:create', workflow),

    /** Update an existing workflow. */
    update: (id: string, patch: Record<string, unknown>) =>
      ipcRenderer.invoke('workflows:update', id, patch),

    /** Delete a workflow. */
    delete: (id: string) =>
      ipcRenderer.invoke('workflows:delete', id),

    /** Manually trigger a workflow. */
    trigger: (id: string) =>
      ipcRenderer.invoke('workflows:trigger', id),

    /** Get execution history for a workflow. */
    getExecutions: (workflowId: string, limit?: number) =>
      ipcRenderer.invoke('workflows:executions', workflowId, limit),

    /** Subscribe to workflow execution completion events. */
    onExecuted: (cb: (execution: unknown) => void) =>
      onChannel('workflows:executed', cb),
  },

  // ── Meeting ────────────────────────────────────────────────────
  meeting: {
    /** Signal the start of a meeting. */
    start: (info?: unknown) =>
      ipcRenderer.invoke('meeting:start', info),

    /** Signal the end of a meeting. */
    end: () =>
      ipcRenderer.invoke('meeting:end'),

    /** Get current meeting status. */
    getStatus: () =>
      ipcRenderer.invoke('meeting:status'),

    /** Subscribe to meeting phase change events. */
    onPhaseChange: (cb: (data: { phase: string; startedAt: number | null }) => void) =>
      onChannel<{ phase: string; startedAt: number | null }>('meeting:phase-change', cb),
  },

  // ── ElevenLabs Voice Agent ─────────────────────────────────────
  elevenlabs: {
    /** Get a signed URL for starting an ElevenLabs conversation session. */
    getSignedUrl: () => ipcRenderer.invoke('elevenlabs:signed-url'),
  },

  // ── Knowledge Hierarchy ────────────────────────────────────────────
  knowledge: {
    /** List knowledge items (optionally filtered by type or importance). */
    items: (opts?: { type?: string; limit?: number; minImportance?: number }) =>
      ipcRenderer.invoke('knowledge:items', opts),

    /** Full-text search knowledge items. */
    search: (query: string, limit?: number) =>
      ipcRenderer.invoke('knowledge:search', query, limit),

    /** List knowledge categories. */
    categories: (opts?: { limit?: number }) =>
      ipcRenderer.invoke('knowledge:categories', opts),

    /** Get knowledge system stats. */
    stats: () =>
      ipcRenderer.invoke('knowledge:stats'),

    /** Get current assembled context packets for all agents. */
    packets: () =>
      ipcRenderer.invoke('knowledge:packets'),

    /** Get an agent's soul document. */
    soul: (agentId: string) =>
      ipcRenderer.invoke('knowledge:soul', agentId),
  },

  // ── API ────────────────────────────────────────────────────────────
  api: {
    /** Get the bearer token for HTTP API calls (used by views that call localhost:3788). */
    getToken: () => ipcRenderer.invoke('api:getToken'),
  },

  // ── Status Jobs (MDM Weekly Status Report) ──────────────────────
  statusJobs: {
    /** Run a status job (weekly-update, status-slide, status-email). */
    run: (jobId: string, extraArgs?: string[]) =>
      ipcRenderer.invoke('status-jobs:run', jobId, extraArgs),

    /** Kill a running status job. */
    kill: (jobId: string) =>
      ipcRenderer.invoke('status-jobs:kill', jobId),

    /** Read an HTML preview file from the MDM directory. */
    readPreview: (filePath: string) =>
      ipcRenderer.invoke('status-jobs:read-preview', filePath) as Promise<string | null>,

    /** Get a SharePoint URL for a PPTX file. */
    getSharePointUrl: (fileName: string) =>
      ipcRenderer.invoke('status-jobs:get-sharepoint-url', fileName) as Promise<string>,

    /** Subscribe to job output lines. */
    onOutput: (cb: (data: { jobId: string; line: string; stream: 'stdout' | 'stderr' }) => void) =>
      onChannel('status-jobs:output', cb),

    /** Subscribe to job completion events. */
    onComplete: (cb: (data: { jobId: string; code: number | null }) => void) =>
      onChannel('status-jobs:complete', cb),
  },

  // ── Global Events ────────────────────────────────────────────────
  global: {
    /** Subscribe to global mic mute toggle (Ctrl+Shift+M). */
    onToggleMicMute: (cb: () => void) =>
      onChannel('prism:toggle-mic-mute', cb),
  },
});
