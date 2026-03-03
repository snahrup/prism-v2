import type { DirectivePlugin } from '../types';

/**
 * Memory directives — store, search, and recall from memory blocks.
 *
 * Directive formats:
 *   MEMORY STORE: <label> | <value> | <reason>
 *   MEMORY SEARCH: <query>
 *   MEMORY RECALL: <label>
 */

const memoryStore: DirectivePlugin = {
  name: 'memory-store',
  pattern: /^MEMORY STORE:\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+)$/ms,
  description: 'Write a value to a named memory block with a reason for the change',
  riskLevel: 'low',
  async execute(match, context) {
    const label = match[1].trim();
    const value = match[2].trim();
    const reason = match[3].trim();

    context.observe(
      `Storing memory block: ${label}`,
      JSON.stringify({ label, valueLength: value.length, reason }),
      `Memory update: ${reason}`,
    );

    context.memory.writeBlock(label, value, reason);
    return `Memory block "${label}" updated (${value.length} chars). Reason: ${reason}`;
  },
};

const memorySearch: DirectivePlugin = {
  name: 'memory-search',
  pattern: /^MEMORY SEARCH:\s*(.+)$/m,
  description: 'Search across all memory blocks for relevant content',
  riskLevel: 'low',
  async execute(match, context) {
    const query = match[1].trim();

    context.observe(
      `Searching memory: "${query}"`,
      JSON.stringify({ query }),
      'User requested memory search via directive',
    );

    const tool = context.tools.get('memory.search');
    if (!tool) {
      // Fallback: search directly through memory blocks if tool not available
      // Try common block labels and check for query match
      const labels = [
        'user_profile', 'meeting_context', 'active_projects', 'people_network',
        'screen_context', 'transcript_summary', 'coaching', 'action_items',
        'decisions_made', 'open_questions', 'calendar_awareness',
        'communication_threads', 'strategic_insights', 'chat_context', 'digest',
      ];
      const results: string[] = [];
      for (const label of labels) {
        const content = context.memory.readBlock(label);
        if (content && content.toLowerCase().includes(query.toLowerCase())) {
          results.push(`[${label}]: ${content.substring(0, 200)}${content.length > 200 ? '...' : ''}`);
        }
      }
      if (results.length === 0) return `No memory blocks match "${query}"`;
      return `Memory search results for "${query}":\n${results.join('\n')}`;
    }

    const result = await tool.execute({ query });
    return `Memory search results for "${query}": ${typeof result === 'string' ? result : JSON.stringify(result)}`;
  },
};

const memoryRecall: DirectivePlugin = {
  name: 'memory-recall',
  pattern: /^MEMORY RECALL:\s*(.+)$/m,
  description: 'Read a specific memory block by label',
  riskLevel: 'low',
  async execute(match, context) {
    const label = match[1].trim();

    context.observe(
      `Recalling memory block: ${label}`,
      JSON.stringify({ label }),
      'User requested memory recall via directive',
    );

    const content = context.memory.readBlock(label);
    if (!content) return `Memory block "${label}" is empty or does not exist.`;
    return `Memory block "${label}":\n${content}`;
  },
};

export const memoryPlugins: DirectivePlugin[] = [memoryStore, memorySearch, memoryRecall];
