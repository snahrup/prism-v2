import type { DirectivePlugin } from '../types';

/**
 * Jira directives — create, update, comment, transition, and log work.
 *
 * Directive formats:
 *   JIRA CREATE: <summary> | <project> | <issueType>
 *   JIRA UPDATE: <issueKey> | <field>=<value>, <field>=<value>
 *   JIRA COMMENT: <issueKey> | <comment body>
 *   JIRA TRANSITION: <issueKey> | <targetStatus>
 *   JIRA LOG: <issueKey> | <timeSpent> | <comment>
 */

const jiraCreate: DirectivePlugin = {
  name: 'jira-create',
  pattern: /^JIRA CREATE:\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+)$/m,
  description: 'Create a new Jira issue with summary, project key, and issue type',
  riskLevel: 'medium',
  async execute(match, context) {
    const summary = match[1].trim();
    const project = match[2].trim();
    const issueType = match[3].trim();

    context.observe(
      `Creating Jira issue: "${summary}" in ${project}`,
      JSON.stringify({ summary, project, issueType }),
      'User requested Jira issue creation via directive',
    );

    const tool = context.tools.get('jira.createIssue');
    if (!tool) return 'Error: jira.createIssue tool not available';

    const result = await tool.execute({ summary, projectKey: project, issueType });
    const key = typeof result === 'object' && result !== null && 'key' in result
      ? (result as { key: string }).key
      : 'unknown';
    return `Jira issue created: ${key} — "${summary}" (${issueType} in ${project})`;
  },
};

const jiraUpdate: DirectivePlugin = {
  name: 'jira-update',
  pattern: /^JIRA UPDATE:\s*([A-Z][\w]+-\d+)\s*\|\s*(.+)$/m,
  description: 'Update fields on an existing Jira issue',
  riskLevel: 'medium',
  async execute(match, context) {
    const issueKey = match[1].trim();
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
      `Updating ${issueKey}: ${Object.keys(fields).join(', ')}`,
      JSON.stringify({ issueKey, fields }),
      'User requested Jira update via directive',
    );

    const tool = context.tools.get('jira.updateIssue');
    if (!tool) return 'Error: jira.updateIssue tool not available';

    await tool.execute({ issueKey, fields });
    return `Updated ${issueKey}: ${Object.entries(fields).map(([k, v]) => `${k}=${v}`).join(', ')}`;
  },
};

const jiraComment: DirectivePlugin = {
  name: 'jira-comment',
  pattern: /^JIRA COMMENT:\s*([A-Z][\w]+-\d+)\s*\|\s*(.+)$/ms,
  description: 'Add a comment to a Jira issue',
  riskLevel: 'medium',
  async execute(match, context) {
    const issueKey = match[1].trim();
    const body = match[2].trim();

    context.observe(
      `Commenting on ${issueKey}`,
      JSON.stringify({ issueKey, bodyLength: body.length }),
      'User requested Jira comment via directive',
    );

    const tool = context.tools.get('jira.addComment');
    if (!tool) return 'Error: jira.addComment tool not available';

    await tool.execute({ issueKey, body });
    return `Comment added to ${issueKey} (${body.length} chars)`;
  },
};

const jiraTransition: DirectivePlugin = {
  name: 'jira-transition',
  pattern: /^JIRA TRANSITION:\s*([A-Z][\w]+-\d+)\s*\|\s*(.+)$/m,
  description: 'Transition a Jira issue to a new status',
  riskLevel: 'high',
  async execute(match, context) {
    const issueKey = match[1].trim();
    const targetStatus = match[2].trim();

    context.observe(
      `Transitioning ${issueKey} → ${targetStatus}`,
      JSON.stringify({ issueKey, targetStatus }),
      'User requested Jira transition via directive',
    );

    const tool = context.tools.get('jira.transitionIssue');
    if (!tool) return 'Error: jira.transitionIssue tool not available';

    await tool.execute({ issueKey, targetStatus });
    return `${issueKey} transitioned to "${targetStatus}"`;
  },
};

const jiraLog: DirectivePlugin = {
  name: 'jira-log',
  pattern: /^JIRA LOG:\s*([A-Z][\w]+-\d+)\s*\|\s*(.+?)\s*\|\s*(.+)$/ms,
  description: 'Log work time on a Jira issue with a comment',
  riskLevel: 'medium',
  async execute(match, context) {
    const issueKey = match[1].trim();
    const timeSpent = match[2].trim();
    const comment = match[3].trim();

    context.observe(
      `Logging ${timeSpent} on ${issueKey}`,
      JSON.stringify({ issueKey, timeSpent, comment }),
      'User requested Jira worklog via directive',
    );

    const tool = context.tools.get('jira.logWork');
    if (!tool) return 'Error: jira.logWork tool not available';

    await tool.execute({ issueKey, timeSpent, comment });
    return `Logged ${timeSpent} on ${issueKey}: "${comment}"`;
  },
};

export const jiraPlugins: DirectivePlugin[] = [jiraCreate, jiraUpdate, jiraComment, jiraTransition, jiraLog];
