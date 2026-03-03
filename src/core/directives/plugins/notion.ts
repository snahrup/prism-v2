import type { DirectivePlugin } from '../types';

/**
 * Notion directives — update Notion pages and blocks.
 *
 * Directive formats:
 *   NOTION UPDATE: <pageId> | <content>
 *   NOTION UPDATE: <pageName> | <content>
 */

const notionUpdate: DirectivePlugin = {
  name: 'notion-update',
  pattern: /^NOTION UPDATE:\s*(.+?)\s*\|\s*(.+)$/ms,
  description: 'Append content to a Notion page by ID or name',
  riskLevel: 'medium',
  async execute(match, context) {
    const pageRef = match[1].trim();
    const content = match[2].trim();

    // Detect if pageRef looks like a Notion page ID (32-char hex or UUID format)
    const isPageId = /^[0-9a-f]{32}$|^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(pageRef);

    context.observe(
      `Updating Notion page: ${pageRef}`,
      JSON.stringify({ pageRef, isPageId, contentLength: content.length }),
      'User requested Notion page update via directive',
    );

    const tool = context.tools.get('notion.appendToPage');
    if (!tool) return 'Error: notion.appendToPage tool not available';

    const params: Record<string, unknown> = { content };
    if (isPageId) {
      params.pageId = pageRef;
    } else {
      params.pageName = pageRef;
    }

    await tool.execute(params);
    return `Notion page "${pageRef}" updated (${content.length} chars appended)`;
  },
};

export const notionPlugins: DirectivePlugin[] = [notionUpdate];
