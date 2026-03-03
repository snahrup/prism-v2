import type { Tool } from '../types';

const stub = async (): Promise<never> => {
  throw new Error('Not implemented — wire to integration client');
};

export const workflowTools: Tool[] = [
  {
    name: 'workflow.list',
    description: 'List all registered workflows',
    category: 'workflow',
    parameters: {
      status: { type: 'string', description: "Filter by status ('active', 'paused', 'all')" },
    },
    permissions: ['workflow:all'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'workflow.create',
    description: 'Create a new workflow definition',
    category: 'workflow',
    parameters: {
      name: { type: 'string', description: 'Workflow name', required: true },
      trigger: { type: 'string', description: "Trigger type ('cron', 'interval', 'event', 'manual')", required: true },
      triggerConfig: { type: 'string', description: 'Trigger configuration (cron expression, interval ms, event name)' },
      steps: { type: 'string', description: 'JSON-encoded array of workflow steps', required: true },
    },
    permissions: ['workflow:all'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'workflow.trigger',
    description: 'Manually trigger an existing workflow',
    category: 'workflow',
    parameters: {
      workflowId: { type: 'string', description: 'Workflow ID to trigger', required: true },
      variables: { type: 'string', description: 'JSON-encoded variables to pass to the workflow' },
    },
    permissions: ['workflow:all'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'workflow.delete',
    description: 'Delete a workflow definition',
    category: 'workflow',
    parameters: {
      workflowId: { type: 'string', description: 'Workflow ID to delete', required: true },
    },
    permissions: ['workflow:all'],
    enabled: true,
    execute: stub,
  },
];
