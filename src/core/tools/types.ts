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
  chat: [
    'jira:read', 'jira:write',
    'email:read', 'email:write',
    'calendar:read', 'calendar:write',
    'teams:read', 'teams:write',
    'notion:read', 'notion:write',
    'desktop:all',
    'workflow:all',
    'memory:all',
    'nexus:all',
    'subprocess:all',
    'graphrag:read', 'graphrag:write',
  ],
  listener: ['memory:read', 'memory:write', 'graphrag:read'],
  memory: ['jira:read', 'email:read', 'calendar:read', 'memory:all', 'nexus:all', 'notion:read', 'graphrag:read'],
  summary: ['memory:read'],
  task: ['jira:read', 'jira:write', 'memory:read', 'calendar:read'],
  vision: ['desktop:screenshot', 'memory:write'],
};

export interface ToolAttachment {
  agentId: AgentId;
  toolName: string;
  attachedAt: number;
  reason: string;
}
