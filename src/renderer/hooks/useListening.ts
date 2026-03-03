/**
 * useListening — Transcript, audio, Deepgram, wake word, mode management.
 *
 * v2 adapter: Uses window.prism.audio.* and window.prism.global.onToggleMicMute()
 * instead of legacy window.prism.onTranscript/onDeepgramStatus/startDeepgram/etc.
 */
import { useState, useRef, useEffect, useCallback } from 'react';
import type { TranscriptEntry, AssistantMode } from '@shared/types';
import {
  MAX_TRANSCRIPT,
  SILENCE_GAP_MS,
  ANALYSIS_INTERVAL_MS,
  WAKE_WINDOW_MS,
} from '../lib/constants';

interface UseListeningOpts {
  pushError: (msg: string) => void;
  onModeSwitch?: (newMode: AssistantMode) => void;
}

export function useListening({
  pushError,
  onModeSwitch,
}: UseListeningOpts) {
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [deepgramStatus, setDeepgramStatus] = useState('disconnected');
  const [isListening, setIsListening] = useState(false);
  const [activeWindow, setActiveWindow] = useState('');
  const [mode, setMode] = useState<AssistantMode>('proactive');
  const [sessionStartTime, setSessionStartTime] = useState(Date.now());

  const isListeningRef = useRef(false);
  useEffect(() => { isListeningRef.current = isListening; }, [isListening]);

  const transcriptBufferRef = useRef<string[]>([]);
  const analysisIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioRef = useRef<{ pause: () => void; resume: () => void; destroy: () => void } | null>(null);
  const interimIdRef = useRef<Map<string, string>>(new Map());
  const wordCountRef = useRef(0);
  const wakeWindowRef = useRef<Array<{ text: string; ts: number }>>([]);
  const wakeWordFiredRef = useRef(false);
  const lastTranscriptTimeRef = useRef(0);
  const flushDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const transcriptRef = useRef(transcript);
  useEffect(() => { transcriptRef.current = transcript; }, [transcript]);

  // Wake word handler — set by App.tsx after both hooks init
  const wakeWordHandlerRef = useRef<((question: string) => void) | null>(null);
  const setWakeWordHandler = useCallback((fn: (question: string) => void) => {
    wakeWordHandlerRef.current = fn;
  }, []);

  const getTranscriptSnapshot = useCallback(() => transcriptRef.current, []);
  const getWordCount = useCallback(() => wordCountRef.current, []);

  // v2: IPC listeners using new namespaced API
  useEffect(() => {
    const disposers = [
      window.prism.audio.onTranscript((entry: unknown) => {
        const e = entry as TranscriptEntry;
        setTranscript((prev) => {
          if (!e.isFinal) {
            const prevInterimId = interimIdRef.current.get(e.speaker);
            let updated: TranscriptEntry[];
            if (prevInterimId) {
              updated = prev.map((t) => t.id === prevInterimId ? e : t);
              if (!updated.some((t) => t.id === e.id)) {
                updated = [...prev.filter((t) => t.id !== prevInterimId), e];
              }
            } else {
              updated = [...prev, e];
            }
            interimIdRef.current.set(e.speaker, e.id);
            if (updated.length > MAX_TRANSCRIPT) {
              updated = updated.slice(updated.length - MAX_TRANSCRIPT);
            }
            return updated;
          }

          interimIdRef.current.delete(e.speaker);
          const cleaned = prev.filter((t) => t.isFinal || t.speaker !== e.speaker);
          const result = [...cleaned, e];
          if (result.length > MAX_TRANSCRIPT) {
            return result.slice(result.length - MAX_TRANSCRIPT);
          }
          return result;
        });

        if (e.isFinal && e.text.trim()) {
          const words = e.text.split(/\s+/).filter(Boolean).length;
          wordCountRef.current += words;
          transcriptBufferRef.current.push(`${e.speaker}: ${e.text}`);
          lastTranscriptTimeRef.current = Date.now();
          if (transcriptBufferRef.current.length > 200) {
            transcriptBufferRef.current.splice(0, transcriptBufferRef.current.length - 200);
          }

          if (flushDebounceRef.current) {
            clearTimeout(flushDebounceRef.current);
            flushDebounceRef.current = null;
          }

          // Wake word detection: "Prism, ..."
          wakeWindowRef.current.push({ text: e.text, ts: Date.now() });
          const cutoff = Date.now() - WAKE_WINDOW_MS;
          wakeWindowRef.current = wakeWindowRef.current.filter((w) => w.ts >= cutoff);
          const recentText = wakeWindowRef.current.map((w) => w.text).join(' ');
          const wakeMatch = recentText.match(/\bprism[,:\s]+(.{10,})/i);
          if (wakeMatch && !wakeWordFiredRef.current) {
            wakeWordFiredRef.current = true;
            setTimeout(() => { wakeWordFiredRef.current = false; }, 10_000);
            const command = wakeMatch[1].trim();
            console.log(`[Prism] Wake word detected: "${command.substring(0, 80)}"`);
            wakeWindowRef.current = [];
            if (wakeWordHandlerRef.current) {
              wakeWordHandlerRef.current(command);
            }
          } else {
            // Debounced flush for directed speech
            const bufText = transcriptBufferRef.current.join(' ').toLowerCase();
            const looksDirected = /\b(can you|could you|would you|should (I|we)|tell me|show me|send |draft |schedule |create |update |check |look up|remind me|let('s| us)|hey |prism)\b/i.test(bufText);
            if (looksDirected && transcriptBufferRef.current.length > 0) {
              flushDebounceRef.current = setTimeout(() => {
                flushDebounceRef.current = null;
                if (transcriptBufferRef.current.length > 0) {
                  const chunk = transcriptBufferRef.current.join('\n');
                  transcriptBufferRef.current = [];
                  // v2: send transcript chunk via chat for analysis
                  window.prism.chat.send({ text: `[TRANSCRIPT ANALYSIS]\n${chunk}` }).catch(() => {});
                }
              }, SILENCE_GAP_MS);
            }
          }
        }
      }),

      window.prism.audio.onStatus((status: string) => {
        setDeepgramStatus(status);
        if (status.startsWith('error')) {
          pushError(`Deepgram: ${status}`);
        }
      }),

      // Global mic mute toggle (Ctrl+Shift+M)
      window.prism.global.onToggleMicMute(() => {
        if (audioRef.current) {
          if (isListeningRef.current) {
            audioRef.current.pause();
            window.prism.audio.stop();
            isListeningRef.current = false;
            setIsListening(false);
            console.log('[Prism] Mic MUTED via Ctrl+Shift+M');
          } else {
            audioRef.current.resume();
            window.prism.audio.start().catch(() => {});
            isListeningRef.current = true;
            setIsListening(true);
            console.log('[Prism] Mic UNMUTED via Ctrl+Shift+M');
          }
        }
      }),
    ];

    return () => disposers.forEach((d) => d());
  }, [pushError]);

  const pauseListening = useCallback(() => {
    audioRef.current?.pause();
    window.prism.audio.stop();
    if (analysisIntervalRef.current) {
      clearInterval(analysisIntervalRef.current);
      analysisIntervalRef.current = null;
    }
    if (flushDebounceRef.current) {
      clearTimeout(flushDebounceRef.current);
      flushDebounceRef.current = null;
    }
    setIsListening(false);
  }, []);

  const resumeListening = useCallback(async () => {
    try {
      await window.prism.audio.start();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      console.error('[Prism] Deepgram restart failed:', msg);
      pushError(`Deepgram restart failed: ${msg}`);
    }

    audioRef.current?.resume();

    if (analysisIntervalRef.current) clearInterval(analysisIntervalRef.current);
    analysisIntervalRef.current = setInterval(() => {
      const buffered = transcriptBufferRef.current;
      if (buffered.length > 0) {
        const chunk = buffered.join('\n');
        transcriptBufferRef.current = [];
        window.prism.chat.send({ text: `[TRANSCRIPT ANALYSIS]\n${chunk}` }).catch(() => {});
      }
    }, ANALYSIS_INTERVAL_MS);

    setIsListening(true);
  }, [pushError]);

  const handleModeChange = useCallback((newMode: AssistantMode) => {
    setMode(newMode);
    onModeSwitch?.(newMode);
  }, [onModeSwitch]);

  const startAnalysisInterval = useCallback(() => {
    if (analysisIntervalRef.current) clearInterval(analysisIntervalRef.current);
    analysisIntervalRef.current = setInterval(() => {
      const buffered = transcriptBufferRef.current;
      if (buffered.length > 0) {
        const chunk = buffered.join('\n');
        transcriptBufferRef.current = [];
        window.prism.chat.send({ text: `[TRANSCRIPT ANALYSIS]\n${chunk}` }).catch(() => {});
      }
    }, ANALYSIS_INTERVAL_MS);
  }, []);

  return {
    transcript, setTranscript,
    deepgramStatus, setDeepgramStatus,
    isListening, setIsListening,
    activeWindow,
    mode, setMode,
    sessionStartTime, setSessionStartTime,
    audioRef, transcriptBufferRef, wordCountRef,
    pauseListening, resumeListening, handleModeChange,
    getTranscriptSnapshot, getWordCount,
    setWakeWordHandler, startAnalysisInterval,
  } as const;
}
