// ── VisionAgent — Primary context layer via screen capture and analysis ──────
//
// Elevated to a PRIMARY context source in v2. Captures all screens on a
// configurable interval, runs OCR, detects context transitions, classifies
// screen content, and updates the screen_context memory block.
//
// Architecture:
//   ScreenshotService (interface) → multi-monitor capture
//   OCRService (interface) → text extraction
//   Vision model (Claude Haiku) → semantic analysis on significant changes
//   MemoryBlock (screen_context) → structured output for other agents
//   ObservationLog → full audit trail with vision-capture type
//   SQLite (vision_captures) → persistent capture metadata

import type { AgentId, VisionCapture, VisionMonitorCapture, VisionAnalysis } from '../../shared/agent-types';
import { BaseAgent, type BaseAgentDeps, type QueryOptions } from './base-agent';
import type { ContextSection } from './context-budget';
import { estimateTokens } from './context-budget';
import { getCoreDb } from '../storage/db';
import type Database from 'better-sqlite3';
import type { ClaudeVisionClient } from '../integrations/claude';

// ── Service Interfaces ───────────────────────────────────────────

export interface ScreenshotService {
  captureAll(): Promise<Array<{
    monitorIndex: number;
    width: number;
    height: number;
    dataUrl: string;
    timestamp: number;
  }>>;
}

export interface OCRService {
  extractText(imageDataUrl: string): Promise<string>;
}

// ── Default mock implementations ─────────────────────────────────

class MockScreenshotService implements ScreenshotService {
  async captureAll(): Promise<Array<{
    monitorIndex: number;
    width: number;
    height: number;
    dataUrl: string;
    timestamp: number;
  }>> {
    return [];
  }
}

class MockOCRService implements OCRService {
  async extractText(_imageDataUrl: string): Promise<string> {
    return '';
  }
}

// ── System Prompt ────────────────────────────────────────────────

const VISION_SYSTEM_PROMPT = `You are the Vision Agent inside Prism — Steve's ambient AI companion. You analyze screenshots to understand what Steve is looking at and doing.

## Your Job

Analyze screen captures and provide STRUCTURED, CONCISE observations. Focus on:

1. **WHAT is on screen** — application names, window titles, document types, visible content categories
2. **WHO is involved** — names visible in emails, chat windows, calendar events, Jira tickets
3. **WHAT has changed** — transitions between apps, new windows, progress on tasks

## Output Format

Respond with ONLY valid JSON:

{
  "applications": ["App Name 1", "App Name 2"],
  "contextSummary": "One-sentence description of what Steve is doing right now",
  "detectedEntities": ["Person Name", "PROJECT-123", "Meeting Title"],
  "changeFromPrevious": "What changed since last capture (or 'Initial capture')",
  "confidence": 0.85
}

## Rules

- Be CONCISE. Context summary must be under 100 characters.
- List only VISIBLE applications, not guesses.
- Entities include: people names, Jira ticket keys, project names, email subjects, meeting titles.
- Confidence: 0.9+ for clear screens, 0.5-0.8 for partially visible, <0.5 for unclear/blurry.
- When comparing to previous context, note only MEANINGFUL changes (app switches, new content). Ignore minor UI updates.`;

// ── VisionAgent ──────────────────────────────────────────────────

export class VisionAgent extends BaseAgent {
  readonly agentId: AgentId = 'vision';
  readonly agentLabel = 'Vision Agent';
  readonly model = 'claude-sonnet-4-6';
  readonly maxTurns = 1;
  readonly persistSession = false;

  // Configurable properties
  captureIntervalMs: number;
  significanceThreshold: number;

  // State
  previousCapture: VisionCapture | null = null;
  private intervalHandle: ReturnType<typeof setInterval> | null = null;
  private _isCapturing = false;
  private captureCount = 0;

  /** Whether a capture is actively in progress right now */
  get isCapturing(): boolean {
    return this._isCapturing;
  }

  /** Whether the periodic capture loop is running */
  get isRunning(): boolean {
    return this.intervalHandle !== null;
  }

  // Services (injectable — mocked by default)
  private screenshotService: ScreenshotService;
  private ocrService: OCRService;
  private visionClient: ClaudeVisionClient | null = null;

  // DB access for vision_captures
  private db: Database.Database;
  private stmtInsertCapture: Database.Statement;

  constructor(
    deps: BaseAgentDeps,
    options?: {
      screenshotService?: ScreenshotService;
      ocrService?: OCRService;
      visionClient?: ClaudeVisionClient;
      captureIntervalMs?: number;
      significanceThreshold?: number;
    },
  ) {
    super(deps);

    this.screenshotService = options?.screenshotService ?? new MockScreenshotService();
    this.ocrService = options?.ocrService ?? new MockOCRService();
    this.visionClient = options?.visionClient ?? null;
    this.captureIntervalMs = options?.captureIntervalMs ?? 30_000;
    this.significanceThreshold = options?.significanceThreshold ?? 0.3;

    this.db = getCoreDb();
    this.stmtInsertCapture = this.db.prepare(`
      INSERT INTO vision_captures (id, timestamp, monitor_count, active_window, ocr_text, analysis_summary, detected_entities, change_from_previous, confidence)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    this.observe(
      'Vision Agent initialized',
      JSON.stringify({
        captureIntervalMs: this.captureIntervalMs,
        significanceThreshold: this.significanceThreshold,
        hasRealScreenshotService: !!options?.screenshotService,
        hasRealOCRService: !!options?.ocrService,
      }),
    );
  }

  // ── System Prompt ──────────────────────────────────────────────

  buildSystemPrompt(): string {
    return VISION_SYSTEM_PROMPT;
  }

  // ── Context Sections ───────────────────────────────────────────

  protected buildContextSections(): ContextSection[] {
    const sections: ContextSection[] = [];

    // Include previous capture context for change detection
    if (this.previousCapture?.analysis) {
      const prevContext = JSON.stringify(this.previousCapture.analysis);
      sections.push({
        label: 'previous_capture',
        content: `## PREVIOUS CAPTURE\n${prevContext}`,
        tokens: estimateTokens(prevContext) + 10,
        priority: 1,
      });
    }

    // Include current screen_context block for continuity
    const currentBlock = this.readBlock('screen_context');
    if (currentBlock) {
      sections.push({
        label: 'current_screen_context',
        content: `## CURRENT SCREEN CONTEXT\n${currentBlock}`,
        tokens: estimateTokens(currentBlock) + 10,
        priority: 2,
      });
    }

    return sections;
  }

  // ── Lifecycle ──────────────────────────────────────────────────

  /**
   * Start periodic screen capture and analysis.
   */
  start(): void {
    if (this.intervalHandle) {
      this.observe('Start skipped — already running', '{}');
      return;
    }

    this.observe(`Starting periodic capture every ${this.captureIntervalMs / 1000}s`, '{}');

    // First capture immediately
    this.captureAndAnalyze().catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      this.observe(`Initial capture failed: ${msg}`, JSON.stringify({ error: msg }));
    });

    this.intervalHandle = setInterval(() => {
      this.captureAndAnalyze().catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        this.observe(`Periodic capture failed: ${msg}`, JSON.stringify({ error: msg }));
      });
    }, this.captureIntervalMs);
  }

  /**
   * Stop periodic capture.
   */
  stop(): void {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
    this.observe('Vision Agent stopped', JSON.stringify({ totalCaptures: this.captureCount }));
  }

  // ── Core Capture & Analysis Pipeline ──────────────────────────

  /**
   * Capture screenshots from all monitors, run OCR, detect changes,
   * and optionally run vision model analysis.
   *
   * Pipeline:
   * 1. Capture all monitors via ScreenshotService
   * 2. Run OCR on each screenshot
   * 3. Compare with previous capture (text diff significance)
   * 4. If significant change or first capture → run vision model
   * 5. Update screen_context memory block
   * 6. Persist to vision_captures table
   * 7. Log to observation log
   */
  async captureAndAnalyze(): Promise<VisionCapture> {
    if (this._isCapturing) {
      this.observe('Capture skipped — already in progress', '{}');
      return this.previousCapture ?? this._emptyCapture();
    }

    this._isCapturing = true;
    const captureStart = Date.now();
    const captureId = `vc-${captureStart.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    try {
      // Step 1: Capture all monitors
      const screenshots = await this.screenshotService.captureAll();

      if (screenshots.length === 0) {
        this.observe('No screenshots captured (no monitors or service unavailable)', '{}');
        return this.previousCapture ?? this._emptyCapture();
      }

      // Step 2: Run OCR on each screenshot
      const monitors: VisionMonitorCapture[] = [];
      let combinedOcrText = '';

      for (const shot of screenshots) {
        const ocrText = await this.ocrService.extractText(shot.dataUrl);
        combinedOcrText += ocrText + '\n';

        monitors.push({
          monitorIndex: shot.monitorIndex,
          width: shot.width,
          height: shot.height,
          screenshotPath: '', // No disk persistence in vision agent — ScreenshotService handles that
          thumbnailDataUrl: shot.dataUrl, // Retain for API thumbnail rendering
          ocrText,
          activeWindow: this._extractActiveWindow(ocrText),
        });
      }

      combinedOcrText = combinedOcrText.trim();

      // Step 3: Detect significance of change
      const isFirstCapture = this.previousCapture === null;
      const changeRatio = isFirstCapture ? 1.0 : this._computeChangeRatio(
        this._getPreviousOcrText(),
        combinedOcrText,
      );

      const isSignificantChange = changeRatio >= this.significanceThreshold;
      const shouldRunFullAnalysis = isFirstCapture || isSignificantChange || this._isPeriodicFullAnalysis();

      this.observe(
        `Capture ${captureId}: ${monitors.length} monitors, change=${changeRatio.toFixed(2)}, fullAnalysis=${shouldRunFullAnalysis}`,
        JSON.stringify({
          captureId,
          monitorCount: monitors.length,
          ocrLength: combinedOcrText.length,
          changeRatio,
          isFirstCapture,
          isSignificantChange,
          shouldRunFullAnalysis,
        }),
      );

      // Step 4: Run vision model analysis if needed
      let analysis: VisionAnalysis | undefined;

      // Collect raw data URLs for direct image analysis
      const screenshotDataUrls = screenshots.map(s => s.dataUrl);
      const hasRealImages = screenshotDataUrls.some(url => url && url.length > 100);

      if (shouldRunFullAnalysis && (hasRealImages || combinedOcrText.length > 20)) {
        analysis = await this._runVisionAnalysis(combinedOcrText, monitors, screenshotDataUrls);
      } else if (this.previousCapture?.analysis) {
        // Carry forward previous analysis with minor update
        analysis = {
          ...this.previousCapture.analysis,
          changeFromPrevious: isSignificantChange
            ? `Screen content changed (${(changeRatio * 100).toFixed(0)}% delta)`
            : 'No significant change',
        };
      }

      // Build capture result
      const capture: VisionCapture = {
        id: captureId,
        timestamp: captureStart,
        monitors,
        analysis,
      };

      // Step 5: Update screen_context memory block
      this._updateScreenContextBlock(capture);

      // Step 6: Persist to SQLite
      this._persistCapture(capture, combinedOcrText);

      // Step 7: Log to observation log (using dedicated vision-capture type)
      this.observationLog.visionCapture(
        analysis?.applications ?? [],
        analysis?.contextSummary ?? `${monitors.length} monitors captured, ${combinedOcrText.length} chars OCR`,
      );

      // Step 8: Post report to bus
      this._postVisionReport(capture);

      // Update state
      this.previousCapture = capture;
      this.captureCount++;

      return capture;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.observe(`Capture failed: ${errMsg}`, JSON.stringify({ error: errMsg, captureId }));
      return this.previousCapture ?? this._emptyCapture();
    } finally {
      this._isCapturing = false;
    }
  }

  // ── Vision Model Analysis ──────────────────────────────────────

  private async _runVisionAnalysis(
    ocrText: string,
    monitors: VisionMonitorCapture[],
    screenshotDataUrls?: string[],
  ): Promise<VisionAnalysis> {
    const previousContext = this.previousCapture?.analysis
      ? `\nPrevious context: ${this.previousCapture.analysis.contextSummary}\nPrevious apps: ${this.previousCapture.analysis.applications.join(', ')}`
      : '\nThis is the first capture — no previous context.';

    // Prefer direct image analysis via ClaudeVisionClient (sends actual screenshots)
    if (this.visionClient && screenshotDataUrls && screenshotDataUrls.length > 0) {
      try {
        const images = screenshotDataUrls
          .filter(url => url && url.length > 100) // skip empty data URLs
          .map(url => {
            // Parse "data:image/png;base64,..." format
            const match = url.match(/^data:(image\/\w+);base64,(.+)/);
            if (!match) return null;
            return {
              base64: match[2],
              mediaType: match[1] as 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp',
            };
          })
          .filter((img): img is NonNullable<typeof img> => img !== null);

        if (images.length > 0) {
          const prompt = `Analyze these ${images.length} screen capture(s).${previousContext}\n\nRespond with ONLY valid JSON matching your system prompt schema.`;

          const raw = await this.visionClient.analyzeImage({
            model: 'claude-haiku-4-5-20251001',
            systemPrompt: VISION_SYSTEM_PROMPT,
            images,
            prompt,
            maxTokens: 1024,
            temperature: 0,
          });

          this.observe('Vision analysis via direct image API', JSON.stringify({ imageCount: images.length }));
          return this._parseVisionAnalysis(raw);
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        this.observe(`Direct vision analysis failed, falling back to text: ${errMsg}`, JSON.stringify({ error: errMsg }));
        // Fall through to text-based analysis
      }
    }

    // Fallback: text-based analysis via Agent SDK
    const monitorSummaries = monitors.map((m) =>
      `Monitor ${m.monitorIndex} (${m.width}x${m.height}): ${m.activeWindow || 'Unknown window'}\nOCR: ${m.ocrText.slice(0, 500)}`,
    ).join('\n\n');

    const prompt = `Analyze these screen captures:\n\n${monitorSummaries}${previousContext}\n\nRespond with ONLY valid JSON matching your system prompt schema.`;

    try {
      const raw = await this.query(prompt);
      return this._parseVisionAnalysis(raw);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.observe(`Vision analysis query failed: ${errMsg}`, JSON.stringify({ error: errMsg }));

      // Fallback: build analysis from OCR data alone (no model needed)
      return this._buildFallbackAnalysis(ocrText, monitors);
    }
  }

  private _parseVisionAnalysis(raw: string): VisionAnalysis {
    try {
      const json = this._extractJson(raw);
      const data = JSON.parse(json);

      return {
        applications: Array.isArray(data.applications) ? data.applications : [],
        contextSummary: typeof data.contextSummary === 'string'
          ? data.contextSummary.slice(0, 200)
          : 'Unknown context',
        detectedEntities: Array.isArray(data.detectedEntities) ? data.detectedEntities : [],
        changeFromPrevious: typeof data.changeFromPrevious === 'string'
          ? data.changeFromPrevious
          : 'Unknown',
        confidence: typeof data.confidence === 'number'
          ? Math.min(1, Math.max(0, data.confidence))
          : 0.5,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.observe(`Vision analysis parse failed: ${errMsg}`, raw.slice(0, 500));

      return {
        applications: [],
        contextSummary: 'Failed to parse vision analysis',
        detectedEntities: [],
        changeFromPrevious: 'Parse error',
        confidence: 0,
      };
    }
  }

  /**
   * Robustly extract a JSON object from a model response that may contain
   * markdown fences, preamble text, or other non-JSON content.
   */
  private _extractJson(raw: string): string {
    const trimmed = raw.trim();

    // 1. Try direct parse (cleanest case)
    if (trimmed.startsWith('{')) {
      // If the text starts with { but has trailing garbage (e.g. doubled from Agent SDK),
      // find the matching closing brace
      const end = this._findMatchingBrace(trimmed);
      if (end !== -1) return trimmed.slice(0, end + 1);
      return trimmed;
    }

    // 2. Extract from markdown fences (```json ... ``` anywhere in the text)
    const fenceMatch = trimmed.match(/```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/);
    if (fenceMatch?.[1]) {
      const inner = fenceMatch[1].trim();
      if (inner.startsWith('{')) return inner;
    }

    // 3. Find first { and extract the JSON object
    const braceStart = trimmed.indexOf('{');
    if (braceStart !== -1) {
      const substring = trimmed.slice(braceStart);
      const end = this._findMatchingBrace(substring);
      if (end !== -1) return substring.slice(0, end + 1);
      return substring;
    }

    // 4. Nothing found — return raw and let JSON.parse throw
    return trimmed;
  }

  /**
   * Find the index of the closing brace that matches the opening brace at position 0.
   * Handles nested objects and strings with escaped quotes.
   */
  private _findMatchingBrace(text: string): number {
    if (text[0] !== '{') return -1;
    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];

      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && inString) {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (inString) continue;

      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) return i;
      }
    }

    return -1; // unbalanced
  }

  private _buildFallbackAnalysis(
    ocrText: string,
    monitors: VisionMonitorCapture[],
  ): VisionAnalysis {
    // Extract app names from active window titles
    const applications = monitors
      .map((m) => m.activeWindow)
      .filter((w) => w && w !== 'Unknown');

    // Simple entity extraction: Jira keys (PROJECT-123 pattern)
    const jiraKeyPattern = /[A-Z]{2,10}-\d+/g;
    const entities = [...new Set(ocrText.match(jiraKeyPattern) ?? [])];

    return {
      applications,
      contextSummary: applications.length > 0
        ? `Active: ${applications.join(', ')}`
        : 'Screen captured (no app detection)',
      detectedEntities: entities.slice(0, 20),
      changeFromPrevious: this.previousCapture
        ? 'Change detected (fallback analysis)'
        : 'Initial capture',
      confidence: 0.3,
    };
  }

  // ── Change Detection ──────────────────────────────────────────

  /**
   * Compute how much the screen content has changed between captures.
   * Uses a simple character-level difference ratio.
   * Returns 0.0 (identical) to 1.0 (completely different).
   */
  private _computeChangeRatio(previousText: string, currentText: string): number {
    if (!previousText && !currentText) return 0;
    if (!previousText || !currentText) return 1;

    // Normalize: lowercase, collapse whitespace
    const prev = previousText.toLowerCase().replace(/\s+/g, ' ').trim();
    const curr = currentText.toLowerCase().replace(/\s+/g, ' ').trim();

    if (prev === curr) return 0;

    // Simple approach: count shared unique words vs total unique words
    const prevWords = new Set(prev.split(' ').filter((w) => w.length > 2));
    const currWords = new Set(curr.split(' ').filter((w) => w.length > 2));

    if (prevWords.size === 0 && currWords.size === 0) return 0;

    let shared = 0;
    for (const word of prevWords) {
      if (currWords.has(word)) shared++;
    }

    const totalUnique = new Set([...prevWords, ...currWords]).size;
    if (totalUnique === 0) return 0;

    // Jaccard distance: 1 - (intersection / union)
    return 1 - (shared / totalUnique);
  }

  private _getPreviousOcrText(): string {
    if (!this.previousCapture) return '';
    return this.previousCapture.monitors
      .map((m) => m.ocrText)
      .join('\n');
  }

  /**
   * Run a full analysis every 10th capture regardless of change detection.
   * Ensures we don't miss gradual context drift.
   */
  private _isPeriodicFullAnalysis(): boolean {
    return this.captureCount > 0 && this.captureCount % 10 === 0;
  }

  // ── Memory Block Update ────────────────────────────────────────

  private _updateScreenContextBlock(capture: VisionCapture): void {
    const analysis = capture.analysis;
    if (!analysis) return;

    const lines: string[] = [];
    lines.push(`[${new Date(capture.timestamp).toISOString()}]`);

    if (analysis.applications.length > 0) {
      lines.push(`Active: ${analysis.applications.join(', ')}`);
    }

    lines.push(`Context: ${analysis.contextSummary}`);

    if (analysis.detectedEntities.length > 0) {
      lines.push(`Entities: ${analysis.detectedEntities.join(', ')}`);
    }

    if (analysis.changeFromPrevious && analysis.changeFromPrevious !== 'Initial capture') {
      lines.push(`Changed: ${analysis.changeFromPrevious}`);
    }

    lines.push(`Confidence: ${(analysis.confidence * 100).toFixed(0)}%`);
    lines.push(`Monitors: ${capture.monitors.length}`);

    const blockValue = lines.join('\n').slice(0, 2000); // respect maxChars

    try {
      this.writeBlock(
        'screen_context',
        blockValue,
        `Vision capture: ${analysis.contextSummary.slice(0, 80)}`,
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.observe(`Failed to update screen_context block: ${errMsg}`, JSON.stringify({ error: errMsg }));
    }
  }

  // ── SQLite Persistence ─────────────────────────────────────────

  private _persistCapture(capture: VisionCapture, ocrText: string): void {
    try {
      const analysis = capture.analysis;
      this.stmtInsertCapture.run(
        capture.id,
        capture.timestamp,
        capture.monitors.length,
        capture.monitors[0]?.activeWindow || null,
        ocrText.slice(0, 10_000), // cap OCR storage
        analysis?.contextSummary || null,
        analysis?.detectedEntities ? JSON.stringify(analysis.detectedEntities) : null,
        analysis?.changeFromPrevious || null,
        analysis?.confidence ?? null,
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.observe(`Failed to persist capture: ${errMsg}`, JSON.stringify({ error: errMsg, captureId: capture.id }));
    }
  }

  // ── Bus Report ─────────────────────────────────────────────────

  private _postVisionReport(capture: VisionCapture): void {
    if (!capture.analysis) return;

    this.postReport({
      type: 'vision',
      agentId: 'vision',
      capture,
      timestamp: Date.now(),
    } as any); // VisionReport has 'type' not 'kind' — matches message-types.ts
  }

  // ── Helpers ────────────────────────────────────────────────────

  /**
   * Try to extract the active/foreground window title from OCR text.
   * Heuristic: first line of OCR output often contains the window title bar.
   */
  private _extractActiveWindow(ocrText: string): string {
    if (!ocrText) return 'Unknown';

    // Grab the first non-empty line as a rough title estimate
    const firstLine = ocrText.split('\n').find((line) => line.trim().length > 3);
    if (firstLine) {
      return firstLine.trim().slice(0, 100);
    }

    return 'Unknown';
  }

  private _emptyCapture(): VisionCapture {
    return {
      id: `vc-empty-${Date.now().toString(36)}`,
      timestamp: Date.now(),
      monitors: [],
    };
  }

  // ── Service Setters (for late binding after construction) ──────

  setScreenshotService(service: ScreenshotService): void {
    this.screenshotService = service;
    this.observe('Screenshot service updated', '{}');
  }

  setOCRService(service: OCRService): void {
    this.ocrService = service;
    this.observe('OCR service updated', '{}');
  }

  setVisionClient(client: ClaudeVisionClient): void {
    this.visionClient = client;
    this.observe('Vision client updated (direct image analysis enabled)', '{}');
  }
}
