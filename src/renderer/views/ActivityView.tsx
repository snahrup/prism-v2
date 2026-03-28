/**
 * ActivityView -- "What Happened"
 *
 * Real-time timeline of agent observations — the anti-black-box audit trail.
 * Every agent decision, tool invocation, block modification, and failure is
 * shown with agent identity colors, human-readable summaries, and reasoning.
 *
 * Answers: "Is Prism actually doing anything? What did it decide and why?"
 * Claude Cowork design system throughout.
 *
 * Design domain: Mission control timeline / flight recorder / seismograph readout.
 * Signature element: left-edge 3px status rail per row creating a visual seismograph pattern.
 */
import { useState, useEffect, useMemo, useRef } from 'react';
import type { AgentId, ObservationType, ObservationEntry } from '../../shared/agent-types';
import { Loader2, BarChart3, ChevronDown, ArrowUp } from 'lucide-react';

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
  chat: 'var(--agent-chat)',
  listener: 'var(--agent-listener)',
  memory: 'var(--agent-memory)',
  summary: 'var(--agent-summary)',
  task: 'var(--agent-task)',
  vision: 'var(--agent-vision)',
};

const ALL_AGENTS: AgentId[] = ['chat', 'listener', 'memory', 'summary', 'task', 'vision'];

// ── Observation type config ──────────────────────────────────

const TYPE_CONFIG: Record<ObservationType, { label: string; color: string }> = {
  'block-modified':      { label: 'Memory',    color: 'var(--accent-info)' },
  'agent-message':       { label: 'Message',   color: 'var(--accent-secondary)' },
  'tool-invoked':        { label: 'Tool',      color: 'var(--accent-primary)' },
  'tool-result':         { label: 'Result',    color: 'var(--accent-success)' },
  'agent-decision':      { label: 'Decision',  color: 'var(--agent-memory)' },
  'failure':             { label: 'Failure',   color: 'var(--accent-error)' },
  'recovery':            { label: 'Recovery',  color: 'var(--accent-success)' },
  'vision-capture':      { label: 'Vision',    color: 'var(--agent-vision)' },
  'context-budget-trim': { label: 'Budget',    color: 'var(--text-tertiary)' },
  'subprocess-spawn':    { label: 'Spawn',     color: 'var(--agent-task)' },
  'subprocess-exit':     { label: 'Exit',      color: 'var(--agent-task)' },
  'knowledge-extraction': { label: 'Knowledge', color: 'var(--accent-success)' },
  'soul-update':         { label: 'Soul',      color: 'var(--agent-memory)' },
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

/** Classify a timestamp into a time cluster for sticky dividers */
function timeCluster(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 5 * 60_000) return 'Last 5 minutes';
  if (diff < 60 * 60_000) return 'Last hour';
  return 'Earlier';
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

  // Build time-clustered entries with divider insertion points
  const clusteredEntries = useMemo(() => {
    const result: Array<{ type: 'divider'; label: string } | { type: 'entry'; entry: ObservationEntry; index: number }> = [];
    let lastCluster = '';
    filtered.forEach((entry, i) => {
      const cluster = timeCluster(entry.timestamp);
      if (cluster !== lastCluster) {
        result.push({ type: 'divider', label: cluster });
        lastCluster = cluster;
      }
      result.push({ type: 'entry', entry, index: i });
    });
    return result;
  }, [filtered]);

  if (loading) {
    return (
      <div className="prism-grid-bg flex items-center justify-center h-full gap-3" style={{ color: 'var(--text-secondary)' }}>
        <Loader2 className="w-5 h-5 animate-spin" />
        <span className="ui-text" style={{ fontSize: '0.8125rem' }}>Loading activity...</span>
      </div>
    );
  }

  return (
    <div className="prism-grid-bg flex flex-col h-full gs-page-enter" style={{ padding: '1.5rem' }}>
      {/* ── Hero Strip ──────────────────────────────────────── */}
      <div className="shrink-0" style={{ marginBottom: '1rem' }}>
        <div className="flex items-start gap-6 gs-hero-enter" style={{ '--i': 0 } as React.CSSProperties}>
          {/* Title + subtitle */}
          <div style={{ flex: 1 }}>
            <h1 className="ui-text" style={{
              fontSize: '1.25rem', fontWeight: 700,
              color: 'var(--text-primary)', letterSpacing: '-0.01em',
            }}>
              Activity
            </h1>
            <p className="ai-text" style={{
              fontSize: '0.8125rem', color: 'var(--text-tertiary)',
              marginTop: '0.125rem',
            }}>
              What Prism's agents have been doing
            </p>
          </div>

          {/* Dominant metrics */}
          <div className="flex items-end gap-6">
            {/* Total events */}
            <div style={{ textAlign: 'right' }}>
              <span className="mono-text" style={{
                fontSize: '1.5rem', fontWeight: 700, lineHeight: 1,
                color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums',
              }}>
                {entries.length}
              </span>
              <span className="ui-text" style={{
                display: 'block', fontSize: '0.625rem',
                color: 'var(--text-tertiary)', textTransform: 'uppercase',
                letterSpacing: '0.06em', marginTop: '0.125rem',
              }}>
                Total events
              </span>
            </div>
            {/* Divider */}
            <div style={{
              width: '1px', height: '2rem',
              background: 'var(--border-subtle)',
            }} />
            {/* Shown count */}
            <div style={{ textAlign: 'right' }}>
              <span className="mono-text" style={{
                fontSize: '1.5rem', fontWeight: 700, lineHeight: 1,
                color: filtered.length < entries.length ? 'var(--accent-primary)' : 'var(--text-primary)',
                fontVariantNumeric: 'tabular-nums',
              }}>
                {filtered.length}
              </span>
              <span className="ui-text" style={{
                display: 'block', fontSize: '0.625rem',
                color: 'var(--text-tertiary)', textTransform: 'uppercase',
                letterSpacing: '0.06em', marginTop: '0.125rem',
              }}>
                Shown
              </span>
            </div>
          </div>
        </div>

        {/* Per-agent sparkline bars */}
        <div className="flex items-center gap-1 gs-hero-enter" style={{
          '--i': 1, marginTop: '0.625rem',
        } as React.CSSProperties}>
          {ALL_AGENTS.map((agent) => {
            const count = agentCounts[agent] || 0;
            const maxCount = Math.max(...Object.values(agentCounts), 1);
            const widthPct = Math.max((count / maxCount) * 100, 4);
            return (
              <div
                key={agent}
                title={`${agent}: ${count}`}
                style={{
                  height: '3px', borderRadius: '1.5px',
                  background: AGENT_COLORS[agent],
                  width: `${widthPct}%`,
                  opacity: count > 0 ? 0.7 : 0.15,
                  transition: 'width 300ms var(--ease-claude)',
                }}
              />
            );
          })}
        </div>

        {/* ── Unified Filter Toolbar ────────────────────────── */}
        <div
          className="flex items-center gap-1.5 gs-hero-enter"
          style={{
            '--i': 2, marginTop: '0.75rem',
            borderBottom: '1px solid var(--border-subtle)',
            paddingBottom: '0.625rem',
          } as React.CSSProperties}
        >
          {/* Agent pills (left) */}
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

          {/* Vertical divider */}
          <div style={{
            width: '1px', height: '16px',
            background: 'var(--border-default)',
            margin: '0 0.25rem', flexShrink: 0,
          }} />

          {/* Type pills (right) */}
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

      {/* ── Timeline ────────────────────────────────────────── */}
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
          <div className="flex flex-col items-center justify-center h-full gap-3">
            <BarChart3
              className="gs-float"
              style={{
                width: '2rem', height: '2rem', opacity: 0.3,
                color: 'var(--text-tertiary)',
              }}
            />
            <p className="ai-text" style={{ fontSize: '0.875rem', color: 'var(--text-tertiary)', textAlign: 'center' }}>
              {entries.length === 0
                ? 'No activity recorded yet. Agent observations will appear here in real-time.'
                : 'No activity matches your filters.'}
            </p>
          </div>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: '1px', paddingBottom: '1rem' }}>
          {clusteredEntries.map((item, i) => {
            if (item.type === 'divider') {
              return <TimeClusterDivider key={`divider-${item.label}`} label={item.label} />;
            }
            return (
              <ObservationRow key={item.entry.id} entry={item.entry} index={item.index} />
            );
          })}
        </div>
      </div>

      {/* ── Scroll to latest ────────────────────────────────── */}
      {!autoScroll && (
        <button
          onClick={() => {
            setAutoScroll(true);
            if (listRef.current) listRef.current.scrollTop = 0;
          }}
          className="gs-row-hover"
          style={{
            position: 'absolute', bottom: '2rem', right: '2rem',
            display: 'flex', alignItems: 'center', gap: '0.375rem',
            padding: '0.5rem 0.875rem', fontSize: '0.6875rem', fontWeight: 600,
            borderRadius: 'var(--radius-xl)',
            border: '1px solid var(--border-default)',
            background: 'var(--accent-primary)', color: 'var(--text-inverse)',
            cursor: 'pointer', fontFamily: 'var(--font-ui)',
            letterSpacing: '0.02em',
          }}
        >
          <ArrowUp style={{ width: '0.75rem', height: '0.75rem' }} />
          Scroll to latest
        </button>
      )}
    </div>
  );
}

// ── Time Cluster Divider ─────────────────────────────────────

function TimeClusterDivider({ label }: { label: string }) {
  return (
    <div
      style={{
        position: 'sticky', top: 0, zIndex: 5,
        padding: '0.375rem 0.75rem',
        fontSize: '0.5625rem', fontWeight: 600, textTransform: 'uppercase',
        letterSpacing: '0.06em',
        color: 'var(--text-tertiary)',
        fontFamily: 'var(--font-ui)',
        background: 'color-mix(in srgb, var(--bg-primary) 90%, transparent)',
        backdropFilter: 'blur(4px)',
        borderBottom: '1px solid var(--border-subtle)',
      }}
    >
      {label}
    </div>
  );
}

// ── Observation Row ──────────────────────────────────────────

function ObservationRow({ entry, index }: { entry: ObservationEntry; index: number }) {
  const [expanded, setExpanded] = useState(false);
  const agentColor = AGENT_COLORS[entry.agentId] || 'var(--text-tertiary)';
  const typeCfg = TYPE_CONFIG[entry.type] || { label: entry.type, color: 'var(--text-tertiary)' };
  const isFailure = entry.type === 'failure';
  const isDecision = entry.type === 'agent-decision';
  const hasDetail = !!(entry.reasoning || entry.detail);

  return (
    <div
      className="gs-stagger-row gs-row-hover"
      style={{
        '--i': Math.min(index, 15),
        display: 'flex',
        borderLeft: `3px solid ${typeCfg.color}`,
        background: isFailure
          ? 'color-mix(in srgb, var(--accent-error) 5%, transparent)'
          : index % 2 === 1
            ? 'color-mix(in srgb, var(--bg-tertiary) 30%, transparent)'
            : 'transparent',
        borderBottom: '1px solid var(--border-subtle)',
        cursor: hasDetail ? 'pointer' : undefined,
        transition: 'background 150ms var(--ease-claude)',
      } as React.CSSProperties}
      onClick={() => {
        if (hasDetail) setExpanded(!expanded);
      }}
    >
      <div style={{ flex: 1, padding: '0.5rem 0.75rem' }}>
        <div className="flex items-start gap-2.5">
          {/* Timestamp */}
          <span className="mono-text" style={{
            fontSize: '0.5625rem', color: 'var(--text-tertiary)',
            whiteSpace: 'nowrap', flexShrink: 0, marginTop: '0.125rem',
            fontVariantNumeric: 'tabular-nums',
          }}>
            {formatTime(entry.timestamp)}
          </span>

          {/* Agent dot */}
          <span
            style={{
              width: '6px', height: '6px', borderRadius: '50%',
              background: agentColor, marginTop: '0.25rem', flexShrink: 0,
            }}
          />

          {/* Agent name */}
          <span className="ui-text" style={{
            fontSize: '0.625rem', fontWeight: 600, color: agentColor,
            width: '3.5rem', flexShrink: 0,
          }}>
            {entry.agentId}
          </span>

          {/* Type badge — uses color-mix for bg and border */}
          <span style={{
            fontSize: '0.5rem', fontWeight: 600, textTransform: 'uppercase',
            letterSpacing: '0.03em', padding: '0.0625rem 0.375rem',
            borderRadius: 'var(--radius-sm)', flexShrink: 0,
            background: `color-mix(in srgb, ${typeCfg.color} 8%, transparent)`,
            color: typeCfg.color,
            border: `1px solid color-mix(in srgb, ${typeCfg.color} 20%, transparent)`,
          }}>
            {typeCfg.label}
          </span>

          {/* Summary */}
          <span
            className={isDecision ? 'ui-text' : 'ai-text'}
            style={{
              flex: 1, fontSize: isDecision ? '0.75rem' : '0.75rem', lineHeight: 1.4,
              fontWeight: isDecision ? 500 : undefined,
              color: isFailure ? 'var(--accent-error)' : 'var(--text-secondary)',
              overflow: 'hidden', textOverflow: 'ellipsis',
              whiteSpace: expanded ? 'normal' : 'nowrap',
            }}
          >
            {entry.summary}
          </span>

          {/* Expand indicator */}
          {hasDetail && (
            <ChevronDown style={{
              width: '0.75rem', height: '0.75rem',
              color: 'var(--text-tertiary)', flexShrink: 0,
              transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)',
              transition: 'transform 150ms var(--ease-claude)',
            }} />
          )}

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
          <div style={{
            marginTop: '0.5rem', marginLeft: '6.5rem',
            animation: 'gsFadeIn 150ms var(--ease-claude) both',
          }}>
            {entry.reasoning && (
              <div style={{
                marginBottom: '0.5rem',
                borderLeft: '2px solid var(--accent-primary)',
                paddingLeft: '0.75rem',
              }}>
                <span className="ui-text" style={{
                  fontSize: '0.5rem', fontWeight: 600, textTransform: 'uppercase',
                  letterSpacing: '0.04em', color: 'var(--text-tertiary)',
                }}>
                  Reasoning
                </span>
                <p className="ai-text" style={{
                  fontSize: '0.75rem', color: 'var(--text-secondary)',
                  lineHeight: 1.6, marginTop: '0.125rem',
                  fontStyle: 'italic',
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
                  fontSize: '0.625rem',
                  lineHeight: 1.4, marginTop: '0.25rem',
                  whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                  background: 'var(--bg-dark)', color: 'var(--text-inverse)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '0.5rem 0.75rem', margin: 0,
                  maxHeight: '200px', overflowY: 'auto',
                  border: '1px solid var(--border-subtle)',
                }}>
                  {tryPrettyJson(entry.detail)}
                </pre>
              </div>
            )}
          </div>
        )}
      </div>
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
    color: active ? 'var(--text-inverse)' : 'var(--text-secondary)',
    border: active ? 'none' : `1px solid color-mix(in srgb, ${color} 20%, transparent)`,
    cursor: 'pointer',
    fontFamily: 'var(--font-ui)',
    transition: 'all var(--duration-fast) var(--ease-default)',
  };
}
