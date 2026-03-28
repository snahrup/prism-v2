/**
 * ListeningView — Primary command center view.
 *
 * Hero listening header with live status, segmented mode selector,
 * resizable chat + right-panel layout. Claude Cowork design system.
 */
import { useState, useRef, useEffect, useCallback } from 'react';
import type { TranscriptEntry, ChatMessage, AssistantMode, ChatPayload } from '@shared/types';
import { renderMarkdown } from '../lib/markdown';
import { ChatInput } from '../components/ChatInput';
import { ChatMessageBubble } from '../components/ChatMessageBubble';
import { Mic, MicOff, ChevronDown, ChevronRight } from 'lucide-react';
import { AgentSessionsPanel } from '../components/AgentSessionsPanel';

// Stable ID generator for insights — avoids index-based keys
let insightIdCounter = 0;
function nextInsightId(): string {
  return `insight-${++insightIdCounter}-${Date.now()}`;
}

// ── Types ──────────────────────────────────────────────────

interface Props {
  transcript: TranscriptEntry[];
  suggestions: string[];
  currentStreaming: string;
  isStreaming: boolean;
  thinkingText: string;
  agentStatus: string;
  chatMessages: ChatMessage[];
  chatStreaming: string;
  isChatStreaming: boolean;
  mode: AssistantMode;
  setMode: (m: AssistantMode) => void;
  isListening: boolean;
  onChat: (input: ChatPayload | string) => void;
  wordCount: number;
  onToggleListening?: () => void;
}

type RightTab = 'feed' | 'tasks' | 'jira' | 'agents';

interface MiniTask {
  id: string;
  title: string;
  status: string;
  priority: string;
  updatedAt: number;
}

// ── Mode config ───────────────────────────────────────────

const MODES: { value: AssistantMode; label: string }[] = [
  { value: 'proactive', label: 'Proactive' },
  { value: 'attentive', label: 'Attentive' },
  { value: 'laid-back', label: 'Laid Back' },
  { value: 'meeting', label: 'Meeting' },
  { value: 'focus', label: 'Focus' },
];

// ── Helpers ───────────────────────────────────────────────

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  return `${Math.floor(diff / 3_600_000)}h ago`;
}

// ── Inline keyframes (scoped to this view) ────────────────

const scopedStyles = `
@keyframes listening-pulse {
  0%, 100% { opacity: 1; transform: scale(1); box-shadow: 0 0 0 0 color-mix(in srgb, var(--accent-success) 40%, transparent); }
  50% { opacity: 0.85; transform: scale(1.15); box-shadow: 0 0 0 6px color-mix(in srgb, var(--accent-success) 0%, transparent); }
}
@keyframes breathing-glow {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}
@keyframes insight-stream {
  0%, 100% { border-left-color: var(--accent-primary); }
  50% { border-left-color: color-mix(in srgb, var(--accent-primary) 40%, transparent); }
}
`;

// ── Component ──────────────────────────────────────────────

export function ListeningView({
  transcript, suggestions, currentStreaming, isStreaming,
  thinkingText, agentStatus, chatMessages, chatStreaming,
  isChatStreaming, mode, setMode,
  isListening, onChat, wordCount, onToggleListening,
}: Props) {
  const chatEndRef = useRef<HTMLDivElement>(null);
  const transcriptEndRef = useRef<HTMLDivElement>(null);
  const feedEndRef = useRef<HTMLDivElement>(null);

  // Layout state
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [chatPanelWidth, setChatPanelWidth] = useState(500);
  const [rightTab, setRightTab] = useState<RightTab>('feed');
  const [miniTasks, setMiniTasks] = useState<MiniTask[]>([]);

  // Resize state
  const resizingRef = useRef(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(0);

  // Mounted ref — guards against setState after unmount
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Timer only counts while listening
  const [listeningSecs, setListeningSecs] = useState(0);
  useEffect(() => {
    if (!isListening) return;
    const iv = setInterval(() => {
      if (mountedRef.current) setListeningSecs(s => s + 1);
    }, 1000);
    return () => clearInterval(iv);
  }, [isListening]);
  const mins = Math.floor(listeningSecs / 60);
  const secs = listeningSecs % 60;

  // Auto-scroll chat
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages.length, chatStreaming]);

  // Auto-scroll feed when new insights arrive
  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [suggestions.length, currentStreaming]);

  // Auto-scroll transcript
  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript.length]);

  // Auto-open right panel + switch to Feed when first insight arrives
  const feedAutoOpened = useRef(false);
  useEffect(() => {
    if (suggestions.length > 0 && !feedAutoOpened.current) {
      feedAutoOpened.current = true;
      setRightPanelOpen(true);
      setRightTab('feed');
    }
  }, [suggestions.length]);

  // Auto-open transcript when first content arrives (one-shot)
  const transcriptAutoOpened = useRef(false);
  useEffect(() => {
    if (transcript.length > 0 && !transcriptAutoOpened.current) {
      transcriptAutoOpened.current = true;
      setTranscriptOpen(true);
    }
  }, [transcript.length]);

  // Load mini tasks + subscribe to new task events
  useEffect(() => {
    let disposed = false;

    window.prism.tasks.getAll().then((tasks: unknown) => {
      if (disposed) return;
      if (Array.isArray(tasks)) {
        setMiniTasks(tasks.slice(0, 20).map((t: any) => ({
          id: t.id ?? `task-${Date.now()}`,
          title: t.title ?? '(untitled)',
          status: t.status || 'inbox',
          priority: t.priority || 'medium',
          updatedAt: t.updatedAt || Date.now(),
        })));
      }
    }).catch((err: unknown) => {
      console.warn('[ListeningView] Failed to load tasks:', err);
    });

    const unsub = window.prism.tasks.onNew((task: unknown) => {
      if (disposed) return;
      const t = task as any;
      setMiniTasks(prev => [{
        id: t.id ?? `task-${Date.now()}`,
        title: t.title ?? '(untitled)',
        status: t.status || 'inbox',
        priority: t.priority || 'medium',
        updatedAt: Date.now(),
      }, ...prev].slice(0, 20));
    });

    return () => {
      disposed = true;
      if (typeof unsub === 'function') unsub();
    };
  }, []);

  // Resize handlers — stores cleanup so unmount can remove listeners mid-drag
  const resizeCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      // Clean up any in-progress drag on unmount
      resizeCleanupRef.current?.();
    };
  }, []);

  const handleResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    resizingRef.current = true;
    startXRef.current = e.clientX;
    startWidthRef.current = chatPanelWidth;

    const onMove = (ev: MouseEvent) => {
      if (!resizingRef.current) return;
      const delta = ev.clientX - startXRef.current;
      const newWidth = Math.max(300, Math.min(900, startWidthRef.current + delta));
      setChatPanelWidth(newWidth);
    };
    const onUp = () => {
      resizingRef.current = false;
      resizeCleanupRef.current = null;
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };

    // Store cleanup for unmount safety
    resizeCleanupRef.current = () => {
      resizingRef.current = false;
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };

    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }, [chatPanelWidth]);

  const hasConversation = chatMessages.length > 0 || suggestions.length > 0 || isChatStreaming;
  const hasTranscript = transcript.length > 0;

  // Stable IDs for suggestion insights — avoids index-based keys
  const insightIdsRef = useRef<Map<string, string>>(new Map());
  const suggestionsWithIds = suggestions.slice(-10).map((s) => {
    let id = insightIdsRef.current.get(s);
    if (!id) {
      id = nextInsightId();
      insightIdsRef.current.set(s, id);
    }
    return { id, text: s };
  });

  // Task grouping
  const activeTasks = miniTasks.filter(t => t.status === 'active' || t.status === 'in-progress');
  const inboxTasks = miniTasks.filter(t => t.status === 'inbox' || t.status === 'pending');
  const doneTasks = miniTasks.filter(t => t.status === 'done' || t.status === 'completed');

  // Right panel tab config
  const rightTabs: { id: RightTab; label: string; count: number }[] = [
    { id: 'feed', label: 'Feed', count: suggestions.length },
    { id: 'tasks', label: 'Tasks', count: 0 },
    { id: 'jira', label: 'Jira', count: 0 },
    { id: 'agents', label: 'Agents', count: 0 },
  ];

  return (
    <div className="prism-grid-bg gs-page-enter flex flex-col h-full" style={{ flex: 1, minHeight: 0, padding: '1.25rem 1.5rem 0' }}>

      {/* Scoped keyframes */}
      <style>{scopedStyles}</style>

      {/* ══════ HERO HEADER ══════ */}
      <div className="gs-hero-enter shrink-0" style={{
        display: 'flex', alignItems: 'center', gap: '1rem',
        paddingBottom: '0.75rem', marginBottom: '0.75rem',
        borderBottom: '1px solid var(--border-subtle)',
        '--i': 0,
      } as React.CSSProperties}>

        {/* Left: Listening toggle — hero element */}
        {onToggleListening && (
          <button
            onClick={onToggleListening}
            className="flex items-center gap-2.5"
            style={{
              padding: '0.5rem 1rem', borderRadius: 'var(--radius-md)',
              background: isListening
                ? 'color-mix(in srgb, var(--accent-success) 12%, transparent)'
                : 'var(--bg-tertiary)',
              border: `1px solid ${isListening
                ? 'color-mix(in srgb, var(--accent-success) 30%, transparent)'
                : 'var(--border-subtle)'}`,
              cursor: 'pointer', fontSize: '0.8125rem', fontWeight: 600,
              color: isListening ? 'var(--accent-success)' : 'var(--text-tertiary)',
              fontFamily: 'var(--font-ui)',
              transition: 'all var(--duration-normal) var(--ease-default)',
            }}
          >
            {/* Glowing dot when active */}
            <span style={{
              width: '10px', height: '10px', borderRadius: '50%',
              background: isListening ? 'var(--accent-success)' : 'var(--text-tertiary)',
              display: 'inline-block', flexShrink: 0,
              animation: isListening ? 'listening-pulse 2s ease-in-out infinite' : 'none',
            }} />
            {isListening ? <Mic size={15} /> : <MicOff size={15} />}
            {isListening ? 'Listening' : 'Paused'}
          </button>
        )}

        {/* Center: Stats cluster */}
        <div className="flex items-center gap-5 mono-text" style={{ fontSize: '0.8125rem' }}>
          {/* Timer — dominant */}
          <span style={{
            color: 'var(--text-primary)', fontWeight: 600,
            fontSize: '1.25rem', fontVariantNumeric: 'tabular-nums',
            letterSpacing: '-0.01em',
          }}>
            {mins}:{secs.toString().padStart(2, '0')}
          </span>

          {/* Divider */}
          <span style={{ width: '1px', height: '20px', background: 'var(--border-default)' }} />

          {/* Word count */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.0625rem' }}>
            <span style={{
              color: 'var(--text-primary)', fontWeight: 600,
              fontVariantNumeric: 'tabular-nums', fontSize: '0.875rem',
            }}>{wordCount}</span>
            <span style={{ color: 'var(--text-tertiary)', fontSize: '0.5625rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>words</span>
          </div>

          {/* Divider */}
          <span style={{ width: '1px', height: '20px', background: 'var(--border-default)' }} />

          {/* Insight count */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.0625rem' }}>
            <span style={{
              color: 'var(--text-primary)', fontWeight: 600,
              fontVariantNumeric: 'tabular-nums', fontSize: '0.875rem',
            }}>{suggestions.length}</span>
            <span style={{ color: 'var(--text-tertiary)', fontSize: '0.5625rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>insights</span>
          </div>

          {/* Agent status — animated */}
          {agentStatus && (
            <>
              <span style={{ width: '1px', height: '20px', background: 'var(--border-default)' }} />
              <span style={{
                color: 'var(--accent-primary)', fontSize: '0.75rem', fontWeight: 500,
                animation: 'breathing-glow 2s ease-in-out infinite',
              }}>
                {agentStatus}
              </span>
            </>
          )}
        </div>

        {/* Right: Panel toggles */}
        <div className="flex items-center gap-2" style={{ marginLeft: 'auto' }}>
          {hasTranscript && (
            <button
              onClick={() => setTranscriptOpen(p => !p)}
              className="flex items-center gap-1"
              style={{
                padding: '0.3125rem 0.625rem', borderRadius: 'var(--radius-sm)',
                fontSize: '0.6875rem', fontWeight: 500, cursor: 'pointer',
                background: transcriptOpen ? 'color-mix(in srgb, var(--accent-primary) 10%, transparent)' : 'var(--bg-tertiary)',
                color: transcriptOpen ? 'var(--accent-primary)' : 'var(--text-secondary)',
                border: `1px solid ${transcriptOpen ? 'color-mix(in srgb, var(--accent-primary) 25%, transparent)' : 'var(--border-subtle)'}`,
                fontFamily: 'var(--font-ui)',
                transition: 'all var(--duration-fast) var(--ease-default)',
              }}
            >
              {transcriptOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              Transcript
            </button>
          )}
          <button
            onClick={() => setRightPanelOpen(p => !p)}
            style={{
              padding: '0.3125rem 0.625rem', borderRadius: 'var(--radius-sm)',
              fontSize: '0.6875rem', fontWeight: 500, cursor: 'pointer',
              background: rightPanelOpen ? 'color-mix(in srgb, var(--accent-primary) 10%, transparent)' : 'var(--bg-tertiary)',
              color: rightPanelOpen ? 'var(--accent-primary)' : 'var(--text-secondary)',
              border: `1px solid ${rightPanelOpen ? 'color-mix(in srgb, var(--accent-primary) 25%, transparent)' : 'var(--border-subtle)'}`,
              fontFamily: 'var(--font-ui)',
              transition: 'all var(--duration-fast) var(--ease-default)',
            }}
          >
            {rightPanelOpen ? 'Panels' : `Panels${suggestions.length > 0 ? ` (${suggestions.length})` : ''}`}
          </button>
        </div>
      </div>

      {/* ══════ MODE SELECTOR (Segmented Control) ══════ */}
      <div className="gs-hero-enter shrink-0" style={{
        display: 'inline-flex', alignItems: 'center',
        background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)',
        padding: '3px', marginBottom: '0.75rem', alignSelf: 'flex-start',
        border: '1px solid var(--border-subtle)',
        '--i': 1,
      } as React.CSSProperties}>
        {MODES.map((m) => {
          const active = mode === m.value;
          return (
            <button
              key={m.value}
              onClick={() => setMode(m.value)}
              style={{
                padding: '0.3125rem 0.75rem', borderRadius: 'var(--radius-sm)',
                fontSize: '0.6875rem', fontWeight: active ? 600 : 500, cursor: 'pointer',
                background: active ? 'var(--accent-primary)' : 'transparent',
                color: active ? 'var(--text-inverse)' : 'var(--text-secondary)',
                border: 'none',
                fontFamily: 'var(--font-ui)',
                transition: 'all var(--duration-fast) var(--ease-default)',
                position: 'relative',
              }}
            >
              {m.label}
            </button>
          );
        })}
      </div>

      {/* ══════ COLLAPSIBLE TRANSCRIPT ══════ */}
      {transcriptOpen && hasTranscript && (
        <div className="gs-stagger-card shrink-0" style={{
          maxHeight: '8rem', overflowY: 'auto',
          padding: '0.625rem 0.875rem',
          marginBottom: '0.75rem',
          background: 'var(--bg-secondary)',
          borderRadius: 'var(--radius-md)',
          border: '1px solid var(--border-subtle)',
          position: 'relative',
          '--i': 0,
        } as React.CSSProperties}>
          {/* LIVE label */}
          <div style={{
            position: 'sticky', top: 0, display: 'flex', alignItems: 'center', gap: '0.375rem',
            marginBottom: '0.375rem', zIndex: 1,
          }}>
            <span style={{
              width: '6px', height: '6px', borderRadius: '50%',
              background: isListening ? 'var(--accent-success)' : 'var(--text-tertiary)',
              animation: isListening ? 'listening-pulse 2s ease-in-out infinite' : 'none',
              display: 'inline-block',
            }} />
            <span style={{
              fontSize: '0.5625rem', fontWeight: 700, textTransform: 'uppercase',
              letterSpacing: '0.08em', color: isListening ? 'var(--accent-success)' : 'var(--text-tertiary)',
              fontFamily: 'var(--font-ui)',
            }}>
              {isListening ? 'Live Transcript' : 'Transcript (Paused)'}
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
            {transcript.filter(e => e.isFinal).slice(-15).map((entry, i) => (
              <div key={entry.id} className="flex gap-2 items-baseline gs-stagger-row" style={{ fontSize: '0.75rem', '--i': Math.min(i, 14) } as React.CSSProperties}>
                <span className="mono-text" style={{ color: 'var(--text-tertiary)', flexShrink: 0, fontSize: '0.625rem' }}>
                  {new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
                <span style={{
                  color: entry.speaker === 'User' ? 'var(--accent-primary)' : 'var(--text-secondary)',
                  fontWeight: 500, flexShrink: 0,
                }}>{entry.speaker}:</span>
                <span style={{ color: 'var(--text-primary)', lineHeight: 1.5 }}>
                  {entry.text}
                </span>
              </div>
            ))}
            {transcript.filter(e => !e.isFinal).map((entry) => (
              <div key={entry.id} style={{ opacity: 0.4, fontStyle: 'italic', fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
                {entry.speaker}: {entry.text}
              </div>
            ))}
            <div ref={transcriptEndRef} />
          </div>
        </div>
      )}

      {/* ══════ MAIN PANELS ══════ */}
      <div className="flex gap-4 flex-1 min-h-0">

        {/* ── LEFT: Chat + Insights ── */}
        <div style={{
          width: rightPanelOpen ? `${chatPanelWidth}px` : undefined,
          flex: rightPanelOpen ? 'none' : 1,
          display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0,
        }}>
          {/* Messages area */}
          <div className="flex-1 min-h-0 overflow-y-auto" style={{ paddingRight: '0.5rem' }}>
            {/* Empty state */}
            {!hasConversation && (
              <div className="flex items-center justify-center h-full">
                <div className="gs-float" style={{ textAlign: 'center', maxWidth: '26rem' }}>
                  <h2 className="ui-text" style={{
                    fontSize: '1.125rem', fontWeight: 600, color: 'var(--text-primary)',
                    marginBottom: '0.375rem',
                  }}>
                    What can I help with?
                  </h2>
                  <p className="ai-text" style={{
                    fontSize: '0.8125rem', color: 'var(--text-tertiary)',
                    lineHeight: 1.75, marginBottom: '1.5rem',
                  }}>
                    Ask anything, or start listening to capture ambient audio.
                  </p>
                  <div className="flex flex-wrap gap-2.5 justify-center">
                    {[
                      'What meetings do I have today?',
                      'Check my Jira board',
                      'Draft an email to...',
                      'Summarize recent activity',
                    ].map((prompt, i) => (
                      <button
                        key={prompt}
                        className="gs-stagger-card"
                        onClick={() => onChat({ text: prompt })}
                        style={{
                          padding: '0.5rem 0.875rem', borderRadius: 'var(--radius-md)',
                          background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)',
                          color: 'var(--text-secondary)', fontSize: '0.75rem',
                          cursor: 'pointer', fontFamily: 'var(--font-ui)', fontWeight: 500,
                          transition: 'all var(--duration-normal) var(--ease-default)',
                          '--i': i,
                        } as React.CSSProperties}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.borderColor = 'var(--accent-primary)';
                          e.currentTarget.style.color = 'var(--accent-primary)';
                          e.currentTarget.style.background = 'color-mix(in srgb, var(--accent-primary) 5%, var(--bg-elevated))';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.borderColor = 'var(--border-subtle)';
                          e.currentTarget.style.color = 'var(--text-secondary)';
                          e.currentTarget.style.background = 'var(--bg-elevated)';
                        }}
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Chat messages */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.625rem' }}>
              {chatMessages.map((msg, i) => (
                <ChatMessageBubble
                  key={msg.id}
                  message={msg}
                  showRetry={msg.role === 'assistant' && i === chatMessages.length - 1}
                />
              ))}

              {/* Streaming response */}
              {isChatStreaming && chatStreaming && (
                <div style={{
                  padding: '0.75rem',
                  background: 'var(--bg-secondary)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-subtle)',
                }}>
                  <div className="ai-text" style={{ fontSize: '0.8125rem', lineHeight: 1.75 }}
                    dangerouslySetInnerHTML={{ __html: renderMarkdown(chatStreaming) }}
                  />
                </div>
              )}

              {/* Thinking */}
              {isChatStreaming && !chatStreaming && (
                <div className="flex items-center gap-3" style={{
                  padding: '0.75rem',
                  background: 'var(--bg-secondary)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-subtle)',
                }}>
                  <div style={{
                    width: '1.25rem', height: '1.25rem', borderRadius: '50%',
                    background: 'var(--accent-primary)', display: 'flex',
                    alignItems: 'center', justifyContent: 'center',
                    color: 'var(--text-inverse)', fontSize: '0.5rem', fontWeight: 700,
                  }}>P</div>
                  <span className="ui-text" style={{
                    fontSize: '0.75rem', color: 'var(--text-tertiary)',
                    animation: 'breathing-glow 1.5s ease-in-out infinite',
                  }}>
                    {thinkingText ? 'Reasoning...' : 'Thinking...'}
                  </span>
                </div>
              )}

              <div ref={chatEndRef} />
            </div>
          </div>

          {/* Chat input — lifted with breathing room */}
          <div style={{ padding: '0.75rem 0 1.25rem' }}>
            <div style={{
              borderRadius: 'var(--radius-lg)',
              border: '1px solid var(--border-default)',
              background: 'var(--bg-elevated)',
            }}>
              <ChatInput
                onSubmit={onChat}
                placeholder="Ask Prism anything..."
                disabled={isChatStreaming}
              />
            </div>
          </div>
        </div>

        {/* ── RESIZE HANDLE ── */}
        {rightPanelOpen && (
          <div
            onMouseDown={handleResizeStart}
            style={{
              width: '3px', cursor: 'col-resize', flexShrink: 0,
              background: 'transparent', borderRadius: '2px',
              transition: 'background var(--duration-fast)',
            }}
            onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--accent-primary)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
          />
        )}

        {/* ── RIGHT: Side Panels ── */}
        {rightPanelOpen && (
          <div className="flex flex-col" style={{
            flex: 1, minWidth: 0, minHeight: 0, overflow: 'hidden',
            background: 'var(--bg-secondary)',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-subtle)',
          }}>
            {/* Tab bar — underline style */}
            <div style={{
              display: 'flex', alignItems: 'center', gap: '0.25rem',
              padding: '0 0.75rem',
              borderBottom: '1px solid var(--border-subtle)',
            }}>
              {rightTabs.map((tab) => {
                const active = rightTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setRightTab(tab.id)}
                    style={{
                      padding: '0.625rem 0.5rem',
                      fontSize: '0.8125rem', fontWeight: active ? 600 : 400,
                      cursor: 'pointer',
                      background: 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-tertiary)',
                      border: 'none', fontFamily: 'var(--font-ui)',
                      borderBottom: active ? '2.5px solid var(--accent-primary)' : '2.5px solid transparent',
                      marginBottom: '-1px',
                      transition: 'all var(--duration-fast) var(--ease-default)',
                      display: 'flex', alignItems: 'center', gap: '0.375rem',
                    }}
                  >
                    {tab.label}
                    {tab.count > 0 && (
                      <span style={{
                        fontSize: '0.625rem',
                        background: active
                          ? 'color-mix(in srgb, var(--accent-primary) 15%, transparent)'
                          : 'color-mix(in srgb, var(--text-tertiary) 15%, transparent)',
                        color: active ? 'var(--accent-primary)' : 'var(--text-tertiary)',
                        borderRadius: 'var(--radius-sm)', padding: '0.0625rem 0.3125rem',
                        fontVariantNumeric: 'tabular-nums', fontWeight: 600,
                      }}>
                        {tab.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Tab content */}
            <div className="flex-1 overflow-y-auto" style={{ padding: '0.75rem' }}>
              {rightTab === 'feed' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {suggestions.length === 0 && !isStreaming && (
                    <p className="ai-text" style={{
                      fontSize: '0.8125rem', color: 'var(--text-tertiary)',
                      fontStyle: 'italic', textAlign: 'center', padding: '2rem 0',
                    }}>
                      Insights will stream here as Prism analyzes your conversation.
                    </p>
                  )}

                  {/* Past insights — newest at bottom */}
                  {suggestionsWithIds.map((item, i) => (
                    <div key={item.id} className="gs-stagger-card" style={{
                      padding: '0.625rem 0.75rem',
                      borderLeft: '3px solid var(--accent-secondary)',
                      background: 'var(--bg-elevated)',
                      borderRadius: `0 var(--radius-sm) var(--radius-sm) 0`,
                      '--i': Math.min(i, 14),
                      position: 'relative',
                    } as React.CSSProperties}>
                      <div style={{
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                        marginBottom: '0.25rem',
                      }}>
                        <span style={{
                          fontSize: '0.5625rem', fontWeight: 600, color: 'var(--accent-secondary)',
                          textTransform: 'uppercase', letterSpacing: '0.05em',
                        }}>Insight</span>
                        <span className="mono-text" style={{
                          fontSize: '0.5625rem', color: 'var(--text-tertiary)',
                        }}>
                          {new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div className="ai-text" style={{ fontSize: '0.8125rem', lineHeight: 1.75 }}
                        dangerouslySetInnerHTML={{ __html: renderMarkdown(item.text) }}
                      />
                    </div>
                  ))}

                  {/* Currently streaming insight */}
                  {isStreaming && currentStreaming && (
                    <div style={{
                      padding: '0.625rem 0.75rem',
                      borderLeft: '3px solid var(--accent-primary)',
                      background: 'var(--bg-elevated)',
                      borderRadius: `0 var(--radius-sm) var(--radius-sm) 0`,
                      animation: 'insight-stream 2s ease-in-out infinite',
                    }}>
                      <div style={{
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                        marginBottom: '0.25rem',
                      }}>
                        <span style={{
                          fontSize: '0.5625rem', fontWeight: 600, color: 'var(--accent-primary)',
                          textTransform: 'uppercase', letterSpacing: '0.05em',
                        }}>New Insight</span>
                        <span className="mono-text" style={{
                          fontSize: '0.5625rem', color: 'var(--text-tertiary)',
                        }}>now</span>
                      </div>
                      <div className="ai-text" style={{ fontSize: '0.8125rem', lineHeight: 1.75 }}
                        dangerouslySetInnerHTML={{ __html: renderMarkdown(currentStreaming) }}
                      />
                    </div>
                  )}

                  <div ref={feedEndRef} />
                </div>
              )}

              {rightTab === 'tasks' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {miniTasks.length === 0 && (
                    <p className="ai-text" style={{
                      fontSize: '0.8125rem', color: 'var(--text-tertiary)',
                      fontStyle: 'italic', textAlign: 'center', padding: '2rem 0',
                    }}>
                      No tasks yet. They'll appear as Prism extracts them from conversations.
                    </p>
                  )}
                  {activeTasks.length > 0 && (
                    <>
                      <SectionLabel accentColor="var(--accent-success)">Active ({activeTasks.length})</SectionLabel>
                      {activeTasks.map(t => <MiniTaskRow key={t.id} task={t} />)}
                    </>
                  )}
                  {inboxTasks.length > 0 && (
                    <>
                      <SectionLabel accentColor="var(--accent-info)">Inbox ({inboxTasks.length})</SectionLabel>
                      {inboxTasks.map(t => <MiniTaskRow key={t.id} task={t} />)}
                    </>
                  )}
                  {doneTasks.length > 0 && (
                    <>
                      <SectionLabel accentColor="var(--text-tertiary)">Done ({doneTasks.length})</SectionLabel>
                      {doneTasks.slice(0, 5).map(t => <MiniTaskRow key={t.id} task={t} />)}
                    </>
                  )}
                </div>
              )}

              {rightTab === 'jira' && (
                <MiniJiraPanel />
              )}

              {rightTab === 'agents' && (
                <AgentSessionsPanel />
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Sub-components ──────────────────────────────────────────

function SectionLabel({ children, accentColor }: { children: React.ReactNode; accentColor?: string }) {
  return (
    <h4 style={{
      fontSize: '0.625rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em',
      color: 'var(--text-tertiary)', marginBottom: '0.125rem', marginTop: '0.375rem',
      paddingLeft: '0.5rem',
      borderLeft: `3px solid ${accentColor || 'var(--accent-secondary)'}`,
      lineHeight: 1.4,
      fontFamily: 'var(--font-ui)',
    }}>
      {children}
    </h4>
  );
}

// ── Mini Jira Panel ────────────────────────────────────────

const PRISM_API = 'http://localhost:3788/api';

interface MiniJiraIssue {
  key: string;
  summary: string;
  status: { name: string };
  priority?: { name: string };
  assignee?: { displayName: string };
  updated: string;
}

let _jiraToken: string | null = null;
async function getJiraHeaders(): Promise<Record<string, string>> {
  if (!_jiraToken) {
    try { _jiraToken = await (window as any).prism.api.getToken(); } catch {}
  }
  return _jiraToken
    ? { 'Authorization': `Bearer ${_jiraToken}`, 'Content-Type': 'application/json' }
    : { 'Content-Type': 'application/json' };
}

function MiniJiraPanel() {
  const [issues, setIssues] = useState<MiniJiraIssue[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchIssues = useCallback(async () => {
    try {
      const headers = await getJiraHeaders();
      const jql = 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC';
      const res = await fetch(`${PRISM_API}/jira/search?jql=${encodeURIComponent(jql)}&maxResults=20`, { headers });
      if (!res.ok) {
        if (res.status === 503) { setError('Jira not configured'); setLoading(false); return; }
        throw new Error(`HTTP ${res.status}`);
      }
      const json = await res.json();
      const data = json?.data ?? json;
      const list = data?.issues ?? (Array.isArray(data) ? data : []);
      setIssues(list);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to fetch');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchIssues();
    const iv = setInterval(() => { if (!document.hidden) fetchIssues(); }, 60_000);
    return () => clearInterval(iv);
  }, [fetchIssues]);

  if (loading) {
    return <p className="ai-text" style={{ fontSize: '0.8125rem', color: 'var(--text-tertiary)', fontStyle: 'italic', textAlign: 'center', padding: '2rem 0' }}>Loading Jira issues...</p>;
  }

  if (error) {
    return <p className="ai-text" style={{ fontSize: '0.8125rem', color: 'var(--text-tertiary)', fontStyle: 'italic', textAlign: 'center', padding: '2rem 0' }}>{error}</p>;
  }

  if (issues.length === 0) {
    return <p className="ai-text" style={{ fontSize: '0.8125rem', color: 'var(--text-tertiary)', fontStyle: 'italic', textAlign: 'center', padding: '2rem 0' }}>No open issues assigned to you.</p>;
  }

  // Group by status
  const grouped = new Map<string, MiniJiraIssue[]>();
  for (const issue of issues) {
    const status = issue.status?.name ?? 'Unknown';
    if (!grouped.has(status)) grouped.set(status, []);
    grouped.get(status)!.push(issue);
  }

  const priorityColor: Record<string, string> = {
    Highest: 'var(--accent-error)',
    High: 'var(--accent-error)',
    Medium: 'var(--accent-primary)',
    Low: 'var(--text-tertiary)',
    Lowest: 'var(--text-tertiary)',
  };

  // Map status names to accent colors for section labels
  const statusAccent: Record<string, string> = {
    'In Progress': 'var(--accent-info)',
    'To Do': 'var(--accent-warning)',
    'In Review': 'var(--accent-secondary)',
    'Backlog': 'var(--text-tertiary)',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      {[...grouped.entries()].map(([status, items]) => (
        <div key={status}>
          <SectionLabel accentColor={statusAccent[status] || 'var(--accent-secondary)'}>{status} ({items.length})</SectionLabel>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', marginTop: '0.25rem' }}>
            {items.map((issue, i) => (
              <div key={issue.key} className="gs-row-hover gs-stagger-row" style={{
                display: 'flex', alignItems: 'flex-start', gap: '0.5rem',
                padding: '0.5rem 0.75rem', cursor: 'default',
                background: 'var(--bg-elevated)',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)',
                '--i': Math.min(i, 14),
              } as React.CSSProperties}>
                <span style={{
                  width: '6px', height: '6px', borderRadius: '50%',
                  background: priorityColor[issue.priority?.name ?? ''] ?? 'var(--accent-primary)',
                  flexShrink: 0, marginTop: '0.3125rem',
                }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{
                    fontSize: '0.8125rem', color: 'var(--text-primary)', lineHeight: 1.4,
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}>
                    {issue.summary}
                  </div>
                  <div className="mono-text" style={{
                    fontSize: '0.5625rem', color: 'var(--text-tertiary)', marginTop: '0.125rem',
                  }}>
                    {issue.key} · {timeAgo(new Date(issue.updated).getTime())}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── MiniTaskRow ────────────────────────────────────────────

function MiniTaskRow({ task }: { task: MiniTask }) {
  const priorityColor: Record<string, string> = {
    high: 'var(--accent-error)',
    medium: 'var(--accent-primary)',
    low: 'var(--text-tertiary)',
  };

  return (
    <div className="gs-row-hover" style={{
      display: 'flex', alignItems: 'flex-start', gap: '0.5rem',
      padding: '0.5rem 0.75rem', cursor: 'default',
      background: 'var(--bg-elevated)',
      borderRadius: 'var(--radius-sm)',
      border: '1px solid var(--border-subtle)',
    }}>
      <span style={{
        width: '6px', height: '6px', borderRadius: '50%',
        background: priorityColor[task.priority] || 'var(--text-tertiary)',
        flexShrink: 0, marginTop: '0.3125rem',
      }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{
          fontSize: '0.8125rem', color: 'var(--text-primary)', lineHeight: 1.4,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {task.title}
        </div>
        <div className="mono-text" style={{
          fontSize: '0.5625rem', color: 'var(--text-tertiary)', marginTop: '0.125rem',
        }}>
          {timeAgo(task.updatedAt)}
        </div>
      </div>
    </div>
  );
}
