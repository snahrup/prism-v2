import type { Tool } from '../types';

const stub = async (): Promise<never> => {
  throw new Error('Not implemented — wire to integration client');
};

export const teamsTools: Tool[] = [
  {
    name: 'teams.getChats',
    description: 'List recent Teams chat conversations',
    category: 'teams',
    parameters: {
      maxResults: { type: 'number', description: 'Max chats to return (default 20)' },
    },
    permissions: ['teams:read'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'teams.getMessages',
    description: 'Get messages from a specific Teams chat',
    category: 'teams',
    parameters: {
      chatId: { type: 'string', description: 'Chat ID to retrieve messages from', required: true },
      maxResults: { type: 'number', description: 'Max messages to return (default 50)' },
    },
    permissions: ['teams:read'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'teams.sendMessage',
    description: 'Send a message to a Teams chat',
    category: 'teams',
    parameters: {
      chatId: { type: 'string', description: 'Chat ID to send message to', required: true },
      content: { type: 'string', description: 'Message content (HTML or plain text)', required: true },
    },
    permissions: ['teams:write'],
    enabled: true,
    execute: stub,
  },
];
