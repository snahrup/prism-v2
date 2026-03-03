import type { DirectivePlugin } from '../types';

/**
 * Workflow directives — create, trigger, and list workflows.
 *
 * Directive formats:
 *   WORKFLOW CREATE: <name> | <trigger> | <description>
 *   WORKFLOW TRIGGER: <workflowId>
 *   WORKFLOW LIST
 */

const workflowCreate: DirectivePlugin = {
  name: 'workflow-create',
  pattern: /^WORKFLOW CREATE:\s*(.+?)\s*\|\s*(cron|interval|event|manual)(?::(.+?))?\s*\|\s*(.+)$/ms,
  description: 'Create a new workflow with name, trigger type (with optional config), and description',
  riskLevel: 'medium',
  async execute(match, context) {
    const name = match[1].trim();
    const triggerType = match[2].trim().toLowerCase();
    const triggerConfig = match[3]?.trim() ?? '';
    const description = match[4].trim();

    // Build trigger object based on type
    const trigger: Record<string, unknown> = { type: triggerType };
    if (triggerType === 'cron' && triggerConfig) {
      trigger.cron = triggerConfig;
    } else if (triggerType === 'interval' && triggerConfig) {
      trigger.intervalMs = parseInt(triggerConfig, 10) || 60000;
    } else if (triggerType === 'event' && triggerConfig) {
      trigger.event = triggerConfig;
    }

    context.observe(
      `Creating workflow: "${name}" (${triggerType})`,
      JSON.stringify({ name, trigger, description }),
      'User requested workflow creation via directive',
    );

    const tool = context.tools.get('workflow.create');
    if (!tool) return 'Error: workflow.create tool not available';

    const result = await tool.execute({ name, trigger, description, actions: [], enabled: true });
    const workflowId = typeof result === 'object' && result !== null && 'id' in result
      ? (result as { id: string }).id
      : '';
    return `Workflow created: "${name}" (trigger: ${triggerType}${triggerConfig ? `:${triggerConfig}` : ''})${workflowId ? ` [ID: ${workflowId}]` : ''}`;
  },
};

const workflowTrigger: DirectivePlugin = {
  name: 'workflow-trigger',
  pattern: /^WORKFLOW TRIGGER:\s*(.+)$/m,
  description: 'Manually trigger a workflow by ID or name',
  riskLevel: 'medium',
  async execute(match, context) {
    const workflowRef = match[1].trim();

    context.observe(
      `Triggering workflow: ${workflowRef}`,
      JSON.stringify({ workflowRef }),
      'User requested manual workflow trigger via directive',
    );

    const tool = context.tools.get('workflow.trigger');
    if (!tool) return 'Error: workflow.trigger tool not available';

    const result = await tool.execute({ workflowId: workflowRef });
    const execId = typeof result === 'object' && result !== null && 'executionId' in result
      ? (result as { executionId: string }).executionId
      : '';
    return `Workflow "${workflowRef}" triggered${execId ? ` (execution: ${execId})` : ''}`;
  },
};

const workflowList: DirectivePlugin = {
  name: 'workflow-list',
  pattern: /^WORKFLOW LIST$/m,
  description: 'List all registered workflows',
  riskLevel: 'low',
  async execute(_match, context) {
    context.observe(
      'Listing workflows',
      '{}',
      'User requested workflow listing via directive',
    );

    const tool = context.tools.get('workflow.list');
    if (!tool) return 'Error: workflow.list tool not available';

    const result = await tool.execute({});
    if (Array.isArray(result)) {
      if (result.length === 0) return 'No workflows found.';
      const lines = result.map((w: Record<string, unknown>) =>
        `- ${w.name ?? w.id} (${w.enabled ? 'enabled' : 'disabled'}, trigger: ${typeof w.trigger === 'object' && w.trigger !== null && 'type' in w.trigger ? (w.trigger as { type: string }).type : 'unknown'}, runs: ${w.runCount ?? 0})`,
      );
      return `Workflows (${result.length}):\n${lines.join('\n')}`;
    }
    return `Workflows: ${JSON.stringify(result)}`;
  },
};

export const workflowPlugins: DirectivePlugin[] = [workflowCreate, workflowTrigger, workflowList];
