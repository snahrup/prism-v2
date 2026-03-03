import type { DirectivePlugin } from '../types';

/**
 * Desktop directives — clipboard, notifications, and URL opening.
 *
 * Directive formats:
 *   CLIPBOARD COPY: <text>
 *   NOTIFY: <title> | <body>
 *   OPEN URL: <url>
 */

const clipboardCopy: DirectivePlugin = {
  name: 'clipboard-copy',
  pattern: /^CLIPBOARD COPY:\s*(.+)$/ms,
  description: 'Copy text to the system clipboard',
  riskLevel: 'low',
  async execute(match, context) {
    const text = match[1].trim();

    context.observe(
      `Copying ${text.length} chars to clipboard`,
      JSON.stringify({ textLength: text.length, preview: text.substring(0, 100) }),
      'User requested clipboard copy via directive',
    );

    const tool = context.tools.get('desktop.clipboardCopy');
    if (!tool) return 'Error: desktop.clipboardCopy tool not available';

    await tool.execute({ text });
    return `Copied to clipboard (${text.length} chars)`;
  },
};

const notify: DirectivePlugin = {
  name: 'notify',
  pattern: /^NOTIFY:\s*(.+?)\s*\|\s*(.+)$/ms,
  description: 'Show a desktop notification with title and body',
  riskLevel: 'low',
  async execute(match, context) {
    const title = match[1].trim();
    const body = match[2].trim();

    context.observe(
      `Desktop notification: "${title}"`,
      JSON.stringify({ title, body }),
      'User requested desktop notification via directive',
    );

    const tool = context.tools.get('desktop.notify');
    if (!tool) return 'Error: desktop.notify tool not available';

    await tool.execute({ title, body });
    return `Notification shown: "${title}"`;
  },
};

const openUrl: DirectivePlugin = {
  name: 'open-url',
  pattern: /^OPEN URL:\s*(\S+)$/m,
  description: 'Open a URL in the default browser',
  riskLevel: 'low',
  async execute(match, context) {
    const url = match[1].trim();

    context.observe(
      `Opening URL: ${url}`,
      JSON.stringify({ url }),
      'User requested URL open via directive',
    );

    const tool = context.tools.get('desktop.openUrl');
    if (!tool) return 'Error: desktop.openUrl tool not available';

    await tool.execute({ url });
    return `Opened: ${url}`;
  },
};

export const desktopPlugins: DirectivePlugin[] = [clipboardCopy, notify, openUrl];
