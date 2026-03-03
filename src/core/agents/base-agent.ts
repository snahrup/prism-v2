// ── BaseAgent — abstract foundation for all Prism agents ────────
// Provides: circuit-breaker-protected streaming, health tracking,
// abort control, and bus integration. Subclasses supply identity,
// model, prompt, and domain logic.

import type { AgentId, AgentStatus, AgentHealth } from '../../shared/agent-types';
import type { AgentBus } from '../bus/agent-bus';
import type { WorkingMemory } from '../storage/working-memory';
import { CircuitBreaker } from './circuit-breaker';

// ── Stream Event ────────────────────────────────────────────────

export interface StreamEvent {
  type: 'text-delta' | 'thinking-delta' | 'tool-use-start' | 'tool-use-end' | 'error' | 'complete';
  data: string;
  agentId: AgentId;
  timestamp: number;
  toolName?: string;
  toolInput?: unknown;
}

// ── Query Options ───────────────────────────────────────────────

export interface QueryOptions {
  tools?: boolean;
  thinking?: boolean;
  maxTokens?: number;
}

// ── Internal Health Tracker ─────────────────────────────────────

interface HealthState {
  status: AgentStatus;
  lastActivity: number;
  errorCount: number;
  queriesTotal: number;
  queriesFailed: number;
  avgResponseMs: number;
  startedAt: number;
}

// ── BaseAgent ───────────────────────────────────────────────────

export abstract class BaseAgent {
  // ── Abstract — subclass MUST provide ────────────────────────
  abstract readonly agentId: AgentId;
  abstract readonly model: string;
  abstract readonly maxTurns: number;
  abstract buildSystemPrompt(): string;

  // ── Protected — available to subclasses ─────────────────────
  protected readonly bus: AgentBus;
  protected readonly workingMemory: WorkingMemory;
  protected readonly circuitBreaker: CircuitBreaker;
  protected abortController: AbortController | null = null;

  // ── Private — internal health tracking ──────────────────────
  private _health: HealthState;

  constructor({ bus, workingMemory }: { bus: AgentBus; workingMemory: WorkingMemory }) {
    this.bus = bus;
    this.workingMemory = workingMemory;
    this.circuitBreaker = new CircuitBreaker({
      failureThreshold: 5,
      resetTimeoutMs: 60_000,
      halfOpenMax: 1,
    });

    const now = Date.now();
    this._health = {
      status: 'stopped',
      lastActivity: now,
      errorCount: 0,
      queriesTotal: 0,
      queriesFailed: 0,
      avgResponseMs: 0,
      startedAt: now,
    };
  }

  // ── Streaming Query ─────────────────────────────────────────

  async *streamQuery(prompt: string, options?: QueryOptions): AsyncGenerator<StreamEvent> {
    this.abortController = new AbortController();
    this._health.queriesTotal++;
    const startMs = Date.now();

    try {
      // Execute through circuit breaker for fault isolation
      const response = await this.circuitBreaker.execute(async () => {
        // TODO: Wire to Claude Agent SDK when available
        // For now, return a placeholder that the generator will yield
        return `[${this.agentId}] Agent response placeholder`;
      });

      // Check abort before yielding
      if (this.abortController.signal.aborted) {
        return;
      }

      yield {
        type: 'text-delta',
        data: response,
        agentId: this.agentId,
        timestamp: Date.now(),
      };

      yield {
        type: 'complete',
        data: response,
        agentId: this.agentId,
        timestamp: Date.now(),
      };

      // Success — update health
      const elapsed = Date.now() - startMs;
      this._updateAvgResponseMs(elapsed);
      this._health.errorCount = 0;
      this._health.lastActivity = Date.now();
    } catch (err) {
      // Failure — update health
      this._health.errorCount++;
      this._health.queriesFailed++;
      this._health.lastActivity = Date.now();

      const errorMessage = err instanceof Error ? err.message : String(err);
      yield {
        type: 'error',
        data: errorMessage,
        agentId: this.agentId,
        timestamp: Date.now(),
      };
    } finally {
      this.abortController = null;
    }
  }

  // ── Convenience: collect full response ──────────────────────

  async query(prompt: string, options?: QueryOptions): Promise<string> {
    const chunks: string[] = [];

    for await (const event of this.streamQuery(prompt, options)) {
      if (event.type === 'text-delta') {
        chunks.push(event.data);
      }
      if (event.type === 'error') {
        throw new Error(event.data);
      }
    }

    return chunks.join('');
  }

  // ── Health ──────────────────────────────────────────────────

  getHealth(): AgentHealth {
    const stats = this.circuitBreaker.getStats();
    return {
      agentId: this.agentId,
      status: this._health.status,
      lastActivity: this._health.lastActivity,
      errorCount: this._health.errorCount,
      circuitState: stats.state,
      circuitOpenedAt: stats.openedAt ?? undefined,
      uptime: this._health.status === 'stopped' ? 0 : Date.now() - this._health.startedAt,
      queriesTotal: this._health.queriesTotal,
      queriesFailed: this._health.queriesFailed,
      avgResponseMs: this._health.avgResponseMs,
    };
  }

  /** Update the agent's status (called by supervisor) */
  setStatus(status: AgentStatus): void {
    this._health.status = status;
    if (status === 'healthy' && this._health.startedAt === 0) {
      this._health.startedAt = Date.now();
    }
  }

  // ── Abort ───────────────────────────────────────────────────

  abort(): void {
    this.abortController?.abort();
  }

  // ── Bus Shortcut ────────────────────────────────────────────

  protected postReport(report: unknown): void {
    this.bus.postReport(this.agentId, report as Parameters<AgentBus['postReport']>[1]);
  }

  // ── Internal ────────────────────────────────────────────────

  private _updateAvgResponseMs(elapsed: number): void {
    const total = this._health.queriesTotal;
    if (total <= 1) {
      this._health.avgResponseMs = elapsed;
    } else {
      // Exponential moving average (weight recent queries more)
      this._health.avgResponseMs =
        this._health.avgResponseMs * 0.8 + elapsed * 0.2;
    }
  }
}
