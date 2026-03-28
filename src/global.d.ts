/**
 * Global type declarations for Prism v2.
 *
 * Extends the Window interface with the `prism` property
 * exposed by the preload script via contextBridge.
 *
 * IMPORTANT: This must stay in sync with src/preload/index.ts.
 */

export {};

declare global {
  interface Window {
    prism: {
      chat: {
        send: (payload: { text: string; images?: unknown[]; files?: unknown[] }) => Promise<unknown>;
        stream: (payload: { text: string; images?: unknown[]; files?: unknown[] }) => Promise<unknown>;
        onStream: (cb: (event: { type: string; data: string; agentId?: string; toolName?: string }) => void) => () => void;
        onError: (cb: (error: string) => void) => () => void;
        getHistory: () => Promise<unknown[]>;
        onMessageAdded: (cb: (msg: unknown) => void) => () => void;
      };
      audio: {
        start: () => Promise<void>;
        stop: () => Promise<void>;
        sendData: (buffer: ArrayBuffer) => void;
        status: () => Promise<string>;
        onTranscript: (cb: (event: unknown) => void) => () => void;
        onStatus: (cb: (status: string) => void) => () => void;
        onError: (cb: (error: string) => void) => () => void;
      };
      vision: {
        toggle: (enabled: boolean) => Promise<unknown>;
        getStatus: () => Promise<unknown>;
        captureNow: () => Promise<unknown>;
        onCapture: (cb: (capture: unknown) => void) => () => void;
      };
      blocks: {
        getAll: () => Promise<unknown>;
        get: (label: string) => Promise<unknown>;
        getHistory: (label: string, limit?: number) => Promise<unknown>;
        onChange: (cb: (modification: unknown) => void) => () => void;
      };
      settings: {
        get: () => Promise<Record<string, unknown>>;
        set: (settings: Record<string, unknown>) => Promise<unknown>;
      };
      auth: {
        status: () => Promise<{ status: string; message: string; expiresAt?: number | null; subscription?: string }>;
        reauth: () => Promise<{ success: boolean; error?: string }>;
      };
      agents: {
        health: () => Promise<unknown>;
        healthSingle: (agentId: string) => Promise<unknown>;
        restart: (agentId: string) => Promise<unknown>;
        onLifecycle: (cb: (event: unknown) => void) => () => void;
        onMessage: (cb: (msg: unknown) => void) => () => void;
      };
      observations: {
        recent: (opts?: { limit?: number; agentId?: string; type?: string }) => Promise<unknown>;
        search: (query: string, limit?: number) => Promise<unknown>;
        onNew: (cb: (entry: unknown) => void) => () => void;
      };
      cortex: {
        getInsights: (limit?: number) => Promise<unknown>;
        getHypotheses: () => Promise<unknown>;
        getStats: () => Promise<unknown>;
        getInsight: (id: string) => Promise<unknown>;
        trigger: () => Promise<unknown>;
        onNewInsight: (cb: (insight: unknown) => void) => () => void;
        onHypothesisUpdate: (cb: (hypothesis: unknown) => void) => () => void;
        onAnalysisStatus: (cb: (status: unknown) => void) => () => void;
      };
      directives: {
        list: () => Promise<unknown>;
      };
      tools: {
        list: () => Promise<unknown>;
      };
      sessions: {
        list: (limit?: number) => Promise<unknown>;
        get: (sessionId: string) => Promise<unknown>;
      };
      listener: {
        analyze: (text: string) => Promise<unknown>;
      };
      analyst: {
        onSuggestion: (cb: (report: unknown) => void) => () => void;
      };
      digest: {
        onComplete: (cb: (data: unknown) => void) => () => void;
        generate: (transcript: string, conversation?: string) => Promise<unknown>;
      };
      tasks: {
        getAll: () => Promise<unknown>;
        update: (taskId: string, patch: Record<string, unknown>) => Promise<unknown>;
        dismiss: (taskId: string) => Promise<unknown>;
        createManual: (input: { title: string; detail: string; priority: string }) => Promise<unknown>;
        triggerExtraction: () => Promise<unknown>;
        pushToJira: (taskId: string) => Promise<unknown>;
        syncJira: () => Promise<unknown>;
        onNew: (cb: (task: unknown) => void) => () => void;
        onUpdated: (cb: (task: unknown) => void) => () => void;
        onRemoved: (cb: (taskId: string) => void) => () => void;
      };
      subprocess: {
        spawn: (options: { repo: string; task: string; initialPrompt?: string }) => Promise<{ success: boolean; subprocess?: unknown; error?: string }>;
        list: () => Promise<unknown[]>;
        get: (id: string) => Promise<unknown>;
        sendMessage: (id: string, text: string) => Promise<{ success: boolean }>;
        kill: (id: string) => Promise<{ success: boolean }>;
        onSpawned: (cb: (info: unknown) => void) => () => void;
        onOutput: (cb: (data: { id: string; content: string; type: string; direction: string }) => void) => () => void;
        onStatusChanged: (cb: (data: { id: string; from: string; to: string }) => void) => () => void;
        onExited: (cb: (data: { id: string; exitCode: number | null; reason: string }) => void) => () => void;
      };
      bus: {
        recent: (count?: number) => Promise<unknown>;
      };
      window: {
        setMode: (mode: 'main' | 'widget' | 'bar') => Promise<unknown>;
        minimize: () => void;
        close: () => void;
        maximize: () => void;
        openDashboard: () => void;
        setWidgetExpanded: (expanded: boolean) => void;
        setWidgetVisible: (visible: boolean) => void;
        setWidgetToastVisible: (visible: boolean) => void;
        setBarVisible: (visible: boolean) => void;
      };
      emailTemplates: {
        getAll: () => Promise<unknown[]>;
        get: (id: string) => Promise<unknown>;
        create: (input: { name: string; subject: string; htmlBody: string }) => Promise<unknown>;
        update: (id: string, patch: { name?: string; subject?: string; htmlBody?: string }) => Promise<unknown>;
        delete: (id: string) => Promise<boolean>;
        render: (id: string, vars: Record<string, string>) => Promise<{ subject: string; htmlBody: string } | null>;
        onCreated: (cb: (template: unknown) => void) => () => void;
        onUpdated: (cb: (template: unknown) => void) => () => void;
        onDeleted: (cb: (id: string) => void) => () => void;
      };
      notify: {
        show: (title: string, body: string, silent?: boolean) => Promise<{ success: boolean; error?: string }>;
      };
      interventions: {
        getAll: (limit?: number, offset?: number) => Promise<unknown[]>;
        getStats: () => Promise<unknown>;
        resolve: (id: string, decision: string, modification?: string) => Promise<unknown>;
        onNew: (cb: (entry: unknown) => void) => () => void;
        onUpdated: (cb: (entry: unknown) => void) => () => void;
      };
      approvals: {
        getAll: (filter?: string) => Promise<unknown[]>;
        getPending: () => Promise<unknown[]>;
        getStats: () => Promise<unknown>;
        resolve: (id: string, status: 'approved' | 'rejected') => Promise<unknown>;
        onNew: (cb: (item: unknown) => void) => () => void;
        onUpdated: (cb: (item: unknown) => void) => () => void;
      };
      proactive: {
        getRules: () => Promise<unknown[]>;
        getRule: (id: string) => Promise<unknown>;
        createRule: (input: {
          name: string;
          description: string;
          condition: { type: string; params: Record<string, unknown> };
          action: { type: string; params: Record<string, unknown> };
          priority?: number;
          cooldownMs?: number;
        }) => Promise<unknown>;
        toggleRule: (id: string) => Promise<unknown>;
        deleteRule: (id: string) => Promise<boolean>;
        getEventLog: () => Promise<unknown[]>;
        onEvent: (cb: (event: unknown) => void) => () => void;
        onRuleCreated: (cb: (rule: unknown) => void) => () => void;
        onRuleToggled: (cb: (rule: unknown) => void) => () => void;
        onRuleDeleted: (cb: (id: string) => void) => () => void;
      };
      calendar: {
        getEvents: (startDate: string, endDate: string) => Promise<unknown[]>;
        getUpcoming: (count?: number) => Promise<unknown[]>;
        respondToMeeting: (eventId: string, response: 'accept' | 'tentative' | 'decline') => Promise<unknown>;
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
        }) => Promise<unknown>;
      };
      jira: {
        search: (jql: string, maxResults?: number) => Promise<unknown[]>;
        getIssue: (key: string) => Promise<unknown>;
        createIssue: (fields: {
          project: string;
          summary: string;
          description?: string;
          issuetype?: string;
          labels?: string[];
          priority?: string;
        }) => Promise<unknown>;
        updateIssue: (key: string, fields: Record<string, unknown>) => Promise<unknown>;
        transition: (key: string, transitionId: string) => Promise<unknown>;
        getTransitions: (key: string) => Promise<Array<{ id: string; name: string; to: { name: string } }>>;
        getProjects: () => Promise<unknown[]>;
        getProjectStatuses: (projectKey: string) => Promise<unknown[]>;
        addComment: (key: string, body: string) => Promise<unknown>;
      };
      workflows: {
        list: () => Promise<unknown[]>;
        get: (id: string) => Promise<unknown>;
        create: (workflow: unknown) => Promise<unknown>;
        update: (id: string, patch: Record<string, unknown>) => Promise<unknown>;
        delete: (id: string) => Promise<boolean>;
        trigger: (id: string) => Promise<unknown>;
        getExecutions: (workflowId: string, limit?: number) => Promise<unknown[]>;
        onExecuted: (cb: (execution: unknown) => void) => () => void;
      };
      meeting: {
        start: (info?: unknown) => Promise<unknown>;
        end: () => Promise<unknown>;
        getStatus: () => Promise<{ phase: string; startedAt: number | null }>;
        onPhaseChange: (cb: (data: { phase: string; startedAt: number | null }) => void) => () => void;
      };
      elevenlabs: {
        getSignedUrl: () => Promise<string>;
      };
      statusJobs: {
        run: (jobId: string, extraArgs?: string[]) => Promise<void>;
        kill: (jobId: string) => Promise<void>;
        readPreview: (filePath: string) => Promise<string | null>;
        getSharePointUrl: (fileName: string) => Promise<string>;
        onOutput: (cb: (data: { jobId: string; line: string; stream: 'stdout' | 'stderr' }) => void) => () => void;
        onComplete: (cb: (data: { jobId: string; code: number | null }) => void) => () => void;
      };
      global: {
        onToggleMicMute: (cb: () => void) => () => void;
      };
    };
  }
}
