import React, { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../lib/api-client';
import type { ToolInfo } from '@shared/api-types';

export function ToolRegistry() {
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const fetchTools = useCallback(async () => {
    try {
      const data = await api.tools.list();
      if (!mountedRef.current) return;
      setTools(Array.isArray(data.tools) ? data.tools : []);
      setError(null);
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to fetch tools');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTools();
  }, [fetchTools]);

  const handleToggle = async (toolName: string) => {
    setToggling(toolName);
    try {
      const result = await api.tools.toggle(toolName);
      if (!mountedRef.current) return;
      setTools(prev =>
        prev.map(t => t.name === toolName ? { ...t, enabled: result.enabled } : t)
      );
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Toggle failed');
    } finally {
      if (mountedRef.current) setToggling(null);
    }
  };

  // Filter tools by search — guard against missing description
  const query = searchQuery.trim().toLowerCase();
  const filteredTools = tools.filter(t =>
    !query ||
    (t.name ?? '').toLowerCase().includes(query) ||
    (t.description ?? '').toLowerCase().includes(query)
  );

  // Group by enabled/disabled
  const enabledTools = filteredTools.filter(t => t.enabled);
  const disabledTools = filteredTools.filter(t => !t.enabled);

  return (
    <div style={{ maxWidth: '1200px' }}>
      {/* Header */}
      <div style={{ marginBottom: '1.5rem' }}>
        <h1 className="ui-text" style={{ fontSize: '1.375rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
          Tool Registry
        </h1>
        <p className="ui-text" style={{ color: 'var(--text-secondary)', fontSize: '0.9375rem' }}>
          {tools.length} registered tools. {enabledTools.length} enabled, {disabledTools.length} disabled.
        </p>
      </div>

      {/* Search */}
      <div className="prism-card" style={{ marginBottom: '1.25rem' }}>
        <input
          type="text"
          placeholder="Search tools..."
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          className="mono-text"
          style={{
            width: '100%',
            padding: '0.625rem 1rem',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-default)',
            background: 'var(--bg-primary)',
            color: 'var(--text-primary)',
            fontSize: '0.875rem',
            outline: 'none',
          }}
        />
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
        <div className="ui-text" style={{ color: 'var(--text-tertiary)', padding: '2rem 0' }}>Loading tools...</div>
      ) : filteredTools.length === 0 ? (
        <div className="ui-text" style={{ color: 'var(--text-tertiary)', padding: '2rem 0' }}>No tools found.</div>
      ) : (
        <>
          {/* Enabled Tools */}
          {enabledTools.length > 0 && (
            <div style={{ marginBottom: '2rem' }}>
              <h2 className="ui-text" style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--accent-success)', marginBottom: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Enabled ({enabledTools.length})
              </h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '0.75rem' }}>
                {enabledTools.map(tool => (
                  <ToolCard
                    key={tool.name}
                    tool={tool}
                    onToggle={() => handleToggle(tool.name)}
                    isToggling={toggling === tool.name}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Disabled Tools */}
          {disabledTools.length > 0 && (
            <div>
              <h2 className="ui-text" style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-tertiary)', marginBottom: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Disabled ({disabledTools.length})
              </h2>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '0.75rem' }}>
                {disabledTools.map(tool => (
                  <ToolCard
                    key={tool.name}
                    tool={tool}
                    onToggle={() => handleToggle(tool.name)}
                    isToggling={toggling === tool.name}
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// ── ToolCard Component ──────────────────────────────────────────

function ToolCard({
  tool,
  onToggle,
  isToggling,
}: {
  tool: ToolInfo;
  onToggle: () => void;
  isToggling: boolean;
}) {
  return (
    <div className="prism-card" style={{ padding: 0, overflow: 'hidden', opacity: tool.enabled ? 1 : 0.7 }}>
      <div style={{ height: '2px', background: tool.enabled ? 'var(--accent-success)' : 'var(--text-tertiary)' }} />

      <div style={{ padding: '1rem 1.25rem' }}>
        {/* Header row */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
          <div style={{ flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span className="mono-text" style={{ fontSize: '0.875rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                {tool.name}
              </span>
              {/* Health indicator */}
              <span className={`agent-dot ${tool.healthy ? 'healthy' : 'unhealthy'}`} />
            </div>
            <div className="ui-text" style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: '0.25rem', lineHeight: 1.4 }}>
              {tool.description ?? 'No description'}
            </div>
          </div>

          {/* Toggle button */}
          <button
            onClick={onToggle}
            disabled={isToggling}
            style={{
              padding: '0.375rem 0.75rem',
              borderRadius: 'var(--radius-sm)',
              border: `1px solid ${tool.enabled ? 'var(--accent-error)' : 'var(--accent-success)'}`,
              background: 'transparent',
              color: tool.enabled ? 'var(--accent-error)' : 'var(--accent-success)',
              fontSize: '0.75rem',
              cursor: isToggling ? 'wait' : 'pointer',
              flexShrink: 0,
              marginLeft: '0.75rem',
            }}
          >
            {isToggling ? '...' : tool.enabled ? 'Disable' : 'Enable'}
          </button>
        </div>

        {/* Stats row */}
        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
          <StatChip label="Uses" value={String(tool.useCount ?? 0)} />
          {tool.lastUsed && (
            <StatChip label="Last Used" value={new Date(tool.lastUsed).toLocaleTimeString()} />
          )}
          {Array.isArray(tool.permissions) && tool.permissions.length > 0 && (
            <StatChip label="Permissions" value={tool.permissions.join(', ')} />
          )}
        </div>
      </div>
    </div>
  );
}

function StatChip({ label, value }: { label: string; value: string }) {
  return (
    <span className="mono-text" style={{
      fontSize: '0.6875rem',
      color: 'var(--text-tertiary)',
      padding: '0.125rem 0.5rem',
      background: 'var(--bg-tertiary)',
      borderRadius: 'var(--radius-sm)',
    }}>
      {label}: <span style={{ color: 'var(--text-secondary)' }}>{value}</span>
    </span>
  );
}
