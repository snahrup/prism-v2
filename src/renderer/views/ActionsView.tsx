/**
 * ActionsView -- Approval Queue & Action Cards
 *
 * Shows AI-proposed actions awaiting human review (approve / reject / defer).
 * Displays risk badges, confidence indicators, AI reasoning, and resolution
 * history. Consumes window.prism.approvals (ApprovalStore) for real-time data.
 *
 * Claude Cowork design system throughout.
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { ActionCard, ActionRiskLevel, ActionStatus, ActionSource } from '../../shared/types';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CheckCircle2, XCircle, Clock, Shield, Eye,
  Loader2, ChevronRight, RefreshCw,
  Mail, Brain, Columns3, Calendar, MessageSquare,
  FileText, Pencil, Monitor, Zap, GitBranch, AlertTriangle,
} from 'lucide-react';

// ── Risk level configuration ────────────────────────────────

const RISK_CONFIG: Record<ActionRiskLevel, { label: string; color: string; dotColor: string; weight: number }> = {
  critical: { label: 'Critical',  color: 'var(--accent-error)',   dotColor: 'var(--accent-error)',   weight: 4 },
  high:     { label: 'High risk', color: 'var(--accent-error)',   dotColor: 'var(--accent-error)',   weight: 3 },
  medium:   { label: 'Medium',    color: 'var(--accent-warning)', dotColor: 'var(--accent-warning)', weight: 2 },
  low:      { label: 'Low risk',  color: 'var(--accent-success)', dotColor: 'var(--accent-success)', weight: 1 },
};

// ── Status configuration ────────────────────────────────────

const STATUS_CONFIG: Record<ActionStatus, { label: string; color: string }> = {
  'pending-approval': { label: 'Pending',    color: 'var(--accent-warning)' },
  'approved':         { label: 'Approved',   color: 'var(--accent-success)' },
  'running':          { label: 'Running',    color: 'var(--accent-info)' },
  'completed':        { label: 'Completed',  color: 'var(--accent-success)' },
  'failed':           { label: 'Failed',     color: 'var(--accent-error)' },
  'rejected':         { label: 'Rejected',   color: 'var(--accent-error)' },
  'cancelled':        { label: 'Cancelled',  color: 'var(--text-tertiary)' },
};

// ── Source icons ─────────────────────────────────────────────

const SOURCE_ICON: Partial<Record<ActionSource, React.ReactNode>> = {
  cortex:       <Brain className="w-3 h-3" />,
  'task-agent': <Zap className="w-3 h-3" />,
  chat:         <MessageSquare className="w-3 h-3" />,
  transcript:   <Monitor className="w-3 h-3" />,
  widget:       <Eye className="w-3 h-3" />,
};

// ── Type icons ──────────────────────────────────────────────

function getTypeIcon(type: string): React.ReactNode {
  if (type.startsWith('email'))    return <Mail className="w-3.5 h-3.5" />;
  if (type.startsWith('jira'))     return <Columns3 className="w-3.5 h-3.5" />;
  if (type.startsWith('calendar')) return <Calendar className="w-3.5 h-3.5" />;
  if (type.startsWith('teams'))    return <MessageSquare className="w-3.5 h-3.5" />;
  if (type.startsWith('notion'))   return <FileText className="w-3.5 h-3.5" />;
  if (type.startsWith('pr-'))      return <GitBranch className="w-3.5 h-3.5" />;
  if (type === 'spawn-agent')      return <Zap className="w-3.5 h-3.5" />;
  if (type.startsWith('task'))     return <Pencil className="w-3.5 h-3.5" />;
  return <FileText className="w-3.5 h-3.5" />;
}

// ── Helpers ──────────────────────────────────────────────────

type FilterTab = 'pending' | 'all' | 'resolved';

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

export default function ActionsView({ onBack }: Props) {
  const [actions, setActions] = useState<ActionCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterTab>('pending');
  const [refreshing, setRefreshing] = useState(false);

  const approvalsApi = typeof window !== 'undefined' ? (window as any).prism?.approvals : null;
  const lastPollRef = useRef('');
  const mountedRef = useRef(true);

  // ── Data fetching ──────────────────────────────────────────

  const refresh = useCallback(async () => {
    if (!approvalsApi?.getAll) {
      setLoading(false);
      setError('Approvals API not available');
      return;
    }
    try {
      const items = await approvalsApi.getAll();
      if (!mountedRef.current) return;
      // ApprovalStore returns ApprovalItem[]; map to ActionCard shape
      const mapped: ActionCard[] = (Array.isArray(items) ? items : []).map((item: any) => ({
        id: item.id,
        type: item.type ?? item.category ?? 'custom',
        source: item.source ?? 'cortex',
        title: item.title ?? item.proposedAction ?? 'Action',
        description: item.description ?? '',
        riskLevel: item.riskLevel ?? item.risk ?? 'medium',
        status: mapApprovalStatus(item.status),
        payload: item.payload ?? {},
        reasoning: item.reasoning,
        created: item.created ?? item.created_at ?? Date.now(),
        resolved: item.resolved ?? item.resolved_at,
        resolvedBy: item.resolvedBy ?? item.resolved_by,
        result: item.result,
        error: item.error,
      }));
      setActions(mapped);
      setError(null);
    } catch (err) {
      if (!mountedRef.current) return;
      console.error('[ActionsView] Refresh failed:', err);
      setError('Failed to load actions');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [approvalsApi]);

  useEffect(() => {
    mountedRef.current = true;
    refresh();
    return () => { mountedRef.current = false; };
  }, [refresh]);

  // Real-time updates + poll fallback
  useEffect(() => {
    if (!approvalsApi) return;
    const disposers: (() => void)[] = [];

    if (approvalsApi.onNew) {
      disposers.push(approvalsApi.onNew((item: any) => {
        const mapped = mapApprovalToAction(item);
        setActions((prev) => [mapped, ...prev.filter((a) => a.id !== mapped.id)]);
      }));
    }

    if (approvalsApi.onUpdated) {
      disposers.push(approvalsApi.onUpdated((item: any) => {
        const mapped = mapApprovalToAction(item);
        setActions((prev) => prev.map((a) => a.id === mapped.id ? mapped : a));
      }));
    }

    // Poll fallback every 15s
    const poll = setInterval(async () => {
      if (!approvalsApi.getAll) return;
      try {
        const items = await approvalsApi.getAll();
        const arr = Array.isArray(items) ? items : [];
        const fp = JSON.stringify(arr.map((i: any) => `${i.id}:${i.status}`));
        if (fp !== lastPollRef.current) {
          lastPollRef.current = fp;
          setActions(arr.map(mapApprovalToAction));
        }
      } catch { /* silent fallback */ }
    }, 15_000);

    return () => {
      disposers.forEach((d) => d());
      clearInterval(poll);
    };
  }, [approvalsApi]);

  // ── Actions ────────────────────────────────────────────────

  const handleApprove = useCallback(async (id: string) => {
    if (!approvalsApi?.resolve) return;
    // Optimistic update
    setActions((prev) => prev.map((a) =>
      a.id === id ? { ...a, status: 'approved' as ActionStatus, resolved: Date.now(), resolvedBy: 'human' as const } : a
    ));
    try {
      await approvalsApi.resolve(id, 'approved');
    } catch (err) {
      console.error('[ActionsView] Approve failed:', err);
      // Revert on failure
      await refresh();
    }
  }, [approvalsApi, refresh]);

  const handleReject = useCallback(async (id: string) => {
    if (!approvalsApi?.resolve) return;
    // Optimistic update
    setActions((prev) => prev.map((a) =>
      a.id === id ? { ...a, status: 'rejected' as ActionStatus, resolved: Date.now(), resolvedBy: 'human' as const } : a
    ));
    try {
      await approvalsApi.resolve(id, 'rejected');
    } catch (err) {
      console.error('[ActionsView] Reject failed:', err);
      await refresh();
    }
  }, [approvalsApi, refresh]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try { await refresh(); } finally { setRefreshing(false); }
  }, [refresh]);

  // ── Filtered + sorted ──────────────────────────────────────

  const counts = useMemo(() => ({
    pending: actions.filter((a) => a.status === 'pending-approval').length,
    resolved: actions.filter((a) => a.status !== 'pending-approval').length,
  }), [actions]);

  const filteredActions = useMemo(() => {
    switch (filter) {
      case 'pending':  return actions.filter((a) => a.status === 'pending-approval');
      case 'resolved': return actions.filter((a) => a.status !== 'pending-approval');
      default:         return actions;
    }
  }, [actions, filter]);

  // Sort: higher risk first, then by creation time (newest first)
  const sortedActions = useMemo(() => {
    return [...filteredActions].sort((a, b) => {
      const wa = RISK_CONFIG[a.riskLevel]?.weight ?? 0;
      const wb = RISK_CONFIG[b.riskLevel]?.weight ?? 0;
      if (wa !== wb) return wb - wa;
      return b.created - a.created;
    });
  }, [filteredActions]);

  // ── Loading state ──────────────────────────────────────────

  if (loading) {
    return (
      <div className="prism-grid-bg gs-page-enter flex items-center justify-center h-full gap-3" style={{ color: 'var(--text-secondary)' }}>
        <Loader2 className="w-5 h-5 animate-spin" />
        <span className="ui-text" style={{ fontSize: '0.8125rem' }}>Loading actions...</span>
      </div>
    );
  }

  // ── Render ─────────────────────────────────────────────────

  return (
    <div className="prism-grid-bg gs-page-enter flex flex-col h-full" style={{ padding: '1.5rem' }}>
      {/* Header */}
      <div className="shrink-0" style={{ marginBottom: '1rem' }}>
        <div className="flex items-center gap-4">
          <div>
            <h1 className="ui-text" style={{ fontSize: '1.125rem', fontWeight: 600, color: 'var(--text-primary)' }}>
              Approval Queue
            </h1>
            <p className="ui-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', marginTop: '0.125rem' }}>
              {counts.pending} pending action{counts.pending !== 1 ? 's' : ''} requiring your review
            </p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <button onClick={handleRefresh} disabled={refreshing} style={btnOutline()}>
              {refreshing
                ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                : <RefreshCw className="w-3.5 h-3.5" />}
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Safety gate summary */}
        <div
          className="flex items-center gap-4 flex-wrap"
          style={{
            marginTop: '0.75rem', padding: '0.5rem 0.75rem',
            borderRadius: 'var(--radius-md)', border: '1px solid var(--border-default)',
            background: 'var(--bg-elevated)',
          }}
        >
          <div className="flex items-center gap-2">
            <Shield className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
            <span className="ui-text" style={{ fontSize: '0.6875rem', fontWeight: 500 }}>Safety Gate</span>
          </div>
          <div className="flex items-center gap-3" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)' }}>
            <span className="flex items-center gap-1">
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--accent-error)' }} />
              High: {actions.filter((a) => (a.riskLevel === 'high' || a.riskLevel === 'critical') && a.status === 'pending-approval').length}
            </span>
            <span className="flex items-center gap-1">
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--accent-warning)' }} />
              Medium: {actions.filter((a) => a.riskLevel === 'medium' && a.status === 'pending-approval').length}
            </span>
            <span className="flex items-center gap-1">
              <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--accent-success)' }} />
              Low: {actions.filter((a) => a.riskLevel === 'low' && a.status === 'pending-approval').length}
            </span>
          </div>
          <div style={{ flex: 1 }} />
          <span style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)' }}>
            {actions.filter((a) => a.status === 'approved' || a.status === 'completed').length} approved
            {' \u00b7 '}
            {actions.filter((a) => a.status === 'rejected').length} rejected
          </span>
        </div>

        {/* Filter tabs */}
        <div className="flex items-center gap-3" style={{ marginTop: '0.75rem' }}>
          {([
            { key: 'pending' as FilterTab,  label: 'Pending',  count: counts.pending },
            { key: 'all' as FilterTab,      label: 'All',      count: actions.length },
            { key: 'resolved' as FilterTab, label: 'Resolved', count: counts.resolved },
          ]).map(({ key, label, count }) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              style={{
                padding: '0.25rem 0.75rem',
                borderRadius: 'var(--radius-md)',
                fontSize: '0.75rem',
                fontWeight: 500,
                background: filter === key ? 'var(--accent-primary)' : 'var(--bg-tertiary)',
                color: filter === key ? 'var(--text-inverse)' : 'var(--text-secondary)',
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.375rem',
                fontFamily: 'var(--font-ui)',
              }}
            >
              {label}
              <span className="mono-text" style={{
                fontSize: '0.625rem',
                opacity: 0.7,
                fontVariantNumeric: 'tabular-nums',
              }}>
                {count}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Error banner */}
      {error && (
        <div style={{
          marginBottom: '0.75rem', padding: '0.5rem 0.75rem',
          borderRadius: 'var(--radius-md)',
          background: 'color-mix(in srgb, var(--accent-error) 10%, transparent)',
          border: '1px solid color-mix(in srgb, var(--accent-error) 20%, transparent)',
          fontSize: '0.75rem', color: 'var(--accent-error)',
        }}>
          {error}
        </div>
      )}

      {/* Actions list */}
      <div className="flex-1 min-h-0 overflow-y-auto" style={{ paddingRight: '0.5rem' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', paddingBottom: '1rem' }}>
          <AnimatePresence mode="popLayout">
            {sortedActions.map((action, idx) => (
              <ActionCardItem
                key={action.id}
                action={action}
                index={idx}
                onApprove={handleApprove}
                onReject={handleReject}
              />
            ))}
          </AnimatePresence>

          {sortedActions.length === 0 && (
            <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
              {filter === 'pending' ? (
                <>
                  <CheckCircle2 className="w-10 h-10 gs-float" style={{ color: 'var(--accent-success)', opacity: 0.3 }} />
                  <p className="ai-text" style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: 1.75 }}>
                    All clear. No pending approvals at the moment.
                  </p>
                </>
              ) : (
                <>
                  <Shield className="w-10 h-10 gs-float" style={{ color: 'var(--text-tertiary)', opacity: 0.15 }} />
                  <p className="ai-text" style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: 1.75 }}>
                    No actions to display.
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Action Card ──────────────────────────────────────────────

function ActionCardItem({
  action, index, onApprove, onReject,
}: {
  action: ActionCard;
  index: number;
  onApprove: (id: string) => void;
  onReject: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const isPending = action.status === 'pending-approval';
  const isResolved = !isPending;
  const riskCfg = RISK_CONFIG[action.riskLevel] ?? RISK_CONFIG.medium;
  const statusCfg = STATUS_CONFIG[action.status] ?? STATUS_CONFIG['pending-approval'];

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -100, height: 0, marginBottom: 0, transition: { duration: 0.3 } }}
      transition={{ duration: 0.2 }}
    >
      <div className="prism-card gs-stagger-card" style={{ padding: '0.75rem 1rem', opacity: isResolved ? 0.6 : 1, '--i': Math.min(index, 14) } as React.CSSProperties}>
        {/* Main row */}
        <div className="flex items-start gap-3">
          {/* Type icon */}
          <div
            style={{
              width: 28, height: 28, borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-tertiary)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              flexShrink: 0, color: 'var(--text-tertiary)',
            }}
          >
            {getTypeIcon(action.type)}
          </div>

          {/* Content */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap" style={{ marginBottom: '0.125rem' }}>
              <span
                className="ui-text"
                style={{
                  fontSize: '0.8125rem', fontWeight: 500, lineHeight: 1.35,
                  color: 'var(--text-primary)',
                }}
              >
                {action.title}
              </span>
              {/* Risk badge */}
              <span style={{
                fontSize: '0.5625rem', padding: '0.0625rem 0.375rem',
                borderRadius: 'var(--radius-sm)',
                border: `1px solid ${riskCfg.color}`,
                color: riskCfg.color,
                background: 'transparent',
                fontFamily: 'var(--font-ui)',
                fontWeight: 500,
              }}>
                {riskCfg.label}
              </span>
              {/* Source badge */}
              {action.source && (
                <span style={{ color: 'var(--text-tertiary)', display: 'flex', alignItems: 'center', gap: '0.125rem', fontSize: '0.5625rem' }}
                  title={`Source: ${action.source}`}
                >
                  {SOURCE_ICON[action.source] ?? <Brain className="w-3 h-3" />}
                </span>
              )}
              {/* Timestamp */}
              <span className="mono-text" style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)', whiteSpace: 'nowrap' }}>
                {timeAgo(action.created)}
              </span>
            </div>

            {/* Description */}
            {action.description && (
              <p className="ai-text line-clamp-2" style={{
                fontSize: '0.75rem', color: 'var(--text-tertiary)',
                marginTop: '0.125rem', lineHeight: 1.5,
              }}>
                {action.description}
              </p>
            )}

            {/* Reasoning (always visible for pending items) */}
            {action.reasoning && isPending && (
              <p style={{
                fontSize: '0.6875rem', color: 'var(--text-tertiary)',
                fontStyle: 'italic', marginTop: '0.25rem', lineHeight: 1.5,
              }}>
                Reasoning: {action.reasoning}
              </p>
            )}

            {/* Action buttons for pending items */}
            {isPending && (
              <div className="flex items-center gap-2 flex-wrap" style={{ marginTop: '0.5rem' }}>
                <button onClick={() => onApprove(action.id)} style={actionBtn('var(--accent-success)')}>
                  <CheckCircle2 className="w-3 h-3" /> Approve
                </button>
                <button onClick={() => onReject(action.id)} style={actionBtn('var(--accent-error)')}>
                  <XCircle className="w-3 h-3" /> Reject
                </button>
                <button onClick={() => setExpanded(!expanded)} style={actionBtn()}>
                  <Eye className="w-3 h-3" /> Details
                  <ChevronRight className={`w-3 h-3 transition-transform ${expanded ? 'rotate-90' : ''}`} />
                </button>
              </div>
            )}

            {/* Resolved status badge */}
            {isResolved && (
              <div className="flex items-center gap-2" style={{ marginTop: '0.25rem' }}>
                {action.status === 'approved' || action.status === 'completed'
                  ? <CheckCircle2 className="w-3 h-3" style={{ color: 'var(--accent-success)' }} />
                  : action.status === 'rejected'
                    ? <XCircle className="w-3 h-3" style={{ color: 'var(--accent-error)' }} />
                    : action.status === 'failed'
                      ? <AlertTriangle className="w-3 h-3" style={{ color: 'var(--accent-error)' }} />
                      : <Clock className="w-3 h-3" style={{ color: 'var(--text-tertiary)' }} />
                }
                <span className="ui-text" style={{ fontSize: '0.6875rem', color: statusCfg.color, fontWeight: 500 }}>
                  {statusCfg.label}
                </span>
                {action.resolved && (
                  <span className="mono-text" style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)' }}>
                    {timeAgo(action.resolved)}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Expand toggle for resolved items */}
          {isResolved && (
            <button
              onClick={() => setExpanded(!expanded)}
              style={{ padding: '0.125rem', color: 'var(--text-tertiary)', background: 'none', border: 'none', cursor: 'pointer' }}
            >
              <ChevronRight className={`w-3.5 h-3.5 transition-transform ${expanded ? 'rotate-90' : ''}`} />
            </button>
          )}
        </div>

        {/* Expanded details */}
        <AnimatePresence>
          {expanded && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="overflow-hidden"
            >
              <div style={{ borderTop: '1px solid var(--border-subtle)', marginTop: '0.5rem', paddingTop: '0.5rem' }}>
                {/* Payload preview */}
                {action.payload && Object.keys(action.payload).length > 0 && (
                  <div style={{
                    padding: '0.5rem 0.75rem',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-tertiary)',
                    border: '1px solid var(--border-subtle)',
                    marginBottom: '0.375rem',
                  }}>
                    <pre className="mono-text" style={{
                      fontSize: '0.625rem', color: 'var(--text-secondary)',
                      whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                      maxHeight: '120px', overflow: 'auto', margin: 0,
                    }}>
                      {JSON.stringify(action.payload, null, 2)}
                    </pre>
                  </div>
                )}

                {/* Reasoning (shown in expanded for resolved) */}
                {action.reasoning && isResolved && (
                  <p style={{
                    fontSize: '0.6875rem', color: 'var(--text-tertiary)',
                    fontStyle: 'italic', marginBottom: '0.375rem', lineHeight: 1.5,
                  }}>
                    Reasoning: {action.reasoning}
                  </p>
                )}

                {/* Error detail */}
                {action.error && (
                  <p style={{
                    fontSize: '0.6875rem', color: 'var(--accent-error)',
                    marginBottom: '0.375rem',
                  }}>
                    Error: {action.error}
                  </p>
                )}

                {/* Result detail */}
                {action.result && (
                  <p style={{
                    fontSize: '0.6875rem', color: 'var(--accent-success)',
                    marginBottom: '0.375rem',
                  }}>
                    Result: {action.result}
                  </p>
                )}

                {/* Meta row */}
                <div className="flex items-center gap-3 flex-wrap" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)' }}>
                  <span>Type: {action.type}</span>
                  <span>Source: {action.source}</span>
                  {action.resolvedBy && <span>Resolved by: {action.resolvedBy}</span>}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

// ── Mapping helpers ──────────────────────────────────────────

/** Map ApprovalStore status strings to ActionCard status strings */
function mapApprovalStatus(status: string): ActionStatus {
  switch (status) {
    case 'pending':    return 'pending-approval';
    case 'approved':   return 'approved';
    case 'rejected':   return 'rejected';
    case 'expired':    return 'cancelled';
    default:           return status as ActionStatus;
  }
}

/** Map an ApprovalItem (from IPC) to an ActionCard for the UI */
function mapApprovalToAction(item: any): ActionCard {
  return {
    id: item.id,
    type: item.type ?? item.category ?? 'custom',
    source: item.source ?? 'cortex',
    title: item.title ?? item.proposedAction ?? 'Action',
    description: item.description ?? '',
    riskLevel: item.riskLevel ?? item.risk ?? 'medium',
    status: mapApprovalStatus(item.status),
    payload: item.payload ?? {},
    reasoning: item.reasoning,
    created: item.created ?? item.created_at ?? Date.now(),
    resolved: item.resolved ?? item.resolved_at,
    resolvedBy: item.resolvedBy ?? item.resolved_by,
    result: item.result,
    error: item.error,
  };
}

// ── Style helpers ────────────────────────────────────────────

function btnOutline(): React.CSSProperties {
  return {
    display: 'flex', alignItems: 'center', gap: '0.375rem',
    padding: '0.375rem 0.75rem', fontSize: '0.75rem',
    borderRadius: 'var(--radius-md)', border: '1px solid var(--border-default)',
    background: 'var(--bg-elevated)', color: 'var(--text-secondary)',
    cursor: 'pointer', fontFamily: 'var(--font-ui)',
  };
}

function actionBtn(color?: string): React.CSSProperties {
  return {
    display: 'flex', alignItems: 'center', gap: '0.25rem',
    padding: '0.25rem 0.5rem', fontSize: '0.75rem',
    borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)',
    background: 'var(--bg-elevated)', color: color || 'var(--text-secondary)',
    cursor: 'pointer', fontFamily: 'var(--font-ui)',
  };
}
