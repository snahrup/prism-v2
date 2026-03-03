// ── SummaryAgent — session summarization and digest generation ──────
//
// Generates comprehensive session digests on stop or every 30 minutes.
// Reads from transcript_summary, meeting_context, action_items,
// decisions_made, and chat_context blocks. Writes to the digest block.
// Saves digest to session store for persistence.
//
// Model: Haiku 4.5 — cheapest option, runs infrequently, just summarizing.
// Tools: NONE. Pure text-in, text-out.
// Turns: 1. Single-shot summarization.
// Session persistence: false — no need to carry state across invocations.

import type { AgentId } from '../../shared/agent-types';
import { BaseAgent, type BaseAgentDeps } from './base-agent';
import { type ContextSection, estimateTokens } from './context-budget';

// ── Digest Output Types ───────────────────────────────────────

export interface DigestResult {
  decisions: string[];
  actionItems: string[];
  keyQuotes: string[];
  contextUpdates: string[];
  connectionsAndPatterns: string[];
  rawText: string;
  timestamp: number;
}

// ── Digest Instructions ───────────────────────────────────────

const DIGEST_INSTRUCTIONS = `Analyze the following session data and produce a structured summary.
The input includes memory blocks from various agents — transcript summaries, meeting context,
chat conversations, action items, and decisions made during the session.

Generate a comprehensive session digest in this exact format:

## Session Digest
[2-3 paragraph summary of what happened — conversations, decisions, key moments]

## Key Decisions
[Bullet list of every decision made or discussed, with context]

## Action Items
[Bullet list with owners and deadlines if mentioned]

## Context Updates
For each piece of new information that should be remembered:
- NEW: [new fact/context to remember]
- UPDATE: [existing info that needs updating — old value -> new value]
- CONTRADICTION: [something that contradicts existing context — flag both versions]

## Connections & Patterns
[Things you noticed connecting different conversations, recurring themes, emerging patterns]

## Notable Quotes
[Notable quotes with speaker attribution if available]

Be specific and actionable. Reference actual content from the blocks.
Do NOT pad with generic statements. If a section is empty, omit it entirely.`;

// ── SummaryAgent ──────────────────────────────────────────────

export class SummaryAgent extends BaseAgent {
  readonly agentId: AgentId = 'summary';
  readonly agentLabel = 'Summary Agent';
  readonly model = 'claude-haiku-4-5-20251001';
  readonly maxTurns = 1;
  readonly persistSession = false;

  // ── Periodic timer ──────────────────────────────────────
  private _intervalHandle: ReturnType<typeof setInterval> | null = null;
  private _lastDigestTime = 0;

  /** Default interval: 30 minutes */
  static readonly DIGEST_INTERVAL_MS = 30 * 60_000;

  constructor(deps: BaseAgentDeps) {
    super(deps);
  }

  // ── Lifecycle ────────────────────────────────────────────

  /**
   * Start the periodic digest timer.
   * First digest after 30 min, then every 30 min.
   */
  start(intervalMs = SummaryAgent.DIGEST_INTERVAL_MS): void {
    if (this._intervalHandle) return;

    this.observe(
      'Starting periodic digest generation',
      JSON.stringify({ intervalMs }),
      'Summary agent activated — will generate digests on a timer and on session stop',
    );

    this._intervalHandle = setInterval(() => {
      this.generateDigest().catch((err) => {
        this.observe(
          'Periodic digest failed',
          err instanceof Error ? err.message : String(err),
          'Scheduled digest generation encountered an error',
        );
      });
    }, intervalMs);

    this.setStatus('healthy');
  }

  /** Stop the periodic timer. */
  stop(): void {
    if (this._intervalHandle) {
      clearInterval(this._intervalHandle);
      this._intervalHandle = null;
    }
    this.abort();
    this.observe('Stopped', '', 'Summary agent deactivated');
  }

  // ── Primary Method: Generate Digest ──────────────────────

  /**
   * Generate a session digest from current memory block state.
   * Reads all accessible blocks, sends to Haiku for summarization,
   * writes result to the digest block, and posts report to bus.
   *
   * @param sessionId Optional session ID for persistence. If not provided,
   *                  generates one from current timestamp.
   * @returns The parsed digest result, or null on failure.
   */
  async generateDigest(sessionId?: string): Promise<DigestResult | null> {
    const effectiveSessionId = sessionId ?? `session-${Date.now()}`;

    this.observe(
      'Generating session digest',
      JSON.stringify({ sessionId: effectiveSessionId }),
      'Summarizing current session state from all readable memory blocks',
    );

    try {
      // Build the prompt from current block state
      const prompt = this._buildDigestPrompt();

      // Query Claude (single turn, no tools)
      const response = await this.query(prompt, {
        tools: false,
        maxTokens: 3000,
      });

      // Parse structured sections
      const digest = this._parseDigest(response);

      // Write to digest block
      this.writeBlock(
        'digest',
        response,
        `Session digest generated at ${new Date().toLocaleString('en-US', { timeZone: 'America/New_York' })}`,
      );

      this._lastDigestTime = Date.now();

      // Post report to bus
      this.postReport({
        kind: 'digest-report' as const,
        sessionId: effectiveSessionId,
        digest: response,
        contextUpdates: digest.contextUpdates.length > 0
          ? digest.contextUpdates.join('\n')
          : undefined,
        timestamp: Date.now(),
      });

      this.observe(
        `Digest generated (${response.length} chars)`,
        JSON.stringify({
          sessionId: effectiveSessionId,
          decisions: digest.decisions.length,
          actionItems: digest.actionItems.length,
          contextUpdates: digest.contextUpdates.length,
          keyQuotes: digest.keyQuotes.length,
        }),
        'Session digest successfully generated and written to digest block',
      );

      return digest;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      this.observe(
        'Digest generation failed',
        errorMsg,
        'Could not generate session digest — will retry on next interval',
      );
      this.observationLog.failure(
        this.agentId,
        errorMsg,
        `Digest generation failed for session ${effectiveSessionId}`,
      );
      return null;
    }
  }

  // ── System Prompt ────────────────────────────────────────

  buildSystemPrompt(): string {
    const now = new Date();
    const timestamp = now.toLocaleString('en-US', {
      timeZone: 'America/New_York',
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });

    return `You are Prism's Summary Agent, generating a session digest.
Current time: ${timestamp}

IMPORTANT:
- Do NOT attempt to use any tools. Respond with text ONLY.
- Do NOT write any code.
- Be SPECIFIC — reference actual content from the session blocks.
- If a section would be empty, OMIT it entirely.

${DIGEST_INSTRUCTIONS}`;
  }

  // ── Context Sections ─────────────────────────────────────

  /**
   * All readable blocks at priority 0 (must include).
   * The summary agent's whole job depends on having full context.
   */
  protected buildContextSections(): ContextSection[] {
    const sections: ContextSection[] = [];

    // Priority 0: Core session blocks (MUST include — this is what we're summarizing)
    const coreBlocks = [
      'transcript_summary',
      'meeting_context',
      'action_items',
      'decisions_made',
      'chat_context',
    ];

    for (const label of coreBlocks) {
      const value = this.readBlock(label);
      if (value) {
        sections.push({
          label: `block:${label}`,
          content: value,
          tokens: estimateTokens(value),
          priority: 0,
        });
      }
    }

    // Priority 1: Supporting context
    const supportingBlocks = [
      'user_profile',
      'active_projects',
      'people_network',
      'screen_context',
    ];

    for (const label of supportingBlocks) {
      const value = this.readBlock(label);
      if (value) {
        sections.push({
          label: `block:${label}`,
          content: value,
          tokens: estimateTokens(value),
          priority: 1,
        });
      }
    }

    // Priority 2: Strategic context (nice to have, can drop)
    const strategicBlocks = [
      'strategic_insights',
      'open_questions',
      'calendar_awareness',
      'communication_threads',
    ];

    for (const label of strategicBlocks) {
      const value = this.readBlock(label);
      if (value) {
        sections.push({
          label: `block:${label}`,
          content: value,
          tokens: estimateTokens(value),
          priority: 2,
        });
      }
    }

    // Priority 3: Previous digest for continuity (droppable)
    const prevDigest = this.readBlock('digest');
    if (prevDigest) {
      sections.push({
        label: 'previous_digest',
        content: prevDigest,
        tokens: estimateTokens(prevDigest),
        priority: 3,
      });
    }

    return sections;
  }

  // ── Private: Prompt Building ─────────────────────────────

  private _buildDigestPrompt(): string {
    const sections: string[] = [];

    // Transcript summary
    const transcript = this.readBlock('transcript_summary');
    if (transcript) {
      sections.push(`## Transcript Summary\n${transcript}`);
    }

    // Meeting context
    const meeting = this.readBlock('meeting_context');
    if (meeting) {
      sections.push(`## Meeting Context\n${meeting}`);
    }

    // Chat context
    const chat = this.readBlock('chat_context');
    if (chat) {
      sections.push(`## Chat Conversation\n${chat}`);
    }

    // Action items
    const actions = this.readBlock('action_items');
    if (actions) {
      sections.push(`## Action Items\n${actions}`);
    }

    // Decisions made
    const decisions = this.readBlock('decisions_made');
    if (decisions) {
      sections.push(`## Decisions Made\n${decisions}`);
    }

    // User profile for context
    const profile = this.readBlock('user_profile');
    if (profile) {
      sections.push(`## User Profile\n${profile}`);
    }

    // Active projects for context
    const projects = this.readBlock('active_projects');
    if (projects) {
      sections.push(`## Active Projects\n${projects}`);
    }

    // Screen context
    const screen = this.readBlock('screen_context');
    if (screen) {
      sections.push(`## Screen Context\n${screen}`);
    }

    if (sections.length === 0) {
      return 'No session data available. Generate a minimal digest noting that no activity was captured.';
    }

    sections.push('\nPlease generate the comprehensive session digest. Text only, no tools.');
    return sections.join('\n\n');
  }

  // ── Private: Response Parsing ────────────────────────────

  private _parseDigest(text: string): DigestResult {
    return {
      decisions: this._extractSection(text, 'Key Decisions'),
      actionItems: this._extractSection(text, 'Action Items'),
      keyQuotes: this._extractSection(text, 'Notable Quotes'),
      contextUpdates: this._extractSection(text, 'Context Updates'),
      connectionsAndPatterns: this._extractSection(text, 'Connections & Patterns'),
      rawText: text,
      timestamp: Date.now(),
    };
  }

  /**
   * Extract bullet items from a markdown section.
   * Handles: ## Header\n- item\n- item
   */
  private _extractSection(text: string, header: string): string[] {
    const regex = new RegExp(`## ${header}\\s*\\n([\\s\\S]*?)(?=\\n## |$)`, 'i');
    const match = text.match(regex);
    if (!match) return [];

    return match[1]
      .split('\n')
      .map((line) => line.replace(/^[-*\u2022]\s*/, '').trim())
      .filter(Boolean);
  }

  // ── Accessors ────────────────────────────────────────────

  get lastDigestTime(): number {
    return this._lastDigestTime;
  }
}
