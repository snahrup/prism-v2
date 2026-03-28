/**
 * ActionExecutor — picks up approved ActionCards, maps them to tools,
 * executes via ToolRegistry, and records results back to the DB.
 *
 * Lifecycle: approved → running → completed | failed
 */
import type Database from 'better-sqlite3';
import type { ToolRegistry } from '../tools/registry';
import type { ObservationLog } from '../storage/observation-log';
import type { AgentBus } from '../bus/agent-bus';
import type { ActionCard, ActionType } from '../../shared/types';

// ── ActionType → Tool Name Mapping ──────────────────────────────

const ACTION_TOOL_MAP: Record<ActionType, string> = {
  'jira-create':      'jira.createIssue',
  'jira-transition':  'jira.transition',
  'jira-comment':     'jira.addComment',
  'email-send':       'outlook.sendEmail',
  'email-reply':      'outlook.reply',
  'email-draft':      'outlook.createDraft',
  'calendar-create':  'calendar.createEvent',
  'calendar-respond': 'calendar.getEvents',   // respond = check + accept (closest tool)
  'calendar-cancel':  'calendar.getEvents',   // cancel requires Graph API extension
  'teams-send':       'teams.sendMessage',
  'notion-update':    'notion.updateFeed',
  'task-create':      'jira.createIssue',     // tasks become Jira issues
  'task-update':      'jira.transition',      // task updates = Jira transitions
  'nexus-message':    'subprocess.sendMessage',
  'nexus-memory':     'notion.updateFeed',    // memory persistence fallback
  'spawn-agent':      'subprocess.spawn',
  'pr-create':        'subprocess.spawn',     // PR creation via spawned agent
  'build-run':        'subprocess.spawn',     // build via spawned agent
  'custom':           'custom',               // handled inline
};

// Risk-based auto-approve: low-risk actions skip the approval queue
const AUTO_APPROVE_RISK_LEVELS = new Set(['low']);

export interface ActionExecutorDeps {
  db: Database.Database;
  toolRegistry: ToolRegistry;
  observationLog: ObservationLog;
  bus: AgentBus;
}

export class ActionExecutor {
  private db: Database.Database;
  private toolRegistry: ToolRegistry;
  private observationLog: ObservationLog;
  private bus: AgentBus;
  private _pollTimer: ReturnType<typeof setInterval> | null = null;
  private _executing = new Set<string>(); // prevent double-execution

  constructor(deps: ActionExecutorDeps) {
    this.db = deps.db;
    this.toolRegistry = deps.toolRegistry;
    this.observationLog = deps.observationLog;
    this.bus = deps.bus;
  }

  // ── Create an action card ──────────────────────────────────────

  createAction(card: Omit<ActionCard, 'id' | 'created' | 'status'>): ActionCard {
    const id = `act-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const now = Date.now();

    // Auto-approve low-risk actions
    const status = AUTO_APPROVE_RISK_LEVELS.has(card.riskLevel)
      ? 'approved' as const
      : 'pending-approval' as const;

    const action: ActionCard = {
      ...card,
      id,
      status,
      created: now,
    };

    this.db.prepare(`
      INSERT INTO actions (id, type, source, title, description, risk_level, status, payload, reasoning, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      action.id,
      action.type,
      action.source,
      action.title,
      action.description,
      action.riskLevel,
      action.status,
      JSON.stringify(action.payload),
      action.reasoning ?? null,
      action.created,
    );

    this.observationLog.log({
      agentId: 'chat',
      type: 'agent-decision',
      summary: `Action created: ${action.title} [${action.type}] → ${action.status}`,
      detail: JSON.stringify({ id: action.id, type: action.type, riskLevel: action.riskLevel, status: action.status }),
      reasoning: action.reasoning ?? 'Action created from cortex insight or user request',
    });

    // Broadcast action creation for UI updates
    this.bus.broadcast('system', 'session-event', {
      event: 'action-created',
      action: { id: action.id, type: action.type, title: action.title, status: action.status },
    });

    // If auto-approved, execute immediately
    if (status === 'approved') {
      this.executeAction(action.id).catch((err) => {
        console.error(`[ActionExecutor] Auto-execute failed for ${action.id}:`, err);
      });
    }

    return action;
  }

  // ── Execute a single action ────────────────────────────────────

  async executeAction(actionId: string): Promise<void> {
    if (this._executing.has(actionId)) return;
    this._executing.add(actionId);

    try {
      // Read the action from DB
      const row = this.db.prepare('SELECT * FROM actions WHERE id = ?').get(actionId) as any;
      if (!row) throw new Error(`Action ${actionId} not found`);
      if (row.status !== 'approved') throw new Error(`Action ${actionId} is ${row.status}, not approved`);

      // Mark as running
      this.db.prepare("UPDATE actions SET status = 'running' WHERE id = ?").run(actionId);
      this.bus.broadcast('system', 'session-event', {
        event: 'action-running',
        actionId,
      });

      // Resolve tool
      const toolName = ACTION_TOOL_MAP[row.type as ActionType];
      if (!toolName || toolName === 'custom') {
        throw new Error(`No tool mapping for action type: ${row.type}`);
      }

      const tool = this.toolRegistry.get(toolName);
      if (!tool) {
        throw new Error(`Tool not found: ${toolName} (required by action type ${row.type})`);
      }
      if (!tool.enabled) {
        throw new Error(`Tool is disabled: ${toolName}`);
      }

      // Execute the tool with the action's payload
      const payload = JSON.parse(row.payload);
      const result = await tool.execute(payload);
      const resultStr = typeof result === 'string' ? result : JSON.stringify(result);

      // Mark completed
      const now = Date.now();
      this.db.prepare(`
        UPDATE actions SET status = 'completed', resolved_at = ?, resolved_by = 'auto', result = ?
        WHERE id = ?
      `).run(now, resultStr.slice(0, 10000), actionId);

      this.observationLog.log({
        agentId: 'chat',
        type: 'tool-result',
        summary: `Action completed: ${row.title} [${row.type}]`,
        detail: resultStr.slice(0, 2000),
        reasoning: `Executed tool ${toolName} with payload from action card`,
      });

      this.bus.broadcast('system', 'session-event', {
        event: 'action-completed',
        actionId,
        result: resultStr.slice(0, 500),
      });

    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);

      this.db.prepare(`
        UPDATE actions SET status = 'failed', resolved_at = ?, error = ?
        WHERE id = ?
      `).run(Date.now(), errorMsg, actionId);

      this.observationLog.log({
        agentId: 'chat',
        type: 'failure',
        summary: `Action failed: ${actionId}`,
        detail: errorMsg,
        reasoning: 'Action execution encountered an error',
      });

      this.bus.broadcast('system', 'session-event', {
        event: 'action-failed',
        actionId,
        error: errorMsg,
      });
    } finally {
      this._executing.delete(actionId);
    }
  }

  // ── Poll for approved actions that haven't been executed yet ───

  start(pollIntervalMs = 5000): void {
    if (this._pollTimer) return;

    // Process any already-approved actions on startup
    this._processApproved();

    this._pollTimer = setInterval(() => {
      this._processApproved();
    }, pollIntervalMs);

    console.log('[ActionExecutor] Started — polling for approved actions every 5s.');
  }

  stop(): void {
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
  }

  private _processApproved(): void {
    try {
      const rows = this.db.prepare(
        "SELECT id FROM actions WHERE status = 'approved' ORDER BY created_at ASC LIMIT 10",
      ).all() as Array<{ id: string }>;

      for (const row of rows) {
        this.executeAction(row.id).catch((err) => {
          console.error(`[ActionExecutor] Failed to execute ${row.id}:`, err);
        });
      }
    } catch (err) {
      console.error('[ActionExecutor] Poll error:', err);
    }
  }

  // ── Convenience: approve and execute ───────────────────────────

  async approveAndExecute(actionId: string): Promise<void> {
    const now = Date.now();
    this.db.prepare(`
      UPDATE actions SET status = 'approved', resolved_at = ?, resolved_by = 'human'
      WHERE id = ? AND status = 'pending-approval'
    `).run(now, actionId);

    await this.executeAction(actionId);
  }
}
