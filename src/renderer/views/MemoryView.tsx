/**
 * MemoryView -- "What Prism Knows"
 *
 * Unified view of all 15 memory blocks grouped by persistence scope.
 * Shows agent ownership, real-time value updates, and modification history
 * with reasoning. Answers the core question: "What does Prism know right now?"
 *
 * Replaces the old CortexView with a clearer user mental model.
 * Claude Cowork design system throughout.
 */
import { useState, useEffect, useCallback } from 'react';
import type {
  AgentId,
  MemoryBlockSchema,
  MemoryBlockState,
  MemoryBlockModification,
} from '../../shared/agent-types';
import { DEFAULT_MEMORY_BLOCKS } from '../../shared/agent-types';
import { Loader2, Search } from 'lucide-react';

// ── Backend response shape from blocks:getAll ────────────────
// The IPC handler returns a different shape than MemoryBlockState.
// It includes schema fields (description, owner, readers) at the top
// level, and does NOT include charCount. We normalize on arrival.

interface BackendBlock {
  label: string;
  value: string;
  updatedAt: number;
  updatedBy: string;
  version: number;
  // These come from the IPC getAllBlocks() return type:
  description?: string;
  owner?: string;
  readers?: string[];
  // charCount is absent from the backend — we derive it from value.length
  charCount?: number;
  // The HTTP API (blocks.ts) merges a nested schema object:
  schema?: MemoryBlockSchema;
}

/** Normalize a backend block into a MemoryBlockState (with guaranteed charCount). */
function normalizeBlock(raw: BackendBlock): MemoryBlockState {
  return {
    label: raw.label,
    value: raw.value ?? '',
    updatedAt: raw.updatedAt ?? 0,
    updatedBy: (raw.updatedBy ?? 'memory') as AgentId,
    version: raw.version ?? 0,
    charCount: raw.charCount ?? (raw.value ? raw.value.length : 0),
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

// ── Schema lookup + grouping ─────────────────────────────────

const SCHEMA_MAP = new Map<string, MemoryBlockSchema>(
  DEFAULT_MEMORY_BLOCKS.map((s) => [s.label, s]),
);

const PERSISTENT_LABELS = DEFAULT_MEMORY_BLOCKS.filter((s) => s.persistent).map((s) => s.label);
const SESSION_LABELS = DEFAULT_MEMORY_BLOCKS.filter((s) => !s.persistent).map((s) => s.label);

// ── Helpers ──────────────────────────────────────────────────

function humanize(label: string): string {
  return label.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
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

export default function MemoryView({ onBack }: Props) {
  const [blocks, setBlocks] = useState<MemoryBlockState[]>([]);
  const [expandedBlock, setExpandedBlock] = useState<string | null>(null);
  const [historyCache, setHistoryCache] = useState<Record<string, MemoryBlockModification[]>>({});
  const [loading, setLoading] = useState(true);
  const [flashLabel, setFlashLabel] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Fetch all blocks on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const raw = (await window.prism.blocks.getAll()) as BackendBlock[];
        if (cancelled) return;
        // Normalize: ensure charCount exists on every block
        const normalized = Array.isArray(raw) ? raw.map(normalizeBlock) : [];
        setBlocks(normalized);
      } catch (err) {
        console.error('[MemoryView] Failed to load blocks:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Subscribe to real-time block modifications
  useEffect(() => {
    let flashTimer: ReturnType<typeof setTimeout> | null = null;
    const dispose = window.prism.blocks.onChange((mod: unknown) => {
      const m = mod as MemoryBlockModification;
      setBlocks((prev) =>
        prev.map((b) =>
          b.label === m.label
            ? {
                ...b,
                value: m.newValue,
                updatedAt: m.timestamp,
                updatedBy: m.agentId,
                version: m.version,
                charCount: m.newValue?.length ?? 0,
              }
            : b,
        ),
      );
      // Prepend to cached history if we have it
      setHistoryCache((prev) => {
        if (!prev[m.label]) return prev;
        return { ...prev, [m.label]: [m, ...prev[m.label]] };
      });
      // Flash the card briefly — clear previous timer to avoid stale unmount writes
      if (flashTimer) clearTimeout(flashTimer);
      setFlashLabel(m.label);
      flashTimer = setTimeout(() => setFlashLabel(null), 1200);
    });
    return () => {
      if (flashTimer) clearTimeout(flashTimer);
      dispose();
    };
  }, []);

  // Load history for a block on demand.
  // Use a ref-backed Set to track in-flight loads without triggering re-renders.
  const loadHistory = useCallback(
    async (label: string) => {
      // Use functional access to check if already cached — avoids stale closure
      let alreadyCached = false;
      setHistoryCache((prev) => {
        if (prev[label]) alreadyCached = true;
        return prev; // no mutation
      });
      if (alreadyCached) return;
      try {
        const h = (await window.prism.blocks.getHistory(label, 20)) as MemoryBlockModification[];
        setHistoryCache((prev) => ({ ...prev, [label]: Array.isArray(h) ? h : [] }));
      } catch (err) {
        console.error('[MemoryView] History load failed:', label, err);
      }
    },
    [], // stable — no external deps needed
  );

  const toggleExpand = useCallback(
    (label: string) => {
      setExpandedBlock((prev) => {
        if (prev === label) return null;
        loadHistory(label);
        return label;
      });
    },
    [loadHistory],
  );

  // Apply search filter
  const filteredBlocks = searchQuery.trim()
    ? blocks.filter((b) => {
        const q = searchQuery.toLowerCase();
        return (
          b.label.toLowerCase().includes(q) ||
          humanize(b.label).toLowerCase().includes(q) ||
          b.value.toLowerCase().includes(q) ||
          b.updatedBy.toLowerCase().includes(q)
        );
      })
    : blocks;

  // Group blocks by persistence — use schema map for classification,
  // but fall back to including unrecognized blocks in "session" group
  const blockMap = new Map(filteredBlocks.map((b) => [b.label, b]));
  const knownLabelsSet = new Set([...PERSISTENT_LABELS, ...SESSION_LABELS]);

  const persistentBlocks = PERSISTENT_LABELS
    .map((l) => blockMap.get(l))
    .filter((b): b is MemoryBlockState => b != null);
  const sessionBlocks = SESSION_LABELS
    .map((l) => blockMap.get(l))
    .filter((b): b is MemoryBlockState => b != null);

  // Catch any backend blocks not in DEFAULT_MEMORY_BLOCKS
  const unknownBlocks = filteredBlocks.filter((b) => !knownLabelsSet.has(b.label));
  if (unknownBlocks.length > 0) {
    sessionBlocks.push(...unknownBlocks);
  }

  // Stats (guard against undefined charCount)
  const totalChars = blocks.reduce((sum, b) => sum + (b.charCount ?? 0), 0);
  const activeAgents = new Set(blocks.filter((b) => (b.charCount ?? 0) > 0).map((b) => b.updatedBy));

  if (loading) {
    return (
      <div className="prism-grid-bg flex items-center justify-center h-full gap-3" style={{ color: 'var(--text-secondary)' }}>
        <Loader2 className="w-5 h-5 animate-spin" />
        <span className="ui-text" style={{ fontSize: '0.8125rem' }}>Loading memory...</span>
      </div>
    );
  }

  return (
    <div className="prism-grid-bg flex flex-col h-full" style={{ padding: '1.5rem' }}>
      {/* Header */}
      <div className="shrink-0" style={{ marginBottom: '1.25rem' }}>
        <div className="flex items-center gap-4">
          <div>
            <h1 className="ui-text" style={{ fontSize: '1.125rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              Memory
            </h1>
            <p className="ui-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', marginTop: '0.125rem' }}>
              What Prism knows right now
            </p>
          </div>
          <div className="ml-auto flex items-center gap-4 mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
            <span>
              <strong style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>{blocks.length}</strong> blocks
            </span>
            <span style={{ width: '1px', height: '12px', background: 'var(--border-subtle)' }} />
            <span>
              <strong style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>{totalChars.toLocaleString()}</strong> chars
            </span>
          </div>
        </div>

        {/* Search + Agent legend */}
        <div className="flex items-center gap-3 flex-wrap" style={{ marginTop: '0.75rem' }}>
          <div className="relative" style={{ maxWidth: '14rem' }}>
            <Search
              className="absolute"
              style={{
                left: '0.5rem',
                top: '50%',
                transform: 'translateY(-50%)',
                width: '0.875rem',
                height: '0.875rem',
                color: 'var(--text-tertiary)',
                pointerEvents: 'none',
              }}
            />
            <input
              type="text"
              placeholder="Search blocks..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="ui-text"
              style={{
                fontSize: '0.75rem',
                width: '100%',
                padding: '0.25rem 0.5rem 0.25rem 1.75rem',
                background: 'var(--bg-tertiary)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-md)',
                color: 'var(--text-primary)',
                outline: 'none',
              }}
            />
          </div>
          {Array.from(activeAgents).map((agentId) => (
            <div key={agentId} className="flex items-center gap-1.5" style={{ fontSize: '0.6875rem' }}>
              <span
                style={{
                  width: '6px',
                  height: '6px',
                  borderRadius: '50%',
                  background: AGENT_COLORS[agentId] || 'var(--text-tertiary)',
                  boxShadow: `0 0 4px ${AGENT_COLORS[agentId] || 'transparent'}60`,
                }}
              />
              <span style={{ color: AGENT_COLORS[agentId] || 'var(--text-tertiary)', fontWeight: 500 }}>{agentId}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Scrollable content */}
      <div className="flex-1 min-h-0 overflow-y-auto" style={{ paddingRight: '0.5rem' }}>
        <BlockSection
          title="Persistent Memory"
          subtitle="Survives across sessions"
          blocks={persistentBlocks}
          expandedBlock={expandedBlock}
          historyCache={historyCache}
          flashLabel={flashLabel}
          onToggle={toggleExpand}
        />

        <div style={{ marginTop: '2rem' }}>
          <BlockSection
            title="Session Memory"
            subtitle="Active this session only"
            blocks={sessionBlocks}
            expandedBlock={expandedBlock}
            historyCache={historyCache}
            flashLabel={flashLabel}
            onToggle={toggleExpand}
          />
        </div>
      </div>
    </div>
  );
}

// ── Block Section ────────────────────────────────────────────

function BlockSection({
  title,
  subtitle,
  blocks,
  expandedBlock,
  historyCache,
  flashLabel,
  onToggle,
}: {
  title: string;
  subtitle: string;
  blocks: MemoryBlockState[];
  expandedBlock: string | null;
  historyCache: Record<string, MemoryBlockModification[]>;
  flashLabel: string | null;
  onToggle: (label: string) => void;
}) {
  const populated = blocks.filter((b) => (b.charCount ?? 0) > 0).length;

  return (
    <div>
      <div className="flex items-center gap-3" style={{ marginBottom: '0.75rem' }}>
        <h2 className="ui-text" style={{
          fontSize: '0.625rem', fontWeight: 600, textTransform: 'uppercase',
          letterSpacing: '0.05em', color: 'var(--text-tertiary)',
        }}>
          {title}
        </h2>
        <span className="mono-text" style={{
          fontSize: '0.5625rem', color: 'var(--text-tertiary)',
          background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-sm)',
          padding: '0.0625rem 0.375rem',
        }}>
          {populated}/{blocks.length}
        </span>
        <span className="ui-text" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)', fontStyle: 'italic' }}>
          {subtitle}
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        {blocks.map((block) => (
          <BlockCard
            key={block.label}
            block={block}
            schema={SCHEMA_MAP.get(block.label)}
            isExpanded={expandedBlock === block.label}
            isFlashing={flashLabel === block.label}
            history={historyCache[block.label]}
            onToggle={() => onToggle(block.label)}
          />
        ))}
      </div>
    </div>
  );
}

// ── Block Card ───────────────────────────────────────────────

function BlockCard({
  block,
  schema,
  isExpanded,
  isFlashing,
  history,
  onToggle,
}: {
  block: MemoryBlockState;
  schema?: MemoryBlockSchema;
  isExpanded: boolean;
  isFlashing: boolean;
  history?: MemoryBlockModification[];
  onToggle: () => void;
}) {
  const agentColor = AGENT_COLORS[block.updatedBy] || 'var(--text-tertiary)';
  const ownerColor = AGENT_COLORS[schema?.owner || ''] || 'var(--text-tertiary)';
  const charCount = block.charCount ?? 0;
  const isEmpty = charCount === 0 || !block.value;

  return (
    <div
      className="prism-card"
      style={{
        padding: 0,
        overflow: 'hidden',
        transition: 'box-shadow var(--duration-fast), border-color var(--duration-fast)',
        borderColor: isFlashing ? agentColor : undefined,
        boxShadow: isFlashing ? `0 0 12px ${agentColor}20` : undefined,
      }}
    >
      {/* Collapsed header — always visible */}
      <button
        onClick={onToggle}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.625rem',
          width: '100%',
          padding: '0.75rem 1rem',
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        {/* Owner dot */}
        <span
          style={{
            width: '7px',
            height: '7px',
            borderRadius: '50%',
            background: ownerColor,
            flexShrink: 0,
          }}
          title={`Owned by ${schema?.owner || 'unknown'}`}
        />

        {/* Label */}
        <span
          className="ui-text"
          style={{
            fontSize: '0.8125rem',
            fontWeight: 500,
            color: isEmpty ? 'var(--text-tertiary)' : 'var(--text-primary)',
          }}
        >
          {humanize(block.label)}
        </span>

        {/* Value preview */}
        {!isEmpty && !isExpanded && (
          <span
            className="ai-text"
            style={{
              flex: 1,
              fontSize: '0.75rem',
              color: 'var(--text-tertiary)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              minWidth: 0,
            }}
          >
            {block.value.slice(0, 120)}
          </span>
        )}

        {/* Right side: owner + version + time */}
        <div className="flex items-center gap-2 shrink-0" style={{ marginLeft: 'auto' }}>
          <span className="mono-text" style={{ fontSize: '0.5625rem', color: ownerColor, fontWeight: 500 }}>
            {schema?.owner || '?'}
          </span>
          <span className="mono-text" style={{
            fontSize: '0.5rem', color: 'var(--text-tertiary)',
            background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-sm)',
            padding: '0 0.25rem',
          }}>
            v{block.version}
          </span>
          {!isEmpty && (
            <span className="mono-text" style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)', whiteSpace: 'nowrap' }}>
              {timeAgo(block.updatedAt)}
            </span>
          )}
          {isEmpty && (
            <span className="mono-text" style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)', fontStyle: 'italic' }}>
              empty
            </span>
          )}
        </div>
      </button>

      {/* Expanded content */}
      {isExpanded && (
        <div style={{ borderTop: '1px solid var(--border-subtle)', padding: '1rem' }}>
          {/* Description */}
          {schema?.description && (
            <p className="ui-text" style={{
              fontSize: '0.6875rem', color: 'var(--text-tertiary)',
              fontStyle: 'italic', marginBottom: '0.75rem', lineHeight: 1.5,
            }}>
              {schema.description}
            </p>
          )}

          {/* Value */}
          {isEmpty ? (
            <p className="ai-text" style={{
              fontSize: '0.8125rem', color: 'var(--text-tertiary)',
              fontStyle: 'italic', padding: '1rem 0', textAlign: 'center',
            }}>
              No data yet. The {schema?.owner || 'owning'} agent will populate this block.
            </p>
          ) : (
            <pre
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '0.75rem',
                color: 'var(--text-secondary)',
                lineHeight: 1.6,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                background: 'var(--bg-tertiary)',
                borderRadius: 'var(--radius-md)',
                padding: '0.75rem',
                maxHeight: '300px',
                overflowY: 'auto',
                margin: 0,
              }}
            >
              {block.value}
            </pre>
          )}

          {/* Char count bar */}
          {schema && schema.maxChars > 0 && (
            <div className="flex items-center gap-2" style={{ marginTop: '0.5rem' }}>
              <div style={{
                flex: 1, height: '3px', borderRadius: '2px',
                background: 'var(--bg-tertiary)', overflow: 'hidden',
              }}>
                <div style={{
                  width: `${Math.min(100, (charCount / schema.maxChars) * 100)}%`,
                  height: '100%',
                  background: charCount > schema.maxChars * 0.9 ? 'var(--accent-warning)' : ownerColor,
                  borderRadius: '2px',
                  transition: 'width 0.3s',
                }} />
              </div>
              <span className="mono-text" style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)' }}>
                {charCount.toLocaleString()} / {schema.maxChars.toLocaleString()}
              </span>
            </div>
          )}

          {/* Readers */}
          {schema && schema.readers.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap" style={{ marginTop: '0.625rem' }}>
              <span className="ui-text" style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)' }}>Readers:</span>
              {schema.readers.map((r) => (
                <span
                  key={r}
                  className="flex items-center gap-1"
                  style={{ fontSize: '0.5625rem', color: AGENT_COLORS[r] || 'var(--text-tertiary)' }}
                >
                  <span style={{
                    width: '4px', height: '4px', borderRadius: '50%',
                    background: AGENT_COLORS[r] || 'var(--text-tertiary)',
                  }} />
                  {r}
                </span>
              ))}
            </div>
          )}

          {/* Modification history */}
          {history && history.length > 0 && (
            <div style={{ marginTop: '1rem' }}>
              <h4 style={{
                fontSize: '0.5625rem', fontWeight: 600, textTransform: 'uppercase',
                letterSpacing: '0.05em', color: 'var(--text-tertiary)', marginBottom: '0.5rem',
              }}>
                Recent Changes ({history.length})
              </h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
                {history.slice(0, 8).map((mod, i) => {
                  const modColor = AGENT_COLORS[mod.agentId] || 'var(--text-tertiary)';
                  return (
                    <div key={`${mod.timestamp}-${i}`} className="flex items-start gap-2" style={{ fontSize: '0.6875rem' }}>
                      <span className="mono-text" style={{ color: 'var(--text-tertiary)', whiteSpace: 'nowrap', flexShrink: 0 }}>
                        {timeAgo(mod.timestamp)}
                      </span>
                      <span style={{
                        width: '5px', height: '5px', borderRadius: '50%',
                        background: modColor, marginTop: '0.3rem', flexShrink: 0,
                      }} />
                      <span style={{ color: modColor, fontWeight: 500, flexShrink: 0 }}>
                        {mod.agentId}
                      </span>
                      {mod.reason && (
                        <span className="ai-text" style={{ color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                          {mod.reason}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {history && history.length === 0 && !isEmpty && (
            <p className="ui-text" style={{
              fontSize: '0.625rem', color: 'var(--text-tertiary)',
              fontStyle: 'italic', marginTop: '0.75rem',
            }}>
              No modification history yet.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
