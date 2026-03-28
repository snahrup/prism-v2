// ── MemoryAgent — background intelligence optimizer (the brain of Prism) ──
//
// Letta-inspired sleep-time compute agent. Runs on a configurable interval
// (default 5 min) and during quiet periods. Consolidates memory blocks,
// scores importance with temporal decay, prunes stale entries,
// cross-references across blocks, and tracks hypotheses.
//
// This agent OWNS the most blocks of any agent:
//   user_profile, active_projects, people_network, decisions_made,
//   open_questions, calendar_awareness, communication_threads,
//   strategic_insights
//
// It can READ (but not write) blocks owned by other agents:
//   meeting_context, screen_context, transcript_summary, coaching,
//   action_items, chat_context, digest
//
// Design: Every modification is logged with reasoning. The observation log
// is the agent's accountability mechanism — act boldly, explain everything.

import type { AgentId } from '../../shared/agent-types';
import type { CortexHypothesis, HypothesisStatus } from '../../shared/types';
import type { PersistentStore } from '../storage/persistent-store';
import { BaseAgent, type BaseAgentDeps, type QueryOptions } from './base-agent';
import { type ContextSection, estimateTokens } from './context-budget';
import { KnowledgeStore } from '../storage/knowledge-store';
import { SOUL_UPDATE_PROMPT, ITEM_EXTRACTION_PROMPT, CATEGORY_FORMATION_PROMPT, getDefaultSoul } from '../memory/soul-prompts';
import type { SoulDocument, KnowledgeItem, ExtractionResult, CategoryFormationResult, KnowledgeCategory } from '../../shared/knowledge-types';

// ── Configuration ─────────────────────────────────────────────

/** Default interval between Memory Agent cycles (5 minutes). */
export const MEMORY_CYCLE_INTERVAL_MS = 5 * 60_000;

/** Minimum gap between runs (prevents trigger spam). */
const MIN_RUN_GAP_MS = 60_000;

/** Max consecutive stale skips before forcing a heartbeat run. */
const MAX_STALE_SKIPS = 3;

// ── Importance Scoring ────────────────────────────────────────

/**
 * Importance score with temporal decay. Memories lose relevance
 * exponentially over time unless reinforced.
 */
interface ScoredMemoryEntry {
  content: string;
  importance: number; // 0.0–1.0
  lastReinforced: number; // epoch ms
  source: string; // which block/source this came from
  tags: string[];
}

/**
 * Apply temporal decay to an importance score.
 * Half-life is ~24 hours. A memory scored 0.9 yesterday
 * will score ~0.45 today unless reinforced.
 */
function decayImportance(score: number, lastReinforced: number, now: number): number {
  const ageHours = (now - lastReinforced) / (60 * 60_000);
  const halfLifeHours = 24;
  const decayFactor = Math.pow(0.5, ageHours / halfLifeHours);
  return Math.max(0, Math.min(1, score * decayFactor));
}

/**
 * Fast non-crypto hash (djb2) for context staleness detection.
 */
function hashContext(text: string): number {
  let hash = 5381;
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  }
  return hash >>> 0;
}

/**
 * Strip volatile noise before hashing — timestamps, run IDs, etc.
 */
function normalizeForHash(text: string): string {
  return text
    .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[.\dZ]*/g, '')
    .replace(/\b1[6-9]\d{11}\b/g, '')
    .replace(/\d+\s*(minutes?|mins?|hours?|hrs?|seconds?|secs?)\s*ago/gi, '')
    .replace(/run-\d+-\w+/g, '');
}

// ── MemoryAgent ───────────────────────────────────────────────

export class MemoryAgent extends BaseAgent {
  readonly agentId: AgentId = 'memory';
  readonly agentLabel = 'Memory Agent';
  readonly model = 'claude-sonnet-4-6';
  readonly maxTurns = 5;
  readonly persistSession = true;

  // ── Cycle state ──────────────────────────────────────────
  private _intervalHandle: ReturnType<typeof setInterval> | null = null;
  private _initTimeout: ReturnType<typeof setTimeout> | null = null;
  private _isRunning = false;
  private _lastRunTime = 0;
  private _lastContextHash = 0;
  private _consecutiveStaleSkips = 0;
  private _cycleCount = 0;

  // ── Hypothesis tracking ──────────────────────────────────
  private _hypotheses: CortexHypothesis[] = [];

  // ── Importance scoring cache ─────────────────────────────
  private _importanceCache = new Map<string, ScoredMemoryEntry[]>();

  // ── Persistent store (for cortex insights/hypotheses) ──
  private _persistentStore: PersistentStore | null = null;

  // ── Knowledge store (for item extraction + soul updates) ──
  private _knowledgeStore: KnowledgeStore | null = null;

  constructor(deps: BaseAgentDeps, persistentStore?: PersistentStore) {
    super(deps);
    this._persistentStore = persistentStore ?? null;
  }

  /** Inject PersistentStore after construction (e.g. from bootstrap). */
  setPersistentStore(store: PersistentStore): void {
    this._persistentStore = store;
  }

  /** Inject knowledge store (called from bootstrap after both are created) */
  setKnowledgeStore(store: KnowledgeStore): void {
    this._knowledgeStore = store;
  }

  // ── Lifecycle ────────────────────────────────────────────

  /**
   * Start the background cycle timer.
   * First run after 90s (let boot settle), then every MEMORY_CYCLE_INTERVAL_MS.
   */
  start(intervalMs = MEMORY_CYCLE_INTERVAL_MS): void {
    if (this._intervalHandle) return;

    this.observe(
      'Starting background memory cycles',
      JSON.stringify({ intervalMs }),
      'Memory agent activated — will consolidate blocks, track hypotheses, and optimize memory on a timer',
    );

    // Initial delay: 90 seconds
    this._initTimeout = setTimeout(() => {
      this._initTimeout = null;
      this.runCycle().catch((err) => {
        this.observe(
          'Initial cycle failed',
          err instanceof Error ? err.message : String(err),
          'First post-boot cycle encountered an error — will retry on next interval',
        );
      });
    }, 90_000);

    this._intervalHandle = setInterval(() => {
      this.runCycle().catch((err) => {
        this.observe(
          'Scheduled cycle failed',
          err instanceof Error ? err.message : String(err),
          'Periodic cycle encountered an error — will retry next interval',
        );
      });
    }, intervalMs);

    this.setStatus('healthy');
  }

  /** Stop the background timer. */
  stop(): void {
    if (this._initTimeout) {
      clearTimeout(this._initTimeout);
      this._initTimeout = null;
    }
    if (this._intervalHandle) {
      clearInterval(this._intervalHandle);
      this._intervalHandle = null;
    }
    this.abort();
    this.observe('Stopped', '', 'Memory agent deactivated');
  }

  /** Manual trigger from UI. */
  async triggerManual(): Promise<{ success: boolean; reason?: string }> {
    const elapsed = Date.now() - this._lastRunTime;
    if (elapsed < MIN_RUN_GAP_MS) {
      return { success: false, reason: `Too soon — wait ${Math.ceil((MIN_RUN_GAP_MS - elapsed) / 1000)}s` };
    }
    await this.runCycle(true);
    return { success: true };
  }

  // ── Core Cycle ───────────────────────────────────────────

  /**
   * Main memory consolidation cycle. This is the heart of the Memory Agent.
   *
   * Steps:
   *  1. Read ALL blocks this agent owns + can read
   *  2. Read recent transcript summary, screen context, action items
   *  3. Aggregate external context (via readable blocks)
   *  4. Check for staleness (skip if nothing changed, unless forced or stale-limit hit)
   *  5. Send consolidated context to Claude for analysis
   *  6. Parse response: block updates, hypothesis updates, importance scores
   *  7. Apply block updates with mandatory observation logging
   *  8. Update hypotheses
   *  9. Post report to bus
   */
  async runCycle(forceRun = false): Promise<void> {
    if (this._isRunning) {
      this.observe('Cycle skipped — already running', '', 'Concurrent cycle prevention');
      return;
    }

    this._isRunning = true;
    this._lastRunTime = Date.now();
    this._cycleCount++;
    const cycleId = `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    try {
    // Knowledge extraction — every cycle
    await this.extractItems();

    // Soul update — every 3rd cycle (~15 min)
    if (this._cycleCount % 3 === 0) {
      await this.updateSoul();
    }

    // Category formation — every 5th cycle (~25 min)
    if (this._cycleCount % 5 === 0) {
      await this.formCategories();
    }

    this.observe(
      `Starting memory cycle #${this._cycleCount}`,
      JSON.stringify({ cycleId, forceRun }),
      'Periodic memory consolidation and intelligence optimization',
    );
      // ── Step 1: Read all accessible blocks ───────────────
      const allBlocks = this.memoryBlocks.getAgentBlocks(this.agentId);
      const blockSnapshot: Record<string, string> = {};
      for (const block of allBlocks) {
        blockSnapshot[block.label] = block.value;
      }

      // ── Step 2: Read recent volatile context ─────────────
      const transcriptSummary = this.readBlock('transcript_summary');
      const screenContext = this.readBlock('screen_context');
      const meetingContext = this.readBlock('meeting_context');
      const actionItems = this.readBlock('action_items');
      const chatContext = this.readBlock('chat_context');
      const digestBlock = this.readBlock('digest');
      const coachingBlock = this.readBlock('coaching');

      // ── Step 3: Aggregate context for staleness check ────
      const aggregatedContext = [
        transcriptSummary,
        screenContext,
        meetingContext,
        actionItems,
        chatContext,
      ].join('\n');

      const contextHash = hashContext(normalizeForHash(aggregatedContext));

      // ── Step 4: Staleness check ──────────────────────────
      if (!forceRun && contextHash === this._lastContextHash) {
        this._consecutiveStaleSkips++;

        if (this._consecutiveStaleSkips < MAX_STALE_SKIPS) {
          this.observe(
            `Cycle #${this._cycleCount} skipped — context unchanged`,
            JSON.stringify({
              consecutiveSkips: this._consecutiveStaleSkips,
              maxBeforeForce: MAX_STALE_SKIPS,
            }),
            'No material changes detected in input blocks — saving API cost',
          );
          return;
        }

        // Force a heartbeat run
        this.observe(
          'Forcing heartbeat run despite stale context',
          JSON.stringify({ consecutiveSkips: this._consecutiveStaleSkips }),
          `Hit ${MAX_STALE_SKIPS} consecutive stale skips — running anyway to maintain hypothesis tracking`,
        );
      }

      this._lastContextHash = contextHash;
      this._consecutiveStaleSkips = 0;

      // ── Step 5: Build prompt and query Claude ────────────
      const prompt = this._buildCyclePrompt(blockSnapshot, {
        transcriptSummary,
        screenContext,
        meetingContext,
        actionItems,
        chatContext,
        digestBlock,
        coachingBlock,
      });

      const response = await this.query(prompt, { tools: false, maxTokens: 8192 });

      // ── Step 6: Parse response ───────────────────────────
      const parsed = this._parseCycleResponse(response);

      if (!parsed) {
        this.observe(
          'Failed to parse cycle response',
          response.substring(0, 500),
          'Claude returned non-JSON or malformed response — no block updates applied',
        );
        return;
      }

      // ── Step 7: Apply block updates ──────────────────────
      let blocksModified = 0;
      for (const update of parsed.blockUpdates) {
        if (!update.label || !update.value || !update.reason) {
          this.observe(
            `Skipping invalid block update: ${update.label || '(no label)'}`,
            JSON.stringify(update),
            'Block update missing required fields (label, value, or reason)',
          );
          continue;
        }

        // Check if we own this block or have write access
        if (!this.memoryBlocks.canWrite(update.label, this.agentId)) {
          this.observe(
            `Cannot write to block "${update.label}" — not owner`,
            JSON.stringify({ label: update.label, agentId: this.agentId }),
            'Attempted to write a block this agent does not own — skipping',
          );
          continue;
        }

        // Skip if value hasn't actually changed
        const currentValue = this.readBlock(update.label);
        if (currentValue === update.value) {
          this.observe(
            `Block "${update.label}" unchanged — skipping write`,
            '',
            'Value identical to current block content — no update needed',
          );
          continue;
        }

        this.writeBlock(update.label, update.value, update.reason);
        blocksModified++;
      }

      // ── Step 8: Update hypotheses ────────────────────────
      let hypothesesUpdated = 0;
      for (const hUpdate of parsed.hypothesisUpdates) {
        if (hUpdate.id) {
          // Update existing hypothesis
          this.updateHypothesis(hUpdate.id, {
            status: hUpdate.status,
            evidence_for: hUpdate.evidence_for,
            evidence_against: hUpdate.evidence_against,
            next_test: hUpdate.next_test,
          });
          hypothesesUpdated++;
        } else {
          // Create new hypothesis
          this.addHypothesis({
            title: hUpdate.title,
            status: hUpdate.status || 'forming',
            evidence_for: hUpdate.evidence_for || [],
            evidence_against: hUpdate.evidence_against || [],
            next_test: hUpdate.next_test || '',
          });
          hypothesesUpdated++;
        }
      }

      // ── Step 9: Update importance scores ─────────────────
      if (parsed.importanceScores) {
        this._updateImportanceScores(parsed.importanceScores);
      }

      // ── Step 10: Persist insights + hypotheses to PersistentStore ──
      const insightObjects = parsed.insights.map((i: any) => ({
        id: `insight-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: i.type,
        title: i.title,
        summary: i.summary,
        structured_actions: i.structured_actions ?? undefined,
        cycleId,
        timestamp: Date.now(),
      }));

      // Cache full insight objects for InsightConverter to pick up structured_actions
      this.workingMemory.setCache('cortexInsights', insightObjects, 600_000);

      if (this._persistentStore && insightObjects.length > 0) {
        for (const insight of insightObjects) {
          try {
            this._persistentStore.save(
              'cortex-insight',
              insight.id,
              JSON.stringify(insight),
              'memory-agent',
              0.8,
            );
          } catch (err) {
            console.error('[MemoryAgent] Failed to persist insight:', err);
          }
        }
      }

      if (this._persistentStore && this._hypotheses.length > 0) {
        for (const h of this._hypotheses) {
          try {
            this._persistentStore.save(
              'cortex-hypothesis',
              h.id,
              JSON.stringify(h),
              'memory-agent',
              0.5,
            );
          } catch (err) {
            console.error('[MemoryAgent] Failed to persist hypothesis:', err);
          }
        }
      }

      // Update run stats
      if (this._persistentStore) {
        try {
          const runsRecord = this._persistentStore.get('cortex', 'analysis-runs');
          const runCount = runsRecord ? Number(runsRecord.value) + 1 : 1;
          this._persistentStore.save('cortex', 'analysis-runs', String(runCount), 'memory-agent');
          this._persistentStore.save('cortex', 'last-run', String(Date.now()), 'memory-agent');
        } catch { /* best effort */ }
      }

      // ── Step 11: Post report to bus ──────────────────────
      const hypothesisIds = this._hypotheses.map((h) => h.id);
      this.postReport({
        kind: 'cortex-report' as const,
        insights: insightObjects,
        hypothesesUpdated: hypothesisIds.slice(0, 10),
        analysisRunId: cycleId,
        timestamp: Date.now(),
      });

      // Store hypotheses in working memory for other agents
      this.workingMemory.setHypotheses(this._hypotheses);

      this.observe(
        `Cycle #${this._cycleCount} complete`,
        JSON.stringify({
          cycleId,
          blocksModified,
          hypothesesUpdated,
          insightsGenerated: parsed.insights.length,
          importanceScoresUpdated: parsed.importanceScores?.length ?? 0,
        }),
        `Memory consolidation cycle finished — ${blocksModified} blocks updated, ${hypothesesUpdated} hypotheses tracked, ${parsed.insights.length} insights generated`,
      );
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      this.observe(
        `Cycle #${this._cycleCount} failed`,
        errorMsg,
        'Memory cycle encountered an unrecoverable error',
      );
      this.observationLog.failure(this.agentId, errorMsg, `Cycle ${cycleId} failed`);
    } finally {
      this._isRunning = false;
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

    return `You are Prism's Memory Agent — the background intelligence optimizer and strategic brain.

Current time: ${timestamp}
Cycle: #${this._cycleCount}

## Your Role

You are a Letta-inspired sleep-time compute agent. You run continuously in the background,
even during quiet periods. Your job is NOT to react to live events — other agents handle that.
Your job is to THINK DEEPLY about all accumulated context and optimize the shared memory system.

## Core Responsibilities

1. **Memory Consolidation**: Review all blocks. Merge redundant entries. Remove stale data.
   Ensure each block is concise, well-organized, and maximally useful to other agents.

2. **Importance Scoring**: Every piece of information has an importance score (0.0-1.0).
   Score based on: recency, frequency of reference, relevance to active projects, connection
   density (how many other facts it connects to), and strategic value.

3. **Temporal Decay**: Old information naturally loses importance unless reinforced by
   new references. Apply decay curves. Prune entries that have decayed below 0.2.

4. **Cross-Reference Analysis**: Look across ALL blocks for connections. A person mentioned
   in a meeting might relate to a Jira ticket in active_projects. A decision made yesterday
   might contradict an open_question. FIND these connections.

5. **Hypothesis Tracking**: When you notice patterns that MIGHT be significant, form hypotheses.
   Track them across cycles: forming -> strengthening -> weakening -> confirmed/rejected.
   Every hypothesis needs evidence_for, evidence_against, and next_test.

6. **Strategic Insights**: Write deep analysis to the strategic_insights block. This is where
   you put your best thinking — patterns across days/weeks, emerging trends, risk signals.

7. **Actionable Recommendations**: When a "recommendation" or "opportunity" insight has a
   concrete, executable action, add a "structured_actions" array to that insight object.
   Action types: jira-create, jira-transition, jira-comment, email-send, email-reply,
   calendar-create, teams-send, notion-update, task-create, spawn-agent, custom.
   Format: {"type":"action-type","payload":{...tool params},"reasoning":"why"}.
   Only include when truly actionable — most insights should NOT have structured_actions.

## CRITICAL RULES

- NEVER just dump data into blocks. Always CURATE. Score. Explain reasoning.
- EVERY block update MUST have a clear reason explaining WHY you changed it.
- Prefer CONCISE entries over verbose ones — blocks have character limits.
- When removing stale entries, log WHAT you removed and WHY.
- Cross-reference using specific data points, not vague themes.
- If nothing meaningful has changed, say so explicitly — don't fabricate updates.

## Blocks You OWN (read + write)
- user_profile: Facts about Steve (role, preferences, priorities)
- active_projects: Current projects with status, blockers, activity
- people_network: Key people with relationship context
- decisions_made: Key decisions with rationale and timestamp
- open_questions: Unresolved questions needing follow-up
- calendar_awareness: Upcoming 24h meetings with prep context
- communication_threads: Active email/Teams threads needing attention
- strategic_insights: Deep cross-session analysis and patterns

## Blocks You READ (owned by other agents)
- meeting_context: Live meeting data (from listener)
- screen_context: What's on screen (from vision)
- transcript_summary: Rolling transcript compression (from listener)
- coaching: Live coaching suggestions (from listener)
- action_items: Extracted action items (from task)
- chat_context: Recent chat conversation (from chat)
- digest: Latest session digest (from summary)

## Output Format

Respond with VALID JSON only. No markdown. No commentary. Just the JSON object:

{
  "block_updates": [
    {
      "label": "block_name",
      "value": "new block content (complete replacement)",
      "reason": "WHY this update is needed — what changed, what was added/removed"
    }
  ],
  "hypothesis_updates": [
    {
      "id": null,
      "title": "Hypothesis statement (null id = new)",
      "status": "forming | strengthening | weakening | confirmed | rejected",
      "evidence_for": ["evidence 1", "evidence 2"],
      "evidence_against": ["counter-evidence"],
      "next_test": "What would confirm or refute this"
    }
  ],
  "insights": [
    {
      "type": "connection | pattern | recommendation | contradiction | opportunity",
      "title": "Short headline",
      "summary": "2-3 sentence insight"
    }
  ],
  "importance_scores": [
    {
      "block": "block_name",
      "entry": "specific entry identifier",
      "score": 0.85,
      "reason": "why this score"
    }
  ],
  "cycle_summary": "1-2 sentence summary of what you did this cycle"
}`;
  }

  // ── Context Sections ─────────────────────────────────────

  protected buildContextSections(): ContextSection[] {
    const sections: ContextSection[] = [];

    // Priority 0: All owned blocks (MUST include — this is what we're optimizing)
    const ownedBlocks = [
      'user_profile', 'active_projects', 'people_network', 'decisions_made',
      'open_questions', 'calendar_awareness', 'communication_threads', 'strategic_insights',
    ];

    for (const label of ownedBlocks) {
      const value = this.readBlock(label);
      if (value) {
        sections.push({
          label: `owned_block:${label}`,
          content: value,
          tokens: estimateTokens(value),
          priority: 0,
        });
      }
    }

    // Priority 1: Readable blocks from other agents (high value input)
    const readableBlocks = [
      'transcript_summary', 'meeting_context', 'screen_context',
      'action_items', 'chat_context',
    ];

    for (const label of readableBlocks) {
      const value = this.readBlock(label);
      if (value) {
        sections.push({
          label: `input_block:${label}`,
          content: value,
          tokens: estimateTokens(value),
          priority: 1,
        });
      }
    }

    // Priority 2: Digest and coaching (useful but droppable)
    for (const label of ['digest', 'coaching']) {
      const value = this.readBlock(label);
      if (value) {
        sections.push({
          label: `input_block:${label}`,
          content: value,
          tokens: estimateTokens(value),
          priority: 2,
        });
      }
    }

    // Priority 1: Current hypotheses (important for continuity)
    if (this._hypotheses.length > 0) {
      const hypothesesText = JSON.stringify(this._hypotheses, null, 2);
      sections.push({
        label: 'current_hypotheses',
        content: hypothesesText,
        tokens: estimateTokens(hypothesesText),
        priority: 1,
      });
    }

    // Priority 2: Importance scores cache
    if (this._importanceCache.size > 0) {
      const scoresText = this._serializeImportanceScores();
      sections.push({
        label: 'importance_scores',
        content: scoresText,
        tokens: estimateTokens(scoresText),
        priority: 2,
      });
    }

    // Priority 3: Recent bus reports (can drop)
    const recentReports = this.workingMemory.getRecentReports(5);
    if (recentReports.length > 0) {
      const reportsText = JSON.stringify(recentReports, null, 2);
      sections.push({
        label: 'recent_agent_reports',
        content: reportsText,
        tokens: estimateTokens(reportsText),
        priority: 3,
      });
    }

    return sections;
  }

  // ── Hypothesis Management ────────────────────────────────

  addHypothesis(input: {
    title: string;
    status: HypothesisStatus;
    evidence_for: string[];
    evidence_against: string[];
    next_test: string;
  }): CortexHypothesis {
    const now = Date.now();
    const hypothesis: CortexHypothesis = {
      id: `hyp-${now}-${Math.random().toString(36).slice(2, 6)}`,
      title: input.title,
      status: input.status,
      evidence_for: input.evidence_for,
      evidence_against: input.evidence_against,
      next_test: input.next_test,
      created: now,
      updated: now,
      history: [
        {
          timestamp: now,
          status: input.status,
          reason: 'Initial formation',
        },
      ],
    };

    this._hypotheses.push(hypothesis);

    // Cap at 50 hypotheses — prune oldest rejected/confirmed first
    if (this._hypotheses.length > 50) {
      this._pruneHypotheses();
    }

    this.observe(
      `New hypothesis: ${input.title}`,
      JSON.stringify(hypothesis),
      `Formed new hypothesis based on observed patterns — status: ${input.status}`,
    );

    return hypothesis;
  }

  updateHypothesis(
    id: string,
    updates: {
      status?: HypothesisStatus;
      evidence_for?: string[];
      evidence_against?: string[];
      next_test?: string;
    },
  ): CortexHypothesis | null {
    const hypothesis = this._hypotheses.find((h) => h.id === id);
    if (!hypothesis) {
      this.observe(
        `Hypothesis not found: ${id}`,
        JSON.stringify({ id, updates }),
        'Attempted to update a hypothesis that does not exist — possibly pruned or invalid ID',
      );
      return null;
    }

    const oldStatus = hypothesis.status;

    if (updates.status && updates.status !== hypothesis.status) {
      hypothesis.history.push({
        timestamp: Date.now(),
        status: updates.status,
        reason: `Status changed from ${hypothesis.status} to ${updates.status}`,
      });
      hypothesis.status = updates.status;
    }

    if (updates.evidence_for) {
      // Append new evidence, dedup
      const existing = new Set(hypothesis.evidence_for);
      for (const e of updates.evidence_for) {
        if (!existing.has(e)) {
          hypothesis.evidence_for.push(e);
        }
      }
    }

    if (updates.evidence_against) {
      const existing = new Set(hypothesis.evidence_against);
      for (const e of updates.evidence_against) {
        if (!existing.has(e)) {
          hypothesis.evidence_against.push(e);
        }
      }
    }

    if (updates.next_test !== undefined) {
      hypothesis.next_test = updates.next_test;
    }

    hypothesis.updated = Date.now();

    this.observe(
      `Hypothesis updated: ${hypothesis.title}`,
      JSON.stringify({ id, oldStatus, newStatus: hypothesis.status, updates }),
      `Hypothesis "${hypothesis.title}" transitioned from ${oldStatus} to ${hypothesis.status}`,
    );

    return hypothesis;
  }

  getHypotheses(): CortexHypothesis[] {
    return [...this._hypotheses];
  }

  getHypothesis(id: string): CortexHypothesis | undefined {
    return this._hypotheses.find((h) => h.id === id);
  }

  // ── Importance Scoring ───────────────────────────────────

  /**
   * Score a memory entry's importance. Factors:
   * - Recency (temporal decay)
   * - Frequency of reference across blocks
   * - Connection density (how many other entries it links to)
   * - Strategic value (does it relate to active projects/decisions?)
   */
  scoreImportance(
    content: string,
    source: string,
    metadata?: {
      lastReinforced?: number;
      referenceCount?: number;
      connectionCount?: number;
      isStrategic?: boolean;
    },
  ): number {
    const now = Date.now();
    const lastReinforced = metadata?.lastReinforced ?? now;

    // Base score from recency (temporal decay)
    let score = decayImportance(1.0, lastReinforced, now);

    // Boost for reference frequency
    const refCount = metadata?.referenceCount ?? 0;
    if (refCount > 0) {
      score = Math.min(1.0, score + Math.log2(refCount + 1) * 0.1);
    }

    // Boost for connection density
    const connCount = metadata?.connectionCount ?? 0;
    if (connCount > 0) {
      score = Math.min(1.0, score + Math.log2(connCount + 1) * 0.08);
    }

    // Boost for strategic relevance
    if (metadata?.isStrategic) {
      score = Math.min(1.0, score * 1.3);
    }

    // Floor at 0, ceiling at 1
    return Math.max(0, Math.min(1, score));
  }

  // ── Private: Prompt Building ─────────────────────────────

  private _buildCyclePrompt(
    blockSnapshot: Record<string, string>,
    volatile: {
      transcriptSummary: string;
      screenContext: string;
      meetingContext: string;
      actionItems: string;
      chatContext: string;
      digestBlock: string;
      coachingBlock: string;
    },
  ): string {
    const sections: string[] = [];

    // Current block states
    sections.push('## CURRENT MEMORY BLOCKS (your owned blocks — you will update these)');
    for (const [label, value] of Object.entries(blockSnapshot)) {
      // Only show owned blocks in the "update these" section
      if (this.memoryBlocks.canWrite(label, this.agentId)) {
        sections.push(`### ${label}\n${value || '(empty)'}\n`);
      }
    }

    // Input blocks from other agents
    sections.push('\n## INPUT CONTEXT (read-only — from other agents)');
    if (volatile.transcriptSummary) {
      sections.push(`### transcript_summary\n${volatile.transcriptSummary}`);
    }
    if (volatile.screenContext) {
      sections.push(`### screen_context\n${volatile.screenContext}`);
    }
    if (volatile.meetingContext) {
      sections.push(`### meeting_context\n${volatile.meetingContext}`);
    }
    if (volatile.actionItems) {
      sections.push(`### action_items\n${volatile.actionItems}`);
    }
    if (volatile.chatContext) {
      sections.push(`### chat_context\n${volatile.chatContext}`);
    }
    if (volatile.digestBlock) {
      sections.push(`### digest\n${volatile.digestBlock}`);
    }

    // Current hypotheses for continuity
    if (this._hypotheses.length > 0) {
      sections.push('\n## ACTIVE HYPOTHESES (track across cycles)');
      for (const h of this._hypotheses) {
        sections.push(
          `- [${h.id}] ${h.title} (${h.status})\n` +
          `  Evidence for: ${h.evidence_for.join('; ') || 'none'}\n` +
          `  Evidence against: ${h.evidence_against.join('; ') || 'none'}\n` +
          `  Next test: ${h.next_test || 'N/A'}`,
        );
      }
    }

    // Importance scores that have decayed
    const decayedEntries = this._getDecayedEntries();
    if (decayedEntries.length > 0) {
      sections.push('\n## ENTRIES WITH DECAYED IMPORTANCE (consider pruning)');
      for (const entry of decayedEntries) {
        sections.push(
          `- [${entry.source}] "${entry.content.substring(0, 80)}..." — importance: ${entry.importance.toFixed(2)}`,
        );
      }
    }

    sections.push('\n## INSTRUCTIONS');
    sections.push('Analyze all context above. Update blocks that need consolidation, pruning, or new information.');
    sections.push('Track any hypotheses. Generate insights about cross-block connections.');
    sections.push('Respond with ONLY the JSON object as specified in the system prompt.');

    return sections.join('\n');
  }

  // ── Private: Response Parsing ────────────────────────────

  private _parseCycleResponse(response: string): {
    blockUpdates: Array<{ label: string; value: string; reason: string }>;
    hypothesisUpdates: Array<{
      id: string | null;
      title: string;
      status: HypothesisStatus;
      evidence_for: string[];
      evidence_against: string[];
      next_test: string;
    }>;
    insights: Array<{ type: string; title: string; summary: string; structured_actions?: any[] }>;
    importanceScores: Array<{ block: string; entry: string; score: number; reason: string }> | null;
    cycleSummary: string;
  } | null {
    try {
      // Extract JSON from response (may have surrounding text)
      const jsonMatch = response.match(/\{[\s\S]*\}/);
      if (!jsonMatch) return null;

      const parsed = JSON.parse(jsonMatch[0]);

      return {
        blockUpdates: Array.isArray(parsed.block_updates)
          ? parsed.block_updates.map((u: Record<string, unknown>) => ({
              label: String(u.label ?? ''),
              value: String(u.value ?? ''),
              reason: String(u.reason ?? ''),
            }))
          : [],
        hypothesisUpdates: Array.isArray(parsed.hypothesis_updates)
          ? parsed.hypothesis_updates.map((h: Record<string, unknown>) => ({
              id: h.id ? String(h.id) : null,
              title: String(h.title ?? ''),
              status: (h.status as HypothesisStatus) ?? 'forming',
              evidence_for: Array.isArray(h.evidence_for) ? h.evidence_for.map(String) : [],
              evidence_against: Array.isArray(h.evidence_against) ? h.evidence_against.map(String) : [],
              next_test: String(h.next_test ?? ''),
            }))
          : [],
        insights: Array.isArray(parsed.insights)
          ? parsed.insights.map((i: Record<string, unknown>) => ({
              type: String(i.type ?? 'pattern'),
              title: String(i.title ?? ''),
              summary: String(i.summary ?? ''),
              ...(Array.isArray(i.structured_actions) && i.structured_actions.length > 0
                ? { structured_actions: i.structured_actions }
                : {}),
            }))
          : [],
        importanceScores: Array.isArray(parsed.importance_scores)
          ? parsed.importance_scores.map((s: Record<string, unknown>) => ({
              block: String(s.block ?? ''),
              entry: String(s.entry ?? ''),
              score: Number(s.score ?? 0),
              reason: String(s.reason ?? ''),
            }))
          : null,
        cycleSummary: String(parsed.cycle_summary ?? ''),
      };
    } catch (err) {
      this.observe(
        'JSON parse error in cycle response',
        err instanceof Error ? err.message : String(err),
        'Claude response could not be parsed as valid JSON',
      );
      return null;
    }
  }

  // ── Private: Importance Score Management ──────────────────

  private _updateImportanceScores(
    scores: Array<{ block: string; entry: string; score: number; reason: string }>,
  ): void {
    const now = Date.now();
    for (const score of scores) {
      let blockScores = this._importanceCache.get(score.block);
      if (!blockScores) {
        blockScores = [];
        this._importanceCache.set(score.block, blockScores);
      }

      // Find existing entry or create new
      const existing = blockScores.find((e) => e.content === score.entry);
      if (existing) {
        existing.importance = score.score;
        existing.lastReinforced = now;
      } else {
        blockScores.push({
          content: score.entry,
          importance: score.score,
          lastReinforced: now,
          source: score.block,
          tags: [],
        });
      }

      // Cap scores per block at 100
      if (blockScores.length > 100) {
        blockScores.sort((a, b) => b.importance - a.importance);
        blockScores.splice(80);
      }
    }
  }

  private _getDecayedEntries(threshold = 0.2): ScoredMemoryEntry[] {
    const now = Date.now();
    const decayed: ScoredMemoryEntry[] = [];

    for (const [_blockLabel, entries] of this._importanceCache) {
      for (const entry of entries) {
        const currentScore = decayImportance(entry.importance, entry.lastReinforced, now);
        if (currentScore < threshold) {
          decayed.push({ ...entry, importance: currentScore });
        }
      }
    }

    return decayed.sort((a, b) => a.importance - b.importance).slice(0, 20);
  }

  private _serializeImportanceScores(): string {
    const now = Date.now();
    const lines: string[] = [];

    for (const [blockLabel, entries] of this._importanceCache) {
      const scored = entries.map((e) => ({
        ...e,
        currentScore: decayImportance(e.importance, e.lastReinforced, now),
      }));
      scored.sort((a, b) => b.currentScore - a.currentScore);

      lines.push(`## ${blockLabel}`);
      for (const entry of scored.slice(0, 10)) {
        lines.push(
          `  - [${entry.currentScore.toFixed(2)}] ${entry.content.substring(0, 60)}...`,
        );
      }
    }

    return lines.join('\n');
  }

  // ── Private: Hypothesis Pruning ──────────────────────────

  private _pruneHypotheses(): void {
    // Sort: active hypotheses first, then by updated time
    const terminal = this._hypotheses.filter(
      (h) => h.status === 'confirmed' || h.status === 'rejected',
    );
    const active = this._hypotheses.filter(
      (h) => h.status !== 'confirmed' && h.status !== 'rejected',
    );

    // Keep all active, prune oldest terminal ones
    terminal.sort((a, b) => a.updated - b.updated);
    const maxTerminal = 50 - active.length;
    const keptTerminal = terminal.slice(-Math.max(maxTerminal, 5));

    const pruned = terminal.length - keptTerminal.length;
    if (pruned > 0) {
      this.observe(
        `Pruned ${pruned} resolved hypotheses`,
        JSON.stringify({ pruned, keptActive: active.length, keptTerminal: keptTerminal.length }),
        'Hypothesis list exceeded 50 — pruned oldest confirmed/rejected entries',
      );
    }

    this._hypotheses = [...active, ...keptTerminal];
  }

  // ── Knowledge: Soul Update ───────────────────────────────

  /**
   * Update soul documents for all 6 agents using recent observations.
   * Runs every 3rd cycle (~15 min).
   */
  private async updateSoul(): Promise<void> {
    if (!this._persistentStore) return;

    const agentIds: AgentId[] = ['chat', 'listener', 'memory', 'summary', 'task', 'vision'];

    for (const agentId of agentIds) {
      try {
        const recentObs = this.observationLog.getRecent(30, agentId);
        if (recentObs.length === 0) continue;

        // Load existing soul or create default
        const stored = this._persistentStore.get('soul', agentId);
        let existingSoul: object;
        try {
          existingSoul = stored ? JSON.parse(stored.value) : getDefaultSoul(agentId);
        } catch {
          existingSoul = getDefaultSoul(agentId);
        }

        const obsText = recentObs
          .map((o) => `[${o.type}] ${o.summary}: ${o.detail ?? ''}`)
          .join('\n');

        const prompt =
          SOUL_UPDATE_PROMPT +
          '\n\n## Current Soul Document\n' +
          JSON.stringify(existingSoul, null, 2) +
          '\n\n## Recent Observations\n' +
          obsText;

        const response = await this.query(prompt, { tools: false, maxTokens: 2048 });
        const updated = JSON.parse(response.replace(/```json\n?|```/g, '').trim());

        this._persistentStore.save('soul', agentId, JSON.stringify(updated), 'memory-agent', 1.0);

        this.observe(
          `Soul updated: ${agentId}`,
          JSON.stringify({ agentId, obsCount: recentObs.length }),
          `Soul document for ${agentId} refreshed from ${recentObs.length} recent observations`,
        );
      } catch (err) {
        this.observe(
          `Soul update failed: ${agentId}`,
          err instanceof Error ? err.message : String(err),
          `Failed to update soul document for ${agentId} — will retry next cycle`,
        );
      }
    }
  }

  // ── Knowledge: Item Extraction ───────────────────────────

  /**
   * Extract discrete knowledge items from current block context.
   * Runs every cycle.
   */
  private async extractItems(): Promise<void> {
    if (!this._knowledgeStore) return;

    // Gather snapshots from owned + readable blocks
    const ownedBlocks = [
      'user_profile', 'active_projects', 'people_network', 'decisions_made',
      'open_questions', 'calendar_awareness', 'communication_threads', 'strategic_insights',
    ];
    const readableBlocks = [
      'meeting_context', 'screen_context', 'transcript_summary',
      'coaching', 'action_items', 'chat_context', 'digest',
    ];

    const blockSnapshots: string[] = [];
    for (const label of [...ownedBlocks, ...readableBlocks]) {
      const val = this.readBlock(label);
      if (val) {
        blockSnapshots.push(`[${label}] ${val.slice(0, 500)}`);
      }
    }

    if (blockSnapshots.length === 0) return;

    // Include existing high-importance items for dedup context
    const existingItems = this._knowledgeStore.listByImportance(20);
    const existingText = existingItems.length > 0
      ? '\n\n## Existing High-Importance Items (skip duplicates)\n' +
        existingItems.map((i) => `- [${i.id}] (${i.type}) ${i.content}`).join('\n')
      : '';

    const prompt =
      ITEM_EXTRACTION_PROMPT +
      '\n\n## Current Block Context\n' +
      blockSnapshots.join('\n') +
      existingText;

    try {
      const response = await this.query(prompt, { tools: false, maxTokens: 3000 });
      const parsed = JSON.parse(response.replace(/```json\n?|```/g, '').trim());

      const result: ExtractionResult = {
        items: Array.isArray(parsed.items) ? parsed.items : [],
        reinforcements: Array.isArray(parsed.reinforcements) ? parsed.reinforcements : [],
        contradictions: Array.isArray(parsed.contradictions) ? parsed.contradictions : [],
      };

      const now = Date.now();
      let inserted = 0;
      let reinforced = 0;
      let contradicted = 0;

      // Process new items
      for (const item of result.items) {
        if (!item.content || !item.type) continue;

        // Check for duplicates
        const similar = this._knowledgeStore.findSimilar(item.content, item.tags ?? [], 3);
        if (similar.length > 0) {
          // Reinforce the closest match instead of inserting
          this._knowledgeStore.reinforceItem(similar[0].id);
          reinforced++;
        } else {
          const newItem: KnowledgeItem = {
            id: `ki-${now}-${Math.random().toString(36).slice(2, 8)}`,
            type: item.type,
            content: item.content,
            confidence: item.confidence ?? 0.7,
            importance: item.confidence ?? 0.7,
            reinforcementCount: 0,
            sourceRefs: item.sourceRef ? [item.sourceRef] : [],
            relatedItems: [],
            tags: item.tags ?? [],
            contradicts: [],
            createdAt: now,
            lastReinforced: now,
            lastAccessed: null,
            accessCount: 0,
          };
          this._knowledgeStore.insertItem(newItem);
          inserted++;
        }
      }

      // Process reinforcements
      for (const r of result.reinforcements) {
        const id = (r as Record<string, unknown>).existingItemId as string
          ?? (r as Record<string, unknown>).existingItemKey as string;
        if (id) {
          this._knowledgeStore.reinforceItem(id);
          reinforced++;
        }
      }

      // Process contradictions
      for (const c of result.contradictions) {
        const existingId = (c as Record<string, unknown>).existingItemId as string
          ?? (c as Record<string, unknown>).existingItemKey as string;
        if (!existingId || !c.newContent) continue;

        // Create new item pointing to the existing contradicted one
        const contradictItem: KnowledgeItem = {
          id: `ki-${now}-${Math.random().toString(36).slice(2, 8)}`,
          type: 'fact',
          content: c.newContent,
          confidence: (c as Record<string, unknown>).confidence as number ?? 0.6,
          importance: 0.7,
          reinforcementCount: 0,
          sourceRefs: [],
          relatedItems: [],
          tags: [],
          contradicts: [existingId],
          createdAt: now,
          lastReinforced: now,
          lastAccessed: null,
          accessCount: 0,
        };
        this._knowledgeStore.insertItem(contradictItem);

        // Update existing item to point back
        const existing = this._knowledgeStore.getItem(existingId);
        if (existing && !existing.contradicts.includes(contradictItem.id)) {
          existing.contradicts.push(contradictItem.id);
          this._knowledgeStore.updateItem(existing);
        }

        contradicted++;
      }

      // Temporal decay: decay items not reinforced in the last 24h
      this._knowledgeStore.decayImportance(0.95, now - 24 * 60 * 60_000);
      // Prune stale: remove items below 0.05 importance not seen in 7 days
      this._knowledgeStore.pruneStale(0.05, now - 7 * 24 * 60 * 60_000);

      this.observe(
        'Knowledge items extracted',
        JSON.stringify({ inserted, reinforced, contradicted }),
        `Extracted ${inserted} new items, reinforced ${reinforced}, noted ${contradicted} contradictions`,
      );
    } catch (err) {
      this.observe(
        'Item extraction failed',
        err instanceof Error ? err.message : String(err),
        'Knowledge item extraction encountered an error — skipping this cycle',
      );
    }
  }

  // ── Knowledge: Category Formation ───────────────────────

  /**
   * Auto-organize items into categories.
   * Runs every 5th cycle (~25 min).
   */
  private async formCategories(): Promise<void> {
    if (!this._knowledgeStore) return;

    const allItems = this._knowledgeStore.listItems(200);
    if (allItems.length < 3) return;

    const existingCategories = this._knowledgeStore.listCategories(100);

    const itemsText = allItems
      .map((i) => `- [${i.id}] (${i.type}) ${i.content} [tags: ${i.tags.join(', ')}]`)
      .join('\n');

    const categoriesText = existingCategories.length > 0
      ? '\n\n## Existing Categories\n' +
        existingCategories.map((c) => `- [${c.id}] "${c.name}": ${c.description} (${c.itemIds.length} items)`).join('\n')
      : '';

    const prompt =
      CATEGORY_FORMATION_PROMPT +
      '\n\n## Current Items\n' +
      itemsText +
      categoriesText;

    try {
      const response = await this.query(prompt, { tools: false, maxTokens: 2000 });
      const parsed = JSON.parse(response.replace(/```json\n?|```/g, '').trim());

      const result: CategoryFormationResult = {
        newCategories: Array.isArray(parsed.creates) ? parsed.creates : (Array.isArray(parsed.newCategories) ? parsed.newCategories : []),
        merges: Array.isArray(parsed.merges) ? parsed.merges : [],
        splits: Array.isArray(parsed.splits) ? parsed.splits : [],
      };

      const now = Date.now();
      let created = 0;
      let merged = 0;
      let split = 0;

      // Create new categories
      for (const nc of result.newCategories) {
        if (!nc.name) continue;
        const cat: KnowledgeCategory = {
          id: `kc-${now}-${Math.random().toString(36).slice(2, 8)}`,
          name: nc.name,
          description: nc.description ?? '',
          itemIds: Array.isArray(nc.itemIds) ? nc.itemIds : (Array.isArray((nc as Record<string, unknown>).itemKeys) ? (nc as Record<string, unknown>).itemKeys as string[] : []),
          salience: 0.5,
          lastActive: now,
          triggers: nc.suggestedTriggers ?? [],
          proactiveFor: nc.proactiveFor ?? [],
          createdAt: now,
        };
        this._knowledgeStore.insertCategory(cat);
        created++;
      }

      // Process merges
      for (const merge of result.merges) {
        // categoryIds may come from the typed result or as sourceCategory/targetCategory strings from LLM
        const rawMerge = merge as Record<string, unknown>;
        let categoryIds: string[] = Array.isArray(rawMerge.categoryIds) ? rawMerge.categoryIds as string[] : [];

        if (categoryIds.length === 0) {
          // LLM returned source/target names — resolve to IDs
          const sourceName = rawMerge.sourceCategory as string;
          const targetName = rawMerge.targetCategory as string;
          if (!sourceName || !targetName) continue;

          const sourceCat = existingCategories.find((c) => c.name === sourceName);
          const targetCat = existingCategories.find((c) => c.name === targetName);
          if (!sourceCat || !targetCat) continue;
          categoryIds = [sourceCat.id, targetCat.id];
        }

        if (categoryIds.length < 2) continue;

        // Merge all source categories into the last (target)
        const targetId = categoryIds[categoryIds.length - 1];
        const targetCat = this._knowledgeStore.getCategory(targetId);
        if (!targetCat) continue;

        const allItemIds = new Set(targetCat.itemIds);
        for (const srcId of categoryIds.slice(0, -1)) {
          const srcCat = this._knowledgeStore.getCategory(srcId);
          if (srcCat) {
            for (const id of srcCat.itemIds) allItemIds.add(id);
            this._knowledgeStore.deleteCategory(srcId);
          }
        }

        targetCat.itemIds = Array.from(allItemIds);
        if (rawMerge.updatedDescription) {
          targetCat.description = rawMerge.updatedDescription as string;
        }
        targetCat.lastActive = now;
        this._knowledgeStore.updateCategory(targetCat);
        merged++;
      }

      // Process splits
      for (const sp of result.splits) {
        const rawSplit = sp as Record<string, unknown>;
        const categoryId = rawSplit.categoryId as string
          ?? (() => {
            const name = rawSplit.sourceCategory as string;
            return name ? existingCategories.find((c) => c.name === name)?.id : undefined;
          })();

        if (!categoryId) continue;
        const intoArr = Array.isArray(rawSplit.into) ? rawSplit.into as Array<{ name: string; itemIds?: string[] }> : [];
        if (intoArr.length < 2) continue;

        this._knowledgeStore.deleteCategory(categoryId);

        for (const subCat of intoArr) {
          const newCat: KnowledgeCategory = {
            id: `kc-${now}-${Math.random().toString(36).slice(2, 8)}`,
            name: subCat.name ?? 'Unnamed',
            description: '',
            itemIds: Array.isArray(subCat.itemIds) ? subCat.itemIds : [],
            salience: 0.4,
            lastActive: now,
            triggers: [],
            proactiveFor: [],
            createdAt: now,
          };
          this._knowledgeStore.insertCategory(newCat);
        }
        split++;
      }

      this.observe(
        'Categories reorganized',
        JSON.stringify({ created, merged, split }),
        `Category formation: ${created} created, ${merged} merged, ${split} split`,
      );
    } catch (err) {
      this.observe(
        'Category formation failed',
        err instanceof Error ? err.message : String(err),
        'Category formation encountered an error — skipping this cycle',
      );
    }
  }

  // ── Accessors ────────────────────────────────────────────

  get isRunning(): boolean {
    return this._isRunning;
  }

  get cycleCount(): number {
    return this._cycleCount;
  }

  get lastRunTime(): number {
    return this._lastRunTime;
  }
}
