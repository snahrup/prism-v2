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
import { Loader2, AlertCircle } from 'lucide-react';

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
    // If it's already a CortexInsight (has .type, .title, .reasoning)
    const candidate = raw as Record<string, unknown>;
    if (candidate.type && candidate.title && candidate.reasoning) {
      return raw as CortexInsight;
    }
    // If it's a MemoryRecord, parse the value field
    if (isMemoryRecord(raw)) {
      const parsed = JSON.parse(raw.value);
      if (parsed && typeof parsed === 'object' && parsed.type && parsed.title) {
        return parsed as CortexInsight;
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
  opportunity:     { label: 'Opportunity',      color: '#8B6B9A',                icon: '*' },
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
    <div className="prism-grid-bg flex flex-col gap-3 h-full" style={{ padding: '1.5rem' }}>
      {/* Stats Bar */}
      <div className="flex items-center gap-4 shrink-0">
        <div className="flex items-center gap-4 mono-text" style={{ fontSize: '0.75rem' }}>
          <span style={{ color: 'var(--text-tertiary)' }}>
            <strong style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>{stats?.total_insights ?? 0}</strong> insights
          </span>
          <span style={{ width: '1px', height: '12px', background: 'var(--border-subtle)' }} />
          <span style={{ color: 'var(--text-tertiary)' }}>
            <strong style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>{stats?.total_hypotheses ?? 0}</strong> hypotheses
          </span>
          <span style={{ width: '1px', height: '12px', background: 'var(--border-subtle)' }} />
          <span style={{ color: 'var(--text-tertiary)' }}>
            <strong style={{ color: 'var(--text-primary)', fontVariantNumeric: 'tabular-nums' }}>{stats?.total_analysis_runs ?? 0}</strong> runs
          </span>
          <span style={{ width: '1px', height: '12px', background: 'var(--border-subtle)' }} />
          <span style={{ color: 'var(--text-tertiary)' }}>Last: {lastRun ? timeAgo(lastRun) : 'never'}</span>
          {staleSkips > 0 && (
            <>
              <span style={{ width: '1px', height: '12px', background: 'var(--border-subtle)' }} />
              <span style={{ color: 'var(--text-tertiary)', fontStyle: 'italic', opacity: 0.6 }}>
                Idle -- no new activity ({staleSkips} cycle{staleSkips > 1 ? 's' : ''} skipped)
              </span>
            </>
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
          background: 'rgba(184, 92, 92, 0.1)', border: '1px solid rgba(184, 92, 92, 0.2)',
          fontSize: '0.75rem', color: 'var(--accent-error)',
        }}>
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          Error: {analysisError}
        </div>
      )}

      {/* Type Filter Pills */}
      <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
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
                color: active ? '#fff' : cfg.color,
                border: active ? 'none' : `1px solid ${cfg.color}40`,
                opacity: active ? 1 : 0.8,
              }}
            >
              {cfg.label}
            </button>
          );
        })}
      </div>

      {/* Two-Panel Layout */}
      <div className="flex gap-4 flex-1 min-h-0">
        {/* Left: Insights + Hypotheses */}
        <div style={{ width: '38%', flexShrink: 0, display: 'flex', flexDirection: 'column', gap: '0.75rem', minHeight: 0 }}>
          <div className="flex-1 min-h-0 overflow-y-auto" style={{ paddingRight: '0.5rem' }}>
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
              {filteredInsights.map((insight) => {
                const cfg = TYPE_CONFIG[insight.type] ?? TYPE_CONFIG.connection;
                const isActive = selected?.id === insight.id;
                const confidence = insight.reasoning?.confidence ?? 0;
                const tags = insight.tags ?? [];
                return (
                  <button
                    key={insight.id}
                    onClick={() => { setSelected(insight); setSelectedHyp(null); }}
                    className="prism-card"
                    style={{
                      padding: '0.75rem',
                      textAlign: 'left',
                      cursor: 'pointer',
                      border: isActive ? `1px solid ${cfg.color}` : '1px solid transparent',
                      width: '100%',
                      transition: 'border-color var(--duration-fast)',
                    }}
                  >
                    <div className="flex items-center gap-2">
                      <span style={{
                        width: '6px', height: '6px', borderRadius: '50%',
                        background: cfg.color, flexShrink: 0,
                      }} />
                      <span style={{ fontSize: '0.625rem', fontWeight: 600, color: cfg.color, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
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
                  </button>
                );
              })}
            </div>

            {/* Hypotheses section */}
            {hypotheses.length > 0 && (
              <div style={{ marginTop: '1rem' }}>
                <h4 style={{ fontSize: '0.5625rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-tertiary)', marginBottom: '0.5rem' }}>
                  Hypotheses ({hypotheses.length})
                </h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
                  {hypotheses.map((hyp) => {
                    const hypCfg = HYP_STATUS[hyp.status] ?? HYP_STATUS.forming;
                    const isActive = selectedHyp?.id === hyp.id;
                    const evidenceFor = hyp.evidence_for ?? [];
                    const evidenceAgainst = hyp.evidence_against ?? [];
                    return (
                      <button
                        key={hyp.id}
                        onClick={() => { setSelectedHyp(hyp); setSelected(null); }}
                        className="prism-card"
                        style={{
                          padding: '0.625rem',
                          textAlign: 'left',
                          cursor: 'pointer',
                          border: isActive ? `1px solid ${hypCfg.color}` : '1px solid transparent',
                          width: '100%',
                        }}
                      >
                        <div className="flex items-center gap-2">
                          <span style={{ fontSize: '0.5625rem', fontWeight: 600, color: hypCfg.color }}>{hypCfg.label}</span>
                          <span className="mono-text" style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)', marginLeft: 'auto' }}>
                            {timeAgo(hyp.updated)}
                          </span>
                        </div>
                        <p style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-primary)', marginTop: '0.25rem' }}>
                          {hyp.title}
                        </p>
                        <div className="flex items-center gap-2" style={{ marginTop: '0.25rem', fontSize: '0.5625rem', color: 'var(--text-tertiary)' }}>
                          <span>{evidenceFor.length} for</span>
                          <span>{evidenceAgainst.length} against</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Detail panel */}
        <div className="flex-1 min-h-0 overflow-y-auto prism-panel" ref={detailRef} style={{ padding: '1.25rem' }}>
          {!selected && !selectedHyp && (
            <div className="flex items-center justify-center h-full">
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
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <div className="flex items-center gap-2" style={{ marginBottom: '0.375rem' }}>
                  <span style={{
                    fontSize: '0.625rem', fontWeight: 600,
                    color: selCfg.color,
                    textTransform: 'uppercase', letterSpacing: '0.03em',
                  }}>
                    {selCfg.label}
                  </span>
                  <span className="mono-text" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)' }}>
                    {new Date(selected.timestamp).toLocaleString()}
                  </span>
                </div>
                <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.4 }}>
                  {selected.title}
                </h3>
              </div>

              <p className="ai-text" style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.75 }}>
                {selected.summary}
              </p>

              {/* Reasoning chain */}
              {reasoning.chain.length > 0 && (
              <div>
                <SectionLabel>Reasoning Chain</SectionLabel>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
                  {reasoning.chain.map((step, i) => (
                    <div key={i} className="flex items-start gap-2" style={{ fontSize: '0.75rem' }}>
                      <span className="mono-text" style={{ color: 'var(--accent-primary)', fontWeight: 600, width: '1.5rem', textAlign: 'right', flexShrink: 0 }}>{i + 1}.</span>
                      <span className="ai-text" style={{ color: 'var(--text-secondary)', lineHeight: 1.6 }}>{step}</span>
                    </div>
                  ))}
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

              {/* Connections */}
              {reasoning.connections.length > 0 && (
                <div>
                  <SectionLabel>Connections</SectionLabel>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
                    {reasoning.connections.map((conn, i) => (
                      <div key={i} className="prism-panel" style={{ padding: '0.5rem 0.75rem', fontSize: '0.75rem' }}>
                        <div className="flex items-center gap-2">
                          <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{conn.from}</span>
                          <span style={{ color: 'var(--accent-primary)' }}>-&gt;</span>
                          <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{conn.to}</span>
                        </div>
                        <p style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', marginTop: '0.125rem' }}>{conn.relationship}</p>
                        {conn.significance && <p style={{ fontSize: '0.6875rem', color: 'var(--accent-secondary)', marginTop: '0.125rem' }}>{conn.significance}</p>}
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
                  <div className="prism-panel" style={{ padding: '0.75rem', fontSize: '0.8125rem', color: 'var(--accent-primary)', fontWeight: 500, lineHeight: 1.5 }}>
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
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <div className="flex items-center gap-2" style={{ marginBottom: '0.375rem' }}>
                  <span style={{
                    fontSize: '0.625rem', fontWeight: 600,
                    color: HYP_STATUS[selectedHyp.status]?.color ?? 'var(--text-tertiary)',
                    textTransform: 'uppercase', letterSpacing: '0.03em',
                  }}>
                    {HYP_STATUS[selectedHyp.status]?.label ?? selectedHyp.status}
                  </span>
                </div>
                <h3 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', lineHeight: 1.4 }}>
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
                  <div className="prism-panel" style={{ padding: '0.75rem', fontSize: '0.8125rem', color: 'var(--accent-primary)', lineHeight: 1.5 }}>
                    {selectedHyp.next_test}
                  </div>
                </div>
              )}

              {/* Status history */}
              {hypHistory.length > 0 && (
                <div>
                  <SectionLabel>Status History</SectionLabel>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    {hypHistory.map((evt, i) => (
                      <div key={i} className="flex items-center gap-2" style={{ fontSize: '0.6875rem' }}>
                        <span className="mono-text" style={{ color: 'var(--text-tertiary)', whiteSpace: 'nowrap' }}>
                          {new Date(evt.timestamp).toLocaleString()}
                        </span>
                        <span style={{ color: HYP_STATUS[evt.status]?.color ?? 'var(--text-tertiary)', fontWeight: 500 }}>
                          {HYP_STATUS[evt.status]?.label ?? evt.status}
                        </span>
                        <span style={{ color: 'var(--text-tertiary)' }}>{evt.reason}</span>
                      </div>
                    ))}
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
      color: 'var(--text-tertiary)', marginBottom: '0.375rem',
    }}>
      {children}
    </h4>
  );
}
