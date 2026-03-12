/**
 * ProactiveEngine — Deterministic rule evaluation engine.
 *
 * Evaluates rules on a configurable tick cycle (default 60s).
 * Supports both built-in (code-based) and declarative (JSON-based) rules.
 * Logs all activity to ObservationLog for anti-black-box observability.
 * Emits events for real-time UI updates.
 */

import { EventEmitter } from 'events';
import type { ObservationLog } from '../storage/observation-log';
import type { AgentBus } from '../bus/agent-bus';
import type { PersistentStore } from '../storage/persistent-store';
import type {
  ProactiveRule,
  ProactiveState,
  ProactiveContext,
  ProactiveResult,
  ProactiveEvent,
  ProactiveEventType,
  DeclarativeCondition,
  DeclarativeAction,
  SerializedRule,
} from './types';

const TICK_INTERVAL_MS = 60_000; // 60 seconds
const MAX_EVENT_LOG = 200;
const CATEGORY = 'proactive-rule';

interface ProactiveEngineDeps {
  observationLog: ObservationLog;
  bus: AgentBus;
  persistentStore: PersistentStore;
  getState: () => ProactiveState;
}

export class ProactiveEngine extends EventEmitter {
  private rules = new Map<string, ProactiveRule>();
  private eventLog: ProactiveEvent[] = [];
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  private observationLog: ObservationLog;
  private bus: AgentBus;
  private persistentStore: PersistentStore;
  private getState: () => ProactiveState;

  constructor(deps: ProactiveEngineDeps) {
    super();
    this.observationLog = deps.observationLog;
    this.bus = deps.bus;
    this.persistentStore = deps.persistentStore;
    this.getState = deps.getState;

    this._loadRulesFromPersistent();
    this._registerBuiltinRules();
  }

  // ── Lifecycle ────────────────────────────────────────────────

  start(): void {
    if (this.running) return;
    this.running = true;
    this.tickTimer = setInterval(() => this.tick(), TICK_INTERVAL_MS);
    this._logEvent('engine-tick', undefined, undefined, undefined, 'Proactive engine started');
    console.log('[ProactiveEngine] Started — tick every 60s');
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    this._logEvent('engine-tick', undefined, undefined, undefined, 'Proactive engine stopped');
    console.log('[ProactiveEngine] Stopped');
  }

  // ── Tick ─────────────────────────────────────────────────────

  async tick(): Promise<void> {
    const state = this.getState();
    const sorted = [...this.rules.values()]
      .filter(r => r.enabled)
      .sort((a, b) => a.priority - b.priority);

    for (const rule of sorted) {
      try {
        await this._evaluateRule(rule, state);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this._logEvent('rule-error', rule.id, rule.name, undefined, msg);
        rule.lastResult = 'error';
      }
      rule.lastChecked = Date.now();
    }
  }

  // ── Rule CRUD ────────────────────────────────────────────────

  getAll(): ProactiveRule[] {
    return [...this.rules.values()].sort((a, b) => a.priority - b.priority);
  }

  get(id: string): ProactiveRule | undefined {
    return this.rules.get(id);
  }

  /** Create a new declarative rule. */
  createRule(input: {
    name: string;
    description: string;
    condition: DeclarativeCondition;
    action: DeclarativeAction;
    priority?: number;
    cooldownMs?: number;
  }): ProactiveRule {
    const now = Date.now();
    const rule: ProactiveRule = {
      id: `rule-${now}-${Math.random().toString(36).slice(2, 6)}`,
      name: input.name,
      description: input.description,
      type: 'declarative',
      source: 'user',
      enabled: true,
      priority: input.priority ?? 50,
      cooldownMs: input.cooldownMs ?? 300_000, // 5 min default
      condition: input.condition,
      action: input.action,
      lastChecked: null,
      lastFired: null,
      lastResult: null,
      fireCount: 0,
      created: now,
    };

    this.rules.set(rule.id, rule);
    this._persistRule(rule);
    this._logEvent('rule-created', rule.id, rule.name, undefined, `Created rule: ${rule.name}`);
    this.emit('rule-created', rule);
    return rule;
  }

  /** Toggle a rule enabled/disabled. */
  toggleRule(id: string): ProactiveRule | null {
    const rule = this.rules.get(id);
    if (!rule) return null;
    rule.enabled = !rule.enabled;
    if (rule.type === 'declarative') this._persistRule(rule);
    this._logEvent('rule-toggled', rule.id, rule.name, undefined, `${rule.enabled ? 'Enabled' : 'Disabled'} rule: ${rule.name}`);
    this.emit('rule-toggled', rule);
    return rule;
  }

  /** Delete a declarative rule. Built-in rules cannot be deleted. */
  deleteRule(id: string): boolean {
    const rule = this.rules.get(id);
    if (!rule) return false;
    if (rule.source === 'built-in') return false; // Can't delete built-ins

    this.rules.delete(id);
    const record = this.persistentStore.get(CATEGORY, id);
    if (record) this.persistentStore.delete(record.id);
    this._logEvent('rule-deleted', id, rule.name, undefined, `Deleted rule: ${rule.name}`);
    this.emit('rule-deleted', id);
    return true;
  }

  /** Get event log for debugging/display. */
  getEventLog(): ProactiveEvent[] {
    return [...this.eventLog];
  }

  // ── Internal: Rule Evaluation ────────────────────────────────

  private async _evaluateRule(rule: ProactiveRule, state: ProactiveState): Promise<void> {
    // Cooldown check
    if (rule.lastFired && (Date.now() - rule.lastFired) < rule.cooldownMs) {
      rule.lastResult = 'cooldown';
      return;
    }

    // Evaluate condition
    let conditionMet = false;

    if (rule.conditionFn) {
      conditionMet = rule.conditionFn(state);
    } else if (rule.condition) {
      conditionMet = this._evaluateDeclarativeCondition(rule.condition, state);
    }

    this._logEvent('rule-evaluated', rule.id, rule.name, conditionMet,
      `${rule.name}: condition ${conditionMet ? 'MET' : 'not met'}`);

    if (!conditionMet) {
      rule.lastResult = 'skipped';
      return;
    }

    // Execute action
    const ctx = this._buildContext(rule, state);

    let result: ProactiveResult;
    if (rule.actionFn) {
      result = await rule.actionFn(ctx);
    } else if (rule.action) {
      result = await this._executeDeclarativeAction(rule.action, ctx);
    } else {
      result = { success: false, detail: 'No action defined' };
    }

    rule.lastFired = Date.now();
    rule.fireCount++;
    rule.lastResult = result.success ? 'success' : 'error';

    this._logEvent('rule-fired', rule.id, rule.name, true,
      `${rule.name} fired: ${result.detail}`);

    this.observationLog.log({
      agentId: 'chat',
      type: 'agent-decision',
      summary: `Proactive rule fired: ${rule.name}`,
      detail: JSON.stringify({ ruleId: rule.id, result }),
      reasoning: rule.description,
    });
  }

  private _evaluateDeclarativeCondition(condition: DeclarativeCondition, state: ProactiveState): boolean {
    switch (condition.type) {
      case 'always':
        return true;

      case 'time-of-day': {
        const { after, before } = condition.params as { after?: string; before?: string };
        if (!after && !before) return true;
        const now = new Date();
        const mins = now.getHours() * 60 + now.getMinutes();
        const afterMins = after ? parseTime(after) : 0;
        const beforeMins = before ? parseTime(before) : 1440;
        return mins >= afterMins && mins <= beforeMins;
      }

      case 'calendar-upcoming': {
        const { withinMinutes } = condition.params as { withinMinutes?: number };
        if (!state.hasCalendarUpcoming) return false;
        if (withinMinutes && state.minutesToNextMeeting !== null) {
          return state.minutesToNextMeeting <= withinMinutes;
        }
        return state.hasCalendarUpcoming;
      }

      case 'state-check': {
        const { field, op, value } = condition.params as { field: string; op: string; value?: unknown };
        const stateValue = (state as unknown as Record<string, unknown>)[field];
        switch (op) {
          case 'eq': return stateValue === value;
          case 'neq': return stateValue !== value;
          case 'gt': return Number(stateValue) > Number(value);
          case 'lt': return Number(stateValue) < Number(value);
          case 'gte': return Number(stateValue) >= Number(value);
          case 'lte': return Number(stateValue) <= Number(value);
          case 'truthy': return !!stateValue;
          case 'falsy': return !stateValue;
          default: return false;
        }
      }

      case 'interval': {
        // "interval" condition always returns true — cooldownMs handles the timing
        return true;
      }

      default:
        return false;
    }
  }

  private async _executeDeclarativeAction(action: DeclarativeAction, ctx: ProactiveContext): Promise<ProactiveResult> {
    switch (action.type) {
      case 'desktop-notify': {
        const { title, body } = action.params as { title?: string; body?: string };
        ctx.notify(title || 'Prism', body || 'A proactive rule fired.', false);
        return { success: true, detail: `Notification: ${title || 'Prism'}` };
      }

      case 'bus-message': {
        const { type: msgType, payload } = action.params as { type?: string; payload?: unknown };
        if (msgType) {
          ctx.postBus(msgType, payload);
          return { success: true, detail: `Bus message: ${msgType}` };
        }
        return { success: false, detail: 'No message type specified' };
      }

      case 'directive': {
        const { directive } = action.params as { directive?: string };
        if (directive) {
          ctx.postBus('directive-trigger', { directive });
          return { success: true, detail: `Directive: ${directive}` };
        }
        return { success: false, detail: 'No directive specified' };
      }

      default:
        return { success: false, detail: `Unknown action type: ${action.type}` };
    }
  }

  private _buildContext(rule: ProactiveRule, state: ProactiveState): ProactiveContext {
    return {
      rule,
      state,
      notify: (title, body, silent) => {
        this.emit('notify', { title, body, silent });
      },
      postBus: (type, payload) => {
        this.bus.broadcast('chat', type as any, payload, 2);
      },
      log: (summary, detail) => {
        this.observationLog.log({
          agentId: 'chat',
          type: 'agent-decision',
          summary,
          detail: detail || '',
        });
      },
    };
  }

  // ── Built-in Rules ───────────────────────────────────────────

  private _registerBuiltinRules(): void {
    // Rule: Auto-digest when session is long enough
    this._addBuiltinRule({
      id: 'builtin-digest-auto',
      name: 'Auto Digest',
      description: 'Trigger digest generation when session exceeds 30 minutes with sufficient transcript.',
      priority: 20,
      cooldownMs: 30 * 60_000, // 30 min cooldown
      conditionFn: (state) => {
        return state.sessionDurationMs > 30 * 60_000 && state.transcriptLength > 500;
      },
      actionFn: async (ctx) => {
        ctx.postBus('digest-trigger', { auto: true });
        ctx.log('Auto-digest triggered', `Session duration: ${Math.round(ctx.state.sessionDurationMs / 60_000)}min`);
        return { success: true, detail: 'Triggered auto-digest generation' };
      },
    });

    // Rule: Meeting prep when calendar event approaching
    this._addBuiltinRule({
      id: 'builtin-meeting-prep',
      name: 'Meeting Prep Alert',
      description: 'Notify when a meeting is within 15 minutes.',
      priority: 10,
      cooldownMs: 20 * 60_000, // 20 min cooldown
      conditionFn: (state) => {
        return state.hasCalendarUpcoming &&
          state.minutesToNextMeeting !== null &&
          state.minutesToNextMeeting <= 15 &&
          state.minutesToNextMeeting > 0;
      },
      actionFn: async (ctx) => {
        const mins = ctx.state.minutesToNextMeeting;
        ctx.notify('Prism — Meeting Soon', `Meeting starts in ${mins} minutes`, false);
        ctx.postBus('meeting-prep-trigger', { minutesUntil: mins });
        return { success: true, detail: `Meeting prep alert: ${mins}min` };
      },
    });

    // Rule: High-confidence cortex insight
    this._addBuiltinRule({
      id: 'builtin-cortex-notify',
      name: 'Cortex High Confidence',
      description: 'Notify on high-confidence cortex insights.',
      priority: 15,
      cooldownMs: 10 * 60_000, // 10 min cooldown
      conditionFn: () => {
        // This is evaluated externally via bus events, not state polling
        return false;
      },
      actionFn: async (ctx) => {
        ctx.notify('Prism — Insight', 'A high-confidence insight is available.', true);
        return { success: true, detail: 'Cortex insight notification' };
      },
    });

    // Rule: Agent health degradation
    this._addBuiltinRule({
      id: 'builtin-agent-health',
      name: 'Agent Health Alert',
      description: 'Notify when an agent enters error state.',
      priority: 5,
      cooldownMs: 5 * 60_000, // 5 min cooldown
      conditionFn: (state) => {
        return Object.values(state.agentHealthSummary).some(s => s === 'error' || s === 'crashed');
      },
      actionFn: async (ctx) => {
        const unhealthy = Object.entries(ctx.state.agentHealthSummary)
          .filter(([, s]) => s === 'error' || s === 'crashed')
          .map(([name]) => name);
        ctx.notify('Prism — Agent Alert', `Unhealthy agents: ${unhealthy.join(', ')}`, false);
        return { success: true, detail: `Agent health alert: ${unhealthy.join(', ')}` };
      },
    });
  }

  private _addBuiltinRule(config: {
    id: string;
    name: string;
    description: string;
    priority: number;
    cooldownMs: number;
    conditionFn: (state: ProactiveState) => boolean;
    actionFn: (ctx: ProactiveContext) => Promise<ProactiveResult>;
  }): void {
    if (this.rules.has(config.id)) return; // Already loaded from persistent
    const rule: ProactiveRule = {
      id: config.id,
      name: config.name,
      description: config.description,
      type: 'deterministic',
      source: 'built-in',
      enabled: true,
      priority: config.priority,
      cooldownMs: config.cooldownMs,
      condition: null,
      conditionFn: config.conditionFn,
      action: null,
      actionFn: config.actionFn,
      lastChecked: null,
      lastFired: null,
      lastResult: null,
      fireCount: 0,
      created: Date.now(),
    };
    this.rules.set(rule.id, rule);
  }

  // ── Persistence ──────────────────────────────────────────────

  private _persistRule(rule: ProactiveRule): void {
    if (rule.type !== 'declarative') return; // Only persist declarative rules
    const serialized: SerializedRule = {
      id: rule.id,
      name: rule.name,
      description: rule.description,
      type: rule.type,
      source: rule.source,
      enabled: rule.enabled,
      priority: rule.priority,
      cooldownMs: rule.cooldownMs,
      condition: rule.condition,
      action: rule.action,
      created: rule.created,
    };
    this.persistentStore.save(CATEGORY, rule.id, JSON.stringify(serialized), 'proactive-engine');
  }

  private _loadRulesFromPersistent(): void {
    try {
      const records = this.persistentStore.getByCategory(CATEGORY, 100);
      for (const record of records) {
        try {
          const data = JSON.parse(record.value) as SerializedRule;
          const rule: ProactiveRule = {
            ...data,
            conditionFn: undefined,
            actionFn: undefined,
            lastChecked: null,
            lastFired: null,
            lastResult: null,
            fireCount: 0,
          };
          this.rules.set(rule.id, rule);
        } catch { /* skip malformed */ }
      }
      if (this.rules.size > 0) {
        console.log(`[ProactiveEngine] Loaded ${this.rules.size} declarative rules.`);
      }
    } catch (err) {
      console.error('[ProactiveEngine] Load failed:', err);
    }
  }

  // ── Event Logging ────────────────────────────────────────────

  private _logEvent(
    type: ProactiveEventType,
    ruleId?: string,
    ruleName?: string,
    conditionMet?: boolean,
    detail?: string,
  ): void {
    const event: ProactiveEvent = {
      id: `pe-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      timestamp: Date.now(),
      type,
      ruleId,
      ruleName,
      conditionMet,
      detail: detail || '',
    };

    this.eventLog.push(event);
    if (this.eventLog.length > MAX_EVENT_LOG) {
      this.eventLog.splice(0, this.eventLog.length - MAX_EVENT_LOG);
    }

    this.emit('event', event);
  }
}

// ── Helpers ──────────────────────────────────────────────────────

function parseTime(timeStr: string): number {
  const [h, m] = timeStr.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}
