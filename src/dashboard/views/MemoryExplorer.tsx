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

// ── Knowledge type colors ────────────────────────────────────────

const KNOWLEDGE_TYPE_COLORS: Record<string, string> = {
  fact: '#6b8e7b',
  preference: '#c4704b',
  pattern: '#7a6b5a',
  relationship: '#5b7a9e',
  skill: '#8e6b7a',
  decision: '#6b7a5b',
};

// ── Agent colors ──────────────────────────────────────────────────

const AGENT_COLORS: Record<string, string> = {
  chat: '#c4704b',
  listener: '#6b8e7b',
  memory: '#7a6b5a',
  summary: '#5b7a9e',
  task: '#8e6b7a',
  vision: '#6b7a5b',
};

const AGENT_IDS = ['chat', 'listener', 'memory', 'summary', 'task', 'vision'];

// ── Tab definition ───────────────────────────────────────────────

type TabId = 'memories' | 'knowledge' | 'categories' | 'souls' | 'packets';

const TABS: { id: TabId; label: string }[] = [
  { id: 'memories', label: 'Memories' },
  { id: 'knowledge', label: 'Knowledge Items' },
  { id: 'categories', label: 'Categories' },
  { id: 'souls', label: 'Souls' },
  { id: 'packets', label: 'Packets' },
];

// ── Knowledge item type ──────────────────────────────────────────

interface KnowledgeItem {
  id: string;
  content: string;
  type: string;
  confidence: number;
  importance: number;
  tags?: string[];
  reinforcementCount?: number;
  [key: string]: unknown;
}

interface KnowledgeCategory {
  id: string;
  name: string;
  description?: string;
  salience: number;
  triggers?: Array<{ type: string; value: string }>;
  itemIds?: string[];
  items?: KnowledgeItem[];
  [key: string]: unknown;
}

interface AgentSoul {
  agentId: string;
  role?: string;
  capabilities?: string[];
  corrections?: string[];
  patterns?: string[];
  version?: string;
  lastUpdated?: number;
  [key: string]: unknown;
}

interface AgentPacket {
  agentId: string;
  totalTokens?: number;
  itemCount?: number;
  categoryCount?: number;
  hasSoul?: boolean;
  reason?: string;
  assembledAt?: number;
  [key: string]: unknown;
}

// ── Main Component ───────────────────────────────────────────────

export function MemoryExplorer() {
  const [activeTab, setActiveTab] = useState<TabId>('memories');

  return (
    <div style={{ maxWidth: '1200px' }}>
      {/* Header */}
      <div style={{ marginBottom: '1.5rem' }}>
        <h1 className="ui-text" style={{ fontSize: '1.375rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
          Memory Explorer
        </h1>
        <p className="ui-text" style={{ color: 'var(--text-secondary)', fontSize: '0.9375rem' }}>
          Browse persistent memory, extracted knowledge, topic clusters, agent souls, and context packets.
        </p>
      </div>

      {/* Tab Bar */}
      <div style={{
        display: 'flex',
        gap: '0',
        borderBottom: '1px solid var(--border-default)',
        marginBottom: '1.5rem',
      }}>
        {TABS.map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className="ui-text"
            style={{
              padding: '0.625rem 1.25rem',
              background: 'transparent',
              border: 'none',
              borderBottom: activeTab === tab.id ? '2px solid var(--accent-primary)' : '2px solid transparent',
              color: activeTab === tab.id ? 'var(--accent-primary)' : 'var(--text-secondary)',
              fontSize: '0.875rem',
              fontWeight: activeTab === tab.id ? 600 : 400,
              cursor: 'pointer',
              marginBottom: '-1px',
              transition: 'color var(--duration-fast) var(--ease-default), border-color var(--duration-fast) var(--ease-default)',
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'memories' && <MemoriesTab />}
      {activeTab === 'knowledge' && <KnowledgeItemsTab />}
      {activeTab === 'categories' && <CategoriesTab />}
      {activeTab === 'souls' && <SoulsTab />}
      {activeTab === 'packets' && <PacketsTab />}
    </div>
  );
}

// ── Memories Tab (original content) ─────────────────────────────

function MemoriesTab() {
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
    <>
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
    </>
  );
}

// ── Knowledge Items Tab ──────────────────────────────────────────

function KnowledgeItemsTab() {
  const [items, setItems] = useState<KnowledgeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const fetchItems = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let data: { items: unknown[]; total: number };
      if (searchQuery.trim()) {
        data = await api.knowledge.searchItems(searchQuery, 50);
      } else {
        data = await api.knowledge.items({ type: typeFilter || undefined, limit: 50 });
      }
      if (!mountedRef.current) return;
      setItems((data.items ?? []) as KnowledgeItem[]);
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to fetch knowledge items');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [typeFilter, searchQuery]);

  useEffect(() => {
    const timer = setTimeout(fetchItems, searchQuery ? 300 : 0);
    return () => clearTimeout(timer);
  }, [fetchItems]);

  const handleDelete = async (id: string) => {
    if (!window.confirm('Delete this knowledge item permanently?')) return;
    try {
      await api.knowledge.deleteItem(id);
      if (!mountedRef.current) return;
      setItems(prev => prev.filter(item => item.id !== id));
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to delete item');
    }
  };

  const TYPES = ['fact', 'preference', 'pattern', 'relationship', 'skill', 'decision'];

  return (
    <>
      {/* Toolbar */}
      <div className="prism-card" style={{ marginBottom: '1.5rem', display: 'flex', gap: '1rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: '240px' }}>
          <input
            type="text"
            placeholder="Search knowledge items..."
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
        <select
          value={typeFilter}
          onChange={e => setTypeFilter(e.target.value)}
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
          <option value="">All Types</option>
          {TYPES.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
        <button
          onClick={fetchItems}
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
          }}
        >
          Refresh
        </button>
      </div>

      {error && <ErrorBanner message={error} />}

      {loading && items.length === 0 ? (
        <LoadingText />
      ) : items.length === 0 ? (
        <EmptyText label="No knowledge items found." />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', opacity: loading ? 0.6 : 1, transition: 'opacity 150ms ease' }}>
          {items.map(item => (
            <KnowledgeItemCard key={item.id} item={item} onDelete={() => handleDelete(item.id)} />
          ))}
        </div>
      )}
    </>
  );
}

function KnowledgeItemCard({ item, onDelete }: { item: KnowledgeItem; onDelete: () => void }) {
  const typeColor = KNOWLEDGE_TYPE_COLORS[item.type] ?? '#7a7a7a';
  const confidence = Math.round((item.confidence ?? 0) * 100);
  const importance = Math.round((item.importance ?? 0) * 100);
  const tags = item.tags ?? [];
  const reinforcement = item.reinforcementCount ?? 0;

  return (
    <div className="prism-card" style={{ padding: 0, overflow: 'hidden' }}>
      <div style={{ height: '2px', background: typeColor }} />
      <div style={{ padding: '1rem 1.25rem' }}>
        {/* Header row */}
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '1rem', marginBottom: '0.75rem' }}>
          <div style={{ flex: 1 }}>
            {/* Type badge */}
            <span
              className="mono-text"
              style={{
                display: 'inline-block',
                fontSize: '0.6875rem',
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                color: typeColor,
                padding: '0.125rem 0.5rem',
                background: `${typeColor}20`,
                borderRadius: 'var(--radius-sm)',
                marginBottom: '0.5rem',
              }}
            >
              {item.type}
            </span>
            <div className="ui-text" style={{ color: 'var(--text-primary)', fontSize: '0.9375rem', lineHeight: 1.5 }}>
              {item.content}
            </div>
          </div>

          {/* Delete button */}
          <button
            onClick={onDelete}
            style={{
              padding: '0.25rem 0.625rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--accent-error)',
              background: 'transparent',
              color: 'var(--accent-error)',
              fontSize: '0.75rem',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            Delete
          </button>
        </div>

        {/* Bars */}
        <div style={{ display: 'flex', gap: '1.5rem', marginBottom: '0.75rem', flexWrap: 'wrap' }}>
          <BarStat label="Confidence" value={confidence} color={confidence >= 80 ? 'var(--accent-success)' : 'var(--accent-warning)'} />
          <BarStat label="Importance" value={importance} color={typeColor} />
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem' }}>
            <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', textTransform: 'uppercase' }}>Reinforced</span>
            <span className="mono-text" style={{ fontSize: '0.8125rem', color: 'var(--text-primary)' }}>{reinforcement}×</span>
          </div>
        </div>

        {/* Tags */}
        {tags.length > 0 && (
          <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
            {tags.map((tag, i) => (
              <span
                key={i}
                className="mono-text"
                style={{
                  fontSize: '0.6875rem',
                  padding: '0.125rem 0.5rem',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-tertiary)',
                  color: 'var(--text-tertiary)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Categories Tab ───────────────────────────────────────────────

function CategoriesTab() {
  const [categories, setCategories] = useState<KnowledgeCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedItems, setExpandedItems] = useState<Record<string, KnowledgeItem[]>>({});
  const [loadingCategory, setLoadingCategory] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const fetchCategories = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.knowledge.categories({ limit: 100 });
      if (!mountedRef.current) return;
      const sorted = [...((data.categories ?? []) as KnowledgeCategory[])].sort(
        (a, b) => (b.salience ?? 0) - (a.salience ?? 0)
      );
      setCategories(sorted);
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to fetch categories');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => { fetchCategories(); }, [fetchCategories]);

  const handleToggle = async (id: string) => {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(id);
    if (expandedItems[id]) return;
    setLoadingCategory(id);
    try {
      const data = await api.knowledge.getCategory(id);
      if (!mountedRef.current) return;
      setExpandedItems(prev => ({ ...prev, [id]: (data.items ?? []) as KnowledgeItem[] }));
    } catch {
      // Silently fail — just show no items
    } finally {
      if (mountedRef.current) setLoadingCategory(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Delete this category permanently?')) return;
    try {
      await api.knowledge.deleteCategory(id);
      if (!mountedRef.current) return;
      setCategories(prev => prev.filter(c => c.id !== id));
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to delete category');
    }
  };

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '1rem' }}>
        <button
          onClick={fetchCategories}
          className="ui-text"
          style={{
            padding: '0.5rem 1rem',
            borderRadius: 'var(--radius-md)',
            border: 'none',
            background: 'var(--accent-primary)',
            color: 'var(--text-inverse)',
            fontSize: '0.875rem',
            fontWeight: 500,
            cursor: 'pointer',
          }}
        >
          Refresh
        </button>
      </div>

      {error && <ErrorBanner message={error} />}

      {loading ? (
        <LoadingText />
      ) : categories.length === 0 ? (
        <EmptyText label="No categories found." />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {categories.map(cat => {
            const salience = Math.round((cat.salience ?? 0) * 100);
            const isExpanded = expandedId === cat.id;
            const items = expandedItems[cat.id] ?? [];
            const isLoadingThis = loadingCategory === cat.id;

            return (
              <div key={cat.id} className="prism-card" style={{ padding: 0, overflow: 'hidden' }}>
                <div
                  style={{ padding: '1rem 1.25rem', cursor: 'pointer' }}
                  onClick={() => handleToggle(cat.id)}
                >
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '1rem' }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.375rem' }}>
                        <span className="ui-text" style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.9375rem' }}>
                          {cat.name}
                        </span>
                        {cat.itemIds && cat.itemIds.length > 0 && (
                          <span
                            className="mono-text"
                            style={{
                              fontSize: '0.6875rem',
                              padding: '0.125rem 0.5rem',
                              borderRadius: 'var(--radius-sm)',
                              background: 'var(--bg-tertiary)',
                              color: 'var(--text-tertiary)',
                            }}
                          >
                            {cat.itemIds.length} items
                          </span>
                        )}
                      </div>
                      {cat.description && (
                        <div className="ui-text" style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: '0.625rem' }}>
                          {cat.description}
                        </div>
                      )}
                      <BarStat label="Salience" value={salience} color="var(--accent-primary)" />

                      {/* Triggers */}
                      {cat.triggers && cat.triggers.length > 0 && (
                        <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap', marginTop: '0.625rem' }}>
                          {cat.triggers.map((t, i) => (
                            <span
                              key={i}
                              className="mono-text"
                              style={{
                                fontSize: '0.6875rem',
                                padding: '0.125rem 0.5rem',
                                borderRadius: 'var(--radius-sm)',
                                background: 'var(--bg-tertiary)',
                                color: 'var(--text-secondary)',
                                border: '1px solid var(--border-subtle)',
                              }}
                            >
                              {t.type}:{t.value}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexShrink: 0 }}>
                      <button
                        onClick={e => { e.stopPropagation(); handleDelete(cat.id); }}
                        style={{
                          padding: '0.25rem 0.625rem',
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
                      <span className="mono-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
                        {isExpanded ? '▲' : '▼'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Expanded items */}
                {isExpanded && (
                  <div style={{
                    borderTop: '1px solid var(--border-subtle)',
                    padding: '0.75rem 1.25rem 1rem',
                    background: 'var(--bg-primary)',
                  }}>
                    {isLoadingThis ? (
                      <div className="ui-text" style={{ fontSize: '0.875rem', color: 'var(--text-tertiary)' }}>Loading items...</div>
                    ) : items.length === 0 ? (
                      <div className="ui-text" style={{ fontSize: '0.875rem', color: 'var(--text-tertiary)' }}>No items in this category.</div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                        {items.map(item => {
                          const tc = KNOWLEDGE_TYPE_COLORS[item.type] ?? '#7a7a7a';
                          return (
                            <div key={item.id} style={{
                              padding: '0.625rem 0.875rem',
                              borderRadius: 'var(--radius-sm)',
                              background: 'var(--bg-secondary)',
                              border: '1px solid var(--border-subtle)',
                              display: 'flex',
                              alignItems: 'flex-start',
                              gap: '0.75rem',
                            }}>
                              <span
                                className="mono-text"
                                style={{
                                  fontSize: '0.6875rem',
                                  textTransform: 'uppercase',
                                  color: tc,
                                  padding: '0.125rem 0.375rem',
                                  background: `${tc}20`,
                                  borderRadius: 'var(--radius-sm)',
                                  flexShrink: 0,
                                  marginTop: '0.125rem',
                                }}
                              >
                                {item.type}
                              </span>
                              <span className="ui-text" style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                                {item.content}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

// ── Souls Tab ────────────────────────────────────────────────────

function SoulsTab() {
  const [souls, setSouls] = useState<AgentSoul[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const fetchSouls = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.knowledge.souls();
      if (!mountedRef.current) return;
      // Map from API format — ensure all 6 agent IDs are represented
      const soulMap: Record<string, AgentSoul> = {};
      for (const s of (data.souls ?? []) as AgentSoul[]) {
        soulMap[s.agentId] = s;
      }
      // Fill in placeholders for missing agents
      const result = AGENT_IDS.map(id => soulMap[id] ?? { agentId: id });
      setSouls(result);
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to fetch souls');
      // Still show placeholder cards
      setSouls(AGENT_IDS.map(id => ({ agentId: id })));
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => { fetchSouls(); }, [fetchSouls]);

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '1rem' }}>
        <button
          onClick={fetchSouls}
          className="ui-text"
          style={{
            padding: '0.5rem 1rem',
            borderRadius: 'var(--radius-md)',
            border: 'none',
            background: 'var(--accent-primary)',
            color: 'var(--text-inverse)',
            fontSize: '0.875rem',
            fontWeight: 500,
            cursor: 'pointer',
          }}
        >
          Refresh
        </button>
      </div>

      {error && <ErrorBanner message={error} />}

      {loading ? (
        <LoadingText />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '1rem' }}>
          {souls.map(soul => <SoulCard key={soul.agentId} soul={soul} />)}
        </div>
      )}
    </>
  );
}

function SoulCard({ soul }: { soul: AgentSoul }) {
  const agentColor = AGENT_COLORS[soul.agentId] ?? '#7a7a7a';
  const capabilities = soul.capabilities ?? [];
  const corrections = (soul.corrections ?? []).slice(-3);
  const patterns = (soul.patterns ?? []).slice(-3);

  return (
    <div className="prism-card" style={{ padding: 0, overflow: 'hidden' }}>
      <div style={{ height: '3px', background: agentColor }} />
      <div style={{ padding: '1rem 1.25rem' }}>
        {/* Agent name */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.625rem' }}>
          <span
            className="ui-text"
            style={{ fontWeight: 700, fontSize: '1rem', color: agentColor, textTransform: 'capitalize' }}
          >
            {soul.agentId}
          </span>
          {soul.version && (
            <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
              v{soul.version}
            </span>
          )}
        </div>

        {/* Role */}
        {soul.role ? (
          <div className="ai-text" style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', marginBottom: '0.75rem', lineHeight: 1.5 }}>
            {soul.role}
          </div>
        ) : (
          <div className="ui-text" style={{ fontSize: '0.875rem', color: 'var(--text-tertiary)', marginBottom: '0.75rem', fontStyle: 'italic' }}>
            No soul document yet
          </div>
        )}

        {/* Capabilities */}
        {capabilities.length > 0 && (
          <div style={{ marginBottom: '0.75rem' }}>
            <div className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.375rem' }}>
              Capabilities
            </div>
            <div style={{ display: 'flex', gap: '0.375rem', flexWrap: 'wrap' }}>
              {capabilities.map((cap, i) => (
                <span
                  key={i}
                  className="mono-text"
                  style={{
                    fontSize: '0.6875rem',
                    padding: '0.125rem 0.5rem',
                    borderRadius: 'var(--radius-sm)',
                    background: `${agentColor}15`,
                    color: agentColor,
                    border: `1px solid ${agentColor}40`,
                  }}
                >
                  {cap}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Last corrections */}
        {corrections.length > 0 && (
          <div style={{ marginBottom: '0.625rem' }}>
            <div className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.25rem' }}>
              Recent Corrections
            </div>
            {corrections.map((c, i) => (
              <div key={i} className="ui-text" style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.5, paddingLeft: '0.5rem', borderLeft: `2px solid ${agentColor}50` }}>
                {c}
              </div>
            ))}
          </div>
        )}

        {/* Last patterns */}
        {patterns.length > 0 && (
          <div style={{ marginBottom: '0.625rem' }}>
            <div className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.25rem' }}>
              Recent Patterns
            </div>
            {patterns.map((p, i) => (
              <div key={i} className="ui-text" style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.5, paddingLeft: '0.5rem', borderLeft: `2px solid ${agentColor}50` }}>
                {p}
              </div>
            ))}
          </div>
        )}

        {/* Footer timestamp */}
        {soul.lastUpdated && (
          <div style={{ marginTop: '0.625rem', paddingTop: '0.5rem', borderTop: '1px solid var(--border-subtle)' }}>
            <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
              Updated {formatTimestamp(soul.lastUpdated)}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Packets Tab ──────────────────────────────────────────────────

function PacketsTab() {
  const [packets, setPackets] = useState<AgentPacket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const fetchPackets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.knowledge.packets();
      if (!mountedRef.current) return;
      // Ensure we have an entry per known agent
      const packetMap: Record<string, AgentPacket> = {};
      for (const p of (data.packets ?? []) as AgentPacket[]) {
        packetMap[p.agentId] = p;
      }
      const result = AGENT_IDS.map(id => packetMap[id] ?? { agentId: id });
      setPackets(result);
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to fetch packets');
      setPackets(AGENT_IDS.map(id => ({ agentId: id })));
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  // Initial load + auto-refresh every 30s
  useEffect(() => {
    fetchPackets();
    const interval = setInterval(() => {
      if (mountedRef.current) fetchPackets();
    }, 30_000);
    return () => clearInterval(interval);
  }, [fetchPackets]);

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
        <span className="mono-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
          Auto-refreshes every 30s
        </span>
        <button
          onClick={fetchPackets}
          className="ui-text"
          style={{
            padding: '0.5rem 1rem',
            borderRadius: 'var(--radius-md)',
            border: 'none',
            background: 'var(--accent-primary)',
            color: 'var(--text-inverse)',
            fontSize: '0.875rem',
            fontWeight: 500,
            cursor: 'pointer',
          }}
        >
          Refresh Now
        </button>
      </div>

      {error && <ErrorBanner message={error} />}

      {loading ? (
        <LoadingText />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: '1rem' }}>
          {packets.map(packet => <PacketCard key={packet.agentId} packet={packet} />)}
        </div>
      )}
    </>
  );
}

function PacketCard({ packet }: { packet: AgentPacket }) {
  const agentColor = AGENT_COLORS[packet.agentId] ?? '#7a7a7a';
  const tokenCount = packet.totalTokens ?? 0;
  const itemCount = packet.itemCount ?? 0;
  const categoryCount = packet.categoryCount ?? 0;
  const hasSoul = packet.hasSoul ?? false;

  return (
    <div className="prism-card" style={{ padding: 0, overflow: 'hidden' }}>
      <div style={{ height: '3px', background: agentColor }} />
      <div style={{ padding: '1rem 1.25rem' }}>
        {/* Agent name */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.875rem' }}>
          <span
            className="ui-text"
            style={{ fontWeight: 700, fontSize: '1rem', color: agentColor, textTransform: 'capitalize' }}
          >
            {packet.agentId}
          </span>
          {hasSoul && (
            <span
              className="mono-text"
              style={{
                fontSize: '0.6875rem',
                padding: '0.125rem 0.5rem',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--accent-success)20',
                color: 'var(--accent-success)',
                border: '1px solid var(--accent-success)40',
              }}
            >
              ✓ soul
            </span>
          )}
        </div>

        {/* Token count (large) */}
        <div style={{ marginBottom: '0.875rem' }}>
          <div className="mono-text" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.125rem' }}>
            Token Budget
          </div>
          <div className="mono-text" style={{ fontSize: '1.5rem', fontWeight: 700, color: tokenCount > 0 ? 'var(--text-primary)' : 'var(--text-tertiary)' }}>
            {tokenCount > 0 ? tokenCount.toLocaleString() : '—'}
          </div>
        </div>

        {/* Stats row */}
        <div style={{ display: 'flex', gap: '1.5rem', marginBottom: '0.75rem' }}>
          <StatPair label="Items" value={String(itemCount)} />
          <StatPair label="Categories" value={String(categoryCount)} />
        </div>

        {/* Assembly reason */}
        {packet.reason && (
          <div style={{ marginBottom: '0.625rem' }}>
            <div className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', marginBottom: '0.25rem' }}>
              Reason
            </div>
            <div className="ui-text" style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              {packet.reason}
            </div>
          </div>
        )}

        {/* Timestamp */}
        {packet.assembledAt && (
          <div style={{ marginTop: '0.625rem', paddingTop: '0.5rem', borderTop: '1px solid var(--border-subtle)' }}>
            <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
              Assembled {formatTimestamp(packet.assembledAt)}
            </span>
          </div>
        )}

        {!packet.assembledAt && tokenCount === 0 && (
          <div className="ui-text" style={{ fontSize: '0.875rem', color: 'var(--text-tertiary)', fontStyle: 'italic' }}>
            No packet assembled yet
          </div>
        )}
      </div>
    </div>
  );
}

// ── MemoryCard Component (original) ─────────────────────────────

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

// ── Shared small components ──────────────────────────────────────

function BarStat({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
      <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.04em', width: '72px', flexShrink: 0 }}>
        {label}
      </span>
      <div style={{ width: '80px', height: '4px', borderRadius: '2px', background: 'var(--bg-tertiary)', overflow: 'hidden' }}>
        <div style={{ height: '100%', width: `${Math.min(value, 100)}%`, background: color, borderRadius: '2px' }} />
      </div>
      <span className="mono-text" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', minWidth: '32px' }}>
        {value}%
      </span>
    </div>
  );
}

function StatPair({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="mono-text" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
        {label}
      </div>
      <div className="mono-text" style={{ fontSize: '0.9375rem', fontWeight: 600, color: 'var(--text-primary)' }}>
        {value}
      </div>
    </div>
  );
}

function ErrorBanner({ message }: { message: string }) {
  return (
    <div style={{
      marginBottom: '1rem',
      padding: '0.625rem 1rem',
      background: 'var(--accent-error)',
      color: 'var(--text-inverse)',
      borderRadius: 'var(--radius-md)',
      fontSize: '0.875rem',
    }}>
      {message}
    </div>
  );
}

function LoadingText() {
  return (
    <div className="ui-text" style={{ color: 'var(--text-tertiary)', padding: '2rem 0' }}>
      Loading...
    </div>
  );
}

function EmptyText({ label }: { label: string }) {
  return (
    <div className="ui-text" style={{ color: 'var(--text-tertiary)', padding: '2rem 0' }}>
      {label}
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
