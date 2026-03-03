/**
 * Notion Client — Markdown export, append, and search for Prism's Notion integration.
 *
 * Uses @notionhq/client to interact with pages. Provides:
 *   - getPageMarkdown(): read a page's blocks as markdown
 *   - appendToPage(): write markdown back as Notion blocks
 *   - search(): find pages by query
 *   - checkConnection(): verify API key is valid
 */

import { Client } from '@notionhq/client';
import type {
  BlockObjectResponse,
  PartialBlockObjectResponse,
  BlockObjectRequest,
} from '@notionhq/client/build/src/api-endpoints';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type FullBlock = BlockObjectResponse;

// Helper to narrow union returned by the API
function isFullBlock(
  block: BlockObjectResponse | PartialBlockObjectResponse,
): block is FullBlock {
  return 'type' in block;
}

// ---------------------------------------------------------------------------
// NotionClient
// ---------------------------------------------------------------------------

export class NotionClient {
  private client: Client;

  constructor(apiKey: string) {
    this.client = new Client({ auth: apiKey });
  }

  // -----------------------------------------------------------------------
  // getPageMarkdown
  // -----------------------------------------------------------------------

  /** Fetch all blocks from a Notion page and convert them to markdown. */
  async getPageMarkdown(pageId: string): Promise<string> {
    const blocks = await this.getAllBlocks(pageId);
    return this.blocksToMarkdown(blocks);
  }

  /** Paginated fetch of every child block under a given block/page. */
  private async getAllBlocks(blockId: string): Promise<FullBlock[]> {
    const blocks: FullBlock[] = [];
    let cursor: string | undefined;

    do {
      const response = await this.client.blocks.children.list({
        block_id: blockId,
        start_cursor: cursor,
        page_size: 100,
      });

      for (const block of response.results) {
        if (isFullBlock(block)) {
          blocks.push(block);
        }
      }

      cursor = response.has_more ? (response.next_cursor ?? undefined) : undefined;
    } while (cursor);

    return blocks;
  }

  /** Convert an array of Notion blocks into a markdown string. */
  private blocksToMarkdown(blocks: FullBlock[]): string {
    const lines: string[] = [];

    for (const block of blocks) {
      const line = this.blockToMarkdown(block);
      if (line !== null) {
        lines.push(line);
      }
    }

    return lines.join('\n');
  }

  /** Convert a single Notion block to its markdown representation. */
  private blockToMarkdown(block: FullBlock): string | null {
    switch (block.type) {
      case 'paragraph':
        return this.richTextToMarkdown(block.paragraph.rich_text);

      case 'heading_1':
        return `# ${this.richTextToMarkdown(block.heading_1.rich_text)}`;

      case 'heading_2':
        return `## ${this.richTextToMarkdown(block.heading_2.rich_text)}`;

      case 'heading_3':
        return `### ${this.richTextToMarkdown(block.heading_3.rich_text)}`;

      case 'bulleted_list_item':
        return `- ${this.richTextToMarkdown(block.bulleted_list_item.rich_text)}`;

      case 'numbered_list_item':
        return `1. ${this.richTextToMarkdown(block.numbered_list_item.rich_text)}`;

      case 'to_do': {
        const checked = block.to_do.checked ? 'x' : ' ';
        return `- [${checked}] ${this.richTextToMarkdown(block.to_do.rich_text)}`;
      }

      case 'code': {
        const lang = block.code.language ?? '';
        const code = this.richTextToMarkdown(block.code.rich_text);
        return `\`\`\`${lang}\n${code}\n\`\`\``;
      }

      case 'quote':
        return `> ${this.richTextToMarkdown(block.quote.rich_text)}`;

      case 'divider':
        return '---';

      case 'callout':
        return `> ${this.richTextToMarkdown(block.callout.rich_text)}`;

      case 'toggle':
        return `<details><summary>${this.richTextToMarkdown(block.toggle.rich_text)}</summary></details>`;

      default:
        // Unsupported block type — skip silently
        return null;
    }
  }

  /** Convert Notion rich text array into a plain/formatted markdown string. */
  private richTextToMarkdown(
    richTexts: Array<{ plain_text: string; annotations?: { bold?: boolean; italic?: boolean; strikethrough?: boolean; code?: boolean } }>,
  ): string {
    return richTexts
      .map((rt) => {
        let text = rt.plain_text;
        const ann = rt.annotations;
        if (ann?.code) text = `\`${text}\``;
        if (ann?.bold) text = `**${text}**`;
        if (ann?.italic) text = `*${text}*`;
        if (ann?.strikethrough) text = `~~${text}~~`;
        return text;
      })
      .join('');
  }

  // -----------------------------------------------------------------------
  // appendToPage
  // -----------------------------------------------------------------------

  /** Append markdown content to a Notion page as blocks. */
  async appendToPage(pageId: string, markdown: string): Promise<void> {
    const blocks = this.markdownToBlocks(markdown);
    if (blocks.length === 0) return;

    // Notion API allows max 100 blocks per request — batch if needed
    for (let i = 0; i < blocks.length; i += 100) {
      const batch = blocks.slice(i, i + 100);
      await this.client.blocks.children.append({
        block_id: pageId,
        children: batch,
      });
    }
  }

  /** Convert a markdown string into an array of Notion block objects. */
  private markdownToBlocks(markdown: string): BlockObjectRequest[] {
    const blocks: BlockObjectRequest[] = [];
    const lines = markdown.split('\n');
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // Code block (fenced)
      if (line.startsWith('```')) {
        const lang = line.slice(3).trim() || 'plain text';
        const codeLines: string[] = [];
        i++;
        while (i < lines.length && !lines[i].startsWith('```')) {
          codeLines.push(lines[i]);
          i++;
        }
        i++; // skip closing ```
        blocks.push({
          object: 'block' as const,
          type: 'code',
          code: {
            rich_text: [{ type: 'text', text: { content: codeLines.join('\n') } }],
            language: lang as any,
          },
        });
        continue;
      }

      // Heading 3
      if (line.startsWith('### ')) {
        blocks.push({
          object: 'block' as const,
          type: 'heading_3',
          heading_3: {
            rich_text: [{ type: 'text', text: { content: line.slice(4) } }],
          },
        });
        i++;
        continue;
      }

      // Heading 2
      if (line.startsWith('## ')) {
        blocks.push({
          object: 'block' as const,
          type: 'heading_2',
          heading_2: {
            rich_text: [{ type: 'text', text: { content: line.slice(3) } }],
          },
        });
        i++;
        continue;
      }

      // Heading 1
      if (line.startsWith('# ')) {
        blocks.push({
          object: 'block' as const,
          type: 'heading_1',
          heading_1: {
            rich_text: [{ type: 'text', text: { content: line.slice(2) } }],
          },
        });
        i++;
        continue;
      }

      // Bulleted list item
      if (line.startsWith('- ') && !line.startsWith('- [')) {
        blocks.push({
          object: 'block' as const,
          type: 'bulleted_list_item',
          bulleted_list_item: {
            rich_text: [{ type: 'text', text: { content: line.slice(2) } }],
          },
        });
        i++;
        continue;
      }

      // To-do item
      if (line.startsWith('- [x] ') || line.startsWith('- [ ] ')) {
        const checked = line.startsWith('- [x] ');
        const content = line.slice(6);
        blocks.push({
          object: 'block' as const,
          type: 'to_do',
          to_do: {
            rich_text: [{ type: 'text', text: { content } }],
            checked,
          },
        });
        i++;
        continue;
      }

      // Numbered list item
      if (/^\d+\.\s/.test(line)) {
        const content = line.replace(/^\d+\.\s/, '');
        blocks.push({
          object: 'block' as const,
          type: 'numbered_list_item',
          numbered_list_item: {
            rich_text: [{ type: 'text', text: { content } }],
          },
        });
        i++;
        continue;
      }

      // Quote / blockquote
      if (line.startsWith('> ')) {
        blocks.push({
          object: 'block' as const,
          type: 'quote',
          quote: {
            rich_text: [{ type: 'text', text: { content: line.slice(2) } }],
          },
        });
        i++;
        continue;
      }

      // Divider
      if (line.trim() === '---' || line.trim() === '***' || line.trim() === '___') {
        blocks.push({
          object: 'block' as const,
          type: 'divider',
          divider: {},
        });
        i++;
        continue;
      }

      // Paragraph (default) — skip empty lines
      if (line.trim().length > 0) {
        blocks.push({
          object: 'block' as const,
          type: 'paragraph',
          paragraph: {
            rich_text: [{ type: 'text', text: { content: line } }],
          },
        });
      }

      i++;
    }

    return blocks;
  }

  // -----------------------------------------------------------------------
  // search
  // -----------------------------------------------------------------------

  /** Search Notion workspace for pages matching the query. */
  async search(
    query: string,
    limit: number = 10,
  ): Promise<Array<{ id: string; title: string; url: string }>> {
    const response = await this.client.search({
      query,
      page_size: limit,
      filter: { value: 'page', property: 'object' },
    });

    return response.results
      .filter((r): r is Extract<typeof r, { object: 'page' }> => r.object === 'page')
      .map((page) => {
        const title = this.extractPageTitle(page);
        return {
          id: page.id,
          title,
          url: (page as any).url ?? `https://notion.so/${page.id.replace(/-/g, '')}`,
        };
      });
  }

  /** Extract the title string from a Notion page object. */
  private extractPageTitle(page: any): string {
    // Page properties may contain a "title" type property
    const props = page.properties ?? {};
    for (const key of Object.keys(props)) {
      const prop = props[key];
      if (prop?.type === 'title' && Array.isArray(prop.title)) {
        return prop.title.map((t: any) => t.plain_text).join('');
      }
    }
    return 'Untitled';
  }

  // -----------------------------------------------------------------------
  // checkConnection
  // -----------------------------------------------------------------------

  /** Verify the Notion API key is valid by fetching the current user. */
  async checkConnection(): Promise<boolean> {
    try {
      await this.client.users.me({});
      return true;
    } catch {
      return false;
    }
  }
}
