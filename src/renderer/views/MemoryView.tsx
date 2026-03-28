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
  chat: 'var(--agent-chat)',
  listener: 'var(--agent-listener)',
  memory: 'var(--agent-memory)',
  summary: 'var(--agent-summary)',
  task: 'var(--agent-task)',
  vision: 'var(--agent-vision)',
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

function formatChars(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return String(n);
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
  const [searchFocused, setSearchFocused] = useState(false);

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
  const populatedCount = blocks.filter((b) => (b.charCount ?? 0) > 0).length;
  const activeAgents = new Set(blocks.filter((b) => (b.charCount ?? 0) > 0).map((b) => b.updatedBy));
  const populatedPct = blocks.length > 0 ? Math.round((populatedCount / blocks.length) * 100) : 0;

  if (loading) {
    return (
      <div className="prism-grid-bg flex items-center justify-center h-full gap-3" style={{ color: 'var(--text-secondary)' }}>
        <Loader2 className="w-5 h-5 animate-spin" />
        <span className="ui-text" style={{ fontSize: '0.8125rem' }}>Loading memory...</span>
      </div>
    );
  }

  return (
    <div className="prism-grid-bg flex flex-col h-full gs-page-enter" style={{ padding: '1.5rem' }}>
      {/* ── Header ── */}
      <div className="shrink-0" style={{ marginBottom: '1.5rem' }}>
        <h1 className="ui-text" style={{ fontSize: '1.25rem', fontWeight: 600, color: 'var(--text-primary)' }}>
          Memory
        </h1>
        <p className="ai-text" style={{ fontSize: '0.8125rem', color: 'var(--text-tertiary)', marginTop: '0.125rem', fontStyle: 'italic' }}>
          What Prism knows right now
        </p>

        {/* ── Hero Strip ── */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: '1rem',
            marginTop: '1rem',
          }}
        >
          {/* Hero 1: Populated Blocks */}
          <div
            className="gs-hero-enter"
            style={{
              '--i': 0,
              background: 'var(--bg-elevated)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-subtle)',
              padding: '1rem 1.25rem',
              display: 'flex',
              alignItems: 'center',
              gap: '1rem',
            } as React.CSSProperties}
          >
            {/* Ring progress */}
            <svg width="44" height="44" viewBox="0 0 44 44" style={{ flexShrink: 0 }}>
              <circle
                cx="22" cy="22" r="18"
                fill="none"
                stroke="var(--border-subtle)"
                strokeWidth="3"
              />
              <circle
                cx="22" cy="22" r="18"
                fill="none"
                stroke="var(--accent-primary)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={`${(populatedPct / 100) * 113.1} 113.1`}
                transform="rotate(-90 22 22)"
                style={{ transition: 'stroke-dasharray 0.6s var(--ease-claude)' }}
              />
            </svg>
            <div>
              <span className="mono-text" style={{
                fontSize: '1.5rem',
                fontWeight: 600,
                color: 'var(--text-primary)',
                fontVariantNumeric: 'tabular-nums',
                lineHeight: 1,
              }}>
                {populatedCount}<span style={{ color: 'var(--text-tertiary)', fontSize: '1rem' }}>/{blocks.length}</span>
              </span>
              <p className="ui-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', marginTop: '0.125rem' }}>
                blocks populated
              </p>
            </div>
          </div>

          {/* Hero 2: Total Characters */}
          <div
            className="gs-hero-enter"
            style={{
              '--i': 1,
              background: 'var(--bg-elevated)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-subtle)',
              padding: '1rem 1.25rem',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
            } as React.CSSProperties}
          >
            <span className="mono-text" style={{
              fontSize: '1.5rem',
              fontWeight: 600,
              color: 'var(--text-primary)',
              fontVariantNumeric: 'tabular-nums',
              lineHeight: 1,
            }}>
              {formatChars(totalChars)}
            </span>
            <p className="ui-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', marginTop: '0.25rem' }}>
              characters stored
            </p>
          </div>

          {/* Hero 3: Active Agents */}
          <div
            className="gs-hero-enter"
            style={{
              '--i': 2,
              background: 'var(--bg-elevated)',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-subtle)',
              padding: '1rem 1.25rem',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
            } as React.CSSProperties}
          >
            <span className="mono-text" style={{
              fontSize: '1.5rem',
              fontWeight: 600,
              color: 'var(--text-primary)',
              fontVariantNumeric: 'tabular-nums',
              lineHeight: 1,
            }}>
              {activeAgents.size}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', marginTop: '0.375rem', flexWrap: 'wrap' }}>
              {Array.from(activeAgents).map((agentId) => (
                <div key={agentId} className="flex items-center gap-1" style={{ fontSize: '0.625rem' }}>
                  <span
                    style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      background: AGENT_COLORS[agentId] || 'var(--text-tertiary)',
                      flexShrink: 0,
                    }}
                  />
                  <span className="mono-text" style={{
                    color: AGENT_COLORS[agentId] || 'var(--text-tertiary)',
                    fontWeight: 500,
                    fontSize: '0.625rem',
                  }}>
                    {agentId}
                  </span>
                </div>
              ))}
              {activeAgents.size === 0 && (
                <span className="ui-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', fontStyle: 'italic' }}>
                  no agents active
                </span>
              )}
            </div>
          </div>
        </div>

        {/* ── Search ── */}
        <div style={{ marginTop: '1rem', maxWidth: '18rem' }}>
          <div className="relative">
            <Search
              className="absolute"
              style={{
                left: '0.625rem',
                top: '50%',
                transform: 'translateY(-50%)',
                width: '0.875rem',
                height: '0.875rem',
                color: searchFocused ? 'var(--accent-primary)' : 'var(--text-tertiary)',
                pointerEvents: 'none',
                transition: 'color var(--duration-fast)',
              }}
            />
            <input
              type="text"
              placeholder="Search blocks..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              className="ui-text"
              style={{
                fontSize: '0.8125rem',
                width: '100%',
                padding: '0.4375rem 0.75rem 0.4375rem 2rem',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
                borderBottomColor: searchFocused ? 'var(--accent-primary)' : 'var(--border-subtle)',
                borderBottomWidth: searchFocused ? '2px' : '1px',
                borderRadius: 'var(--radius-md)',
                color: 'var(--text-primary)',
                outline: 'none',
                transition: 'border-color var(--duration-fast)',
              }}
            />
          </div>
        </div>
      </div>

      {/* ── Scrollable content ── */}
      <div className="flex-1 min-h-0 overflow-y-auto" style={{ paddingRight: '0.5rem' }}>
        <BlockSection
          title="Persistent Memory"
          subtitle="Survives across sessions"
          accentColor="var(--accent-primary)"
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
            accentColor="var(--accent-info)"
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
  accentColor,
  blocks,
  expandedBlock,
  historyCache,
  flashLabel,
  onToggle,
}: {
  title: string;
  subtitle: string;
  accentColor: string;
  blocks: MemoryBlockState[];
  expandedBlock: string | null;
  historyCache: Record<string, MemoryBlockModification[]>;
  flashLabel: string | null;
  onToggle: (label: string) => void;
}) {
  const populated = blocks.filter((b) => (b.charCount ?? 0) > 0).length;

  return (
    <div>
      {/* Section header with left accent border */}
      <div
        style={{
          borderLeft: `3px solid ${accentColor}`,
          paddingLeft: '0.75rem',
          marginBottom: '0.875rem',
          display: 'flex',
          alignItems: 'baseline',
          gap: '0.625rem',
        }}
      >
        <h2 className="ui-text" style={{
          fontSize: '0.8125rem', fontWeight: 600,
          color: 'var(--text-primary)',
          letterSpacing: '0.01em',
        }}>
          {title}
        </h2>
        <span className="mono-text" style={{
          fontSize: '0.625rem', color: 'var(--text-tertiary)',
          background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-sm)',
          padding: '0.125rem 0.4375rem',
          fontVariantNumeric: 'tabular-nums',
        }}>
          {populated}/{blocks.length}
        </span>
        <span className="ai-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', fontStyle: 'italic' }}>
          {subtitle}
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        {blocks.map((block, i) => (
          <BlockCard
            key={block.label}
            block={block}
            schema={SCHEMA_MAP.get(block.label)}
            isExpanded={expandedBlock === block.label}
            isFlashing={flashLabel === block.label}
            history={historyCache[block.label]}
            onToggle={() => onToggle(block.label)}
            index={i}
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
  index,
}: {
  block: MemoryBlockState;
  schema?: MemoryBlockSchema;
  isExpanded: boolean;
  isFlashing: boolean;
  history?: MemoryBlockModification[];
  onToggle: () => void;
  index: number;
}) {
  const agentColor = AGENT_COLORS[block.updatedBy] || 'var(--text-tertiary)';
  const ownerColor = AGENT_COLORS[schema?.owner || ''] || 'var(--text-tertiary)';
  const charCount = block.charCount ?? 0;
  const isEmpty = charCount === 0 || !block.value;
  const fillPct = schema && schema.maxChars > 0 ? Math.min(100, (charCount / schema.maxChars) * 100) : 0;

  return (
    <div
      className="gs-stagger-card gs-row-hover"
      style={{
        '--i': Math.min(index, 15),
        overflow: 'hidden',
        transition: 'border-color var(--duration-fast), opacity var(--duration-normal)',
        borderColor: isFlashing ? agentColor : 'var(--border-subtle)',
        border: '1px solid',
        borderRadius: 'var(--radius-lg)',
        background: isEmpty ? 'var(--bg-secondary)' : 'var(--bg-elevated)',
        opacity: isEmpty && !isExpanded ? 0.55 : 1,
      } as React.CSSProperties}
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
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            background: ownerColor,
            flexShrink: 0,
            boxShadow: !isEmpty ? `0 0 6px ${ownerColor}` : 'none',
            transition: 'box-shadow var(--duration-normal)',
          }}
          title={`Owned by ${schema?.owner || 'unknown'}`}
        />

        {/* Label */}
        <span
          className="ui-text"
          style={{
            fontSize: '0.8125rem',
            fontWeight: isEmpty ? 400 : 500,
            color: isEmpty ? 'var(--text-tertiary)' : 'var(--text-primary)',
            flexShrink: 0,
          }}
        >
          {humanize(block.label)}
        </span>

        {/* Value preview (populated, collapsed only) */}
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

        {/* Empty state text (collapsed only) */}
        {isEmpty && !isExpanded && (
          <span
            className="ai-text"
            style={{
              flex: 1,
              fontSize: '0.75rem',
              color: 'var(--text-tertiary)',
              fontStyle: 'italic',
              minWidth: 0,
            }}
          >
            awaiting data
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
        </div>
      </button>

      {/* Thin bottom fill bar for populated collapsed blocks */}
      {!isEmpty && !isExpanded && schema && schema.maxChars > 0 && (
        <div style={{
          height: '2px',
          background: 'var(--bg-tertiary)',
          overflow: 'hidden',
        }}>
          <div style={{
            width: `${fillPct}%`,
            height: '100%',
            background: fillPct > 90 ? 'var(--accent-warning)' : ownerColor,
            transition: 'width 0.3s var(--ease-claude)',
          }} />
        </div>
      )}

      {/* Expanded content */}
      {isExpanded && (
        <div style={{ borderTop: '1px solid var(--border-subtle)', padding: '1rem' }}>
          {/* Quick stats row */}
          {!isEmpty && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '1.25rem',
                marginBottom: '0.875rem',
                paddingBottom: '0.75rem',
                borderBottom: '1px solid var(--border-subtle)',
              }}
            >
              <StatChip label="chars" value={charCount.toLocaleString()} />
              <StatChip label="version" value={`v${block.version}`} />
              <StatChip label="owner" value={schema?.owner || '?'} color={ownerColor} />
              <StatChip label="updated" value={timeAgo(block.updatedAt)} />
            </div>
          )}

          {/* Description */}
          {schema?.description && (
            <p className="ai-text" style={{
              fontSize: '0.75rem', color: 'var(--text-tertiary)',
              fontStyle: 'italic', marginBottom: '0.75rem', lineHeight: 1.6,
            }}>
              {schema.description}
            </p>
          )}

          {/* Value */}
          {isEmpty ? (
            <div style={{ textAlign: 'center', padding: '1.5rem 0' }}>
              <span className="gs-float" style={{ display: 'inline-block', fontSize: '1.5rem', opacity: 0.25, marginBottom: '0.5rem', color: 'var(--text-tertiary)' }}>&#9671;</span>
              <p className="ai-text" style={{
                fontSize: '0.8125rem', color: 'var(--text-tertiary)',
                fontStyle: 'italic',
              }}>
                No data yet. The {schema?.owner || 'owning'} agent will populate this block.
              </p>
            </div>
          ) : (
            <>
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

              {/* Char count bar — directly under value */}
              {schema && schema.maxChars > 0 && (
                <div className="flex items-center gap-2" style={{ marginTop: '0.5rem' }}>
                  <div style={{
                    flex: 1, height: '3px', borderRadius: '2px',
                    background: 'var(--bg-tertiary)', overflow: 'hidden',
                  }}>
                    <div style={{
                      width: `${fillPct}%`,
                      height: '100%',
                      background: fillPct > 90 ? 'var(--accent-warning)' : ownerColor,
                      borderRadius: '2px',
                      transition: 'width 0.3s',
                    }} />
                  </div>
                  <span className="mono-text" style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)', fontVariantNumeric: 'tabular-nums' }}>
                    {charCount.toLocaleString()} / {schema.maxChars.toLocaleString()}
                  </span>
                </div>
              )}
            </>
          )}

          {/* Readers */}
          {schema && schema.readers.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap" style={{ marginTop: '0.75rem' }}>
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

          {/* Modification history — vertical timeline */}
          {history && history.length > 0 && (
            <div style={{ marginTop: '1rem' }}>
              <h4 className="ui-text" style={{
                fontSize: '0.625rem', fontWeight: 600, textTransform: 'uppercase',
                letterSpacing: '0.05em', color: 'var(--text-tertiary)', marginBottom: '0.5rem',
              }}>
                Recent Changes ({history.length})
              </h4>
              <div style={{ position: 'relative', paddingLeft: '1rem' }}>
                {/* Vertical timeline line */}
                <div style={{
                  position: 'absolute',
                  left: '3.5px',
                  top: '4px',
                  bottom: '4px',
                  width: '1px',
                  background: 'var(--border-subtle)',
                }} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {history.slice(0, 8).map((mod, i) => {
                    const modColor = AGENT_COLORS[mod.agentId] || 'var(--text-tertiary)';
                    return (
                      <div
                        key={`${mod.timestamp}-${i}`}
                        className="gs-stagger-row"
                        style={{
                          '--i': Math.min(i, 15),
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: '0.625rem',
                          fontSize: '0.6875rem',
                          position: 'relative',
                        } as React.CSSProperties}
                      >
                        {/* Timeline dot */}
                        <span style={{
                          position: 'absolute',
                          left: '-1rem',
                          top: '0.25rem',
                          width: '7px',
                          height: '7px',
                          borderRadius: '50%',
                          background: modColor,
                          border: '1.5px solid var(--bg-elevated)',
                          flexShrink: 0,
                          zIndex: 1,
                        }} />
                        <span className="mono-text" style={{
                          color: 'var(--text-tertiary)',
                          whiteSpace: 'nowrap',
                          flexShrink: 0,
                          fontVariantNumeric: 'tabular-nums',
                        }}>
                          {timeAgo(mod.timestamp)}
                        </span>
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

// ── Stat Chip (expanded card quick stats) ────────────────────

function StatChip({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.0625rem' }}>
      <span className="mono-text" style={{
        fontSize: '0.5rem',
        color: 'var(--text-tertiary)',
        textTransform: 'uppercase',
        letterSpacing: '0.06em',
      }}>
        {label}
      </span>
      <span className="mono-text" style={{
        fontSize: '0.75rem',
        fontWeight: 500,
        color: color || 'var(--text-primary)',
        fontVariantNumeric: 'tabular-nums',
      }}>
        {value}
      </span>
    </div>
  );
}
