// ── BaseAgent — abstract foundation for all Prism agents ────────
// Provides: circuit-breaker-protected streaming, health tracking,
// abort control, bus integration, context budget assembly,
// failure escalation (3-strike), observation logging,
// dynamic tool attachment, and memory block helpers.

import type { AgentId, AgentStatus, AgentHealth } from '../../shared/agent-types';
import type { AgentBus } from '../bus/agent-bus';
import type { WorkingMemory } from '../storage/working-memory';
import type { ObservationLog } from '../storage/observation-log';
import type { ToolManager } from '../tools/tool-manager';
import type { MemoryBlockManager } from '../storage/memory-blocks';
import { CircuitBreaker } from './circuit-breaker';
import type { ContextBudget, ContextSection, BuiltContext } from './context-budget';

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

// ── Constructor Options ─────────────────────────────────────────

export interface BaseAgentDeps {
  bus: AgentBus;
  workingMemory: WorkingMemory;
  observationLog: ObservationLog;
  toolManager: ToolManager;
  memoryBlocks: MemoryBlockManager;
  contextBudget: ContextBudget;
}

// ── BaseAgent ───────────────────────────────────────────────────

export abstract class BaseAgent {
  // ── Abstract — subclass MUST provide ────────────────────────
  abstract readonly agentId: AgentId;
  abstract readonly agentLabel: string; // human-readable name for logs
  abstract readonly model: string;
  abstract readonly maxTurns: number;
  abstract buildSystemPrompt(): string;

  // ── Protected — available to subclasses ─────────────────────
  protected readonly bus: AgentBus;
  protected readonly workingMemory: WorkingMemory;
  protected readonly observationLog: ObservationLog;
  protected readonly toolManager: ToolManager;
  protected readonly memoryBlocks: MemoryBlockManager;
  protected readonly contextBudget: ContextBudget;
  protected readonly circuitBreaker: CircuitBreaker;
  protected abortController: AbortController | null = null;

  // ── Private — internal tracking ───────────────────────────
  private _health: HealthState;
  private _failureCount: number = 0;

  constructor(deps: BaseAgentDeps) {
    this.bus = deps.bus;
    this.workingMemory = deps.workingMemory;
    this.observationLog = deps.observationLog;
    this.toolManager = deps.toolManager;
    this.memoryBlocks = deps.memoryBlocks;
    this.contextBudget = deps.contextBudget;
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

  // ── Context Sections ──────────────────────────────────────

  /**
   * Override in subclasses to provide domain-specific context sections.
   * Each section has a label, content, token estimate, and priority.
   * Priority 0 = must include, 1 = high, 2 = normal, 3 = can drop.
   */
  protected buildContextSections(): ContextSection[] {
    return [];
  }

  /**
   * Assemble the system prompt through the context budget.
   * Sets the static prefix from buildSystemPrompt(), adds subclass sections,
   * and returns the built context with observability data.
   */
  protected assembleContext(): BuiltContext {
    // Static prefix: role definition + tool schemas (KV-cache friendly)
    this.contextBudget.setStaticPrefix(this.buildSystemPrompt());

    // Dynamic sections from subclass
    const sections = this.buildContextSections();

    // Build within budget
    const built = this.contextBudget.build(sections);

    // Log what was included/dropped for observability
    const droppedSections = built.sections
      .filter((s) => !s.included)
      .map((s) => s.label);

    if (droppedSections.length > 0) {
      this.observationLog.contextTrim(
        this.agentId,
        droppedSections,
        `Budget: ${built.totalTokens} tokens used. Dropped ${droppedSections.length} sections.`,
      );
    }

    this.observe(
      `Context assembled: ${built.totalTokens} tokens, ${built.sections.filter((s) => s.included).length}/${built.sections.length} sections`,
      JSON.stringify(
        built.sections.map((s) => ({
          label: s.label,
          tokens: s.tokens,
          included: s.included,
          trimmed: s.trimmed,
        })),
      ),
    );

    return built;
  }

  // ── Streaming Query ─────────────────────────────────────────

  async *streamQuery(prompt: string, options?: QueryOptions): AsyncGenerator<StreamEvent> {
    this.abortController = new AbortController();
    this._health.queriesTotal++;
    const startMs = Date.now();

    // Log query start
    this.observationLog.log({
      agentId: this.agentId,
      type: 'agent-decision',
      summary: `${this.agentLabel} starting query`,
      detail: JSON.stringify({
        promptLength: prompt.length,
        options,
        failureCount: this._failureCount,
      }),
    });

    // Assemble context through budget system
    const context = this.assembleContext();

    try {
      // Execute through circuit breaker with failure escalation
      const response = await this._executeWithEscalation(prompt, context, options);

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

      // Success — update health and reset failure counter
      const elapsed = Date.now() - startMs;
      this._updateAvgResponseMs(elapsed);
      this._health.errorCount = 0;
      this._health.lastActivity = Date.now();
      this._failureCount = 0;

      // Log success
      this.observationLog.log({
        agentId: this.agentId,
        type: 'agent-decision',
        summary: `${this.agentLabel} query completed in ${elapsed}ms`,
        detail: JSON.stringify({
          elapsed,
          responseLength: response.length,
          contextTokens: context.totalTokens,
        }),
      });
    } catch (err) {
      // Failure — update health
      this._health.errorCount++;
      this._health.queriesFailed++;
      this._health.lastActivity = Date.now();

      const errorMessage = err instanceof Error ? err.message : String(err);

      // Log failure
      this.observationLog.failure(
        this.agentId,
        errorMessage,
        `Query failed after ${Date.now() - startMs}ms. Failure count: ${this._failureCount}`,
      );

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

  // ── Failure Escalation (3-Strike) ───────────────────────────

  /**
   * Execute query with 3-strike failure escalation:
   *  1st failure: retry same params
   *  2nd failure: retry with reduced context (drop priority >= 3 sections)
   *  3rd failure: post alert to bus, give up
   *  Reset on success.
   */
  private async _executeWithEscalation(
    prompt: string,
    context: BuiltContext,
    _options?: QueryOptions,
  ): Promise<string> {
    // Attempt 1: normal execution
    try {
      return await this.circuitBreaker.execute(async () => {
        // TODO: Wire to Claude Agent SDK when available
        // For now, return a placeholder that the generator will yield
        return `[${this.agentId}] Agent response placeholder`;
      });
    } catch (err1) {
      this._failureCount++;
      const err1Msg = err1 instanceof Error ? err1.message : String(err1);

      this.observationLog.recovery(this.agentId, 'retry-same-params', false);
      this.observe(
        `Strike 1: retrying same params`,
        `Error: ${err1Msg}`,
        'First failure — immediate retry with identical parameters',
      );

      // Attempt 2: retry same params (transient failures often resolve)
      try {
        return await this.circuitBreaker.execute(async () => {
          // TODO: Wire to Claude Agent SDK when available
          return `[${this.agentId}] Agent response placeholder`;
        });
      } catch (err2) {
        this._failureCount++;
        const err2Msg = err2 instanceof Error ? err2.message : String(err2);

        this.observationLog.recovery(this.agentId, 'retry-reduced-context', false);

        // Attempt 3: retry with reduced context (drop low-priority sections)
        const droppedLabels: string[] = [];
        const reducedSections = this.buildContextSections().filter((s) => {
          if (s.priority >= 3) {
            droppedLabels.push(s.label);
            return false;
          }
          return true;
        });

        this.observe(
          `Strike 2: retrying with reduced context`,
          `Dropped sections: ${droppedLabels.join(', ') || 'none'}. Error: ${err2Msg}`,
          'Second failure — reducing context by dropping priority >= 3 sections',
        );

        if (droppedLabels.length > 0) {
          this.observationLog.contextTrim(
            this.agentId,
            droppedLabels,
            'Failure escalation: dropping low-priority sections for retry',
          );
        }

        try {
          // Rebuild context with reduced sections
          this.contextBudget.setStaticPrefix(this.buildSystemPrompt());
          const _reducedContext = this.contextBudget.build(reducedSections);

          return await this.circuitBreaker.execute(async () => {
            // TODO: Wire to Claude Agent SDK when available
            return `[${this.agentId}] Agent response placeholder`;
          });
        } catch (err3) {
          this._failureCount++;
          const err3Msg = err3 instanceof Error ? err3.message : String(err3);

          // Strike 3 — post alert to bus and give up
          this.observationLog.failure(
            this.agentId,
            `3-strike failure escalation exhausted: ${err3Msg}`,
            `Attempts: 3. Original: ${err1Msg} | Retry: ${err2Msg} | Reduced: ${err3Msg}`,
          );

          this.bus.postAlert(
            this.agentId,
            `${this.agentLabel} failed 3 consecutive attempts`,
            `Errors: [1] ${err1Msg} [2] ${err2Msg} [3] ${err3Msg}`,
          );

          this.observe(
            `Strike 3: giving up, alert posted to bus`,
            `All 3 attempts failed. Last error: ${err3Msg}`,
            'Third failure — escalated to orchestrator via bus alert',
          );

          throw new Error(
            `${this.agentLabel} failed after 3 escalation attempts: ${err3Msg}`,
          );
        }
      }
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

  // ── Memory Block Helpers ──────────────────────────────────

  /**
   * Read a memory block with permission check.
   * Returns empty string if block doesn't exist or agent lacks access.
   */
  protected readBlock(label: string): string {
    const value = this.memoryBlocks.readBlock(label, this.agentId);
    return value ?? '';
  }

  /**
   * Write a memory block with observation logging.
   * Enforces ownership permissions via MemoryBlockManager.
   */
  protected writeBlock(label: string, value: string, reason: string): void {
    const oldValue = this.readBlock(label);
    this.memoryBlocks.writeBlock(label, value, this.agentId, reason);
    this.observationLog.blockModified(
      this.agentId,
      label,
      reason,
      oldValue.length,
      value.length,
    );
  }

  // ── Dynamic Tool Attachment ───────────────────────────────

  /**
   * Dynamically attach a tool for this agent at runtime.
   * Logs the attachment to the observation log.
   */
  protected attachTool(toolName: string, reason: string): void {
    const success = this.toolManager.attach(this.agentId, toolName, reason);
    if (success) {
      this.observe(
        `Attached tool: ${toolName}`,
        JSON.stringify({ toolName, reason }),
        reason,
      );
    } else {
      this.observe(
        `Failed to attach tool: ${toolName} (not found in registry)`,
        JSON.stringify({ toolName, reason }),
        reason,
      );
    }
  }

  /**
   * Detach a dynamically attached tool from this agent.
   */
  protected detachTool(toolName: string): void {
    this.toolManager.detach(this.agentId, toolName);
    this.observe(
      `Detached tool: ${toolName}`,
      JSON.stringify({ toolName }),
    );
  }

  // ── Observation Shortcut ──────────────────────────────────

  /**
   * Log an observation for this agent. Convenience wrapper around observationLog.
   */
  protected observe(summary: string, detail: string, reasoning?: string): void {
    this.observationLog.log({
      agentId: this.agentId,
      type: 'agent-decision',
      summary: `[${this.agentLabel}] ${summary}`,
      detail,
      reasoning,
    });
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
