import type { Tool } from '../types';

const stub = async (): Promise<never> => {
  throw new Error('Not implemented — wire to integration client');
};

export const notionTools: Tool[] = [
  {
    name: 'notion.pullFeed',
    description: 'Pull the Notion Feed page content as markdown',
    category: 'notion',
    parameters: {
      pageId: { type: 'string', description: 'Notion page ID (defaults to configured Feed page)' },
    },
    permissions: ['notion:read'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'notion.updateFeed',
    description: 'Append content to the Notion Feed page',
    category: 'notion',
    parameters: {
      content: { type: 'string', description: 'Markdown content to append', required: true },
      pageId: { type: 'string', description: 'Notion page ID (defaults to configured Feed page)' },
    },
    permissions: ['notion:write'],
    enabled: true,
    execute: stub,
  },
];
