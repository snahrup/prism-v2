import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { initSSE } from '../middleware/sse';
import type { ObservationEntry } from '../../../shared/agent-types';
import type { SSEEventType } from '../../../shared/api-types';

/**
 * SSE live event feed. Streams real-time events from multiple sources:
 * - ObservationLog: agent decisions, tool invocations, failures, block modifications
 * - AgentBus: inter-agent messages
 * - WorkingMemory: block/cache change notifications
 * - Agent health changes from supervisor
 *
 * The client connects once and receives a unified stream of all system events.
 */
export function eventRoutes(deps: CoreDependencies): Hono {
  const app = new Hono();

  // GET /stream/events — SSE endpoint
  app.get('/events', (c) => {
    const { writer, response } = initSSE(c);

    // ── Subscribe to ObservationLog ────────────────────────────
    const onObservation = (entry: ObservationEntry) => {
      if (!writer.open) return;

      // Always emit a generic 'observation' event so views like ObservationViewer
      // can detect any new observation regardless of sub-type.
      writer.write('observation', {
        observationId: entry.id,
        agentId: entry.agentId,
        type: entry.type,
        summary: entry.summary,
        timestamp: entry.timestamp,
      });

      // Also emit typed events for views that listen to specific SSE types
      switch (entry.type) {
        case 'block-modified':
          writer.write('memory:update', {
            observationId: entry.id,
            agentId: entry.agentId,
            summary: entry.summary,
            detail: entry.detail,
          });
          break;
        case 'agent-decision':
          writer.write('suggestion:new', {
            observationId: entry.id,
            agentId: entry.agentId,
            summary: entry.summary,
            reasoning: entry.reasoning,
          });
          break;
        case 'failure':
        case 'recovery':
          writer.write('agent:health', {
            observationId: entry.id,
            agentId: entry.agentId,
            type: entry.type,
            summary: entry.summary,
          });
          break;
        case 'vision-capture':
          writer.write('memory:update', {
            source: 'vision-capture',
            observationId: entry.id,
            summary: entry.summary,
            detail: entry.detail,
            timestamp: entry.timestamp,
          });
          break;
        case 'tool-invoked':
        case 'tool-result':
          writer.write('tool:activity', {
            observationId: entry.id,
            agentId: entry.agentId,
            type: entry.type,
            summary: entry.summary,
            timestamp: entry.timestamp,
          });
          break;
        default:
          writer.write('message:new', {
            source: 'observation',
            observationId: entry.id,
            agentId: entry.agentId,
            type: entry.type,
            summary: entry.summary,
            timestamp: entry.timestamp,
          });
      }
    };

    deps.observationLog.on('observation', onObservation);

    // ── Subscribe to AgentBus messages ─────────────────────────
    let busUnsubscribe: (() => void) | null = null;
    if (deps.bus && typeof deps.bus.on === 'function') {
      const onBusMessage = (msg: any) => {
        if (!writer.open) return;

        // Forward session-event broadcasts as typed SSE events
        if (msg.type === 'session-event' && msg.payload?.event) {
          const sseType = msg.payload.event as SSEEventType;
          if (sseType === 'session:registered' || sseType === 'session:ended') {
            writer.write(sseType, msg.payload);
            return;
          }
        }

        writer.write('message:new', {
          msgId: msg.msgId,
          fromAgent: msg.fromAgent,
          toAgent: msg.toAgent,
          type: msg.type,
          priority: msg.priority,
          timestamp: msg.createdAt,
        });
      };
      deps.bus.on('message', onBusMessage);
      busUnsubscribe = () => deps.bus.removeListener('message', onBusMessage);
    }

    // ── Subscribe to WorkingMemory changes ────────────────────
    let memoryUnsubscribe: (() => void) | null = null;
    if (deps.workingMemory && typeof deps.workingMemory.onChange === 'function') {
      memoryUnsubscribe = deps.workingMemory.onChange((key: string) => {
        if (!writer.open) return;
        if (key.startsWith('block:')) {
          const label = key.slice(6);
          const state = deps.workingMemory.getBlockState(label);
          writer.write('memory:update', {
            source: 'working-memory',
            label,
            version: state?.version,
            charCount: state?.value?.length ?? 0,
          });
        }
      });
    }

    // ── Subscribe to supervisor agent health events ───────────
    let supervisorUnsubscribe: (() => void) | null = null;
    if (deps.supervisor && typeof deps.supervisor.on === 'function') {
      const onHealthChange = (event: any) => {
        if (!writer.open) return;
        writer.write('agent:health', {
          agentId: event.agentId,
          type: event.type,
          from: event.from,
          to: event.to,
          timestamp: event.timestamp,
        });
      };
      deps.supervisor.on('agent:health-changed', onHealthChange);
      deps.supervisor.on('agent:circuit-changed', onHealthChange);
      deps.supervisor.on('agent:restarting', onHealthChange);
      supervisorUnsubscribe = () => {
        deps.supervisor.removeListener('agent:health-changed', onHealthChange);
        deps.supervisor.removeListener('agent:circuit-changed', onHealthChange);
        deps.supervisor.removeListener('agent:restarting', onHealthChange);
      };
    }

    // ── Keepalive ping every 30 seconds ──────────────────────
    const pingInterval = setInterval(() => {
      if (!writer.open) {
        clearInterval(pingInterval);
        return;
      }
      writer.ping();
    }, 30_000);

    // ── Cleanup on disconnect ────────────────────────────────
    // Check periodically if the stream is still alive
    const cleanupInterval = setInterval(() => {
      if (!writer.open) {
        clearInterval(cleanupInterval);
        clearInterval(pingInterval);
        deps.observationLog.removeListener('observation', onObservation);
        busUnsubscribe?.();
        memoryUnsubscribe?.();
        supervisorUnsubscribe?.();
      }
    }, 5_000);

    // Send initial connection event
    // Note: 'connected' is not a typed SSEEventType, but we use writeRaw here
    // intentionally since it's a one-time handshake event, not a domain event.
    writer.writeRaw('connected', JSON.stringify({
      message: 'Connected to Prism event stream',
      timestamp: Date.now(),
    }));

    return response;
  });

  return app;
}
