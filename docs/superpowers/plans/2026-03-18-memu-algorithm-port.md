# memU Algorithm Port — Smarter Memory, Fewer Rules

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Port 4 key algorithms from memU's memory system into Prism's existing TypeScript architecture to reduce the ~65 hardcoded decision paths to LLM-judged behavior.

**Architecture:** Replace rigid token budgets with adaptive sufficiency judging, flat importance decay with per-category salience ranking, blind memory loading with retrieval routing, and several hardcoded proactive rules with a single LLM-judged trigger. All changes are additive to existing code — no database schema changes needed.

**Tech Stack:** TypeScript, SQLite (better-sqlite3), Claude Agent SDK, Hono HTTP API

---

## File Structure

| File | Action | Responsibility |
|------|--------|---------------|
| `src/core/memory/retrieval-router.ts` | CREATE | LLM-based "do I need memory?" gate before context loading |
| `src/core/memory/sufficiency-judge.ts` | CREATE | LLM-based "do I have enough context?" check at each retrieval tier |
| `src/core/memory/salience-ranker.ts` | CREATE | `salience = textMatch × reinforcement × recencyDecay` with per-category half-life |
| `src/core/memory/context-assembler.ts` | MODIFY | Integrate salience ranker + sufficiency judge into packet assembly |
| `src/core/agents/chat-agent.ts` | MODIFY | Add retrieval routing before context loading |
| `src/core/agents/base-agent.ts` | MODIFY | Add optional retrieval routing hook |
| `src/core/proactive/engine.ts` | MODIFY | Replace 3 low-value built-in rules with single LLM-judged rule |
| `src/core/proactive/types.ts` | MODIFY | Add LLM-judged rule type |
| `src/shared/knowledge-types.ts` | MODIFY | Add SalienceConfig, SufficiencyResult types |
| `src/core/bootstrap.ts` | MODIFY | Wire new components into DI |

---

## Task 1: Salience Ranking Algorithm

Replace flat `importance * 0.95` decay with memU's salience formula:
`salience = textRelevance × reinforcementWeight × recencyDecay`

Where recencyDecay has a configurable half-life per category (default 7 days for preferences, 1 day for ephemeral facts).

**Files:**
- Create: `src/core/memory/salience-ranker.ts`
- Modify: `src/shared/knowledge-types.ts`
- Modify: `src/core/storage/knowledge-store.ts`
- Modify: `src/core/memory/context-assembler.ts`

- [ ] **Step 1: Add types to knowledge-types.ts**

Add after the `ContextPacket` interface (line ~110):

```typescript
// ── Salience Configuration ──────────────────────────────────────

export interface SalienceConfig {
  /** Half-life in milliseconds for recency decay. Default: 7 days. */
  recencyHalfLifeMs: number;
  /** Weight multiplier for reinforcement count. Default: 0.1 per reinforcement. */
  reinforcementWeight: number;
  /** Minimum salience score to include in results. Default: 0.05. */
  minSalience: number;
}

export const DEFAULT_SALIENCE_CONFIG: SalienceConfig = {
  recencyHalfLifeMs: 7 * 24 * 60 * 60_000, // 7 days
  reinforcementWeight: 0.1,
  minSalience: 0.05,
};

/** Per-type salience overrides — ephemeral types decay faster. */
export const TYPE_SALIENCE_OVERRIDES: Partial<Record<KnowledgeItemType, Partial<SalienceConfig>>> = {
  fact: { recencyHalfLifeMs: 30 * 24 * 60 * 60_000 },      // 30 days — facts are durable
  preference: { recencyHalfLifeMs: 14 * 24 * 60 * 60_000 }, // 14 days
  pattern: { recencyHalfLifeMs: 14 * 24 * 60 * 60_000 },    // 14 days
  decision: { recencyHalfLifeMs: 7 * 24 * 60 * 60_000 },    // 7 days
  relationship: { recencyHalfLifeMs: 21 * 24 * 60 * 60_000 }, // 21 days
  skill: { recencyHalfLifeMs: 30 * 24 * 60 * 60_000 },      // 30 days
};
```

- [ ] **Step 2: Create salience-ranker.ts**

```typescript
// src/core/memory/salience-ranker.ts
import type { KnowledgeItem, SalienceConfig } from '../../shared/knowledge-types';
import { DEFAULT_SALIENCE_CONFIG, TYPE_SALIENCE_OVERRIDES } from '../../shared/knowledge-types';

/**
 * SalienceRanker — ports memU's salience formula to TypeScript.
 *
 * salience = textRelevance × reinforcementFactor × recencyDecay
 *
 * textRelevance: 0-1 based on FTS keyword overlap (from KnowledgeStore.searchItems)
 * reinforcementFactor: 1.0 + (reinforcementCount × weight), capped at 3.0
 * recencyDecay: 0.5^(age / halfLife) — exponential decay with configurable half-life
 */
export class SalienceRanker {
  constructor(private config: SalienceConfig = DEFAULT_SALIENCE_CONFIG) {}

  /**
   * Compute salience score for a single item.
   * @param item The knowledge item to score
   * @param textRelevance 0-1 relevance score from search (1.0 if no query context)
   * @param nowMs Current timestamp in ms
   */
  scoreItem(item: KnowledgeItem, textRelevance: number, nowMs: number = Date.now()): number {
    const typeConfig = this._getTypeConfig(item.type);

    // Reinforcement factor: more reinforcements = more important, capped at 3x
    const reinforcementFactor = Math.min(3.0,
      1.0 + item.reinforcementCount * typeConfig.reinforcementWeight
    );

    // Recency decay: exponential decay based on time since last reinforcement
    const ageMs = nowMs - item.lastReinforced;
    const recencyDecay = Math.pow(0.5, ageMs / typeConfig.recencyHalfLifeMs);

    return textRelevance * reinforcementFactor * recencyDecay;
  }

  /**
   * Rank a list of items by salience, filtering below minimum threshold.
   * @param items Items to rank
   * @param textRelevances Map of item.id -> textRelevance score (missing = 1.0)
   * @param nowMs Current timestamp
   */
  rankItems(
    items: KnowledgeItem[],
    textRelevances: Map<string, number> = new Map(),
    nowMs: number = Date.now(),
  ): Array<{ item: KnowledgeItem; salience: number }> {
    const typeConfig = this.config;

    return items
      .map(item => ({
        item,
        salience: this.scoreItem(item, textRelevances.get(item.id) ?? 1.0, nowMs),
      }))
      .filter(entry => entry.salience >= typeConfig.minSalience)
      .sort((a, b) => b.salience - a.salience);
  }

  private _getTypeConfig(type: string): SalienceConfig {
    const override = TYPE_SALIENCE_OVERRIDES[type as keyof typeof TYPE_SALIENCE_OVERRIDES];
    if (!override) return this.config;
    return { ...this.config, ...override };
  }
}
```

- [ ] **Step 3: Integrate salience ranker into ContextAssembler**

In `context-assembler.ts`, replace the flat `importance` sort (lines 250-260) with salience ranking.

Replace the item collection block (lines 231-260):

```typescript
// OLD: Items from relevant categories sorted by importance
// NEW: Items from relevant categories ranked by salience

const ranker = new SalienceRanker();
const candidateItems: KnowledgeItem[] = [];

// Gather candidate items from relevant categories
for (const cat of relevantCategories) {
  for (const itemId of cat.itemIds) {
    if (itemIdSet.has(itemId)) continue;
    const item = this.knowledgeStore.getItem(itemId);
    if (item) {
      candidateItems.push(item);
      itemIdSet.add(itemId);
    }
  }
}

// Add top items by importance as additional candidates
const topItems = this.knowledgeStore.listByImportance(MAX_ITEMS_PER_PACKET * 2);
for (const item of topItems) {
  if (itemIdSet.has(item.id)) continue;
  candidateItems.push(item);
  itemIdSet.add(item.id);
}

// Rank all candidates by salience and take top N
const ranked = ranker.rankItems(candidateItems);
const collectedItems = ranked
  .slice(0, MAX_ITEMS_PER_PACKET)
  .map(r => r.item);
```

- [ ] **Step 4: Replace flat decay in KnowledgeStore.evaluateTriggers**

In `knowledge-store.ts` line 477, the flat `salience * 0.95` decay becomes per-category recency-aware:

Replace the decay line:
```typescript
// OLD: let salience = cat.salience * 0.95;
// NEW: Use exponential decay based on time since last active
const ageMs = now - cat.lastActive;
const halfLife = 24 * 60 * 60_000; // 1 day for category salience
let salience = cat.salience * Math.pow(0.5, ageMs / halfLife);
```

- [ ] **Step 5: Verify build compiles**

Run: `npx tsc --noEmit`
Expected: No errors

- [ ] **Step 6: Commit**

```bash
git add src/core/memory/salience-ranker.ts src/shared/knowledge-types.ts src/core/memory/context-assembler.ts src/core/storage/knowledge-store.ts
git commit -m "feat(memory): port memU salience ranking — per-type decay, reinforcement weighting"
```

---

## Task 2: Retrieval Router

Add an LLM gate that decides whether memory retrieval is needed at all before the chat agent loads context. Simple greetings, general knowledge questions, and follow-up commands skip memory loading entirely.

**Files:**
- Create: `src/core/memory/retrieval-router.ts`
- Modify: `src/core/agents/chat-agent.ts`
- Modify: `src/core/bootstrap.ts`

- [ ] **Step 1: Create retrieval-router.ts**

```typescript
// src/core/memory/retrieval-router.ts

/**
 * RetrievalRouter — LLM-based gate that decides if memory retrieval is needed.
 *
 * Ported from memU's route_intention step. Uses a cheap, fast LLM call to
 * classify user input as RETRIEVE or NO_RETRIEVE before the expensive
 * context assembly runs.
 *
 * NO_RETRIEVE triggers: greetings, general knowledge, follow-up commands,
 * simple tool invocations, directive matches.
 *
 * RETRIEVE triggers: questions about past events, personal preferences,
 * project status, people, decisions, anything referencing "we discussed",
 * "last time", "remember when".
 */

export type RetrievalDecision = 'retrieve' | 'no-retrieve';

export interface RetrievalRouterDeps {
  queryFn: (system: string, user: string) => Promise<string>;
}

const ROUTER_SYSTEM_PROMPT = `You are a retrieval router. Given a user message, decide if it requires searching the user's personal memory/knowledge base.

Reply with EXACTLY one word: RETRIEVE or NO_RETRIEVE

RETRIEVE when the message:
- References past events, conversations, or decisions ("what did we decide", "last time", "remember")
- Asks about people, projects, or relationships ("who is", "what's the status of")
- Asks about preferences or patterns ("do I usually", "how do I like")
- Needs personalized context to answer well
- References specific work items, tickets, or meetings

NO_RETRIEVE when the message:
- Is a greeting or small talk ("hello", "how are you", "good morning")
- Is general knowledge ("what is a REST API", "explain async/await")
- Is a direct command ("send an email to...", "create a Jira ticket")
- Is a follow-up to the immediately preceding message ("yes", "do it", "go ahead")
- Is a tool/directive invocation ("check my calendar", "search Jira for...")`;

export class RetrievalRouter {
  private _queryFn: (system: string, user: string) => Promise<string>;

  /** Cache recent decisions to avoid redundant LLM calls within a conversation turn. */
  private _cache = new Map<string, { decision: RetrievalDecision; timestamp: number }>();
  private readonly _cacheTtlMs = 30_000; // 30s

  constructor(deps: RetrievalRouterDeps) {
    this._queryFn = deps.queryFn;
  }

  /**
   * Decide if memory retrieval is needed for this message.
   * Fast path: heuristic check first. LLM call only for ambiguous cases.
   */
  async route(message: string): Promise<RetrievalDecision> {
    // Fast path: obvious no-retrieve patterns
    const trimmed = message.trim().toLowerCase();
    if (this._isObviousNoRetrieve(trimmed)) return 'no-retrieve';

    // Fast path: obvious retrieve patterns
    if (this._isObviousRetrieve(trimmed)) return 'retrieve';

    // Check cache
    const cached = this._cache.get(trimmed);
    if (cached && (Date.now() - cached.timestamp) < this._cacheTtlMs) {
      return cached.decision;
    }

    // LLM decision for ambiguous cases
    try {
      const response = await this._queryFn(ROUTER_SYSTEM_PROMPT, message);
      const decision: RetrievalDecision =
        response.trim().toUpperCase().includes('NO_RETRIEVE') ? 'no-retrieve' : 'retrieve';

      this._cache.set(trimmed, { decision, timestamp: Date.now() });

      // Evict old cache entries
      if (this._cache.size > 100) {
        const cutoff = Date.now() - this._cacheTtlMs;
        for (const [key, val] of this._cache) {
          if (val.timestamp < cutoff) this._cache.delete(key);
        }
      }

      return decision;
    } catch {
      // On LLM failure, default to retrieve (safe fallback)
      return 'retrieve';
    }
  }

  private _isObviousNoRetrieve(msg: string): boolean {
    // Greetings
    if (/^(hi|hello|hey|good\s*(morning|afternoon|evening)|sup|yo)\b/.test(msg)) return true;
    // Affirmations / follow-ups
    if (/^(yes|no|ok|sure|go ahead|do it|thanks|thank you|got it|sounds good)\b/.test(msg)) return true;
    // Very short messages (< 4 words)
    if (msg.split(/\s+/).length < 4 && !msg.includes('?')) return true;
    return false;
  }

  private _isObviousRetrieve(msg: string): boolean {
    // Explicit memory references
    if (/\b(remember|recall|last time|we discussed|we decided|previously|earlier today)\b/.test(msg)) return true;
    // People/project queries
    if (/\b(who is|what('s| is) the status|how('s| is) the project)\b/.test(msg)) return true;
    // Preference queries
    if (/\b(do i (usually|prefer|like)|how do i)\b/.test(msg)) return true;
    return false;
  }
}
```

- [ ] **Step 2: Integrate into ChatAgent**

In `chat-agent.ts`, add a `retrievalRouter` dependency and use it before the LLM path. Add a new constructor parameter and modify `handleMessage` / `streamChat`:

After line 50, add:
```typescript
private readonly retrievalRouter: RetrievalRouter | null;
```

Update constructor signature to accept optional `retrievalRouter`:
```typescript
constructor(deps: BaseAgentDeps, directives: DirectiveRegistry, retrievalRouter?: RetrievalRouter) {
  super(deps);
  this.directives = directives;
  this.retrievalRouter = retrievalRouter ?? null;
  // ... existing bus subscription
}
```

In `buildContextSections()`, add a `_skipMemoryLoading` flag:
```typescript
private _skipMemoryLoading = false;

protected override buildContextSections(): ContextSection[] {
  const sections: ContextSection[] = [];

  if (!this._skipMemoryLoading) {
    // Priority 0: Memory blocks this agent can read
    const blocks = this.memoryBlocks.getAgentBlocks(this.agentId);
    for (const block of blocks) {
      if (!block.value) continue;
      const priority = this._blockPriority(block.label);
      const content = `[${block.label}] ${block.description}\n${block.value}`;
      sections.push({
        label: `memory:${block.label}`,
        content,
        tokens: estimateTokens(content),
        priority,
      });
    }
  }

  // ... rest of sections (chat history, reports, etc. — always included)
```

In `handleMessage()` and `streamChat()`, before the LLM path:
```typescript
// Retrieval routing — skip memory loading for simple messages
if (this.retrievalRouter) {
  const decision = await this.retrievalRouter.route(text);
  this._skipMemoryLoading = decision === 'no-retrieve';
  if (decision === 'no-retrieve') {
    this.observe('Retrieval router: NO_RETRIEVE', JSON.stringify({ input: text.slice(0, 100) }),
      'Message classified as not needing memory context — skipping block loading');
  }
}
```

- [ ] **Step 3: Wire in bootstrap.ts**

In the bootstrap function, after creating the ChatAgent, create and inject the RetrievalRouter. The router needs a cheap query function — use the same Claude Agent SDK with Haiku:

```typescript
// In bootstrap.ts, after ChatAgent creation
import { RetrievalRouter } from './memory/retrieval-router';

const retrievalRouter = new RetrievalRouter({
  queryFn: async (system: string, user: string) => {
    // Use a lightweight query for routing decisions
    const response = await chatAgent.query(
      `${system}\n\nUser message: ${user}`,
      { tools: false, model: 'claude-haiku-4-5-20251001', maxTokens: 10 }
    );
    return response;
  },
});
```

Note: The actual wiring will pass the router to ChatAgent constructor. See Task 5 for full bootstrap integration.

- [ ] **Step 4: Verify build compiles**

Run: `npx tsc --noEmit`
Expected: No errors

- [ ] **Step 5: Commit**

```bash
git add src/core/memory/retrieval-router.ts src/core/agents/chat-agent.ts
git commit -m "feat(memory): add retrieval router — LLM gate skips memory for simple messages"
```

---

## Task 3: Sufficiency Judge

Replace the rigid `TARGET_PACKET_TOKENS = 6000` limit with an adaptive sufficiency check. After assembling category-level context, ask a cheap LLM: "Is this enough to answer, or do you need more detail?" If ENOUGH, skip item-level retrieval entirely.

**Files:**
- Create: `src/core/memory/sufficiency-judge.ts`
- Modify: `src/shared/knowledge-types.ts`
- Modify: `src/core/memory/context-assembler.ts`

- [ ] **Step 1: Add SufficiencyResult type to knowledge-types.ts**

```typescript
// Add after SalienceConfig types

export type SufficiencyVerdict = 'enough' | 'more';

export interface SufficiencyResult {
  verdict: SufficiencyVerdict;
  reason: string;
}
```

- [ ] **Step 2: Create sufficiency-judge.ts**

```typescript
// src/core/memory/sufficiency-judge.ts

import type { SufficiencyResult, SufficiencyVerdict, KnowledgeCategory, KnowledgeItem } from '../../shared/knowledge-types';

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
```

- [ ] **Step 3: Integrate into ContextAssembler**

In `context-assembler.ts`, after category selection (line ~230) and before item collection, add a sufficiency check. The assembler already has a tick cycle — we add the judge as an optional dependency.

Add constructor parameter:
```typescript
import { SufficiencyJudge } from './sufficiency-judge';

// Add to constructor
constructor(
  private readonly knowledgeStore: KnowledgeStore,
  private readonly persistentStore: PersistentStore,
  private readonly workingMemory: WorkingMemory,
  private readonly memoryBlocks: MemoryBlockManager,
  private readonly observationLog: ObservationLog,
  private readonly sufficiencyJudge?: SufficiencyJudge,
) {
```

In `_assembleForAgent`, after category selection and before item collection:
```typescript
// Sufficiency check: do we need item-level detail?
let skipItemRetrieval = false;
if (this.sufficiencyJudge && relevantCategories.length >= 2) {
  const result = await this.sufficiencyJudge.judge(
    relevantCategories,
    agentId === 'memory' || agentId === 'listener' ? 'background-tick' : 'context-assembly',
  );
  if (result.verdict === 'enough') {
    skipItemRetrieval = true;
  }
}

// Only collect items if sufficiency check says MORE (or no judge present)
const collectedItems: KnowledgeItem[] = [];
if (!skipItemRetrieval) {
  // ... existing item collection + salience ranking code
}
```

- [ ] **Step 4: Verify build compiles**

Run: `npx tsc --noEmit`
Expected: No errors

- [ ] **Step 5: Commit**

```bash
git add src/core/memory/sufficiency-judge.ts src/shared/knowledge-types.ts src/core/memory/context-assembler.ts
git commit -m "feat(memory): add sufficiency judge — adaptive early-stop for context assembly"
```

---

## Task 4: Simplify Proactive Engine

Replace 3 low-signal built-in rules (Periodic Check-In, Transcript Awareness, Knowledge Milestone) with a single LLM-judged "contextual awareness" rule. This removes ~120 lines of hardcoded condition/action logic and replaces it with one LLM call that decides what (if anything) to proactively say.

**Files:**
- Modify: `src/core/proactive/types.ts`
- Modify: `src/core/proactive/engine.ts`

- [ ] **Step 1: Add LLM-judged rule type to types.ts**

After line 7, update `ProactiveRuleType`:
```typescript
export type ProactiveRuleType = 'deterministic' | 'declarative' | 'llm-judged';
```

Add to `ProactiveState` (after `soulUpdateCount` line ~84):
```typescript
/** Categories available in the knowledge store. */
knowledgeCategorySummaries: string[];
```

- [ ] **Step 2: Remove 3 built-in rules from engine.ts**

Delete the following rule registration blocks from `_registerBuiltinRules()`:
- `builtin-periodic-checkin` (lines ~524-553) — Low signal. "30 minutes into session, X agents healthy" adds no value.
- `builtin-transcript-awareness` (lines ~557-598) — Replaced by LLM-judged rule that understands context better.
- `builtin-knowledge-milestone` (lines ~655-674) — Noise. Steve doesn't need to know "5 items extracted".

- [ ] **Step 3: Add single LLM-judged contextual awareness rule**

Replace the three deleted rules with one LLM-judged rule. Add this at the end of `_registerBuiltinRules()`:

```typescript
// Rule: LLM-Judged Contextual Awareness
// Replaces: Periodic Check-In, Transcript Awareness, Knowledge Milestone
// One LLM call decides what (if anything) to proactively surface.
this._addBuiltinRule({
  id: 'builtin-contextual-awareness',
  name: 'Contextual Awareness',
  description: 'LLM-judged rule that evaluates the full session context and decides if anything is worth proactively surfacing. Replaces 3 separate hardcoded rules with a single intelligent decision.',
  priority: 15,
  cooldownMs: 5 * 60_000, // 5 min cooldown
  conditionFn: (state) => {
    // Only fire when there's meaningful context to reason about
    if (state.sessionDurationMs < 3 * 60_000) return false; // Need 3+ min of session
    if (!state.isListening && state.transcriptLength < 100) return false; // Need some activity
    return true;
  },
  actionFn: async (ctx) => {
    const isMature = this.isMature(ctx.state);

    // Build a concise context snapshot for the LLM
    const snapshot = [
      `Session: ${Math.round(ctx.state.sessionDurationMs / 60_000)}min`,
      `Listening: ${ctx.state.isListening}`,
      `Transcript length: ${ctx.state.transcriptLength} chars`,
      ctx.state.screenContextSummary ? `Screen: ${ctx.state.screenContextSummary.slice(0, 100)}` : null,
      ctx.state.screenEntities.length > 0 ? `Entities: ${ctx.state.screenEntities.join(', ')}` : null,
      ctx.state.recentTranscript ? `Recent speech: "${ctx.state.recentTranscript.slice(-200)}"` : null,
      `Knowledge items: ${ctx.state.knowledgeItemCount}`,
      ctx.state.knowledgeCategorySummaries.length > 0
        ? `Knowledge areas: ${ctx.state.knowledgeCategorySummaries.slice(0, 5).join(', ')}`
        : null,
      `Maturity: ${isMature ? 'mature' : 'learning'}`,
    ].filter(Boolean).join('\n');

    const systemPrompt = `You are Prism's proactive awareness system. Given a session context snapshot, decide if there is something genuinely worth surfacing to Steve RIGHT NOW.

Rules:
- Only surface if the information is ACTIONABLE or SURPRISING
- Never surface status updates ("X agents healthy" — he can see the dashboard)
- Never surface raw counts ("5 items extracted" — meaningless)
- DO surface if: Steve is talking about something you have relevant knowledge about, a meeting is coming up, you notice a contradiction in what he's saying vs what you know, or you can offer specific help
- ${isMature ? 'You are mature — you have enough data to make specific offers.' : 'You are still learning — only observe, ask what would be helpful.'}

If nothing is worth surfacing, reply with exactly: SILENT
If something is worth surfacing, reply with the message to show Steve (1-3 sentences, natural tone).`;

    try {
      // Use the bus to query — this goes through the chat agent's LLM
      // For now, we emit the decision and let the action handler route it
      ctx.postBus('proactive-llm-judge', { snapshot, systemPrompt });
      ctx.log('Contextual awareness evaluated', snapshot.slice(0, 200));
      return { success: true, detail: 'LLM-judged contextual awareness evaluated' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, detail: `LLM judge error: ${msg}` };
    }
  },
});
```

- [ ] **Step 4: Verify build compiles**

Run: `npx tsc --noEmit`
Expected: No errors

- [ ] **Step 5: Commit**

```bash
git add src/core/proactive/engine.ts src/core/proactive/types.ts
git commit -m "feat(proactive): replace 3 hardcoded rules with single LLM-judged contextual awareness"
```

---

## Task 5: Bootstrap Wiring

Wire all new components into the dependency injection chain in bootstrap.ts.

**Files:**
- Modify: `src/core/bootstrap.ts`

- [ ] **Step 1: Import new modules**

Add imports at the top of bootstrap.ts:
```typescript
import { SalienceRanker } from './memory/salience-ranker';
import { RetrievalRouter } from './memory/retrieval-router';
import { SufficiencyJudge } from './memory/sufficiency-judge';
```

- [ ] **Step 2: Create instances and wire into existing constructors**

In the bootstrap function, after KnowledgeStore creation but before ContextAssembler:

```typescript
// Lightweight query function for routing/judging (uses Haiku for speed)
const lightweightQuery = async (system: string, user: string): Promise<string> => {
  // Re-use the existing Agent SDK query mechanism via a minimal agent call
  const queryFn = await getQueryFn();
  let result = '';
  for await (const msg of queryFn({
    prompt: user,
    options: {
      model: 'claude-haiku-4-5-20251001',
      systemPrompt: system,
      pathToClaudeCodeExecutable: claudeCliPath,
      permissionMode: 'bypassPermissions',
      persistSession: false,
      cwd: agentCwd,
      env: safeEnv,
      tools: [],
      settingSources: [],
      maxTurns: 1,
    },
  })) {
    if (msg.type === 'assistant') {
      const content = (msg as any).message?.content || [];
      for (const block of content) {
        if (block.type === 'text') result += block.text;
      }
    }
  }
  return result;
};

const sufficiencyJudge = new SufficiencyJudge({ queryFn: lightweightQuery });
const retrievalRouter = new RetrievalRouter({ queryFn: lightweightQuery });
```

Pass `sufficiencyJudge` to ContextAssembler constructor.
Pass `retrievalRouter` to ChatAgent constructor.

- [ ] **Step 3: Update ProactiveState builder to include knowledgeCategorySummaries**

Find the `getState()` function in bootstrap.ts that builds ProactiveState. Add:
```typescript
knowledgeCategorySummaries: knowledgeStore.listCategories(10).map(c => c.name),
```

- [ ] **Step 4: Verify build compiles**

Run: `npx tsc --noEmit`
Expected: No errors

- [ ] **Step 5: Commit**

```bash
git add src/core/bootstrap.ts
git commit -m "feat(bootstrap): wire salience ranker, retrieval router, sufficiency judge into DI"
```

---

## Task 6: Final Integration Test

Verify the full system works end-to-end by running the dev build and checking the dashboard.

- [ ] **Step 1: Full TypeScript check**

Run: `npx tsc --noEmit`
Expected: Clean compilation

- [ ] **Step 2: Dev build**

Run: `npm run dev`
Expected: Electron launches, agents start, no console errors

- [ ] **Step 3: Verify ContextAssembler ticks show salience scores**

Check console for `[ContextAssembler]` logs. Verify items are sorted by salience, not flat importance.

- [ ] **Step 4: Verify retrieval routing skips memory for greetings**

In the chat, type "hello" — check observation log for "Retrieval router: NO_RETRIEVE".
Then type "what did we decide about the auth flow?" — check for normal memory loading.

- [ ] **Step 5: Verify proactive engine has 7 rules (was 9)**

Check dashboard > Proactive Rules. Should show:
- Auto Digest (kept)
- Meeting Prep Alert (kept)
- Cortex Insight Processing (kept)
- Agent Health Alert (kept)
- Startup Greeting (kept)
- Deep Activity Awareness (kept)
- Contextual Awareness (NEW — replaces 3 old rules)

- [ ] **Step 6: Final commit**

```bash
git add -A
git commit -m "feat(memory): complete memU algorithm port — salience ranking, retrieval routing, sufficiency judging, simplified proactive engine"
```
