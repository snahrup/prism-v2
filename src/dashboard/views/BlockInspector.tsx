import React, { useState, useEffect, useCallback, useRef } from 'react';
import { api } from '../lib/api-client';
import type { SSEEvent } from '../lib/sse-client';
import type { MemoryBlockSchema, MemoryBlockModification, AgentId } from '@shared/agent-types';

const AGENT_COLORS: Record<AgentId, string> = {
  chat: 'var(--agent-chat)',
  listener: 'var(--agent-listener)',
  memory: 'var(--agent-memory)',
  summary: 'var(--agent-summary)',
  task: 'var(--agent-task)',
  vision: 'var(--agent-vision)',
};

interface BlockWithSchema {
  label: string;
  value: string;
  updatedAt: number;
  updatedBy: AgentId;
  version: number;
  charCount: number;
  schema: MemoryBlockSchema;
}

interface Props {
  sseEvents: SSEEvent[];
}

export function BlockInspector({ sseEvents }: Props) {
  const [blocks, setBlocks] = useState<BlockWithSchema[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedBlock, setSelectedBlock] = useState<string | null>(null);
  const [history, setHistory] = useState<MemoryBlockModification[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const mountedRef = useRef(true);
  const prevSSECountRef = useRef(sseEvents.length);

  const fetchBlocks = useCallback(async () => {
    try {
      const res = await api.blocks.list();
      if (!mountedRef.current) return;
      const list: BlockWithSchema[] = res?.blocks ?? [];
      setBlocks(list);
      setError(null);
    } catch (e) {
      if (!mountedRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to fetch blocks');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  // Fetch block history when a block is selected
  const fetchHistory = useCallback(async (label: string) => {
    setHistoryLoading(true);
    try {
      const data = await api.blocks.history(label, 50);
      if (!mountedRef.current) return;
      setHistory(data?.modifications ?? (data as any)?.history ?? []);
    } catch (e) {
      if (!mountedRef.current) return;
      setHistory([]);
    } finally {
      if (mountedRef.current) setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    fetchBlocks();
    const interval = setInterval(fetchBlocks, 20_000);
    return () => {
      mountedRef.current = false;
      clearInterval(interval);
    };
  }, [fetchBlocks]);

  // Refresh on SSE memory events — only when NEW events arrive, not on mount
  useEffect(() => {
    const prevCount = prevSSECountRef.current;
    prevSSECountRef.current = sseEvents.length;
    if (sseEvents.length > prevCount) {
      fetchBlocks();
    }
  }, [sseEvents.length, fetchBlocks]);

  // Fetch history when selected block changes
  useEffect(() => {
    if (selectedBlock) {
      fetchHistory(selectedBlock);
    }
  }, [selectedBlock, fetchHistory]);

  const selectedBlockData = blocks.find(b => b.label === selectedBlock);

  return (
    <div style={{ maxWidth: '1400px' }}>
      {/* Header */}
      <div style={{ marginBottom: '1.5rem' }}>
        <h1 className="ui-text" style={{ fontSize: '1.375rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
          Block Inspector
        </h1>
        <p className="ui-text" style={{ color: 'var(--text-secondary)', fontSize: '0.9375rem' }}>
          All {blocks.length} memory blocks with state, capacity, owner, and modification history.
        </p>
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
        <div className="ui-text" style={{ color: 'var(--text-tertiary)', padding: '2rem 0' }}>Loading blocks...</div>
      ) : (
        <div style={{ display: 'flex', gap: '1.5rem' }}>
          {/* Block list */}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '0.75rem' }}>
              {blocks.map(block => (
                <BlockCard
                  key={block.label}
                  block={block}
                  selected={selectedBlock === block.label}
                  onClick={() => setSelectedBlock(selectedBlock === block.label ? null : block.label)}
                />
              ))}
            </div>
          </div>

          {/* Detail panel */}
          {selectedBlock && selectedBlockData && (
            <div style={{ width: '480px', flexShrink: 0 }}>
              <div className="prism-card" style={{ position: 'sticky', top: '1rem' }}>
                {/* Block header */}
                <div style={{ marginBottom: '1rem' }}>
                  <div className="mono-text" style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {selectedBlockData.label}
                  </div>
                  <div className="ui-text" style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                    {selectedBlockData.schema?.description || 'No description'}
                  </div>
                </div>

                {/* Block metadata */}
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: '0.5rem',
                  padding: '0.75rem',
                  background: 'var(--bg-tertiary)',
                  borderRadius: 'var(--radius-sm)',
                  marginBottom: '1rem',
                }}>
                  <MetaItem label="Owner" value={selectedBlockData.schema?.owner ?? 'unknown'} color={AGENT_COLORS[selectedBlockData.schema?.owner] ?? 'var(--text-secondary)'} />
                  <MetaItem label="Version" value={`v${selectedBlockData.version}`} />
                  <MetaItem label="Chars" value={`${selectedBlockData.charCount} / ${selectedBlockData.schema?.maxChars ?? 0}`} />
                  <MetaItem label="Capacity" value={`${(selectedBlockData.schema?.maxChars ?? 0) > 0 ? Math.round((selectedBlockData.charCount / selectedBlockData.schema.maxChars) * 100) : 0}%`} color={getCapacityColor(selectedBlockData.charCount, selectedBlockData.schema?.maxChars ?? 0)} />
                  <MetaItem label="Persistent" value={selectedBlockData.schema?.persistent ? 'Yes' : 'No'} />
                  <MetaItem label="Updated By" value={selectedBlockData.updatedBy ?? 'unknown'} color={AGENT_COLORS[selectedBlockData.updatedBy] ?? 'var(--text-secondary)'} />
                  <MetaItem label="Updated At" value={selectedBlockData.updatedAt ? new Date(selectedBlockData.updatedAt).toLocaleTimeString() : 'never'} />
                  <MetaItem label="Readers" value={Array.isArray(selectedBlockData.schema?.readers) ? selectedBlockData.schema.readers.join(', ') : 'none'} />
                </div>

                {/* Capacity bar */}
                <div style={{
                  height: '4px',
                  background: 'var(--bg-tertiary)',
                  borderRadius: '2px',
                  marginBottom: '1rem',
                  overflow: 'hidden',
                }}>
                  <div style={{
                    height: '100%',
                    width: `${(selectedBlockData.schema?.maxChars ?? 0) > 0 ? Math.min((selectedBlockData.charCount / selectedBlockData.schema.maxChars) * 100, 100) : 0}%`,
                    background: getCapacityColor(selectedBlockData.charCount, selectedBlockData.schema?.maxChars ?? 0),
                    borderRadius: '2px',
                    transition: 'width 0.3s ease',
                  }} />
                </div>

                {/* Current value preview */}
                <div style={{ marginBottom: '1rem' }}>
                  <div className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.375rem' }}>
                    Current Value
                  </div>
                  <pre className="mono-text" style={{
                    fontSize: '0.75rem',
                    color: 'var(--text-secondary)',
                    background: 'var(--bg-primary)',
                    padding: '0.75rem',
                    borderRadius: 'var(--radius-sm)',
                    maxHeight: '200px',
                    overflow: 'auto',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    border: '1px solid var(--border-subtle)',
                  }}>
                    {selectedBlockData.value || '(empty)'}
                  </pre>
                </div>

                {/* Modification history */}
                <div>
                  <div className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.5rem' }}>
                    Modification History ({history.length})
                  </div>
                  {historyLoading ? (
                    <div className="ui-text" style={{ color: 'var(--text-tertiary)', fontSize: '0.8125rem' }}>Loading...</div>
                  ) : history.length === 0 ? (
                    <div className="ui-text" style={{ color: 'var(--text-tertiary)', fontSize: '0.8125rem' }}>No modifications recorded.</div>
                  ) : (
                    <div style={{ maxHeight: '400px', overflow: 'auto', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      {history.map((mod, i) => (
                        <ModificationEntry key={`${mod.timestamp}-${i}`} mod={mod} />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── BlockCard Component ─────────────────────────────────────────

function BlockCard({
  block,
  selected,
  onClick,
}: {
  block: BlockWithSchema;
  selected: boolean;
  onClick: () => void;
}) {
  const ownerColor = AGENT_COLORS[block.schema?.owner] ?? 'var(--text-secondary)';
  const maxChars = block.schema?.maxChars ?? 0;
  const capacityPct = maxChars > 0 ? Math.round((block.charCount / maxChars) * 100) : 0;

  return (
    <div
      className="prism-card"
      onClick={onClick}
      style={{
        padding: 0,
        overflow: 'hidden',
        cursor: 'pointer',
        outline: selected ? `2px solid var(--accent-primary)` : 'none',
        outlineOffset: '-2px',
        transition: 'outline var(--duration-fast) var(--ease-default)',
      }}
    >
      <div style={{ height: '2px', background: ownerColor }} />
      <div style={{ padding: '1rem 1.25rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.5rem' }}>
          <div className="mono-text" style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)' }}>
            {block.label}
          </div>
          <span className="mono-text" style={{ fontSize: '0.6875rem', color: ownerColor }}>
            {block.schema?.owner ?? 'unknown'}
          </span>
        </div>

        {/* Capacity bar */}
        <div style={{
          height: '3px',
          background: 'var(--bg-tertiary)',
          borderRadius: '1.5px',
          marginBottom: '0.5rem',
          overflow: 'hidden',
        }}>
          <div style={{
            height: '100%',
            width: `${Math.min(capacityPct, 100)}%`,
            background: getCapacityColor(block.charCount, maxChars),
            borderRadius: '1.5px',
          }} />
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
            {block.charCount} / {maxChars} chars ({capacityPct}%)
          </span>
          <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
            v{block.version}
          </span>
        </div>

        {block.schema?.persistent && (
          <span className="mono-text" style={{
            fontSize: '0.625rem',
            color: 'var(--accent-success)',
            marginTop: '0.375rem',
            display: 'inline-block',
          }}>
            persistent
          </span>
        )}
      </div>
    </div>
  );
}

// ── ModificationEntry Component ─────────────────────────────────

function ModificationEntry({ mod }: { mod: MemoryBlockModification }) {
  const [showDiff, setShowDiff] = useState(false);
  const agentColor = AGENT_COLORS[mod.agentId] ?? 'var(--text-secondary)';

  return (
    <div style={{
      padding: '0.5rem 0.75rem',
      background: 'var(--bg-primary)',
      borderRadius: 'var(--radius-sm)',
      border: '1px solid var(--border-subtle)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
        <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
          {new Date(mod.timestamp).toLocaleTimeString()}
        </span>
        <span className="mono-text" style={{ fontSize: '0.75rem', color: agentColor, fontWeight: 500 }}>
          {mod.agentId}
        </span>
        <span className="mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
          v{mod.version}
        </span>
      </div>

      <div className="ui-text" style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
        {mod.reason}
      </div>

      <button
        onClick={() => setShowDiff(!showDiff)}
        className="mono-text"
        style={{
          fontSize: '0.6875rem',
          color: 'var(--accent-primary)',
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          padding: 0,
        }}
      >
        {showDiff ? 'Hide diff' : 'Show diff'}
      </button>

      {showDiff && (
        <div style={{ marginTop: '0.5rem', display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
          <pre className="mono-text" style={{
            fontSize: '0.6875rem',
            padding: '0.5rem',
            borderRadius: 'var(--radius-sm)',
            background: 'rgba(184, 92, 92, 0.08)',
            color: 'var(--accent-error)',
            maxHeight: '100px',
            overflow: 'auto',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}>
            - {mod.oldValue || '(empty)'}
          </pre>
          <pre className="mono-text" style={{
            fontSize: '0.6875rem',
            padding: '0.5rem',
            borderRadius: 'var(--radius-sm)',
            background: 'rgba(107, 143, 113, 0.08)',
            color: 'var(--accent-success)',
            maxHeight: '100px',
            overflow: 'auto',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}>
            + {mod.newValue || '(empty)'}
          </pre>
        </div>
      )}
    </div>
  );
}

// ── Helpers ─────────────────────────────────────────────────────

function MetaItem({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div>
      <div className="mono-text" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
        {label}
      </div>
      <div className="mono-text" style={{ fontSize: '0.75rem', color: color ?? 'var(--text-primary)', fontWeight: 500 }}>
        {value}
      </div>
    </div>
  );
}

function getCapacityColor(current: number, max: number): string {
  if (max === 0) return 'var(--text-tertiary)';
  const pct = current / max;
  if (pct < 0.6) return 'var(--accent-success)';
  if (pct < 0.85) return 'var(--accent-warning)';
  return 'var(--accent-error)';
}
