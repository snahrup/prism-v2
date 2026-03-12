import React, { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../lib/api-client';
import type { SSEEvent } from '../lib/sse-client';
import type { AgentHealth, AgentId } from '@shared/agent-types';

// ── Agent color map (from design system CSS vars) ───────────────

const AGENT_COLORS: Record<AgentId, string> = {
  chat: 'var(--agent-chat)',
  listener: 'var(--agent-listener)',
  memory: 'var(--agent-memory)',
  summary: 'var(--agent-summary)',
  task: 'var(--agent-task)',
  vision: 'var(--agent-vision)',
};

const DEFAULT_AGENT_COLOR = 'var(--text-tertiary)';

const AGENT_LABELS: Record<AgentId, string> = {
  chat: 'Chat Agent',
  listener: 'Listener Agent',
  memory: 'Memory Agent',
  summary: 'Summary Agent',
  task: 'Task Agent',
  vision: 'Vision Agent',
};

interface Props {
  sseEvents: SSEEvent[];
}

// Monotonically increasing counter for stable SSE event keys
let sseKeyCounter = 0;

export function AgentMonitor({ sseEvents }: Props) {
  const [agents, setAgents] = useState<AgentHealth[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [restarting, setRestarting] = useState<string | null>(null);

  // Guard against state updates after unmount
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Track restart timeout for cleanup
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Debounce timer for SSE-triggered refreshes
  const sseDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchAgents = useCallback(async () => {
    try {
      const data = await api.agents.list();
      if (!mountedRef.current) return;
      setAgents(data.agents);
      setError(null);
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to fetch agents');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  // Initial fetch + periodic refresh
  useEffect(() => {
    fetchAgents();
    const interval = setInterval(fetchAgents, 10_000);
    return () => clearInterval(interval);
  }, [fetchAgents]);

  // Refresh on SSE health events (debounced to prevent fetch storms)
  const prevSSELengthRef = useRef(sseEvents.length);
  useEffect(() => {
    if (sseEvents.length > 0 && sseEvents.length !== prevSSELengthRef.current) {
      prevSSELengthRef.current = sseEvents.length;
      // Debounce: wait 500ms after last SSE event before fetching
      if (sseDebounceRef.current) clearTimeout(sseDebounceRef.current);
      sseDebounceRef.current = setTimeout(() => {
        if (mountedRef.current) fetchAgents();
      }, 500);
    }
    return () => {
      if (sseDebounceRef.current) clearTimeout(sseDebounceRef.current);
    };
  }, [sseEvents.length, fetchAgents]);

  const handleRestart = async (agentId: AgentId) => {
    setRestarting(agentId);
    try {
      await api.agents.restart(agentId);
      // Refresh after a brief delay to let the agent restart
      restartTimerRef.current = setTimeout(() => {
        if (mountedRef.current) fetchAgents();
      }, 2000);
    } catch (e) {
      if (!mountedRef.current) return;
      setError(`Restart failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      if (mountedRef.current) setRestarting(null);
    }
  };

  // Cleanup restart timer on unmount
  useEffect(() => {
    return () => {
      if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
    };
  }, []);

  if (loading) {
    return (
      <div style={{ padding: '2rem' }}>
        <div className="ui-text" style={{ color: 'var(--text-tertiary)' }}>
          Loading agent status...
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: '1400px' }}>
      {/* Header */}
      <div style={{ marginBottom: '2rem' }}>
        <h1 className="ui-text" style={{
          fontSize: '1.375rem',
          fontWeight: 700,
          color: 'var(--text-primary)',
          marginBottom: '0.5rem',
        }}>
          Agent Monitor
        </h1>
        <p className="ui-text" style={{ color: 'var(--text-secondary)', fontSize: '0.9375rem' }}>
          Live health, circuit state, and performance for all {agents.length} agents.
        </p>
        {error && (
          <div style={{
            marginTop: '0.75rem',
            padding: '0.625rem 1rem',
            background: 'var(--accent-error)',
            color: 'var(--text-inverse)',
            borderRadius: 'var(--radius-md)',
            fontSize: '0.875rem',
          }}>
            {error}
          </div>
        )}
      </div>

      {/* Agent Grid */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fill, minmax(380px, 1fr))',
        gap: '1.25rem',
      }}>
        {agents.map(agent => (
          <AgentCard
            key={agent.agentId}
            agent={agent}
            onRestart={handleRestart}
            isRestarting={restarting === agent.agentId}
          />
        ))}
      </div>

      {/* Recent SSE Events */}
      {sseEvents.length > 0 && (
        <div style={{ marginTop: '2rem' }}>
          <h2 className="ui-text" style={{
            fontSize: '1rem',
            fontWeight: 600,
            color: 'var(--text-primary)',
            marginBottom: '1rem',
          }}>
            Recent Health Events
          </h2>
          <div className="prism-card" style={{ padding: '1rem' }}>
            {sseEvents.slice(0, 10).map((event, i) => {
              const data = (event.data != null && typeof event.data === 'object')
                ? event.data as Record<string, unknown>
                : {} as Record<string, unknown>;
              const agentId = data.agentId as AgentId | undefined;
              const dotColor = (agentId && AGENT_COLORS[agentId]) ?? DEFAULT_AGENT_COLOR;
              const eventKey = `sse-${event.timestamp ?? 0}-${i}-${sseKeyCounter++}`;
              return (
                <div
                  key={eventKey}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.75rem',
                    padding: '0.5rem 0',
                    borderBottom: i < Math.min(sseEvents.length, 10) - 1 ? '1px solid var(--border-subtle)' : 'none',
                  }}
                >
                  <span
                    className="agent-dot active"
                    style={{ background: dotColor }}
                  />
                  <span className="mono-text" style={{ color: 'var(--text-tertiary)', fontSize: '0.75rem', minWidth: '5rem' }}>
                    {formatTimestamp(event.timestamp ?? Date.now())}
                  </span>
                  <span className="mono-text" style={{ color: 'var(--text-secondary)' }}>
                    {String(agentId ?? '')}
                  </span>
                  <span className="ui-text" style={{ color: 'var(--text-primary)', fontSize: '0.875rem' }}>
                    {String(data.summary ?? data.type ?? '')}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ── AgentCard Component ─────────────────────────────────────────

function AgentCard({
  agent,
  onRestart,
  isRestarting,
}: {
  agent: AgentHealth;
  onRestart: (id: AgentId) => void;
  isRestarting: boolean;
}) {
  const color = AGENT_COLORS[agent.agentId] ?? DEFAULT_AGENT_COLOR;
  const statusClass =
    agent.status === 'healthy' ? 'healthy' :
    agent.status === 'degraded' ? 'degraded' :
    agent.status === 'unhealthy' ? 'unhealthy' :
    agent.status === 'starting' ? 'starting' : 'stopped';

  const circuitLabel =
    agent.circuitState === 'closed' ? 'Closed (OK)' :
    agent.circuitState === 'open' ? 'OPEN (tripped)' :
    agent.circuitState === 'half-open' ? 'Half-Open (probing)' :
    String(agent.circuitState ?? 'unknown');

  const circuitColor =
    agent.circuitState === 'closed' ? 'var(--accent-success)' :
    agent.circuitState === 'open' ? 'var(--accent-error)' :
    'var(--accent-warning)';

  const queriesTotal = agent.queriesTotal ?? 0;
  const queriesFailed = agent.queriesFailed ?? 0;
  const avgResponseMs = agent.avgResponseMs ?? 0;
  const errorCount = agent.errorCount ?? 0;

  const successRate = queriesTotal > 0
    ? ((1 - queriesFailed / queriesTotal) * 100).toFixed(1)
    : '100.0';

  return (
    <div className="prism-card" style={{ padding: 0, overflow: 'hidden' }}>
      {/* Color bar at top */}
      <div style={{ height: '3px', background: color }} />

      <div style={{ padding: '1.25rem 1.5rem' }}>
        {/* Header row */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <span className={`agent-dot ${statusClass} ${agent.status === 'healthy' ? 'active' : ''}`} />
            <div>
              <div className="ui-text" style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.9375rem' }}>
                {AGENT_LABELS[agent.agentId]}
              </div>
              <div className="mono-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
                {agent.agentId}
              </div>
            </div>
          </div>

          <button
            onClick={() => onRestart(agent.agentId)}
            disabled={isRestarting}
            style={{
              padding: '0.375rem 0.75rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-default)',
              background: isRestarting ? 'var(--bg-tertiary)' : 'var(--bg-elevated)',
              color: isRestarting ? 'var(--text-tertiary)' : 'var(--text-secondary)',
              fontSize: '0.8125rem',
              cursor: isRestarting ? 'wait' : 'pointer',
              transition: 'all var(--duration-fast) var(--ease-default)',
            }}
          >
            {isRestarting ? 'Restarting...' : 'Restart'}
          </button>
        </div>

        {/* Stats grid */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: '0.75rem',
          marginBottom: '1rem',
        }}>
          <StatCell label="Status" value={agent.status} color={color} />
          <StatCell label="Circuit" value={circuitLabel} color={circuitColor} />
          <StatCell label="Queries" value={String(queriesTotal)} />
          <StatCell label="Success Rate" value={`${successRate}%`} color={parseFloat(successRate) >= 95 ? 'var(--accent-success)' : 'var(--accent-warning)'} />
          <StatCell label="Avg Response" value={`${avgResponseMs.toFixed(0)}ms`} />
          <StatCell label="Uptime" value={formatDuration(agent.uptime ?? 0)} />
          <StatCell label="Errors" value={String(errorCount)} color={errorCount > 0 ? 'var(--accent-error)' : undefined} />
          <StatCell label="Last Activity" value={agent.lastActivity > 0 ? formatTimestamp(agent.lastActivity) : 'never'} />
        </div>
      </div>
    </div>
  );
}

// ── StatCell Component ──────────────────────────────────────────

function StatCell({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div>
      <div className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.125rem' }}>
        {label}
      </div>
      <div className="mono-text" style={{ fontSize: '0.8125rem', color: color ?? 'var(--text-primary)', fontWeight: 500 }}>
        {value}
      </div>
    </div>
  );
}

// ── Time Helpers ────────────────────────────────────────────────

function formatTimestamp(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}
