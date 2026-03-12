import type { DirectivePlugin } from '../types';
import { emailPlugins } from './email';
import { jiraPlugins } from './jira';
import { teamsPlugins } from './teams';
import { calendarPlugins } from './calendar';
import { taskPlugins } from './task';
import { workflowPlugins } from './workflow';
import { memoryPlugins } from './memory';
import { desktopPlugins } from './desktop';
import { notionPlugins } from './notion';
import { agentPlugins } from './agent';
import { rulePlugins } from './rule';
import { graphragPlugins } from './graphrag';

/** All built-in directive plugins as a flat array, ready for DirectiveRegistry.registerAll() */
export const allDirectivePlugins: DirectivePlugin[] = [
  ...emailPlugins,
  ...jiraPlugins,
  ...teamsPlugins,
  ...calendarPlugins,
  ...taskPlugins,
  ...workflowPlugins,
  ...memoryPlugins,
  ...desktopPlugins,
  ...notionPlugins,
  ...agentPlugins,
  ...rulePlugins,
  ...graphragPlugins,
];

// Re-export individual plugin arrays for selective registration
export { emailPlugins } from './email';
export { jiraPlugins } from './jira';
export { teamsPlugins } from './teams';
export { calendarPlugins } from './calendar';
export { taskPlugins } from './task';
export { workflowPlugins } from './workflow';
export { memoryPlugins } from './memory';
export { desktopPlugins } from './desktop';
export { notionPlugins } from './notion';
export { agentPlugins } from './agent';
export { rulePlugins } from './rule';
export { graphragPlugins } from './graphrag';
