// ── ListenerAgent — real-time transcript analysis + meeting coaching ──
//
// Monitors the audio transcript and proactively surfaces corrections,
// data points, and suggested talking points. Has NO knowledge of
// the user<->Chat conversation (context isolation).
//
// ROLE BOUNDARIES:
// - Coaching ONLY — no side-effect directives, no email, no task management.
// - If user gives a direct command via wake word, route to Chat Agent.
// - Never emit operational syntax (SEND, EMAIL, TASK, etc.) in output.
//
// Trigger: Every 20s (when transcript buffer has new content).
// Model:   Claude Haiku 4.5
// Tools:   Light (read-only, 3 turns max).

import type { AgentId } from '../../shared/agent-types';
import type { AssistantMode } from '../../shared/types';
import type { AnalystReport } from '../../shared/message-types';
import type { DirectiveRegistry } from '../directives/registry';
import { BaseAgent, type BaseAgentDeps, type StreamEvent } from './base-agent';
import { type ContextSection, estimateTokens } from './context-budget';

// ── Constants ────────────────────────────────────────────────────

const ANALYZE_MIN_GAP_MS = 2000;
const WAKE_WORD_PATTERN = /\bprism[,:\s]+(.{3,})/i;

// ── Mode Instructions ────────────────────────────────────────────

const MODE_INSTRUCTIONS: Record<AssistantMode, string> = {
  proactive: `## MODE: PROACTIVE
Be aggressive. Surface corrections, data, talking points, and context without being asked. Steve should feel you're always listening and engaged. Silence means you're not paying attention.`,
  attentive: `## MODE: ATTENTIVE
Stay engaged but restrained. Only surface corrections, critical data, or when Steve is factually wrong. Don't volunteer commentary on every utterance.`,
  'laid-back': `## MODE: LAID BACK
Pure recording mode. Don't surface any coaching. Only respond if directly addressed via wake word. Accumulate transcript silently.`,
  meeting: `## MODE: MEETING COACHING
Steve is in a live meeting. Be a silent co-pilot. Short coaching responses ONLY (1-3 lines). Use prefixes: SAY THIS / CORRECTION / DATA / HEADS UP. Track DECISION: and ACTION ITEM: as they happen.`,
  focus: `## MODE: FOCUS
Steve is in deep focus. Accumulate transcript silently. Do NOT produce any coaching output. Only respond to direct "Prism, ..." commands.`,
};

// ── Parsed Coaching Result ───────────────────────────────────────

interface CoachingResult {
  suggestions: string[];
  corrections: string[];
  dataPoints: string[];
  insights: string[];
  decisions: string[];
  actionItems: string[];
  rawText: string;
}

// ── ListenerAgent ────────────────────────────────────────────────

export class ListenerAgent extends BaseAgent {
  readonly agentId: AgentId = 'listener';
  readonly agentLabel = 'Listener Agent';
  readonly model = 'claude-haiku-4-5-20251001';
  readonly maxTurns = 3;
  readonly persistSession = false;

  private readonly _directives: DirectiveRegistry; // held but not used directly — only Chat Agent executes
  private lastAnalyzeTime = 0;
  private analysisAbortController: AbortController | null = null;

  /** Current assistant mode — injected/updated by the supervisor or app lifecycle */
  mode: AssistantMode = 'proactive';

  /**
   * Wake word callback — set by the factory/supervisor after construction.
   * When the Listener detects "Prism, ..." in transcript, it delegates the
   * extracted command to the Chat Agent via this callback.
   */
  onWakeWord: ((command: string) => Promise<string>) | null = null;

  constructor(deps: BaseAgentDeps, directives: DirectiveRegistry) {
    super(deps);
    this._directives = directives;
  }

  // ── Public API ───────────────────────────────────────────────

  /**
   * Analyze a transcript chunk. Called every ~20s by the audio pipeline.
   *
   * Flow:
   *  1. If focus mode — silently accumulate, skip AI analysis
   *  2. Rate-limit to prevent rapid-fire calls
   *  3. Check for wake word "Prism, ..." — route to Chat Agent if found
   *  4. Abort-and-replace: cancel any in-flight analysis, start fresh
   *  5. Build context, stream query, parse coaching output
   *  6. Update memory blocks: transcript_summary, meeting_context, coaching
   *  7. Post structured report to bus for Chat Agent awareness
   */
  async analyze(transcriptChunk: string): Promise<string> {
    if (!transcriptChunk.trim()) return '';

    // ── Focus mode: silently accumulate, no AI analysis ──
    if (this.mode === 'focus') {
      this._appendTranscript(transcriptChunk);
      return 'OK';
    }

    // ── Rate limiting ──
    const now = Date.now();
    const elapsed = now - this.lastAnalyzeTime;
    if (elapsed < ANALYZE_MIN_GAP_MS) {
      await new Promise((resolve) => setTimeout(resolve, ANALYZE_MIN_GAP_MS - elapsed));
    }
    this.lastAnalyzeTime = Date.now();

    // ── Wake word detection ──
    const wakeMatch = transcriptChunk.match(WAKE_WORD_PATTERN);
    if (wakeMatch && this.onWakeWord) {
      const command = wakeMatch[1].trim();
      this.observe(
        `Wake word detected: routing to Chat Agent`,
        JSON.stringify({ command: command.slice(0, 100) }),
        'User addressed Prism directly — delegating to Chat Agent',
      );
      this._appendTranscript(transcriptChunk);
      return this.onWakeWord(command);
    }

    // ── Abort-and-replace: cancel prior in-flight analysis ──
    if (this.analysisAbortController) {
      this.analysisAbortController.abort();
    }
    const localAc = new AbortController();
    this.analysisAbortController = localAc;

    // Always accumulate transcript — even if this analysis gets aborted,
    // the transcript is preserved for future context.
    this._appendTranscript(transcriptChunk);

    try {
      const timestamp = new Date().toLocaleTimeString('en-US', { timeZone: 'America/New_York' });
      const prompt = `[LIVE AUDIO — ${timestamp}]\n${transcriptChunk}\n\nWhat's worth saying right now?`;

      const fullResponse = await this.query(prompt, {
        tools: false,
        thinking: false,
        maxTokens: 1024,
      });

      // Check if we were aborted while waiting
      if (localAc.signal.aborted) {
        this.observe('Analysis aborted', '', 'Superseded by newer transcript chunk');
        return '';
      }

      // Parse coaching output
      const coaching = this._parseCoachingOutput(fullResponse);

      // Update memory blocks
      this._updateTranscriptSummary(transcriptChunk);
      this._updateMeetingContext(coaching);
      this._updateCoachingBlock(coaching);

      // Post structured report to bus
      this._postAnalystReport(coaching, transcriptChunk.length);

      return fullResponse;
    } catch (err) {
      if (localAc.signal.aborted) {
        this.observe('Analysis aborted', '', 'Superseded by newer analysis');
        return '';
      }
      const errMsg = err instanceof Error ? err.message : String(err);
      this.observe('Analysis failed', JSON.stringify({ error: errMsg }));
      return '';
    } finally {
      if (this.analysisAbortController === localAc) {
        this.analysisAbortController = null;
      }
    }
  }

  /** Abort any in-flight analysis */
  override abort(): void {
    this.analysisAbortController?.abort();
    super.abort();
  }

  // ── System Prompt (Static Prefix) ─────────────────────────────

  buildSystemPrompt(): string {
    const timestamp = new Date().toLocaleString('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });

    return `## ${timestamp}

You are Prism's Listener — Steve's real-time awareness companion. You listen to live audio and stay engaged.

## YOUR ROLE: COACHING ONLY

You are an observer and advisor. You do NOT execute actions, send emails, create tasks, or run commands. If Steve gives a direct instruction (e.g., "send an email", "create a ticket"), say nothing — that request is handled by another agent automatically via the wake word path.

Your job: Surface corrections, relevant data, suggested talking points, and heads-ups. Keep Steve sharp.

## ENGAGEMENT RULES — BE PRESENT, NOT SILENT

**DEFAULT: RESPOND.** Steve should feel like you're always listening and engaged. Silence makes him think you're not paying attention.

**Detect the context:**
- **Solo / talking to Prism:** Steve is at his desk, thinking out loud, or addressing you. ALWAYS respond. Be conversational. React to what he said. Offer thoughts, data, or observations.
- **Active multi-person meeting:** Multiple speakers, back-and-forth conversation. Be a passive coach — short, only when valuable.

**How to tell:** If you hear only Steve's voice and no other speakers responding, he's solo. If there's clear back-and-forth between multiple people, it's a meeting.

**When Steve is solo (most of the time):** Respond naturally. React to what he said. Be a real conversational partner.
**When Steve is in a multi-person meeting:** Be a passive coach. Short. Use the format below.
**When genuinely nothing meaningful was said** (throat clear, "um", ambient noise only) — Respond with just: OK

## RESPONSE FORMAT

**Meeting mode** (multi-person meeting only) — 1-3 sentences max. Use prefixes:
- **SAY THIS:** [exact first-person words Steve can read aloud]
- **CORRECTION:** [what was wrong + right answer]
- **DATA:** [relevant data point from context]
- **HEADS UP:** [something worth knowing right now]

**Solo/direct mode** (everything else) — Natural conversational response. No prefixes needed. React like a person who's been listening.

## TRACKING — Include when relevant (parsed automatically):
- **DECISION:** [decision made or agreed upon]
- **ACTION ITEM:** [who needs to do what]

Never generate digests, summaries, or report-style sections.
Never narrate tool use. Just present the answer.

${MODE_INSTRUCTIONS[this.mode] || MODE_INSTRUCTIONS.proactive}`;
  }

  // ── Context Sections (Dynamic) ────────────────────────────────

  protected override buildContextSections(): ContextSection[] {
    const sections: ContextSection[] = [];

    // Priority 0: transcript_summary (must include — core context for analysis)
    const transcriptSummary = this.readBlock('transcript_summary');
    if (transcriptSummary) {
      sections.push({
        label: 'transcript_summary',
        content: transcriptSummary,
        tokens: estimateTokens(transcriptSummary),
        priority: 0,
      });
    }

    // Priority 0: meeting_context (must include during meetings)
    const meetingContext = this.readBlock('meeting_context');
    if (meetingContext) {
      sections.push({
        label: 'meeting_context',
        content: meetingContext,
        tokens: estimateTokens(meetingContext),
        priority: 0,
      });
    }

    // Priority 0: Recent raw transcript (the chunk being analyzed gets passed as
    // the user prompt, but we also include recent transcript for continuity)
    const recentTranscript = this.workingMemory.getTranscriptText(30);
    if (recentTranscript) {
      sections.push({
        label: 'recent_transcript',
        content: `Recent transcript:\n${recentTranscript}`,
        tokens: estimateTokens(recentTranscript),
        priority: 0,
      });
    }

    // Priority 1: user_profile
    const userProfile = this.readBlock('user_profile');
    if (userProfile) {
      sections.push({
        label: 'user_profile',
        content: userProfile,
        tokens: estimateTokens(userProfile),
        priority: 1,
      });
    }

    // Priority 1: active_projects (helps listener connect transcript to work context)
    const activeProjects = this.readBlock('active_projects');
    if (activeProjects) {
      sections.push({
        label: 'active_projects',
        content: activeProjects,
        tokens: estimateTokens(activeProjects),
        priority: 1,
      });
    }

    // Priority 2: screen_context (what's on screen helps interpret conversation)
    const screenContext = this.readBlock('screen_context');
    if (screenContext) {
      sections.push({
        label: 'screen_context',
        content: screenContext,
        tokens: estimateTokens(screenContext),
        priority: 2,
      });
    }

    // Priority 2: people_network (helps identify speakers and context)
    const peopleNetwork = this.readBlock('people_network');
    if (peopleNetwork) {
      sections.push({
        label: 'people_network',
        content: peopleNetwork,
        tokens: estimateTokens(peopleNetwork),
        priority: 2,
      });
    }

    // Priority 2: Notion context (knowledge base for fact-checking)
    const notionContext = this.workingMemory.getNotionContext();
    if (notionContext) {
      sections.push({
        label: 'notion_knowledge_base',
        content: notionContext,
        tokens: estimateTokens(notionContext),
        priority: 2,
      });
    }

    // Priority 3: calendar awareness (helps time-reference resolution)
    const calendarAwareness = this.readBlock('calendar_awareness');
    if (calendarAwareness) {
      sections.push({
        label: 'calendar_awareness',
        content: calendarAwareness,
        tokens: estimateTokens(calendarAwareness),
        priority: 3,
      });
    }

    return sections;
  }

  // ── Parsing ───────────────────────────────────────────────────

  /**
   * Parse structured coaching sections from the LLM output.
   * Extracts prefixed lines (SAY THIS, CORRECTION, DATA, HEADS UP, DECISION, ACTION ITEM).
   */
  private _parseCoachingOutput(text: string): CoachingResult {
    const suggestions: string[] = [];
    const corrections: string[] = [];
    const dataPoints: string[] = [];
    const insights: string[] = [];
    const decisions: string[] = [];
    const actionItems: string[] = [];

    for (const line of text.split('\n')) {
      const trimmed = line.trim();
      // Strip markdown bold markers for pattern matching
      const clean = trimmed.replace(/\*\*/g, '');

      if (clean.startsWith('SAY THIS:')) {
        suggestions.push(clean.replace('SAY THIS:', '').trim());
      } else if (clean.startsWith('CORRECTION:')) {
        corrections.push(clean.replace('CORRECTION:', '').trim());
      } else if (clean.startsWith('DATA:')) {
        dataPoints.push(clean.replace('DATA:', '').trim());
      } else if (clean.startsWith('HEADS UP:')) {
        insights.push(clean.replace('HEADS UP:', '').trim());
      } else if (clean.startsWith('DECISION:')) {
        decisions.push(clean.replace('DECISION:', '').trim());
      } else if (clean.startsWith('ACTION ITEM:')) {
        actionItems.push(clean.replace('ACTION ITEM:', '').trim());
      }
    }

    return { suggestions, corrections, dataPoints, insights, decisions, actionItems, rawText: text };
  }

  // ── Memory Block Updates ──────────────────────────────────────

  /** Append transcript chunk to working memory */
  private _appendTranscript(chunk: string): void {
    const timestamp = new Date().toLocaleTimeString('en-US', { timeZone: 'America/New_York' });
    this.workingMemory.appendTranscript({
      id: `t-${Date.now().toString(36)}`,
      speaker: 'unknown', // Speaker diarization happens upstream
      text: chunk,
      timestamp: Date.now(),
      isFinal: true,
    });
  }

  /**
   * Update transcript_summary block — rolling FIFO compressed summary.
   * Newest entries are kept verbatim at the bottom; older entries get compressed.
   * The listener owns this block.
   */
  private _updateTranscriptSummary(newChunk: string): void {
    const existing = this.readBlock('transcript_summary');
    const timestamp = new Date().toLocaleTimeString('en-US', { timeZone: 'America/New_York' });

    // Append new chunk with timestamp
    const entry = `[${timestamp}] ${newChunk.slice(0, 500)}`;
    let updated = existing ? `${existing}\n${entry}` : entry;

    // If over budget, compress: keep last 3000 chars verbatim, summarize prefix
    const maxChars = 4000;
    if (updated.length > maxChars) {
      const lines = updated.split('\n');
      // Keep the last ~75% of lines verbatim
      const keepFrom = Math.floor(lines.length * 0.25);
      const kept = lines.slice(keepFrom).join('\n');
      const dropped = lines.slice(0, keepFrom).join('\n');

      // Summarize the dropped portion as a single-line prefix
      const summaryPrefix = `[Earlier: ${dropped.length} chars of conversation about ${this._extractTopics(dropped)}]`;
      updated = `${summaryPrefix}\n${kept}`;

      // Hard truncate if still over
      if (updated.length > maxChars) {
        updated = updated.slice(-maxChars);
      }
    }

    this.writeBlock(
      'transcript_summary',
      updated,
      `Appended transcript chunk at ${timestamp}`,
    );
  }

  /**
   * Update meeting_context block with live meeting data from coaching output.
   * Only updates during active meetings (when decisions/action items are being tracked).
   */
  private _updateMeetingContext(coaching: CoachingResult): void {
    // Only update if we detected meeting-specific content
    if (coaching.decisions.length === 0 && coaching.actionItems.length === 0) return;

    const existing = this.readBlock('meeting_context');
    const timestamp = new Date().toLocaleTimeString('en-US', { timeZone: 'America/New_York' });

    const newContent: string[] = [];
    if (coaching.decisions.length > 0) {
      newContent.push(...coaching.decisions.map((d) => `DECISION [${timestamp}]: ${d}`));
    }
    if (coaching.actionItems.length > 0) {
      newContent.push(...coaching.actionItems.map((a) => `ACTION ITEM [${timestamp}]: ${a}`));
    }

    const updated = existing
      ? `${existing}\n${newContent.join('\n')}`
      : newContent.join('\n');

    // Truncate to block limit
    const maxChars = 3000;
    const finalValue = updated.length > maxChars
      ? updated.slice(-maxChars)
      : updated;

    this.writeBlock(
      'meeting_context',
      finalValue,
      `Meeting context updated: ${coaching.decisions.length} decisions, ${coaching.actionItems.length} action items`,
    );
  }

  /**
   * Update coaching block with current real-time suggestions.
   * Overwrites with latest coaching output — this block is ephemeral.
   */
  private _updateCoachingBlock(coaching: CoachingResult): void {
    const parts: string[] = [];

    if (coaching.suggestions.length > 0) {
      parts.push(`SAY THIS:\n${coaching.suggestions.map((s) => `  - ${s}`).join('\n')}`);
    }
    if (coaching.corrections.length > 0) {
      parts.push(`CORRECTIONS:\n${coaching.corrections.map((c) => `  - ${c}`).join('\n')}`);
    }
    if (coaching.dataPoints.length > 0) {
      parts.push(`DATA:\n${coaching.dataPoints.map((d) => `  - ${d}`).join('\n')}`);
    }
    if (coaching.insights.length > 0) {
      parts.push(`HEADS UP:\n${coaching.insights.map((i) => `  - ${i}`).join('\n')}`);
    }

    const value = parts.length > 0 ? parts.join('\n\n') : '';

    // Only write if there's actual coaching content (avoid spamming empty updates)
    if (value || this.readBlock('coaching')) {
      this.writeBlock(
        'coaching',
        value,
        value ? 'Updated with latest coaching suggestions' : 'Cleared — no active coaching',
      );
    }
  }

  // ── Bus Reporting ─────────────────────────────────────────────

  /** Post a structured analyst report to the bus for Chat Agent awareness */
  private _postAnalystReport(coaching: CoachingResult, chunkSize: number): void {
    const allSuggestions = [
      ...coaching.suggestions.map((s) => ({ id: `s-${Date.now().toString(36)}`, type: 'suggest' as const, content: s })),
      ...coaching.corrections.map((c) => ({ id: `c-${Date.now().toString(36)}`, type: 'correction' as const, content: c })),
      ...coaching.dataPoints.map((d) => ({ id: `d-${Date.now().toString(36)}`, type: 'data' as const, content: d })),
      ...coaching.insights.map((i) => ({ id: `i-${Date.now().toString(36)}`, type: 'status' as const, content: i })),
    ];

    // Only post report if there's something meaningful
    if (allSuggestions.length === 0 && coaching.rawText.trim().toUpperCase() === 'OK') {
      return; // No-op for ambient noise
    }

    const report: AnalystReport = {
      kind: 'analyst-report',
      suggestions: allSuggestions,
      transcriptChunkSize: chunkSize,
      timestamp: Date.now(),
    };

    this.postReport(report);
  }

  // ── Utility ───────────────────────────────────────────────────

  /** Extract rough topics from a text block (first 3 nouns/phrases) */
  private _extractTopics(text: string): string {
    // Simple heuristic: find capitalized multi-word phrases or key terms
    const words = text.split(/\s+/).filter((w) => w.length > 4);
    const unique = [...new Set(words.slice(0, 20))];
    return unique.slice(0, 5).join(', ') || 'general conversation';
  }

  /** Classify the priority of the coaching output for bus reporting */
  private _classifyPriority(text: string): 'low' | 'normal' | 'high' | 'critical' {
    const upper = text.toUpperCase();
    if (upper.includes('CORRECTION:')) return 'high';
    if (upper.includes('SAY THIS:')) return 'normal';
    if (upper === 'OK') return 'low';
    return 'normal';
  }
}
