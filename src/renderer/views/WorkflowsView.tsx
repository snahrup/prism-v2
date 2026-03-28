/**
 * WorkflowsView -- Workflow automation management.
 *
 * Ported from Prism v1 with Claude Cowork design system.
 * Lists, creates, triggers, and monitors automated workflows
 * with email template rendering and variable sources.
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Timer, Play, Pause, Trash2, ChevronDown, ChevronRight,
  Clock, CheckCircle, XCircle, AlertCircle, Loader2, RefreshCw,
} from 'lucide-react';
import type {
  WorkflowDefinition, WorkflowExecution,
} from '../../shared/types';

// ── Helpers ────────────────────────────────────────────────────

function describeCron(expr: string): string {
  if (!expr) return 'No schedule';
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return expr;
  const [min, hour, dom, , dow] = parts;
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  let desc = '';
  if (dow !== '*') { const dayNum = parseInt(dow, 10); desc += (days[dayNum] || dow) + ' '; }
  else if (dom !== '*') { desc += `Day ${dom} `; }
  else { desc += 'Daily '; }
  if (hour !== '*' && min !== '*') {
    const h = parseInt(hour, 10); const m = parseInt(min, 10);
    const ampm = h >= 12 ? 'PM' : 'AM';
    const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
    desc += `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
  } else if (hour !== '*') { desc += `at ${hour}:00`; }
  else { desc += 'every minute'; }
  return desc.trim();
}

function formatTrigger(wf: WorkflowDefinition): string {
  switch (wf.trigger.type) {
    case 'cron': return describeCron(wf.trigger.cron || '');
    case 'interval': {
      const mins = Math.round((wf.trigger.intervalMs || 0) / 60_000);
      return mins >= 60 ? `Every ${Math.round(mins / 60)}h` : `Every ${mins}m`;
    }
    case 'manual': return 'Manual only';
    case 'event': return `On: ${wf.trigger.event || '?'}`;
    default: return wf.trigger.type;
  }
}

function StatusIcon({ status }: { status: string }) {
  switch (status) {
    case 'completed': return <CheckCircle className="w-3.5 h-3.5" style={{ color: 'var(--accent-success)' }} />;
    case 'failed': return <XCircle className="w-3.5 h-3.5" style={{ color: 'var(--accent-error)' }} />;
    case 'awaiting-approval': return <AlertCircle className="w-3.5 h-3.5" style={{ color: 'var(--accent-warning)' }} />;
    case 'running': return <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: 'var(--accent-info)' }} />;
    default: return <Clock className="w-3.5 h-3.5" style={{ color: 'var(--text-tertiary)' }} />;
  }
}

function statusColor(status: string): string {
  switch (status) {
    case 'completed': return 'var(--accent-success)';
    case 'failed': return 'var(--accent-error)';
    case 'awaiting-approval': return 'var(--accent-warning)';
    default: return 'var(--text-primary)';
  }
}

// ── Style constants (hoisted to avoid re-creation per render) ──

const BTN_OUTLINE: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: '0.375rem',
  padding: '0.375rem 0.75rem', fontSize: '0.75rem',
  borderRadius: 'var(--radius-md)',
  border: '1px solid var(--border-default)',
  background: 'var(--bg-elevated)', color: 'var(--text-secondary)',
  cursor: 'pointer', fontFamily: 'var(--font-ui)',
};

const ICON_BTN: React.CSSProperties = {
  width: '28px', height: '28px',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  borderRadius: 'var(--radius-sm)', border: 'none',
  background: 'transparent', color: 'var(--text-secondary)',
  cursor: 'pointer', transition: 'background var(--duration-fast)',
};

// ── Component ────────────────────────────────────────────────

export default function WorkflowsView() {
  const [workflows, setWorkflows] = useState<WorkflowDefinition[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [executions, setExecutions] = useState<Record<string, WorkflowExecution[]>>({});
  const [triggering, setTriggering] = useState<string | null>(null);

  // Guard against state updates after unmount
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const wfApi = (window as any).prism?.workflows;

  const loadWorkflows = useCallback(async () => {
    if (!wfApi?.list) {
      if (mountedRef.current) {
        setLoading(false);
        setError('Workflow API not available. The workflows IPC bridge is not wired up.');
      }
      return;
    }
    try {
      const list = await wfApi.list();
      if (!mountedRef.current) return;
      setWorkflows(Array.isArray(list) ? list : []);
      setError(null);
    } catch (err) {
      console.error('[WorkflowsView] Failed to load workflows:', err);
      if (mountedRef.current) setError(String(err));
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [wfApi]);

  useEffect(() => {
    loadWorkflows();
    if (!wfApi?.onExecuted) return;
    const unsub = wfApi.onExecuted((execution: WorkflowExecution) => {
      if (!mountedRef.current) return;
      setExecutions((prev) => ({
        ...prev,
        [execution.workflowId]: [execution, ...(prev[execution.workflowId] || [])].slice(0, 20),
      }));
      loadWorkflows();
    });
    return () => { if (typeof unsub === 'function') unsub(); };
  }, [loadWorkflows, wfApi]);

  const loadExecutions = useCallback(async (workflowId: string) => {
    if (!wfApi?.getExecutions) return;
    try {
      const execs = await wfApi.getExecutions(workflowId, 10);
      if (!mountedRef.current) return;
      setExecutions((prev) => ({ ...prev, [workflowId]: Array.isArray(execs) ? execs : [] }));
    } catch (err) {
      console.error('[WorkflowsView] Failed to load executions:', err);
    }
  }, [wfApi]);

  const toggleExpand = useCallback((id: string) => {
    setExpandedId((prev) => {
      const next = prev === id ? null : id;
      return next;
    });
  }, []);

  // Side-effect for loading executions when expanding, outside the state setter
  useEffect(() => {
    if (expandedId && !executions[expandedId]) {
      loadExecutions(expandedId);
    }
  }, [expandedId, executions, loadExecutions]);

  const handleToggleEnabled = useCallback(async (id: string, enabled: boolean) => {
    if (!wfApi?.update) return;
    try {
      await wfApi.update(id, { enabled: !enabled });
      if (mountedRef.current) loadWorkflows();
    } catch (err) {
      console.error('[WorkflowsView] Toggle failed:', err);
    }
  }, [wfApi, loadWorkflows]);

  const handleTrigger = useCallback(async (id: string) => {
    if (!wfApi?.trigger) return;
    setTriggering(id);
    try {
      await wfApi.trigger(id);
      if (!mountedRef.current) return;
      loadWorkflows();
      if (expandedId === id) loadExecutions(id);
    } catch (err) {
      console.error('[WorkflowsView] Trigger failed:', err);
    } finally {
      if (mountedRef.current) setTriggering(null);
    }
  }, [wfApi, loadWorkflows, loadExecutions, expandedId]);

  const handleDelete = useCallback(async (id: string) => {
    if (!wfApi?.delete) return;
    try {
      await wfApi.delete(id);
      if (!mountedRef.current) return;
      loadWorkflows();
      if (expandedId === id) setExpandedId(null);
    } catch (err) {
      console.error('[WorkflowsView] Delete failed:', err);
    }
  }, [wfApi, loadWorkflows, expandedId]);

  // ── Render ────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="prism-grid-bg flex items-center justify-center h-full" style={{ color: 'var(--text-secondary)' }}>
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="prism-grid-bg flex flex-col h-full gs-page-enter">
      {/* Header */}
      <div className="flex items-center justify-between" style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--border-subtle)' }}>
        <div className="flex items-center gap-3">
          <Timer className="w-5 h-5" style={{ color: 'var(--accent-primary)' }} />
          <div>
            <h2 style={{ fontSize: '1.0625rem', fontWeight: 600, color: 'var(--text-primary)' }}>Workflows</h2>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
              {workflows.length} workflow{workflows.length !== 1 ? 's' : ''} configured
              {' -- '}
              {workflows.filter((w) => w.enabled).length} active
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={loadWorkflows} style={BTN_OUTLINE}>
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* Error state */}
      {error && (
        <div style={{
          margin: '1rem 1rem 0', padding: '0.75rem 1rem',
          borderRadius: 'var(--radius-md)',
          background: 'rgba(196, 107, 107, 0.08)',
          border: '1px solid var(--accent-error)',
          color: 'var(--accent-error)', fontSize: '0.8125rem',
        }}>
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        </div>
      )}

      {/* Empty state */}
      {!error && workflows.length === 0 && (
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center" style={{ maxWidth: '24rem' }}>
            <Timer className="w-12 h-12 mx-auto gs-float" style={{ color: 'var(--text-tertiary)', opacity: 0.2, marginBottom: '1rem' }} />
            <h3 style={{ fontSize: '1.0625rem', fontWeight: 500, color: 'var(--text-primary)', marginBottom: '0.5rem' }}>No workflows yet</h3>
            <p style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
              Create a workflow to automate emails with data from Jira, Calendar, Cortex, and more.
            </p>
          </div>
        </div>
      )}

      {/* Workflow list */}
      <div className="flex-1 min-h-0 overflow-y-auto" style={{ padding: '1rem' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <AnimatePresence>
            {workflows.map((wf, idx) => {
              const isExpanded = expandedId === wf.id;
              const wfExecs = executions[wf.id] || [];

              return (
                <motion.div
                  key={wf.id}
                  layout
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="prism-card gs-stagger-card"
                  style={{ padding: 0, overflow: 'hidden', '--i': Math.min(idx, 14) } as React.CSSProperties}
                >
                  {/* Workflow header row */}
                  <div
                    className="flex items-center gap-3 cursor-pointer"
                    style={{ padding: '0.75rem 1rem', transition: 'background var(--duration-fast)' }}
                    onClick={() => toggleExpand(wf.id)}
                    onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-secondary)')}
                    onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                  >
                    {isExpanded ? <ChevronDown className="w-4 h-4 shrink-0" style={{ color: 'var(--text-tertiary)' }} /> : <ChevronRight className="w-4 h-4 shrink-0" style={{ color: 'var(--text-tertiary)' }} />}

                    {/* Enabled indicator */}
                    <span className="agent-dot" style={{
                      background: wf.enabled ? 'var(--accent-success)' : 'var(--text-tertiary)',
                      width: '8px', height: '8px', opacity: wf.enabled ? 1 : 0.3,
                    }} />

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--text-primary)' }} className="truncate">{wf.name}</span>
                        <span style={{
                          fontSize: '0.625rem', padding: '0.125rem 0.5rem',
                          borderRadius: 'var(--radius-xl)',
                          background: 'var(--bg-tertiary)', color: 'var(--text-tertiary)',
                        }}>{formatTrigger(wf)}</span>
                      </div>
                      {wf.description && (
                        <p style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', marginTop: '0.125rem' }} className="truncate">{wf.description}</p>
                      )}
                    </div>

                    {/* Stats */}
                    <div className="flex items-center gap-4 shrink-0 mono-text" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)' }}>
                      {wf.lastRun && (
                        <span title="Last run">
                          Last: {new Date(wf.lastRun).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                      {wf.nextRun && wf.enabled && (
                        <span title="Next run" style={{ color: 'var(--accent-primary)' }}>
                          Next: {new Date(wf.nextRun).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                      <span>{wf.runCount} runs</span>
                    </div>

                    {/* Action buttons */}
                    <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button onClick={() => handleTrigger(wf.id)} disabled={triggering === wf.id} style={ICON_BTN} title="Run now">
                        {triggering === wf.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                      </button>
                      <button onClick={() => handleToggleEnabled(wf.id, wf.enabled)} style={ICON_BTN} title={wf.enabled ? 'Disable' : 'Enable'}>
                        {wf.enabled ? <Pause className="w-3.5 h-3.5" style={{ color: 'var(--accent-warning)' }} /> : <Play className="w-3.5 h-3.5" style={{ color: 'var(--accent-success)' }} />}
                      </button>
                      <button onClick={() => handleDelete(wf.id)} style={{ ...ICON_BTN, color: 'var(--accent-error)' }} title="Delete">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Expanded detail */}
                  <AnimatePresence>
                    {isExpanded && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <div style={{ padding: '0.75rem 1rem 1rem', borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                          {/* Trigger details */}
                          <div>
                            <SectionLabel>Trigger</SectionLabel>
                            <div className="prism-panel" style={{ fontSize: '0.75rem', padding: '0.5rem 0.75rem' }}>
                              <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{wf.trigger.type}</span>
                              {wf.trigger.cron && <span className="mono-text" style={{ marginLeft: '0.5rem', color: 'var(--text-tertiary)' }}>{wf.trigger.cron}</span>}
                              {wf.trigger.intervalMs && <span style={{ marginLeft: '0.5rem', color: 'var(--text-tertiary)' }}>{Math.round(wf.trigger.intervalMs / 60_000)}m</span>}
                              {wf.trigger.event && <span style={{ marginLeft: '0.5rem', color: 'var(--text-tertiary)' }}>{wf.trigger.event}</span>}
                            </div>
                          </div>

                          {/* Actions */}
                          <div>
                            <SectionLabel>Actions ({wf.actions.length})</SectionLabel>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
                              {wf.actions.map((action, i) => (
                                <div key={i} className="prism-panel flex items-center gap-2" style={{ fontSize: '0.75rem', padding: '0.5rem 0.75rem' }}>
                                  <span style={{ fontWeight: 500, color: 'var(--accent-primary)' }}>{action.type}</span>
                                  {action.templateId && <span style={{ color: 'var(--text-tertiary)' }}>template: {action.templateId}</span>}
                                  {action.recipients && action.recipients.length > 0 && (
                                    <span style={{ color: 'var(--text-tertiary)' }}>-&gt; {action.recipients.join(', ')}</span>
                                  )}
                                  <span style={{
                                    marginLeft: 'auto', fontSize: '0.5625rem',
                                    padding: '0.125rem 0.375rem', borderRadius: 'var(--radius-xl)',
                                    background: action.requiresApproval ? 'rgba(196, 148, 75, 0.1)' : 'rgba(107, 143, 113, 0.1)',
                                    color: action.requiresApproval ? 'var(--accent-warning)' : 'var(--accent-success)',
                                  }}>
                                    {action.requiresApproval ? 'approval required' : 'auto-execute'}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>

                          {/* Variable sources */}
                          {wf.actions.some((a) => a.variableSources && Object.keys(a.variableSources).length > 0) && (
                            <div>
                              <SectionLabel>Variable Sources</SectionLabel>
                              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.375rem' }}>
                                {wf.actions.flatMap((a) =>
                                  Object.entries(a.variableSources || {}).map(([key, src]) => (
                                    <div key={key} className="prism-panel" style={{ fontSize: '0.6875rem', padding: '0.375rem 0.5rem' }}>
                                      <span className="mono-text" style={{ color: 'var(--accent-primary)' }}>{`{{${key}}}`}</span>
                                      <span style={{ marginLeft: '0.375rem', color: 'var(--text-tertiary)' }}>{'<-'} {src.source}</span>
                                    </div>
                                  ))
                                )}
                              </div>
                            </div>
                          )}

                          {/* Execution history */}
                          <div>
                            <SectionLabel>Recent Executions</SectionLabel>
                            {wfExecs.length === 0 ? (
                              <p style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)', fontStyle: 'italic' }}>No executions yet</p>
                            ) : (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                                {wfExecs.slice(0, 5).map((exec, execIdx) => (
                                  <div key={exec.id} className="flex items-center gap-2 prism-panel gs-stagger-row gs-row-hover" style={{ fontSize: '0.6875rem', padding: '0.375rem 0.5rem', '--i': Math.min(execIdx, 14) } as React.CSSProperties}>
                                    <StatusIcon status={exec.status} />
                                    <span style={{ color: 'var(--text-tertiary)' }}>
                                      {new Date(exec.started).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                    </span>
                                    <span style={{ fontWeight: 500, color: statusColor(exec.status) }}>{exec.status}</span>
                                    {exec.actionResults && exec.actionResults.length > 0 && (
                                      <span style={{ color: 'var(--text-tertiary)', marginLeft: 'auto' }}>
                                        {exec.actionResults.filter((r) => r.status === 'success').length}/{exec.actionResults.length} actions
                                      </span>
                                    )}
                                    {exec.error && (
                                      <span style={{ color: 'var(--accent-error)', maxWidth: '200px' }} className="truncate" title={exec.error}>
                                        {exec.error}
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>

                          {/* Meta */}
                          <div className="flex items-center gap-4 mono-text" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)', paddingTop: '0.25rem' }}>
                            <span>ID: {wf.id}</span>
                            <span>Created: {new Date(wf.created).toLocaleDateString()}</span>
                            <span>Updated: {new Date(wf.updated).toLocaleDateString()}</span>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
              );
            })}
          </AnimatePresence>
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
