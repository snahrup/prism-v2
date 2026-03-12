/**
 * ListeningView — Primary orchestrator view.
 *
 * Matches Cortex aesthetic: grid background, pill selectors,
 * prism-panel borderless sections, clean monospace stats.
 */
import { useState, useRef, useEffect, useCallback } from 'react';
import type { TranscriptEntry, ChatMessage, AssistantMode, ChatPayload } from '@shared/types';
import { renderMarkdown } from '../lib/markdown';
import { ChatInput } from '../components/ChatInput';
import { ChatMessageBubble } from '../components/ChatMessageBubble';
import { Mic, MicOff, ChevronDown, ChevronRight } from 'lucide-react';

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
  startTime: number;
  deepgramStatus: string;
  isListening: boolean;
  onChat: (input: ChatPayload | string) => void;
  /** Active window title from vision agent — reserved for future use */
  activeWindow: string;
  wordCount: number;
  onToggleListening?: () => void;
}

type RightTab = 'tasks' | 'jira' | 'agents';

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

// ── Component ──────────────────────────────────────────────

export function ListeningView({
  transcript, suggestions, currentStreaming, isStreaming,
  thinkingText, agentStatus, chatMessages, chatStreaming,
  isChatStreaming, mode, setMode,
  isListening, onChat, wordCount, onToggleListening,
}: Props) {
  const chatEndRef = useRef<HTMLDivElement>(null);
  const transcriptEndRef = useRef<HTMLDivElement>(null);

  // Layout state
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [chatPanelWidth, setChatPanelWidth] = useState(500);
  const [rightTab, setRightTab] = useState<RightTab>('tasks');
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
  }, [chatMessages.length, chatStreaming, suggestions.length, currentStreaming]);

  // Auto-scroll transcript
  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript.length]);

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

  const handleChat = useCallback((payload: ChatPayload) => {
    onChat(payload);
  }, [onChat]);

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

  return (
    <div className="prism-grid-bg flex flex-col h-full" style={{ flex: 1, minHeight: 0, padding: '1.25rem 1.5rem 0' }}>

      {/* ══════ STATS BAR ══════ */}
      <div className="flex items-center gap-4 shrink-0" style={{ marginBottom: '0.75rem' }}>
        {/* Listen toggle */}
        {onToggleListening && (
          <button
            onClick={onToggleListening}
            className="flex items-center gap-2"
            style={{
              padding: '0.375rem 0.75rem', borderRadius: 'var(--radius-md)',
              background: isListening ? 'rgba(107, 143, 113, 0.15)' : 'var(--bg-tertiary)',
              border: `1px solid ${isListening ? 'rgba(107, 143, 113, 0.3)' : 'var(--border-subtle)'}`,
              cursor: 'pointer', fontSize: '0.75rem', fontWeight: 500,
              color: isListening ? 'var(--accent-success)' : 'var(--text-tertiary)',
              fontFamily: 'var(--font-ui)',
            }}
          >
            {isListening ? <Mic size={14} /> : <MicOff size={14} />}
            {isListening ? 'Listening' : 'Paused'}
          </button>
        )}

        {/* Stats */}
        <div className="flex items-center gap-4 mono-text" style={{ fontSize: '0.75rem' }}>
          <span style={{ color: 'var(--text-tertiary)' }}>
            <strong style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>
              {mins}:{secs.toString().padStart(2, '0')}
            </strong>
          </span>
          <span style={{ width: '1px', height: '12px', background: 'var(--border-subtle)' }} />
          <span style={{ color: 'var(--text-tertiary)' }}>
            <strong style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>{wordCount}</strong> words
          </span>
          <span style={{ width: '1px', height: '12px', background: 'var(--border-subtle)' }} />
          <span style={{ color: 'var(--text-tertiary)' }}>
            <strong style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>{suggestions.length}</strong> insights
          </span>
          {agentStatus && (
            <>
              <span style={{ width: '1px', height: '12px', background: 'var(--border-subtle)' }} />
              <span style={{ color: 'var(--accent-primary)', animation: 'pulse 2s infinite' }}>
                {agentStatus}
              </span>
            </>
          )}
        </div>

        {/* Right: Transcript toggle + Tasks toggle */}
        <div className="flex items-center gap-2" style={{ marginLeft: 'auto' }}>
          {hasTranscript && (
            <button
              onClick={() => setTranscriptOpen(p => !p)}
              className="flex items-center gap-1"
              style={{
                padding: '0.25rem 0.625rem', borderRadius: 'var(--radius-xl)',
                fontSize: '0.6875rem', fontWeight: 500, cursor: 'pointer',
                background: transcriptOpen ? 'var(--text-primary)' : 'var(--bg-tertiary)',
                color: transcriptOpen ? 'var(--bg-primary)' : 'var(--text-secondary)',
                border: 'none', fontFamily: 'var(--font-ui)',
              }}
            >
              {transcriptOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
              Transcript
            </button>
          )}
          <button
            onClick={() => setRightPanelOpen(p => !p)}
            style={{
              padding: '0.25rem 0.625rem', borderRadius: 'var(--radius-xl)',
              fontSize: '0.6875rem', fontWeight: 500, cursor: 'pointer',
              background: rightPanelOpen ? 'var(--text-primary)' : 'var(--bg-tertiary)',
              color: rightPanelOpen ? 'var(--bg-primary)' : 'var(--text-secondary)',
              border: 'none', fontFamily: 'var(--font-ui)',
            }}
          >
            Tasks
          </button>
        </div>
      </div>

      {/* ══════ MODE PILLS ══════ */}
      <div className="flex items-center gap-1.5 shrink-0 flex-wrap" style={{ marginBottom: '0.75rem' }}>
        {MODES.map((m) => {
          const active = mode === m.value;
          return (
            <button
              key={m.value}
              onClick={() => setMode(m.value)}
              style={{
                padding: '0.25rem 0.625rem', borderRadius: 'var(--radius-xl)',
                fontSize: '0.6875rem', fontWeight: 500, cursor: 'pointer',
                background: active ? 'var(--accent-primary)' : 'var(--bg-tertiary)',
                color: active ? '#fff' : 'var(--text-secondary)',
                border: active ? 'none' : '1px solid var(--border-subtle)',
                fontFamily: 'var(--font-ui)',
                transition: 'all var(--duration-fast)',
              }}
            >
              {m.label}
            </button>
          );
        })}
      </div>

      {/* ══════ COLLAPSIBLE TRANSCRIPT ══════ */}
      {transcriptOpen && hasTranscript && (
        <div className="prism-panel shrink-0" style={{
          maxHeight: '8rem', overflowY: 'auto', padding: '0.625rem 0.875rem',
          marginBottom: '0.75rem',
        }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
            {transcript.filter(e => e.isFinal).slice(-15).map((entry) => (
              <div key={entry.id} className="flex gap-2 items-baseline" style={{ fontSize: '0.75rem' }}>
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
                <div style={{ textAlign: 'center', maxWidth: '24rem' }}>
                  <h2 className="ui-text" style={{
                    fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)',
                    marginBottom: '0.5rem',
                  }}>
                    What can I help with?
                  </h2>
                  <p className="ai-text" style={{
                    fontSize: '0.8125rem', color: 'var(--text-tertiary)',
                    lineHeight: 1.75, marginBottom: '1.25rem',
                  }}>
                    Ask anything, or start listening to capture ambient audio.
                  </p>
                  <div className="flex flex-wrap gap-2 justify-center">
                    {[
                      'What meetings do I have today?',
                      'Check my Jira board',
                      'Draft an email to...',
                      'Summarize recent activity',
                    ].map((prompt) => (
                      <button
                        key={prompt}
                        onClick={() => onChat({ text: prompt })}
                        style={{
                          padding: '0.375rem 0.75rem', borderRadius: 'var(--radius-xl)',
                          background: 'var(--bg-tertiary)', border: '1px solid var(--border-subtle)',
                          color: 'var(--text-secondary)', fontSize: '0.6875rem',
                          cursor: 'pointer', fontFamily: 'var(--font-ui)',
                          transition: 'all var(--duration-fast)',
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.borderColor = 'var(--accent-primary)';
                          e.currentTarget.style.color = 'var(--accent-primary)';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.borderColor = 'var(--border-subtle)';
                          e.currentTarget.style.color = 'var(--text-secondary)';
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
                <div className="prism-panel" style={{ padding: '0.75rem' }}>
                  <div className="ai-text" style={{ fontSize: '0.8125rem', lineHeight: 1.75 }}
                    dangerouslySetInnerHTML={{ __html: renderMarkdown(chatStreaming) }}
                  />
                </div>
              )}

              {/* Thinking */}
              {isChatStreaming && !chatStreaming && (
                <div className="prism-panel flex items-center gap-3" style={{ padding: '0.75rem' }}>
                  <div style={{
                    width: '1.25rem', height: '1.25rem', borderRadius: '50%',
                    background: 'var(--accent-primary)', display: 'flex',
                    alignItems: 'center', justifyContent: 'center',
                    color: 'white', fontSize: '0.5rem', fontWeight: 700,
                  }}>P</div>
                  <span className="ui-text" style={{
                    fontSize: '0.75rem', color: 'var(--text-tertiary)',
                    animation: 'pulse 1.5s infinite',
                  }}>
                    {thinkingText ? 'Reasoning...' : 'Thinking...'}
                  </span>
                </div>
              )}

              {/* Background insights */}
              {isStreaming && currentStreaming && !isChatStreaming && (
                <div className="prism-card" style={{
                  padding: '0.75rem',
                  borderLeft: '3px solid var(--accent-secondary)',
                }}>
                  <div style={{
                    fontSize: '0.5625rem', fontWeight: 600, color: 'var(--accent-secondary)',
                    textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.375rem',
                  }}>New Insight</div>
                  <div className="ai-text" style={{ fontSize: '0.8125rem', lineHeight: 1.75 }}
                    dangerouslySetInnerHTML={{ __html: renderMarkdown(currentStreaming) }}
                  />
                </div>
              )}

              {/* Past insights — stable keys from insightIdsRef */}
              {suggestionsWithIds.map((item) => (
                <div key={item.id} className="prism-card" style={{
                  padding: '0.75rem',
                  borderLeft: '3px solid var(--accent-secondary)',
                }}>
                  <div style={{
                    fontSize: '0.5625rem', fontWeight: 600, color: 'var(--accent-secondary)',
                    textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.375rem',
                  }}>Insight</div>
                  <div className="ai-text" style={{ fontSize: '0.8125rem', lineHeight: 1.75 }}
                    dangerouslySetInnerHTML={{ __html: renderMarkdown(item.text) }}
                  />
                </div>
              ))}

              <div ref={chatEndRef} />
            </div>
          </div>

          {/* Chat input — lifted with breathing room */}
          <div style={{ padding: '0.75rem 0 1.25rem' }}>
            <div style={{
              borderRadius: 'var(--radius-lg)',
              border: '1px solid var(--border-subtle)',
              background: 'var(--bg-elevated)',
              boxShadow: 'var(--shadow-sm)',
            }}>
              <ChatInput
                onSubmit={handleChat}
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

        {/* ── RIGHT: Mini Task Board ── */}
        {rightPanelOpen && (
          <div className="prism-panel flex flex-col" style={{
            flex: 1, minWidth: 0, minHeight: 0, padding: 0, overflow: 'hidden',
          }}>
            {/* Tabs as pills */}
            <div className="flex items-center gap-1.5" style={{ padding: '0.75rem 0.75rem 0.5rem' }}>
              {([
                { id: 'tasks' as RightTab, label: 'Tasks' },
                { id: 'jira' as RightTab, label: 'Jira' },
                { id: 'agents' as RightTab, label: 'Agents' },
              ]).map((tab) => {
                const active = rightTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setRightTab(tab.id)}
                    style={{
                      padding: '0.25rem 0.625rem', borderRadius: 'var(--radius-xl)',
                      fontSize: '0.6875rem', fontWeight: 500, cursor: 'pointer',
                      background: active ? 'var(--text-primary)' : 'transparent',
                      color: active ? 'var(--bg-primary)' : 'var(--text-tertiary)',
                      border: 'none', fontFamily: 'var(--font-ui)',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Tab content */}
            <div className="flex-1 overflow-y-auto" style={{ padding: '0 0.75rem 0.75rem' }}>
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
                      <SectionLabel>Active ({activeTasks.length})</SectionLabel>
                      {activeTasks.map(t => <MiniTaskRow key={t.id} task={t} />)}
                    </>
                  )}
                  {inboxTasks.length > 0 && (
                    <>
                      <SectionLabel>Inbox ({inboxTasks.length})</SectionLabel>
                      {inboxTasks.map(t => <MiniTaskRow key={t.id} task={t} />)}
                    </>
                  )}
                  {doneTasks.length > 0 && (
                    <>
                      <SectionLabel>Done ({doneTasks.length})</SectionLabel>
                      {doneTasks.slice(0, 5).map(t => <MiniTaskRow key={t.id} task={t} />)}
                    </>
                  )}
                </div>
              )}

              {rightTab === 'jira' && (
                <p className="ai-text" style={{
                  fontSize: '0.8125rem', color: 'var(--text-tertiary)',
                  fontStyle: 'italic', textAlign: 'center', padding: '2rem 0',
                }}>
                  Jira mini-board loads when credentials are configured in Settings.
                </p>
              )}

              {rightTab === 'agents' && (
                <p className="ai-text" style={{
                  fontSize: '0.8125rem', color: 'var(--text-tertiary)',
                  fontStyle: 'italic', textAlign: 'center', padding: '2rem 0',
                }}>
                  Agent sessions appear here when the orchestrator spawns subprocess agents.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Sub-components ──────────────────────────────────────────

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h4 style={{
      fontSize: '0.5625rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em',
      color: 'var(--text-tertiary)', marginBottom: '0.125rem', marginTop: '0.25rem',
    }}>
      {children}
    </h4>
  );
}

function MiniTaskRow({ task }: { task: MiniTask }) {
  const priorityColor: Record<string, string> = {
    high: 'var(--accent-error)',
    medium: 'var(--accent-primary)',
    low: 'var(--text-tertiary)',
  };

  return (
    <div className="prism-card" style={{
      display: 'flex', alignItems: 'flex-start', gap: '0.5rem',
      padding: '0.625rem 0.75rem', cursor: 'default',
    }}>
      <span style={{
        width: '6px', height: '6px', borderRadius: '50%',
        background: priorityColor[task.priority] || 'var(--text-tertiary)',
        flexShrink: 0, marginTop: '0.3rem',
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
