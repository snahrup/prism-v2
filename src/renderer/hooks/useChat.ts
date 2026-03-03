/**
 * useChat — Chat agent IPC, message management, streaming.
 *
 * v2 adapter: Uses window.prism.chat.stream() and window.prism.chat.onStream()
 * instead of legacy window.prism.chatAI / onOrchestratorStart/Delta/End.
 */
import { useState, useCallback, useEffect } from 'react';
import type { ChatMessage, ChatPayload } from '@shared/types';
import { MAX_SUGGESTIONS } from '../lib/constants';
import { stripDirectiveLines, isNoiseResponse } from '../lib/directives';
import type { StreamCoordinator } from './useStreamCoordinator';

interface UseChatOpts {
  pushError: (msg: string) => void;
  coordinator: StreamCoordinator;
  addSuggestion: (text: string) => void;
}

function mkId(prefix = 'msg'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export function useChat({
  pushError,
  coordinator,
  addSuggestion,
}: UseChatOpts) {
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatResponses, setChatResponses] = useState<string[]>([]);

  // v2: Subscribe to chat stream events
  useEffect(() => {
    const disposers = [
      window.prism.chat.onStream((delta: string) => {
        coordinator.feedChatDelta(delta);
      }),

      window.prism.chat.onError((error: string) => {
        coordinator.finishChat();
        console.error('[Prism] Chat error:', error);
        pushError(error);
      }),
    ];

    return () => disposers.forEach((d) => d());
  }, [pushError, coordinator]);

  // Chat handler
  const handleChat = useCallback(async (input: ChatPayload | string) => {
    const payload: ChatPayload = typeof input === 'string' ? { text: input } : input;
    const question = payload.text;

    // Add user message to chat
    const entry = `[YOU] ${question}`;
    setChatResponses((prev) => [...prev, entry]);

    const userMsg: ChatMessage = {
      id: mkId(),
      role: 'user',
      content: question,
      timestamp: Date.now(),
      images: payload.images?.map((img, i) => ({
        id: `img-${Date.now()}-${i}`,
        base64: img.base64,
        mediaType: img.mediaType,
        filename: img.filename,
        sizeBytes: Math.ceil(img.base64.length * 0.75),
      })),
      files: payload.files?.map((f, i) => ({
        id: `file-${Date.now()}-${i}`,
        filename: f.filename,
        content: f.content,
        language: f.language,
        sizeBytes: f.content.length,
      })),
      source: 'chat',
    };
    setChatMessages((prev) => [...prev, userMsg]);

    // Immediate visual feedback
    coordinator.claimStream('chat');
    coordinator.setIsChatStreaming(true);
    coordinator.setIsStreaming(true);
    coordinator.setChatStreaming('');
    coordinator.setCurrentStreaming('');
    coordinator.resetChatAcc();
    coordinator.resetAnalystAcc();

    try {
      // v2: Use the streaming chat API
      const result = await window.prism.chat.stream(payload);
      coordinator.finishChat();

      const fullText = typeof result === 'string' ? result : (result as { text?: string })?.text || '';
      const cleanText = stripDirectiveLines(fullText);

      if (!isNoiseResponse(cleanText)) {
        addSuggestion(cleanText);
        setChatResponses((prev) => [...prev, cleanText]);

        const thinking = coordinator.captureAndClearThinking() || undefined;
        const assistantMsg: ChatMessage = {
          id: mkId(),
          role: 'assistant',
          content: cleanText,
          timestamp: Date.now(),
          thinking,
          source: 'chat',
        };
        setChatMessages((prev) => [...prev, assistantMsg]);
      } else {
        coordinator.captureAndClearThinking();
      }
    } catch (err: unknown) {
      coordinator.finishChat();
      const msg = err instanceof Error ? err.message : 'Chat request failed';
      pushError(msg);
    }
  }, [coordinator, addSuggestion, pushError]);

  /** Wake-word handler: receives extracted question from useListening */
  const onWakeWord = useCallback((question: string) => {
    handleChat(question);
  }, [handleChat]);

  return {
    chatMessages, setChatMessages,
    chatResponses, setChatResponses,
    handleChat, onWakeWord,
  } as const;
}
