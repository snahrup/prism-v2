import type { AgentId } from '../../shared/agent-types';

export interface Tool {
  name: string;           // e.g. 'jira.createIssue'
  description: string;
  category: string;       // e.g. 'jira', 'email', 'calendar'
  parameters: Record<string, { type: string; description: string; required?: boolean }>;
  permissions: string[];  // e.g. ['jira:write']
  enabled: boolean;
  healthCheck?(): Promise<boolean>;
  execute(params: Record<string, unknown>): Promise<unknown>;
}

export interface ToolRegistryConfig {
  agentPermissions: Record<AgentId, string[]>;
}

export const DEFAULT_AGENT_PERMISSIONS: Record<AgentId, string[]> = {
  orchestrator: [
    'jira:read', 'jira:write',
    'email:read', 'email:write',
    'calendar:read', 'calendar:write',
    'teams:read', 'teams:write',
    'notion:read', 'notion:write',
    'desktop:all',
    'workflow:all',
    'memory:all',
    'nexus:all',
  ],
  analyst: ['memory:read'],
  cortex: ['jira:read', 'email:read', 'calendar:read', 'memory:read', 'memory:write', 'nexus:read'],
  digest: ['memory:read'],
  task: ['jira:read', 'memory:read'],
};
