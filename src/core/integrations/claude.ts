/**
 * Claude Vision Client — Direct Anthropic SDK for image analysis only.
 *
 * All agent queries go through the Claude Agent SDK (subprocess-based, in base-agent.ts).
 * This client is ONLY for VisionAgent's direct image analysis (base64 → Claude API).
 *
 * Requires: `npm install @anthropic-ai/sdk`
 */

import Anthropic from '@anthropic-ai/sdk';
import type {
  ContentBlockParam,
  TextBlock,
} from '@anthropic-ai/sdk/resources/messages';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// ClaudeVisionClient
// ---------------------------------------------------------------------------

export class ClaudeVisionClient {
  private client: Anthropic | null = null;

  constructor(options?: { authToken?: string }) {
    const authToken = options?.authToken || process.env.CLAUDE_CODE_OAUTH_TOKEN || process.env.ANTHROPIC_AUTH_TOKEN || undefined;

    if (authToken) {
      this.client = new Anthropic({ authToken, apiKey: null });
      console.log('[ClaudeVisionClient] Initialized with OAuth token.');
    } else {
      console.warn('[ClaudeVisionClient] No OAuth token — vision image analysis unavailable.');
    }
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

    if (!this.client) {
      throw new Error('Vision client not initialized — no API key or OAuth token configured.');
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

  /** Update OAuth token at runtime (e.g. after token refresh). */
  updateAuthToken(authToken: string): void {
    if (authToken) {
      this.client = new Anthropic({ authToken, apiKey: null });
    }
  }
}
