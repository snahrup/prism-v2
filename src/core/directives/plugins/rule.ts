import type { DirectivePlugin } from '../types';

/**
 * Rule directives — create and list automation rules.
 *
 * Directive formats:
 *   RULE CREATE: <name> | <trigger event> | <condition> | <action>
 *   RULE LIST
 */

const ruleCreate: DirectivePlugin = {
  name: 'rule-create',
  pattern: /^RULE CREATE:\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+)$/ms,
  description: 'Create an automation rule with name, trigger event, condition, and action',
  riskLevel: 'medium',
  async execute(match, context) {
    const name = match[1].trim();
    const triggerEvent = match[2].trim();
    const condition = match[3].trim();
    const action = match[4].trim();

    context.observe(
      `Creating rule: "${name}" on ${triggerEvent}`,
      JSON.stringify({ name, triggerEvent, condition, action }),
      'User requested rule creation via directive',
    );

    const tool = context.tools.get('rule.create');
    if (!tool) return 'Error: rule.create tool not available';

    const result = await tool.execute({ name, triggerEvent, condition, action });
    const ruleId = typeof result === 'object' && result !== null && 'id' in result
      ? (result as { id: string }).id
      : '';
    return `Rule created: "${name}" — when ${triggerEvent}, if ${condition}, then ${action}${ruleId ? ` [ID: ${ruleId}]` : ''}`;
  },
};

const ruleList: DirectivePlugin = {
  name: 'rule-list',
  pattern: /^RULE LIST$/m,
  description: 'List all active automation rules',
  riskLevel: 'low',
  async execute(_match, context) {
    context.observe(
      'Listing automation rules',
      '{}',
      'User requested rule listing via directive',
    );

    const tool = context.tools.get('rule.list');
    if (!tool) return 'Error: rule.list tool not available';

    const result = await tool.execute({});
    if (Array.isArray(result)) {
      if (result.length === 0) return 'No automation rules found.';
      const lines = result.map((r: Record<string, unknown>) =>
        `- ${r.name ?? r.id}: on ${r.triggerEvent ?? '?'}, if ${r.condition ?? 'always'} → ${r.action ?? '?'}${r.enabled === false ? ' (disabled)' : ''}`,
      );
      return `Automation rules (${result.length}):\n${lines.join('\n')}`;
    }
    return `Rules: ${JSON.stringify(result)}`;
  },
};

export const rulePlugins: DirectivePlugin[] = [ruleCreate, ruleList];
