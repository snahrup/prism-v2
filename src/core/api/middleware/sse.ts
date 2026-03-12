import type { Context } from 'hono';
import type { SSEEvent, SSEEventType } from '../../../shared/api-types';

/**
 * SSE stream writer returned from initSSE. Call write() to push events.
 * Call close() to end the stream.
 */
export interface SSEWriter {
  /** Send a typed event to the client */
  write(type: SSEEventType, data: unknown): void;
  /** Send a raw SSE event with a custom event name */
  writeRaw(event: string, data: string): void;
  /** Send a comment (keepalive) */
  ping(): void;
  /** Close the stream */
  close(): void;
  /** Whether the stream is still open */
  readonly open: boolean;
}

/**
 * Initialize an SSE response on a Hono Context.
 * Sets the appropriate headers and returns a writer for pushing events.
 *
 * Usage:
 * ```ts
 * app.get('/stream', (c) => {
 *   const { writer, response } = initSSE(c);
 *   writer.write('agent:health', { agentId: 'chat', status: 'healthy' });
 *   return response;
 * });
 * ```
 */
export function initSSE(c: Context): { writer: SSEWriter; response: Response } {
  let isOpen = true;
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) {
      controller = ctrl;
    },
    cancel() {
      isOpen = false;
      controller = null;
    },
  });

  const writer: SSEWriter = {
    get open() {
      return isOpen;
    },

    write(type: SSEEventType, data: unknown): void {
      if (!isOpen || !controller) return;
      const event: SSEEvent = {
        type,
        data,
        timestamp: Date.now(),
      };
      try {
        controller.enqueue(
          encoder.encode(`event: ${type}\ndata: ${JSON.stringify(event)}\n\n`)
        );
      } catch {
        isOpen = false;
      }
    },

    writeRaw(event: string, data: string): void {
      if (!isOpen || !controller) return;
      try {
        controller.enqueue(
          encoder.encode(`event: ${event}\ndata: ${data}\n\n`)
        );
      } catch {
        isOpen = false;
      }
    },

    ping(): void {
      if (!isOpen || !controller) return;
      try {
        controller.enqueue(encoder.encode(': keepalive\n\n'));
      } catch {
        isOpen = false;
      }
    },

    close(): void {
      if (!isOpen || !controller) return;
      isOpen = false;
      try {
        controller.close();
      } catch {
        // Already closed
      }
      controller = null;
    },
  };

  const response = new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'Access-Control-Allow-Origin': '*',
      'X-Accel-Buffering': 'no', // Disable nginx buffering
    },
  });

  return { writer, response };
}

/**
 * Wrap an ApiResponse envelope around data for consistent JSON responses.
 * Always returns { ok: true, data: T, timestamp: number } — no spreading.
 * The API client unwraps envelope.data, so consumers get T directly.
 */
export function ok<T>(data: T) {
  return { ok: true as const, data, timestamp: Date.now() };
}

export function err(error: string, status = 400) {
  return {
    ok: false,
    error,
    timestamp: Date.now(),
    _status: status,
  };
}
