/**
 * Vision Client — OpenAI GPT-4o-mini for image analysis.
 *
 * All agent queries go through the Claude Agent SDK (subprocess-based, in base-agent.ts).
 * This client is ONLY for VisionAgent's direct image analysis (base64 → OpenAI Vision API).
 * Using OpenAI for vision keeps the high-frequency (every 30s) vision calls off the
 * Claude MAX subscription and on a cheap, fast model.
 *
 * Requires: `npm install openai`
 */

import OpenAI from 'openai';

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
const DEFAULT_VISION_MODEL = 'gpt-4o-mini';

// ---------------------------------------------------------------------------
// ClaudeVisionClient (now backed by OpenAI)
// ---------------------------------------------------------------------------

/**
 * Vision client backed by OpenAI's GPT-4o-mini for cheap, fast image analysis.
 * Keeps the same interface so VisionAgent and ClaudeVisionOCR work unchanged.
 * The class name is kept as ClaudeVisionClient for backwards compat with
 * existing imports/injection — the "Claude" in the name is legacy.
 */
export class ClaudeVisionClient {
  private client: OpenAI | null = null;

  constructor(options?: { apiKey?: string }) {
    const apiKey = options?.apiKey || process.env.OPENAI_API_KEY || undefined;

    if (apiKey) {
      this.client = new OpenAI({ apiKey });
      console.log('[VisionClient] Initialized with OpenAI API key (GPT-4o-mini).');
    } else {
      console.warn('[VisionClient] No OPENAI_API_KEY — vision image analysis unavailable.');
    }
  }

  // ── Vision Query ────────────────────────────────────────────

  /**
   * Send one or more images alongside a text prompt.
   * Uses OpenAI's vision message format with base64 image_url blocks.
   * Returns the full text response.
   */
  async analyzeImage(options: VisionOptions): Promise<string> {
    const {
      systemPrompt,
      images,
      prompt,
      maxTokens = DEFAULT_MAX_TOKENS,
      temperature,
    } = options;

    // Use GPT-4o-mini regardless of what the caller requests — it's fast and cheap
    const model = DEFAULT_VISION_MODEL;

    // Build content array: images first, then text prompt
    const content: OpenAI.ChatCompletionContentPart[] = [];

    for (const img of images) {
      content.push({
        type: 'image_url',
        image_url: {
          url: `data:${img.mediaType};base64,${img.base64}`,
          detail: 'low', // low detail = cheaper + faster, sufficient for OCR/context
        },
      });
    }

    content.push({
      type: 'text',
      text: prompt,
    });

    if (!this.client) {
      throw new Error('Vision client not initialized — no OPENAI_API_KEY configured.');
    }

    try {
      const response = await this.client.chat.completions.create({
        model,
        max_tokens: maxTokens,
        temperature: temperature ?? 0,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content },
        ],
      });

      return response.choices[0]?.message?.content ?? '';
    } catch (err: unknown) {
      if (err instanceof Error) {
        throw new Error(`Vision query failed: ${err.message}`);
      }
      throw new Error(`Vision query failed: ${String(err)}`);
    }
  }

  /** Update API key at runtime. */
  updateApiKey(apiKey: string): void {
    if (apiKey) {
      this.client = new OpenAI({ apiKey });
    }
  }
}
