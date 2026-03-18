/**
 * ActivityView -- "What Happened"
 *
 * Real-time timeline of agent observations — the anti-black-box audit trail.
 * Every agent decision, tool invocation, block modification, and failure is
 * shown with agent identity colors, human-readable summaries, and reasoning.
 *
 * Answers: "Is Prism actually doing anything? What did it decide and why?"
 * Claude Cowork design system throughout.
 */
import { useState, useEffect, useMemo, useRef } from 'react';
import type { AgentId, ObservationType, ObservationEntry } from '../../shared/agent-types';
import { Loader2 } from 'lucide-react';

// ── Normalizer ──────────────────────────────────────────────
// ObservationLog.getRecent() returns raw SQLite rows with snake_case
// column `agent_id`, but ObservationEntry expects camelCase `agentId`.
// Real-time events from ObservationLog.log() already have `agentId`.
// Normalize both shapes so the UI never sees snake_case.

function normalizeEntry(raw: Record<string, unknown>): ObservationEntry {
  return {
    id: raw.id as string,
    timestamp: raw.timestamp as number,
    agentId: (raw.agentId ?? raw.agent_id) as AgentId,
    type: raw.type as ObservationType,
    summary: raw.summary as string,
    detail: raw.detail as string,
    reasoning: (raw.reasoning as string) ?? undefined,
  };
}

// ── Agent identity colors ────────────────────────────────────

const AGENT_COLORS: Record<string, string> = {
  chat: '#C4704B',
  listener: '#7B8FA1',
  memory: '#8B6B9A',
  summary: '#6B8F71',
  task: '#C4944B',
  vision: '#5B8A8A',
};

const ALL_AGENTS: AgentId[] = ['chat', 'listener', 'memory', 'summary', 'task', 'vision'];

// ── Observation type config ──────────────────────────────────

const TYPE_CONFIG: Record<ObservationType, { label: string; color: string }> = {
  'block-modified':      { label: 'Memory',    color: 'var(--accent-info)' },
  'agent-message':       { label: 'Message',   color: 'var(--accent-secondary)' },
  'tool-invoked':        { label: 'Tool',      color: 'var(--accent-primary)' },
  'tool-result':         { label: 'Result',    color: 'var(--accent-success)' },
  'agent-decision':      { label: 'Decision',  color: '#8B6B9A' },
  'failure':             { label: 'Failure',   color: 'var(--accent-error)' },
  'recovery':            { label: 'Recovery',  color: 'var(--accent-success)' },
  'vision-capture':      { label: 'Vision',    color: '#5B8A8A' },
  'context-budget-trim': { label: 'Budget',    color: 'var(--text-tertiary)' },
  'subprocess-spawn':    { label: 'Spawn',     color: '#C4944B' },
  'subprocess-exit':     { label: 'Exit',      color: '#C4944B' },
  'knowledge-extraction': { label: 'Knowledge', color: 'var(--accent-success)' },
  'soul-update':         { label: 'Soul',      color: '#8B6B9A' },
};

const ALL_TYPES: ObservationType[] = [
  'agent-decision', 'block-modified', 'tool-invoked', 'tool-result',
  'agent-message', 'failure', 'recovery', 'vision-capture', 'context-budget-trim',
  'subprocess-spawn', 'subprocess-exit',
  'knowledge-extraction', 'soul-update',
];

// ── Helpers ──────────────────────────────────────────────────

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

// ── Component ────────────────────────────────────────────────

interface Props {
  onBack: () => void;
}

export default function ActivityView({ onBack }: Props) {
  const [entries, setEntries] = useState<ObservationEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [agentFilter, setAgentFilter] = useState<AgentId | 'all'>('all');
  const [typeFilter, setTypeFilter] = useState<ObservationType | 'all'>('all');
  const [autoScroll, setAutoScroll] = useState(true);
  const listRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);

  // Unmount guard
  useEffect(() => {
    return () => { mountedRef.current = false; };
  }, []);

  // Initial load
  useEffect(() => {
    (async () => {
      try {
        const raw = (await window.prism.observations.recent({ limit: 100 })) as Record<string, unknown>[];
        if (!mountedRef.current) return;
        setEntries((raw ?? []).map(normalizeEntry));
      } catch (err) {
        console.error('[ActivityView] Failed to load observations:', err);
      } finally {
        if (mountedRef.current) setLoading(false);
      }
    })();
  }, []);

  // Real-time subscription
  useEffect(() => {
    const dispose = window.prism.observations.onNew((raw: unknown) => {
      if (!mountedRef.current) return;
      const entry = normalizeEntry(raw as Record<string, unknown>);
      setEntries((prev) => [entry, ...prev].slice(0, 500));
    });
    return dispose;
  }, []);

  // Auto-scroll to top on new entries
  useEffect(() => {
    if (autoScroll && listRef.current) {
      listRef.current.scrollTop = 0;
    }
  }, [entries.length, autoScroll]);

  // Filter
  const filtered = useMemo(() => {
    return entries.filter((e) => {
      if (agentFilter !== 'all' && e.agentId !== agentFilter) return false;
      if (typeFilter !== 'all' && e.type !== typeFilter) return false;
      return true;
    });
  }, [entries, agentFilter, typeFilter]);

  // Stats
  const agentCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const e of entries) {
      counts[e.agentId] = (counts[e.agentId] || 0) + 1;
    }
    return counts;
  }, [entries]);

  if (loading) {
    return (
      <div className="prism-grid-bg flex items-center justify-center h-full gap-3" style={{ color: 'var(--text-secondary)' }}>
        <Loader2 className="w-5 h-5 animate-spin" />
        <span className="ui-text" style={{ fontSize: '0.8125rem' }}>Loading activity...</span>
      </div>
    );
  }

  return (
    <div className="prism-grid-bg flex flex-col h-full" style={{ padding: '1.5rem' }}>
      {/* Header */}
      <div className="shrink-0" style={{ marginBottom: '1rem' }}>
        <div className="flex items-center gap-4">
          <div>
            <h1 className="ui-text" style={{ fontSize: '1.125rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              Activity
            </h1>
            <p className="ui-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', marginTop: '0.125rem' }}>
              What Prism's agents have been doing
            </p>
          </div>
          <div className="ml-auto flex items-center gap-3 mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
            <span>
              <strong style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>{entries.length}</strong> events
            </span>
            <span style={{ width: '1px', height: '12px', background: 'var(--border-subtle)' }} />
            <span>
              <strong style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>{filtered.length}</strong> shown
            </span>
          </div>
        </div>

        {/* Agent filter pills */}
        <div className="flex items-center gap-1.5 flex-wrap" style={{ marginTop: '0.75rem' }}>
          <button
            onClick={() => setAgentFilter('all')}
            style={filterPill(agentFilter === 'all', 'var(--text-primary)')}
          >
            All agents
          </button>
          {ALL_AGENTS.map((agent) => {
            const count = agentCounts[agent] || 0;
            const active = agentFilter === agent;
            const color = AGENT_COLORS[agent];
            return (
              <button
                key={agent}
                onClick={() => setAgentFilter(active ? 'all' : agent)}
                style={filterPill(active, color)}
              >
                <span style={{
                  width: '5px', height: '5px', borderRadius: '50%',
                  background: color, flexShrink: 0,
                }} />
                {agent}
                {count > 0 && (
                  <span style={{ opacity: 0.6, fontSize: '0.5625rem' }}>{count}</span>
                )}
              </button>
            );
          })}
        </div>

        {/* Type filter pills */}
        <div className="flex items-center gap-1 flex-wrap" style={{ marginTop: '0.5rem' }}>
          <button
            onClick={() => setTypeFilter('all')}
            style={filterPill(typeFilter === 'all', 'var(--text-primary)', true)}
          >
            All types
          </button>
          {ALL_TYPES.map((type) => {
            const cfg = TYPE_CONFIG[type];
            const active = typeFilter === type;
            return (
              <button
                key={type}
                onClick={() => setTypeFilter(active ? 'all' : type)}
                style={filterPill(active, cfg.color, true)}
              >
                {cfg.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Timeline */}
      <div
        ref={listRef}
        className="flex-1 min-h-0 overflow-y-auto"
        style={{ paddingRight: '0.5rem' }}
        onScroll={(e) => {
          const el = e.currentTarget;
          setAutoScroll(el.scrollTop < 50);
        }}
      >
        {filtered.length === 0 && (
          <div className="flex items-center justify-center h-full">
            <p className="ai-text" style={{ fontSize: '0.875rem', color: 'var(--text-tertiary)', textAlign: 'center' }}>
              {entries.length === 0
                ? 'No activity recorded yet. Agent observations will appear here in real-time.'
                : 'No activity matches your filters.'}
            </p>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', paddingBottom: '1rem' }}>
          {filtered.map((entry) => (
            <ObservationRow key={entry.id} entry={entry} />
          ))}
        </div>
      </div>

      {/* Auto-scroll indicator */}
      {!autoScroll && (
        <button
          onClick={() => {
            setAutoScroll(true);
            if (listRef.current) listRef.current.scrollTop = 0;
          }}
          style={{
            position: 'absolute', bottom: '2rem', right: '2rem',
            padding: '0.375rem 0.75rem', fontSize: '0.75rem',
            borderRadius: 'var(--radius-md)', border: 'none',
            background: 'var(--accent-primary)', color: 'var(--text-inverse)',
            cursor: 'pointer', fontFamily: 'var(--font-ui)',
            boxShadow: 'var(--shadow-md)',
          }}
        >
          Scroll to latest
        </button>
      )}
    </div>
  );
}

// ── Observation Row ──────────────────────────────────────────

function ObservationRow({ entry }: { entry: ObservationEntry }) {
  const [expanded, setExpanded] = useState(false);
  const agentColor = AGENT_COLORS[entry.agentId] || 'var(--text-tertiary)';
  const typeCfg = TYPE_CONFIG[entry.type] || { label: entry.type, color: 'var(--text-tertiary)' };
  const isFailure = entry.type === 'failure';

  return (
    <div
      className="prism-card"
      style={{
        padding: '0.5rem 0.75rem',
        cursor: entry.reasoning || entry.detail ? 'pointer' : undefined,
        borderColor: isFailure ? 'rgba(184, 92, 92, 0.3)' : undefined,
      }}
      onClick={() => {
        if (entry.reasoning || entry.detail) setExpanded(!expanded);
      }}
    >
      <div className="flex items-start gap-2.5">
        {/* Timestamp */}
        <span className="mono-text" style={{
          fontSize: '0.5625rem', color: 'var(--text-tertiary)',
          whiteSpace: 'nowrap', flexShrink: 0, marginTop: '0.15rem',
          fontVariantNumeric: 'tabular-nums',
        }}>
          {formatTime(entry.timestamp)}
        </span>

        {/* Agent dot */}
        <span
          style={{
            width: '6px', height: '6px', borderRadius: '50%',
            background: agentColor, marginTop: '0.3rem', flexShrink: 0,
            boxShadow: `0 0 4px ${agentColor}40`,
          }}
        />

        {/* Agent name */}
        <span className="ui-text" style={{
          fontSize: '0.625rem', fontWeight: 600, color: agentColor,
          width: '3.5rem', flexShrink: 0,
        }}>
          {entry.agentId}
        </span>

        {/* Type badge */}
        <span style={{
          fontSize: '0.5rem', fontWeight: 600, textTransform: 'uppercase',
          letterSpacing: '0.03em', padding: '0.0625rem 0.375rem',
          borderRadius: 'var(--radius-sm)', flexShrink: 0,
          background: `${typeCfg.color}15`,
          color: typeCfg.color,
          border: `1px solid ${typeCfg.color}30`,
        }}>
          {typeCfg.label}
        </span>

        {/* Summary */}
        <span
          className="ai-text"
          style={{
            flex: 1, fontSize: '0.75rem', lineHeight: 1.4,
            color: isFailure ? 'var(--accent-error)' : 'var(--text-secondary)',
            overflow: 'hidden', textOverflow: 'ellipsis',
            whiteSpace: expanded ? 'normal' : 'nowrap',
          }}
        >
          {entry.summary}
        </span>

        {/* Time ago */}
        <span className="mono-text" style={{
          fontSize: '0.5rem', color: 'var(--text-tertiary)',
          whiteSpace: 'nowrap', flexShrink: 0,
        }}>
          {timeAgo(entry.timestamp)}
        </span>
      </div>

      {/* Expanded: reasoning + detail */}
      {expanded && (
        <div style={{ marginTop: '0.5rem', marginLeft: '6.5rem' }}>
          {entry.reasoning && (
            <div style={{ marginBottom: '0.375rem' }}>
              <span className="ui-text" style={{
                fontSize: '0.5rem', fontWeight: 600, textTransform: 'uppercase',
                letterSpacing: '0.04em', color: 'var(--text-tertiary)',
              }}>
                Reasoning
              </span>
              <p className="mono-text" style={{
                fontSize: '0.6875rem', color: 'var(--accent-secondary)',
                lineHeight: 1.5, marginTop: '0.125rem',
              }}>
                {entry.reasoning}
              </p>
            </div>
          )}
          {entry.detail && (
            <div>
              <span className="ui-text" style={{
                fontSize: '0.5rem', fontWeight: 600, textTransform: 'uppercase',
                letterSpacing: '0.04em', color: 'var(--text-tertiary)',
              }}>
                Detail
              </span>
              <pre className="mono-text" style={{
                fontSize: '0.625rem', color: 'var(--text-tertiary)',
                lineHeight: 1.4, marginTop: '0.125rem',
                whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-sm)',
                padding: '0.375rem 0.5rem', margin: 0,
                maxHeight: '200px', overflowY: 'auto',
              }}>
                {tryPrettyJson(entry.detail)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Helpers ──────────────────────────────────────────────────

function tryPrettyJson(s: unknown): string {
  if (typeof s !== 'string') {
    try { return JSON.stringify(s, null, 2); } catch { return String(s); }
  }
  try {
    return JSON.stringify(JSON.parse(s), null, 2);
  } catch {
    return s;
  }
}

function filterPill(active: boolean, color: string, small?: boolean): React.CSSProperties {
  return {
    display: 'flex', alignItems: 'center', gap: '0.25rem',
    padding: small ? '0.1875rem 0.5rem' : '0.25rem 0.625rem',
    borderRadius: 'var(--radius-xl)',
    fontSize: small ? '0.5625rem' : '0.625rem',
    fontWeight: 500,
    background: active ? color : 'var(--bg-tertiary)',
    color: active ? '#fff' : 'var(--text-secondary)',
    border: active ? 'none' : `1px solid ${color}30`,
    cursor: 'pointer',
    fontFamily: 'var(--font-ui)',
  };
}
