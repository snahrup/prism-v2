/**
 * SubprocessPanel — Live view of Claude Code subprocess sessions.
 *
 * Shows each subprocess as a card with status, repo, task, and live output.
 * Click to expand into a full conversation view with chat input for
 * direct interaction. Claude Cowork design system throughout.
 */
import { useState, useRef, useEffect, useCallback } from 'react';
import type { SubprocessCard } from '../hooks/useSubprocesses';

// ── Agent colors for subprocess identity ──────────────────────────

const STATUS_COLORS: Record<string, { dot: string; bg: string; label: string }> = {
  spawning: { dot: '#C4944B', bg: 'rgba(196, 148, 75, 0.08)', label: 'Spawning' },
  running:  { dot: '#6B8F71', bg: 'rgba(107, 143, 113, 0.08)', label: 'Running' },
  idle:     { dot: '#7B8FA1', bg: 'rgba(123, 143, 161, 0.08)', label: 'Idle' },
  errored:  { dot: '#B85C5C', bg: 'rgba(184, 92, 92, 0.08)',   label: 'Error' },
  exited:   { dot: '#7B8FA1', bg: 'rgba(123, 143, 161, 0.05)', label: 'Exited' },
};

// ── Helpers ──────────────────────────────────────────────────────

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  return `${Math.floor(diff / 3_600_000)}h ago`;
}

function elapsed(from: number): string {
  const diff = Date.now() - from;
  const mins = Math.floor(diff / 60_000);
  const secs = Math.floor((diff % 60_000) / 1000);
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs}s`;
}

// ── Panel Props ──────────────────────────────────────────────────

interface SubprocessPanelProps {
  subprocesses: SubprocessCard[];
  activeId: string | null;
  onSetActive: (id: string | null) => void;
  onSendMessage: (id: string, text: string) => Promise<boolean>;
  onKill: (id: string) => void;
  onDismiss: (id: string) => void;
  onClose: () => void;
}

// ── Component ────────────────────────────────────────────────────

export default function SubprocessPanel({
  subprocesses,
  activeId,
  onSetActive,
  onSendMessage,
  onKill,
  onDismiss,
  onClose,
}: SubprocessPanelProps) {
  // Periodic tick to keep elapsed timers fresh (every 5s)
  const [, setTick] = useState(0);
  useEffect(() => {
    const hasLive = subprocesses.some(s => s.status === 'running' || s.status === 'spawning');
    if (!hasLive) return;
    const timer = setInterval(() => setTick(t => t + 1), 5_000);
    return () => clearInterval(timer);
  }, [subprocesses]);

  const activeSubprocess = activeId ? subprocesses.find(s => s.id === activeId) : null;

  return (
    <div
      className="flex flex-col h-full"
      style={{
        width: '22rem',
        borderLeft: '1px solid var(--border-subtle)',
        background: 'var(--bg-secondary)',
      }}
    >
      {/* Header */}
      <div
        className="shrink-0 flex items-center justify-between"
        style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--border-subtle)' }}
      >
        <div className="flex items-center gap-2">
          <span className="ui-text" style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)' }}>
            Sessions
          </span>
          {subprocesses.length > 0 && (
            <span
              style={{
                fontSize: '0.625rem', fontWeight: 600,
                padding: '0.0625rem 0.375rem', borderRadius: 'var(--radius-xl)',
                background: 'var(--accent-primary)', color: 'white',
              }}
            >
              {subprocesses.length}
            </span>
          )}
        </div>
        <button
          onClick={onClose}
          className="prism-sidebar-item"
          style={{ padding: '0.25rem', fontSize: '0.75rem', color: 'var(--text-tertiary)' }}
        >
          ✕
        </button>
      </div>

      {/* Content */}
      {activeSubprocess ? (
        <SubprocessConversation
          subprocess={activeSubprocess}
          onSendMessage={onSendMessage}
          onKill={onKill}
          onBack={() => onSetActive(null)}
        />
      ) : (
        <div className="flex-1 overflow-y-auto" style={{ padding: '0.5rem' }}>
          {subprocesses.length === 0 ? (
            <div
              className="flex items-center justify-center h-full"
              style={{ color: 'var(--text-tertiary)', fontSize: '0.8125rem' }}
            >
              <span className="ui-text">No active sessions</span>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
              {subprocesses.map(sp => (
                <SubprocessCardItem
                  key={sp.id}
                  subprocess={sp}
                  onClick={() => onSetActive(sp.id)}
                  onKill={() => onKill(sp.id)}
                  onDismiss={() => onDismiss(sp.id)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Card Item ────────────────────────────────────────────────────

function SubprocessCardItem({
  subprocess,
  onClick,
  onKill,
  onDismiss,
}: {
  subprocess: SubprocessCard;
  onClick: () => void;
  onKill: () => void;
  onDismiss: () => void;
}) {
  const status = STATUS_COLORS[subprocess.status] || STATUS_COLORS.idle;
  const isAlive = subprocess.status === 'running' || subprocess.status === 'spawning';
  const lastLines = subprocess.outputTail.slice(-3);

  return (
    <div
      className="prism-card"
      onClick={onClick}
      style={{
        padding: '0.625rem 0.75rem',
        cursor: 'pointer',
        borderColor: status.dot + '30',
        transition: 'border-color 0.2s',
      }}
    >
      {/* Header row */}
      <div className="flex items-center gap-2" style={{ marginBottom: '0.375rem' }}>
        <span
          className={`agent-dot ${isAlive ? 'healthy active' : subprocess.status === 'errored' ? 'degraded' : 'stopped'}`}
          style={{ flexShrink: 0 }}
        />
        <span className="ui-text" style={{
          fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-primary)',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1,
        }}>
          {subprocess.repoName}
        </span>
        <span className="mono-text" style={{
          fontSize: '0.5625rem', color: 'var(--text-tertiary)', flexShrink: 0,
        }}>
          {elapsed(subprocess.spawnedAt)}
        </span>
      </div>

      {/* Task */}
      <p className="ai-text" style={{
        fontSize: '0.6875rem', color: 'var(--text-secondary)',
        lineHeight: 1.4, marginBottom: '0.375rem',
        overflow: 'hidden', textOverflow: 'ellipsis',
        display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
      }}>
        {subprocess.task}
      </p>

      {/* Live output preview */}
      {lastLines.length > 0 && (
        <div
          className="mono-text"
          style={{
            fontSize: '0.5625rem', color: 'var(--text-tertiary)',
            background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-sm)',
            padding: '0.25rem 0.375rem', lineHeight: 1.4,
            maxHeight: '3.5rem', overflow: 'hidden',
          }}
        >
          {lastLines.map((line, i) => (
            <div key={`${subprocess.outputTail.length - lastLines.length + i}`} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {line.slice(0, 100)}
            </div>
          ))}
        </div>
      )}

      {/* Actions */}
      <div className="flex items-center gap-2" style={{ marginTop: '0.375rem' }}>
        <span
          style={{
            fontSize: '0.5rem', fontWeight: 600, textTransform: 'uppercase',
            padding: '0.0625rem 0.375rem', borderRadius: 'var(--radius-sm)',
            background: status.bg, color: status.dot,
            border: `1px solid ${status.dot}30`,
          }}
        >
          {status.label}
        </span>
        <span className="mono-text" style={{ fontSize: '0.5rem', color: 'var(--text-tertiary)', marginLeft: 'auto' }}>
          {subprocess.conversationLog.length} msgs
        </span>
        {isAlive && (
          <button
            onClick={(e) => { e.stopPropagation(); onKill(); }}
            style={{
              fontSize: '0.5625rem', color: 'var(--accent-error)',
              background: 'transparent', border: 'none', cursor: 'pointer',
              fontFamily: 'var(--font-ui)', fontWeight: 500,
            }}
          >
            Kill
          </button>
        )}
        {subprocess.status === 'exited' && (
          <button
            onClick={(e) => { e.stopPropagation(); onDismiss(); }}
            style={{
              fontSize: '0.5625rem', color: 'var(--text-tertiary)',
              background: 'transparent', border: 'none', cursor: 'pointer',
              fontFamily: 'var(--font-ui)',
            }}
          >
            Dismiss
          </button>
        )}
      </div>
    </div>
  );
}

// ── Conversation View ────────────────────────────────────────────

function SubprocessConversation({
  subprocess,
  onSendMessage,
  onKill,
  onBack,
}: {
  subprocess: SubprocessCard;
  onSendMessage: (id: string, text: string) => Promise<boolean>;
  onKill: (id: string) => void;
  onBack: () => void;
}) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const mountedRef = useRef(true);

  const status = STATUS_COLORS[subprocess.status] || STATUS_COLORS.idle;
  const isAlive = subprocess.status === 'running' || subprocess.status === 'spawning';

  // Track mount state
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Auto-scroll
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [subprocess.conversationLog.length]);

  // Focus input
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleSend = useCallback(async () => {
    const text = input.trim();
    if (!text || sending || !isAlive) return;
    setSending(true);
    setInput('');
    try {
      await onSendMessage(subprocess.id, text);
    } catch {
      // IPC or pipe failure — silently handled, message was not delivered
    } finally {
      if (mountedRef.current) {
        setSending(false);
        inputRef.current?.focus();
      }
    }
  }, [input, sending, isAlive, subprocess.id, onSendMessage]);

  return (
    <div className="flex flex-col flex-1 min-h-0">
      {/* Conversation header */}
      <div
        className="shrink-0 flex items-center gap-2"
        style={{ padding: '0.5rem 0.75rem', borderBottom: '1px solid var(--border-subtle)' }}
      >
        <button
          onClick={onBack}
          style={{
            background: 'transparent', border: 'none', cursor: 'pointer',
            fontSize: '0.75rem', color: 'var(--text-tertiary)', padding: '0.125rem',
          }}
        >
          ←
        </button>
        <span
          className={`agent-dot ${isAlive ? 'healthy active' : 'stopped'}`}
          style={{ flexShrink: 0 }}
        />
        <span className="ui-text" style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-primary)', flex: 1 }}>
          {subprocess.repoName}
        </span>
        <span
          style={{
            fontSize: '0.5rem', fontWeight: 600, textTransform: 'uppercase',
            padding: '0.0625rem 0.375rem', borderRadius: 'var(--radius-sm)',
            background: status.bg, color: status.dot,
          }}
        >
          {status.label}
        </span>
        {isAlive && (
          <button
            onClick={() => onKill(subprocess.id)}
            style={{
              fontSize: '0.5625rem', color: 'var(--accent-error)',
              background: 'transparent', border: 'none', cursor: 'pointer',
              fontFamily: 'var(--font-ui)', fontWeight: 500,
            }}
          >
            Kill
          </button>
        )}
      </div>

      {/* Task description */}
      <div style={{ padding: '0.5rem 0.75rem', borderBottom: '1px solid var(--border-subtle)' }}>
        <p className="ai-text" style={{ fontSize: '0.6875rem', color: 'var(--text-secondary)', lineHeight: 1.4 }}>
          {subprocess.task}
        </p>
      </div>

      {/* Message log */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto"
        style={{ padding: '0.5rem 0.75rem' }}
      >
        {subprocess.conversationLog.map((msg) => {
          const isUser = msg.direction === 'to-subprocess';
          const isError = msg.type === 'error';
          const isTool = msg.type === 'tool-use';

          return (
            <div key={msg.id} style={{ marginBottom: '0.375rem' }}>
              {isUser ? (
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <div style={{
                    background: 'rgba(196, 112, 75, 0.12)',
                    border: '1px solid rgba(196, 112, 75, 0.15)',
                    borderRadius: 'var(--radius-md)',
                    padding: '0.375rem 0.5rem',
                    maxWidth: '85%',
                  }}>
                    <p className="ui-text" style={{
                      fontSize: '0.6875rem', lineHeight: 1.4,
                      color: 'var(--text-primary)', margin: 0,
                    }}>
                      {msg.content}
                    </p>
                  </div>
                </div>
              ) : (
                <div style={{ maxWidth: '95%' }}>
                  <pre className="mono-text" style={{
                    fontSize: '0.625rem', lineHeight: 1.4, margin: 0,
                    color: isError ? 'var(--accent-error)' : isTool ? 'var(--accent-info)' : 'var(--text-secondary)',
                    whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                    background: isError ? 'rgba(184, 92, 92, 0.06)' : isTool ? 'rgba(91, 138, 138, 0.06)' : 'transparent',
                    borderRadius: 'var(--radius-sm)',
                    padding: (isError || isTool) ? '0.25rem 0.375rem' : '0',
                  }}>
                    {msg.content}
                  </pre>
                </div>
              )}
            </div>
          );
        })}

        {subprocess.conversationLog.length === 0 && (
          <div
            className="flex items-center justify-center"
            style={{ paddingTop: '2rem', color: 'var(--text-tertiary)', fontSize: '0.75rem' }}
          >
            <span className="ui-text">Waiting for output...</span>
          </div>
        )}
      </div>

      {/* Input */}
      {isAlive && (
        <div style={{ padding: '0.5rem 0.75rem', borderTop: '1px solid var(--border-subtle)' }}>
          <div
            className="flex items-center gap-2"
            style={{
              background: 'var(--bg-tertiary)',
              borderRadius: 'var(--radius-md)',
              padding: '0.375rem 0.5rem',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
              placeholder="Message subprocess..."
              disabled={sending}
              className="ui-text"
              style={{
                flex: 1, background: 'transparent', border: 'none', outline: 'none',
                fontSize: '0.75rem', color: 'var(--text-primary)',
              }}
            />
            <button
              onClick={handleSend}
              disabled={!input.trim() || sending}
              style={{
                background: 'transparent', border: 'none', cursor: input.trim() ? 'pointer' : 'default',
                fontSize: '0.75rem', padding: '0.125rem',
                color: input.trim() ? 'var(--accent-primary)' : 'var(--text-tertiary)',
              }}
            >
              ↵
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
