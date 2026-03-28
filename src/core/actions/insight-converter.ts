/**
 * InsightConverter — listens for cortex-report bus events, inspects each insight
 * for structured_actions, and creates ActionCard rows via ActionExecutor.
 *
 * This is the bridge: Cortex thinks → InsightConverter creates actionable cards.
 */
import type { AgentBus } from '../bus/agent-bus';
import type { ActionExecutor } from './executor';
import type { ObservationLog } from '../storage/observation-log';
import type { WorkingMemory } from '../storage/working-memory';
import type { BusMessage, CortexReport } from '../../shared/message-types';
import type { ActionType, ActionRiskLevel, CortexInsight } from '../../shared/types';

// ── Risk Classification ─────────────────────────────────────────

const RISK_MAP: Record<ActionType, ActionRiskLevel> = {
  // Low risk — read-only or internal
  'nexus-memory':     'low',
  'task-create':      'low',
  'task-update':      'low',
  'spawn-agent':      'low',

  // Medium risk — creates external artifacts
  'jira-create':      'medium',
  'jira-comment':     'medium',
  'jira-transition':  'medium',
  'calendar-create':  'medium',
  'calendar-respond': 'medium',
  'notion-update':    'medium',
  'nexus-message':    'medium',
  'pr-create':        'medium',
  'build-run':        'medium',

  // High risk — sends communications
  'email-draft':      'medium',
  'email-send':       'high',
  'email-reply':      'high',
  'teams-send':       'high',
  'calendar-cancel':  'high',

  // Custom — needs manual review
  'custom':           'critical',
};

export interface InsightConverterDeps {
  bus: AgentBus;
  actionExecutor: ActionExecutor;
  observationLog: ObservationLog;
  workingMemory: WorkingMemory;
}

export class InsightConverter {
  private bus: AgentBus;
  private actionExecutor: ActionExecutor;
  private observationLog: ObservationLog;
  private workingMemory: WorkingMemory;
  private _subscription: { unsubscribe: () => void } | null = null;

  constructor(deps: InsightConverterDeps) {
    this.bus = deps.bus;
    this.actionExecutor = deps.actionExecutor;
    this.observationLog = deps.observationLog;
    this.workingMemory = deps.workingMemory;
  }

  start(): void {
    // Listen for ALL bus messages and filter for cortex-report
    this._subscription = this.bus.subscribe('orchestrator', (msg: BusMessage) => {
      if (msg.type !== 'report') return;
      const payload = msg.payload as any;
      if (payload?.kind !== 'cortex-report') return;

      this._processCortexReport(payload as CortexReport);
    });

    console.log('[InsightConverter] Started — listening for cortex-report events.');
  }

  stop(): void {
    this._subscription?.unsubscribe();
    this._subscription = null;
  }

  private _processCortexReport(report: CortexReport): void {
    // The CortexReport has a simplified insights array (id, type, title, summary).
    // We need to check working memory for the full CortexInsight objects with structured_actions.
    const hypotheses = this.workingMemory.getHypotheses?.() ?? [];

    // Try to find full insight objects from working memory cache
    const fullInsights = this.workingMemory.getCache<CortexInsight[]>('cortexInsights') ?? [];

    let actionsCreated = 0;

    for (const reportInsight of report.insights) {
      // Find the full insight object that matches this report entry
      const fullInsight = fullInsights.find((fi) => fi.id === reportInsight.id);

      if (!fullInsight?.structured_actions?.length) continue;

      for (const sa of fullInsight.structured_actions) {
        try {
          this.actionExecutor.createAction({
            type: sa.type,
            source: 'cortex',
            title: `${reportInsight.title}: ${sa.type}`,
            description: sa.reasoning,
            riskLevel: RISK_MAP[sa.type] ?? 'high',
            payload: sa.payload,
            reasoning: `From cortex insight "${reportInsight.title}" (${reportInsight.type}): ${sa.reasoning}`,
          });
          actionsCreated++;
        } catch (err) {
          console.error('[InsightConverter] Failed to create action:', err);
        }
      }
    }

    if (actionsCreated > 0) {
      this.observationLog.log({
        agentId: 'memory',
        type: 'agent-decision',
        summary: `InsightConverter: created ${actionsCreated} action(s) from cortex report`,
        detail: JSON.stringify({
          analysisRunId: report.analysisRunId,
          insightsProcessed: report.insights.length,
          actionsCreated,
        }),
        reasoning: 'Converted cortex structured_actions into executable action cards',
      });
    }
  }
}
