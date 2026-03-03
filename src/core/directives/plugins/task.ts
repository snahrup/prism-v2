import type { DirectivePlugin } from '../types';

/**
 * Task directives — create and update Prism internal tasks.
 *
 * Directive formats:
 *   TASK CREATE: <title> | <priority> | <detail>
 *   TASK UPDATE: <taskId> | <field>=<value>, <field>=<value>
 */

const taskCreate: DirectivePlugin = {
  name: 'task-create',
  pattern: /^TASK CREATE:\s*(.+?)\s*\|\s*(critical|high|medium|low)\s*\|\s*(.+)$/ms,
  description: 'Create a new Prism task with title, priority, and detail',
  riskLevel: 'low',
  async execute(match, context) {
    const title = match[1].trim();
    const priority = match[2].trim().toLowerCase();
    const detail = match[3].trim();

    context.observe(
      `Creating task: "${title}" [${priority}]`,
      JSON.stringify({ title, priority, detailLength: detail.length }),
      'User requested task creation via directive',
    );

    const tool = context.tools.get('task.create');
    if (!tool) return 'Error: task.create tool not available';

    const result = await tool.execute({ title, priority, detail, source: 'manual' });
    const taskId = typeof result === 'object' && result !== null && 'id' in result
      ? (result as { id: string }).id
      : '';
    return `Task created: "${title}" [${priority}]${taskId ? ` (ID: ${taskId})` : ''}`;
  },
};

const taskUpdate: DirectivePlugin = {
  name: 'task-update',
  pattern: /^TASK UPDATE:\s*(.+?)\s*\|\s*(.+)$/m,
  description: 'Update fields on an existing Prism task',
  riskLevel: 'low',
  async execute(match, context) {
    const taskId = match[1].trim();
    const fieldsRaw = match[2].trim();

    // Parse field=value pairs separated by commas
    const fields: Record<string, string> = {};
    for (const pair of fieldsRaw.split(',')) {
      const eqIdx = pair.indexOf('=');
      if (eqIdx > 0) {
        const key = pair.substring(0, eqIdx).trim();
        const val = pair.substring(eqIdx + 1).trim();
        fields[key] = val;
      }
    }

    context.observe(
      `Updating task ${taskId}: ${Object.keys(fields).join(', ')}`,
      JSON.stringify({ taskId, fields }),
      'User requested task update via directive',
    );

    const tool = context.tools.get('task.update');
    if (!tool) return 'Error: task.update tool not available';

    await tool.execute({ taskId, ...fields });
    return `Task ${taskId} updated: ${Object.entries(fields).map(([k, v]) => `${k}=${v}`).join(', ')}`;
  },
};

export const taskPlugins: DirectivePlugin[] = [taskCreate, taskUpdate];
