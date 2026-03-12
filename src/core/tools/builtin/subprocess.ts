import type { Tool } from '../types';

const stub = async (): Promise<never> => {
  throw new Error('Not implemented — wire to SubprocessManager');
};

export const subprocessTools: Tool[] = [
  {
    name: 'subprocess.spawn',
    description: 'Spawn an interactive Claude Code session in a project repository to perform a coding task. The session stays alive for multi-turn conversation — both you and the user can send follow-up messages. Use when conversation reveals actionable work in a specific repo.',
    category: 'subprocess',
    parameters: {
      repo: { type: 'string', description: 'Absolute path to the target repository (supports ~ for home)', required: true },
      task: { type: 'string', description: 'Clear description of what needs to be done', required: true },
      initialPrompt: { type: 'string', description: 'Starting instructions for the Claude Code session (defaults to task)' },
    },
    permissions: ['subprocess:all'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'subprocess.sendMessage',
    description: 'Send a follow-up message to a running Claude Code subprocess. Use to guide, redirect, or provide additional context.',
    category: 'subprocess',
    parameters: {
      id: { type: 'string', description: 'Subprocess ID', required: true },
      text: { type: 'string', description: 'Message to send', required: true },
    },
    permissions: ['subprocess:all'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'subprocess.list',
    description: 'List all active Claude Code subprocesses with their status, repo, and task description.',
    category: 'subprocess',
    parameters: {},
    permissions: ['subprocess:all'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'subprocess.getOutput',
    description: 'Get the conversation log from a subprocess to check progress.',
    category: 'subprocess',
    parameters: {
      id: { type: 'string', description: 'Subprocess ID', required: true },
      tail: { type: 'number', description: 'Number of recent messages to return (default: 10)' },
    },
    permissions: ['subprocess:all'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'subprocess.kill',
    description: 'Terminate a running Claude Code subprocess.',
    category: 'subprocess',
    parameters: {
      id: { type: 'string', description: 'Subprocess ID', required: true },
    },
    permissions: ['subprocess:all'],
    enabled: true,
    execute: stub,
  },
];
