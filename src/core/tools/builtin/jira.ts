import type { Tool } from '../types';

const stub = async (): Promise<never> => {
  throw new Error('Not implemented — wire to integration client');
};

export const jiraTools: Tool[] = [
  {
    name: 'jira.search',
    description: 'Search Jira issues using JQL',
    category: 'jira',
    parameters: {
      jql: { type: 'string', description: 'JQL query string', required: true },
      maxResults: { type: 'number', description: 'Max results to return (default 20)' },
    },
    permissions: ['jira:read'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'jira.getIssue',
    description: 'Get a single Jira issue by key',
    category: 'jira',
    parameters: {
      issueKey: { type: 'string', description: 'Issue key (e.g. PROJ-123)', required: true },
    },
    permissions: ['jira:read'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'jira.createIssue',
    description: 'Create a Jira issue with full ADF formatting',
    category: 'jira',
    parameters: {
      projectKey: { type: 'string', description: 'Project key', required: true },
      summary: { type: 'string', description: 'Issue summary', required: true },
      description: { type: 'string', description: 'Issue description (ADF or plain text)' },
      issueType: { type: 'string', description: 'Issue type (Task, Bug, Story, etc.)', required: true },
      labels: { type: 'string', description: 'Comma-separated labels' },
      priority: { type: 'string', description: 'Priority name (High, Medium, Low)' },
    },
    permissions: ['jira:write'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'jira.addComment',
    description: 'Add a comment to a Jira issue',
    category: 'jira',
    parameters: {
      issueKey: { type: 'string', description: 'Issue key (e.g. PROJ-123)', required: true },
      body: { type: 'string', description: 'Comment body text', required: true },
    },
    permissions: ['jira:write'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'jira.transition',
    description: 'Transition a Jira issue to a new status',
    category: 'jira',
    parameters: {
      issueKey: { type: 'string', description: 'Issue key (e.g. PROJ-123)', required: true },
      transitionName: { type: 'string', description: 'Target status name (e.g. In Progress, Done)', required: true },
      comment: { type: 'string', description: 'Optional transition comment' },
    },
    permissions: ['jira:write'],
    enabled: true,
    execute: stub,
  },
];
