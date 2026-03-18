/**
 * Proactive Rules Engine — Type definitions.
 */

// ── Rule Types ─────────────────────────────────────────────────

export type ProactiveRuleType = 'deterministic' | 'declarative' | 'llm-judged';
export type ProactiveRuleSource = 'built-in' | 'user' | 'cortex';

export interface ProactiveRule {
  id: string;
  name: string;
  description: string;
  type: ProactiveRuleType;
  source: ProactiveRuleSource;
  enabled: boolean;
  priority: number;                    // Lower = higher priority
  cooldownMs: number;

  // Condition (deterministic rules use code, declarative use JSON)
  condition: DeclarativeCondition | null;
  conditionFn?: (state: ProactiveState) => boolean;

  // Action (deterministic rules use code, declarative use JSON)
  action: DeclarativeAction | null;
  actionFn?: (ctx: ProactiveContext) => Promise<ProactiveResult>;

  // Runtime tracking
  lastChecked: number | null;
  lastFired: number | null;
  lastResult: 'success' | 'skipped' | 'error' | 'cooldown' | null;
  fireCount: number;
  created: number;
}

// ── Declarative Conditions ─────────────────────────────────────

export type DeclarativeConditionType =
  | 'always'
  | 'time-of-day'
  | 'calendar-upcoming'
  | 'state-check'
  | 'interval';

export interface DeclarativeCondition {
  type: DeclarativeConditionType;
  params: Record<string, unknown>;
}

// ── Declarative Actions ────────────────────────────────────────

export type DeclarativeActionType =
  | 'desktop-notify'
  | 'bus-message'
  | 'directive';

export interface DeclarativeAction {
  type: DeclarativeActionType;
  params: Record<string, unknown>;
}

// ── Evaluation Context ─────────────────────────────────────────

/** Snapshot of system state available to rule conditions. */
export interface ProactiveState {
  isListening: boolean;
  transcriptLength: number;
  sessionDurationMs: number;
  assistantMode: string;
  hasCalendarUpcoming: boolean;
  minutesToNextMeeting: number | null;
  agentHealthSummary: Record<string, string>;
  activeWindow: string;
  /** Full screen_context block — contextSummary, entities, what Steve is actually doing. */
  screenContextSummary: string;
  /** People, tickets, projects detected on screen by vision-agent. */
  screenEntities: string[];
  unreadTaskCount: number;
  /** Last ~30 lines of transcript text (for content-aware proactive rules). */
  recentTranscript: string;
  /** Number of knowledge items extracted so far this session. */
  knowledgeItemCount: number;
  /** Number of soul updates this session. */
  soulUpdateCount: number;
  /** Categories available in the knowledge store. */
  knowledgeCategorySummaries: string[];
}

/** Context provided to rule action executors. */
export interface ProactiveContext {
  rule: ProactiveRule;
  state: ProactiveState;
  notify: (title: string, body: string, silent?: boolean) => void;
  postBus: (type: string, payload: unknown) => void;
  log: (summary: string, detail?: string) => void;
}

/** Result of a rule action execution. */
export interface ProactiveResult {
  success: boolean;
  detail: string;
}

// ── Event Log ──────────────────────────────────────────────────

export type ProactiveEventType =
  | 'engine-tick'
  | 'rule-evaluated'
  | 'rule-fired'
  | 'rule-skipped'
  | 'rule-error'
  | 'rule-created'
  | 'rule-deleted'
  | 'rule-toggled';

export interface ProactiveEvent {
  id: string;
  timestamp: number;
  type: ProactiveEventType;
  ruleId?: string;
  ruleName?: string;
  conditionMet?: boolean;
  detail: string;
}

// ── Serialized Rule (for persistence) ──────────────────────────

export interface SerializedRule {
  id: string;
  name: string;
  description: string;
  type: ProactiveRuleType;
  source: ProactiveRuleSource;
  enabled: boolean;
  priority: number;
  cooldownMs: number;
  condition: DeclarativeCondition | null;
  action: DeclarativeAction | null;
  created: number;
}
