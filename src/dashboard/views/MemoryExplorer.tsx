import React, { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../lib/api-client';
import type { MemoryEntry } from '@shared/api-types';

// ── Memory category colors ──────────────────────────────────────

const CATEGORY_COLORS: Record<string, string> = {
  fact: 'var(--accent-info)',
  decision: 'var(--accent-primary)',
  pattern: 'var(--accent-secondary)',
  context: 'var(--accent-success)',
  discovery: 'var(--accent-warning)',
};

export function MemoryExplorer() {
  const [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('');
  const [expandedId, setExpandedId] = useState<number | null>(null);
  // Categories loaded once from an unfiltered fetch so the dropdown never loses options
  const [categories, setCategories] = useState<string[]>([]);
  const categoriesLoaded = useRef(false);
  // Guard against state updates after unmount
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // Fetch the full category list once on mount (unfiltered) so the dropdown
  // always shows every category, not just categories in filtered results.
  useEffect(() => {
    if (categoriesLoaded.current) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await api.memory.list({ limit: 500 });
        if (cancelled || !mountedRef.current) return;
        const cats = new Set((data.results ?? []).map(e => e.category));
        setCategories(Array.from(cats).sort());
        categoriesLoaded.current = true;
      } catch {
        // Non-critical — categories just stay empty
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const fetchEntries = useCallback(async () => {
    setLoading(true);
    try {
      let data: { results: MemoryEntry[]; total: number };
      if (searchQuery.trim()) {
        data = await api.memory.search(searchQuery, {
          category: selectedCategory || undefined,
          limit: 50,
        });
      } else {
        data = await api.memory.list({
          category: selectedCategory || undefined,
          limit: 50,
        });
      }
      if (!mountedRef.current) return;
      setEntries(data.results ?? []);
      setError(null);
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to fetch memories');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [searchQuery, selectedCategory]);

  // Fetch on mount and when filters change — debounce search input
  useEffect(() => {
    const timer = setTimeout(fetchEntries, searchQuery ? 300 : 0);
    return () => clearTimeout(timer);
  }, [fetchEntries]);

  const handleDelete = async (id: number) => {
    if (!window.confirm('Delete this memory permanently?')) return;
    try {
      await api.memory.delete(id);
      if (!mountedRef.current) return;
      setEntries(prev => prev.filter(e => e.id !== id));
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to delete');
    }
  };

  return (
    <div style={{ maxWidth: '1200px' }}>
      {/* Header */}
      <div style={{ marginBottom: '2rem' }}>
        <h1 className="ui-text" style={{ fontSize: '1.375rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
          Memory Explorer
        </h1>
        <p className="ui-text" style={{ color: 'var(--text-secondary)', fontSize: '0.9375rem' }}>
          FTS5 search across persistent memory. Browse by category, see access patterns and confidence scores.
        </p>
      </div>

      {/* Search + Filter Bar */}
      <div className="prism-card" style={{ marginBottom: '1.5rem', display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: '240px' }}>
          <input
            type="text"
            placeholder="Search memories..."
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
              transition: 'border-color var(--duration-fast) var(--ease-default)',
            }}
          />
        </div>

        {/* Category filter */}
        <select
          value={selectedCategory}
          onChange={e => setSelectedCategory(e.target.value)}
          className="ui-text"
          style={{
            padding: '0.625rem 1rem',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--border-default)',
            background: 'var(--bg-primary)',
            color: 'var(--text-primary)',
            fontSize: '0.875rem',
            cursor: 'pointer',
          }}
        >
          <option value="">All Categories</option>
          {categories.map(cat => (
            <option key={cat} value={cat}>{cat}</option>
          ))}
        </select>

        <button
          onClick={fetchEntries}
          className="ui-text"
          style={{
            padding: '0.625rem 1.25rem',
            borderRadius: 'var(--radius-md)',
            border: 'none',
            background: 'var(--accent-primary)',
            color: 'var(--text-inverse)',
            fontSize: '0.875rem',
            fontWeight: 500,
            cursor: 'pointer',
            transition: 'background var(--duration-fast) var(--ease-default)',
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

      {/* Results — show stale data with loading indicator to prevent content flash */}
      {loading && entries.length === 0 ? (
        <div className="ui-text" style={{ color: 'var(--text-tertiary)', padding: '2rem 0' }}>
          Searching...
        </div>
      ) : entries.length === 0 ? (
        <div className="ui-text" style={{ color: 'var(--text-tertiary)', padding: '2rem 0' }}>
          No memories found.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', opacity: loading ? 0.6 : 1, transition: 'opacity 150ms ease' }}>
          {entries.map(entry => (
            <MemoryCard
              key={entry.id}
              entry={entry}
              expanded={expandedId === entry.id}
              onToggle={() => setExpandedId(expandedId === entry.id ? null : entry.id)}
              onDelete={() => handleDelete(entry.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ── MemoryCard Component ────────────────────────────────────────

function MemoryCard({
  entry,
  expanded,
  onToggle,
  onDelete,
}: {
  entry: MemoryEntry;
  expanded: boolean;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const catColor = CATEGORY_COLORS[entry.category] ?? 'var(--text-secondary)';
  const confidence = entry.confidence ?? 0;

  return (
    <div className="prism-card" style={{ padding: 0, overflow: 'hidden', cursor: 'pointer' }} onClick={onToggle}>
      {/* Color bar for category */}
      <div style={{ height: '2px', background: catColor }} />

      <div style={{ padding: '1rem 1.25rem' }}>
        {/* Top row */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '1rem' }}>
          <div style={{ flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.375rem' }}>
              <span
                className="mono-text"
                style={{
                  fontSize: '0.6875rem',
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  color: catColor,
                  padding: '0.125rem 0.5rem',
                  background: `${catColor}15`,
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                {entry.category}
              </span>
              <span className="mono-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
                {entry.key}
              </span>
            </div>
            <div className="ui-text" style={{
              color: 'var(--text-primary)',
              fontSize: '0.9375rem',
              lineHeight: 1.5,
              overflow: expanded ? 'visible' : 'hidden',
              textOverflow: expanded ? 'unset' : 'ellipsis',
              whiteSpace: expanded ? 'pre-wrap' : 'nowrap',
              maxWidth: expanded ? 'none' : '700px',
            }}>
              {entry.value}
            </div>
          </div>

          {/* Stats */}
          <div style={{ display: 'flex', gap: '1rem', flexShrink: 0, alignItems: 'center' }}>
            <div style={{ textAlign: 'center' }}>
              <div className="mono-text" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>
                Conf
              </div>
              <div className="mono-text" style={{ fontSize: '0.8125rem', color: confidence >= 0.8 ? 'var(--accent-success)' : 'var(--accent-warning)' }}>
                {(confidence * 100).toFixed(0)}%
              </div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div className="mono-text" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>
                Hits
              </div>
              <div className="mono-text" style={{ fontSize: '0.8125rem', color: 'var(--text-primary)' }}>
                {entry.accessCount ?? 0}
              </div>
            </div>
          </div>
        </div>

        {/* Expanded metadata */}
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
            <MetaItem label="Source" value={entry.source || 'unknown'} />
            <MetaItem label="Created" value={formatTimestamp(entry.createdAt)} />
            <MetaItem label="Updated" value={formatTimestamp(entry.updatedAt)} />
            <MetaItem label="ID" value={String(entry.id)} />

            <button
              onClick={(e) => { e.stopPropagation(); onDelete(); }}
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
              Delete
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** Safely format a timestamp — handles both epoch-seconds and epoch-ms. */
function formatTimestamp(ts: number | undefined | null): string {
  if (ts == null || ts === 0) return 'unknown';
  // Heuristic: if the value is below 1e12 it is likely epoch-seconds, not ms
  const ms = ts < 1e12 ? ts * 1000 : ts;
  const d = new Date(ms);
  if (isNaN(d.getTime())) return 'invalid';
  return d.toLocaleString();
}

function MetaItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
        {label}:{' '}
      </span>
      <span className="mono-text" style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
        {value}
      </span>
    </div>
  );
}
