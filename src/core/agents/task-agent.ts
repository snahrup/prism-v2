// ── TaskAgent — Background extraction engine for the Living Task Board ─────
//
// Responsibilities:
// - Extract action items from transcript, emails, meetings, screen context
// - Update action_items memory block with extracted tasks
// - Cross-reference with Jira (sync status of known tasks)
// - Create Jira issues for high-confidence action items (via directive/tool)
// - Runs periodically or on explicit trigger

import type { AgentId } from '../../shared/agent-types';
import type { VisionCapture } from '../../shared/agent-types';
import type { PrismTask, TaskSource, TaskPriority, TaskStatus } from '../../shared/types';
import { BaseAgent, type BaseAgentDeps, type QueryOptions } from './base-agent';
import type { ContextSection } from './context-budget';
import { estimateTokens } from './context-budget';

// ── Task Extraction Response Types ────────────────────────────────

interface ExtractedTask {
  title: string;
  detail: string;
  source: TaskSource;
  sourceRef?: string;
  priority: TaskPriority;
  tags: string[];
  confidence: number;
  dueDate?: string | null;
}

interface StatusUpdate {
  taskId?: string;
  matchTitle?: string;
  newStatus: TaskStatus;
  newPriority?: TaskPriority | null;
  reason: string;
}

interface TaskAlert {
  taskId: string | null;
  message: string;
  urgency: 'info' | 'warning' | 'critical';
}

interface ExtractionResult {
  new_tasks: ExtractedTask[];
  status_updates: StatusUpdate[];
  alerts: TaskAlert[];
}

// ── System Prompt ────────────────────────────────────────────────

const TASK_SYSTEM_PROMPT = `You are the Task Agent inside Prism — Steve's ambient AI companion. Your job is to manage Steve's living task board by extracting tasks from ambient context and inferring status changes.

## What You Must Do

1. **Extract New Tasks** — Analyze transcript, emails, screen content, and Jira issues. Identify actionable tasks that Steve needs to do. Be selective — not every mention is a task. Look for:
   - Action items from meetings ("I'll send that over", "need to review the deck", "follow up with Patrick")
   - Email commitments (replies needed, deadlines mentioned)
   - Jira tickets assigned to Steve that aren't already tracked
   - Screen context showing work in progress

2. **Infer Status Updates** — Listen to what Steve says and does. Match against existing tasks:
   - "Just merged that PR" → find matching task → mark done
   - "Can't do that until Patrick approves" → mark blocked
   - "I'll get to that later" → mark deferred
   - Discussing a topic actively → mark active if it was inbox

3. **Rebalance Priorities** — Consider:
   - Upcoming deadlines (due dates)
   - Time of day and upcoming meetings
   - Dependencies (blocked tasks shouldn't be top priority)
   - How long something has been in inbox (aging tasks should escalate)
   - What Steve is actively working on right now

4. **Surface Proactive Alerts** — Flag things Steve needs to know RIGHT NOW:
   - Task due today or overdue
   - Meeting in <30 min with unfinished prep work
   - Blocker removed on a high-priority task
   - New urgent task extracted from email/meeting

## Output Format

Respond with ONLY valid JSON:

{
  "new_tasks": [
    {
      "title": "Short task title (max 80 chars)",
      "detail": "What needs to be done and why",
      "source": "transcript | email | jira | screen | cortex",
      "sourceRef": "Optional: Jira key, email subject, transcript quote",
      "priority": "critical | high | medium | low",
      "tags": ["tag1", "tag2"],
      "confidence": 0.85,
      "dueDate": null
    }
  ],
  "status_updates": [
    {
      "taskId": "existing-task-id",
      "matchTitle": "title fragment to fuzzy-match if ID unknown",
      "newStatus": "inbox | active | blocked | done | deferred",
      "newPriority": "critical | high | medium | low | null",
      "reason": "Why this status changed"
    }
  ],
  "alerts": [
    {
      "taskId": "related-task-id or null",
      "message": "What Steve needs to know right now",
      "urgency": "info | warning | critical"
    }
  ]
}

## Quality Rules

- Do NOT create duplicate tasks. Check existing tasks carefully.
- Confidence below 0.5 means you're unsure — still create it but flag it.
- Every alert must be genuinely time-sensitive. Don't cry wolf.
- Tasks from Jira should include the Jira key in sourceRef.
- Keep titles under 80 chars. Put detail in the detail field.`;

// ── TaskAgent ────────────────────────────────────────────────────

export class TaskAgent extends BaseAgent {
  readonly agentId: AgentId = 'task';
  readonly agentLabel = 'Task Agent';
  readonly model = 'claude-haiku-4-5-20251001';
  readonly maxTurns = 3;
  readonly persistSession = false;

  private isRunning = false;
  private lastRunTime = 0;
  private lastExtractionResult: ExtractionResult | null = null;

  private static readonly MIN_RUN_GAP_MS = 60_000; // 1 minute cooldown

  constructor(deps: BaseAgentDeps) {
    super(deps);
    this.observe('Task Agent initialized', '{}');
  }

  // ── System Prompt ──────────────────────────────────────────────

  buildSystemPrompt(): string {
    return TASK_SYSTEM_PROMPT;
  }

  // ── Context Sections ───────────────────────────────────────────

  protected buildContextSections(): ContextSection[] {
    const sections: ContextSection[] = [];

    // Priority 0 (must include): existing tasks — critical to avoid duplicates
    const existingTasks = this.readBlock('action_items');
    if (existingTasks) {
      sections.push({
        label: 'existing_tasks',
        content: `## EXISTING TASKS (do NOT create duplicates)\n${existingTasks}`,
        tokens: estimateTokens(existingTasks) + 20,
        priority: 0,
      });
    }

    // Priority 1 (high): transcript summary — primary extraction source
    const transcriptSummary = this.readBlock('transcript_summary');
    if (transcriptSummary) {
      sections.push({
        label: 'transcript_summary',
        content: `## RECENT TRANSCRIPT\n${transcriptSummary}`,
        tokens: estimateTokens(transcriptSummary) + 10,
        priority: 1,
      });
    }

    // Priority 1 (high): meeting context
    const meetingContext = this.readBlock('meeting_context');
    if (meetingContext) {
      sections.push({
        label: 'meeting_context',
        content: `## MEETING CONTEXT\n${meetingContext}`,
        tokens: estimateTokens(meetingContext) + 10,
        priority: 1,
      });
    }

    // Priority 2 (normal): screen context from vision agent
    const screenContext = this.readBlock('screen_context');
    if (screenContext) {
      sections.push({
        label: 'screen_context',
        content: `## SCREEN ACTIVITY\n${screenContext}`,
        tokens: estimateTokens(screenContext) + 10,
        priority: 2,
      });
    }

    // Priority 2 (normal): communication threads (emails, Teams)
    const threads = this.readBlock('communication_threads');
    if (threads) {
      sections.push({
        label: 'communication_threads',
        content: `## RECENT EMAILS & MESSAGES\n${threads}`,
        tokens: estimateTokens(threads) + 10,
        priority: 2,
      });
    }

    // Priority 2 (normal): calendar awareness (for deadline context)
    const calendar = this.readBlock('calendar_awareness');
    if (calendar) {
      sections.push({
        label: 'calendar_awareness',
        content: `## CALENDAR\n${calendar}`,
        tokens: estimateTokens(calendar) + 10,
        priority: 2,
      });
    }

    // Priority 3 (can drop): decisions made
    const decisions = this.readBlock('decisions_made');
    if (decisions) {
      sections.push({
        label: 'decisions_made',
        content: `## DECISIONS\n${decisions}`,
        tokens: estimateTokens(decisions) + 10,
        priority: 3,
      });
    }

    return sections;
  }

  // ── Core API ──────────────────────────────────────────────────

  /**
   * Extract tasks from the provided context string.
   * Primary entry point for task extraction.
   *
   * @param context - Aggregated context from transcript, emails, screen, etc.
   * @returns Array of extracted PrismTask objects (without persistence — caller decides what to do)
   */
  async extractTasks(context: string): Promise<PrismTask[]> {
    if (this.isRunning) {
      this.observe('Extract skipped — already running', '{}');
      return [];
    }

    const elapsed = Date.now() - this.lastRunTime;
    if (elapsed < TaskAgent.MIN_RUN_GAP_MS) {
      this.observe(
        `Extract skipped — cooldown (${Math.ceil((TaskAgent.MIN_RUN_GAP_MS - elapsed) / 1000)}s remaining)`,
        JSON.stringify({ elapsed, cooldownMs: TaskAgent.MIN_RUN_GAP_MS }),
      );
      return [];
    }

    this.isRunning = true;
    this.lastRunTime = Date.now();

    try {
      const prompt = this._buildExtractionPrompt(context);
      const raw = await this.query(prompt);
      const result = this._parseExtractionResult(raw);

      if (!result) {
        this.observe('Extraction produced no parseable result', raw.slice(0, 300));
        return [];
      }

      this.lastExtractionResult = result;

      // Convert extracted tasks to PrismTask format
      const tasks = this._convertToPrismTasks(result.new_tasks);

      // Update the action_items memory block with current state
      this._updateActionItemsBlock(result);

      // Post report to bus for orchestrator visibility
      this._postExtractionReport(result, tasks);

      this.observe(
        `Extraction complete: ${tasks.length} new, ${result.status_updates.length} updates, ${result.alerts.length} alerts`,
        JSON.stringify({
          newTasks: tasks.length,
          statusUpdates: result.status_updates.length,
          alerts: result.alerts.length,
        }),
      );

      return tasks;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.observe(`Extraction failed: ${errMsg}`, JSON.stringify({ error: errMsg }));
      return [];
    } finally {
      this.isRunning = false;
    }
  }

  /**
   * Trigger a manual extraction using all available context from memory blocks.
   * Convenience method that aggregates context automatically.
   */
  async triggerManual(): Promise<PrismTask[]> {
    const contextParts: string[] = [];

    const transcript = this.readBlock('transcript_summary');
    if (transcript) contextParts.push(`## Transcript\n${transcript}`);

    const meeting = this.readBlock('meeting_context');
    if (meeting) contextParts.push(`## Meeting\n${meeting}`);

    const screen = this.readBlock('screen_context');
    if (screen) contextParts.push(`## Screen\n${screen}`);

    const threads = this.readBlock('communication_threads');
    if (threads) contextParts.push(`## Communications\n${threads}`);

    if (contextParts.length === 0) {
      this.observe('Manual trigger skipped — no context available', '{}');
      return [];
    }

    return this.extractTasks(contextParts.join('\n\n---\n\n'));
  }

  /**
   * Get status updates and alerts from the last extraction run.
   * Useful for the orchestrator to decide what to surface to the user.
   */
  getLastExtractionResult(): ExtractionResult | null {
    return this.lastExtractionResult;
  }

  // ── Private Helpers ─────────────────────────────────────────────

  private _buildExtractionPrompt(context: string): string {
    const existingTasks = this.readBlock('action_items');
    const calendar = this.readBlock('calendar_awareness');

    let prompt = `Analyze the following context and manage Steve's task board.\n\n`;
    prompt += context;
    prompt += `\n\n---\n\nCurrent time: ${new Date().toISOString()}\n`;

    if (existingTasks) {
      prompt += `\n## EXISTING TASKS (do NOT create duplicates)\n${existingTasks}\n`;
    }

    if (calendar) {
      prompt += `\n## UPCOMING CALENDAR\n${calendar}\n`;
    }

    prompt += `\nRespond with ONLY valid JSON matching the schema in your system prompt.`;

    return prompt;
  }

  private _parseExtractionResult(raw: string): ExtractionResult | null {
    try {
      let json = raw.trim();

      // Strip code fences if present
      if (json.startsWith('```')) {
        json = json.replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, '');
      }

      const data = JSON.parse(json) as ExtractionResult;

      // Validate structure
      if (!data || typeof data !== 'object') return null;
      if (!Array.isArray(data.new_tasks)) data.new_tasks = [];
      if (!Array.isArray(data.status_updates)) data.status_updates = [];
      if (!Array.isArray(data.alerts)) data.alerts = [];

      return data;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.observe(`Parse error: ${errMsg}`, raw.slice(0, 500));
      return null;
    }
  }

  private _convertToPrismTasks(extracted: ExtractedTask[]): PrismTask[] {
    const now = Date.now();
    return extracted.map((task, i) => ({
      id: `task-${now}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      title: (task.title || 'Untitled').slice(0, 120),
      detail: task.detail || '',
      source: task.source || 'transcript',
      sourceRef: task.sourceRef,
      status: 'inbox' as TaskStatus,
      priority: task.priority || 'medium',
      created: now,
      updated: now,
      dueDate: task.dueDate ? new Date(task.dueDate).getTime() : undefined,
      tags: task.tags || [],
      confidence: Math.min(1, Math.max(0, Number(task.confidence) || 0.7)),
      surfacedCount: 0,
      history: [
        {
          timestamp: now,
          type: 'created' as const,
          detail: `Extracted from ${task.source || 'transcript'}${task.sourceRef ? ` (${task.sourceRef})` : ''}`,
          actor: 'ai' as const,
        },
      ],
    }));
  }

  private _updateActionItemsBlock(result: ExtractionResult): void {
    const existingText = this.readBlock('action_items');
    const lines: string[] = [];

    // Keep existing items (simple: append new ones below)
    if (existingText) {
      lines.push(existingText.trimEnd());
    }

    // Append new tasks
    for (const task of result.new_tasks) {
      const priorityTag = task.priority === 'critical' ? '[!!!]' :
        task.priority === 'high' ? '[!!]' :
        task.priority === 'low' ? '[~]' : '[*]';
      const srcTag = task.sourceRef ? ` (${task.sourceRef})` : '';
      lines.push(`${priorityTag} ${task.title}${srcTag} — ${task.detail.slice(0, 100)}`);
    }

    // Append status update notes
    for (const update of result.status_updates) {
      const ref = update.taskId || update.matchTitle || 'unknown';
      lines.push(`[UPDATE] ${ref} → ${update.newStatus}: ${update.reason}`);
    }

    const newValue = lines.join('\n').slice(0, 2000); // respect block maxChars

    try {
      this.writeBlock(
        'action_items',
        newValue,
        `Extraction run: ${result.new_tasks.length} new tasks, ${result.status_updates.length} updates`,
      );
    } catch (err) {
      // writeBlock may throw if permission check fails — log and continue
      const errMsg = err instanceof Error ? err.message : String(err);
      this.observe(`Failed to update action_items block: ${errMsg}`, JSON.stringify({ error: errMsg }));
    }
  }

  private _postExtractionReport(result: ExtractionResult, tasks: PrismTask[]): void {
    if (tasks.length === 0 && result.status_updates.length === 0 && result.alerts.length === 0) {
      return; // Nothing worth reporting
    }

    this.postReport({
      kind: 'task-report' as const,
      tasksExtracted: tasks.length,
      taskIds: tasks.map((t) => t.id),
      timestamp: Date.now(),
    });

    // Post critical/warning alerts as bus alerts so orchestrator sees them immediately
    for (const alert of result.alerts) {
      if (alert.urgency === 'critical' || alert.urgency === 'warning') {
        this.bus.postAlert(
          this.agentId,
          alert.message,
          `Urgency: ${alert.urgency}${alert.taskId ? ` | Task: ${alert.taskId}` : ''}`,
        );
      }
    }
  }
}
