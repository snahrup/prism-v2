import type { AgentId } from '../../shared/agent-types';
import type { ActionRiskLevel } from '../../shared/types';

export interface DirectiveContext {
  agentId: AgentId;
  tools: Map<string, { execute: (params: Record<string, unknown>) => Promise<unknown> }>;
  memory: { readBlock: (label: string) => string; writeBlock: (label: string, value: string, reason: string) => void };
  bus: { postReport: (agentId: AgentId, report: unknown) => void };
  observe: (summary: string, detail: string, reasoning?: string) => void;
}

export interface DirectivePlugin {
  name: string;
  pattern: RegExp;
  description: string;
  riskLevel: ActionRiskLevel;
  execute(match: RegExpMatchArray, context: DirectiveContext): Promise<string>;
}
