/**
 * Knowledge Graph — GraphRAG Workbench Dashboard View
 *
 * Uses the Prism API client (api.graphrag.*) for all data access.
 * Subscribes to SSE events for real-time reactivity.
 * Claude Cowork design system: warm neutrals, gridlines, terracotta accent.
 */
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { api } from '../lib/api-client';
import { createReconnectingSSE } from '../lib/sse-client';

// ── Types ───────────────────────────────────────────────────────

interface CorpusStats {
  entities: number;
  relationships: number;
  communities: number;
  text_units?: number;
  last_index_time?: string;
}

interface StatusData {
  configured: boolean;
  connected?: boolean;
  baseUrl?: string;
  kgName?: string;
  corpusStats?: CorpusStats;
  error?: string;
}

interface Entity {
  id: string;
  title: string;
  description?: string;
  type?: string;
}

interface Relationship {
  source: string;
  target: string;
  description?: string;
  weight?: number;
}

// ── Component ───────────────────────────────────────────────────

export function KnowledgeGraph() {
  const [status, setStatus] = useState<StatusData | null>(null);
  const [entities, setEntities] = useState<Entity[]>([]);
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [queryInput, setQueryInput] = useState('');
  const [queryResult, setQueryResult] = useState<string | null>(null);
  const [querying, setQuerying] = useState(false);
  const mountedRef = useRef(true);
  const fetchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Track mount state for async safety
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const fetchAll = useCallback(async () => {
    try {
      const statusData = await api.graphrag.status();
      if (!mountedRef.current) return;
      setStatus(statusData as StatusData);
      setError(null);

      if (statusData.connected && statusData.corpusStats && statusData.corpusStats.entities > 0) {
        const [entData, relData] = await Promise.all([
          api.graphrag.entities().catch(() => ({ entities: [], count: 0 })),
          api.graphrag.relationships().catch(() => ({ relationships: [], count: 0 })),
        ]);
        if (!mountedRef.current) return;
        setEntities(Array.isArray(entData.entities) ? entData.entities as Entity[] : []);
        setRelationships(Array.isArray(relData.relationships) ? relData.relationships as Relationship[] : []);
      }
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to reach Prism API');
      setStatus(null);
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, []);

  // Debounced fetchAll for SSE-triggered refreshes
  const debouncedFetchAll = useCallback(() => {
    if (fetchDebounceRef.current) {
      clearTimeout(fetchDebounceRef.current);
    }
    fetchDebounceRef.current = setTimeout(() => {
      fetchDebounceRef.current = null;
      fetchAll();
    }, 500);
  }, [fetchAll]);

  // Clear debounce timer on unmount
  useEffect(() => {
    return () => {
      if (fetchDebounceRef.current) {
        clearTimeout(fetchDebounceRef.current);
      }
    };
  }, []);

  // Initial load
  useEffect(() => { fetchAll(); }, [fetchAll]);

  // SSE subscription for real-time updates instead of polling
  useEffect(() => {
    const sse = createReconnectingSSE(
      (event) => {
        if (
          event.type === 'memory:update' ||
          event.type === 'tool:activity'
        ) {
          const data = event.data as Record<string, unknown> | undefined;
          if (
            event.type === 'memory:update' ||
            (data && typeof data.tool === 'string' && data.tool.startsWith('graphrag.'))
          ) {
            debouncedFetchAll();
          }
        }
      },
    );
    sse.start();
    return () => sse.stop();
  }, [debouncedFetchAll]);

  const handleQuery = async () => {
    if (!queryInput.trim() || querying) return;
    setQuerying(true);
    setQueryResult(null);
    try {
      const result = await api.graphrag.query(queryInput, 'local');
      if (!mountedRef.current) return;
      setQueryResult(result.answer || 'No answer returned.');
    } catch (e) {
      if (!mountedRef.current) return;
      setQueryResult(`Query failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      if (mountedRef.current) {
        setQuerying(false);
      }
    }
  };

  // Memoize degree map to avoid O(n*m) on every render
  const degreeMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of relationships) {
      map.set(r.source, (map.get(r.source) || 0) + 1);
      map.set(r.target, (map.get(r.target) || 0) + 1);
    }
    return map;
  }, [relationships]);

  // Memoize topEntities using pre-computed degree map
  const topEntities = useMemo(() => {
    return [...entities]
      .sort((a, b) => (degreeMap.get(b.id) || 0) - (degreeMap.get(a.id) || 0))
      .slice(0, 12);
  }, [entities, degreeMap]);

  // ── Loading ─────────────────────────────────────────────────────

  if (loading) {
    return (
      <div style={{ padding: '2rem' }}>
        <div className="ui-text" style={{ color: 'var(--text-tertiary)' }}>
          Connecting to GraphRAG via Prism API...
        </div>
      </div>
    );
  }

  // ── Not Configured / Not Connected ────────────────────────────

  if (!status || !status.configured) {
    return (
      <div style={{ padding: '2rem' }}>
        <h2 className="ui-text" style={{
          fontSize: '1.5rem', fontWeight: 700,
          color: 'var(--text-primary)', marginBottom: '1rem',
        }}>
          Knowledge Graph
        </h2>
        <div style={{
          background: 'var(--bg-secondary)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '0.75rem', padding: '2rem',
        }}>
          <div className="ui-text" style={{ color: 'var(--text-secondary)', marginBottom: '0.75rem' }}>
            GraphRAG is not configured.
          </div>
          <div className="mono-text" style={{ color: 'var(--text-tertiary)', fontSize: '0.8125rem', lineHeight: 1.6 }}>
            Set <span style={{ color: 'var(--accent)' }}>graphragBaseUrl</span> in Prism settings to connect to your GraphRAG Workbench instance.
          </div>
        </div>
      </div>
    );
  }

  if (!status.connected) {
    return (
      <div style={{ padding: '2rem' }}>
        <h2 className="ui-text" style={{
          fontSize: '1.5rem', fontWeight: 700,
          color: 'var(--text-primary)', marginBottom: '1rem',
        }}>
          Knowledge Graph
        </h2>
        <div style={{
          background: 'var(--bg-secondary)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '0.75rem', padding: '2rem',
        }}>
          <div className="ui-text" style={{ color: 'var(--text-secondary)', marginBottom: '0.75rem' }}>
            Cannot connect to GraphRAG Workbench.
          </div>
          <div className="mono-text" style={{ color: 'var(--text-tertiary)', fontSize: '0.8125rem', lineHeight: 1.6 }}>
            Configured URL: <span style={{ color: 'var(--accent)' }}>{status.baseUrl || '(unknown)'}</span>
          </div>
          {status.error && (
            <div className="mono-text" style={{ color: 'var(--accent-error)', fontSize: '0.8125rem', marginTop: '0.5rem' }}>
              {status.error}
            </div>
          )}
          <div className="mono-text" style={{ color: 'var(--text-tertiary)', fontSize: '0.8125rem', marginTop: '0.5rem' }}>
            Make sure GraphRAG Workbench is running: <code>cd graphrag-workbench && npm run dev</code>
          </div>
        </div>
      </div>
    );
  }

  // ── Connected View ──────────────────────────────────────────────

  const stats = status.corpusStats;

  return (
    <div style={{ padding: '0' }}>

      {/* ── Header ──────────────────────────────────────────── */}
      <div style={{
        display: 'flex', alignItems: 'center',
        justifyContent: 'space-between', marginBottom: '1.5rem',
      }}>
        <div>
          <h2 className="ui-text" style={{
            fontSize: '1.5rem', fontWeight: 700,
            color: 'var(--text-primary)', margin: 0,
          }}>
            Knowledge Graph
          </h2>
          {status.kgName && (
            <div className="mono-text" style={{
              fontSize: '0.8125rem', color: 'var(--text-tertiary)',
              marginTop: '0.25rem',
            }}>
              {status.kgName}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
            <span className="agent-dot healthy active" />
            <span className="mono-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
              Connected
            </span>
          </div>
          {status.baseUrl && (
            <a
              href={status.baseUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: 'inline-flex', alignItems: 'center', gap: '0.375rem',
                padding: '0.375rem 0.75rem', background: 'var(--accent)',
                color: 'var(--bg-primary)', borderRadius: '0.375rem',
                fontSize: '0.8125rem', fontWeight: 600, textDecoration: 'none',
                transition: 'opacity 0.15s',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.opacity = '0.85')}
              onMouseLeave={(e) => (e.currentTarget.style.opacity = '1')}
            >
              Open 3D Workbench &#x2197;
            </a>
          )}
        </div>
      </div>

      {error && (
        <div style={{
          background: 'rgba(220, 53, 69, 0.1)',
          border: '1px solid rgba(220, 53, 69, 0.3)',
          borderRadius: '0.5rem', padding: '0.75rem 1rem', marginBottom: '1rem',
        }}>
          <span className="mono-text" style={{ color: '#dc3545', fontSize: '0.8125rem' }}>{error}</span>
        </div>
      )}

      {/* ── Stats Cards ─────────────────────────────────────── */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))',
        gap: '1rem', marginBottom: '1.5rem',
      }}>
        <StatCard label="Entities" value={stats?.entities ?? 0} accent="var(--accent)" />
        <StatCard label="Relationships" value={stats?.relationships ?? 0} accent="var(--agent-listener)" />
        <StatCard label="Communities" value={stats?.communities ?? 0} accent="var(--agent-memory)" />
        <StatCard label="Text Units" value={stats?.text_units ?? 0} accent="var(--agent-chat)" />
      </div>

      {/* ── Query Panel ─────────────────────────────────────── */}
      <div style={{
        background: 'var(--bg-secondary)',
        border: '1px solid var(--border-subtle)',
        borderRadius: '0.75rem', padding: '1.25rem', marginBottom: '1.5rem',
      }}>
        <div className="ui-text" style={{
          fontSize: '0.875rem', fontWeight: 600,
          color: 'var(--text-primary)', marginBottom: '0.75rem',
        }}>
          Query Knowledge Graph
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <input
            type="text"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleQuery()}
            placeholder="Ask a question about your knowledge graph..."
            style={{
              flex: 1, padding: '0.5rem 0.75rem',
              background: 'var(--bg-primary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: '0.375rem', color: 'var(--text-primary)',
              fontSize: '0.875rem', fontFamily: 'var(--font-ui)', outline: 'none',
            }}
          />
          <button
            onClick={handleQuery}
            disabled={querying || !queryInput.trim()}
            style={{
              padding: '0.5rem 1rem',
              background: querying ? 'var(--bg-tertiary)' : 'var(--accent)',
              color: 'var(--bg-primary)', border: 'none',
              borderRadius: '0.375rem', fontSize: '0.8125rem', fontWeight: 600,
              cursor: querying ? 'wait' : 'pointer',
              opacity: !queryInput.trim() ? 0.5 : 1,
              transition: 'opacity 0.15s',
            }}
          >
            {querying ? 'Querying...' : 'Search'}
          </button>
        </div>
        {queryResult && (
          <div style={{
            marginTop: '1rem', padding: '1rem',
            background: 'var(--bg-primary)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '0.5rem', maxHeight: '300px', overflow: 'auto',
          }}>
            <div className="ai-text" style={{
              fontSize: '0.875rem', color: 'var(--text-secondary)',
              lineHeight: 1.6, whiteSpace: 'pre-wrap',
            }}>
              {queryResult}
            </div>
          </div>
        )}
      </div>

      {/* ── Top Entities ────────────────────────────────────── */}
      {topEntities.length > 0 && (
        <div style={{
          background: 'var(--bg-secondary)',
          border: '1px solid var(--border-subtle)',
          borderRadius: '0.75rem', padding: '1.25rem',
        }}>
          <div className="ui-text" style={{
            fontSize: '0.875rem', fontWeight: 600,
            color: 'var(--text-primary)', marginBottom: '0.75rem',
          }}>
            Top Entities <span style={{ color: 'var(--text-tertiary)', fontWeight: 400 }}>by connectivity</span>
          </div>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))',
            gap: '0.625rem',
          }}>
            {topEntities.map((entity) => {
              const degree = degreeMap.get(entity.id) || 0;
              return (
                <div
                  key={entity.id}
                  style={{
                    padding: '0.625rem 0.75rem',
                    background: 'var(--bg-primary)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: '0.5rem',
                    borderLeft: `3px solid ${entityTypeColor(entity.type)}`,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                    <span className="ui-text" style={{
                      fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)',
                    }}>
                      {entity.title}
                    </span>
                    {entity.type && (
                      <span className="mono-text" style={{
                        fontSize: '0.6875rem', color: entityTypeColor(entity.type),
                        background: `${entityTypeColor(entity.type)}18`,
                        padding: '0.0625rem 0.375rem', borderRadius: '0.25rem',
                      }}>
                        {entity.type}
                      </span>
                    )}
                    <span className="mono-text" style={{
                      fontSize: '0.6875rem', color: 'var(--text-tertiary)', marginLeft: 'auto',
                    }}>
                      {degree} links
                    </span>
                  </div>
                  {entity.description && (
                    <div className="mono-text" style={{
                      fontSize: '0.75rem', color: 'var(--text-tertiary)',
                      lineHeight: 1.4, overflow: 'hidden', textOverflow: 'ellipsis',
                      display: '-webkit-box',
                      WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' as const,
                    }}>
                      {entity.description}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Stat Card ───────────────────────────────────────────────────

function StatCard({ label, value, accent }: { label: string; value: number; accent: string }) {
  return (
    <div style={{
      background: 'var(--bg-secondary)',
      border: '1px solid var(--border-subtle)',
      borderRadius: '0.75rem', padding: '1.25rem',
      borderTop: `3px solid ${accent}`,
    }}>
      <div className="mono-text" style={{
        fontSize: '0.75rem', color: 'var(--text-tertiary)',
        textTransform: 'uppercase' as const, letterSpacing: '0.05em',
        marginBottom: '0.375rem',
      }}>
        {label}
      </div>
      <div className="ui-text" style={{
        fontSize: '2rem', fontWeight: 700, color: accent, lineHeight: 1,
      }}>
        {value.toLocaleString()}
      </div>
    </div>
  );
}

// ── Helpers ──────────────────────────────────────────────────────

function entityTypeColor(type?: string): string {
  switch (type?.toUpperCase()) {
    case 'PERSON': return 'var(--agent-chat)';
    case 'ORGANIZATION': return 'var(--agent-memory)';
    case 'GEO': return 'var(--agent-listener)';
    case 'EVENT': return 'var(--accent)';
    default: return 'var(--text-tertiary)';
  }
}
