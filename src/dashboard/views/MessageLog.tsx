import React, { useState, useEffect, useCallback } from 'react';
import { api } from '../lib/api-client';
import type { SSEEvent } from '../lib/sse-client';
import type { BusMessage, MessageType, MessagePriority } from '@shared/message-types';
import type { AgentId } from '@shared/agent-types';

const AGENT_COLORS: Record<string, string> = {
  chat: 'var(--agent-chat)',
  listener: 'var(--agent-listener)',
  memory: 'var(--agent-memory)',
  summary: 'var(--agent-summary)',
  task: 'var(--agent-task)',
  vision: 'var(--agent-vision)',
  system: 'var(--text-tertiary)',
  external: 'var(--accent-info)',
};

const PRIORITY_LABELS: Record<MessagePriority, { label: string; color: string }> = {
  0: { label: 'CRITICAL', color: 'var(--accent-error)' },
  1: { label: 'HIGH', color: 'var(--accent-warning)' },
  2: { label: 'NORMAL', color: 'var(--text-secondary)' },
  3: { label: 'LOW', color: 'var(--text-tertiary)' },
};

const TYPE_COLORS: Record<MessageType, string> = {
  'report': 'var(--accent-success)',
  'request': 'var(--accent-primary)',
  'response': 'var(--accent-info)',
  'alert': 'var(--accent-error)',
  'directive-result': 'var(--accent-secondary)',
  'session-event': 'var(--text-tertiary)',
};

const AGENT_IDS = ['', 'chat', 'listener', 'memory', 'summary', 'task', 'vision', 'system', 'external'];
const MSG_TYPES = ['', 'report', 'request', 'response', 'alert', 'directive-result', 'session-event'];

interface Props {
  sseEvents: SSEEvent[];
}

export function MessageLog({ sseEvents }: Props) {
  const [messages, setMessages] = useState<BusMessage[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterAgent, setFilterAgent] = useState('');
  const [filterType, setFilterType] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const LIMIT = 50;

  const fetchMessages = useCallback(async () => {
    try {
      const data = await api.messages.list({
        agentId: filterAgent || undefined,
        type: filterType || undefined,
        limit: LIMIT,
        offset: page * LIMIT,
      });
      setMessages(data.messages);
      setTotal(data.total);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to fetch messages');
    } finally {
      setLoading(false);
    }
  }, [filterAgent, filterType, page]);

  useEffect(() => {
    fetchMessages();
    const interval = setInterval(fetchMessages, 15_000);
    return () => clearInterval(interval);
  }, [fetchMessages]);

  // Refresh on new SSE message events
  useEffect(() => {
    if (sseEvents.length > 0) {
      fetchMessages();
    }
  }, [sseEvents.length, fetchMessages]);

  const totalPages = Math.ceil(total / LIMIT);

  return (
    <div style={{ maxWidth: '1400px' }}>
      {/* Header */}
      <div style={{ marginBottom: '1.5rem' }}>
        <h1 className="ui-text" style={{ fontSize: '1.375rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
          Message Log
        </h1>
        <p className="ui-text" style={{ color: 'var(--text-secondary)', fontSize: '0.9375rem' }}>
          Full agent bus and cross-session communication history. {total} total messages.
        </p>
      </div>

      {/* Filters */}
      <div className="prism-card" style={{ marginBottom: '1.25rem', display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <select
          value={filterAgent}
          onChange={e => { setFilterAgent(e.target.value); setPage(0); }}
          className="mono-text"
          style={{
            padding: '0.5rem 0.75rem',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-default)',
            background: 'var(--bg-primary)',
            color: 'var(--text-primary)',
            fontSize: '0.8125rem',
          }}
        >
          <option value="">All Agents</option>
          {AGENT_IDS.filter(Boolean).map(id => <option key={id} value={id}>{id}</option>)}
        </select>

        <select
          value={filterType}
          onChange={e => { setFilterType(e.target.value); setPage(0); }}
          className="mono-text"
          style={{
            padding: '0.5rem 0.75rem',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-default)',
            background: 'var(--bg-primary)',
            color: 'var(--text-primary)',
            fontSize: '0.8125rem',
          }}
        >
          <option value="">All Types</option>
          {MSG_TYPES.filter(Boolean).map(t => <option key={t} value={t}>{t}</option>)}
        </select>

        {/* Pagination */}
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <button
            disabled={page === 0}
            onClick={() => setPage(p => Math.max(0, p - 1))}
            style={{
              padding: '0.375rem 0.75rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-default)',
              background: page === 0 ? 'var(--bg-tertiary)' : 'var(--bg-elevated)',
              color: page === 0 ? 'var(--text-tertiary)' : 'var(--text-secondary)',
              cursor: page === 0 ? 'not-allowed' : 'pointer',
              fontSize: '0.8125rem',
            }}
          >
            Prev
          </button>
          <span className="mono-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
            {page + 1} / {Math.max(1, totalPages)}
          </span>
          <button
            disabled={page >= totalPages - 1}
            onClick={() => setPage(p => p + 1)}
            style={{
              padding: '0.375rem 0.75rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-default)',
              background: page >= totalPages - 1 ? 'var(--bg-tertiary)' : 'var(--bg-elevated)',
              color: page >= totalPages - 1 ? 'var(--text-tertiary)' : 'var(--text-secondary)',
              cursor: page >= totalPages - 1 ? 'not-allowed' : 'pointer',
              fontSize: '0.8125rem',
            }}
          >
            Next
          </button>
        </div>
      </div>

      {error && (
        <div style={{
          marginBottom: '1rem',
          padding: '0.625rem 1rem',
          background: 'var(--accent-error)',
          color: 'var(--text-inverse)',
          borderRadius: 'var(--radius-md)',
          fontSize: '0.875rem',
        }}>
          {error}
        </div>
      )}

      {/* Message list */}
      {loading ? (
        <div className="ui-text" style={{ color: 'var(--text-tertiary)', padding: '2rem 0' }}>Loading messages...</div>
      ) : messages.length === 0 ? (
        <div className="ui-text" style={{ color: 'var(--text-tertiary)', padding: '2rem 0' }}>No messages found.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          {messages.map(msg => (
            <MessageRow
              key={msg.msgId}
              msg={msg}
              expanded={expandedId === msg.msgId}
              onToggle={() => setExpandedId(expandedId === msg.msgId ? null : msg.msgId)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ── MessageRow Component ────────────────────────────────────────

function MessageRow({
  msg,
  expanded,
  onToggle,
}: {
  msg: BusMessage;
  expanded: boolean;
  onToggle: () => void;
}) {
  const fromColor = AGENT_COLORS[msg.fromAgent] ?? 'var(--text-secondary)';
  const toColor = msg.toAgent ? (AGENT_COLORS[msg.toAgent] ?? 'var(--text-secondary)') : 'var(--text-tertiary)';
  const typeColor = TYPE_COLORS[msg.type] ?? 'var(--text-secondary)';
  const priority = PRIORITY_LABELS[msg.priority] ?? PRIORITY_LABELS[2];
  const time = new Date(msg.createdAt);

  return (
    <div
      onClick={onToggle}
      style={{
        padding: '0.625rem 1rem',
        borderRadius: 'var(--radius-sm)',
        background: expanded ? 'var(--bg-elevated)' : 'transparent',
        boxShadow: expanded ? 'var(--shadow-sm)' : 'none',
        cursor: 'pointer',
        transition: 'background var(--duration-fast) var(--ease-default)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
        {/* Timestamp */}
        <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', minWidth: '5.5rem', flexShrink: 0 }}>
          {time.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
        </span>

        {/* Priority */}
        <span className="mono-text" style={{
          fontSize: '0.625rem',
          color: priority.color,
          minWidth: '3.5rem',
          flexShrink: 0,
        }}>
          {priority.label}
        </span>

        {/* From -> To */}
        <span className="mono-text" style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.25rem', minWidth: '10rem', flexShrink: 0 }}>
          <span style={{ color: fromColor, fontWeight: 500 }}>{msg.fromAgent}</span>
          <span style={{ color: 'var(--text-tertiary)' }}>{'\u2192'}</span>
          <span style={{ color: toColor }}>{msg.toAgent ?? 'broadcast'}</span>
        </span>

        {/* Type badge */}
        <span className="mono-text" style={{
          fontSize: '0.6875rem',
          padding: '0.125rem 0.5rem',
          borderRadius: 'var(--radius-sm)',
          background: 'var(--bg-tertiary)',
          color: typeColor,
          minWidth: '5rem',
          textAlign: 'center',
          flexShrink: 0,
        }}>
          {msg.type}
        </span>

        {/* Status */}
        <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', flexShrink: 0 }}>
          {msg.status}
        </span>
      </div>

      {/* Expanded payload */}
      {expanded && (
        <div style={{ marginTop: '0.75rem', paddingLeft: '5.5rem' }}>
          <div className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.25rem' }}>
            Payload
          </div>
          <pre className="mono-text" style={{
            fontSize: '0.75rem',
            color: 'var(--text-secondary)',
            background: 'var(--bg-tertiary)',
            padding: '0.75rem',
            borderRadius: 'var(--radius-sm)',
            maxHeight: '300px',
            overflow: 'auto',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}>
            {formatPayload(msg.payload)}
          </pre>

          <div style={{ display: 'flex', gap: '1rem', marginTop: '0.5rem' }}>
            <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
              ID: {msg.msgId}
            </span>
            {msg.requestId && (
              <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
                Request: {msg.requestId}
              </span>
            )}
            {msg.processedAt && (
              <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
                Processed: {new Date(msg.processedAt).toLocaleTimeString()}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function formatPayload(payload: unknown): string {
  if (typeof payload === 'string') {
    try { return JSON.stringify(JSON.parse(payload), null, 2); } catch { return payload; }
  }
  return JSON.stringify(payload, null, 2);
}
