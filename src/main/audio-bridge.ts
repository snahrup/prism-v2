/**
 * Audio Bridge — connects renderer audio capture to the core DeepgramClient.
 *
 * Receives PCM audio buffers from the renderer via IPC, forwards them to the
 * DeepgramClient, and relays transcript events back to all windows.
 *
 * This module registers its own IPC handlers and manages the Deepgram connection
 * lifecycle. The core DeepgramClient handles reconnection, keepalive, and
 * protocol details — this bridge just pipes data between Electron and core.
 */

import { ipcMain } from 'electron';
import type { DeepgramClient, TranscriptEvent } from '../core/integrations/deepgram';
import type { WorkingMemory } from '../core/storage/working-memory';
import { getAllWindows } from './windows';

// ── State ──────────────────────────────────────────────────────────

let deepgramClient: DeepgramClient | null = null;
let workingMemoryRef: WorkingMemory | null = null;
let isListenerAttached = false;

// ── IPC Channels ───────────────────────────────────────────────────

const IPC = {
  // Renderer → Main
  AUDIO_START: 'audio:start',
  AUDIO_STOP: 'audio:stop',
  AUDIO_DATA: 'audio:data',
  AUDIO_STATUS: 'audio:status',

  // Main → Renderer
  TRANSCRIPT_EVENT: 'transcript:event',
  DEEPGRAM_STATUS: 'deepgram:status',
  DEEPGRAM_ERROR: 'deepgram:error',
} as const;

// ── Broadcast Helper ───────────────────────────────────────────────

function broadcast(channel: string, data: unknown): void {
  for (const win of getAllWindows()) {
    if (!win.isDestroyed()) {
      win.webContents.send(channel, data);
    }
  }
}

// ── Deepgram Event Handlers ────────────────────────────────────────

function attachDeepgramListeners(client: DeepgramClient): void {
  if (isListenerAttached) return;
  isListenerAttached = true;

  client.on('transcript', (event: TranscriptEvent) => {
    broadcast(IPC.TRANSCRIPT_EVENT, event);
  });

  client.on('connected', () => {
    console.log('[audio-bridge] Deepgram connected');
    broadcast(IPC.DEEPGRAM_STATUS, 'connected');
  });

  client.on('disconnected', (info: { code: number; reason: string }) => {
    console.log(`[audio-bridge] Deepgram disconnected: ${info.code} ${info.reason}`);
    broadcast(IPC.DEEPGRAM_STATUS, 'disconnected');
  });

  client.on('error', (error: Error) => {
    console.error('[audio-bridge] Deepgram error:', error.message);
    broadcast(IPC.DEEPGRAM_ERROR, error.message);
  });

  client.on('reconnecting', (info: { attempt: number; maxAttempts: number }) => {
    console.log(`[audio-bridge] Deepgram reconnecting (${info.attempt}/${info.maxAttempts})`);
    broadcast(IPC.DEEPGRAM_STATUS, `reconnecting:${info.attempt}/${info.maxAttempts}`);
  });
}

// ── Public API ─────────────────────────────────────────────────────

/**
 * Initialize the audio bridge with a DeepgramClient from core services.
 * Registers IPC handlers for audio start/stop/data.
 *
 * @param client - DeepgramClient instance (may be undefined if no API key)
 * @param workingMemory - WorkingMemory for tracking listening state
 */
export function initAudioBridge(client?: DeepgramClient, workingMemory?: WorkingMemory): void {
  deepgramClient = client ?? null;
  workingMemoryRef = workingMemory ?? null;

  if (deepgramClient) {
    attachDeepgramListeners(deepgramClient);
  }

  // ── audio:start — open Deepgram WebSocket connection ─────────
  ipcMain.handle(IPC.AUDIO_START, async () => {
    if (!deepgramClient) {
      return { success: false, error: 'Deepgram not configured (missing API key)' };
    }

    try {
      await deepgramClient.connect();
      workingMemoryRef?.setCache('is-listening', true, 24 * 60 * 60_000); // long TTL — cleared on stop
      return { success: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[audio-bridge] Failed to start Deepgram:', msg);
      return { success: false, error: msg };
    }
  });

  // ── audio:stop — gracefully disconnect Deepgram ──────────────
  ipcMain.handle(IPC.AUDIO_STOP, async () => {
    if (!deepgramClient) {
      return { success: false, error: 'Deepgram not configured' };
    }

    try {
      deepgramClient.disconnect();
      workingMemoryRef?.setCache('is-listening', false, 24 * 60 * 60_000);
      return { success: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error('[audio-bridge] Failed to stop Deepgram:', msg);
      return { success: false, error: msg };
    }
  });

  // ── audio:data — forward PCM buffer to Deepgram (fire-and-forget) ──
  ipcMain.on(IPC.AUDIO_DATA, (_event, buffer: ArrayBuffer) => {
    if (deepgramClient?.isConnected) {
      deepgramClient.send(Buffer.from(buffer));
    }
  });

  // ── audio:status — query current connection state ────────────
  ipcMain.handle(IPC.AUDIO_STATUS, () => {
    if (!deepgramClient) {
      return { configured: false, connected: false, connecting: false };
    }

    return {
      configured: true,
      connected: deepgramClient.isConnected,
      connecting: deepgramClient.isConnecting,
      reconnectAttempt: deepgramClient.currentReconnectAttempt,
    };
  });

  console.log(`[audio-bridge] Initialized (deepgram=${!!deepgramClient})`);
}

/**
 * Update the Deepgram client reference (e.g., when API key changes).
 */
export function updateDeepgramClient(client: DeepgramClient | undefined): void {
  // Disconnect old client if connected
  if (deepgramClient?.isConnected) {
    deepgramClient.disconnect();
  }

  isListenerAttached = false;
  deepgramClient = client ?? null;

  if (deepgramClient) {
    attachDeepgramListeners(deepgramClient);
  }
}

/**
 * Cleanly disconnect Deepgram on app shutdown.
 */
export function shutdownAudioBridge(): void {
  if (deepgramClient?.isConnected) {
    deepgramClient.disconnect();
  }
  deepgramClient = null;
  isListenerAttached = false;
}
