// ── Agent Barrel + Factory ──────────────────────────────────────
//
// Re-exports all agent classes and provides a createAllAgents() factory
// that wires up the full agent team with shared dependencies.

export { BaseAgent, type BaseAgentDeps, type StreamEvent, type QueryOptions } from './base-agent';
export { ChatAgent } from './chat-agent';
export { ListenerAgent } from './listener-agent';
export { MemoryAgent } from './memory-agent';
export { SummaryAgent } from './summary-agent';
export { TaskAgent } from './task-agent';
export { VisionAgent, type ScreenshotService, type OCRService } from './vision-agent';
export { CircuitBreaker } from './circuit-breaker';
export { ContextBudget, estimateTokens, type ContextSection, type BuiltContext } from './context-budget';
export { AgentSupervisor } from './runtime';

// ── Types ────────────────────────────────────────────────────────

import type { BaseAgentDeps } from './base-agent';
import type { DirectiveRegistry } from '../directives/registry';
import type { PersistentStore } from '../storage/persistent-store';
import type { ScreenshotService, OCRService } from './vision-agent';
import type { RetrievalRouter } from '../memory/retrieval-router';

import { ChatAgent } from './chat-agent';
import { ListenerAgent } from './listener-agent';
import { MemoryAgent } from './memory-agent';
import { SummaryAgent } from './summary-agent';
import { TaskAgent } from './task-agent';
import { VisionAgent } from './vision-agent';
import { ContextBudget } from './context-budget';

// ── Agent Team ──────────────────────────────────────────────────

export interface AgentTeam {
  chat: ChatAgent;
  listener: ListenerAgent;
  memory: MemoryAgent;
  summary: SummaryAgent;
  task: TaskAgent;
  vision: VisionAgent;
}

// ── Context Budget Presets (per-agent token budgets) ─────────────

const BUDGET_PRESETS: Record<string, { maxTokens: number; reserveForResponse: number }> = {
  chat:     { maxTokens: 128_000, reserveForResponse: 8_192 },
  listener: { maxTokens: 32_000,  reserveForResponse: 4_096 },
  memory:   { maxTokens: 64_000,  reserveForResponse: 4_096 },
  summary:  { maxTokens: 32_000,  reserveForResponse: 4_096 },
  task:     { maxTokens: 32_000,  reserveForResponse: 4_096 },
  vision:   { maxTokens: 16_000,  reserveForResponse: 2_048 },
};

// ── Factory ─────────────────────────────────────────────────────

/**
 * Create all six Prism agents with shared infrastructure.
 *
 * Each agent gets its own ContextBudget instance (different token limits)
 * but shares the same bus, working memory, observation log, tool manager,
 * and memory block manager.
 *
 * @param deps - Shared infrastructure dependencies (bus, memory, logging, tools, blocks)
 * @param directiveRegistry - Directive registry for chat and listener agents
 * @param visionOptions - Optional vision agent service injections
 */
export function createAllAgents(
  deps: BaseAgentDeps & { directiveRegistry: DirectiveRegistry },
  visionOptions?: {
    screenshotService?: ScreenshotService;
    ocrService?: OCRService;
    captureIntervalMs?: number;
    significanceThreshold?: number;
  },
  persistentStore?: PersistentStore,
  retrievalRouter?: RetrievalRouter,
): AgentTeam {
  const { directiveRegistry, contextBudget: _sharedBudget, ...sharedDeps } = deps;

  // Helper: create agent-specific deps with a tailored context budget
  function agentDeps(agentId: string): BaseAgentDeps {
    const preset = BUDGET_PRESETS[agentId] ?? { maxTokens: 32_000, reserveForResponse: 4_096 };
    return {
      ...sharedDeps,
      contextBudget: new ContextBudget(preset),
    };
  }

  const chat = new ChatAgent(agentDeps('chat'), directiveRegistry, retrievalRouter);
  const listener = new ListenerAgent(agentDeps('listener'), directiveRegistry);
  const memory = new MemoryAgent(agentDeps('memory'), persistentStore);
  const summary = new SummaryAgent(agentDeps('summary'));
  const task = new TaskAgent(agentDeps('task'));
  const vision = new VisionAgent(agentDeps('vision'), visionOptions);

  return { chat, listener, memory, summary, task, vision };
}
