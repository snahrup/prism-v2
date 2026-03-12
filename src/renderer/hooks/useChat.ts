/**
 * useChat — Chat agent IPC, message management, streaming.
 *
 * Messages are persisted in SQLite by the main process.
 * Cross-window sync via chat:message-added broadcasts.
 * Both the main window and widget share the same chat history.
 */
import { useState, useCallback, useEffect, useRef } from 'react';
import type { ChatMessage, ChatPayload } from '@shared/types';
import type { StreamCoordinator } from './useStreamCoordinator';

interface UseChatOpts {
  pushError: (msg: string) => void;
  coordinator: StreamCoordinator;
}

export function useChat({
  pushError,
  coordinator,
}: UseChatOpts) {
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatResponses, setChatResponses] = useState<string[]>([]);

  // Track message IDs we've already added (dedup across broadcast + local)
  const knownIdsRef = useRef(new Set<string>());

  // Load persisted chat history on mount
  useEffect(() => {
    window.prism.chat.getHistory().then((history: unknown[]) => {
      if (history && history.length > 0) {
        const msgs = history as ChatMessage[];
        setChatMessages(msgs);
        for (const m of msgs) {
          knownIdsRef.current.add(m.id);
        }
        // Also populate chatResponses for legacy consumers
        const responses: string[] = [];
        for (const m of msgs) {
          if (m.role === 'user') responses.push(`[YOU] ${m.content}`);
          else if (m.role === 'assistant') responses.push(m.content);
        }
        setChatResponses(responses);
      }
    }).catch(() => {});
  }, []);

  // Subscribe to cross-window message sync
  useEffect(() => {
    const dispose = window.prism.chat.onMessageAdded((raw: unknown) => {
      const msg = raw as ChatMessage;
      if (!msg?.id) return;

      // Dedup — skip if we already have this message
      if (knownIdsRef.current.has(msg.id)) return;
      knownIdsRef.current.add(msg.id);

      setChatMessages((prev) => [...prev, msg]);

      if (msg.role === 'user') {
        setChatResponses((prev) => [...prev, `[YOU] ${msg.content}`]);
      } else if (msg.role === 'assistant') {
        setChatResponses((prev) => [...prev, msg.content]);
      }
    });

    return dispose;
  }, []);

  // Subscribe to streaming events (for live display during generation)
  useEffect(() => {
    const disposers = [
      window.prism.chat.onStream((event: { type: string; data: string; toolName?: string }) => {
        switch (event.type) {
          case 'text-delta':
            coordinator.feedChatDelta(event.data);
            break;
          case 'thinking-delta':
            coordinator.feedThinkingDelta(event.data);
            break;
          case 'tool-use-start':
            coordinator.setAgentStatus(`Using tool: ${event.toolName || event.data}`);
            break;
          case 'tool-use-end':
            coordinator.setAgentStatus('');
            break;
          case 'complete':
            break;
        }
      }),

      window.prism.chat.onError((error: string) => {
        coordinator.finishChat();
        console.error('[Prism] Chat error:', error);
        pushError(error);
      }),
    ];

    return () => disposers.forEach((d) => d());
  }, [pushError, coordinator]);

  // Chat handler — sends to main process which persists + broadcasts
  const handleChat = useCallback(async (input: ChatPayload | string) => {
    const payload: ChatPayload = typeof input === 'string' ? { text: input } : input;

    // Immediate visual feedback for streaming
    coordinator.claimStream('chat');
    coordinator.setIsChatStreaming(true);
    coordinator.setIsStreaming(true);
    coordinator.setChatStreaming('');
    coordinator.setCurrentStreaming('');
    coordinator.resetChatAcc();
    coordinator.resetAnalystAcc();

    try {
      const result = await window.prism.chat.stream(payload);

      coordinator.finishChat();

      // The main process persists and broadcasts messages.
      // We don't need to add them locally — the onMessageAdded handler does it.
    } catch (err: unknown) {
      coordinator.finishChat();
      const msg = err instanceof Error ? err.message : 'Chat request failed';
      console.error('[useChat] Chat error:', msg, err);
      pushError(msg);
    }
  }, [coordinator, pushError]);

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
