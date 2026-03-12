// ── Prism Dashboard SSE Client ──────────────────────────────────
// EventSource wrapper for real-time event streaming from the Prism API.
// Connects to /api/stream/events and dispatches typed events.

export type SSEEventType =
  | 'agent:health'
  | 'message:new'
  | 'memory:update'
  | 'suggestion:new'
  | 'tool:activity'
  | 'vision:capture'
  | 'observation'
  | 'connected';

export interface SSEEvent {
  type: SSEEventType;
  data: unknown;
  timestamp?: number;
}

export type SSEEventHandler = (event: SSEEvent) => void;

const SSE_URL = '/prism-api/api/stream/events';

/**
 * Subscribe to the unified Prism event stream.
 * Returns an unsubscribe function to close the connection.
 */
export function subscribeToEvents(
  onEvent: SSEEventHandler,
  onError?: (error: Event) => void,
  onOpen?: () => void,
  filterTypes?: SSEEventType[],
): () => void {
  const source = new EventSource(SSE_URL);

  // All possible event types
  const allEventTypes: SSEEventType[] = [
    'agent:health',
    'message:new',
    'memory:update',
    'suggestion:new',
    'tool:activity',
    'vision:capture',
    'observation',
    'connected',
  ];

  // Listen for specified types, or all types by default
  const eventTypes = filterTypes && filterTypes.length > 0 ? filterTypes : allEventTypes;

  for (const type of eventTypes) {
    source.addEventListener(type, (e: MessageEvent) => {
      try {
        const data = JSON.parse(e.data);
        onEvent({ type, data, timestamp: data.timestamp ?? Date.now() });
      } catch {
        onEvent({ type, data: e.data, timestamp: Date.now() });
      }
    });
  }

  // Fallback for generic messages (no named event)
  source.onmessage = (e: MessageEvent) => {
    try {
      const parsed = JSON.parse(e.data);
      onEvent({
        type: parsed.type ?? 'observation',
        data: parsed,
        timestamp: parsed.timestamp ?? Date.now(),
      });
    } catch {
      // Ignore unparseable messages
    }
  };

  source.onopen = () => {
    onOpen?.();
  };

  source.onerror = (e) => {
    onError?.(e);
  };

  return () => {
    source.close();
  };
}

/**
 * Hook-friendly SSE subscription that auto-reconnects.
 * Uses exponential backoff on failures.
 */
export function createReconnectingSSE(
  onEvent: SSEEventHandler,
  onStatusChange?: (connected: boolean) => void,
): { start: () => void; stop: () => void } {
  let unsubscribe: (() => void) | null = null;
  let backoff = 1000;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  function connect() {
    if (stopped) return;

    // Close previous EventSource before creating a new one to prevent
    // duplicate connections and duplicate event handlers
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }

    unsubscribe = subscribeToEvents(
      (event) => {
        backoff = 1000; // reset on successful event
        onEvent(event);
      },
      () => {
        // On error — schedule reconnect
        onStatusChange?.(false);
        if (!stopped) {
          reconnectTimer = setTimeout(() => {
            backoff = Math.min(backoff * 2, 30_000);
            connect();
          }, backoff);
        }
      },
      () => {
        onStatusChange?.(true);
      },
    );
  }

  return {
    start: () => {
      stopped = false;
      connect();
    },
    stop: () => {
      stopped = true;
      unsubscribe?.();
      unsubscribe = null;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      onStatusChange?.(false);
    },
  };
}
