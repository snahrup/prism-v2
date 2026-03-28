/**
 * Screenshot & OCR Service — Interfaces and mock implementations for screen capture.
 *
 * The Vision Agent uses these interfaces to capture screenshots and extract text.
 * In production, the Electron main process replaces MockScreenshotService with a
 * real implementation backed by desktopCapturer (wired in Group 7).
 *
 * Exports:
 *   - ScreenshotResult: data shape for a captured screenshot
 *   - ScreenshotService: interface for screen capture
 *   - MockScreenshotService: placeholder implementation for testing
 *   - OCRService: interface for text extraction from images
 *   - MockOCRService: placeholder implementation for testing
 */

// ---------------------------------------------------------------------------
// Screenshot types & service
// ---------------------------------------------------------------------------

export interface ScreenshotResult {
  /** Index of the monitor that was captured (0-based). */
  monitorIndex: number;
  /** Width of the captured image in pixels. */
  width: number;
  /** Height of the captured image in pixels. */
  height: number;
  /** Base64 data URL of the screenshot (e.g. "data:image/png;base64,..."). */
  dataUrl: string;
  /** Unix timestamp (ms) when the capture occurred. */
  timestamp: number;
}

export interface MonitorInfo {
  /** 0-based monitor index. */
  index: number;
  /** Width in pixels. */
  width: number;
  /** Height in pixels. */
  height: number;
  /** Display name (e.g. "Primary", "Dell U2723QE"). */
  name: string;
}

export interface ScreenshotService {
  /** Capture all connected screens and return an array of results. */
  captureAll(): Promise<ScreenshotResult[]>;
  /** Capture a specific screen by monitor index. */
  capture(monitorIndex: number): Promise<ScreenshotResult>;
  /** List available monitors with their dimensions and names. */
  getMonitors(): Promise<MonitorInfo[]>;
}

// ---------------------------------------------------------------------------
// Mock screenshot service (replaced by Electron desktopCapturer in prod)
// ---------------------------------------------------------------------------

/**
 * Placeholder implementation for environments without Electron.
 * Returns empty data URLs so callers can exercise the API shape
 * without depending on native screen capture.
 */
export class MockScreenshotService implements ScreenshotService {
  async captureAll(): Promise<ScreenshotResult[]> {
    return [
      {
        monitorIndex: 0,
        width: 1920,
        height: 1080,
        dataUrl: '',
        timestamp: Date.now(),
      },
    ];
  }

  async capture(monitorIndex: number): Promise<ScreenshotResult> {
    return {
      monitorIndex,
      width: 1920,
      height: 1080,
      dataUrl: '',
      timestamp: Date.now(),
    };
  }

  async getMonitors(): Promise<MonitorInfo[]> {
    return [
      { index: 0, width: 1920, height: 1080, name: 'Primary' },
    ];
  }
}

// ---------------------------------------------------------------------------
// OCR types & service
// ---------------------------------------------------------------------------

export interface OCRService {
  /**
   * Extract text from an image.
   * @param imageDataUrl - Base64 data URL of the image (png or jpeg).
   * @returns Extracted text content.
   */
  extractText(imageDataUrl: string): Promise<string>;
}

// ---------------------------------------------------------------------------
// Mock OCR service (replaced by Claude vision or Tesseract in prod)
// ---------------------------------------------------------------------------

/**
 * Placeholder OCR implementation.
 * In production this will be backed by Claude's vision API (passing the
 * screenshot as an image content block) or a local OCR engine.
 */
export class MockOCRService implements OCRService {
  async extractText(_imageDataUrl: string): Promise<string> {
    return '[OCR not available — connect Electron desktopCapturer]';
  }
}

// ---------------------------------------------------------------------------
// Claude Vision OCR — Uses Claude's multimodal API for real OCR
// ---------------------------------------------------------------------------

/** Minimal interface matching ClaudeVisionClient.analyzeImage() to avoid circular imports. */
interface VisionAnalyzer {
  analyzeImage(options: {
    model: string;
    systemPrompt: string;
    images: Array<{ base64: string; mediaType: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' }>;
    prompt: string;
    maxTokens?: number;
    temperature?: number;
  }): Promise<string>;
}

/**
 * Production OCR service backed by Claude's vision API.
 * Passes screenshots as base64 image blocks and asks for text extraction.
 * Far more accurate than Tesseract for UI/screen content since it understands
 * layout, context, and can read any font/language.
 */
export class ClaudeVisionOCR implements OCRService {
  private client: VisionAnalyzer;

  constructor(visionClient: VisionAnalyzer) {
    this.client = visionClient;
  }

  async extractText(imageDataUrl: string): Promise<string> {
    if (!this.client || !imageDataUrl || imageDataUrl.length < 100) {
      return '';
    }

    try {
      // Strip data URL prefix to get raw base64 (handles optional params like ;charset=utf-8)
      const base64Match = imageDataUrl.match(/^data:image\/(png|jpe?g|gif|webp)(?:;[^;]*)*;base64,(.+)$/s);
      if (!base64Match) {
        return '';
      }

      const rawType = base64Match[1] === 'jpg' ? 'jpeg' : base64Match[1];
      const mediaType = `image/${rawType}` as 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';
      const base64Data = base64Match[2].trim();

      const result = await this.client.analyzeImage({
        model: 'gpt-4o-mini',
        systemPrompt: 'You are an OCR engine. Extract ALL visible text from this screenshot. Return ONLY the raw text content, preserving layout structure with newlines. Do not add commentary, headers, or formatting — just the text as it appears on screen.',
        images: [{ base64: base64Data, mediaType }],
        prompt: 'Extract all visible text from this screenshot.',
        maxTokens: 4096,
        temperature: 0,
      });

      return result || '';
    } catch (err) {
      console.warn('[ClaudeVisionOCR] OCR extraction failed:', err instanceof Error ? err.message : err);
      return '';
    }
  }
}
