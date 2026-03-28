/**
 * Deepgram STT Client — WebSocket-based real-time speech-to-text for Prism v2.
 *
 * Opens a persistent WebSocket to Deepgram's streaming API (`wss://api.deepgram.com/v1/listen`),
 * accepts PCM audio buffers, and emits transcript events with speaker diarization.
 *
 * Features:
 *   - Automatic reconnection with exponential backoff (up to 5 attempts)
 *   - Connection timeout detection (10s)
 *   - Keepalive ping every 10s to prevent idle disconnects
 *   - Graceful CloseStream protocol (sends CloseStream, waits 500ms, then hard close)
 *   - Speaker identification via majority-vote word-level diarization
 *
 * Events emitted:
 *   - 'transcript'  → TranscriptEvent (text, speaker, isFinal, confidence, timestamp)
 *   - 'connected'   → void
 *   - 'disconnected' → { code: number; reason: string }
 *   - 'error'       → Error
 *   - 'reconnecting' → { attempt: number; maxAttempts: number }
 *
 * Usage:
 *   const client = new DeepgramClient({ apiKey: 'dg-xxx' });
 *   client.on('transcript', (t) => console.log(t.speaker, t.text));
 *   await client.connect();
 *   client.send(pcmBuffer);
 *   client.disconnect();
 */

import { EventEmitter } from 'events';
import WebSocket from 'ws';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface DeepgramConfig {
  apiKey: string;
  model?: string;           // default: 'nova-3'
  language?: string;         // default: 'en'
  sampleRate?: number;       // default: 16000
  channels?: number;         // default: 1
  encoding?: string;         // default: 'linear16'
  interimResults?: boolean;  // default: true
  smartFormat?: boolean;     // default: true
  diarize?: boolean;         // default: true
  utteranceEndMs?: number;   // default: 1000
  diarizeVersion?: string;   // default: 'latest'
}

export interface TranscriptEvent {
  /** Unique ID for this transcript segment. */
  id: string;
  /** The transcribed text. */
  text: string;
  /** Speaker label (e.g. "Speaker 1", "Speaker 2") derived from diarization. */
  speaker: string;
  /** Whether this is a final (non-interim) transcript. */
  isFinal: boolean;
  /** Deepgram's confidence score (0–1). */
  confidence: number;
  /** Unix timestamp (ms) when this event was received. */
  timestamp: number;
  /** Individual words with per-word confidence and timing (when available). */
  words?: Array<{
    word: string;
    start: number;
    end: number;
    confidence: number;
    speaker?: number;
  }>;
}

export interface DeepgramEvents {
  transcript: (event: TranscriptEvent) => void;
  connected: () => void;
  disconnected: (info: { code: number; reason: string }) => void;
  error: (error: Error) => void;
  reconnecting: (info: { attempt: number; maxAttempts: number }) => void;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const DEEPGRAM_WS_URL = 'wss://api.deepgram.com/v1/listen';
const CONNECTION_TIMEOUT_MS = 10_000;
const KEEPALIVE_INTERVAL_MS = 10_000;
const CLOSE_STREAM_GRACE_MS = 500;
const RECONNECT_BASE_DELAY_MS = 1_000;
const MAX_RECONNECT_DELAY_MS = 30_000;

// ---------------------------------------------------------------------------
// DeepgramClient
// ---------------------------------------------------------------------------

export class DeepgramClient extends EventEmitter {
  private ws: WebSocket | null = null;
  private config: Required<DeepgramConfig>;
  private keepAliveInterval: ReturnType<typeof setInterval> | null = null;
  private connectionTimeout: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts: number = 0;
  private maxReconnectAttempts: number = 5;
  private intentionalDisconnect: boolean = false;
  private _isConnecting: boolean = false;

  // Unique ID counter for transcript events
  private _idCounter: number = 0;

  constructor(config: DeepgramConfig) {
    super();

    // Merge defaults
    this.config = {
      apiKey: config.apiKey,
      model: config.model ?? 'nova-3',
      language: config.language ?? 'en',
      sampleRate: config.sampleRate ?? 16000,
      channels: config.channels ?? 1,
      encoding: config.encoding ?? 'linear16',
      interimResults: config.interimResults ?? true,
      smartFormat: config.smartFormat ?? true,
      diarize: config.diarize ?? true,
      utteranceEndMs: config.utteranceEndMs ?? 1000,
      diarizeVersion: config.diarizeVersion ?? 'latest',
    };
  }

  // ── Connect ─────────────────────────────────────────────────

  /**
   * Open a WebSocket connection to Deepgram's streaming STT API.
   * Resolves when the connection is established, rejects on timeout or error.
   */
  async connect(): Promise<void> {
    // Guard: already connected or connecting
    if (this.ws?.readyState === WebSocket.OPEN) {
      return;
    }
    if (this._isConnecting) {
      return;
    }

    this._isConnecting = true;
    this.intentionalDisconnect = false;

    // Build URL with query parameters
    const params = new URLSearchParams({
      model: this.config.model,
      language: this.config.language,
      punctuate: 'true',
      diarize: String(this.config.diarize),
      smart_format: String(this.config.smartFormat),
      interim_results: String(this.config.interimResults),
      encoding: this.config.encoding,
      sample_rate: String(this.config.sampleRate),
      channels: String(this.config.channels),
      utterance_end_ms: String(this.config.utteranceEndMs),
      diarize_version: this.config.diarizeVersion,
    });

    const url = `${DEEPGRAM_WS_URL}?${params}`;

    return new Promise<void>((resolve, reject) => {
      try {
        this.ws = new WebSocket(url, {
          headers: { Authorization: `Token ${this.config.apiKey}` },
        });

        // Connection timeout
        this.connectionTimeout = setTimeout(() => {
          if (this.ws?.readyState === WebSocket.CONNECTING) {
            const err = new Error(
              'Connection timeout after 10s — check Deepgram API key, network, or firewall',
            );
            this._cleanup();
            this._isConnecting = false;
            this.emit('error', err);
            reject(err);
          }
        }, CONNECTION_TIMEOUT_MS);

        // ── open ─────────────────────────────────────
        this.ws.on('open', () => {
          this._clearConnectionTimeout();
          this._isConnecting = false;
          this.reconnectAttempts = 0;

          // Start keepalive pings
          this._startKeepAlive();

          this.emit('connected');
          resolve();
        });

        // ── message ──────────────────────────────────
        this.ws.on('message', (data: WebSocket.Data) => {
          this._handleMessage(data);
        });

        // ── error ────────────────────────────────────
        this.ws.on('error', (err: Error) => {
          this._clearConnectionTimeout();
          this._isConnecting = false;
          this.emit('error', err);

          // If we haven't connected yet, reject the promise
          if (this.ws?.readyState === WebSocket.CONNECTING) {
            reject(err);
          }
        });

        // ── close ────────────────────────────────────
        this.ws.on('close', (code: number, reason: Buffer) => {
          const reasonStr = reason?.toString() || 'none';
          this._cleanup();
          this._isConnecting = false;

          this.emit('disconnected', { code, reason: reasonStr });

          // Auto-reconnect if not intentional
          if (!this.intentionalDisconnect) {
            this._attemptReconnect();
          }
        });
      } catch (err) {
        this._isConnecting = false;
        const error =
          err instanceof Error
            ? err
            : new Error(`Failed to create WebSocket: ${String(err)}`);
        this.emit('error', error);
        reject(error);
      }
    });
  }

  // ── Send Audio ──────────────────────────────────────────────

  /**
   * Send an audio buffer (PCM) to Deepgram for transcription.
   * Silently drops data if the connection is not open.
   */
  send(audioData: Buffer): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(audioData);
    }
  }

  // ── Disconnect ──────────────────────────────────────────────

  /**
   * Gracefully disconnect from Deepgram.
   * Sends a CloseStream message first, waits 500ms for Deepgram to flush
   * any pending transcripts, then hard-closes the socket.
   */
  disconnect(): void {
    this.intentionalDisconnect = true;
    this.reconnectAttempts = 0;

    if (!this.ws) {
      return;
    }

    const ws = this.ws;
    this.ws = null; // Prevent further sends immediately

    if (ws.readyState === WebSocket.OPEN) {
      // Send CloseStream per Deepgram protocol
      try {
        ws.send(JSON.stringify({ type: 'CloseStream' }));
      } catch {
        // Ignore send errors during shutdown
      }

      // Grace period for Deepgram to send final transcripts
      setTimeout(() => {
        try {
          ws.close();
        } catch {
          // Already closed
        }
      }, CLOSE_STREAM_GRACE_MS);
    } else {
      try {
        ws.close();
      } catch {
        // Already closed
      }
    }

    this._cleanup();
  }

  // ── Status ──────────────────────────────────────────────────

  /** Whether the WebSocket connection is currently open. */
  get isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  /** Whether a connection attempt is in progress. */
  get isConnecting(): boolean {
    return this._isConnecting || this.ws?.readyState === WebSocket.CONNECTING;
  }

  /** Current reconnection attempt count. */
  get currentReconnectAttempt(): number {
    return this.reconnectAttempts;
  }

  // ── Update Config ───────────────────────────────────────────

  /**
   * Update the API key at runtime.
   * You must disconnect and reconnect for this to take effect.
   */
  updateApiKey(apiKey: string): void {
    this.config.apiKey = apiKey;
  }

  /**
   * Update Deepgram config parameters.
   * You must disconnect and reconnect for changes to take effect.
   */
  updateConfig(patch: Partial<Omit<DeepgramConfig, 'apiKey'>>): void {
    Object.assign(this.config, patch);
  }

  // ── Private: Message Handling ───────────────────────────────

  private _handleMessage(data: WebSocket.Data): void {
    try {
      const result = JSON.parse(data.toString());

      // Deepgram sends different message types
      if (result.type === 'Results') {
        this._handleTranscriptResult(result);
      } else if (result.type === 'Metadata') {
        // Connection metadata — could log model info, request_id, etc.
        // Intentionally ignored for now
      } else if (result.type === 'UtteranceEnd') {
        // End of utterance marker — could be used for turn-taking logic
        // Intentionally ignored for now
      } else if (result.type === 'SpeechStarted') {
        // Speech activity detection
        // Intentionally ignored for now
      }
    } catch (err) {
      this.emit(
        'error',
        new Error(`Failed to parse Deepgram message: ${err instanceof Error ? err.message : String(err)}`),
      );
    }
  }

  private _handleTranscriptResult(result: any): void {
    const alt = result.channel?.alternatives?.[0];
    if (!alt?.transcript) {
      return; // Empty transcript — skip
    }

    // Determine speaker via majority vote across all words
    // Speaker 0 (displayed as "Speaker 1") is the mic owner — mapped to "Steve"
    let speaker = 'Unknown';
    if (alt.words?.length) {
      const votes: Record<number, number> = {};
      for (const word of alt.words) {
        if (word.speaker != null) {
          votes[word.speaker] = (votes[word.speaker] || 0) + 1;
        }
      }
      const entries = Object.entries(votes);
      if (entries.length > 0) {
        const winnerId = Number(
          entries.sort((a, b) => (b[1] as number) - (a[1] as number))[0][0],
        );
        // Speaker 0 = mic owner = Steve. Others get numbered labels.
        speaker = winnerId === 0 ? 'Steve' : `Speaker ${winnerId + 1}`;
      }
    }

    const event: TranscriptEvent = {
      id: `t-${Date.now()}-${(++this._idCounter).toString(36)}`,
      text: alt.transcript,
      speaker,
      isFinal: result.is_final ?? false,
      confidence: alt.confidence ?? 0,
      timestamp: Date.now(),
      words: alt.words?.map((w: any) => ({
        word: w.word ?? w.punctuated_word ?? '',
        start: w.start ?? 0,
        end: w.end ?? 0,
        confidence: w.confidence ?? 0,
        speaker: w.speaker,
      })),
    };

    this.emit('transcript', event);
  }

  // ── Private: Reconnection ───────────────────────────────────

  private _attemptReconnect(): void {
    if (this.intentionalDisconnect) {
      return;
    }

    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      this.emit(
        'error',
        new Error(
          `Failed to reconnect after ${this.maxReconnectAttempts} attempts — giving up`,
        ),
      );
      return;
    }

    this.reconnectAttempts++;

    // Exponential backoff with jitter
    const baseDelay = RECONNECT_BASE_DELAY_MS * Math.pow(2, this.reconnectAttempts - 1);
    const jitter = Math.random() * 1000;
    const delay = Math.min(baseDelay + jitter, MAX_RECONNECT_DELAY_MS);

    this.emit('reconnecting', {
      attempt: this.reconnectAttempts,
      maxAttempts: this.maxReconnectAttempts,
    });

    setTimeout(async () => {
      if (this.intentionalDisconnect) {
        return;
      }

      try {
        await this.connect();
      } catch {
        // connect() already emits error — reconnect will be triggered by close handler
      }
    }, delay);
  }

  // ── Private: Keepalive ──────────────────────────────────────

  private _startKeepAlive(): void {
    this._stopKeepAlive();

    this.keepAliveInterval = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        try {
          // Deepgram expects a KeepAlive message to prevent timeout
          this.ws.send(JSON.stringify({ type: 'KeepAlive' }));
        } catch {
          // Socket may have died between check and send
        }
      }
    }, KEEPALIVE_INTERVAL_MS);
  }

  private _stopKeepAlive(): void {
    if (this.keepAliveInterval) {
      clearInterval(this.keepAliveInterval);
      this.keepAliveInterval = null;
    }
  }

  // ── Private: Cleanup ────────────────────────────────────────

  private _clearConnectionTimeout(): void {
    if (this.connectionTimeout) {
      clearTimeout(this.connectionTimeout);
      this.connectionTimeout = null;
    }
  }

  private _cleanup(): void {
    this._clearConnectionTimeout();
    this._stopKeepAlive();
  }
}
