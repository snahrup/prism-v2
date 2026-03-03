import type { Tool } from '../types';

const stub = async (): Promise<never> => {
  throw new Error('Not implemented — wire to integration client');
};

export const desktopTools: Tool[] = [
  {
    name: 'desktop.openUrl',
    description: 'Open a URL in the default browser',
    category: 'desktop',
    parameters: {
      url: { type: 'string', description: 'URL to open', required: true },
    },
    permissions: ['desktop:all'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'desktop.clipboard',
    description: 'Read from or write to the system clipboard',
    category: 'desktop',
    parameters: {
      action: { type: 'string', description: "'read' or 'write'", required: true },
      text: { type: 'string', description: 'Text to write (required when action is write)' },
    },
    permissions: ['desktop:all'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'desktop.notify',
    description: 'Show a native desktop notification',
    category: 'desktop',
    parameters: {
      title: { type: 'string', description: 'Notification title', required: true },
      body: { type: 'string', description: 'Notification body text', required: true },
    },
    permissions: ['desktop:all'],
    enabled: true,
    execute: stub,
  },
];
