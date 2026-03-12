import React, { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../lib/api-client';
import type { SessionRegistration } from '@shared/message-types';

const STATUS_COLORS: Record<string, string> = {
  active: 'var(--accent-success)',
  idle: 'var(--accent-warning)',
  ended: 'var(--text-tertiary)',
};

/** Extract the sessions array from the unwrapped API response. */
function normaliseSessions(data: unknown): SessionRegistration[] {
  if (data && typeof data === 'object' && 'sessions' in data) {
    const inner = (data as Record<string, unknown>).sessions;
    if (Array.isArray(inner)) return inner;
  }
  if (Array.isArray(data)) return data;
  return [];
}

export function SessionArchive() {
  const [sessions, setSessions] = useState<SessionRegistration[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const mountedRef = useRef(true);

  const fetchSessions = useCallback(async () => {
    try {
      const data = await api.sessions.list(filterStatus || undefined);
      if (!mountedRef.current) return;
      setSessions(normaliseSessions(data));
      setError(null);
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to fetch sessions');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [filterStatus]);

  useEffect(() => {
    // Reset loading state when the filter changes so the UI shows a spinner
    setLoading(true);
    fetchSessions();
    const interval = setInterval(fetchSessions, 30_000);
    return () => clearInterval(interval);
  }, [fetchSessions]);

  // Cleanup: prevent state updates after unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const handleEndSession = async (id: string) => {
    try {
      await api.sessions.end(id);
      fetchSessions();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to end session');
    }
  };

  // Group by status
  const activeSessions = sessions.filter(s => s.status === 'active');
  const idleSessions = sessions.filter(s => s.status === 'idle');
  const endedSessions = sessions.filter(s => s.status === 'ended');

  return (
    <div style={{ maxWidth: '1200px' }}>
      {/* Header */}
      <div style={{ marginBottom: '1.5rem' }}>
        <h1 className="ui-text" style={{ fontSize: '1.375rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
          Session Archive
        </h1>
        <p className="ui-text" style={{ color: 'var(--text-secondary)', fontSize: '0.9375rem' }}>
          {sessions.length} sessions tracked. {activeSessions.length} active, {idleSessions.length} idle, {endedSessions.length} ended.
        </p>
      </div>

      {/* Filter */}
      <div className="prism-card" style={{ marginBottom: '1.25rem', display: 'flex', gap: '1rem', alignItems: 'center' }}>
        <select
          value={filterStatus}
          onChange={e => setFilterStatus(e.target.value)}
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
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="idle">Idle</option>
          <option value="ended">Ended</option>
        </select>

        <button
          onClick={fetchSessions}
          className="ui-text"
          style={{
            padding: '0.5rem 1rem',
            borderRadius: 'var(--radius-md)',
            border: 'none',
            background: 'var(--accent-primary)',
            color: 'var(--text-inverse)',
            fontSize: '0.8125rem',
            fontWeight: 500,
            cursor: 'pointer',
          }}
        >
          Refresh
        </button>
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

      {loading ? (
        <div className="ui-text" style={{ color: 'var(--text-tertiary)', padding: '2rem 0' }}>Loading sessions...</div>
      ) : sessions.length === 0 ? (
        <div className="ui-text" style={{ color: 'var(--text-tertiary)', padding: '2rem 0' }}>No sessions found.</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {sessions.map(session => (
            <SessionRow
              key={session.sessionId}
              session={session}
              expanded={expandedId === session.sessionId}
              onToggle={() => setExpandedId(expandedId === session.sessionId ? null : session.sessionId)}
              onEnd={() => handleEndSession(session.sessionId)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ── SessionRow Component ────────────────────────────────────────

function SessionRow({
  session,
  expanded,
  onToggle,
  onEnd,
}: {
  session: SessionRegistration;
  expanded: boolean;
  onToggle: () => void;
  onEnd: () => void;
}) {
  const statusColor = STATUS_COLORS[session.status] ?? 'var(--text-tertiary)';
  const statusClass =
    session.status === 'active' ? 'healthy active' :
    session.status === 'idle' ? 'degraded' : 'stopped';

  const lastHeartbeatAgo = session.lastHeartbeat
    ? Math.floor((Date.now() - session.lastHeartbeat) / 1000)
    : NaN;
  const registeredDate = session.registeredAt ? new Date(session.registeredAt) : null;

  return (
    <div
      className="prism-card"
      onClick={onToggle}
      style={{ padding: 0, overflow: 'hidden', cursor: 'pointer' }}
    >
      <div style={{ height: '2px', background: statusColor }} />
      <div style={{ padding: '1rem 1.25rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <span className={`agent-dot ${statusClass}`} />

          <div style={{ flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <span className="mono-text" style={{ fontSize: '0.9375rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                {session.sessionName}
              </span>
              <span className="mono-text" style={{ fontSize: '0.75rem', color: statusColor }}>
                {session.status}
              </span>
            </div>
            <div className="mono-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', marginTop: '0.125rem' }}>
              {session.project}{session.branch ? ` / ${session.branch}` : ''}
            </div>
          </div>

          <div style={{ textAlign: 'right', flexShrink: 0 }}>
            <div className="mono-text" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              PID {session.pid}
            </div>
            <div className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
              {Number.isNaN(lastHeartbeatAgo)
                ? 'no heartbeat'
                : lastHeartbeatAgo < 60
                  ? `${lastHeartbeatAgo}s ago`
                  : `${Math.floor(lastHeartbeatAgo / 60)}m ago`}
            </div>
          </div>
        </div>

        {expanded && (
          <div style={{
            marginTop: '1rem',
            paddingTop: '0.75rem',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            gap: '1.5rem',
            flexWrap: 'wrap',
          }}>
            <MetaItem label="Session ID" value={session.sessionId} />
            <MetaItem label="Registered" value={registeredDate ? registeredDate.toLocaleString() : '—'} />
            <MetaItem label="Last Heartbeat" value={session.lastHeartbeat ? new Date(session.lastHeartbeat).toLocaleString() : '—'} />

            {session.status !== 'ended' && (
              <button
                onClick={(e) => { e.stopPropagation(); onEnd(); }}
                style={{
                  marginLeft: 'auto',
                  padding: '0.375rem 0.75rem',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--accent-error)',
                  background: 'transparent',
                  color: 'var(--accent-error)',
                  fontSize: '0.75rem',
                  cursor: 'pointer',
                }}
              >
                End Session
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function MetaItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
        {label}:{' '}
      </span>
      <span className="mono-text" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
        {value}
      </span>
    </div>
  );
}
