/**
 * useStreamCoordinator — Shared rAF batching and stream source coordination.
 *
 * Coordinates streaming between the chat agent and the analyst agent.
 * Owns all rAF systems (analyst, chat, thinking) and exposes claimStream(),
 * feedDelta(), finish*() methods.
 *
 * v2: Same core logic as v1 — no IPC changes needed here.
 */
import { useState, useRef, useCallback } from 'react';
import { startTransition } from 'react';
import { stripDirectiveLines } from '../lib/directives';

export interface StreamCoordinator {
  // State
  currentStreaming: string;
  isStreaming: boolean;
  chatStreaming: string;
  isChatStreaming: boolean;
  thinkingText: string;
  agentStatus: string;

  // Source coordination
  claimStream: (source: 'chat' | 'analyze') => void;
  releaseStream: () => void;
  getSource: () => string;

  // Delta accumulation (rAF-batched)
  feedAnalystDelta: (text: string) => void;
  feedChatDelta: (text: string) => void;
  feedThinkingDelta: (text: string) => void;
  setAgentStatus: (status: string) => void;

  // End/cleanup
  finishChat: () => void;
  finishAnalyst: () => void;
  finishAll: () => void;
  captureAndClearThinking: () => string;

  // Direct state setters
  setIsStreaming: (v: boolean) => void;
  setCurrentStreaming: (v: string) => void;
  setChatStreaming: (v: string) => void;
  setIsChatStreaming: (v: boolean) => void;

  // Reset accumulators
  resetAnalystAcc: () => void;
  resetChatAcc: () => void;
  resetThinkingAcc: () => void;
}

export function useStreamCoordinator(): StreamCoordinator {
  const [currentStreaming, setCurrentStreaming] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [chatStreaming, setChatStreaming] = useState('');
  const [isChatStreaming, setIsChatStreaming] = useState(false);
  const [thinkingText, setThinkingText] = useState('');
  const [agentStatus, _setAgentStatus] = useState('');

  // rAF batching refs
  const suggestionSourceRef = useRef<string>('');
  const streamingAccRef = useRef('');
  const rafRef = useRef<number | null>(null);
  const chatStreamAccRef = useRef('');
  const chatRafRef = useRef<number | null>(null);
  const thinkingAccRef = useRef('');
  const thinkingRafRef = useRef<number | null>(null);

  const claimStream = useCallback((source: 'chat' | 'analyze') => {
    suggestionSourceRef.current = source;
  }, []);

  const releaseStream = useCallback(() => {
    suggestionSourceRef.current = '';
  }, []);

  const getSource = useCallback(() => suggestionSourceRef.current, []);

  const feedAnalystDelta = useCallback((text: string) => {
    streamingAccRef.current += text;
    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        startTransition(() => setCurrentStreaming(streamingAccRef.current.trim()));
      });
    }
  }, []);

  const feedChatDelta = useCallback((text: string) => {
    streamingAccRef.current += text;
    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const cleaned = stripDirectiveLines(streamingAccRef.current);
        startTransition(() => setCurrentStreaming(cleaned));
      });
    }
    chatStreamAccRef.current += text;
    if (chatRafRef.current === null) {
      chatRafRef.current = requestAnimationFrame(() => {
        chatRafRef.current = null;
        startTransition(() => setChatStreaming(chatStreamAccRef.current));
      });
    }
  }, []);

  const feedThinkingDelta = useCallback((text: string) => {
    thinkingAccRef.current += text;
    if (thinkingRafRef.current === null) {
      thinkingRafRef.current = requestAnimationFrame(() => {
        thinkingRafRef.current = null;
        startTransition(() => setThinkingText(thinkingAccRef.current));
      });
    }
  }, []);

  const setAgentStatusCb = useCallback((status: string) => {
    _setAgentStatus(status);
  }, []);

  const resetAnalystAcc = useCallback(() => {
    streamingAccRef.current = '';
    if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
  }, []);

  const resetChatAcc = useCallback(() => {
    chatStreamAccRef.current = '';
    if (chatRafRef.current !== null) { cancelAnimationFrame(chatRafRef.current); chatRafRef.current = null; }
  }, []);

  const resetThinkingAcc = useCallback(() => {
    thinkingAccRef.current = '';
    if (thinkingRafRef.current !== null) { cancelAnimationFrame(thinkingRafRef.current); thinkingRafRef.current = null; }
  }, []);

  const finishChat = useCallback(() => {
    suggestionSourceRef.current = '';
    setIsStreaming(false);
    setCurrentStreaming('');
    streamingAccRef.current = '';
    setIsChatStreaming(false);
    setChatStreaming('');
    chatStreamAccRef.current = '';
    _setAgentStatus('');
    if (thinkingRafRef.current !== null) { cancelAnimationFrame(thinkingRafRef.current); thinkingRafRef.current = null; }
    if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    if (chatRafRef.current !== null) { cancelAnimationFrame(chatRafRef.current); chatRafRef.current = null; }
  }, []);

  const finishAnalyst = useCallback(() => {
    suggestionSourceRef.current = '';
    setIsStreaming(false);
    setCurrentStreaming('');
    streamingAccRef.current = '';
    if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
  }, []);

  const finishAll = useCallback(() => {
    suggestionSourceRef.current = '';
    setIsStreaming(false);
    setCurrentStreaming('');
    streamingAccRef.current = '';
    _setAgentStatus('');
    if (thinkingRafRef.current !== null) { cancelAnimationFrame(thinkingRafRef.current); thinkingRafRef.current = null; }
    if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
  }, []);

  const captureAndClearThinking = useCallback(() => {
    const text = thinkingAccRef.current;
    thinkingAccRef.current = '';
    return text;
  }, []);

  return {
    currentStreaming, isStreaming, chatStreaming, isChatStreaming,
    thinkingText, agentStatus,
    claimStream, releaseStream, getSource,
    feedAnalystDelta, feedChatDelta, feedThinkingDelta,
    setAgentStatus: setAgentStatusCb,
    finishChat, finishAnalyst, finishAll,
    captureAndClearThinking,
    setIsStreaming, setCurrentStreaming, setChatStreaming, setIsChatStreaming,
    resetAnalystAcc, resetChatAcc, resetThinkingAcc,
  };
}
