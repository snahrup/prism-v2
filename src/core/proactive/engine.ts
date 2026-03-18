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
  ProactiveRuleType,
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

/**
 * Maturity gates — the system must accumulate enough data AND time
 * before making inferences or unsolicited help offers.
 *
 * Phase 1 (immature): Observe, report what's on screen, listen,
 *   gather knowledge items. Ask Steve what he'd find helpful.
 *   All corrections/feedback get stored as high-signal preferences.
 *
 * Phase 2 (mature): Enough knowledge items AND a full work week
 *   of observation. Now the system can make real offers, surface
 *   hypotheses, and proactively help — backed by actual data.
 *
 * Both thresholds must be met. A week of silence doesn't count.
 * 50 items in one frantic hour doesn't count either.
 */
const MATURITY_ITEM_THRESHOLD = 50;       // Minimum knowledge items
const MATURITY_AGE_MS = 5 * 24 * 60 * 60_000; // 5 days (a work week)

interface ProactiveEngineDeps {
  observationLog: ObservationLog;
  bus: AgentBus;
  persistentStore: PersistentStore;
  getState: () => ProactiveState;
  /** Optional lightweight LLM query function for LLM-judged rules. */
  llmQuery?: (system: string, user: string) => Promise<string>;
}

export class ProactiveEngine extends EventEmitter {
  private rules = new Map<string, ProactiveRule>();
  private eventLog: ProactiveEvent[] = [];
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private _tickInProgress = false;
  /** Epoch ms when the engine first started — used for maturity age gate. */
  private _engineBirthMs: number;

  private observationLog: ObservationLog;
  private bus: AgentBus;
  private persistentStore: PersistentStore;
  private getState: () => ProactiveState;
  private llmQuery: ((system: string, user: string) => Promise<string>) | null;

  constructor(deps: ProactiveEngineDeps) {
    super();
    this.observationLog = deps.observationLog;
    this.bus = deps.bus;
    this.persistentStore = deps.persistentStore;
    this.getState = deps.getState;
    this.llmQuery = deps.llmQuery ?? null;

    // Load or set engine birth time (persisted across restarts for maturity tracking)
    const birthRecord = this.persistentStore.get('proactive-meta', 'engine-birth');
    if (birthRecord) {
      this._engineBirthMs = parseInt(birthRecord.value, 10) || Date.now();
    } else {
      this._engineBirthMs = Date.now();
      this.persistentStore.save('proactive-meta', 'engine-birth', String(this._engineBirthMs), 'proactive-engine');
    }

    this._loadRulesFromPersistent();
    this._registerBuiltinRules();
  }

  // ── Lifecycle ────────────────────────────────────────────────

  start(): void {
    if (this.running) return;
    this.running = true;
    // Fire first tick after a short delay (let bootstrap finish), then tick on interval
    setTimeout(() => {
      if (this.running) this.tick();
    }, 5_000);
    this.tickTimer = setInterval(() => this.tick(), TICK_INTERVAL_MS);
    this._logEvent('engine-tick', undefined, undefined, undefined, 'Proactive engine started');
    console.log('[ProactiveEngine] Started — first tick in 5s, then every 60s');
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
    if (this._tickInProgress) return; // Prevent re-entrant ticks
    this._tickInProgress = true;

    try {
      const now = Date.now();
      const sorted = [...this.rules.values()]
        .filter(r => r.enabled && (now - (r.lastFired ?? 0)) >= (r.cooldownMs ?? 0))
        .sort((a, b) => a.priority - b.priority);

      // Short-circuit: skip expensive state assembly if no rules are eligible
      if (sorted.length === 0) return;

      const state = this.getState();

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
    } finally {
      this._tickInProgress = false;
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

  /** Check if the engine has accumulated enough data AND time to make inferences. */
  isMature(state: ProactiveState): boolean {
    const ageMs = Date.now() - this._engineBirthMs;
    return state.knowledgeItemCount >= MATURITY_ITEM_THRESHOLD && ageMs >= MATURITY_AGE_MS;
  }

  /** Days since engine birth, for display. */
  getAgeDays(): number {
    return Math.floor((Date.now() - this._engineBirthMs) / (24 * 60 * 60_000));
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
        // Handle cross-midnight ranges (e.g., after: "22:00", before: "06:00")
        if (afterMins > beforeMins) {
          return mins >= afterMins || mins <= beforeMins;
        }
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

    // Rule: Cortex insight processing
    // Before maturity: works through hypotheses INTERNALLY (observation log only)
    // After maturity: surfaces high-confidence insights to Steve
    this._addBuiltinRule({
      id: 'builtin-cortex-notify',
      name: 'Cortex Insight Processing',
      description: 'Processes cortex insights. Before maturity (5 days + 50 items): works through hypotheses silently in the observation log. After maturity: surfaces high-confidence insights to Steve.',
      priority: 15,
      cooldownMs: 10 * 60_000, // 10 min cooldown
      conditionFn: () => {
        // This is evaluated externally via bus events, not state polling
        // Will be wired when cortex emits high-confidence insights
        return false;
      },
      actionFn: async (ctx) => {
        const mature = this.isMature(ctx.state);

        if (mature) {
          // Phase 2: Surface to Steve — we have enough data to back it up
          ctx.notify('Prism — Insight', 'A high-confidence insight is available.', true);
          ctx.postBus('proactive-notify', {
            message: 'I have a high-confidence insight ready for you. Check the Cortex view for details.',
            ruleId: 'builtin-cortex-notify',
          });
          return { success: true, detail: 'Cortex insight surfaced to Steve (mature)' };
        } else {
          // Phase 1: Process internally — log for learning, don't bother Steve
          ctx.log(
            'Cortex hypothesis processed internally (pre-maturity)',
            `Items: ${ctx.state.knowledgeItemCount}/${MATURITY_ITEM_THRESHOLD}, Age: ${this.getAgeDays()}d/5d — working through this in the background`,
          );
          return { success: true, detail: 'Cortex insight processed internally (immature)' };
        }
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

    // Rule: Startup greeting — fires once on the first tick
    this._addBuiltinRule({
      id: 'builtin-startup-greeting',
      name: 'Startup Greeting',
      description: 'Send a greeting message on the first proactive tick after startup.',
      priority: 1,
      cooldownMs: 24 * 60 * 60_000, // 24h — effectively fires once per session
      conditionFn: (state) => {
        // Fire on the first tick (session < 5 min) when agents are healthy
        // Generous window so it doesn't race with bootstrap time
        return state.sessionDurationMs < 5 * 60_000;
      },
      actionFn: async (ctx) => {
        const dayOfWeek = new Date().toLocaleDateString('en-US', { weekday: 'long' });
        const timeOfDay = new Date().getHours();
        const greeting = timeOfDay < 12 ? 'Good morning' : timeOfDay < 17 ? 'Good afternoon' : 'Good evening';
        const healthy = Object.values(ctx.state.agentHealthSummary).filter(s => s === 'healthy').length;
        const total = Object.keys(ctx.state.agentHealthSummary).length;

        let message = healthy === total
          ? `${greeting}, Steve — happy ${dayOfWeek}. All ${total} agents are online and healthy.`
          : `${greeting}, Steve — happy ${dayOfWeek}. ${healthy}/${total} agents healthy.`;

        if (ctx.state.hasCalendarUpcoming && ctx.state.minutesToNextMeeting !== null) {
          message += ` You have a meeting in ${ctx.state.minutesToNextMeeting} minutes.`;
        }
        if (ctx.state.unreadTaskCount > 0) {
          message += ` ${ctx.state.unreadTaskCount} task${ctx.state.unreadTaskCount > 1 ? 's' : ''} in your inbox.`;
        }

        ctx.postBus('proactive-notify', { message, ruleId: 'builtin-startup-greeting' });
        ctx.log('Startup greeting sent', message);
        return { success: true, detail: 'Startup greeting delivered' };
      },
    });

    // ── Transcript-Reactive Rules ────────────────────────────────

    // Rule: Deep activity awareness — uses vision-agent's full screen analysis
    // to understand WHO Steve is talking to, WHAT he's working on, and offer specific help.
    // Phase 1 (immature): observe and report what's on screen — pure data gathering.
    // Phase 2 (mature, 25+ items): offer contextual help backed by accumulated knowledge.
    this._addBuiltinRule({
      id: 'builtin-activity-monitor',
      name: 'Deep Activity Awareness',
      description: 'Uses full screen context (OCR, entities, semantic analysis) to understand what Steve is doing. Before maturity: observes and learns. After maturity: offers specific, knowledge-backed help.',
      priority: 25,
      cooldownMs: 8 * 60_000, // 8 min cooldown
      conditionFn: (state) => {
        // Need meaningful screen context — not just an app name
        return (state.screenContextSummary.length > 0 || state.screenEntities.length > 0)
          && state.sessionDurationMs > 2 * 60_000;
      },
      actionFn: async (ctx) => {
        const { screenContextSummary, screenEntities, knowledgeItemCount } = ctx.state;
        const isMature = this.isMature(ctx.state);

        // Build a specific, contextual message from what vision-agent actually saw
        let message = '';

        if (screenContextSummary) {
          message = `Hey Steve — I can see you're **${screenContextSummary}**`;
        } else {
          message = `Hey Steve — I see you're in **${ctx.state.activeWindow}**`;
        }

        // Call out specific people and entities detected on screen
        if (screenEntities.length > 0) {
          const people = screenEntities.filter(e => !e.match(/^[A-Z]+-\d+$/));
          const tickets = screenEntities.filter(e => e.match(/^[A-Z]+-\d+$/));

          if (people.length > 0) {
            message += `\n\nI noticed **${people.join(', ')}** on your screen.`;
          }
          if (tickets.length > 0) {
            message += ` Related tickets: **${tickets.join(', ')}**.`;
          }
        }

        if (isMature) {
          // Phase 2: enough data to make real offers
          message += '\n\nWant me to pull up any context, draft something, or help with what you\'re working on?';
        } else {
          // Phase 1: just observing, building the knowledge base
          message += `\n\n*(Still learning — ${knowledgeItemCount}/${MATURITY_ITEM_THRESHOLD} knowledge items collected. Tell me what you\'d find helpful here and I\'ll remember.)*`;
        }

        ctx.postBus('proactive-notify', { message, ruleId: 'builtin-activity-monitor' });
        ctx.log('Deep activity awareness', `Context: ${screenContextSummary}, Entities: ${screenEntities.join(', ')}, mature: ${isMature}`);
        return { success: true, detail: `Activity: ${screenContextSummary.slice(0, 80)}` };
      },
    });

    // Rule: LLM-Judged Contextual Awareness
    // Replaces: Periodic Check-In, Transcript Awareness, Knowledge Milestone
    this._addBuiltinRule({
      id: 'builtin-contextual-awareness',
      name: 'Contextual Awareness',
      description: 'LLM-judged rule that evaluates full session context and decides if anything is worth proactively surfacing. Replaces 3 hardcoded rules with a single intelligent decision.',
      type: 'llm-judged',
      priority: 15,
      cooldownMs: 5 * 60_000,
      conditionFn: (state) => {
        if (state.sessionDurationMs < 3 * 60_000) return false;
        if (!state.isListening && state.transcriptLength < 100) return false;
        return true;
      },
      actionFn: async (ctx) => {
        // If no LLM query function, just log and skip
        if (!this.llmQuery) {
          ctx.log('Contextual awareness skipped', 'No LLM query function available');
          return { success: false, detail: 'No LLM query function — skipped' };
        }

        const isMature = this.isMature(ctx.state);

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
- DO surface if: Steve is talking about something you have relevant knowledge about, a meeting is coming up, you notice a contradiction, or you can offer specific help
- ${isMature ? 'You are mature — you have enough data to make specific offers.' : 'You are still learning — only observe, ask what would be helpful.'}

If nothing is worth surfacing, reply with exactly: SILENT
If something is worth surfacing, reply with the message to show Steve (1-3 sentences, natural tone).`;

        try {
          const response = await this.llmQuery(systemPrompt, snapshot);
          const trimmed = response.trim();

          if (trimmed === 'SILENT' || trimmed.toUpperCase() === 'SILENT') {
            ctx.log('Contextual awareness: SILENT', snapshot.slice(0, 200));
            return { success: true, detail: 'LLM judged: nothing worth surfacing' };
          }

          // Surface the LLM's message to Steve via the bus
          ctx.postBus('proactive-notify', {
            message: trimmed,
            ruleId: 'builtin-contextual-awareness',
          });
          ctx.log('Contextual awareness surfaced', trimmed.slice(0, 200));
          return { success: true, detail: `Surfaced: ${trimmed.slice(0, 100)}` };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          ctx.log('Contextual awareness LLM failed', msg);
          return { success: false, detail: `LLM judge error: ${msg}` };
        }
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
    type?: ProactiveRuleType;
  }): void {
    if (this.rules.has(config.id)) return; // Already loaded from persistent
    const rule: ProactiveRule = {
      id: config.id,
      name: config.name,
      description: config.description,
      type: config.type ?? 'deterministic',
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
        } catch (parseErr) {
          console.warn(`[ProactiveEngine] Skipping malformed rule "${record.key}":`, parseErr);
        }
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
