/**
 * AgentSessionsPanel — Live subprocess session viewer for the Agents tab.
 *
 * Shows active/recent Claude Code sessions spawned by the orchestrator.
 * Supports: session list, live output streaming, send message, kill.
 * Claude Cowork design system.
 */
import { useState, useEffect, useRef, useCallback } from 'react';

// ── Types (mirrored from core/subprocess/types.ts) ────────────

type SubprocessStatus = 'spawning' | 'running' | 'idle' | 'errored' | 'exited';

interface SubprocessMessage {
  id: string;
  timestamp: number;
  direction: 'to-subprocess' | 'from-subprocess';
  content: string;
  type: 'prompt' | 'response' | 'tool-use' | 'error' | 'system';
}

interface SubprocessInfo {
  id: string;
  repo: string;
  repoName: string;
  task: string;
  status: SubprocessStatus;
  pid: number | null;
  spawnedAt: number;
  exitedAt?: number;
  exitCode?: number | null;
  lastActivity: number;
  conversationLog: SubprocessMessage[];
  initiatedBy: 'orchestrator' | 'user';
}

// ── Helpers ──────────────────────────────────────────────────

function elapsed(start: number, end?: number): string {
  const ms = (end || Date.now()) - start;
  if (ms < 60_000) return `${Math.floor(ms / 1000)}s`;
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m ${Math.floor((ms % 60_000) / 1000)}s`;
  return `${Math.floor(ms / 3_600_000)}h ${Math.floor((ms % 3_600_000) / 60_000)}m`;
}

const STATUS_COLORS: Record<SubprocessStatus, string> = {
  spawning: 'var(--accent-warning, #d4a843)',
  running: 'var(--accent-success, #6b8f71)',
  idle: 'var(--text-tertiary)',
  errored: 'var(--accent-error, #b85c5c)',
  exited: 'var(--text-tertiary)',
};

const MSG_TYPE_COLORS: Record<string, string> = {
  prompt: 'var(--accent-primary)',
  response: 'var(--text-primary)',
  'tool-use': 'var(--accent-info, #5b8fb9)',
  error: 'var(--accent-error, #b85c5c)',
  system: 'var(--text-tertiary)',
};

// ── Component ──────────────────────────────────────────────────

export function AgentSessionsPanel() {
  const [sessions, setSessions] = useState<SubprocessInfo[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messageInput, setMessageInput] = useState('');
  const [sending, setSending] = useState(false);
  const logEndRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Load existing sessions on mount
  useEffect(() => {
    window.prism.subprocess.list().then((list: unknown[]) => {
      if (!mountedRef.current) return;
      setSessions(list as SubprocessInfo[]);
      // Auto-select first running session
      const running = (list as SubprocessInfo[]).find(s => s.status === 'running' || s.status === 'spawning');
      if (running) setSelectedId(running.id);
    }).catch(() => {});
  }, []);

  // Subscribe to subprocess events
  useEffect(() => {
    const disposers = [
      window.prism.subprocess.onSpawned((info: unknown) => {
        if (!mountedRef.current) return;
        const sp = info as SubprocessInfo;
        setSessions(prev => {
          if (prev.some(s => s.id === sp.id)) return prev;
          return [sp, ...prev];
        });
        setSelectedId(sp.id);
      }),

      window.prism.subprocess.onOutput((data) => {
        if (!mountedRef.current) return;
        setSessions(prev => prev.map(s => {
          if (s.id !== data.id) return s;
          const msg: SubprocessMessage = {
            id: `sm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            timestamp: Date.now(),
            direction: data.direction as SubprocessMessage['direction'],
            content: data.content,
            type: data.type as SubprocessMessage['type'],
          };
          return {
            ...s,
            lastActivity: Date.now(),
            conversationLog: [...s.conversationLog, msg].slice(-400),
          };
        }));
      }),

      window.prism.subprocess.onStatusChanged((data) => {
        if (!mountedRef.current) return;
        setSessions(prev => prev.map(s =>
          s.id === data.id ? { ...s, status: data.to as SubprocessStatus } : s
        ));
      }),

      window.prism.subprocess.onExited((data) => {
        if (!mountedRef.current) return;
        setSessions(prev => prev.map(s =>
          s.id === data.id ? { ...s, status: 'exited' as SubprocessStatus, exitedAt: Date.now(), exitCode: data.exitCode } : s
        ));
      }),
    ];

    return () => { disposers.forEach(d => { if (typeof d === 'function') d(); }); };
  }, []);

  // Auto-scroll conversation log
  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [sessions, selectedId]);

  const selected = sessions.find(s => s.id === selectedId) || null;

  const handleSend = useCallback(async () => {
    if (!selectedId || !messageInput.trim() || sending) return;
    setSending(true);
    try {
      await window.prism.subprocess.sendMessage(selectedId, messageInput.trim());
      setMessageInput('');
    } catch {
      // Failed to send
    } finally {
      if (mountedRef.current) setSending(false);
    }
  }, [selectedId, messageInput, sending]);

  const handleKill = useCallback(async (id: string) => {
    try {
      await window.prism.subprocess.kill(id);
    } catch {
      // Failed to kill
    }
  }, []);

  // ── Empty state ────────────────────────────────────────────

  if (sessions.length === 0) {
    return (
      <div style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center',
        justifyContent: 'center', height: '100%', padding: '2rem',
        textAlign: 'center', gap: '0.75rem',
      }}>
        <div style={{
          width: '2.5rem', height: '2.5rem', borderRadius: '50%',
          background: 'var(--bg-tertiary)', display: 'flex',
          alignItems: 'center', justifyContent: 'center',
          fontSize: '1rem', color: 'var(--text-tertiary)',
        }}>
          ⚡
        </div>
        <p className="ai-text" style={{ fontSize: '0.8125rem', color: 'var(--text-tertiary)', lineHeight: 1.6 }}>
          No agent sessions yet. Ask the orchestrator to spawn a session in a repo — e.g., "Run the tests in prism-v2" or "Fix the build error in phantomx".
        </p>
      </div>
    );
  }

  // ── Detail view (selected session) ────────────────────────

  if (selected) {
    const isRunning = selected.status === 'running' || selected.status === 'spawning';

    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
        {/* Session header */}
        <div style={{
          display: 'flex', alignItems: 'center', gap: '0.5rem',
          padding: '0 0 0.5rem', borderBottom: '1px solid var(--border-subtle)',
          marginBottom: '0.5rem', flexShrink: 0,
        }}>
          <button
            onClick={() => setSelectedId(null)}
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              color: 'var(--text-tertiary)', fontSize: '0.75rem',
              padding: '0.125rem 0.375rem', borderRadius: 'var(--radius-sm)',
            }}
            onMouseEnter={e => { e.currentTarget.style.color = 'var(--text-primary)'; }}
            onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-tertiary)'; }}
          >
            ← Back
          </button>
          <span style={{
            width: '6px', height: '6px', borderRadius: '50%',
            background: STATUS_COLORS[selected.status], flexShrink: 0,
          }} />
          <span className="ui-text" style={{
            fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-primary)',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1,
          }}>
            {selected.repoName}
          </span>
          <span className="mono-text" style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)', flexShrink: 0 }}>
            {elapsed(selected.spawnedAt, selected.exitedAt)}
          </span>
          {isRunning && (
            <button
              onClick={() => handleKill(selected.id)}
              style={{
                background: 'rgba(184, 92, 92, 0.1)', border: '1px solid rgba(184, 92, 92, 0.2)',
                borderRadius: 'var(--radius-sm)', padding: '0.125rem 0.375rem',
                fontSize: '0.5625rem', fontWeight: 600, color: 'var(--accent-error, #b85c5c)',
                cursor: 'pointer', fontFamily: 'var(--font-ui)',
              }}
            >
              Kill
            </button>
          )}
        </div>

        {/* Task description */}
        <div style={{
          padding: '0.375rem 0.5rem', background: 'var(--bg-tertiary)',
          borderRadius: 'var(--radius-sm)', marginBottom: '0.5rem', flexShrink: 0,
        }}>
          <div className="ai-text" style={{
            fontSize: '0.75rem', color: 'var(--text-secondary)', lineHeight: 1.5,
          }}>
            {selected.task}
          </div>
        </div>

        {/* Conversation log */}
        <div style={{
          flex: 1, minHeight: 0, overflowY: 'auto',
          display: 'flex', flexDirection: 'column', gap: '0.25rem',
        }}>
          {selected.conversationLog.length === 0 && (
            <p className="mono-text" style={{
              fontSize: '0.6875rem', color: 'var(--text-tertiary)',
              fontStyle: 'italic', textAlign: 'center', padding: '1rem 0',
            }}>
              {isRunning ? 'Waiting for output...' : 'No output recorded.'}
            </p>
          )}

          {selected.conversationLog.map((msg) => (
            <div key={msg.id} style={{
              padding: '0.25rem 0.375rem',
              borderLeft: `2px solid ${MSG_TYPE_COLORS[msg.type] || 'var(--border-subtle)'}`,
              borderRadius: '0 var(--radius-sm) var(--radius-sm) 0',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', marginBottom: '0.125rem' }}>
                <span className="mono-text" style={{
                  fontSize: '0.5rem', color: 'var(--text-tertiary)',
                }}>
                  {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                </span>
                <span className="mono-text" style={{
                  fontSize: '0.5rem', fontWeight: 600,
                  color: msg.direction === 'to-subprocess' ? 'var(--accent-primary)' : 'var(--text-tertiary)',
                  textTransform: 'uppercase',
                }}>
                  {msg.direction === 'to-subprocess' ? '→ IN' : '← OUT'}
                </span>
                {msg.type === 'tool-use' && (
                  <span className="mono-text" style={{
                    fontSize: '0.5rem', color: 'var(--accent-info, #5b8fb9)',
                    background: 'rgba(91, 143, 185, 0.1)', padding: '0 0.25rem',
                    borderRadius: '2px',
                  }}>TOOL</span>
                )}
                {msg.type === 'error' && (
                  <span className="mono-text" style={{
                    fontSize: '0.5rem', color: 'var(--accent-error)',
                    background: 'rgba(184, 92, 92, 0.1)', padding: '0 0.25rem',
                    borderRadius: '2px',
                  }}>ERR</span>
                )}
              </div>
              <div className="mono-text" style={{
                fontSize: '0.6875rem', lineHeight: 1.5,
                color: msg.type === 'error' ? 'var(--accent-error)' : 'var(--text-primary)',
                whiteSpace: 'pre-wrap', wordBreak: 'break-word',
              }}>
                {msg.content.length > 500 ? msg.content.slice(0, 500) + '…' : msg.content}
              </div>
            </div>
          ))}
          <div ref={logEndRef} />
        </div>

        {/* Send message input (only for running sessions) */}
        {isRunning && (
          <div style={{
            display: 'flex', gap: '0.375rem', paddingTop: '0.5rem',
            borderTop: '1px solid var(--border-subtle)', marginTop: '0.25rem', flexShrink: 0,
          }}>
            <input
              type="text"
              value={messageInput}
              onChange={(e) => setMessageInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
              placeholder="Send to agent..."
              style={{
                flex: 1, padding: '0.375rem 0.5rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-tertiary)',
                color: 'var(--text-primary)',
                fontSize: '0.75rem', fontFamily: 'var(--font-mono)',
                outline: 'none',
              }}
            />
            <button
              onClick={handleSend}
              disabled={!messageInput.trim() || sending}
              style={{
                padding: '0.375rem 0.625rem', borderRadius: 'var(--radius-sm)',
                border: 'none', cursor: sending ? 'wait' : 'pointer',
                background: 'var(--accent-primary)', color: 'var(--text-inverse)',
                fontSize: '0.6875rem', fontWeight: 500, fontFamily: 'var(--font-ui)',
                opacity: !messageInput.trim() || sending ? 0.5 : 1,
              }}
            >
              Send
            </button>
          </div>
        )}
      </div>
    );
  }

  // ── Session list view ────────────────────────────────────────

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
      {sessions.map((sp) => {
        const isRunning = sp.status === 'running' || sp.status === 'spawning';
        const msgCount = sp.conversationLog.length;

        return (
          <button
            key={sp.id}
            onClick={() => setSelectedId(sp.id)}
            className="prism-card"
            style={{
              padding: '0.625rem 0.75rem', textAlign: 'left',
              cursor: 'pointer', width: '100%', border: '1px solid transparent',
              display: 'flex', flexDirection: 'column', gap: '0.25rem',
            }}
            onMouseEnter={(e) => { e.currentTarget.style.borderColor = 'var(--accent-primary)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'transparent'; }}
          >
            {/* Top row: status dot + repo name + elapsed */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
              <span style={{
                width: '6px', height: '6px', borderRadius: '50%',
                background: STATUS_COLORS[sp.status], flexShrink: 0,
                animation: isRunning ? 'pulse 2s infinite' : 'none',
              }} />
              <span className="ui-text" style={{
                fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1,
              }}>
                {sp.repoName}
              </span>
              <span className="mono-text" style={{
                fontSize: '0.5625rem', color: 'var(--text-tertiary)', flexShrink: 0,
              }}>
                {elapsed(sp.spawnedAt, sp.exitedAt)}
              </span>
            </div>

            {/* Task */}
            <div className="ai-text" style={{
              fontSize: '0.6875rem', color: 'var(--text-secondary)', lineHeight: 1.4,
              overflow: 'hidden', textOverflow: 'ellipsis',
              display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
            }}>
              {sp.task}
            </div>

            {/* Bottom row: status + message count */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span className="mono-text" style={{
                fontSize: '0.5625rem', color: STATUS_COLORS[sp.status],
                textTransform: 'uppercase', fontWeight: 600,
              }}>
                {sp.status}
              </span>
              {msgCount > 0 && (
                <span className="mono-text" style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)' }}>
                  {msgCount} msg{msgCount !== 1 ? 's' : ''}
                </span>
              )}
              {isRunning && (
                <button
                  onClick={(e) => { e.stopPropagation(); handleKill(sp.id); }}
                  style={{
                    marginLeft: 'auto', background: 'none', border: 'none',
                    fontSize: '0.5625rem', color: 'var(--accent-error, #b85c5c)',
                    cursor: 'pointer', padding: '0 0.25rem',
                    fontFamily: 'var(--font-ui)', fontWeight: 600,
                  }}
                >
                  Kill
                </button>
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
}
