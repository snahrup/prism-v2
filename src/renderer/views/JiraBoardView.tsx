/**
 * JiraBoardView -- Drag-and-drop Jira Kanban board with dynamic columns.
 *
 * Ported from Prism v1 with Claude Cowork design system applied.
 * Uses the Prism HTTP API (localhost:3788) since the preload doesn't expose
 * a `jira` namespace. All Jira calls go through a local helper object that
 * hits the core API routes.
 *
 * Features:
 * - Auto-fetches all projects visible to the authenticated user
 * - Dynamic swimlane columns from actual project workflow statuses
 * - Parent task view with drill-down into subtasks
 * - Drag issues between columns to trigger Jira transitions
 * - Live animated card movement when agent transitions tickets
 * - Issue detail dialog with transitions, comments, metadata
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { JiraIssue, JiraProject, JiraProjectStatus } from '../../shared/types';
import { motion, AnimatePresence } from 'framer-motion';
import {
  RefreshCw, Loader2, ExternalLink, AlertCircle, Settings,
  ArrowRight,
  User, Calendar, Tag, MessageSquare,
  ChevronLeft, Layers, Paperclip,
} from 'lucide-react';

// ── Jira API helper ─────────────────────────────────────────
// The preload does NOT expose a `jira` namespace. The view previously called
// `(window as any).prism.jira.*` which silently returned undefined for every
// method. This helper routes calls through the Prism HTTP API at :3788, or
// falls back to the preload's settings namespace where needed.
//
// Backend routes are now live at /api/jira/*. All responses use the
// standard Prism API envelope: { ok: true, data: T } — unwrap via .data.

const PRISM_API = 'http://localhost:3788/api';

/** Unwrap Prism API envelope: { ok, data: T } → T */
function unwrap<T>(json: any): T {
  return json?.data ?? json;
}

/** Cache the bearer token for HTTP API calls. */
let _cachedToken: string | null = null;
async function getAuthHeaders(): Promise<Record<string, string>> {
  if (!_cachedToken) {
    try {
      _cachedToken = await (window as any).prism.api.getToken();
    } catch {
      // Fallback: no auth (dev mode, dashboard standalone)
    }
  }
  return _cachedToken
    ? { 'Authorization': `Bearer ${_cachedToken}`, 'Content-Type': 'application/json' }
    : { 'Content-Type': 'application/json' };
}

const jiraApi = {
  async getProjects(): Promise<JiraProject[]> {
    const headers = await getAuthHeaders();
    const res = await fetch(`${PRISM_API}/jira/projects`, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const data = unwrap<{ projects?: JiraProject[] }>(json);
    return data.projects ?? (Array.isArray(data) ? data : []);
  },
  async getProjectStatuses(projectKey: string): Promise<JiraProjectStatus[]> {
    const headers = await getAuthHeaders();
    const res = await fetch(`${PRISM_API}/jira/projects/${projectKey}/statuses`, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const data = unwrap<{ statuses?: JiraProjectStatus[] }>(json);
    return data.statuses ?? (Array.isArray(data) ? data : []);
  },
  async search(jql: string, maxResults = 100): Promise<JiraIssue[]> {
    const headers = await getAuthHeaders();
    const res = await fetch(`${PRISM_API}/jira/search?jql=${encodeURIComponent(jql)}&maxResults=${maxResults}`, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const data = unwrap<{ issues?: JiraIssue[] }>(json);
    return data.issues ?? (Array.isArray(data) ? data : []);
  },
  async getSubtasks(parentKey: string): Promise<JiraIssue[]> {
    const headers = await getAuthHeaders();
    const res = await fetch(`${PRISM_API}/jira/issues/${parentKey}/subtasks`, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const data = unwrap<{ subtasks?: JiraIssue[] }>(json);
    return data.subtasks ?? (Array.isArray(data) ? data : []);
  },
  async getTransitions(issueKey: string): Promise<Array<{ id: string; name: string; to: { name: string } }>> {
    const headers = await getAuthHeaders();
    const res = await fetch(`${PRISM_API}/jira/issues/${issueKey}/transitions`, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const data = unwrap<{ transitions?: any[] }>(json);
    return data.transitions ?? (Array.isArray(data) ? data : []);
  },
  async transition(issueKey: string, transitionName: string): Promise<void> {
    const headers = await getAuthHeaders();
    const res = await fetch(`${PRISM_API}/jira/issues/${issueKey}/transitions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ transitionName }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  },
  async addComment(issueKey: string, body: string): Promise<void> {
    const headers = await getAuthHeaders();
    const res = await fetch(`${PRISM_API}/jira/issues/${issueKey}/comments`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ body }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  },
  async fetchThumbnail(url: string): Promise<string> {
    // Thumbnail proxy not yet implemented — return empty
    return '';
  },
};

// ── Thumbnail cache -- avoids re-fetching on every render (bounded to 200 entries) ──
const MAX_THUMBNAIL_CACHE = 200;
const thumbnailCache = new Map<string, string>();

function cacheThumbnail(url: string, dataUrl: string) {
  if (thumbnailCache.size >= MAX_THUMBNAIL_CACHE) {
    // Evict oldest entry (first key in Map iteration order)
    const firstKey = thumbnailCache.keys().next().value;
    if (firstKey !== undefined) thumbnailCache.delete(firstKey);
  }
  thumbnailCache.set(url, dataUrl);
}

/** Loads a Jira attachment thumbnail via the Prism API proxy. */
function JiraThumbnail({ url, filename, cover }: { url: string; filename: string; cover?: boolean }) {
  const [src, setSrc] = useState<string | null>(thumbnailCache.get(url) || null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (src || failed) return;
    let cancelled = false;
    jiraApi.fetchThumbnail(url)
      .then((dataUrl: string) => {
        if (cancelled) return;
        cacheThumbnail(url, dataUrl);
        setSrc(dataUrl);
      })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [url, src, failed]);

  if (cover) {
    if (failed || !src) return null;
    return (
      <img src={src} alt={filename} title={filename}
        className="w-full max-h-[140px] object-cover" />
    );
  }

  if (failed) return (
    <div className="w-8 h-8 rounded flex items-center justify-center" style={{ background: 'var(--bg-tertiary)' }} title={filename}>
      <Paperclip className="w-3 h-3" style={{ color: 'var(--text-tertiary)' }} />
    </div>
  );
  if (!src) return <div className="w-8 h-8 rounded animate-pulse" style={{ background: 'var(--bg-tertiary)' }} />;
  return (
    <img src={src} alt={filename} title={filename}
      className="w-8 h-8 rounded object-cover" style={{ border: '1px solid var(--border-subtle)' }} />
  );
}

interface Props {
  /** Navigate back to the main/home view (called from top-level back button). */
  onBack: () => void;
}

// ── Dynamic column color mapping by Jira status category ────

interface DynamicColumn {
  statusName: string;
  statusId: string;
  categoryKey: string;
  categoryName: string;
}

const CATEGORY_COLORS: Record<string, { dot: string; bg: string; border: string; dropBg: string }> = {
  'new':           { dot: 'var(--text-tertiary)',    bg: 'rgba(156, 149, 142, 0.08)', border: 'rgba(156, 149, 142, 0.15)', dropBg: 'rgba(156, 149, 142, 0.04)' },
  'indeterminate': { dot: 'var(--accent-info)',      bg: 'rgba(123, 143, 161, 0.08)', border: 'rgba(123, 143, 161, 0.15)', dropBg: 'rgba(123, 143, 161, 0.04)' },
  'done':          { dot: 'var(--accent-success)',   bg: 'rgba(107, 143, 113, 0.08)', border: 'rgba(107, 143, 113, 0.15)', dropBg: 'rgba(107, 143, 113, 0.04)' },
  'undefined':     { dot: 'var(--accent-warning)',   bg: 'rgba(196, 148, 75, 0.08)',  border: 'rgba(196, 148, 75, 0.15)',  dropBg: 'rgba(196, 148, 75, 0.04)' },
};

function getColumnColors(categoryKey: string) {
  return CATEGORY_COLORS[categoryKey] || CATEGORY_COLORS['undefined'];
}

// ── Category sort order (To Do -> In Progress -> Done) ────
const CATEGORY_ORDER: Record<string, number> = { 'new': 0, 'indeterminate': 1, 'done': 2, 'undefined': 3 };

function priorityColor(name: string): string {
  const lower = name.toLowerCase();
  if (lower === 'highest' || lower === 'critical') return 'var(--accent-error)';
  if (lower === 'high') return 'var(--accent-warning)';
  if (lower === 'medium') return 'var(--accent-secondary)';
  return 'var(--text-tertiary)';
}

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  if (diff < 60_000) return 'just now';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`;
  return `${Math.floor(diff / 86_400_000)}d`;
}

// ── Main Component ──────────────────────────────────────────

export default function JiraBoardView({ onBack }: Props) {
  // Project state
  const [projects, setProjects] = useState<JiraProject[]>([]);
  const [selectedProject, setSelectedProject] = useState<string>('');
  const [projectsLoading, setProjectsLoading] = useState(true);

  // Dynamic columns from project statuses
  const [statusColumns, setStatusColumns] = useState<DynamicColumn[]>([]);

  // Issues
  const [issues, setIssues] = useState<JiraIssue[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // UI state
  const [detailIssue, setDetailIssue] = useState<JiraIssue | null>(null);
  const [hideDone, setHideDone] = useState(false);
  const [transitioning, setTransitioning] = useState<Set<string>>(new Set());
  const [recentlyMoved, setRecentlyMoved] = useState<Set<string>>(new Set());
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Parent/subtask drill-down
  const [parentIssue, setParentIssue] = useState<JiraIssue | null>(null);
  const [subtasks, setSubtasks] = useState<JiraIssue[]>([]);
  const [subtasksLoading, setSubtasksLoading] = useState(false);

  // Track mounted state to prevent state updates after unmount
  const mountedRef = useRef(true);
  useEffect(() => {
    return () => { mountedRef.current = false; };
  }, []);

  // ── Load projects from API ────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    setProjectsLoading(true);
    jiraApi.getProjects()
      .then((p: JiraProject[]) => {
        if (cancelled) return;
        setProjects(p);
        window.prism.settings.get().then((s) => {
          if (cancelled) return;
          const defaultKey = s?.jiraDefaultProject as string | undefined;
          if (defaultKey && p.some((proj) => proj.key === defaultKey)) {
            setSelectedProject(defaultKey);
          } else if (p.length > 0) {
            setSelectedProject(p[0].key);
          }
        }).catch(() => {
          // Settings unavailable -- just pick first project
          if (!cancelled && p.length > 0) setSelectedProject(p[0].key);
        });
      })
      .catch((err: any) => {
        if (!cancelled) setError(err.message || 'Failed to load Jira projects');
      })
      .finally(() => { if (!cancelled) setProjectsLoading(false); });
    return () => { cancelled = true; };
  }, []);

  // ── Load project statuses when project changes ────────────
  useEffect(() => {
    if (!selectedProject) return;
    let cancelled = false;
    setStatusColumns([]);
    jiraApi.getProjectStatuses(selectedProject)
      .then((statuses: JiraProjectStatus[]) => {
        if (cancelled) return;
        const sorted = [...statuses].sort((a, b) => {
          const catDiff = (CATEGORY_ORDER[a.categoryKey] ?? 3) - (CATEGORY_ORDER[b.categoryKey] ?? 3);
          if (catDiff !== 0) return catDiff;
          return a.name.localeCompare(b.name);
        });
        setStatusColumns(sorted.map((s) => ({
          statusName: s.name,
          statusId: s.id,
          categoryKey: s.categoryKey,
          categoryName: s.categoryName,
        })));
      })
      .catch(() => { if (!cancelled) setStatusColumns([]); });
    return () => { cancelled = true; };
  }, [selectedProject]);

  // ── Fetch issues ──────────────────────────────────────────
  const fetchIssues = useCallback(async (project: string, isRefresh = false) => {
    if (!project) return;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const jql = `project = ${project} AND issuetype not in subtaskIssueTypes() ORDER BY updated DESC`;
      const results = await jiraApi.search(jql, 100);
      if (mountedRef.current) setIssues(results);
    } catch (err: any) {
      if (mountedRef.current) {
        setError(err.message || 'Failed to fetch issues');
        // Only clear issues on initial load failure, not on refresh failure
        if (!isRefresh) setIssues([]);
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    if (selectedProject) {
      setParentIssue(null);
      setSubtasks([]);
      fetchIssues(selectedProject);
    }
  }, [selectedProject, fetchIssues]);

  // Auto-refresh every 30s (pauses when tab is hidden to save API calls)
  useEffect(() => {
    if (!selectedProject) return;
    pollRef.current = setInterval(() => {
      if (!mountedRef.current || document.hidden) return;
      if (parentIssue) {
        jiraApi.getSubtasks(parentIssue.key)
          .then((subs) => { if (mountedRef.current) setSubtasks(subs); })
          .catch(() => {});
      } else {
        fetchIssues(selectedProject, true);
      }
    }, 30_000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [selectedProject, fetchIssues, parentIssue]);

  // ── Subtask drill-down ────────────────────────────────────
  const drillIntoSubtasks = useCallback(async (issue: JiraIssue) => {
    setSubtasksLoading(true);
    setParentIssue(issue);
    try {
      const subs = await jiraApi.getSubtasks(issue.key);
      if (mountedRef.current) setSubtasks(subs);
    } catch {
      if (mountedRef.current) setSubtasks([]);
    } finally {
      if (mountedRef.current) setSubtasksLoading(false);
    }
  }, []);

  const backToParentView = useCallback(() => {
    setParentIssue(null);
    setSubtasks([]);
  }, []);

  // ── Which issues to display ───────────────────────────────
  const displayIssues = parentIssue ? subtasks : issues;

  // ── Group issues into dynamic columns ─────────────────────
  const columns = useMemo(() => {
    const grouped: Record<string, JiraIssue[]> = {};
    for (const col of statusColumns) grouped[col.statusName] = [];
    for (const issue of displayIssues) {
      const statusName = issue.status.name;
      if (grouped[statusName]) {
        grouped[statusName].push(issue);
      } else {
        const matchCol = statusColumns.find((c) =>
          c.statusName.toLowerCase() === statusName.toLowerCase()
        );
        if (matchCol) {
          if (!grouped[matchCol.statusName]) grouped[matchCol.statusName] = [];
          grouped[matchCol.statusName].push(issue);
        } else if (statusColumns.length > 0) {
          const first = statusColumns[0].statusName;
          if (!grouped[first]) grouped[first] = [];
          grouped[first].push(issue);
        }
      }
    }
    return grouped;
  }, [displayIssues, statusColumns]);

  const totalVisible = useMemo(() => {
    if (hideDone) {
      const doneStatuses = statusColumns.filter((c) => c.categoryKey === 'done').map((c) => c.statusName);
      return displayIssues.filter((i) => !doneStatuses.includes(i.status.name)).length;
    }
    return displayIssues.length;
  }, [displayIssues, statusColumns, hideDone]);

  const doneCount = useMemo(() => {
    const doneStatuses = statusColumns.filter((c) => c.categoryKey === 'done').map((c) => c.statusName);
    return displayIssues.filter((i) => doneStatuses.includes(i.status.name)).length;
  }, [displayIssues, statusColumns]);

  // Track active timeouts so we can clean them up on unmount
  const moveTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  useEffect(() => {
    return () => { moveTimersRef.current.forEach(clearTimeout); };
  }, []);

  // ── Drag & drop via native (simplified -- no @dnd-kit dependency in v2) ──
  const handleCardDrop = useCallback(async (issueKey: string, targetStatusName: string) => {
    const issue = displayIssues.find((i) => i.key === issueKey);
    if (!issue || issue.status.name === targetStatusName) return;

    setTransitioning((prev) => new Set(prev).add(issueKey));
    try {
      const transitions = await jiraApi.getTransitions(issueKey);
      const match = transitions.find((t) =>
        t.to.name.toLowerCase() === targetStatusName.toLowerCase() ||
        t.name.toLowerCase() === targetStatusName.toLowerCase()
      );
      if (match) {
        await jiraApi.transition(issueKey, match.name);
        if (!mountedRef.current) return;
        setRecentlyMoved((prev) => new Set(prev).add(issueKey));
        const timer = setTimeout(() => {
          moveTimersRef.current.delete(timer);
          if (!mountedRef.current) return;
          setRecentlyMoved((prev) => { const next = new Set(prev); next.delete(issueKey); return next; });
        }, 2000);
        moveTimersRef.current.add(timer);
        if (parentIssue) {
          const subs = await jiraApi.getSubtasks(parentIssue.key);
          if (mountedRef.current) setSubtasks(subs);
        } else {
          await fetchIssues(selectedProject, true);
        }
      }
    } catch (err: any) {
      console.error('[JiraBoard] Transition failed:', err);
    } finally {
      if (mountedRef.current) {
        setTransitioning((prev) => { const next = new Set(prev); next.delete(issueKey); return next; });
      }
    }
  }, [displayIssues, selectedProject, fetchIssues, parentIssue]);

  // ── Visible columns (filter out done if hidden) ───────────
  const visibleColumns = useMemo(() => {
    if (hideDone) return statusColumns.filter((c) => c.categoryKey !== 'done');
    return statusColumns;
  }, [statusColumns, hideDone]);

  // ── Render ────────────────────────────────────────────────

  if (projectsLoading) {
    return (
      <div className="prism-grid-bg flex items-center justify-center gap-3 py-20" style={{ color: 'var(--text-secondary)' }}>
        <Loader2 className="w-5 h-5 animate-spin" />
        <span style={{ fontSize: '0.9375rem' }}>Loading Jira projects...</span>
      </div>
    );
  }

  if (projects.length === 0 && !projectsLoading) {
    return (
      <div className="prism-grid-bg flex flex-col items-center justify-center gap-5 py-20 text-center">
        <Settings className="w-12 h-12 gs-float" style={{ color: 'var(--text-tertiary)', opacity: 0.3 }} />
        <div>
          <p style={{ fontSize: '0.9375rem', fontWeight: 500, color: 'var(--text-primary)' }}>No Jira projects found</p>
          <p style={{ fontSize: '0.8125rem', color: 'var(--text-tertiary)', marginTop: '0.5rem' }}>
            Go to Settings and verify your Jira connection credentials
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="prism-grid-bg flex flex-col gap-4 h-full gs-page-enter" style={{ padding: '1.5rem' }}>
      {/* Header */}
      <div className="flex items-center gap-4 flex-wrap">
        {/* Back from subtask view */}
        {parentIssue && (
          <button onClick={backToParentView} className="flex items-center gap-1" style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
            <ChevronLeft className="w-4 h-4" />
            Back
          </button>
        )}

        {/* Project switcher */}
        <select
          value={selectedProject}
          onChange={(e) => setSelectedProject(e.target.value)}
          style={{
            background: 'var(--bg-tertiary)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-md)',
            padding: '0.5rem 1rem',
            fontSize: '0.8125rem',
            color: 'var(--text-primary)',
            cursor: 'pointer',
          }}
        >
          {projects.map((proj) => (
            <option key={proj.key} value={proj.key}>
              {proj.key} - {proj.name}
            </option>
          ))}
        </select>

        {/* Breadcrumb for subtask view */}
        {parentIssue && (
          <div className="flex items-center gap-2" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
            <Layers className="w-3.5 h-3.5" />
            <span className="mono-text" style={{ color: 'var(--accent-primary)' }}>{parentIssue.key}</span>
            <span className="truncate" style={{ maxWidth: '200px' }}>{parentIssue.summary}</span>
            <span style={{ background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-sm)', padding: '0.125rem 0.5rem', fontSize: '0.6875rem' }}>
              {subtasks.length} subtask{subtasks.length !== 1 ? 's' : ''}
            </span>
          </div>
        )}

        {!parentIssue && (
          <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>
            {totalVisible} issue{totalVisible !== 1 ? 's' : ''}
          </span>
        )}

        {transitioning.size > 0 && (
          <div className="flex items-center gap-2" style={{ fontSize: '0.75rem', color: 'var(--accent-warning)' }}>
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Moving {transitioning.size} issue{transitioning.size > 1 ? 's' : ''}...</span>
          </div>
        )}

        <div className="ml-auto flex items-center gap-3">
          <button
            onClick={() => setHideDone(!hideDone)}
            style={{
              fontSize: '0.75rem',
              color: 'var(--text-secondary)',
              background: 'var(--bg-tertiary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-sm)',
              padding: '0.375rem 0.75rem',
              cursor: 'pointer',
            }}
          >
            {hideDone ? 'Show Done' : 'Hide Done'}
            {doneCount > 0 && (
              <span className="mono-text" style={{ marginLeft: '0.5rem', color: 'var(--text-tertiary)' }}>{doneCount}</span>
            )}
          </button>
          <button
            onClick={() => {
              if (parentIssue) {
                setSubtasksLoading(true);
                jiraApi.getSubtasks(parentIssue.key)
                  .then((subs) => { if (mountedRef.current) setSubtasks(subs); })
                  .catch(() => {})
                  .finally(() => { if (mountedRef.current) setSubtasksLoading(false); });
              } else {
                fetchIssues(selectedProject, true);
              }
            }}
            disabled={refreshing || subtasksLoading}
            style={{
              background: 'var(--bg-tertiary)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 'var(--radius-sm)',
              padding: '0.375rem 0.5rem',
              cursor: 'pointer',
              color: 'var(--text-secondary)',
            }}
          >
            {(refreshing || subtasksLoading) ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Error */}
      {error && (
        <div className="flex items-center gap-2" style={{
          padding: '0.75rem 1rem',
          borderRadius: 'var(--radius-md)',
          background: 'var(--accent-error-muted, rgba(184, 92, 92, 0.1))',
          color: 'var(--accent-error)',
          fontSize: '0.8125rem',
        }}>
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Loading -- only show full-page spinner on initial load (no cached data yet) */}
      {loading && issues.length === 0 && (
        <div className="flex items-center justify-center gap-3 py-20" style={{ color: 'var(--text-secondary)' }}>
          <Loader2 className="w-5 h-5 animate-spin" />
          <span style={{ fontSize: '0.8125rem' }}>
            Loading {selectedProject} board...
          </span>
        </div>
      )}

      {subtasksLoading && subtasks.length === 0 && (
        <div className="flex items-center justify-center gap-3 py-20" style={{ color: 'var(--text-secondary)' }}>
          <Loader2 className="w-5 h-5 animate-spin" />
          <span style={{ fontSize: '0.8125rem' }}>
            Loading subtasks of {parentIssue?.key}...
          </span>
        </div>
      )}

      {/* Kanban board -- show if we have data or are done loading */}
      {!(loading && issues.length === 0) && !(subtasksLoading && subtasks.length === 0) && !error && (
        <div className="flex-1 min-h-0 flex gap-3 overflow-x-auto pb-2">
          {visibleColumns.map((col) => (
            <KanbanColumn
              key={col.statusName}
              column={col}
              issues={columns[col.statusName] || []}
              onSelect={setDetailIssue}
              onDrillInto={drillIntoSubtasks}
              onDrop={handleCardDrop}
              transitioning={transitioning}
              recentlyMoved={recentlyMoved}
              isSubtaskView={!!parentIssue}
            />
          ))}
        </div>
      )}

      {/* Issue detail dialog */}
      {detailIssue && (
        <IssueDetailOverlay
          issue={detailIssue}
          onClose={() => setDetailIssue(null)}
          onTransitioned={() => {
            if (parentIssue) {
              jiraApi.getSubtasks(parentIssue.key)
                .then((subs) => { if (mountedRef.current) setSubtasks(subs); })
                .catch(() => {});
            } else {
              fetchIssues(selectedProject, true);
            }
          }}
        />
      )}
    </div>
  );
}

// ── Kanban Column ────────────────────────────────────────

function KanbanColumn({
  column, issues, onSelect, onDrillInto, onDrop, transitioning, recentlyMoved, isSubtaskView,
}: {
  column: DynamicColumn;
  issues: JiraIssue[];
  onSelect: (issue: JiraIssue) => void;
  onDrillInto: (issue: JiraIssue) => void;
  onDrop: (issueKey: string, targetStatus: string) => void;
  transitioning: Set<string>;
  recentlyMoved: Set<string>;
  isSubtaskView: boolean;
}) {
  const [dragOver, setDragOver] = useState(false);
  const colors = getColumnColors(column.categoryKey);

  return (
    <div
      className="flex flex-col min-w-[180px] flex-1"
      style={{
        borderRadius: 'var(--radius-lg)',
        border: dragOver ? `1px solid ${colors.border}` : '1px solid transparent',
        background: dragOver ? colors.dropBg : 'transparent',
        transition: 'all 200ms var(--ease-default)',
      }}
      onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const issueKey = e.dataTransfer.getData('text/plain');
        if (issueKey) onDrop(issueKey, column.statusName);
      }}
    >
      {/* Column header */}
      <div className="flex items-center gap-2 px-3 py-2" style={{
        borderRadius: 'var(--radius-lg) var(--radius-lg) 0 0',
        background: colors.bg,
      }}>
        <span className="agent-dot" style={{ background: colors.dot, width: '6px', height: '6px' }} />
        <span style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-secondary)' }} className="truncate">
          {column.statusName}
        </span>
        <span className="mono-text" style={{
          marginLeft: 'auto',
          fontSize: '0.6875rem',
          color: 'var(--text-tertiary)',
          background: 'var(--bg-tertiary)',
          borderRadius: 'var(--radius-sm)',
          padding: '0.125rem 0.375rem',
        }}>
          {issues.length}
        </span>
      </div>

      {/* Drop zone hint */}
      <AnimatePresence>
        {dragOver && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 32, opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="flex items-center justify-center"
            style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)', borderBottom: `1px solid ${colors.border}` }}
          >
            Drop here to move to {column.statusName}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Cards */}
      <div className="flex-1 min-h-0 overflow-y-auto" style={{ padding: '0.5rem' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          <AnimatePresence mode="popLayout">
            {issues.map((issue, idx) => (
              <IssueCard
                key={issue.key}
                issue={issue}
                index={idx}
                onClick={() => onSelect(issue)}
                onDrillInto={() => onDrillInto(issue)}
                isTransitioning={transitioning.has(issue.key)}
                isRecentlyMoved={recentlyMoved.has(issue.key)}
                isSubtaskView={isSubtaskView}
              />
            ))}
          </AnimatePresence>
          {issues.length === 0 && (
            <p style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', textAlign: 'center', padding: '2rem 0', opacity: 0.5 }}>
              No issues
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Issue Card ──────────────────────────────────────────────

function IssueCard({
  issue, index = 0, onClick, onDrillInto, isTransitioning = false, isRecentlyMoved = false, isSubtaskView = false,
}: {
  issue: JiraIssue;
  index?: number;
  onClick: () => void;
  onDrillInto?: () => void;
  isTransitioning?: boolean;
  isRecentlyMoved?: boolean;
  isSubtaskView?: boolean;
}) {
  const isOverdue = issue.duedate && new Date(issue.duedate) < new Date();
  const isDueSoon = issue.duedate && !isOverdue && (new Date(issue.duedate).getTime() - Date.now()) < 3 * 86_400_000;

  // Use a native drag handler attached via ref to avoid Framer Motion's
  // onDragStart which fires a PointerEvent (no dataTransfer property).
  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const handler = (e: DragEvent) => {
      e.dataTransfer?.setData('text/plain', issue.key);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    };
    el.addEventListener('dragstart', handler);
    return () => el.removeEventListener('dragstart', handler);
  }, [issue.key]);

  return (
    <motion.div
      ref={cardRef}
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{
        opacity: isTransitioning ? 0.5 : 1,
        y: 0,
        scale: isRecentlyMoved ? [1, 1.02, 1] : 1,
      }}
      exit={{ opacity: 0, x: -16, scale: 0.95 }}
      transition={{ duration: isRecentlyMoved ? 1.5 : 0.15 }}
      draggable
      className="prism-card cursor-pointer group relative gs-stagger-card"
      style={{
        '--i': Math.min(index, 14),
        padding: '0.75rem',
        cursor: isTransitioning ? 'wait' : 'pointer',
      } as React.CSSProperties}
      onClick={onClick}
    >
      {/* Priority indicator stripe */}
      <div style={{
        position: 'absolute',
        left: 0, top: 0, bottom: 0, width: '3px',
        borderRadius: 'var(--radius-lg) 0 0 var(--radius-lg)',
        background: priorityColor(issue.priority.name),
      }} />

      {/* Cover image */}
      {(() => {
        const coverImage = issue.attachments?.find((att) => att.mimeType.startsWith('image/'));
        return coverImage ? (
          <div style={{ overflow: 'hidden', borderRadius: 'var(--radius-md)', marginBottom: '0.5rem', marginLeft: '-0.25rem', marginRight: '-0.25rem', marginTop: '-0.25rem' }}>
            <JiraThumbnail url={coverImage.content} filename={coverImage.filename} cover />
          </div>
        ) : null;
      })()}

      {/* Row 1: Issue type + Key */}
      <div className="flex items-center gap-1.5">
        <IssueTypeIcon type={issue.issuetype.name} />
        <span className="mono-text" style={{ fontSize: '0.625rem', color: 'var(--accent-primary)' }}>{issue.key}</span>
        {isTransitioning && <Loader2 className="w-3 h-3 animate-spin" style={{ color: 'var(--accent-warning)', marginLeft: 'auto' }} />}
        {!isTransitioning && (
          <span className="mono-text" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)', marginLeft: 'auto' }} title={`Updated ${new Date(issue.updated).toLocaleString()}`}>
            {timeAgo(issue.updated)}
          </span>
        )}
      </div>

      {/* Row 2: Summary */}
      <p style={{ fontSize: '0.8125rem', fontWeight: 500, lineHeight: 1.4, marginTop: '0.375rem', color: 'var(--text-primary)' }} className="line-clamp-3">
        {issue.summary}
      </p>

      {/* Attachments */}
      {issue.attachments && issue.attachments.length > 1 && (() => {
        const nonCover = issue.attachments!.slice(1);
        const images = nonCover.filter((att) => att.mimeType.startsWith('image/'));
        const nonImages = nonCover.filter((att) => !att.mimeType.startsWith('image/'));
        if (images.length === 0 && nonImages.length === 0) return null;
        return (
          <div className="flex items-center gap-1 flex-wrap" style={{ marginTop: '0.375rem' }}>
            {images.slice(0, 3).map((att) => (
              <JiraThumbnail key={att.id} url={att.thumbnail} filename={att.filename} />
            ))}
            {images.length > 3 && <span style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)' }}>+{images.length - 3}</span>}
            {nonImages.length > 0 && (
              <div className="flex items-center gap-0.5" style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)' }}>
                <Paperclip className="w-3 h-3" />
                {nonImages.length}
              </div>
            )}
          </div>
        );
      })()}

      {/* Labels */}
      {issue.labels.length > 0 && (
        <div className="flex items-center gap-1 flex-wrap" style={{ marginTop: '0.375rem' }}>
          {issue.labels.slice(0, 4).map((label) => (
            <span key={label} style={{
              fontSize: '0.5625rem',
              padding: '0.125rem 0.375rem',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--accent-info)',
            }}>
              {label}
            </span>
          ))}
          {issue.labels.length > 4 && (
            <span style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)' }}>+{issue.labels.length - 4}</span>
          )}
        </div>
      )}

      {/* Footer: assignee, due date, subtask count */}
      <div className="flex items-center gap-2" style={{
        marginTop: '0.5rem',
        paddingTop: '0.375rem',
        borderTop: '1px solid var(--border-subtle)',
      }}>
        {/* Assignee */}
        {issue.assignee ? (
          <div className="flex items-center gap-1.5" title={issue.assignee.displayName}>
            <div style={{
              width: '20px', height: '20px', borderRadius: '50%',
              background: 'var(--accent-primary-muted)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: '0.5625rem', fontWeight: 700, color: 'var(--accent-primary)',
            }}>
              {issue.assignee.displayName.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()}
            </div>
            <span style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)' }} className="truncate" title={issue.assignee.displayName}>
              {issue.assignee.displayName.split(' ')[0]}
            </span>
          </div>
        ) : (
          <div style={{ width: '20px', height: '20px', borderRadius: '50%', background: 'var(--bg-tertiary)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <User className="w-2.5 h-2.5" style={{ color: 'var(--text-tertiary)', opacity: 0.5 }} />
          </div>
        )}

        <div className="flex items-center gap-2 ml-auto">
          {/* Due date */}
          {issue.duedate && (
            <span className="flex items-center gap-1" style={{
              fontSize: '0.625rem',
              color: isOverdue ? 'var(--accent-error)' : isDueSoon ? 'var(--accent-warning)' : 'var(--text-tertiary)',
              fontWeight: isOverdue ? 500 : 400,
            }}>
              <Calendar className="w-3 h-3" />
              {new Date(issue.duedate).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
            </span>
          )}

          {/* Subtask drill-in */}
          {!isSubtaskView && issue.subtaskCount > 0 && (
            <button
              className="flex items-center gap-0.5"
              style={{
                fontSize: '0.625rem',
                color: 'var(--accent-info)',
                padding: '0.125rem 0.25rem',
                borderRadius: 'var(--radius-sm)',
              }}
              onClick={(e) => { e.stopPropagation(); onDrillInto?.(); }}
              title={`View ${issue.subtaskCount} subtask${issue.subtaskCount > 1 ? 's' : ''}`}
            >
              <Layers className="w-3 h-3" />
              <span>{issue.subtaskCount}</span>
            </button>
          )}

          {isSubtaskView && issue.parentKey && (
            <span className="mono-text" style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)' }}>
              {issue.parentKey}
            </span>
          )}
        </div>
      </div>
    </motion.div>
  );
}

// ── Issue Type Icon ─────────────────────────────────────────

function IssueTypeIcon({ type }: { type: string }) {
  const lower = type.toLowerCase();
  const cfg = lower === 'bug' ? { bg: 'var(--accent-error)', letter: 'B' }
    : (lower === 'story' || lower === 'user story') ? { bg: 'var(--accent-success)', letter: 'S' }
    : lower === 'epic' ? { bg: 'var(--accent-primary)', letter: 'E' }
    : lower.includes('sub') ? { bg: 'var(--accent-info)', letter: 'ST' }
    : { bg: 'var(--accent-info)', letter: 'T' };

  return (
    <div style={{
      width: '16px', height: '16px', borderRadius: 'var(--radius-sm)',
      background: cfg.bg, display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontSize: '8px', color: 'var(--text-inverse)', fontWeight: 700, flexShrink: 0,
    }} title={type}>
      {cfg.letter}
    </div>
  );
}

// ── Issue Detail Overlay ────────────────────────────────────

function IssueDetailOverlay({
  issue, onClose, onTransitioned,
}: {
  issue: JiraIssue;
  onClose: () => void;
  onTransitioned: () => void;
}) {
  const [transitions, setTransitions] = useState<Array<{ id: string; name: string; to: { name: string } }>>([]);
  const [transitionLoading, setTransitionLoading] = useState(false);
  const [commenting, setCommenting] = useState(false);
  const [comment, setComment] = useState('');

  // Close on Escape key
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose]);

  // Fetch available transitions with cleanup
  useEffect(() => {
    let cancelled = false;
    jiraApi.getTransitions(issue.key)
      .then((t) => { if (!cancelled) setTransitions(t); })
      .catch(() => { if (!cancelled) setTransitions([]); });
    return () => { cancelled = true; };
  }, [issue.key]);

  const handleTransition = useCallback(async (transitionId: string) => {
    setTransitionLoading(true);
    try {
      await jiraApi.transition(issue.key, transitionId);
      onTransitioned();
      onClose();
    } catch (err: any) {
      console.error('[JiraBoard] Transition failed:', err);
    } finally {
      setTransitionLoading(false);
    }
  }, [issue, onClose, onTransitioned]);

  const handleComment = useCallback(async () => {
    if (!comment.trim()) return;
    setCommenting(true);
    try {
      await jiraApi.addComment(issue.key, comment.trim());
      setComment('');
    } catch (err: any) {
      console.error('[JiraBoard] Comment failed:', err);
    } finally {
      setCommenting(false);
    }
  }, [issue, comment]);

  return (
    <div className="gs-modal-backdrop" style={{
      position: 'fixed', inset: 0, zIndex: 100,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }} onClick={onClose}>
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="prism-card gs-modal-enter"
        style={{
          maxWidth: '540px', width: '100%', maxHeight: '80vh', overflowY: 'auto',
          padding: '2rem',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center gap-2" style={{ marginBottom: '1.5rem' }}>
          <span className="mono-text" style={{ fontSize: '0.75rem', color: 'var(--accent-primary)', fontWeight: 600 }}>{issue.key}</span>
          <span style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)' }}>{issue.summary}</span>
        </div>

        {/* Metadata */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', fontSize: '0.8125rem', marginBottom: '1.25rem' }}>
          <div className="flex items-center gap-2">
            <span style={{ color: 'var(--text-tertiary)' }}>Status:</span>
            <span style={{ background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-sm)', padding: '0.125rem 0.5rem', fontWeight: 500 }}>{issue.status.name}</span>
          </div>
          <div className="flex items-center gap-2">
            <span style={{ color: 'var(--text-tertiary)' }}>Type:</span>
            <span>{issue.issuetype.name}</span>
          </div>
          <div className="flex items-center gap-2">
            <span style={{ color: 'var(--text-tertiary)' }}>Priority:</span>
            <span style={{ color: priorityColor(issue.priority.name) }}>{issue.priority.name}</span>
          </div>
          <div className="flex items-center gap-2">
            <span style={{ color: 'var(--text-tertiary)' }}>Assignee:</span>
            <span>{issue.assignee?.displayName || 'Unassigned'}</span>
          </div>
          {issue.parentKey && (
            <div className="flex items-center gap-2">
              <span style={{ color: 'var(--text-tertiary)' }}>Parent:</span>
              <span className="mono-text" style={{ color: 'var(--accent-primary)' }}>{issue.parentKey}</span>
            </div>
          )}
          {issue.duedate && (
            <div className="flex items-center gap-2">
              <span style={{ color: 'var(--text-tertiary)' }}>Due:</span>
              <span>{new Date(issue.duedate).toLocaleDateString()}</span>
            </div>
          )}
          <div className="flex items-center gap-2">
            <span style={{ color: 'var(--text-tertiary)' }}>Updated:</span>
            <span>{new Date(issue.updated).toLocaleDateString()}</span>
          </div>
        </div>

        {/* Labels */}
        {issue.labels.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap" style={{ marginBottom: '1rem' }}>
            <Tag className="w-3 h-3" style={{ color: 'var(--text-tertiary)' }} />
            {issue.labels.map((label) => (
              <span key={label} style={{
                fontSize: '0.625rem',
                padding: '0.125rem 0.375rem',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}>
                {label}
              </span>
            ))}
          </div>
        )}

        {/* Description */}
        {issue.description && (
          <>
            <div style={{ borderTop: '1px solid var(--border-subtle)', margin: '1rem 0' }} />
            <div>
              <p style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-tertiary)', marginBottom: '0.375rem' }}>Description</p>
              <div style={{
                fontSize: '0.8125rem', whiteSpace: 'pre-wrap', maxHeight: '10rem', overflowY: 'auto',
                background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-md)', padding: '0.75rem',
                lineHeight: 1.6,
              }}>
                {issue.description}
              </div>
            </div>
          </>
        )}

        {/* Transitions */}
        {transitions.length > 0 && (
          <>
            <div style={{ borderTop: '1px solid var(--border-subtle)', margin: '1rem 0' }} />
            <div>
              <p style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-tertiary)', marginBottom: '0.5rem' }}>Move to</p>
              <div className="flex items-center gap-2 flex-wrap">
                {transitions.map((t) => (
                  <button
                    key={t.id}
                    disabled={transitionLoading}
                    onClick={() => handleTransition(t.name)}
                    style={{
                      fontSize: '0.75rem',
                      padding: '0.375rem 0.75rem',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border-default)',
                      background: 'var(--bg-elevated)',
                      cursor: transitionLoading ? 'wait' : 'pointer',
                      color: 'var(--text-primary)',
                      display: 'flex', alignItems: 'center', gap: '0.375rem',
                    }}
                  >
                    <ArrowRight className="w-3 h-3" />
                    {t.name}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {/* Comment */}
        <div style={{ borderTop: '1px solid var(--border-subtle)', margin: '1rem 0' }} />
        <div>
          <p style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-tertiary)', marginBottom: '0.5rem' }}>Add Comment</p>
          <div className="flex gap-2">
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Write a comment..."
              style={{
                flex: 1, minHeight: '60px',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-default)',
                background: 'var(--bg-primary)',
                padding: '0.5rem 0.75rem',
                fontSize: '0.8125rem',
                color: 'var(--text-primary)',
                resize: 'none',
                fontFamily: 'var(--font-ui)',
              }}
            />
            <button
              disabled={!comment.trim() || commenting}
              onClick={handleComment}
              style={{
                alignSelf: 'flex-end',
                padding: '0.5rem',
                borderRadius: 'var(--radius-sm)',
                background: comment.trim() ? 'var(--accent-primary)' : 'var(--bg-tertiary)',
                color: comment.trim() ? 'var(--text-inverse)' : 'var(--text-tertiary)',
                cursor: comment.trim() ? 'pointer' : 'default',
                border: 'none',
              }}
            >
              {commenting ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageSquare className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* External link */}
        <div className="flex justify-end" style={{ marginTop: '1rem' }}>
          <button
            onClick={() => {
              window.prism.settings.get().then((s) => {
                const baseUrl = s?.jiraBaseUrl as string | undefined;
                if (baseUrl) {
                  window.open(`${baseUrl}/browse/${issue.key}`, '_blank');
                }
              }).catch(() => {});
            }}
            style={{
              fontSize: '0.75rem', color: 'var(--text-tertiary)',
              display: 'flex', alignItems: 'center', gap: '0.25rem',
              background: 'none', border: 'none', cursor: 'pointer',
            }}
          >
            <ExternalLink className="w-3 h-3" /> Open in Jira
          </button>
        </div>
      </motion.div>
    </div>
  );
}
