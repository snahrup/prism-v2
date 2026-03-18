// ── ContextBudget — token-aware prompt assembly with priority-based trimming ──
//
// Design principles (from AutoGen, Letta, CAMEL-AI research):
//   1. Static prompt prefix at TOP (role definition, tool schemas)
//      — byte-identical across calls for KV-cache hit
//   2. Dynamic content at BOTTOM (memory blocks, transcript, history)
//      — changes every call
//   3. Never exceed budget — truncate/summarize before sending
//   4. Track token usage per section for observability

// ── Token Estimation ────────────────────────────────────────────

/** Soul documents use a special priority that is NEVER evicted (even below 0). */
export const SOUL_PRIORITY = -1;

/** Rough token estimation: ~4 chars per token for English text */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

// ── Types ───────────────────────────────────────────────────────

export interface ContextSection {
  label: string;
  content: string;
  tokens: number;
  priority: number; // 0 = must include, 1 = high, 2 = normal, 3 = can drop
}

export interface BuiltContext {
  systemPrompt: string;
  totalTokens: number;
  sections: Array<{
    label: string;
    tokens: number;
    included: boolean;
    trimmed: boolean;
  }>;
  warnings: string[];
}

// ── ContextBudget ───────────────────────────────────────────────

export class ContextBudget {
  private readonly maxTokens: number;
  private readonly reserveForResponse: number;
  private staticPrefix: string = '';
  private staticPrefixTokens: number = 0;

  constructor(config: { maxTokens: number; reserveForResponse?: number }) {
    this.maxTokens = config.maxTokens;
    this.reserveForResponse = config.reserveForResponse ?? 4096;
  }

  /** Set the static prefix (role + tools). Call once, cache result. */
  setStaticPrefix(prefix: string): void {
    this.staticPrefix = prefix;
    this.staticPrefixTokens = estimateTokens(prefix);
  }

  /** Get the current static prefix token count (for observability). */
  getStaticPrefixTokens(): number {
    return this.staticPrefixTokens;
  }

  /** Get the available token budget after prefix and response reserve. */
  getAvailableBudget(): number {
    return this.maxTokens - this.reserveForResponse - this.staticPrefixTokens;
  }

  /**
   * Build the final system prompt within budget.
   *
   * Sections are included in priority order until budget is exhausted.
   * Lower priority number = higher priority.
   *
   * Priority 0 sections are "must include" — they will be truncated
   * rather than dropped if budget is tight.
   *
   * Non-zero priority sections that don't fully fit will attempt to
   * include at 50% length before being dropped entirely.
   */
  build(sections: ContextSection[]): BuiltContext {
    const available = this.maxTokens - this.reserveForResponse - this.staticPrefixTokens;
    const sorted = [...sections].sort((a, b) => a.priority - b.priority);
    const included: ContextSection[] = [];
    const report: BuiltContext['sections'] = [];
    let used = 0;

    // Priority < 0 = soul document, absolutely never evicted or truncated
    const soulSections = sorted.filter(s => s.priority < 0);
    const regularSections = sorted.filter(s => s.priority >= 0);

    for (const section of soulSections) {
      included.push(section);
      used += section.tokens;
      report.push({ label: section.label, tokens: section.tokens, included: true, trimmed: false });
    }

    for (const section of regularSections) {
      if (section.priority === 0) {
        // Must include — truncate if needed but never drop
        const trimmed = used + section.tokens > available;
        if (trimmed) {
          const allowedTokens = Math.max(available - used, 200);
          const trimmedContent = section.content.slice(0, allowedTokens * 4);
          included.push({ ...section, content: trimmedContent, tokens: allowedTokens });
          used += allowedTokens;
        } else {
          included.push(section);
          used += section.tokens;
        }
        report.push({
          label: section.label,
          tokens: section.tokens,
          included: true,
          trimmed,
        });
      } else if (used + section.tokens <= available) {
        // Fits entirely — include as-is
        included.push(section);
        used += section.tokens;
        report.push({
          label: section.label,
          tokens: section.tokens,
          included: true,
          trimmed: false,
        });
      } else {
        // Doesn't fit — try to fit a truncated version (50% of content)
        const halfTokens = Math.floor(section.tokens / 2);
        if (used + halfTokens <= available && halfTokens > 100) {
          const trimmedContent = section.content.slice(0, halfTokens * 4);
          included.push({ ...section, content: trimmedContent, tokens: halfTokens });
          used += halfTokens;
          report.push({
            label: section.label,
            tokens: halfTokens,
            included: true,
            trimmed: true,
          });
        } else {
          // Drop entirely
          report.push({
            label: section.label,
            tokens: section.tokens,
            included: false,
            trimmed: false,
          });
        }
      }
    }

    // Assemble: static prefix + separator + dynamic sections (XML-tagged)
    const dynamicParts = included.map(
      (s) => `<${s.label}>\n${s.content}\n</${s.label}>`,
    );
    const systemPrompt =
      this.staticPrefix + '\n\n---\n\n' + dynamicParts.join('\n\n');

    return {
      systemPrompt,
      totalTokens: this.staticPrefixTokens + used,
      sections: report,
      warnings: report
        .filter((s) => !s.included)
        .map((s) => `Dropped section: ${s.label} (${s.tokens} tokens)`),
    };
  }
}
