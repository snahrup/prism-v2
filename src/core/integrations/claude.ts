/**
 * Claude AI Client — Wrapper around the Anthropic SDK for Prism v2.
 *
 * Provides three access patterns:
 *   1. stream()       — AsyncGenerator that yields StreamChunk events (text, thinking, tool-use)
 *   2. query()        — Convenience method that collects stream into a string
 *   3. analyzeImage() — Vision query with base64 image content blocks
 *
 * This is the low-level API client. Agents call through BaseAgent which adds
 * circuit-breaker protection, context budgeting, and observation logging on top.
 *
 * Requires: `npm install @anthropic-ai/sdk`
 */

import Anthropic from '@anthropic-ai/sdk';
import type {
  MessageParam,
  ContentBlockParam,
  Tool,
  TextBlock,
  ToolUseBlock,
  ThinkingBlock,
  MessageStreamEvent,
} from '@anthropic-ai/sdk/resources/messages';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface StreamChunk {
  type: 'text' | 'thinking' | 'tool-use' | 'error' | 'done';
  data: string;
  toolName?: string;
  toolId?: string;
  toolInput?: unknown;
}

export interface StreamOptions {
  model: string;
  systemPrompt: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  tools?: Tool[];
  maxTokens?: number;
  thinking?: boolean;
  thinkingBudget?: number;
  signal?: AbortSignal;
  temperature?: number;
}

export interface QueryOptions {
  model: string;
  systemPrompt: string;
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  tools?: Tool[];
  maxTokens?: number;
  temperature?: number;
}

export interface ImageInput {
  base64: string;
  mediaType: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';
}

export interface VisionOptions {
  model: string;
  systemPrompt: string;
  images: ImageInput[];
  prompt: string;
  maxTokens?: number;
  temperature?: number;
}

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

const DEFAULT_MAX_TOKENS = 4096;
const DEFAULT_THINKING_BUDGET = 10000;

// ---------------------------------------------------------------------------
// ClaudeClient
// ---------------------------------------------------------------------------

export class ClaudeClient {
  private client: Anthropic;

  constructor(apiKey?: string) {
    this.client = new Anthropic({
      apiKey: apiKey || process.env.ANTHROPIC_API_KEY,
    });
  }

  // ── Streaming Query ─────────────────────────────────────────

  /**
   * Stream a Claude response as an async generator of StreamChunk events.
   *
   * Yields:
   *   - { type: 'thinking', data } — extended thinking deltas (when thinking=true)
   *   - { type: 'text', data }     — text response deltas
   *   - { type: 'tool-use', data, toolName, toolId, toolInput } — tool use blocks
   *   - { type: 'error', data }    — error messages
   *   - { type: 'done', data }     — final signal with stop reason
   */
  async *stream(options: StreamOptions): AsyncGenerator<StreamChunk> {
    const {
      model,
      systemPrompt,
      messages,
      tools,
      maxTokens = DEFAULT_MAX_TOKENS,
      thinking = false,
      thinkingBudget = DEFAULT_THINKING_BUDGET,
      signal,
      temperature,
    } = options;

    // Convert simple message format to Anthropic MessageParam
    const apiMessages: MessageParam[] = messages.map((msg) => ({
      role: msg.role,
      content: msg.content,
    }));

    // Build request parameters
    const params: Anthropic.MessageCreateParamsStreaming = {
      model,
      max_tokens: maxTokens,
      system: systemPrompt,
      messages: apiMessages,
      stream: true,
    };

    // Extended thinking (Claude 3.5+ with thinking support)
    if (thinking) {
      (params as any).thinking = {
        type: 'enabled',
        budget_tokens: thinkingBudget,
      };
      // Temperature must be 1 when thinking is enabled
    } else if (temperature !== undefined) {
      params.temperature = temperature;
    }

    // Tool definitions
    if (tools && tools.length > 0) {
      params.tools = tools;
    }

    try {
      // Check abort before starting
      if (signal?.aborted) {
        yield { type: 'error', data: 'Aborted before request started' };
        return;
      }

      const stream = this.client.messages.stream(params, {
        signal: signal ?? undefined,
      });

      // Track current content block for multi-block responses
      let currentBlockType: string | null = null;

      for await (const event of stream) {
        // Bail on abort
        if (signal?.aborted) {
          yield { type: 'error', data: 'Request aborted' };
          return;
        }

        switch (event.type) {
          // ── Content block started ─────────────────────
          case 'content_block_start': {
            const block = (event as any).content_block;
            if (block?.type === 'thinking') {
              currentBlockType = 'thinking';
            } else if (block?.type === 'text') {
              currentBlockType = 'text';
            } else if (block?.type === 'tool_use') {
              currentBlockType = 'tool_use';
              yield {
                type: 'tool-use',
                data: '',
                toolName: block.name,
                toolId: block.id,
                toolInput: undefined,
              };
            }
            break;
          }

          // ── Content block delta ───────────────────────
          case 'content_block_delta': {
            const delta = (event as any).delta;

            if (delta?.type === 'thinking_delta' && delta.thinking) {
              yield { type: 'thinking', data: delta.thinking };
            } else if (delta?.type === 'text_delta' && delta.text) {
              yield { type: 'text', data: delta.text };
            } else if (delta?.type === 'input_json_delta' && delta.partial_json) {
              // Tool input arrives as JSON deltas — accumulate on the client side
              yield {
                type: 'tool-use',
                data: delta.partial_json,
                toolName: undefined,
                toolId: undefined,
                toolInput: undefined,
              };
            }
            break;
          }

          // ── Content block stopped ─────────────────────
          case 'content_block_stop': {
            currentBlockType = null;
            break;
          }

          // ── Message complete ──────────────────────────
          case 'message_stop': {
            // Final event — signal done
            break;
          }

          // ── Message delta (stop reason, usage) ────────
          case 'message_delta': {
            const delta = (event as any).delta;
            if (delta?.stop_reason) {
              yield { type: 'done', data: delta.stop_reason };
            }
            break;
          }
        }
      }

      // Ensure we always emit done
      yield { type: 'done', data: 'end_turn' };
    } catch (err: unknown) {
      if (err instanceof Error) {
        // Don't treat abort as a real error
        if (err.name === 'AbortError' || signal?.aborted) {
          yield { type: 'error', data: 'Request aborted' };
          return;
        }

        // Rate limit handling — surface retry-after info
        if ('status' in err && (err as any).status === 429) {
          const retryAfter = (err as any).headers?.['retry-after'] ?? 'unknown';
          yield {
            type: 'error',
            data: `Rate limited. Retry after: ${retryAfter}s. ${err.message}`,
          };
          return;
        }

        // Overloaded
        if ('status' in err && (err as any).status === 529) {
          yield {
            type: 'error',
            data: `API overloaded. ${err.message}`,
          };
          return;
        }

        // Authentication
        if ('status' in err && (err as any).status === 401) {
          yield {
            type: 'error',
            data: `Authentication failed — check ANTHROPIC_API_KEY. ${err.message}`,
          };
          return;
        }

        yield { type: 'error', data: err.message };
      } else {
        yield { type: 'error', data: String(err) };
      }
    }
  }

  // ── Non-Streaming Query ─────────────────────────────────────

  /**
   * Convenience method: collect the full text response from a streaming query.
   * Throws on error. Discards thinking and tool-use chunks.
   */
  async query(options: QueryOptions): Promise<string> {
    const chunks: string[] = [];
    const abortController = new AbortController();

    for await (const chunk of this.stream({
      ...options,
      signal: abortController.signal,
    })) {
      switch (chunk.type) {
        case 'text':
          chunks.push(chunk.data);
          break;
        case 'error':
          throw new Error(chunk.data);
        case 'done':
          break;
      }
    }

    return chunks.join('');
  }

  // ── Vision Query ────────────────────────────────────────────

  /**
   * Send one or more images alongside a text prompt.
   * Uses Claude's native multimodal message format with base64 image blocks.
   * Returns the full text response.
   */
  async analyzeImage(options: VisionOptions): Promise<string> {
    const {
      model,
      systemPrompt,
      images,
      prompt,
      maxTokens = DEFAULT_MAX_TOKENS,
      temperature,
    } = options;

    // Build content array: images first, then text prompt
    const content: ContentBlockParam[] = [];

    for (const img of images) {
      content.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: img.mediaType,
          data: img.base64,
        },
      });
    }

    content.push({
      type: 'text',
      text: prompt,
    });

    const params: Anthropic.MessageCreateParams = {
      model,
      max_tokens: maxTokens,
      system: systemPrompt,
      messages: [
        {
          role: 'user',
          content,
        },
      ],
    };

    if (temperature !== undefined) {
      params.temperature = temperature;
    }

    try {
      const response = await this.client.messages.create(params);

      // Extract text from response content blocks
      const textBlocks = response.content.filter(
        (block): block is TextBlock => block.type === 'text',
      );

      return textBlocks.map((b) => b.text).join('');
    } catch (err: unknown) {
      if (err instanceof Error) {
        throw new Error(`Vision query failed: ${err.message}`);
      }
      throw new Error(`Vision query failed: ${String(err)}`);
    }
  }

  // ── Multi-Turn with Tool Use ────────────────────────────────

  /**
   * Execute a multi-turn conversation that handles tool use automatically.
   * Calls the toolExecutor callback when Claude requests a tool, feeds the
   * result back, and continues until Claude produces a final text response
   * or maxTurns is reached.
   *
   * Returns the final text response.
   */
  async queryWithTools(options: {
    model: string;
    systemPrompt: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    tools: Tool[];
    toolExecutor: (toolName: string, toolInput: unknown) => Promise<string>;
    maxTokens?: number;
    maxTurns?: number;
    temperature?: number;
  }): Promise<string> {
    const {
      model,
      systemPrompt,
      tools,
      toolExecutor,
      maxTokens = DEFAULT_MAX_TOKENS,
      maxTurns = 10,
      temperature,
    } = options;

    // Build conversation messages — start with user-provided history
    let apiMessages: MessageParam[] = options.messages.map((msg) => ({
      role: msg.role,
      content: msg.content,
    }));

    for (let turn = 0; turn < maxTurns; turn++) {
      const params: Anthropic.MessageCreateParams = {
        model,
        max_tokens: maxTokens,
        system: systemPrompt,
        messages: apiMessages,
        tools,
      };

      if (temperature !== undefined) {
        params.temperature = temperature;
      }

      const response = await this.client.messages.create(params);

      // Check if response contains tool use
      const toolUseBlocks = response.content.filter(
        (block): block is ToolUseBlock => block.type === 'tool_use',
      );

      if (toolUseBlocks.length === 0 || response.stop_reason === 'end_turn') {
        // No tool use — extract final text response
        const textBlocks = response.content.filter(
          (block): block is TextBlock => block.type === 'text',
        );
        return textBlocks.map((b) => b.text).join('');
      }

      // Tool use requested — execute each tool and build result messages
      // First, add the assistant's response (with tool_use blocks) to conversation
      apiMessages.push({
        role: 'assistant',
        content: response.content,
      });

      // Execute tools and collect results
      const toolResults: ContentBlockParam[] = [];
      for (const toolBlock of toolUseBlocks) {
        let result: string;
        try {
          result = await toolExecutor(toolBlock.name, toolBlock.input);
        } catch (err) {
          result = `Tool execution error: ${err instanceof Error ? err.message : String(err)}`;
        }

        toolResults.push({
          type: 'tool_result',
          tool_use_id: toolBlock.id,
          content: result,
        } as any);
      }

      // Add tool results as user message
      apiMessages.push({
        role: 'user',
        content: toolResults,
      });
    }

    throw new Error(`Tool use loop exceeded ${maxTurns} turns without a final response`);
  }

  // ── Utilities ───────────────────────────────────────────────

  /** Update the API key at runtime (e.g. after settings change). */
  updateApiKey(apiKey: string): void {
    this.client = new Anthropic({ apiKey });
  }

  /** Quick connectivity check — sends a minimal request. */
  async checkConnection(): Promise<boolean> {
    try {
      await this.client.messages.create({
        model: 'claude-sonnet-4-20250514',
        max_tokens: 10,
        messages: [{ role: 'user', content: 'ping' }],
      });
      return true;
    } catch {
      return false;
    }
  }
}
