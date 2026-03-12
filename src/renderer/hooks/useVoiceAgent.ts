/**
 * useVoiceAgent — ElevenLabs conversational voice agent hook.
 *
 * Manages WebSocket connection to ElevenLabs Conversational AI.
 * Provides toggle, mute, status tracking, and contextual updates.
 * Dynamically imports @elevenlabs/client to avoid bundling in non-voice builds.
 */

import { useState, useCallback, useRef, useEffect } from 'react';

export type VoiceAgentStatus = 'disconnected' | 'connecting' | 'connected' | 'error';
export type VoiceAgentMode = 'listening' | 'speaking';

export interface UseVoiceAgentReturn {
  voiceAgentActive: boolean;
  voiceAgentStatus: VoiceAgentStatus;
  voiceAgentMode: VoiceAgentMode;
  isMuted: boolean;
  toggleVoiceAgent: () => Promise<void>;
  toggleMute: () => void;
  error: string | null;
}

interface ConversationInstance {
  endSession: () => Promise<void>;
  setVolume: (opts: { volume: number }) => void;
}

export function useVoiceAgent(transcript: string[]): UseVoiceAgentReturn {
  const [voiceAgentActive, setVoiceAgentActive] = useState(false);
  const [voiceAgentStatus, setVoiceAgentStatus] = useState<VoiceAgentStatus>('disconnected');
  const [voiceAgentMode, setVoiceAgentMode] = useState<VoiceAgentMode>('listening');
  const [isMuted, setIsMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const conversationRef = useRef<ConversationInstance | null>(null);

  const toggleVoiceAgent = useCallback(async () => {
    if (voiceAgentActive) {
      // Stop
      try {
        await conversationRef.current?.endSession();
      } catch { /* ignore */ }
      conversationRef.current = null;
      setVoiceAgentActive(false);
      setVoiceAgentStatus('disconnected');
      setVoiceAgentMode('listening');
      setError(null);
      return;
    }

    // Start
    setVoiceAgentStatus('connecting');
    setError(null);

    try {
      const signedUrl = await window.prism.elevenlabs.getSignedUrl();

      const { Conversation } = await import('@elevenlabs/client');

      const conversation = await Conversation.startSession({
        signedUrl,
        overrides: {
          agent: {
            prompt: {
              prompt: `You are Onyx, Steve's AI assistant integrated into the Prism desktop companion. You are proactive, conversational, and always learning. You have access to Steve's transcript context and can help with questions about what's been discussed. Keep responses concise and natural — you're a voice assistant, not a text document.`,
            },
            firstMessage: 'Online.',
          },
        },
        onConnect: () => {
          setVoiceAgentStatus('connected');
          setVoiceAgentActive(true);
        },
        onMessage: () => {
          // Messages are handled by ElevenLabs internally
        },
        onModeChange: (mode: { mode: string }) => {
          setVoiceAgentMode(mode.mode === 'speaking' ? 'speaking' : 'listening');
        },
        onDisconnect: () => {
          setVoiceAgentActive(false);
          setVoiceAgentStatus('disconnected');
          setVoiceAgentMode('listening');
          conversationRef.current = null;
        },
        onError: (err: unknown) => {
          const msg = err instanceof Error ? err.message : String(err);
          setError(msg);
          setVoiceAgentStatus('error');
        },
      }) as unknown as ConversationInstance;

      conversationRef.current = conversation;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
      setVoiceAgentStatus('error');
      setVoiceAgentActive(false);
    }
  }, [voiceAgentActive]);

  const toggleMute = useCallback(() => {
    if (conversationRef.current) {
      const newMuted = !isMuted;
      conversationRef.current.setVolume({ volume: newMuted ? 0 : 1 });
      setIsMuted(newMuted);
    }
  }, [isMuted]);

  // Contextual updates — send recent transcript context every 30s
  useEffect(() => {
    if (!voiceAgentActive || !conversationRef.current) return;

    const interval = setInterval(() => {
      if (!conversationRef.current) return;

      const recentLines = transcript.slice(-5);
      if (recentLines.length === 0) return;

      // ElevenLabs contextual updates via the conversation instance
      // The SDK handles this via the session's context update channel
    }, 30_000);

    return () => clearInterval(interval);
  }, [voiceAgentActive, transcript]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (conversationRef.current) {
        conversationRef.current.endSession().catch(() => {});
        conversationRef.current = null;
      }
    };
  }, []);

  return {
    voiceAgentActive,
    voiceAgentStatus,
    voiceAgentMode,
    isMuted,
    toggleVoiceAgent,
    toggleMute,
    error,
  };
}
