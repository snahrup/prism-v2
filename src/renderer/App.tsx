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
import { useSubprocesses } from './hooks/useSubprocesses';
import SubprocessPanel from './components/SubprocessPanel';
import LiquidGlassWidget from './components/FloatingChatWidget';

import './globals.css';

// Check window mode from URL query params (set by main process)
const WIDGET_MODE = new URLSearchParams(window.location.search).get('mode') === 'chat-widget';

/** Expandable streaming thinking block for the main chat panel */
function StreamingThinkingBlock({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div style={{ padding: '0 var(--space-xs)' }}>
      <button
        onClick={() => setExpanded(p => !p)}
        className="ui-text"
        style={{
          display: 'flex', alignItems: 'center', gap: '0.25rem',
          fontSize: '0.625rem', color: 'var(--text-tertiary)',
          background: 'transparent', border: 'none', cursor: 'pointer',
          padding: '0.125rem 0',
        }}
      >
        <span style={{
          display: 'inline-block', transition: 'transform 0.15s',
          transform: expanded ? 'rotate(90deg)' : 'rotate(0deg)',
          fontSize: '0.5rem',
        }}>&#9654;</span>
        <span style={{ animation: 'pulse 2s infinite' }}>Reasoning...</span>
        <span style={{ opacity: 0.5, marginLeft: '0.25rem' }}>
          ({Math.round(text.length / 4)} tokens)
        </span>
      </button>
      {expanded && (
        <div className="mono-text" style={{
          fontSize: '0.625rem', color: 'var(--text-tertiary)',
          maxHeight: '10rem', overflowY: 'auto', whiteSpace: 'pre-wrap',
          lineHeight: 1.6, padding: '0.375rem 0.5rem', marginTop: '0.25rem',
          borderRadius: 'var(--radius-sm)', background: 'var(--bg-tertiary)',
          border: '1px solid var(--border-subtle)',
        }}>
          {text}
        </div>
      )}
    </div>
  );
}

export default function App() {
  // ── Widget mode — render standalone floating widget ──
  if (WIDGET_MODE) {
    return <LiquidGlassWidget />;
  }

  // ── View state ──
  const [view, setView] = useState<AppView>('cortex');
  const viewRef = useRef(view);
  useEffect(() => { viewRef.current = view; }, [view]);

  // ── Chat panel state ──
  const [chatPanelOpen, setChatPanelOpen] = useState(true);
  const [subprocessPanelOpen, setSubprocessPanelOpen] = useState(false);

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
  const subprocesses = useSubprocesses();

  // Auto-open subprocess panel when a new subprocess spawns
  useEffect(() => {
    if (subprocesses.hasActive && !subprocessPanelOpen) {
      setSubprocessPanelOpen(true);
    }
  }, [subprocesses.hasActive]);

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

  const handleToggleListening = useCallback(() => {
    if (listening.isListening) {
      listening.pauseListening();
    } else {
      listening.resumeListening();
    }
  }, [listening.isListening, listening.pauseListening, listening.resumeListening]);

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
        width: '100vw', height: '100vh', padding: '4px',
        background: 'transparent', boxSizing: 'border-box',
      }}>
      <div className="prism-grid-bg" style={{
        display: 'flex', width: '100%', height: '100%', overflow: 'hidden',
        background: 'var(--bg-primary)', color: 'var(--text-primary)',
        borderRadius: '10px',
        border: '1px solid rgba(0, 0, 0, 0.12)',
        boxShadow: '0 0 0 1px rgba(0,0,0,0.06), 0 2px 8px rgba(0,0,0,0.10), 0 4px 20px rgba(0,0,0,0.06)',
      }}>
        {/* Sidebar */}
        {!windowMode.widgetMode && !windowMode.barMode && (
          <AppSidebar />
        )}

        {/* Content area */}
        <main style={{
          flex: 1, display: 'flex', flexDirection: 'column',
          overflow: 'hidden', position: 'relative',
          minWidth: 0,
        }}>
          {/* Drag region — transparent, grid shows through */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'flex-end',
            height: '2rem', flexShrink: 0,
            WebkitAppRegion: 'drag',
          } as React.CSSProperties}>
            {/* Window controls — discrete gray dots, minimal footprint */}
            <div style={{
              display: 'flex', alignItems: 'center', gap: '0.375rem',
              padding: '0 0.75rem',
              WebkitAppRegion: 'no-drag',
            } as React.CSSProperties}>
              <button
                onClick={() => window.prism.window.minimize()}
                style={{
                  width: '0.75rem', height: '0.75rem', borderRadius: '50%',
                  border: '1px solid var(--border-subtle)', background: 'transparent',
                  cursor: 'pointer', padding: 0, display: 'flex',
                  alignItems: 'center', justifyContent: 'center',
                  opacity: 0.4, transition: 'opacity 150ms, background 150ms',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.opacity = '0.8'; e.currentTarget.style.background = 'var(--text-tertiary)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.opacity = '0.4'; e.currentTarget.style.background = 'transparent'; }}
                title="Minimize"
              />
              <button
                onClick={() => window.prism.window.maximize()}
                style={{
                  width: '0.75rem', height: '0.75rem', borderRadius: '50%',
                  border: '1px solid var(--border-subtle)', background: 'transparent',
                  cursor: 'pointer', padding: 0, display: 'flex',
                  alignItems: 'center', justifyContent: 'center',
                  opacity: 0.4, transition: 'opacity 150ms, background 150ms',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.opacity = '0.8'; e.currentTarget.style.background = 'var(--text-tertiary)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.opacity = '0.4'; e.currentTarget.style.background = 'transparent'; }}
                title="Maximize"
              />
              <button
                onClick={() => window.prism.window.close()}
                style={{
                  width: '0.75rem', height: '0.75rem', borderRadius: '50%',
                  border: '1px solid var(--border-subtle)', background: 'transparent',
                  cursor: 'pointer', padding: 0, display: 'flex',
                  alignItems: 'center', justifyContent: 'center',
                  opacity: 0.4, transition: 'opacity 150ms, background 150ms',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.opacity = '0.8'; e.currentTarget.style.background = '#c42b1c'; }}
                onMouseLeave={(e) => { e.currentTarget.style.opacity = '0.4'; e.currentTarget.style.background = 'transparent'; }}
                title="Close"
              />
            </div>
          </div>

          <ViewRouter
            view={view}
            setView={setView}
            transcript={listening.transcript}
            suggestions={analyst.suggestions}
            currentStreaming={coordinator.currentStreaming}
            isStreaming={coordinator.isStreaming}
            thinkingText={coordinator.thinkingText}
            agentStatus={coordinator.agentStatus}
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
            onToggleListening={handleToggleListening}
            digestText={digest.digestText}
            isDigesting={digest.isDigesting}
            digestPipeline={digest.digestPipeline}
            onDigestBack={handleDigestBack}
            handleSettingsSaved={handleSettingsSaved}
            meetingPhase={meeting.meetingPhase}
            meetingPrep={meeting.meetingPrep}
            meetingDebrief={meeting.meetingDebrief}
            meetingInfo={meeting.meetingInfo}
            meetingStartedAt={meeting.meetingStartedAt}
            coachingCards={meeting.coachingCards}
            onDismissCoachingCard={meeting.dismissCoachingCard}
            onStartMeeting={meeting.handleStartMeeting}
            onEndMeeting={meeting.handleEndMeeting}
            onClearMeeting={meeting.handleClearMeeting}
            errors={errors}
            dismissError={dismissError}
          />

          {/* Panel toggle FABs — always visible */}
          {view !== 'settings' && (
            <div style={{
              position: 'fixed', bottom: '1.5rem',
              right: (chatPanelOpen || subprocessPanelOpen) ? '24rem' : '1.5rem',
              display: 'flex', flexDirection: 'column', gap: '0.75rem',
              transition: 'right var(--duration-normal) var(--ease-default)',
              zIndex: 40,
            }}>
              {/* Subprocess panel toggle */}
              {subprocesses.subprocesses.length > 0 && (
                <button
                  onClick={() => { setSubprocessPanelOpen(p => !p); if (!subprocessPanelOpen) setChatPanelOpen(false); }}
                  title="Toggle subprocess sessions"
                  style={{
                    width: '3rem', height: '3rem', borderRadius: '50%',
                    background: subprocessPanelOpen ? 'var(--text-tertiary)' : '#C4944B',
                    color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: '1rem', fontWeight: 600, border: 'none', cursor: 'pointer',
                    boxShadow: 'var(--shadow-lg)', position: 'relative',
                  }}
                >
                  {subprocessPanelOpen ? '\u{2715}' : '\u{2699}'}
                  {subprocesses.hasActive && !subprocessPanelOpen && (
                    <span style={{
                      position: 'absolute', top: '-2px', right: '-2px',
                      width: '10px', height: '10px', borderRadius: '50%',
                      background: '#6B8F71', border: '2px solid var(--bg-primary)',
                      animation: 'pulse 2s infinite',
                    }} />
                  )}
                </button>
              )}
              {/* Chat panel toggle */}
              <button
                onClick={() => { setChatPanelOpen(p => !p); if (!chatPanelOpen) setSubprocessPanelOpen(false); }}
                title="Toggle chat panel"
                style={{
                  width: '3rem', height: '3rem', borderRadius: '50%',
                  background: chatPanelOpen ? 'var(--text-tertiary)' : 'var(--accent-primary)',
                  color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: '1.125rem', fontWeight: 600,
                  border: 'none', cursor: 'pointer',
                  boxShadow: 'var(--shadow-lg)',
                }}
              >
                {chatPanelOpen ? '\u{2715}' : '\u{1F4AC}'}
              </button>
            </div>
          )}
        </main>

        {/* Slide-out Subprocess Panel */}
        {subprocessPanelOpen && (
          <SubprocessPanel
            subprocesses={subprocesses.subprocesses}
            activeId={subprocesses.activeId}
            onSetActive={subprocesses.setActiveId}
            onSendMessage={subprocesses.sendMessage}
            onKill={subprocesses.kill}
            onDismiss={subprocesses.dismiss}
            onClose={() => setSubprocessPanelOpen(false)}
          />
        )}

        {/* Slide-out Chat Panel */}
        {chatPanelOpen && (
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

              {/* Streaming thinking + response */}
              {coordinator.isChatStreaming && (coordinator.thinkingText || coordinator.chatStreaming) && (
                <>
                  {/* Live thinking — expandable */}
                  {coordinator.thinkingText && (
                    <StreamingThinkingBlock text={coordinator.thinkingText} />
                  )}
                  {/* Streaming text */}
                  {coordinator.chatStreaming && (
                    <div className="bubble-ai ai-text" style={{ opacity: 0.9 }}>
                      <div dangerouslySetInnerHTML={{ __html: renderMarkdown(coordinator.chatStreaming) }} />
                    </div>
                  )}
                </>
              )}

              {/* Bare thinking indicator (no text yet) */}
              {coordinator.isChatStreaming && !coordinator.chatStreaming && !coordinator.thinkingText && (
                <div className="ui-text" style={{
                  fontSize: '0.6875rem', color: 'var(--text-tertiary)',
                  fontStyle: 'italic', padding: '0 var(--space-xs)',
                }}>
                  Thinking...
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
      </div>
    </PrismProvider>
  );
}
