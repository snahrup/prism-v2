/**
 * CortexView -- Memory agent insights + hypothesis tracking.
 *
 * Ported from Prism v1 with Claude Cowork design system.
 * Kept "Cortex" name for UI familiarity even though the v2 agent is "memory".
 * Two-panel layout: insight list (left) + detail view (right).
 * Type-filtered insight pills, hypothesis tracker, trigger button.
 */
import React, { useState, useEffect, useCallback, useRef } from 'react';
import type { CortexInsight, CortexHypothesis, CortexInsightType } from '../../shared/types';
import { Loader2, AlertCircle, Sparkles, ArrowRight } from 'lucide-react';

interface Props {
  onBack?: () => void;
}

// ── MemoryRecord → domain type parsers ───────────────────────
// The IPC handlers (cortex:getInsights, cortex:getHypotheses) return
// MemoryRecord[] from PersistentStore.getByCategory(). The actual
// CortexInsight/CortexHypothesis is serialized JSON inside the `value` field.
// We must parse it safely to avoid crashes.

interface MemoryRecord {
  id: number;
  category: string;
  key: string;
  value: string;
  source: string | null;
  confidence: number;
  createdAt: number;
  updatedAt: number;
  accessedAt: number | null;
  accessCount: number;
}

function isMemoryRecord(obj: unknown): obj is MemoryRecord {
  return (
    typeof obj === 'object' &&
    obj !== null &&
    'value' in obj &&
    'category' in obj &&
    'key' in obj &&
    typeof (obj as MemoryRecord).value === 'string'
  );
}

function parseInsight(raw: unknown): CortexInsight | null {
  try {
    if (!raw || typeof raw !== 'object') return null;
    const candidate = raw as Record<string, unknown>;

    // If it's already a CortexInsight-like object (has .type and .title)
    if (candidate.type && candidate.title) {
      // Fill in missing fields with defaults so the UI doesn't crash
      return {
        id: String(candidate.id ?? `insight-${Date.now()}`),
        type: String(candidate.type) as CortexInsightType,
        title: String(candidate.title),
        summary: String(candidate.summary ?? ''),
        action: String(candidate.action ?? ''),
        tags: Array.isArray(candidate.tags) ? candidate.tags.map(String) : [],
        related_hypotheses: Array.isArray(candidate.related_hypotheses) ? candidate.related_hypotheses.map(String) : [],
        timestamp: Number(candidate.timestamp ?? Date.now()),
        reasoning: (candidate.reasoning as CortexInsight['reasoning']) ?? {
          trigger: '', observations: [], connections: [], chain: [],
          alternatives_considered: [], confidence: 0.5, confidence_factors: [],
        },
        meta: (candidate.meta as CortexInsight['meta']) ?? {
          context_sources_used: [], context_window_minutes: 0, total_data_points_analyzed: 0,
        },
        structured_actions: candidate.structured_actions as CortexInsight['structured_actions'],
      };
    }

    // If it's a MemoryRecord, parse the value field
    if (isMemoryRecord(raw)) {
      const parsed = JSON.parse(raw.value);
      if (parsed && typeof parsed === 'object' && parsed.type && parsed.title) {
        return parseInsight(parsed); // Recurse to apply defaults
      }
    }
    return null;
  } catch {
    return null;
  }
}

function parseHypothesis(raw: unknown): CortexHypothesis | null {
  try {
    if (!raw || typeof raw !== 'object') return null;
    // If it's already a CortexHypothesis (has .status, .evidence_for)
    const candidate = raw as Record<string, unknown>;
    if (candidate.status && Array.isArray(candidate.evidence_for)) {
      return raw as CortexHypothesis;
    }
    // If it's a MemoryRecord, parse the value field
    if (isMemoryRecord(raw)) {
      const parsed = JSON.parse(raw.value);
      if (parsed && typeof parsed === 'object' && parsed.status) {
        return parsed as CortexHypothesis;
      }
    }
    return null;
  } catch {
    return null;
  }
}

// ── Insight type config -- warm Cowork palette ──────────────

const TYPE_CONFIG: Record<CortexInsightType, { label: string; color: string; icon: string }> = {
  connection:      { label: 'Connection',      color: 'var(--accent-info)',      icon: '---' },
  pattern:         { label: 'Pattern',         color: 'var(--accent-success)',   icon: '**' },
  recommendation:  { label: 'Recommendation',  color: 'var(--accent-warning)',   icon: '->' },
  hypothesis:      { label: 'Hypothesis',      color: 'var(--accent-error)',     icon: '?' },
  contradiction:   { label: 'Contradiction',   color: 'var(--accent-error)',     icon: 'X' },
  opportunity:     { label: 'Opportunity',      color: 'var(--agent-memory)',     icon: '*' },
};

const HYP_STATUS: Record<string, { color: string; label: string }> = {
  forming:       { color: 'var(--text-tertiary)',    label: 'Forming' },
  strengthening: { color: 'var(--accent-success)',   label: 'Strengthening' },
  weakening:     { color: 'var(--accent-warning)',   label: 'Weakening' },
  confirmed:     { color: 'var(--accent-info)',      label: 'Confirmed' },
  rejected:      { color: 'var(--accent-error)',     label: 'Rejected' },
};

function confidenceColor(c: number): string {
  if (c >= 0.8) return 'var(--accent-success)';
  if (c >= 0.5) return 'var(--accent-warning)';
  return 'var(--accent-error)';
}

function confidenceLabel(c: number): string {
  if (c >= 0.8) return 'High';
  if (c >= 0.5) return 'Medium';
  return 'Low';
}

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

type ListTab = 'insights' | 'hypotheses';

// ── Component ────────────────────────────────────────────────

export default function CortexView({ onBack }: Props) {
  const [insights, setInsights] = useState<CortexInsight[]>([]);
  const [hypotheses, setHypotheses] = useState<CortexHypothesis[]>([]);
  const [stats, setStats] = useState<{ total_insights: number; total_hypotheses: number; total_analysis_runs: number } | null>(null);
  const [selected, setSelected] = useState<CortexInsight | null>(null);
  const [selectedHyp, setSelectedHyp] = useState<CortexHypothesis | null>(null);
  const [typeFilter, setTypeFilter] = useState<CortexInsightType | 'all'>('all');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [lastRun, setLastRun] = useState<number | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [staleSkips, setStaleSkips] = useState(0);
  const [activeTab, setActiveTab] = useState<ListTab>('insights');
  const detailRef = useRef<HTMLDivElement>(null);
  const mountedRef = useRef(true);

  // Use the cortex IPC API (memory agent in v2, cortex namespace preserved for UI)
  const cortexApi = window.prism?.cortex;

  const loadData = useCallback(async () => {
    if (!cortexApi) {
      if (mountedRef.current) setIsLoading(false);
      return;
    }
    try {
      const [insightsData, hypsData, statsData] = await Promise.all([
        cortexApi.getInsights(50),
        cortexApi.getHypotheses(),
        cortexApi.getStats(),
      ]);
      if (!mountedRef.current) return;

      // Parse MemoryRecord[] → CortexInsight[] (value field contains JSON)
      const rawInsights = Array.isArray(insightsData) ? insightsData : [];
      const parsedInsights = rawInsights
        .map((r: unknown) => parseInsight(r))
        .filter((i): i is CortexInsight => i !== null);
      setInsights(parsedInsights);

      // Parse MemoryRecord[] → CortexHypothesis[] (value field contains JSON)
      const rawHyps = Array.isArray(hypsData) ? hypsData : [];
      const parsedHyps = rawHyps
        .map((r: unknown) => parseHypothesis(r))
        .filter((h): h is CortexHypothesis => h !== null);
      setHypotheses(parsedHyps);

      if (statsData) {
        const s = statsData as { total_insights: number; total_hypotheses: number; total_analysis_runs: number; last_run?: number | null };
        setStats(s);
        if (s.last_run) setLastRun(s.last_run);
      }
    } catch (err) {
      console.error('[CortexView] Failed to load data:', err);
    } finally {
      if (mountedRef.current) setIsLoading(false);
    }
  }, [cortexApi]);

  useEffect(() => { loadData(); }, [loadData]);

  // Cleanup mountedRef on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!cortexApi) return;
    const disposers: (() => void)[] = [];
    disposers.push(cortexApi.onNewInsight((raw: unknown) => {
      if (!mountedRef.current) return;
      const insight = parseInsight(raw);
      if (insight) {
        setInsights((prev) => [insight, ...prev]);
      }
    }));
    disposers.push(cortexApi.onHypothesisUpdate((raw: unknown) => {
      if (!mountedRef.current) return;
      const hyp = parseHypothesis(raw);
      if (hyp) {
        setHypotheses((prev) => {
          const idx = prev.findIndex((h) => h.id === hyp.id);
          if (idx >= 0) { const next = [...prev]; next[idx] = hyp; return next; }
          return [hyp, ...prev];
        });
        // Also update selectedHyp if it's the same hypothesis
        setSelectedHyp((prev) => prev?.id === hyp.id ? hyp : prev);
      }
    }));
    disposers.push(cortexApi.onAnalysisStatus((raw: unknown) => {
      if (!mountedRef.current) return;
      const status = raw as { running?: boolean; error?: string; last_run?: number; skipped?: boolean; stale_skips?: number; timestamp?: number };
      if (typeof status.running === 'boolean') setIsAnalyzing(status.running);
      setAnalysisError(status.error || null);
      if (status.last_run) setLastRun(status.last_run);
      if (status.timestamp) setLastRun(status.timestamp);
      if (status.skipped) setStaleSkips(status.stale_skips ?? 0);
      else if (!status.running && !status.skipped) setStaleSkips(0);
    }));
    return () => disposers.forEach((d) => d());
  }, [cortexApi]);

  useEffect(() => { if (detailRef.current) detailRef.current.scrollTop = 0; }, [selected, selectedHyp]);

  const handleTrigger = useCallback(async () => {
    if (!cortexApi) return;
    setIsAnalyzing(true);
    setAnalysisError(null);
    try {
      const result = await cortexApi.trigger() as { success?: boolean; error?: string };
      if (!mountedRef.current) return;
      if (result?.success) await loadData();
      else if (result?.error) setAnalysisError(result.error);
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      setAnalysisError(err instanceof Error ? err.message : 'Analysis failed');
    } finally {
      if (mountedRef.current) setIsAnalyzing(false);
    }
  }, [cortexApi, loadData]);

  const filteredInsights = typeFilter === 'all' ? insights : insights.filter((i) => i.type === typeFilter);

  return (
    <div className="prism-grid-bg flex flex-col gap-3 h-full gs-page-enter" style={{ padding: '1.5rem' }}>
      {/* Hero Stats Strip */}
      <div className="flex items-center gap-6 shrink-0 gs-hero-enter" style={{
        padding: '0.875rem 1.25rem',
        borderRadius: 'var(--radius-lg)',
        background: 'var(--bg-secondary)',
        border: '1px solid var(--border-subtle)',
      }}>
        {/* Primary metrics — large */}
        <div className="flex items-baseline gap-2" style={{ '--i': 0 } as React.CSSProperties}>
          <span className="mono-text" style={{
            fontSize: '1.5rem',
            fontWeight: 700,
            color: 'var(--text-primary)',
            fontVariantNumeric: 'tabular-nums',
            lineHeight: 1,
          }}>
            {stats?.total_insights ?? 0}
          </span>
          <span className="ui-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', fontWeight: 500 }}>
            insights
          </span>
        </div>

        <div className="flex items-baseline gap-2" style={{ '--i': 1 } as React.CSSProperties}>
          <span className="mono-text" style={{
            fontSize: '1.5rem',
            fontWeight: 700,
            color: 'var(--text-primary)',
            fontVariantNumeric: 'tabular-nums',
            lineHeight: 1,
          }}>
            {stats?.total_hypotheses ?? 0}
          </span>
          <span className="ui-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', fontWeight: 500 }}>
            hypotheses
          </span>
        </div>

        {/* Divider */}
        <span style={{ width: '1px', height: '24px', background: 'var(--border-subtle)' }} />

        {/* Secondary metrics — smaller */}
        <div className="flex items-center gap-4 mono-text" style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>
          <span>
            <strong style={{ color: 'var(--text-secondary)', fontVariantNumeric: 'tabular-nums' }}>{stats?.total_analysis_runs ?? 0}</strong> runs
          </span>
          <span style={{
            padding: '0.125rem 0.5rem',
            borderRadius: 'var(--radius-xl)',
            background: 'var(--bg-tertiary)',
            fontSize: '0.625rem',
            color: lastRun ? 'var(--text-secondary)' : 'var(--text-tertiary)',
          }}>
            {lastRun ? timeAgo(lastRun) : 'never run'}
          </span>
          {staleSkips > 0 && (
            <span style={{ fontStyle: 'italic', opacity: 0.6 }}>
              Idle -- {staleSkips} cycle{staleSkips > 1 ? 's' : ''} skipped
            </span>
          )}
        </div>

        <button
          onClick={handleTrigger}
          disabled={isAnalyzing}
          style={{
            marginLeft: 'auto',
            display: 'flex', alignItems: 'center', gap: '0.375rem',
            padding: '0.375rem 0.75rem', fontSize: '0.75rem', fontWeight: 500,
            borderRadius: 'var(--radius-md)', border: 'none',
            background: 'var(--accent-primary)', color: 'var(--text-inverse)',
            cursor: isAnalyzing ? 'wait' : 'pointer',
            opacity: isAnalyzing ? 0.7 : 1,
            fontFamily: 'var(--font-ui)',
          }}
        >
          {isAnalyzing && <Loader2 className="w-3 h-3 animate-spin" />}
          {isAnalyzing ? 'Analyzing...' : 'Trigger Analysis'}
        </button>
      </div>

      {analysisError && (
        <div className="flex items-center gap-2" style={{
          padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-md)',
          background: 'color-mix(in srgb, var(--accent-error) 10%, transparent)',
          border: '1px solid color-mix(in srgb, var(--accent-error) 20%, transparent)',
          fontSize: '0.75rem', color: 'var(--accent-error)',
        }}>
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          Error: {analysisError}
        </div>
      )}

      {/* Two-Panel Layout */}
      <div className="flex gap-4 flex-1 min-h-0">
        {/* Left: Tabbed list panel */}
        <div style={{ width: '38%', flexShrink: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          {/* Tab bar */}
          <div className="flex items-center shrink-0" style={{
            gap: '1.25rem',
            borderBottom: '1px solid var(--border-subtle)',
            marginBottom: '0.75rem',
          }}>
            <button
              onClick={() => setActiveTab('insights')}
              style={{
                padding: '0.5rem 0',
                fontSize: '0.875rem',
                fontWeight: activeTab === 'insights' ? 700 : 400,
                color: activeTab === 'insights' ? 'var(--text-primary)' : 'var(--text-tertiary)',
                background: 'none', border: 'none', cursor: 'pointer',
                borderBottom: activeTab === 'insights' ? '2.5px solid var(--accent-primary)' : '2.5px solid transparent',
                fontFamily: 'var(--font-ui)',
                transition: 'color var(--duration-fast), border-color var(--duration-fast)',
              }}
            >
              Insights {insights.length > 0 && <span className="mono-text" style={{ fontSize: '0.6875rem', opacity: 0.6, marginLeft: '0.25rem' }}>({insights.length})</span>}
            </button>
            <button
              onClick={() => setActiveTab('hypotheses')}
              style={{
                padding: '0.5rem 0',
                fontSize: '0.875rem',
                fontWeight: activeTab === 'hypotheses' ? 700 : 400,
                color: activeTab === 'hypotheses' ? 'var(--text-primary)' : 'var(--text-tertiary)',
                background: 'none', border: 'none', cursor: 'pointer',
                borderBottom: activeTab === 'hypotheses' ? '2.5px solid var(--accent-primary)' : '2.5px solid transparent',
                fontFamily: 'var(--font-ui)',
                transition: 'color var(--duration-fast), border-color var(--duration-fast)',
              }}
            >
              Hypotheses {hypotheses.length > 0 && <span className="mono-text" style={{ fontSize: '0.6875rem', opacity: 0.6, marginLeft: '0.25rem' }}>({hypotheses.length})</span>}
            </button>
          </div>

          {/* Type Filter Pills — only show for insights tab */}
          {activeTab === 'insights' && (
            <div className="flex items-center gap-1.5 shrink-0 flex-wrap" style={{ marginBottom: '0.5rem' }}>
              <button
                onClick={() => setTypeFilter('all')}
                style={{
                  padding: '0.25rem 0.625rem', borderRadius: 'var(--radius-xl)',
                  fontSize: '0.6875rem', fontWeight: 500, border: 'none', cursor: 'pointer',
                  background: typeFilter === 'all' ? 'var(--text-primary)' : 'var(--bg-tertiary)',
                  color: typeFilter === 'all' ? 'var(--bg-primary)' : 'var(--text-secondary)',
                }}
              >All</button>
              {(Object.keys(TYPE_CONFIG) as CortexInsightType[]).map((type) => {
                const cfg = TYPE_CONFIG[type];
                const active = typeFilter === type;
                return (
                  <button
                    key={type}
                    onClick={() => setTypeFilter(type)}
                    style={{
                      padding: '0.25rem 0.625rem', borderRadius: 'var(--radius-xl)',
                      fontSize: '0.6875rem', fontWeight: 500, cursor: 'pointer',
                      background: active ? cfg.color : 'var(--bg-tertiary)',
                      color: active ? 'var(--text-inverse)' : cfg.color,
                      border: active ? 'none' : `1px solid color-mix(in srgb, ${cfg.color} 25%, transparent)`,
                      opacity: active ? 1 : 0.8,
                    }}
                  >
                    {cfg.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Scrollable list content */}
          <div className="flex-1 min-h-0 overflow-y-auto" style={{ paddingRight: '0.5rem' }}>
            {/* ── Insights Tab ── */}
            {activeTab === 'insights' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {isLoading && (
                  <div className="flex items-center justify-center gap-2" style={{ padding: '2rem 0' }}>
                    <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--text-tertiary)' }} />
                    <span className="ai-text" style={{ fontSize: '0.8125rem', color: 'var(--text-tertiary)' }}>Loading insights...</span>
                  </div>
                )}
                {!isLoading && filteredInsights.length === 0 && (
                  <p className="ai-text" style={{ fontSize: '0.8125rem', color: 'var(--text-tertiary)', fontStyle: 'italic', textAlign: 'center', padding: '2rem 0' }}>
                    {insights.length === 0 ? 'No insights yet. The memory agent analyzes context every 10 minutes, or click "Trigger Analysis".' : 'No insights match this filter.'}
                  </p>
                )}
                {filteredInsights.map((insight, idx) => {
                  const cfg = TYPE_CONFIG[insight.type] ?? TYPE_CONFIG.connection;
                  const isActive = selected?.id === insight.id;
                  const confidence = insight.reasoning?.confidence ?? 0;
                  const tags = insight.tags ?? [];
                  return (
                    <button
                      key={insight.id}
                      onClick={() => { setSelected(insight); setSelectedHyp(null); }}
                      className="gs-stagger-card gs-row-hover"
                      style={{
                        '--i': Math.min(idx, 14),
                        display: 'flex',
                        textAlign: 'left',
                        cursor: 'pointer',
                        width: '100%',
                        borderRadius: 'var(--radius-md)',
                        background: 'var(--bg-secondary)',
                        border: isActive ? `1px solid ${cfg.color}` : '1px solid var(--border-subtle)',
                        overflow: 'hidden',
                        transition: 'border-color var(--duration-fast)',
                      } as React.CSSProperties}
                    >
                      {/* Left status rail */}
                      <div style={{
                        width: '3px',
                        flexShrink: 0,
                        background: cfg.color,
                        borderRadius: '3px 0 0 3px',
                      }} />
                      {/* Card content */}
                      <div style={{ padding: '0.75rem', flex: 1, minWidth: 0 }}>
                        <div className="flex items-center gap-2">
                          <span style={{
                            fontSize: '0.5625rem', fontWeight: 600, color: cfg.color,
                            textTransform: 'uppercase', letterSpacing: '0.04em',
                            padding: '0.0625rem 0.375rem',
                            borderRadius: 'var(--radius-sm)',
                            background: `color-mix(in srgb, ${cfg.color} 10%, transparent)`,
                          }}>
                            {cfg.label}
                          </span>
                          <span className="mono-text" style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)', marginLeft: 'auto' }}>
                            {timeAgo(insight.timestamp)}
                          </span>
                        </div>
                        <p style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--text-primary)', marginTop: '0.375rem', lineHeight: 1.4 }}>
                          {insight.title}
                        </p>
                        <p style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', marginTop: '0.25rem', lineHeight: 1.5 }} className="line-clamp-2">
                          {insight.summary}
                        </p>
                        <div className="flex items-center gap-2" style={{ marginTop: '0.375rem' }}>
                          {/* Confidence bar */}
                          <div style={{ width: '40px', height: '3px', borderRadius: '2px', background: 'var(--bg-tertiary)', overflow: 'hidden' }}>
                            <div style={{ width: `${confidence * 100}%`, height: '100%', background: confidenceColor(confidence), borderRadius: '2px' }} />
                          </div>
                          <span className="mono-text" style={{ fontSize: '0.5625rem', color: confidenceColor(confidence) }}>
                            {confidenceLabel(confidence)}
                          </span>
                          {tags.length > 0 && (
                            <span style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)' }}>{tags.slice(0, 2).join(', ')}</span>
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* ── Hypotheses Tab ── */}
            {activeTab === 'hypotheses' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {isLoading && (
                  <div className="flex items-center justify-center gap-2" style={{ padding: '2rem 0' }}>
                    <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--text-tertiary)' }} />
                    <span className="ai-text" style={{ fontSize: '0.8125rem', color: 'var(--text-tertiary)' }}>Loading hypotheses...</span>
                  </div>
                )}
                {!isLoading && hypotheses.length === 0 && (
                  <p className="ai-text" style={{ fontSize: '0.8125rem', color: 'var(--text-tertiary)', fontStyle: 'italic', textAlign: 'center', padding: '2rem 0' }}>
                    No hypotheses yet. The memory agent generates hypotheses when it detects patterns across sessions.
                  </p>
                )}
                {hypotheses.map((hyp, idx) => {
                  const hypCfg = HYP_STATUS[hyp.status] ?? HYP_STATUS.forming;
                  const isActive = selectedHyp?.id === hyp.id;
                  const evidenceFor = hyp.evidence_for ?? [];
                  const evidenceAgainst = hyp.evidence_against ?? [];
                  return (
                    <button
                      key={hyp.id}
                      onClick={() => { setSelectedHyp(hyp); setSelected(null); }}
                      className="gs-stagger-card gs-row-hover"
                      style={{
                        '--i': Math.min(idx, 14),
                        display: 'flex',
                        textAlign: 'left',
                        cursor: 'pointer',
                        width: '100%',
                        borderRadius: 'var(--radius-md)',
                        background: 'var(--bg-secondary)',
                        border: isActive ? `1px solid ${hypCfg.color}` : '1px solid var(--border-subtle)',
                        overflow: 'hidden',
                        transition: 'border-color var(--duration-fast)',
                      } as React.CSSProperties}
                    >
                      {/* Left status rail */}
                      <div style={{
                        width: '3px',
                        flexShrink: 0,
                        background: hypCfg.color,
                        borderRadius: '3px 0 0 3px',
                      }} />
                      {/* Card content */}
                      <div style={{ padding: '0.625rem 0.75rem', flex: 1, minWidth: 0 }}>
                        <div className="flex items-center gap-2">
                          <span style={{
                            fontSize: '0.5625rem', fontWeight: 600, color: hypCfg.color,
                            textTransform: 'uppercase', letterSpacing: '0.04em',
                            padding: '0.0625rem 0.375rem',
                            borderRadius: 'var(--radius-sm)',
                            background: `color-mix(in srgb, ${hypCfg.color} 10%, transparent)`,
                          }}>
                            {hypCfg.label}
                          </span>
                          <span className="mono-text" style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)', marginLeft: 'auto' }}>
                            {timeAgo(hyp.updated)}
                          </span>
                        </div>
                        <p style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--text-primary)', marginTop: '0.25rem', lineHeight: 1.4 }}>
                          {hyp.title}
                        </p>
                        <div className="flex items-center gap-3" style={{ marginTop: '0.25rem', fontSize: '0.625rem' }}>
                          <span style={{ color: 'var(--accent-success)' }}>{evidenceFor.length} for</span>
                          <span style={{ color: 'var(--accent-error)' }}>{evidenceAgainst.length} against</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Detail panel */}
        <div className="flex-1 min-h-0 overflow-y-auto prism-panel" ref={detailRef} style={{ padding: '1.25rem' }}>
          {!selected && !selectedHyp && (
            <div className="flex flex-col items-center justify-center h-full gap-3">
              <Sparkles className="gs-float" style={{ width: '2rem', height: '2rem', color: 'var(--accent-primary)', opacity: 0.2 }} />
              <p className="ai-text" style={{ fontSize: '0.9375rem', color: 'var(--text-tertiary)', textAlign: 'center' }}>
                Select an insight or hypothesis to view details
              </p>
            </div>
          )}

          {/* Insight detail */}
          {selected && (() => {
            const selCfg = TYPE_CONFIG[selected.type] ?? TYPE_CONFIG.connection;
            const reasoning = selected.reasoning ?? { chain: [], observations: [], connections: [], alternatives_considered: [], confidence: 0, confidence_factors: [], trigger: '' };
            const selTags = selected.tags ?? [];
            const selMeta = selected.meta ?? { context_sources_used: [], total_data_points_analyzed: 0, context_window_minutes: 0, analysis_run_id: '' };
            return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div>
                <div className="flex items-center gap-2" style={{ marginBottom: '0.5rem' }}>
                  <span style={{
                    fontSize: '0.625rem', fontWeight: 600,
                    color: selCfg.color,
                    textTransform: 'uppercase', letterSpacing: '0.04em',
                    padding: '0.125rem 0.5rem',
                    borderRadius: 'var(--radius-sm)',
                    background: `color-mix(in srgb, ${selCfg.color} 10%, transparent)`,
                  }}>
                    {selCfg.label}
                  </span>
                  <span className="mono-text" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)' }}>
                    {new Date(selected.timestamp).toLocaleString()}
                  </span>
                </div>
                <h3 style={{ fontSize: '1.0625rem', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.4 }}>
                  {selected.title}
                </h3>
              </div>

              <p className="ai-text" style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.75 }}>
                {selected.summary}
              </p>

              {/* Reasoning chain — neural spine */}
              {reasoning.chain.length > 0 && (
              <div>
                <SectionLabel>Reasoning Chain</SectionLabel>
                <div style={{ position: 'relative', paddingLeft: '1.25rem' }}>
                  {/* Vertical spine line */}
                  <div style={{
                    position: 'absolute',
                    left: '0.4375rem',
                    top: '0.25rem',
                    bottom: '0.25rem',
                    width: '1.5px',
                    background: `linear-gradient(to bottom, var(--accent-primary), color-mix(in srgb, var(--accent-primary) 20%, transparent))`,
                    borderRadius: '1px',
                  }} />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.625rem' }}>
                    {reasoning.chain.map((step, i) => (
                      <div key={i} className="flex items-start gap-2" style={{ fontSize: '0.75rem', position: 'relative' }}>
                        {/* Node dot on the spine */}
                        <div style={{
                          position: 'absolute',
                          left: '-1.25rem',
                          top: '0.375rem',
                          width: '7px',
                          height: '7px',
                          borderRadius: '50%',
                          background: 'var(--accent-primary)',
                          border: '1.5px solid var(--bg-secondary)',
                          flexShrink: 0,
                          zIndex: 1,
                        }} />
                        <span className="ai-text" style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}>{step}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              )}

              {/* Observations */}
              {reasoning.observations.length > 0 && (
                <div>
                  <SectionLabel>Observations</SectionLabel>
                  <ul style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', paddingLeft: '1rem', listStyle: 'disc' }}>
                    {reasoning.observations.map((obs, i) => (
                      <li key={i} style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>{obs}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Connections — graph edge style */}
              {reasoning.connections.length > 0 && (
                <div>
                  <SectionLabel>Connections</SectionLabel>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    {reasoning.connections.map((conn, i) => (
                      <div key={i} style={{
                        display: 'flex', alignItems: 'center', gap: '0',
                        fontSize: '0.75rem',
                      }}>
                        {/* From node */}
                        <div style={{
                          padding: '0.375rem 0.625rem',
                          borderRadius: 'var(--radius-md)',
                          background: 'var(--bg-tertiary)',
                          border: '1px solid var(--border-subtle)',
                          fontWeight: 500,
                          color: 'var(--text-primary)',
                          whiteSpace: 'nowrap',
                        }}>
                          {conn.from}
                        </div>
                        {/* Edge */}
                        <div style={{
                          display: 'flex', flexDirection: 'column', alignItems: 'center',
                          padding: '0 0.375rem',
                          minWidth: '4rem',
                          flex: 1,
                        }}>
                          <span style={{
                            fontSize: '0.5625rem',
                            color: 'var(--accent-primary)',
                            fontWeight: 600,
                            textTransform: 'uppercase',
                            letterSpacing: '0.03em',
                            marginBottom: '0.125rem',
                            textAlign: 'center',
                          }}>
                            {conn.relationship}
                          </span>
                          <div style={{ display: 'flex', alignItems: 'center', width: '100%' }}>
                            <div style={{
                              flex: 1, height: '1.5px',
                              background: 'var(--accent-primary)',
                            }} />
                            <ArrowRight style={{ width: '0.75rem', height: '0.75rem', color: 'var(--accent-primary)', marginLeft: '-2px' }} />
                          </div>
                          {conn.significance && (
                            <span style={{
                              fontSize: '0.5625rem',
                              color: 'var(--text-tertiary)',
                              marginTop: '0.125rem',
                              fontStyle: 'italic',
                              textAlign: 'center',
                            }}>
                              {conn.significance}
                            </span>
                          )}
                        </div>
                        {/* To node */}
                        <div style={{
                          padding: '0.375rem 0.625rem',
                          borderRadius: 'var(--radius-md)',
                          background: 'var(--bg-tertiary)',
                          border: '1px solid var(--border-subtle)',
                          fontWeight: 500,
                          color: 'var(--text-primary)',
                          whiteSpace: 'nowrap',
                        }}>
                          {conn.to}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Alternatives considered */}
              {reasoning.alternatives_considered.length > 0 && (
                <div>
                  <SectionLabel>Alternatives Considered</SectionLabel>
                  <ul style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', paddingLeft: '1rem', listStyle: 'disc' }}>
                    {reasoning.alternatives_considered.map((alt, i) => (
                      <li key={i} style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', lineHeight: 1.5 }}>{alt}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Action */}
              {selected.action && (
                <div>
                  <SectionLabel>Recommended Action</SectionLabel>
                  <div style={{
                    padding: '0.75rem',
                    fontSize: '0.8125rem',
                    color: 'var(--accent-primary)',
                    fontWeight: 500,
                    lineHeight: 1.5,
                    borderRadius: 'var(--radius-md)',
                    background: 'color-mix(in srgb, var(--accent-primary) 6%, transparent)',
                    border: '1px solid color-mix(in srgb, var(--accent-primary) 15%, transparent)',
                  }}>
                    {selected.action}
                  </div>
                </div>
              )}

              {/* Confidence */}
              <div className="flex items-center gap-3">
                <SectionLabel>Confidence</SectionLabel>
                <div style={{ flex: 1, height: '4px', borderRadius: '2px', background: 'var(--bg-tertiary)', overflow: 'hidden' }}>
                  <div style={{ width: `${reasoning.confidence * 100}%`, height: '100%', background: confidenceColor(reasoning.confidence), borderRadius: '2px', transition: 'width 0.3s' }} />
                </div>
                <span className="mono-text" style={{ fontSize: '0.75rem', fontWeight: 600, color: confidenceColor(reasoning.confidence) }}>
                  {Math.round(reasoning.confidence * 100)}%
                </span>
              </div>

              {/* Confidence factors */}
              {reasoning.confidence_factors.length > 0 && (
                <ul style={{ display: 'flex', flexDirection: 'column', gap: '0.125rem', paddingLeft: '1rem', listStyle: 'disc' }}>
                  {reasoning.confidence_factors.map((factor, i) => (
                    <li key={i} style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>{factor}</li>
                  ))}
                </ul>
              )}

              {/* Tags */}
              {selTags.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {selTags.map((tag) => (
                    <span key={tag} style={{
                      fontSize: '0.5625rem', padding: '0.125rem 0.5rem',
                      borderRadius: 'var(--radius-xl)',
                      background: 'var(--bg-tertiary)', color: 'var(--text-tertiary)',
                    }}>{tag}</span>
                  ))}
                </div>
              )}

              {/* Meta */}
              <div className="mono-text" style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)', display: 'flex', gap: '1rem', paddingTop: '0.25rem' }}>
                <span>Sources: {selMeta.context_sources_used.join(', ')}</span>
                <span>{selMeta.total_data_points_analyzed} data points</span>
                <span>{selMeta.context_window_minutes}min window</span>
              </div>
            </div>
            );
          })()}

          {/* Hypothesis detail */}
          {selectedHyp && (() => {
            const hypEvFor = selectedHyp.evidence_for ?? [];
            const hypEvAgainst = selectedHyp.evidence_against ?? [];
            const hypHistory = selectedHyp.history ?? [];
            return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div>
                <div className="flex items-center gap-2" style={{ marginBottom: '0.5rem' }}>
                  <span style={{
                    fontSize: '0.625rem', fontWeight: 600,
                    color: HYP_STATUS[selectedHyp.status]?.color ?? 'var(--text-tertiary)',
                    textTransform: 'uppercase', letterSpacing: '0.04em',
                    padding: '0.125rem 0.5rem',
                    borderRadius: 'var(--radius-sm)',
                    background: `color-mix(in srgb, ${HYP_STATUS[selectedHyp.status]?.color ?? 'var(--text-tertiary)'} 10%, transparent)`,
                  }}>
                    {HYP_STATUS[selectedHyp.status]?.label ?? selectedHyp.status}
                  </span>
                </div>
                <h3 style={{ fontSize: '1.0625rem', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.4 }}>
                  {selectedHyp.title}
                </h3>
              </div>

              {/* Evidence for */}
              {hypEvFor.length > 0 && (
                <div>
                  <SectionLabel>Evidence For ({hypEvFor.length})</SectionLabel>
                  <ul style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', paddingLeft: '1rem', listStyle: 'disc' }}>
                    {hypEvFor.map((ev, i) => (
                      <li key={i} style={{ fontSize: '0.75rem', color: 'var(--accent-success)', lineHeight: 1.5 }}>{ev}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Evidence against */}
              {hypEvAgainst.length > 0 && (
                <div>
                  <SectionLabel>Evidence Against ({hypEvAgainst.length})</SectionLabel>
                  <ul style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', paddingLeft: '1rem', listStyle: 'disc' }}>
                    {hypEvAgainst.map((ev, i) => (
                      <li key={i} style={{ fontSize: '0.75rem', color: 'var(--accent-error)', lineHeight: 1.5 }}>{ev}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Next test */}
              {selectedHyp.next_test && (
                <div>
                  <SectionLabel>Next Test</SectionLabel>
                  <div style={{
                    padding: '0.75rem',
                    fontSize: '0.8125rem',
                    color: 'var(--accent-primary)',
                    lineHeight: 1.5,
                    borderRadius: 'var(--radius-md)',
                    background: 'color-mix(in srgb, var(--accent-primary) 6%, transparent)',
                    border: '1px solid color-mix(in srgb, var(--accent-primary) 15%, transparent)',
                  }}>
                    {selectedHyp.next_test}
                  </div>
                </div>
              )}

              {/* Status history — timeline spine */}
              {hypHistory.length > 0 && (
                <div>
                  <SectionLabel>Status History</SectionLabel>
                  <div style={{ position: 'relative', paddingLeft: '1.25rem' }}>
                    {/* Vertical spine line */}
                    <div style={{
                      position: 'absolute',
                      left: '0.4375rem',
                      top: '0.25rem',
                      bottom: '0.25rem',
                      width: '1.5px',
                      background: `linear-gradient(to bottom, var(--text-tertiary), color-mix(in srgb, var(--text-tertiary) 20%, transparent))`,
                      borderRadius: '1px',
                    }} />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      {hypHistory.map((evt, i) => {
                        const evtColor = HYP_STATUS[evt.status]?.color ?? 'var(--text-tertiary)';
                        return (
                          <div key={i} style={{ fontSize: '0.6875rem', position: 'relative' }}>
                            {/* Node dot */}
                            <div style={{
                              position: 'absolute',
                              left: '-1.25rem',
                              top: '0.3125rem',
                              width: '7px',
                              height: '7px',
                              borderRadius: '50%',
                              background: evtColor,
                              border: '1.5px solid var(--bg-secondary)',
                              zIndex: 1,
                            }} />
                            <div className="flex items-center gap-2">
                              <span className="mono-text" style={{ color: 'var(--text-tertiary)', whiteSpace: 'nowrap' }}>
                                {new Date(evt.timestamp).toLocaleString()}
                              </span>
                              <span style={{ color: evtColor, fontWeight: 500 }}>
                                {HYP_STATUS[evt.status]?.label ?? evt.status}
                              </span>
                              <span style={{ color: 'var(--text-tertiary)' }}>{evt.reason}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Meta */}
              <div className="mono-text" style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)', display: 'flex', gap: '1rem' }}>
                <span>Created: {new Date(selectedHyp.created).toLocaleDateString()}</span>
                <span>Updated: {new Date(selectedHyp.updated).toLocaleDateString()}</span>
              </div>
            </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h4 style={{
      fontSize: '0.5625rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em',
      color: 'var(--text-tertiary)', marginBottom: '0.5rem',
    }}>
      {children}
    </h4>
  );
}
