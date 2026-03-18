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
