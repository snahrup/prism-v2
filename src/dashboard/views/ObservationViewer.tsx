import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { api } from '../lib/api-client';
import type { SSEEvent } from '../lib/sse-client';
import type { ObservationEntry, AgentId, ObservationType } from '@shared/agent-types';

// ── Observation type to CSS class mapping ───────────────────────

const OBS_TYPE_CLASSES: Record<ObservationType, string> = {
  'block-modified': 'obs-block-modified',
  'agent-message': 'obs-agent-message',
  'tool-invoked': 'obs-tool-invoked',
  'tool-result': 'obs-tool-result',
  'agent-decision': 'obs-agent-decision',
  'failure': 'obs-failure',
  'recovery': 'obs-recovery',
  'vision-capture': 'obs-vision-capture',
  'context-budget-trim': 'obs-context-budget-trim',
  'subprocess-spawn': 'obs-agent-decision',
  'subprocess-exit': 'obs-agent-decision',
  'knowledge-extraction': 'obs-tool-result',
  'soul-update': 'obs-block-modified',
};

const OBS_TYPE_LABELS: Record<ObservationType, string> = {
  'block-modified': 'Block Modified',
  'agent-message': 'Agent Message',
  'tool-invoked': 'Tool Invoked',
  'tool-result': 'Tool Result',
  'agent-decision': 'Decision',
  'failure': 'Failure',
  'recovery': 'Recovery',
  'vision-capture': 'Vision Capture',
  'context-budget-trim': 'Context Trim',
  'subprocess-spawn': 'Subprocess Spawn',
  'subprocess-exit': 'Subprocess Exit',
  'knowledge-extraction': 'Knowledge Extraction',
  'soul-update': 'Soul Update',
};

const AGENT_IDS: AgentId[] = ['chat', 'listener', 'memory', 'summary', 'task', 'vision'];
const OBS_TYPES: ObservationType[] = [
  'block-modified', 'agent-message', 'tool-invoked', 'tool-result',
  'agent-decision', 'failure', 'recovery', 'vision-capture', 'context-budget-trim',
  'subprocess-spawn', 'subprocess-exit',
  'knowledge-extraction', 'soul-update',
];

const AGENT_COLORS: Record<AgentId, string> = {
  chat: 'var(--agent-chat)',
  listener: 'var(--agent-listener)',
  memory: 'var(--agent-memory)',
  summary: 'var(--agent-summary)',
  task: 'var(--agent-task)',
  vision: 'var(--agent-vision)',
};

interface Props {
  sseEvents: SSEEvent[];
}

export function ObservationViewer({ sseEvents }: Props) {
  const [observations, setObservations] = useState<ObservationEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterAgent, setFilterAgent] = useState<AgentId | ''>('');
  const [filterType, setFilterType] = useState<ObservationType | ''>('');
  const [autoScroll, setAutoScroll] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [stats, setStats] = useState<{ byType: Record<string, number>; total: number } | null>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);

  // Track observation-sourced SSE events (server maps observations to these named types)
  const OBSERVATION_SSE_TYPES = new Set([
    'memory:update', 'suggestion:new', 'agent:health', 'message:new', 'tool:activity',
  ]);
  const observationEventCount = useMemo(
    () => sseEvents.filter(e => OBSERVATION_SSE_TYPES.has(e.type)).length,
    [sseEvents],
  );

  const fetchObservations = useCallback(async () => {
    try {
      const data = await api.observations.list({
        agent: filterAgent || undefined,
        type: filterType || undefined,
        limit: 200,
      });
      if (!mountedRef.current) return;
      setObservations(data.observations ?? []);
      setError(null);
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to fetch observations');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [filterAgent, filterType]);

  const fetchStats = useCallback(async () => {
    try {
      const res = await fetch('/prism-api/api/observations/stats?hours=1');
      if (!res.ok) return;
      const json = await res.json();
      if (!mountedRef.current) return;
      // Response is wrapped in ok() envelope: { ok, data: { byAgent, byType, total, sinceMs } }
      const data = json.data ?? json;
      if (data.byType && typeof data.total === 'number') {
        setStats({ byType: data.byType, total: data.total });
      }
    } catch {
      // Non-critical
    }
  }, []);

  // Cleanup ref on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    fetchObservations();
    fetchStats();
    const interval = setInterval(() => { fetchObservations(); fetchStats(); }, 15_000);
    return () => clearInterval(interval);
  }, [fetchObservations, fetchStats]);

  // On new observation SSE events, refresh the list (only observation events, not all)
  useEffect(() => {
    if (observationEventCount > 0) {
      fetchObservations();
    }
  }, [observationEventCount, fetchObservations]);

  // Auto-scroll to top when new observations arrive
  useEffect(() => {
    if (autoScroll && listRef.current) {
      listRef.current.scrollTop = 0;
    }
  }, [observations, autoScroll]);

  return (
    <div style={{ maxWidth: '1400px' }}>
      {/* Header */}
      <div style={{ marginBottom: '1.5rem' }}>
        <h1 className="ui-text" style={{ fontSize: '1.375rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
          Observation Viewer
        </h1>
        <p className="ui-text" style={{ color: 'var(--text-secondary)', fontSize: '0.9375rem' }}>
          Real-time feed of ALL agent actions. The anti-black-box view -- everything is visible.
        </p>
      </div>

      {/* Stats bar */}
      {stats && (
        <div style={{
          display: 'flex',
          gap: '1rem',
          marginBottom: '1.25rem',
          flexWrap: 'wrap',
        }}>
          <div className="prism-panel" style={{ padding: '0.5rem 1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span className="mono-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>Last 1h:</span>
            <span className="mono-text" style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)' }}>{stats.total}</span>
          </div>
          {Object.entries(stats.byType).slice(0, 6).map(([type, count]) => (
            <div
              key={type}
              className="prism-panel"
              style={{ padding: '0.5rem 0.75rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
            >
              <span className={OBS_TYPE_CLASSES[type as ObservationType] ?? ''} style={{ fontSize: '0.75rem' }}>
                {OBS_TYPE_LABELS[type as ObservationType] ?? type}
              </span>
              <span className="mono-text" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{count}</span>
            </div>
          ))}
        </div>
      )}

      {/* Filters */}
      <div className="prism-card" style={{ marginBottom: '1.25rem', display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <select
          value={filterAgent}
          onChange={e => setFilterAgent(e.target.value as AgentId | '')}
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
          {AGENT_IDS.map(id => <option key={id} value={id}>{id}</option>)}
        </select>

        <select
          value={filterType}
          onChange={e => setFilterType(e.target.value as ObservationType | '')}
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
          {OBS_TYPES.map(t => <option key={t} value={t}>{OBS_TYPE_LABELS[t]}</option>)}
        </select>

        <label style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', cursor: 'pointer', marginLeft: 'auto' }}>
          <input
            type="checkbox"
            checked={autoScroll}
            onChange={e => setAutoScroll(e.target.checked)}
            style={{ accentColor: 'var(--accent-primary)' }}
          />
          <span className="ui-text" style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
            Auto-scroll
          </span>
        </label>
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

      {/* Observation list */}
      {loading ? (
        <div className="ui-text" style={{ color: 'var(--text-tertiary)', padding: '2rem 0' }}>Loading observations...</div>
      ) : (
        <div
          ref={listRef}
          style={{
            maxHeight: 'calc(100vh - 340px)',
            overflow: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.25rem',
          }}
        >
          {observations.length === 0 ? (
            <div className="ui-text" style={{ color: 'var(--text-tertiary)', padding: '2rem 0' }}>
              No observations found.
            </div>
          ) : observations.map(obs => (
            <ObservationRow
              key={obs.id}
              observation={obs}
              expanded={expandedId === obs.id}
              onToggle={() => setExpandedId(expandedId === obs.id ? null : obs.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ── ObservationRow Component ────────────────────────────────────

function ObservationRow({
  observation: obs,
  expanded,
  onToggle,
}: {
  observation: ObservationEntry;
  expanded: boolean;
  onToggle: () => void;
}) {
  // Guard against snake_case leaking from SQLite rows that weren't mapped through rowToEntry
  const agentId = (obs.agentId ?? (obs as unknown as Record<string, unknown>).agent_id ?? 'unknown') as AgentId;
  const obsType = (obs.type ?? 'agent-decision') as ObservationType;
  const typeClass = OBS_TYPE_CLASSES[obsType] ?? '';
  const agentColor = AGENT_COLORS[agentId] ?? 'var(--text-secondary)';
  const time = new Date(obs.timestamp || Date.now());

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
        borderLeft: `3px solid ${agentColor}`,
      }}
    >
      {/* Main row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
        {/* Timestamp */}
        <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', minWidth: '5.5rem', flexShrink: 0 }}>
          {time.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
          <span style={{ opacity: 0.6 }}>.{String(time.getMilliseconds()).padStart(3, '0')}</span>
        </span>

        {/* Agent */}
        <span className="mono-text" style={{ fontSize: '0.75rem', color: agentColor, minWidth: '4.5rem', flexShrink: 0, fontWeight: 500 }}>
          {agentId}
        </span>

        {/* Type badge */}
        <span className={`mono-text ${typeClass}`} style={{
          fontSize: '0.6875rem',
          padding: '0.125rem 0.5rem',
          borderRadius: 'var(--radius-sm)',
          background: 'var(--bg-tertiary)',
          minWidth: '6rem',
          textAlign: 'center',
          flexShrink: 0,
        }}>
          {OBS_TYPE_LABELS[obsType] ?? obsType}
        </span>

        {/* Summary */}
        <span className="ui-text" style={{
          fontSize: '0.8125rem',
          color: 'var(--text-primary)',
          flex: 1,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: expanded ? 'normal' : 'nowrap',
        }}>
          {obs.summary}
        </span>
      </div>

      {/* Expanded detail */}
      {expanded && (
        <div style={{ marginTop: '0.75rem', paddingLeft: '6.25rem' }}>
          {obs.reasoning && (
            <div style={{ marginBottom: '0.5rem' }}>
              <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Reasoning:
              </span>
              <div className="ai-text" style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                {obs.reasoning}
              </div>
            </div>
          )}

          <div>
            <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Detail:
            </span>
            <pre className="mono-text" style={{
              fontSize: '0.75rem',
              color: 'var(--text-secondary)',
              marginTop: '0.25rem',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              background: 'var(--bg-tertiary)',
              padding: '0.75rem',
              borderRadius: 'var(--radius-sm)',
              maxHeight: '300px',
              overflow: 'auto',
            }}>
              {formatJSON(obs.detail)}
            </pre>
          </div>

          <div className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', marginTop: '0.5rem' }}>
            ID: {obs.id}
          </div>
        </div>
      )}
    </div>
  );
}

function formatJSON(value: unknown): string {
  if (typeof value !== 'string') {
    // Already an object (e.g., from SSE), stringify directly
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  }
  try {
    return JSON.stringify(JSON.parse(value), null, 2);
  } catch {
    return value;
  }
}
