import type { DirectivePlugin } from '../types';

/**
 * Teams directives — send messages to Teams chats and channels.
 *
 * Directive formats:
 *   TEAMS SEND: <chatName> | <message>
 *   TEAMS MESSAGE: <chatId> | <message>
 */

const teamsSend: DirectivePlugin = {
  name: 'teams-send',
  pattern: /^TEAMS SEND:\s*(.+?)\s*\|\s*(.+)$/ms,
  description: 'Send a message to a Teams chat by name (person or group name)',
  riskLevel: 'high',
  async execute(match, context) {
    const chatName = match[1].trim();
    const message = match[2].trim();

    context.observe(
      `Sending Teams message to "${chatName}"`,
      JSON.stringify({ chatName, messageLength: message.length }),
      'User requested Teams message send by chat name via directive',
    );

    const tool = context.tools.get('teams.sendMessage');
    if (!tool) return 'Error: teams.sendMessage tool not available';

    await tool.execute({ chatName, message });
    return `Teams message sent to "${chatName}" (${message.length} chars)`;
  },
};

const teamsMessage: DirectivePlugin = {
  name: 'teams-message',
  pattern: /^TEAMS MESSAGE:\s*(.+?)\s*\|\s*(.+)$/ms,
  description: 'Send a message to a Teams chat by chat ID (internal)',
  riskLevel: 'high',
  async execute(match, context) {
    const chatId = match[1].trim();
    const message = match[2].trim();

    context.observe(
      `Sending Teams message to chat ${chatId}`,
      JSON.stringify({ chatId, messageLength: message.length }),
      'User requested Teams message send by chat ID via directive',
    );

    const tool = context.tools.get('teams.sendMessageById');
    if (!tool) return 'Error: teams.sendMessageById tool not available';

    await tool.execute({ chatId, message });
    return `Teams message sent to chat ${chatId} (${message.length} chars)`;
  },
};

export const teamsPlugins: DirectivePlugin[] = [teamsSend, teamsMessage];
