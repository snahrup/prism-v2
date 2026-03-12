import type { Tool } from '../types';

const stub = async (): Promise<never> => {
  throw new Error('Not implemented — wire to integration client');
};

export const outlookTools: Tool[] = [
  {
    name: 'outlook.listEmails',
    description: 'List recent emails from Outlook inbox',
    category: 'outlook',
    parameters: {
      folder: { type: 'string', description: 'Folder name (default: Inbox)' },
      maxResults: { type: 'number', description: 'Max results to return (default 20)' },
      query: { type: 'string', description: 'Search query to filter emails' },
    },
    permissions: ['email:read'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'outlook.getMessage',
    description: 'Get a single email message by ID',
    category: 'outlook',
    parameters: {
      messageId: { type: 'string', description: 'Message ID', required: true },
    },
    permissions: ['email:read'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'outlook.sendEmail',
    description: 'Send a new email via Outlook',
    category: 'outlook',
    parameters: {
      to: { type: 'string', description: 'Recipient email address(es), comma-separated', required: true },
      subject: { type: 'string', description: 'Email subject', required: true },
      body: { type: 'string', description: 'Email body (HTML or plain text)', required: true },
      cc: { type: 'string', description: 'CC recipients, comma-separated' },
    },
    permissions: ['email:write'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'outlook.reply',
    description: 'Reply to an existing email',
    category: 'outlook',
    parameters: {
      messageId: { type: 'string', description: 'Original message ID to reply to', required: true },
      body: { type: 'string', description: 'Reply body text', required: true },
      replyAll: { type: 'boolean', description: 'Reply to all recipients (default: false)' },
    },
    permissions: ['email:write'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'outlook.createDraft',
    description: 'Create a draft email without sending',
    category: 'outlook',
    parameters: {
      to: { type: 'string', description: 'Recipient email address(es), comma-separated', required: true },
      subject: { type: 'string', description: 'Email subject', required: true },
      body: { type: 'string', description: 'Email body (HTML or plain text)', required: true },
      cc: { type: 'string', description: 'CC recipients, comma-separated' },
    },
    permissions: ['email:write'],
    enabled: true,
    execute: stub,
  },
];
