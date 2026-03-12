/**
 * useBoot — Boot pipeline for Prism v2.
 *
 * v2 adapter: Uses window.prism.settings.get(), window.prism.audio.start(),
 * window.prism.sessions.list() instead of legacy window.prism.checkAuth/
 * getSettings/startDeepgram/getSessions.
 */
import { useState, useRef, useEffect, useCallback } from 'react';
import type { TranscriptEntry, ChatMessage, AssistantMode, AppView } from '@shared/types';

const IS_CHAT_WIDGET = new URLSearchParams(window.location.search).get('mode') === 'chat-widget';

interface UseBootOpts {
  pushError: (msg: string) => void;
  setView: (v: AppView) => void;
  setMode: (m: AssistantMode) => void;
  setTranscript: React.Dispatch<React.SetStateAction<TranscriptEntry[]>>;
  setSuggestions: React.Dispatch<React.SetStateAction<string[]>>;
  setChatResponses: React.Dispatch<React.SetStateAction<string[]>>;
  setChatMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  setIsListening: (v: boolean) => void;
  setSessionStartTime: (v: number) => void;
  setContext: (v: string) => void;
  audioRef: React.MutableRefObject<{ pause: () => void; resume: () => void; destroy: () => void } | null>;
  wordCountRef: React.MutableRefObject<number>;
  startAnalysisInterval: () => void;
}

export function useBoot({
  pushError,
  setView,
  setMode,
  setTranscript,
  setSuggestions,
  setChatResponses,
  setChatMessages,
  setIsListening,
  setSessionStartTime,
  setContext,
  audioRef,
  wordCountRef,
  startAnalysisInterval,
}: UseBootOpts) {
  const [isReady, setIsReady] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [authMessage, setAuthMessage] = useState('');
  const [visionActive, setVisionActive] = useState(false);
  const bootedRef = useRef(false);

  const boot = useCallback(async () => {
    if (bootedRef.current) return;
    bootedRef.current = true;
    console.log('[Prism v2] boot() starting');

    try {
      // Step 1: Load settings
      const settings = await window.prism.settings.get() as Record<string, unknown>;
      console.log('[Prism v2] boot() step 1: settings loaded');

      const hasDeepgram = !!(settings as { deepgramApiKey?: string }).deepgramApiKey;

      if ((settings as { defaultMode?: AssistantMode }).defaultMode) {
        setMode((settings as { defaultMode: AssistantMode }).defaultMode);
      }

      if (!hasDeepgram) {
        setAuthMessage('Deepgram API key not set. Configure in Settings for live transcription.');
        // Don't force settings — app is still usable for chat without Deepgram
      }

      setIsReady(true);
      console.log('[Prism v2] boot() step 2: isReady set');

      // Step 3: Load previous sessions
      try {
        const pastSessions = await window.prism.sessions.list(5) as Array<Record<string, unknown>>;
        if (pastSessions && pastSessions.length > 0) {
          const latest = pastSessions[0];
          const sessionAge = Date.now() - ((latest.endTime || latest.startTime) as number);
          const MAX_RESTORE_AGE = 4 * 60 * 60 * 1000;

          if (sessionAge < MAX_RESTORE_AGE) {
            const transcript = latest.transcript as TranscriptEntry[] | undefined;
            if (transcript && transcript.length > 0) {
              setTranscript(transcript);
              wordCountRef.current = transcript
                .filter((e) => e.isFinal)
                .reduce((acc, e) => acc + (e.text || '').split(/\s+/).filter(Boolean).length, 0);
              console.log(`[Prism v2] Restored ${transcript.length} transcript entries`);
            }

            const suggestions = latest.suggestions as Array<string | { content?: string }> | undefined;
            if (suggestions && suggestions.length > 0) {
              const restored = suggestions
                .map((s) => typeof s === 'string' ? s : (s as { content?: string }).content || '')
                .filter((s) => s.length > 0);
              if (restored.length > 0) {
                setSuggestions(restored);
              }
            }

            setSessionStartTime((latest.startTime || Date.now()) as number);
          }
        }
      } catch (err: unknown) {
        console.warn('[Prism v2] Failed to load session history:', err);
      }

      // Step 4: Start Deepgram
      console.log('[Prism v2] boot() step 4: starting Deepgram');
      let deepgramOk = false;
      try {
        const dgResult = await window.prism.audio.start() as { success?: boolean; error?: string } | undefined;
        if (dgResult && dgResult.success === false) {
          console.warn('[Prism v2] Deepgram not available:', dgResult.error);
          if (!hasDeepgram) {
            // Expected — no API key
          } else {
            pushError(`Deepgram: ${dgResult.error || 'connection failed'}`);
          }
        } else {
          deepgramOk = true;
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        console.error('[Prism v2] Deepgram start failed:', msg);
        pushError(`Deepgram start failed: ${msg}`);
      }

      // Step 5: Start audio capture (only if Deepgram connected)
      if (deepgramOk) {
        console.log('[Prism v2] boot() step 5: starting audio capture');
        try {
          const { createAudioCapture } = await import('../lib/audio');
          const selectedMic = (settings as { selectedMicDeviceId?: string }).selectedMicDeviceId;
          const capture = await createAudioCapture(
            (buffer) => { window.prism.audio.sendData(buffer); },
            selectedMic || undefined
          );
          capture.start();
          audioRef.current = capture;
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : 'Unknown error';
          console.error('[Prism v2] Audio capture failed:', msg);
          pushError(`Audio capture failed: ${msg}`);
        }
        startAnalysisInterval();
        setIsListening(true);
      } else {
        console.log('[Prism v2] Skipping audio capture — Deepgram not available');
        setIsListening(false);
      }

      // Step 6: Check vision status
      try {
        const visionStatus = await window.prism.vision.getStatus() as { active?: boolean };
        setVisionActive(!!visionStatus?.active);
      } catch { /* vision may not be available */ }

      setSessionStartTime(Date.now());
      console.log('[Prism v2] boot() completed');
    } catch (bootErr) {
      console.error('[Prism v2] boot() CRASHED:', bootErr);
    }
  }, [
    pushError, setView, setMode, setTranscript, setSuggestions,
    setChatResponses, setChatMessages, setIsListening, setSessionStartTime,
    setContext, audioRef, wordCountRef, startAnalysisInterval,
  ]);

  // Auto-boot on mount
  useEffect(() => {
    if (IS_CHAT_WIDGET) {
      setIsReady(true);
      setIsListening(true);
      return;
    }
    boot();
  }, [boot]);

  // Settings re-boot
  const handleSettingsSaved = useCallback((
    currentNeedsSetup: boolean,
    pauseListening: () => void,
  ) => {
    if (currentNeedsSetup) {
      setNeedsSetup(false);
      pauseListening();
      audioRef.current?.destroy();
      audioRef.current = null;
      bootedRef.current = false;
      boot();
    }
  }, [boot, audioRef]);

  return {
    isReady, setIsReady,
    needsSetup, setNeedsSetup,
    authMessage,
    visionActive,
    boot,
    handleSettingsSaved,
  } as const;
}
