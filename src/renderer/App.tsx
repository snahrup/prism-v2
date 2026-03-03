/**
 * App.tsx — Prism v2 root component.
 *
 * Architecture:
 *   3-pane layout: Sidebar (240px) | Content (flex) | Chat Panel (slide-out, 360px)
 *
 * All hooks compose into PrismContext for clean consumption by views.
 * Chat panel is persistent across all views, accessible via a toggle button.
 *
 * Design system: Claude Cowork — warm tones, breathable spacing, engineering grid,
 * serif AI text, no heavy borders.
 */
import { useState, useCallback, useRef, useEffect } from 'react';
import type { AppView, AssistantMode, ChatPayload, ChatMessage } from '@shared/types';
import { PrismProvider } from './contexts/PrismContext';
import AppSidebar from './components/AppSidebar';
import ViewRouter from './components/ViewRouter';
import { ChatInput } from './components/ChatInput';
import { ChatMessageBubble } from './components/ChatMessageBubble';
import { renderMarkdown } from './lib/markdown';

// Hooks
import { useErrors } from './hooks/useErrors';
import { useStreamCoordinator } from './hooks/useStreamCoordinator';
import { useWindowMode } from './hooks/useWindowMode';
import { useListening } from './hooks/useListening';
import { useAnalyst } from './hooks/useAnalyst';
import { useChat } from './hooks/useChat';
import { useDigest } from './hooks/useDigest';
import { useActions } from './hooks/useActions';
import { useBoot } from './hooks/useBoot';
import { useMeeting } from './hooks/useMeeting';
import { usePrismContext } from './hooks/usePrismContext';

import './globals.css';

export default function App() {
  // ── View state ──
  const [view, setView] = useState<AppView>('listening');
  const viewRef = useRef(view);
  useEffect(() => { viewRef.current = view; }, [view]);

  // ── Chat panel state ──
  const [chatPanelOpen, setChatPanelOpen] = useState(false);

  // ── Hooks ──
  const { errors, pushError, dismissError } = useErrors();
  const coordinator = useStreamCoordinator();
  const windowMode = useWindowMode();
  const meeting = useMeeting();

  const listening = useListening({
    pushError,
    onModeSwitch: (m) => {
      // Future: notify main process of mode change
    },
  });

  const analyst = useAnalyst({
    pushError,
    coordinator,
  });

  const chat = useChat({
    pushError,
    coordinator,
    addSuggestion: analyst.addSuggestion,
  });

  // Wire wake word handler
  useEffect(() => {
    listening.setWakeWordHandler(chat.onWakeWord);
  }, [listening.setWakeWordHandler, chat.onWakeWord]);

  const actions = useActions({
    addSuggestion: analyst.addSuggestion,
    addChatResponse: (text: string) => {
      chat.setChatResponses((prev) => [...prev, text]);
    },
    addChatMessage: (msg) => {
      chat.setChatMessages((prev) => [...prev, msg as ChatMessage]);
    },
  });

  const prismContext = usePrismContext();

  // Session ID tracker
  const [sessionId, setSessionId] = useState('');

  const digest = useDigest({
    pushError,
    addSuggestion: analyst.addSuggestion,
    getView: () => viewRef.current,
    getTranscriptSnapshot: listening.getTranscriptSnapshot,
    getSuggestionsSnapshot: analyst.getSuggestionsSnapshot,
    getContext: () => prismContext.context,
    getMode: () => listening.mode,
    getSessionStartTime: () => listening.sessionStartTime,
    getSessionId: () => sessionId,
  });

  const boot = useBoot({
    pushError,
    setView,
    setMode: listening.setMode,
    setTranscript: listening.setTranscript,
    setSuggestions: analyst.setSuggestions,
    setChatResponses: chat.setChatResponses,
    setChatMessages: chat.setChatMessages,
    setIsListening: listening.setIsListening,
    setSessionStartTime: listening.setSessionStartTime,
    setContext: prismContext.setContext,
    audioRef: listening.audioRef,
    wordCountRef: listening.wordCountRef,
    startAnalysisInterval: listening.startAnalysisInterval,
  });

  // ── Handlers ──
  const handleModeChange = useCallback((m: AssistantMode) => {
    listening.handleModeChange(m);
  }, [listening.handleModeChange]);

  const handleSettingsSaved = useCallback(() => {
    boot.handleSettingsSaved(boot.needsSetup, listening.pauseListening);
  }, [boot.handleSettingsSaved, boot.needsSetup, listening.pauseListening]);

  const handleDigestBack = useCallback(() => {
    setView('listening');
  }, []);

  const handleStopSession = useCallback(async () => {
    listening.pauseListening();
    setView('digest');
    digest.generateDigest();
  }, [listening.pauseListening, digest.generateDigest]);

  const handleChatSubmit = useCallback((payload: ChatPayload) => {
    chat.handleChat(payload);
  }, [chat.handleChat]);

  // ── Chat panel auto-scroll ref ──
  const chatEndRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chat.chatMessages.length, coordinator.chatStreaming]);

  // ── Ready gate ──
  if (!boot.isReady && !boot.needsSetup) {
    return (
      <div className="prism-grid-bg" style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        height: '100vh', flexDirection: 'column', gap: 'var(--space-md)',
      }}>
        <div style={{
          width: '2.5rem', height: '2.5rem', borderRadius: 'var(--radius-sm)',
          background: 'var(--accent-primary)', display: 'flex',
          alignItems: 'center', justifyContent: 'center',
          color: 'white', fontSize: '1.25rem', fontWeight: 700,
          animation: 'pulse 2s infinite',
        }}>P</div>
        <span className="ui-text" style={{ color: 'var(--text-tertiary)', fontSize: '0.875rem' }}>
          Initializing Prism...
        </span>
        {boot.authMessage && (
          <span className="ui-text" style={{ color: 'var(--accent-warning)', fontSize: '0.75rem' }}>
            {boot.authMessage}
          </span>
        )}
      </div>
    );
  }

  // ── PrismContext value ──
  const ctxValue = {
    view, setView,
    isReady: boot.isReady,
    isListening: listening.isListening,
    deepgramStatus: listening.deepgramStatus,
    mode: listening.mode,
    visionActive: boot.visionActive,
    isStreaming: coordinator.isStreaming,
    suggestions: analyst.suggestions,
    errors,
    theme: windowMode.theme,
    setTheme: windowMode.setTheme,
    isPinned: windowMode.isPinned,
    togglePin: windowMode.togglePin,
    pauseListening: listening.pauseListening,
    resumeListening: listening.resumeListening,
    handleModeChange,
    dismissError,
    generateDigest: digest.generateDigest,
    refreshContext: prismContext.refreshContext,
  };

  return (
    <PrismProvider value={ctxValue}>
      <div style={{
        display: 'flex', height: '100vh', overflow: 'hidden',
        background: 'var(--bg-primary)', color: 'var(--text-primary)',
      }}>
        {/* Sidebar */}
        {!windowMode.widgetMode && !windowMode.barMode && (
          <AppSidebar />
        )}

        {/* Content area */}
        <main style={{
          flex: 1, overflow: 'auto', position: 'relative',
          minWidth: 0,
        }}>
          <ViewRouter
            view={view}
            setView={setView}
            transcript={listening.transcript}
            suggestions={analyst.suggestions}
            currentStreaming={coordinator.currentStreaming}
            isStreaming={coordinator.isStreaming}
            thinkingText={coordinator.thinkingText}
            agentStatus={coordinator.agentStatus}
            chatResponses={chat.chatResponses}
            chatMessages={chat.chatMessages}
            chatStreaming={coordinator.chatStreaming}
            isChatStreaming={coordinator.isChatStreaming}
            mode={listening.mode}
            handleModeChange={handleModeChange}
            sessionStartTime={listening.sessionStartTime}
            deepgramStatus={listening.deepgramStatus}
            isListening={listening.isListening}
            handleChat={chat.handleChat}
            activeWindow={listening.activeWindow}
            wordCount={listening.getWordCount()}
            digestText={digest.digestText}
            isDigesting={digest.isDigesting}
            digestPipeline={digest.digestPipeline}
            onDigestBack={handleDigestBack}
            handleSettingsSaved={handleSettingsSaved}
            errors={errors}
            dismissError={dismissError}
          />

          {/* Chat panel toggle FAB */}
          {view !== 'listening' && view !== 'settings' && (
            <button
              onClick={() => setChatPanelOpen((prev) => !prev)}
              title="Toggle chat panel"
              style={{
                position: 'fixed', bottom: '1.5rem', right: chatPanelOpen ? '24rem' : '1.5rem',
                width: '3rem', height: '3rem', borderRadius: '50%',
                background: 'var(--accent-primary)', color: 'white',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '1.125rem', fontWeight: 600,
                border: 'none', cursor: 'pointer',
                boxShadow: 'var(--shadow-lg)',
                transition: 'right var(--duration-normal) var(--ease-default)',
                zIndex: 40,
              }}
            >
              {chatPanelOpen ? '\u{2715}' : '\u{1F4AC}'}
            </button>
          )}
        </main>

        {/* Slide-out Chat Panel */}
        {chatPanelOpen && view !== 'listening' && (
          <aside style={{
            width: '22.5rem', flexShrink: 0,
            display: 'flex', flexDirection: 'column',
            background: 'var(--bg-secondary)',
            borderLeft: '1px solid var(--border-subtle)',
            height: '100vh',
            animation: 'slideInRight 200ms var(--ease-default)',
          }}>
            {/* Panel header */}
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: 'var(--space-sm) var(--space-md)',
              borderBottom: '1px solid var(--border-subtle)',
            }}>
              <span className="ui-text" style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                Chat
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-xs)' }}>
                <span className={`agent-dot ${listening.isListening ? 'healthy active' : 'stopped'}`} />
                <span className="ui-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
                  {coordinator.isChatStreaming ? 'Responding...' : 'Ready'}
                </span>
              </div>
            </div>

            {/* Messages */}
            <div style={{
              flex: 1, overflowY: 'auto', padding: 'var(--space-sm)',
              display: 'flex', flexDirection: 'column', gap: 'var(--space-sm)',
            }}>
              {chat.chatMessages.length === 0 && (
                <div style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  height: '100%', color: 'var(--text-tertiary)',
                }}>
                  <span className="ai-text" style={{ fontSize: '0.875rem', textAlign: 'center', lineHeight: 1.75 }}>
                    Ask Prism anything. Your conversation persists across views.
                  </span>
                </div>
              )}

              {chat.chatMessages.map((msg, i) => (
                <ChatMessageBubble
                  key={msg.id}
                  message={msg}
                  showRetry={msg.role === 'assistant' && i === chat.chatMessages.length - 1}
                  compact
                />
              ))}

              {/* Streaming response */}
              {coordinator.isChatStreaming && coordinator.chatStreaming && (
                <div className="bubble-ai ai-text" style={{ opacity: 0.9 }}>
                  <div dangerouslySetInnerHTML={{ __html: renderMarkdown(coordinator.chatStreaming) }} />
                </div>
              )}

              {/* Thinking indicator */}
              {coordinator.thinkingText && coordinator.isChatStreaming && (
                <div className="ui-text" style={{
                  fontSize: '0.6875rem', color: 'var(--text-tertiary)',
                  fontStyle: 'italic', padding: '0 var(--space-xs)',
                }}>
                  Reasoning...
                </div>
              )}

              <div ref={chatEndRef} />
            </div>

            {/* Input */}
            <div style={{
              borderTop: '1px solid var(--border-subtle)',
              background: 'var(--bg-secondary)',
            }}>
              <ChatInput
                onSubmit={handleChatSubmit}
                placeholder="Message Prism..."
                disabled={coordinator.isChatStreaming}
                compact
              />
            </div>
          </aside>
        )}
      </div>
    </PrismProvider>
  );
}
