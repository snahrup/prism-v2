/**
 * Global type declarations for Prism v2.
 *
 * Extends the Window interface with the `prism` property
 * exposed by the preload script via contextBridge.
 */

export {};

declare global {
  interface Window {
    prism: {
      chat: {
        send: (payload: { text: string; images?: unknown[]; files?: unknown[] }) => Promise<string>;
        stream: (payload: { text: string; images?: unknown[]; files?: unknown[] }) => Promise<string>;
        onStream: (cb: (delta: string) => void) => () => void;
        onError: (cb: (error: string) => void) => () => void;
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
        toggle: (enabled: boolean) => Promise<void>;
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
        set: (settings: Record<string, unknown>) => Promise<void>;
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
      analyst: {
        onSuggestion: (cb: (report: unknown) => void) => () => void;
      };
      digest: {
        onComplete: (cb: (data: unknown) => void) => () => void;
      };
      bus: {
        recent: (count?: number) => Promise<unknown>;
      };
      window: {
        setMode: (mode: 'main' | 'widget' | 'bar') => Promise<void>;
        minimize: () => void;
        close: () => void;
        maximize: () => void;
        openDashboard: () => void;
        setWidgetExpanded: (expanded: boolean) => void;
        setWidgetVisible: (visible: boolean) => void;
        setBarVisible: (visible: boolean) => void;
      };
      global: {
        onToggleMicMute: (cb: () => void) => () => void;
      };
    };
  }
}
