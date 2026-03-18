// ── BaseAgent — abstract foundation for all Prism agents ────────
// Provides: Claude Agent SDK query(), streaming (text + thinking + tool-use),
// circuit-breaker-protected execution, 3-strike failure escalation,
// health tracking, abort control, bus integration, context budget assembly,
// observation logging, dynamic tool attachment, and memory block helpers.

// Agent SDK is ESM-only (.mjs) — must use dynamic import() since Electron main is CJS
let _queryFn: ((opts: { prompt: string; options: Record<string, any> }) => AsyncIterable<any>) | null = null;
async function getQueryFn() {
  if (!_queryFn) {
    const mod = await import('@anthropic-ai/claude-agent-sdk');
    _queryFn = mod.query;
  }
  return _queryFn;
}

import type { AgentId, AgentStatus, AgentHealth } from '../../shared/agent-types';
import type { AgentBus } from '../bus/agent-bus';
import type { WorkingMemory } from '../storage/working-memory';
import type { ObservationLog } from '../storage/observation-log';
import type { ToolManager } from '../tools/tool-manager';
import type { MemoryBlockManager } from '../storage/memory-blocks';
import { CircuitBreaker } from './circuit-breaker';
import type { ContextBudget, ContextSection, BuiltContext } from './context-budget';
import { estimateTokens, SOUL_PRIORITY } from './context-budget';
import type { ContextAssembler } from '../memory/context-assembler';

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
  /** Enable tool use. Default: false */
  tools?: boolean;
  /** Enable extended thinking (10K tokens). Only for user-facing agents. */
  thinking?: boolean;
  /** Max thinking tokens. Default: 10_000 when thinking=true. */
  thinkingBudget?: number;
  /** Max response tokens. */
  maxTokens?: number;
  /** Override maxTurns for this query. */
  maxTurns?: number;
  /** Override model for this query. */
  model?: string;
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
  // Claude Agent SDK runtime config
  claudeCliPath: string;
  safeEnv: Record<string, string>;
  agentCwd: string;
  contextAssembler?: ContextAssembler;
}

// ── BaseAgent ───────────────────────────────────────────────────

export abstract class BaseAgent {
  // ── Abstract — subclass MUST provide ────────────────────────
  abstract readonly agentId: AgentId;
  abstract readonly agentLabel: string;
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
  protected readonly contextAssembler: ContextAssembler | null;
  protected readonly circuitBreaker: CircuitBreaker;
  protected abortController: AbortController | null = null;

  // Claude Agent SDK config
  private readonly _claudeCliPath: string;
  private readonly _safeEnv: Record<string, string>;
  private readonly _agentCwd: string;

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
    this.contextAssembler = deps.contextAssembler ?? null;
    this._claudeCliPath = deps.claudeCliPath;
    this._safeEnv = deps.safeEnv;
    this._agentCwd = deps.agentCwd;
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
   * Build context sections from the proactive assembler's pre-built packet.
   * Call this from buildContextSections() to include assembled knowledge.
   */
  protected getAssembledSections(): ContextSection[] {
    if (!this.contextAssembler) return [];

    const packet = this.contextAssembler.getPacket(this.agentId);
    if (!packet) return [];

    const sections: ContextSection[] = [];

    // Soul document — highest priority, never evicted
    if (packet.soul) {
      const soulContent = [
        `Role: ${packet.soul.identity.role}`,
        `Capabilities: ${packet.soul.identity.capabilities.join(', ')}`,
        `Limitations: ${packet.soul.identity.limitations.join(', ')}`,
        `User: ${packet.soul.userModel.summary}`,
        packet.soul.learnings.corrections.length > 0
          ? `Corrections: ${packet.soul.learnings.corrections.slice(-5).join('; ')}`
          : '',
        packet.soul.learnings.patterns.length > 0
          ? `Patterns: ${packet.soul.learnings.patterns.slice(-5).join('; ')}`
          : '',
      ].filter(Boolean).join('\n');

      sections.push({
        label: 'soul',
        content: soulContent,
        tokens: estimateTokens(soulContent),
        priority: SOUL_PRIORITY,
      });
    }

    // Knowledge items — high priority
    if (packet.recentItems.length > 0) {
      const itemsContent = packet.recentItems
        .map(i => `[${i.type}] ${i.content} (conf=${i.confidence.toFixed(2)})`)
        .join('\n');
      sections.push({
        label: 'knowledge:items',
        content: itemsContent,
        tokens: estimateTokens(itemsContent),
        priority: 1,
      });
    }

    // Category summaries — normal priority
    if (packet.relevantCategories.length > 0) {
      const catContent = packet.relevantCategories
        .map(c => `**${c.name}** (salience=${c.salience.toFixed(2)}): ${c.description}`)
        .join('\n');
      sections.push({
        label: 'knowledge:categories',
        content: catContent,
        tokens: estimateTokens(catContent),
        priority: 2,
      });
    }

    // Contradictions — high priority (agent should be aware)
    if (packet.contradictions.length > 0) {
      const contrContent = packet.contradictions
        .map(([a, b]) => `CONFLICT: "${a.content}" vs "${b.content}"`)
        .join('\n');
      sections.push({
        label: 'knowledge:contradictions',
        content: contrContent,
        tokens: estimateTokens(contrContent),
        priority: 1,
      });
    }

    return sections;
  }

  /**
   * Assemble the system prompt through the context budget.
   * Sets the static prefix from buildSystemPrompt(), adds subclass sections,
   * and returns the built context with observability data.
   */
  protected assembleContext(): BuiltContext {
    this.contextBudget.setStaticPrefix(this.buildSystemPrompt());
    const sections = this.buildContextSections();
    const built = this.contextBudget.build(sections);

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

    return built;
  }

  // ── Build Agent SDK Options ─────────────────────────────────

  /**
   * Build the options object for the Claude Agent SDK query() call.
   * Ported from v1 base-agent.ts buildQueryOptions().
   */
  private _buildQueryOptions(
    context: BuiltContext,
    options?: QueryOptions,
  ): Record<string, any> {
    const model = options?.model ?? this.model;
    const maxTurns = options?.maxTurns ?? this.maxTurns;
    const enableTools = options?.tools ?? false;
    const enableThinking = options?.thinking ?? false;

    const opts: Record<string, any> = {
      model,
      systemPrompt: context.systemPrompt,
      pathToClaudeCodeExecutable: this._claudeCliPath,
      permissionMode: 'bypassPermissions',
      persistSession: false,
      includePartialMessages: true,
      cwd: this._agentCwd,
      env: { ...this._safeEnv },
      abortController: this.abortController ?? undefined,
      stderr: (data: string) => {
        const trimmed = data.trim();
        if (trimmed) console.error(`[${this.agentId} stderr]`, trimmed);
      },
    };

    // Extended thinking — enables reasoning tokens in the stream
    if (enableThinking) {
      opts.maxThinkingTokens = options?.thinkingBudget ?? 10_000;
    }

    // Tool access
    if (!enableTools) {
      opts.tools = [];
      opts.settingSources = [];
      opts.maxTurns = 1;
    } else {
      opts.maxTurns = maxTurns;
    }

    return opts;
  }

  // ── Streaming Query (PRIMARY) ─────────────────────────────────

  /**
   * Stream a query through the Claude Agent SDK.
   * Yields all event types: text-delta, thinking-delta, tool-use-start/end, error, complete.
   * Includes circuit-breaker protection and 3-strike failure escalation.
   */
  async *streamQuery(prompt: string, options?: QueryOptions): AsyncGenerator<StreamEvent> {
    this.abortController = new AbortController();
    this._health.queriesTotal++;
    const startMs = Date.now();

    this.observationLog.log({
      agentId: this.agentId,
      type: 'agent-decision',
      summary: `${this.agentLabel} starting query`,
      detail: JSON.stringify({
        promptLength: prompt.length,
        model: options?.model ?? this.model,
        tools: options?.tools ?? false,
        thinking: options?.thinking ?? false,
      }),
    });

    const context = this.assembleContext();

    try {
      // Try with escalation: same params → same params → reduced context → give up
      yield* this._streamWithEscalation(prompt, context, options);

      // Success
      const elapsed = Date.now() - startMs;
      this._updateAvgResponseMs(elapsed);
      this._health.errorCount = 0;
      this._health.lastActivity = Date.now();
      this._failureCount = 0;

      this.observationLog.log({
        agentId: this.agentId,
        type: 'agent-decision',
        summary: `${this.agentLabel} query completed in ${elapsed}ms`,
        detail: JSON.stringify({ elapsed, contextTokens: context.totalTokens }),
      });
    } catch (err) {
      this._health.errorCount++;
      this._health.queriesFailed++;
      this._health.lastActivity = Date.now();

      const errorMessage = err instanceof Error ? err.message : String(err);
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

  // ── Agent SDK Query Execution ─────────────────────────────────

  /**
   * Execute a single Agent SDK query() call, yielding stream events.
   * This is the core integration point with the Claude Agent SDK.
   */
  private async *_executeAgentQuery(
    prompt: string,
    opts: Record<string, any>,
  ): AsyncGenerator<StreamEvent> {
    const queryFn = await getQueryFn();
    let hasStreamedText = false;

    for await (const message of queryFn({ prompt, options: opts })) {
      if (this.abortController?.signal.aborted) return;

      if (message.type === 'stream_event') {
        const event = (message as any).event;

        // Text deltas
        if (event?.type === 'content_block_delta' && event.delta?.type === 'text_delta' && event.delta.text) {
          hasStreamedText = true;
          yield {
            type: 'text-delta',
            data: event.delta.text,
            agentId: this.agentId,
            timestamp: Date.now(),
          };
        }
        // Thinking deltas
        else if (event?.type === 'content_block_delta' && event.delta?.type === 'thinking_delta' && event.delta.thinking) {
          yield {
            type: 'thinking-delta',
            data: event.delta.thinking,
            agentId: this.agentId,
            timestamp: Date.now(),
          };
        }
        // Tool use start
        else if (event?.type === 'content_block_start' && event.content_block?.type === 'tool_use') {
          yield {
            type: 'tool-use-start',
            data: event.content_block.name,
            agentId: this.agentId,
            timestamp: Date.now(),
            toolName: event.content_block.name,
          };
        }
        // Tool use end (content_block_stop after a tool_use block)
        else if (event?.type === 'content_block_stop') {
          yield {
            type: 'tool-use-end',
            data: '',
            agentId: this.agentId,
            timestamp: Date.now(),
          };
        }
      }
      // Final assistant message — only emit text if we didn't already get it via stream events
      // (Agent SDK emits both stream_event deltas AND the final assistant message, causing double text)
      else if (message.type === 'assistant' && !hasStreamedText) {
        const content = (message as any).message?.content || [];
        for (const block of content) {
          if (block.type === 'text' && block.text) {
            yield {
              type: 'text-delta',
              data: block.text,
              agentId: this.agentId,
              timestamp: Date.now(),
            };
          }
        }
      }
      // Result — check for errors, log usage
      else if (message.type === 'result') {
        const r = message as any;
        if (r.is_error) {
          throw new Error(r.error || 'Agent SDK query returned error result');
        }
        this.observe(
          `Query done: ${r.num_turns ?? '?'} turns, $${r.total_cost_usd?.toFixed(4) ?? '?'}`,
          JSON.stringify({
            turns: r.num_turns,
            cost: r.total_cost_usd,
            inputTokens: r.usage?.input_tokens,
            outputTokens: r.usage?.output_tokens,
          }),
        );
      }
    }

    yield {
      type: 'complete',
      data: '',
      agentId: this.agentId,
      timestamp: Date.now(),
    };
  }

  // ── 3-Strike Failure Escalation ───────────────────────────────

  /**
   * Execute query with 3-strike failure escalation:
   *  Strike 1: retry same params
   *  Strike 2: retry with reduced context (drop priority >= 3 sections)
   *  Strike 3: post alert to bus, give up
   */
  private async *_streamWithEscalation(
    prompt: string,
    context: BuiltContext,
    options?: QueryOptions,
  ): AsyncGenerator<StreamEvent> {
    const opts = this._buildQueryOptions(context, options);
    let strike1Msg = '';

    // Attempt 1: normal execution
    try {
      await this.circuitBreaker.execute(async () => {
        // Circuit breaker wrapper — the actual streaming happens below
      });
      yield* this._executeAgentQuery(prompt, opts);
      return;
    } catch (err1) {
      this._failureCount++;
      strike1Msg = err1 instanceof Error ? err1.message : String(err1);

      this.observationLog.recovery(this.agentId, 'retry-same-params', false);
      this.observe(
        'Strike 1: retrying same params',
        `Error: ${strike1Msg}`,
        'First failure — immediate retry with identical parameters',
      );
    }

    // Attempt 2: retry same params
    try {
      yield* this._executeAgentQuery(prompt, opts);
      return;
    } catch (err2) {
      this._failureCount++;
      const err2Msg = err2 instanceof Error ? err2.message : String(err2);

      this.observationLog.recovery(this.agentId, 'retry-reduced-context', false);

      // Build reduced context
      const droppedLabels: string[] = [];
      const reducedSections = this.buildContextSections().filter((s) => {
        if (s.priority >= 3) {
          droppedLabels.push(s.label);
          return false;
        }
        return true;
      });

      this.observe(
        'Strike 2: retrying with reduced context',
        `Dropped: ${droppedLabels.join(', ') || 'none'}. Error: ${err2Msg}`,
        'Second failure — reducing context by dropping priority >= 3 sections',
      );

      if (droppedLabels.length > 0) {
        this.observationLog.contextTrim(
          this.agentId,
          droppedLabels,
          'Failure escalation: dropping low-priority sections for retry',
        );
      }

      // Attempt 3: reduced context
      try {
        this.contextBudget.setStaticPrefix(this.buildSystemPrompt());
        const reducedContext = this.contextBudget.build(reducedSections);
        const reducedOpts = this._buildQueryOptions(reducedContext, options);

        yield* this._executeAgentQuery(prompt, reducedOpts);
        return;
      } catch (err3) {
        this._failureCount++;
        const err3Msg = err3 instanceof Error ? err3.message : String(err3);

        this.observationLog.failure(
          this.agentId,
          `3-strike failure escalation exhausted: ${err3Msg}`,
          `Attempts: 3. Original: ${strike1Msg} | Retry: ${err2Msg} | Reduced: ${err3Msg}`,
        );

        this.bus.postAlert(
          this.agentId,
          `${this.agentLabel} failed 3 consecutive attempts`,
          `Errors: [1] ${strike1Msg} [2] ${err2Msg} [3] ${err3Msg}`,
        );

        throw new Error(
          `${this.agentLabel} failed after 3 escalation attempts: ${err3Msg}`,
        );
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

  protected readBlock(label: string): string {
    const value = this.memoryBlocks.readBlock(label, this.agentId);
    return value ?? '';
  }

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

  protected attachTool(toolName: string, reason: string): void {
    const success = this.toolManager.attach(this.agentId, toolName, reason);
    this.observe(
      success ? `Attached tool: ${toolName}` : `Failed to attach tool: ${toolName}`,
      JSON.stringify({ toolName, reason }),
      reason,
    );
  }

  protected detachTool(toolName: string): void {
    this.toolManager.detach(this.agentId, toolName);
    this.observe(`Detached tool: ${toolName}`, JSON.stringify({ toolName }));
  }

  // ── Observation Shortcut ──────────────────────────────────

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

  // ── Circuit Breaker Reset (used by supervisor on restart) ──

  resetCircuitBreaker(): void {
    this.circuitBreaker.reset();
    this._health.errorCount = 0;
    this._health.lastActivity = Date.now();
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
      this._health.avgResponseMs =
        this._health.avgResponseMs * 0.8 + elapsed * 0.2;
    }
  }
}
