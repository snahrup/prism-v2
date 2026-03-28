/**
 * TaskBoardView -- Living Task Board for ambient task management.
 *
 * Ported from Prism v1 with Claude Cowork design system.
 * Shows tasks grouped by status, supports quick actions,
 * manual task creation, Jira sync, and AI-triggered extraction.
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { PrismTask, TaskStatus, TaskPriority, TaskSource } from '../../shared/types';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Plus, RefreshCw, Zap, ExternalLink,
  CheckCircle2, Clock, AlertTriangle, Inbox, Archive,
  ChevronRight, Loader2, ArrowUp, ArrowDown,
  Mic, Mail, Monitor, Brain, Pencil, GitBranch,
} from 'lucide-react';

interface Props {
  onBack: () => void;
}

// ── Constants ──────────────────────────────────────────────────

const STATUS_ORDER: TaskStatus[] = ['active', 'blocked', 'inbox', 'done', 'deferred'];

const STATUS_CONFIG: Record<TaskStatus, { label: string; icon: React.ReactNode; color: string }> = {
  inbox:    { label: 'Inbox',    icon: <Inbox className="w-3.5 h-3.5" />,          color: 'var(--accent-info)' },
  active:   { label: 'Active',   icon: <Zap className="w-3.5 h-3.5" />,            color: 'var(--accent-success)' },
  blocked:  { label: 'Blocked',  icon: <AlertTriangle className="w-3.5 h-3.5" />,  color: 'var(--accent-warning)' },
  done:     { label: 'Done',     icon: <CheckCircle2 className="w-3.5 h-3.5" />,   color: 'var(--text-tertiary)' },
  deferred: { label: 'Deferred', icon: <Archive className="w-3.5 h-3.5" />,        color: 'var(--text-tertiary)' },
};

const PRIORITY_CONFIG: Record<TaskPriority, { label: string; color: string; weight: number }> = {
  critical: { label: 'Critical', color: 'var(--accent-error)',    weight: 4 },
  high:     { label: 'High',     color: 'var(--accent-warning)',  weight: 3 },
  medium:   { label: 'Medium',   color: 'var(--accent-secondary)', weight: 2 },
  low:      { label: 'Low',      color: 'var(--text-tertiary)',   weight: 1 },
};

const SOURCE_ICON: Record<TaskSource, React.ReactNode> = {
  transcript: <Mic className="w-3 h-3" />,
  email:      <Mail className="w-3 h-3" />,
  jira:       <GitBranch className="w-3 h-3" />,
  screen:     <Monitor className="w-3 h-3" />,
  cortex:     <Brain className="w-3 h-3" />,
  manual:     <Pencil className="w-3 h-3" />,
};

type FilterTab = 'all' | 'active' | 'inbox' | 'blocked' | 'done';

function timeAgo(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

// ── Component ──────────────────────────────────────────────────

export default function TaskBoardView({ onBack }: Props) {
  const [tasks, setTasks] = useState<PrismTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<FilterTab>('all');
  const [extracting, setExtracting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [showCreate, setShowCreate] = useState(false);

  // Create form state
  const [newTitle, setNewTitle] = useState('');
  const [newDetail, setNewDetail] = useState('');
  const [newPriority, setNewPriority] = useState<TaskPriority>('medium');

  const taskApi = (window as any).prism.tasks;

  // ── Data fetching ─────────────────────────────────────────

  const refresh = useCallback(async () => {
    if (!taskApi?.getAll) { setLoading(false); return; }
    try {
      const allTasks = await taskApi.getAll();
      setTasks(allTasks);
    } catch (err: any) {
      console.error('[TaskBoard] Refresh failed:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  // Real-time updates + polling fallback
  const lastPollRef = useRef<string>('');
  useEffect(() => {
    if (!taskApi) return;
    const disposers: (() => void)[] = [];
    if (taskApi.onNew) disposers.push(taskApi.onNew((task: PrismTask) => {
      setTasks((prev) => { const filtered = prev.filter((t) => t.id !== task.id); return [task, ...filtered]; });
    }));
    if (taskApi.onUpdated) disposers.push(taskApi.onUpdated((task: PrismTask) => {
      setTasks((prev) => prev.map((t) => t.id === task.id ? task : t));
    }));
    if (taskApi.onRemoved) disposers.push(taskApi.onRemoved((taskId: string) => {
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
    }));

    const pollInterval = setInterval(async () => {
      if (!taskApi.getAll) return;
      try {
        const allTasks = await taskApi.getAll();
        const fingerprint = JSON.stringify(allTasks.map((t: PrismTask) => `${t.id}:${t.status}:${t.priority}:${t.updated}`));
        if (fingerprint !== lastPollRef.current) { lastPollRef.current = fingerprint; setTasks(allTasks); }
      } catch {}
    }, 10_000);

    return () => { disposers.forEach((d) => d()); clearInterval(pollInterval); };
  }, []);

  // ── Actions ───────────────────────────────────────────────

  const updateTask = useCallback(async (id: string, patch: Partial<Pick<PrismTask, 'status' | 'priority'>>) => {
    if (!taskApi?.update) return;
    const updated = await taskApi.update(id, patch);
    if (updated) setTasks((prev) => prev.map((t) => t.id === id ? updated : t));
  }, []);

  const dismissTask = useCallback(async (id: string) => {
    if (!taskApi?.dismiss) return;
    await taskApi.dismiss(id);
    setTasks((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToJira = useCallback(async (id: string) => {
    if (!taskApi?.pushToJira) return;
    const updated = await taskApi.pushToJira(id);
    if (updated) setTasks((prev) => prev.map((t) => t.id === id ? updated : t));
  }, []);

  const triggerExtraction = useCallback(async () => {
    if (!taskApi?.triggerExtraction) return;
    setExtracting(true);
    try { await taskApi.triggerExtraction(); await refresh(); } finally { setExtracting(false); }
  }, [refresh]);

  const syncJira = useCallback(async () => {
    if (!taskApi?.syncJira) return;
    setSyncing(true);
    try { await taskApi.syncJira(); await refresh(); } finally { setSyncing(false); }
  }, [refresh]);

  const createTask = useCallback(async () => {
    if (!newTitle.trim() || !taskApi?.createManual) return;
    await taskApi.createManual({ title: newTitle.trim(), detail: newDetail.trim(), priority: newPriority });
    setNewTitle(''); setNewDetail(''); setNewPriority('medium'); setShowCreate(false);
    await refresh();
  }, [newTitle, newDetail, newPriority, refresh]);

  // ── Filtered + grouped tasks ──────────────────────────────

  const filteredTasks = useMemo(() => {
    if (filter === 'all') return tasks;
    if (filter === 'done') return tasks.filter((t) => t.status === 'done' || t.status === 'deferred');
    return tasks.filter((t) => t.status === filter);
  }, [tasks, filter]);

  const grouped = useMemo(() => {
    const groups: Record<TaskStatus, PrismTask[]> = { active: [], blocked: [], inbox: [], done: [], deferred: [] };
    for (const task of filteredTasks) groups[task.status].push(task);
    return groups;
  }, [filteredTasks]);

  const counts = useMemo(() => ({
    active: tasks.filter((t) => t.status === 'active').length,
    blocked: tasks.filter((t) => t.status === 'blocked').length,
    inbox: tasks.filter((t) => t.status === 'inbox').length,
    done: tasks.filter((t) => t.status === 'done' || t.status === 'deferred').length,
  }), [tasks]);

  // ── Render ────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="prism-grid-bg flex items-center justify-center h-full gap-3" style={{ color: 'var(--text-secondary)' }}>
        <Loader2 className="w-5 h-5 animate-spin" />
        <span style={{ fontSize: '0.8125rem' }}>Loading tasks...</span>
      </div>
    );
  }

  return (
    <div className="prism-grid-bg flex flex-col gap-4 h-full gs-page-enter" style={{ padding: '1.5rem' }}>
      {/* Header stats */}
      <div className="flex items-center gap-4 flex-wrap">
        <div className="flex items-center gap-5" style={{ fontSize: '0.8125rem' }}>
          <span className="flex items-center gap-1.5" style={{ color: 'var(--accent-success)' }}>
            <Zap className="w-3.5 h-3.5" /> {counts.active} active
          </span>
          <span className="flex items-center gap-1.5" style={{ color: 'var(--accent-warning)' }}>
            <AlertTriangle className="w-3.5 h-3.5" /> {counts.blocked} blocked
          </span>
          <span className="flex items-center gap-1.5" style={{ color: 'var(--accent-info)' }}>
            <Inbox className="w-3.5 h-3.5" /> {counts.inbox} inbox
          </span>
          <span style={{ color: 'var(--text-tertiary)' }}>{tasks.length} total</span>
        </div>

        <div className="ml-auto flex items-center gap-3">
          <button onClick={triggerExtraction} disabled={extracting} style={btnOutlineStyle()}>
            {extracting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Brain className="w-3.5 h-3.5" />}
            <span>Extract</span>
          </button>
          <button onClick={syncJira} disabled={syncing} style={btnOutlineStyle()}>
            {syncing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            <span>Jira Sync</span>
          </button>
          <button onClick={() => setShowCreate(true)} style={btnPrimaryStyle()}>
            <Plus className="w-3.5 h-3.5" /> <span>New Task</span>
          </button>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex items-center gap-1">
        {([
          { key: 'all', label: `All (${tasks.length})` },
          { key: 'active', label: `Active (${counts.active})` },
          { key: 'inbox', label: `Inbox (${counts.inbox})` },
          { key: 'blocked', label: `Blocked (${counts.blocked})` },
          { key: 'done', label: `Done (${counts.done})` },
        ] as { key: FilterTab; label: string }[]).map(({ key, label }) => (
          <button
            key={key}
            onClick={() => setFilter(key)}
            style={{
              padding: '0.375rem 0.75rem',
              borderRadius: 'var(--radius-md)',
              fontSize: '0.75rem',
              fontWeight: 500,
              background: filter === key ? 'var(--accent-primary)' : 'var(--bg-tertiary)',
              color: filter === key ? 'var(--text-inverse)' : 'var(--text-secondary)',
              border: 'none',
              cursor: 'pointer',
              transition: 'all var(--duration-fast) var(--ease-default)',
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Task list */}
      <div className="flex-1 min-h-0 overflow-y-auto" style={{ paddingRight: '0.5rem' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', paddingBottom: '1rem' }}>
          {STATUS_ORDER.filter((status) => {
            if (filter !== 'all') return true;
            return grouped[status].length > 0;
          }).map((status) => {
            const group = grouped[status];
            if (group.length === 0) return null;
            const cfg = STATUS_CONFIG[status];

            return (
              <div key={status}>
                {filter === 'all' && (
                  <div className="flex items-center gap-2" style={{ marginBottom: '0.5rem', fontSize: '0.8125rem', fontWeight: 500, color: cfg.color }}>
                    {cfg.icon}
                    <span>{cfg.label}</span>
                    <span className="mono-text" style={{
                      fontSize: '0.6875rem', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-sm)',
                      padding: '0rem 0.375rem', color: 'var(--text-tertiary)',
                    }}>{group.length}</span>
                  </div>
                )}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  <AnimatePresence mode="popLayout">
                    {group.map((task, idx) => (
                      <TaskCard
                        key={task.id}
                        task={task}
                        index={idx}
                        onUpdate={updateTask}
                        onDismiss={dismissTask}
                        onPushToJira={pushToJira}
                      />
                    ))}
                  </AnimatePresence>
                </div>
              </div>
            );
          })}

          {filteredTasks.length === 0 && (
            <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
              <Inbox className="w-10 h-10 gs-float" style={{ color: 'var(--text-tertiary)', opacity: 0.2 }} />
              <p style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
                {filter === 'all'
                  ? 'No tasks yet. Prism will extract them from your conversations, emails, and screen activity.'
                  : `No ${filter} tasks.`}
              </p>
              <button onClick={() => setShowCreate(true)} style={btnOutlineStyle()}>
                <Plus className="w-3.5 h-3.5" /> <span>Create one manually</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Create task overlay */}
      {showCreate && (
        <div className="gs-modal-backdrop" style={{
          position: 'fixed', inset: 0, zIndex: 100,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }} onClick={() => setShowCreate(false)}>
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="prism-card gs-modal-enter"
            style={{ maxWidth: '420px', width: '100%', padding: '2rem' }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ fontSize: '0.9375rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '1rem' }}>Create Task</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <input
                placeholder="Task title..."
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && createTask()}
                autoFocus
                style={inputStyle()}
              />
              <textarea
                placeholder="Details (optional)..."
                value={newDetail}
                onChange={(e) => setNewDetail(e.target.value)}
                rows={3}
                style={{ ...inputStyle(), minHeight: '60px', resize: 'vertical' }}
              />
              <div className="flex items-center gap-3">
                <span style={{ fontSize: '0.8125rem', color: 'var(--text-tertiary)' }}>Priority:</span>
                <select
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
                  style={{
                    padding: '0.375rem 0.75rem',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-default)',
                    background: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.8125rem',
                    fontFamily: 'var(--font-ui)',
                  }}
                >
                  <option value="critical">Critical</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </select>
              </div>
              <div className="flex justify-end gap-2" style={{ paddingTop: '0.5rem' }}>
                <button onClick={() => setShowCreate(false)} style={{ ...btnOutlineStyle(), padding: '0.5rem 1rem' }}>Cancel</button>
                <button onClick={createTask} disabled={!newTitle.trim()} style={{ ...btnPrimaryStyle(), padding: '0.5rem 1rem', opacity: newTitle.trim() ? 1 : 0.5 }}>Create</button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}

// ── Task Card ──────────────────────────────────────────────────

function TaskCard({
  task, index = 0, onUpdate, onDismiss, onPushToJira,
}: {
  task: PrismTask;
  index?: number;
  onUpdate: (id: string, patch: Partial<Pick<PrismTask, 'status' | 'priority'>>) => void;
  onDismiss: (id: string) => void;
  onPushToJira: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const priCfg = PRIORITY_CONFIG[task.priority];
  const isDone = task.status === 'done' || task.status === 'deferred';

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -20 }}
      transition={{ duration: 0.2 }}
    >
      <div className="prism-card group gs-stagger-row gs-row-hover" style={{ '--i': Math.min(index, 14), padding: '0.75rem', opacity: isDone ? 0.6 : 1 } as React.CSSProperties}>
        {/* Top row */}
        <div className="flex items-start gap-2">
          {/* Priority indicator */}
          <div style={{ marginTop: '0.125rem', color: priCfg.weight >= 3 ? priCfg.color : 'var(--text-tertiary)' }}>
            {priCfg.weight >= 3 ? <ArrowUp className="w-3.5 h-3.5" /> : <ArrowDown className="w-3.5 h-3.5" />}
          </div>

          {/* Title + detail */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span style={{
                fontSize: '0.8125rem', fontWeight: 500, lineHeight: '1.3',
                textDecoration: isDone ? 'line-through' : 'none',
                color: 'var(--text-primary)',
              }}>
                {task.title}
              </span>
              {task.jiraKey && (
                <span className="mono-text" style={{
                  fontSize: '0.625rem', padding: '0rem 0.375rem',
                  border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)',
                  color: 'var(--accent-primary)',
                }}>
                  {task.jiraKey}
                </span>
              )}
            </div>
            {task.detail && (
              <p style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', marginTop: '0.125rem' }} className="line-clamp-2">
                {task.detail}
              </p>
            )}
          </div>

          {/* Source + time + expand */}
          <div className="flex items-center gap-2 shrink-0">
            <span style={{ color: 'var(--text-tertiary)' }} title={task.source}>
              {SOURCE_ICON[task.source]}
            </span>
            <span className="mono-text" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)', whiteSpace: 'nowrap' }}>
              {timeAgo(task.updated)}
            </span>
            <button onClick={() => setExpanded(!expanded)} style={{ padding: '0.125rem', color: 'var(--text-tertiary)', background: 'none', border: 'none', cursor: 'pointer' }}>
              <ChevronRight className={`w-3.5 h-3.5 transition-transform ${expanded ? 'rotate-90' : ''}`} />
            </button>
          </div>
        </div>

        {/* Tags */}
        {task.tags.length > 0 && (
          <div className="flex items-center gap-1 flex-wrap" style={{ marginTop: '0.375rem', marginLeft: '1.375rem' }}>
            {task.tags.map((tag) => (
              <span key={tag} style={{
                fontSize: '0.5625rem', padding: '0rem 0.375rem',
                background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-sm)',
                color: 'var(--text-tertiary)',
              }}>{tag}</span>
            ))}
          </div>
        )}

        {/* Expanded: quick actions */}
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
                <div className="flex items-center gap-2 flex-wrap">
                  {/* Status transitions */}
                  {task.status === 'inbox' && (
                    <>
                      <button onClick={() => onUpdate(task.id, { status: 'active' })} style={actionBtnStyle('var(--accent-success)')}>
                        <Zap className="w-3 h-3" /> Activate
                      </button>
                      <button onClick={() => onUpdate(task.id, { status: 'deferred' })} style={actionBtnStyle()}>
                        <Archive className="w-3 h-3" /> Defer
                      </button>
                    </>
                  )}
                  {task.status === 'active' && (
                    <>
                      <button onClick={() => onUpdate(task.id, { status: 'done' })} style={actionBtnStyle('var(--accent-success)')}>
                        <CheckCircle2 className="w-3 h-3" /> Done
                      </button>
                      <button onClick={() => onUpdate(task.id, { status: 'blocked' })} style={actionBtnStyle('var(--accent-warning)')}>
                        <AlertTriangle className="w-3 h-3" /> Block
                      </button>
                    </>
                  )}
                  {task.status === 'blocked' && (
                    <button onClick={() => onUpdate(task.id, { status: 'active' })} style={actionBtnStyle('var(--accent-success)')}>
                      <Zap className="w-3 h-3" /> Unblock
                    </button>
                  )}
                  {isDone && (
                    <button onClick={() => onUpdate(task.id, { status: 'active' })} style={actionBtnStyle('var(--accent-success)')}>
                      <Zap className="w-3 h-3" /> Reopen
                    </button>
                  )}

                  {/* Priority selector */}
                  <select
                    value={task.priority}
                    onChange={(e) => onUpdate(task.id, { priority: e.target.value as TaskPriority })}
                    style={{
                      padding: '0.25rem 0.5rem', fontSize: '0.75rem',
                      borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-default)',
                      background: 'var(--bg-primary)', color: 'var(--text-primary)',
                      fontFamily: 'var(--font-ui)',
                    }}
                  >
                    <option value="critical">Critical</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                    <option value="low">Low</option>
                  </select>

                  {/* Jira push */}
                  {!task.jiraKey && (
                    <button onClick={() => onPushToJira(task.id)} style={actionBtnStyle()}>
                      <ExternalLink className="w-3 h-3" /> Push to Jira
                    </button>
                  )}

                  {/* Dismiss */}
                  <button onClick={() => onDismiss(task.id)} style={{ ...actionBtnStyle('var(--accent-error)'), marginLeft: 'auto' }}>
                    Dismiss
                  </button>
                </div>

                {/* Confidence + history */}
                <div className="flex items-center gap-3" style={{ marginTop: '0.5rem', fontSize: '0.625rem', color: 'var(--text-tertiary)' }}>
                  <span>{Math.round(task.confidence * 100)}% conf</span>
                  <span>{task.history.length} events</span>
                  {task.surfacedCount > 0 && <span>surfaced {task.surfacedCount}x</span>}
                </div>

                {/* History trail (last 3) */}
                {task.history.length > 0 && (
                  <div style={{ marginTop: '0.375rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    {task.history.slice(-3).map((evt, i) => (
                      <div key={i} className="flex items-center gap-2" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)' }}>
                        <Clock className="w-2.5 h-2.5 shrink-0" />
                        <span>{new Date(evt.timestamp).toLocaleString()}</span>
                        <span style={{
                          fontSize: '0.5rem', padding: '0rem 0.25rem',
                          background: evt.actor === 'ai' ? 'var(--agent-memory)' : 'var(--bg-tertiary)',
                          borderRadius: 'var(--radius-sm)', color: evt.actor === 'ai' ? 'var(--text-inverse)' : 'var(--text-tertiary)',
                        }}>{evt.actor}</span>
                        <span className="truncate">{evt.detail}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

// ── Style helpers ────────────────────────────────────────────

function inputStyle(): React.CSSProperties {
  return {
    width: '100%',
    padding: '0.5rem 0.75rem',
    fontSize: '0.8125rem',
    borderRadius: 'var(--radius-md)',
    border: '1px solid var(--border-default)',
    background: 'var(--bg-primary)',
    color: 'var(--text-primary)',
    fontFamily: 'var(--font-ui)',
  };
}

function btnOutlineStyle(): React.CSSProperties {
  return {
    display: 'flex', alignItems: 'center', gap: '0.375rem',
    padding: '0.375rem 0.75rem', fontSize: '0.75rem',
    borderRadius: 'var(--radius-md)',
    border: '1px solid var(--border-default)',
    background: 'var(--bg-elevated)', color: 'var(--text-secondary)',
    cursor: 'pointer', fontFamily: 'var(--font-ui)',
  };
}

function btnPrimaryStyle(): React.CSSProperties {
  return {
    display: 'flex', alignItems: 'center', gap: '0.375rem',
    padding: '0.375rem 0.75rem', fontSize: '0.75rem',
    borderRadius: 'var(--radius-md)', border: 'none',
    background: 'var(--accent-primary)', color: 'var(--text-inverse)',
    cursor: 'pointer', fontFamily: 'var(--font-ui)',
  };
}

function actionBtnStyle(color?: string): React.CSSProperties {
  return {
    display: 'flex', alignItems: 'center', gap: '0.25rem',
    padding: '0.25rem 0.5rem', fontSize: '0.75rem',
    borderRadius: 'var(--radius-sm)',
    border: '1px solid var(--border-subtle)',
    background: 'var(--bg-elevated)',
    color: color || 'var(--text-secondary)',
    cursor: 'pointer', fontFamily: 'var(--font-ui)',
  };
}
