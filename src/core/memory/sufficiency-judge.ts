// src/core/memory/sufficiency-judge.ts

import type { SufficiencyResult, SufficiencyVerdict, KnowledgeCategory } from '../../shared/knowledge-types';

/**
 * SufficiencyJudge — decides if assembled context is "enough" at each tier.
 *
 * Ported from memU's sufficiency_check step. Uses a cheap LLM call to
 * determine if category summaries are sufficient, or if we need to drill
 * into individual items/resources.
 *
 * This replaces the rigid TARGET_PACKET_TOKENS math with adaptive stopping.
 */

const JUDGE_SYSTEM_PROMPT = `You are a context sufficiency judge. Given a set of category summaries and the agent's current task context, decide if there is ENOUGH information or if MORE detailed items are needed.

Reply with EXACTLY one word: ENOUGH or MORE

ENOUGH when:
- The category summaries cover the relevant topics
- No specific item details are needed for the current context
- The context is about general awareness, not a specific question
- Categories mention the relevant people, projects, or topics

MORE when:
- The categories are vague and specific facts/dates/numbers are likely needed
- A specific person, event, or decision is referenced but details are missing
- The agent needs to take action that requires precise data
- Contradictions are hinted at but not resolved`;

export interface SufficiencyJudgeDeps {
  queryFn: (system: string, user: string) => Promise<string>;
}

export class SufficiencyJudge {
  private _queryFn: (system: string, user: string) => Promise<string>;
  /** Skip LLM call if categories are below this count — always return MORE. */
  private readonly _minCategoriesForCheck = 2;

  constructor(deps: SufficiencyJudgeDeps) {
    this._queryFn = deps.queryFn;
  }

  /**
   * Judge whether the assembled categories provide sufficient context.
   * If sufficient, the assembler can skip item-level retrieval (token savings).
   *
   * @param categories The category summaries assembled so far
   * @param agentContext Brief description of what the agent is doing (e.g., "background memory tick")
   */
  async judge(
    categories: KnowledgeCategory[],
    agentContext: string,
  ): Promise<SufficiencyResult> {
    // Fast path: too few categories — definitely need more
    if (categories.length < this._minCategoriesForCheck) {
      return { verdict: 'more', reason: `Only ${categories.length} categories — below threshold` };
    }

    // Fast path: background agents (memory, listener) always get full context
    if (agentContext === 'background-tick') {
      return { verdict: 'more', reason: 'Background agent always gets full context' };
    }

    try {
      const catSummary = categories
        .map(c => `- ${c.name}: ${c.description}`)
        .join('\n');

      const userPrompt = `Agent context: ${agentContext}\n\nAvailable category summaries:\n${catSummary}`;

      const response = await this._queryFn(JUDGE_SYSTEM_PROMPT, userPrompt);
      const verdict: SufficiencyVerdict =
        response.trim().toUpperCase().includes('ENOUGH') ? 'enough' : 'more';

      return { verdict, reason: `LLM judged: ${verdict}` };
    } catch {
      // On failure, default to MORE (safe fallback — get all items)
      return { verdict: 'more', reason: 'LLM call failed — defaulting to full retrieval' };
    }
  }
}
