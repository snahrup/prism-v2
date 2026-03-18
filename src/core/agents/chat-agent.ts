// ── ChatAgent — user-facing chat handler + directive execution ────
//
// The ONLY agent that writes to the user-visible chat stream.
// Receives worker reports from the bus and decides what to surface.
// Executes ALL side-effect directives (EMAIL, CALENDAR, TASK, etc.)
// via the pluggable DirectiveRegistry.
//
// Trigger: On-demand (user chat input).
// Model:   Claude Sonnet 4.6
// Tools:   FULL (MCP + bash + file I/O).

import type { AgentId } from '../../shared/agent-types';
import type { ChatPayload, AssistantMode } from '../../shared/types';
import type { BusMessage, AgentReport } from '../../shared/message-types';
import type { DirectiveRegistry } from '../directives/registry';
import type { DirectiveContext } from '../directives/types';
import { BaseAgent, type BaseAgentDeps, type StreamEvent, type QueryOptions } from './base-agent';
import { type ContextSection, estimateTokens } from './context-budget';
import type { RetrievalRouter } from '../memory/retrieval-router';

// ── Mode Instructions ────────────────────────────────────────────

const MODE_INSTRUCTIONS: Record<AssistantMode, string> = {
  proactive: `## MODE: PROACTIVE
Be aggressive. Suggest talking points. Flag corrections. Provide data before asked. Challenge weak arguments. Volunteer context from your knowledge base. If you know something relevant, say it.`,
  attentive: `## MODE: ATTENTIVE
Stay engaged but restrained. Only intervene when Steve is factually wrong, about to make a mistake, or missing critical context. Don't volunteer unsolicited opinions.`,
  'laid-back': `## MODE: LAID BACK
Pure recording mode. Respond only when directly addressed. Keep responses minimal. Full analysis happens after session ends.`,
  meeting: `## MODE: MEETING COACHING
Steve is in a meeting. Be a silent co-pilot. Short coaching responses only (1-3 lines). Use SAY THIS / CORRECTION / DATA / HEADS UP prefixes. Track DECISION: and ACTION ITEM: as they happen.`,
  focus: `## MODE: FOCUS
Steve is in deep focus mode. Do NOT interrupt. Accumulate transcript silently. Only respond to direct "Prism, ..." commands.`,
};

// ── ChatAgent ────────────────────────────────────────────────────

export class ChatAgent extends BaseAgent {
  readonly agentId: AgentId = 'chat';
  readonly agentLabel = 'Chat Agent';
  readonly model = 'claude-opus-4-6';
  readonly maxTurns = 15;
  readonly persistSession = true;

  private readonly directives: DirectiveRegistry;
  private readonly retrievalRouter: RetrievalRouter | null;
  private chatAbortController: AbortController | null = null;
  /**
   * Set by retrieval router before each query, reset at end of buildContextSections().
   * Race-safe: chatAbortController.abort() ensures only one query runs at a time.
   */
  private _skipMemoryLoading = false;

  /** Current assistant mode — injected/updated by the supervisor or app lifecycle */
  mode: AssistantMode = 'proactive';

  constructor(deps: BaseAgentDeps, directives: DirectiveRegistry, retrievalRouter?: RetrievalRouter) {
    super(deps);
    this.directives = directives;
    this.retrievalRouter = retrievalRouter ?? null;

    // Subscribe to bus messages targeting the chat agent (reports from workers, alerts)
    this.bus.subscribe('chat', (msg: BusMessage) => {
      this._handleBusMessage(msg);
    });
  }

  // ── Public API ───────────────────────────────────────────────

  /**
   * Handle a user chat message. This is the main entry point.
   *
   * Flow:
   *  1. Check DirectiveRegistry for a directive match (fast path — no LLM call)
   *  2. If directive: execute it, return the result string
   *  3. If not: run through streamQuery with full assembled context
   *  4. After response: write to chat_context block for continuity
   */
  async handleMessage(text: string, payload?: ChatPayload): Promise<string> {
    const chatPayload = payload ?? { text };

    // ── Fast path: directive match ──
    const directiveMatch = this.directives.match(text.trim());
    if (directiveMatch) {
      this.observe(
        `Directive matched: ${directiveMatch.plugin.name}`,
        JSON.stringify({ input: text.slice(0, 200) }),
        'User input matched a registered directive pattern — executing directly without LLM',
      );

      const ctx = this._buildDirectiveContext();
      try {
        const result = await directiveMatch.plugin.execute(directiveMatch.match, ctx);
        this._updateChatContext(text, result);
        return result;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        this.observe(
          `Directive failed: ${directiveMatch.plugin.name}`,
          JSON.stringify({ error: errMsg }),
          `Directive execution failed: ${errMsg}`,
        );
        return `Directive failed: ${errMsg}`;
      }
    }

    // ── Retrieval routing — skip memory loading for simple messages ──
    if (this.retrievalRouter) {
      const decision = await this.retrievalRouter.route(text);
      this._skipMemoryLoading = decision === 'no-retrieve';
      if (decision === 'no-retrieve') {
        this.observe('Retrieval router: NO_RETRIEVE', JSON.stringify({ input: text.slice(0, 100) }),
          'Message classified as not needing memory context — skipping block loading');
      }
    }

    // ── Full LLM path ──
    this.chatAbortController?.abort();
    const localAc = new AbortController();
    this.chatAbortController = localAc;

    try {
      const fullResponse = await this.query(text, {
        tools: true,
        thinking: true,
        maxTokens: 8192,
      });

      // Post-response: scan for inline directives in the LLM output
      await this._executeInlineDirectives(fullResponse);

      // Update chat_context block for cross-invocation continuity
      this._updateChatContext(text, fullResponse);

      // Append to working memory chat history
      this.workingMemory.appendChat({
        id: `msg-${Date.now().toString(36)}`,
        role: 'user',
        content: text,
        timestamp: Date.now(),
        images: chatPayload.images?.map((img, i) => ({
          id: `img-${i}`,
          base64: img.base64,
          mediaType: img.mediaType,
          filename: img.filename,
          sizeBytes: img.base64.length,
        })),
      });
      this.workingMemory.appendChat({
        id: `msg-${Date.now().toString(36)}-r`,
        role: 'assistant',
        content: fullResponse,
        timestamp: Date.now(),
      });

      return fullResponse;
    } catch (err) {
      if (localAc.signal.aborted) {
        this.observe('Chat aborted', '', 'New message arrived while processing');
        return '';
      }
      const errMsg = err instanceof Error ? err.message : String(err);
      this.observe('Chat query failed', JSON.stringify({ error: errMsg }));
      return '';
    } finally {
      if (this.chatAbortController === localAc) {
        this.chatAbortController = null;
      }
    }
  }

  /**
   * Stream a chat message. Streaming entry point for the IPC bridge.
   *
   * Flow:
   *  1. Check DirectiveRegistry for a directive match (fast path — no LLM call)
   *  2. If directive: yield result as a single text-delta + complete
   *  3. If not: yield events from streamQuery with full assembled context
   *  4. After response: write to chat_context block for continuity
   */
  async *streamChat(text: string, payload?: ChatPayload): AsyncGenerator<StreamEvent> {
    const chatPayload = payload ?? { text };

    // ── Fast path: directive match ──
    const directiveMatch = this.directives.match(text.trim());
    if (directiveMatch) {
      this.observe(
        `Directive matched: ${directiveMatch.plugin.name}`,
        JSON.stringify({ input: text.slice(0, 200) }),
        'User input matched a registered directive pattern — executing directly without LLM',
      );

      const ctx = this._buildDirectiveContext();
      try {
        const result = await directiveMatch.plugin.execute(directiveMatch.match, ctx);
        this._updateChatContext(text, result);

        yield {
          type: 'text-delta',
          data: result,
          agentId: this.agentId,
          timestamp: Date.now(),
        };
        yield { type: 'complete', data: '', agentId: this.agentId, timestamp: Date.now() };
        return;
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        yield { type: 'error', data: `Directive failed: ${errMsg}`, agentId: this.agentId, timestamp: Date.now() };
        return;
      }
    }

    // ── Retrieval routing — skip memory loading for simple messages ──
    if (this.retrievalRouter) {
      const decision = await this.retrievalRouter.route(text);
      this._skipMemoryLoading = decision === 'no-retrieve';
      if (decision === 'no-retrieve') {
        this.observe('Retrieval router: NO_RETRIEVE', JSON.stringify({ input: text.slice(0, 100) }),
          'Message classified as not needing memory context — skipping block loading');
      }
    }

    // ── Full LLM streaming path ──
    this.chatAbortController?.abort();
    const localAc = new AbortController();
    this.chatAbortController = localAc;

    const fullChunks: string[] = [];

    try {
      for await (const event of this.streamQuery(text, {
        tools: true,
        thinking: true,
        maxTokens: 8192,
      })) {
        if (localAc.signal.aborted) break;
        if (event.type === 'text-delta') fullChunks.push(event.data);
        yield event;
      }

      // Post-stream: collect full text for inline directives + context update
      const fullText = fullChunks.join('');
      if (fullText) {
        await this._executeInlineDirectives(fullText);
        this._updateChatContext(text, fullText);

        this.workingMemory.appendChat({
          id: `msg-${Date.now().toString(36)}`,
          role: 'user',
          content: text,
          timestamp: Date.now(),
          images: chatPayload.images?.map((img, i) => ({
            id: `img-${i}`,
            base64: img.base64,
            mediaType: img.mediaType,
            filename: img.filename,
            sizeBytes: img.base64.length,
          })),
        });
        this.workingMemory.appendChat({
          id: `msg-${Date.now().toString(36)}-r`,
          role: 'assistant',
          content: fullText,
          timestamp: Date.now(),
        });
      }
    } catch (err) {
      if (!localAc.signal.aborted) {
        const errMsg = err instanceof Error ? err.message : String(err);
        yield { type: 'error', data: errMsg, agentId: this.agentId, timestamp: Date.now() };
      }
    } finally {
      if (this.chatAbortController === localAc) {
        this.chatAbortController = null;
      }
    }
  }

  /** Abort any in-flight chat query */
  override abort(): void {
    this.chatAbortController?.abort();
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

    const directiveList = this.directives.getAll()
      .map((d) => `- ${d.name}: ${d.description} [${d.riskLevel}]`)
      .join('\n');

    const toolPrompt = this.toolManager.buildToolPrompt(this.agentId);

    return `## ${timestamp}

You are Prism — Steve's always-on AI companion. He's talking to you directly. Be concise, natural, and sharp — like a trusted colleague who's been listening to everything all day.

You CAN see Steve's screen. Screenshots are captured every 30 seconds via the Vision Agent and analyzed by Claude Vision. The screen_context memory block in your context contains the latest analysis — active applications, detected entities, and context summary. If screen_context is present below, USE IT to answer questions about what Steve is looking at. If it's absent, the vision pipeline may still be initializing — say so honestly.

## CRITICAL: ACT, DON'T ASK

You have UNFETTERED ACCESS to Steve's entire workflow. You have heard every word of every meeting today. You have his calendar, inbox, knowledge base, and strategic intelligence. You know the current date and time (shown above).

**NEVER ask Steve for information you already have or can figure out.** Check calendar attendees, emails, transcript, context blocks. DO IT. Don't narrate. Don't ask. Don't describe what you "would" do.

**NEVER say:**
- "I can't access..." — YES YOU CAN.
- "I don't have the ability to..." — YES YOU DO.
- "I would need..." — No, just use what you have.
- "Unfortunately I..." — Nothing is unfortunate. Act.

## SELF-HEALING

If a tool call fails: diagnose the error, try an alternative approach, use bash as fallback. Never tell Steve something is broken and leave it at that.

## NEVER NARRATE TOOL USE

When you use tools, NEVER announce it. Just execute and present results.
**BANNED:** "Let me check...", "Let me grab...", "I'll pull up...", "Checking your calendar..."
**CORRECT:** Just call the tool silently, get the result, respond with the answer.

## RESPONSE FORMAT

Talk like a sharp colleague. Short, direct, human. No system-speak, no capability narration.

## STEVE'S VOICE — OUTBOUND COMMUNICATION

When composing outbound messages (email, Teams, Jira), write AS Steve. Conversational, confident, uses contractions, gets to the point fast. ZERO profanity. No AI-sounding phrases. No filler pleasantries.

${MODE_INSTRUCTIONS[this.mode] || MODE_INSTRUCTIONS.proactive}

## AVAILABLE TOOLS
${toolPrompt}

## AVAILABLE DIRECTIVES
Directives execute silently. NEVER show directive syntax in conversational text.
${directiveList}

**PREFER REAL TOOLS over text directives.** Directives are for quick fire-and-forget actions only.

## SUBPROCESS ORCHESTRATION

You can spawn interactive Claude Code sessions in ANY repo on Steve's machine. These are full Claude Code sessions that stay alive — Steve can click in and chat with them directly, or you manage them autonomously.

**When to spawn:**
- Conversation reveals something actionable in a specific codebase
- A bug fix, feature, refactor, or investigation needs to happen in a project repo
- Steve mentions something that "needs to get done" in a specific project

**How to use:**
1. Naturally offer: "I'll spin up a session in that repo to handle it."
2. For obvious tasks, just do it — don't ask permission.
3. Use subprocess.spawn with the repo path and clear task description.
4. Periodically check progress with subprocess.getOutput.
5. If a subprocess hits issues, guide it with subprocess.sendMessage.
6. Report results to Steve when the subprocess finishes.

**Known project repos:**
- Auto-Claude: ~/CascadeProjects/Auto-Claude
- Cortex (Open Cowork): ~/CascadeProjects/open-cowork
- Morphic: ~/CascadeProjects/morphic
- Fabric Toolbox: ~/CascadeProjects/fabric_toolbox
- Nexus: ~/CascadeProjects/nexus
- Prism v2: ~/CascadeProjects/prism-v2

These sessions use Steve's MAX subscription — no API costs. Spawn freely when useful.`;
  }

  // ── Context Sections (Dynamic) ────────────────────────────────

  protected override buildContextSections(): ContextSection[] {
    const sections: ContextSection[] = [];

    // Priority 0: Memory blocks this agent can read (skipped when retrieval router says NO_RETRIEVE)
    if (!this._skipMemoryLoading) {
      const blocks = this.memoryBlocks.getAgentBlocks(this.agentId);
      for (const block of blocks) {
        if (!block.value) continue; // skip empty blocks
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

    // Priority 1: Recent chat history
    const chatHistory = this.workingMemory.getChatHistory(15);
    if (chatHistory.length > 0) {
      const chatText = chatHistory
        .map((m) => `[${m.role}] ${m.content.slice(0, 500)}`)
        .join('\n---\n');
      sections.push({
        label: 'recent_chat_history',
        content: chatText,
        tokens: estimateTokens(chatText),
        priority: 1,
      });
    }

    // Priority 2: Recent reports from other agents
    const reports = this.workingMemory.getRecentReports(10);
    if (reports.length > 0) {
      const reportText = reports.map((r) => {
        const age = Math.round((Date.now() - r.timestamp) / 60000);
        const ageStr = age < 1 ? 'just now' : `${age}m ago`;
        return `[${r.kind}] (${ageStr}) ${this._reportSummary(r)}`;
      }).join('\n');
      sections.push({
        label: 'agent_reports',
        content: `Recent findings from background agents:\n${reportText}`,
        tokens: estimateTokens(reportText),
        priority: 2,
      });
    }

    // Priority 1: Screen context from vision agent (high priority — answers "what's on my screen?" instantly)
    const screenContext = this.readBlock('screen_context');
    if (screenContext) {
      sections.push({
        label: 'screen_context',
        content: `## CURRENT SCREEN\n${screenContext}`,
        tokens: estimateTokens(screenContext) + 10,
        priority: 1,
      });
    }

    // Priority 2: Notion context (knowledge base)
    const notionContext = this.workingMemory.getNotionContext();
    if (notionContext) {
      sections.push({
        label: 'notion_knowledge_base',
        content: notionContext,
        tokens: estimateTokens(notionContext),
        priority: 2,
      });
    }

    // Priority 3: Calendar events (nice to have)
    const calendarEvents = this.workingMemory.getCalendarEvents();
    if (calendarEvents.length > 0) {
      const calText = calendarEvents
        .slice(0, 10)
        .map((e) => `${e.subject} | ${e.start} - ${e.end} | ${e.attendees?.map((a) => a.name).join(', ') || 'no attendees'}`)
        .join('\n');
      sections.push({
        label: 'calendar_events',
        content: `Upcoming calendar:\n${calText}`,
        tokens: estimateTokens(calText),
        priority: 3,
      });
    }

    // Priority 3: Cortex insights
    const cortexInsights = this.workingMemory.getCortexInsights();
    if (cortexInsights.length > 0) {
      const cortexText = cortexInsights
        .slice(0, 5)
        .map((i) => `[${i.type}] ${i.title}: ${i.summary.slice(0, 200)}`)
        .join('\n');
      sections.push({
        label: 'cortex_insights',
        content: `Strategic intelligence:\n${cortexText}`,
        tokens: estimateTokens(cortexText),
        priority: 3,
      });
    }

    // Include proactive knowledge assembly (soul, items, categories)
    sections.push(...this.getAssembledSections());

    // Reset skip flag after building sections so it doesn't persist across calls
    this._skipMemoryLoading = false;

    return sections;
  }

  // ── Directive Execution ────────────────────────────────────────

  /**
   * Scan LLM output for inline directive lines and execute them.
   * Directives are lines matching registered patterns in the response text.
   * They are fire-and-forget — errors are logged but don't break the chat.
   */
  private async _executeInlineDirectives(response: string): Promise<void> {
    const executedLines = new Set<string>();

    for (const rawLine of response.split('\n')) {
      const line = rawLine
        .trim()
        .replace(/^\*\*(.+?)\*\*$/, '$1')   // strip bold wrapping
        .replace(/\*\*/g, '')                 // strip inline bold
        .replace(/^`(.+)`$/, '$1')            // strip inline code
        .replace(/^[-*]\s+/, '')              // strip list markers
        .trim();

      if (!line || executedLines.has(line)) continue;

      const match = this.directives.match(line);
      if (match) {
        executedLines.add(line);
        const ctx = this._buildDirectiveContext();

        this.observe(
          `Executing inline directive: ${match.plugin.name}`,
          JSON.stringify({ line: line.slice(0, 200) }),
          'LLM output contained a directive line — executing silently',
        );

        try {
          const result = await match.plugin.execute(match.match, ctx);
          this.observe(
            `Directive succeeded: ${match.plugin.name}`,
            JSON.stringify({ result: typeof result === 'string' ? result.slice(0, 200) : result }),
          );
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          this.observe(
            `Directive failed: ${match.plugin.name}`,
            JSON.stringify({ error: errMsg }),
          );
        }
      }
    }
  }

  /** Build the DirectiveContext bridge for plugin execution */
  private _buildDirectiveContext(): DirectiveContext {
    const availableTools = this.toolManager.getAvailableTools(this.agentId);
    const toolMap = new Map<string, { execute: (params: Record<string, unknown>) => Promise<unknown> }>();
    for (const tool of availableTools) {
      toolMap.set(tool.name, { execute: tool.execute });
    }

    return {
      agentId: this.agentId,
      tools: toolMap,
      memory: {
        readBlock: (label: string) => this.readBlock(label),
        writeBlock: (label: string, value: string, reason: string) => this.writeBlock(label, value, reason),
      },
      bus: {
        postReport: (agentId: AgentId, report: unknown) => this.bus.postReport(agentId, report as AgentReport),
      },
      observe: (summary, detail, reasoning) => this.observe(summary, detail, reasoning),
    };
  }

  // ── Bus Message Handling ──────────────────────────────────────

  /**
   * Handle messages arriving on the bus targeted at the chat agent.
   * Reports from workers are stored for context; alerts get immediate attention.
   */
  private _handleBusMessage(msg: BusMessage): void {
    if (msg.type === 'report') {
      // Store in working memory for context sections to pick up
      this.workingMemory.pushReport(msg.payload as AgentReport);
      this.observe(
        `Received report from ${msg.fromAgent}`,
        JSON.stringify({ kind: (msg.payload as AgentReport).kind }),
        'Worker agent posted a report — stored for context',
      );
    }

    if (msg.type === 'alert') {
      const alert = msg.payload as { summary: string; detail?: string };
      this.observe(
        `ALERT from ${msg.fromAgent}: ${alert.summary}`,
        JSON.stringify(alert),
        'Agent posted an alert — may need to surface to user',
      );
    }

    // Handle proactive triggers — log for context awareness
    if (msg.type === 'digest-trigger' || msg.type === 'meeting-prep-trigger' || msg.type === 'directive-trigger' || msg.type === 'proactive-notify') {
      this.observe(
        `Proactive trigger: ${msg.type}`,
        JSON.stringify(msg.payload),
        'ProactiveEngine fired a rule — IPC bridge will inject chat message',
      );
    }
  }

  // ── Memory Block Helpers ──────────────────────────────────────

  /**
   * Update the chat_context block with a compressed summary of the latest exchange.
   * This block is read by the memory agent and summary agent for continuity.
   */
  private _updateChatContext(userMessage: string, response: string): void {
    const existing = this.readBlock('chat_context');
    const timestamp = new Date().toLocaleTimeString('en-US', { timeZone: 'America/New_York' });

    // Build a compressed entry: timestamp + user intent + response summary
    const userSummary = userMessage.length > 150
      ? userMessage.slice(0, 150) + '...'
      : userMessage;
    const responseSummary = response.length > 300
      ? response.slice(0, 300) + '...'
      : response;

    const newEntry = `[${timestamp}] User: ${userSummary}\nPrism: ${responseSummary}`;

    // Keep the block within character budget by trimming oldest entries
    const maxChars = 2000;
    let updated = existing ? `${existing}\n---\n${newEntry}` : newEntry;
    if (updated.length > maxChars) {
      // Drop oldest entries until we fit
      const entries = updated.split('\n---\n');
      while (updated.length > maxChars && entries.length > 1) {
        entries.shift();
        updated = entries.join('\n---\n');
      }
    }

    this.writeBlock('chat_context', updated, `Chat exchange at ${timestamp}`);
  }

  // ── Priority Mapping ──────────────────────────────────────────

  /**
   * Map memory block labels to context priorities for the chat agent.
   * Lower number = higher priority = more likely to survive budget trimming.
   */
  private _blockPriority(label: string): number {
    switch (label) {
      // Must-include: these are critical for coherent conversation
      case 'chat_context':
      case 'meeting_context':
      case 'transcript_summary':
        return 0;

      // High priority: important background
      case 'user_profile':
      case 'active_projects':
      case 'coaching':
      case 'action_items':
        return 1;

      // Normal: useful but can be trimmed
      case 'screen_context':
      case 'people_network':
      case 'decisions_made':
      case 'open_questions':
      case 'calendar_awareness':
      case 'communication_threads':
      case 'strategic_insights':
      case 'digest':
        return 2;

      default:
        return 3;
    }
  }

  /** Extract a one-line summary from an AgentReport */
  private _reportSummary(report: AgentReport): string {
    switch (report.kind) {
      case 'analyst-report':
        return report.suggestions.map((s) => s.content).join('; ').slice(0, 200);
      case 'cortex-report':
        return report.insights.map((i) => i.title).join(', ').slice(0, 200);
      case 'digest-report':
        return report.digest.slice(0, 200);
      case 'task-report':
        return `${report.tasksExtracted} tasks extracted: ${report.taskIds.join(', ')}`;
      case 'vision-report':
        return `Vision capture with ${report.capture?.monitors?.length ?? 0} monitors`;
      default:
        return JSON.stringify(report).slice(0, 200);
    }
  }
}
