/**
 * Jira Client — REST API client for Atlassian Jira Cloud.
 *
 * Ported from Prism v1 with clean async patterns, proper retry/rate-limit
 * handling, and full CRUD + worklog + transition support.
 *
 * Auth: Basic (email:apiToken) via Base64 header.
 * API: Jira Cloud REST API v3.
 */

import type {
  JiraIssue,
  JiraComment,
  JiraWorklog,
  JiraProject,
  JiraProjectStatus,
  JiraConnectionStatus,
} from '@shared/types';

// ── Retry / Rate-Limit Config ───────────────────────────────────

const MAX_RETRIES = 3;
const RETRY_BACKOFF_MS = 1000;
const RETRYABLE_STATUS_CODES = [429, 503, 504];

// ── Types ───────────────────────────────────────────────────────

interface JiraApiError extends Error {
  status: number;
}

// ── Client ──────────────────────────────────────────────────────

export class JiraClient {
  private baseUrl: string;
  private authHeader: string;

  constructor(private config: { baseUrl: string; email: string; apiToken: string }) {
    // Normalize base URL (strip trailing slashes)
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    // Pre-compute Base64 auth header
    this.authHeader = `Basic ${btoa(`${config.email}:${config.apiToken}`)}`;
  }

  // ── Connection Test ───────────────────────────────────────────

  /**
   * Verify connectivity and credentials by hitting /myself.
   */
  async checkConnection(): Promise<JiraConnectionStatus> {
    try {
      const data = await this.request<{ emailAddress?: string }>('/rest/api/3/myself');
      return {
        connected: true,
        serverUrl: this.baseUrl,
        userEmail: data.emailAddress || this.config.email,
      };
    } catch (err: any) {
      return {
        connected: false,
        serverUrl: this.baseUrl,
        error: err.message || 'Connection failed',
      };
    }
  }

  // ── Search ────────────────────────────────────────────────────

  /**
   * Search issues via JQL.
   * Uses POST /search/jql for large queries (avoids URL length limits).
   */
  async searchIssues(jql: string, maxResults?: number): Promise<JiraIssue[]> {
    const data = await this.request<{ issues: any[] }>('/rest/api/3/search/jql', {
      method: 'POST',
      body: JSON.stringify({
        jql,
        maxResults: maxResults || 50,
        fields: [
          'summary', 'description', 'status', 'priority', 'assignee',
          'created', 'updated', 'duedate', 'labels', 'issuetype', 'project',
          'parent', 'subtasks', 'timetracking', 'attachment',
        ],
      }),
    });

    return (data.issues || []).map((issue: any) => this.mapIssue(issue));
  }

  // ── Single Issue ──────────────────────────────────────────────

  /**
   * Fetch a single issue by key (e.g., "PROJ-123").
   */
  async getIssue(key: string): Promise<JiraIssue> {
    const fields = [
      'summary', 'description', 'status', 'priority', 'assignee',
      'created', 'updated', 'duedate', 'labels', 'issuetype', 'project',
      'parent', 'subtasks', 'timetracking', 'attachment',
    ].join(',');

    const data = await this.request<any>(`/rest/api/3/issue/${key}?fields=${fields}`);
    return this.mapIssue(data);
  }

  // ── Create Issue ──────────────────────────────────────────────

  /**
   * Create a new Jira issue.
   * Returns the full issue after creation (fetched via getIssue).
   */
  async createIssue(fields: {
    project: string;
    summary: string;
    description?: string;
    issuetype?: string;
    labels?: string[];
    priority?: string;
  }): Promise<JiraIssue> {
    const body: any = {
      fields: {
        project: { key: fields.project },
        summary: fields.summary,
        issuetype: { name: fields.issuetype || 'Task' },
      },
    };

    if (fields.description) {
      body.fields.description = this.toADF(fields.description);
    }
    if (fields.priority) {
      body.fields.priority = { name: fields.priority };
    }
    if (fields.labels?.length) {
      body.fields.labels = fields.labels;
    }

    const data = await this.request<{ key: string }>('/rest/api/3/issue', {
      method: 'POST',
      body: JSON.stringify(body),
    });

    // Fetch the complete issue to return full data
    return this.getIssue(data.key);
  }

  // ── Update Issue ──────────────────────────────────────────────

  /**
   * Update issue fields (summary, labels, priority, description, etc.).
   * Accepts raw Jira field payloads.
   */
  async updateIssue(key: string, fields: Record<string, unknown>): Promise<void> {
    await this.request(`/rest/api/3/issue/${key}`, {
      method: 'PUT',
      body: JSON.stringify({ fields }),
    });
  }

  // ── Transitions ───────────────────────────────────────────────

  /**
   * Transition an issue to a new status by transition ID.
   * Use getTransitions() first to find available transition IDs.
   */
  async transitionIssue(key: string, transitionId: string): Promise<void> {
    await this.request(`/rest/api/3/issue/${key}/transitions`, {
      method: 'POST',
      body: JSON.stringify({ transition: { id: transitionId } }),
    });
  }

  /**
   * Get available transitions for an issue.
   */
  async getTransitions(key: string): Promise<Array<{ id: string; name: string; to: { name: string } }>> {
    const data = await this.request<{ transitions: any[] }>(`/rest/api/3/issue/${key}/transitions`);
    return (data.transitions || []).map((t: any) => ({
      id: t.id,
      name: t.name,
      to: { name: t.to?.name || '' },
    }));
  }

  /**
   * Transition by target status name (e.g., "Done", "In Progress").
   * Returns true if transition was found and executed, false otherwise.
   */
  async transitionTo(key: string, targetStatusName: string): Promise<boolean> {
    const transitions = await this.getTransitions(key);
    const match = transitions.find(
      (t) =>
        t.to.name.toLowerCase() === targetStatusName.toLowerCase() ||
        t.name.toLowerCase() === targetStatusName.toLowerCase()
    );

    if (!match) {
      console.warn(
        `[JiraClient] No transition to "${targetStatusName}" for ${key}. Available:`,
        transitions.map((t) => `${t.name} -> ${t.to.name}`)
      );
      return false;
    }

    await this.transitionIssue(key, match.id);
    return true;
  }

  // ── Comments ──────────────────────────────────────────────────

  /**
   * Add a comment to an issue. Body is plain text (auto-converted to ADF).
   * Returns the created comment.
   */
  async addComment(key: string, body: string): Promise<JiraComment> {
    const data = await this.request<any>(`/rest/api/3/issue/${key}/comment`, {
      method: 'POST',
      body: JSON.stringify({
        body: this.toADF(body),
      }),
    });

    return {
      id: data.id,
      author: {
        displayName: data.author?.displayName || 'Unknown',
        emailAddress: data.author?.emailAddress || '',
      },
      body: this.extractADFText(data.body),
      created: data.created || '',
      updated: data.updated || '',
    };
  }

  /**
   * Fetch comments on an issue (most recent first).
   */
  async getComments(key: string, maxResults?: number): Promise<JiraComment[]> {
    const limit = maxResults || 50;
    const data = await this.request<{ comments: any[] }>(
      `/rest/api/3/issue/${key}/comment?orderBy=-created&maxResults=${limit}`
    );

    return (data.comments || []).map((c: any) => ({
      id: c.id,
      author: {
        displayName: c.author?.displayName || 'Unknown',
        emailAddress: c.author?.emailAddress || '',
      },
      body: this.extractADFText(c.body),
      created: c.created || '',
      updated: c.updated || '',
    }));
  }

  // ── Worklogs ──────────────────────────────────────────────────

  /**
   * Log work against an issue.
   * @param timeSpent Jira duration string, e.g. "2h", "1h 30m", "3d"
   * @param comment Optional work description
   * @param started Optional ISO datetime for when work started (defaults to now)
   */
  async logWork(
    key: string,
    timeSpent: string,
    comment?: string,
    started?: string
  ): Promise<JiraWorklog> {
    const body: any = {
      timeSpent,
      started: started || new Date().toISOString().replace('Z', '+0000'),
    };

    if (comment) {
      body.comment = this.toADF(comment);
    }

    const data = await this.request<any>(`/rest/api/3/issue/${key}/worklog`, {
      method: 'POST',
      body: JSON.stringify(body),
    });

    return {
      id: data.id,
      author: {
        displayName: data.author?.displayName || 'Unknown',
        emailAddress: data.author?.emailAddress || '',
      },
      comment: data.comment ? this.extractADFText(data.comment) : undefined,
      timeSpent: data.timeSpent || '',
      timeSpentSeconds: data.timeSpentSeconds || 0,
      started: data.started || '',
      created: data.created || '',
    };
  }

  /**
   * Fetch all worklogs for an issue.
   */
  async getWorklogs(key: string): Promise<JiraWorklog[]> {
    const data = await this.request<{ worklogs: any[] }>(`/rest/api/3/issue/${key}/worklog`);
    return (data.worklogs || []).map((w: any) => ({
      id: w.id,
      author: {
        displayName: w.author?.displayName || 'Unknown',
        emailAddress: w.author?.emailAddress || '',
      },
      comment: w.comment ? this.extractADFText(w.comment) : undefined,
      timeSpent: w.timeSpent || '',
      timeSpentSeconds: w.timeSpentSeconds || 0,
      started: w.started || '',
      created: w.created || '',
    }));
  }

  // ── Projects ──────────────────────────────────────────────────

  /**
   * Fetch all projects visible to the authenticated user.
   */
  async getProjects(): Promise<JiraProject[]> {
    const data = await this.request<any>('/rest/api/3/project?orderBy=name&maxResults=200');
    return (Array.isArray(data) ? data : data.values || []).map((p: any) => ({
      key: p.key,
      name: p.name,
      id: p.id,
    }));
  }

  /**
   * Fetch all unique statuses for a project (deduplicated across issue types).
   */
  async getProjectStatuses(projectKey: string): Promise<JiraProjectStatus[]> {
    const data = await this.request<any[]>(`/rest/api/3/project/${projectKey}/statuses`);
    const seen = new Set<string>();
    const statuses: JiraProjectStatus[] = [];

    for (const issueType of Array.isArray(data) ? data : []) {
      for (const s of issueType.statuses || []) {
        if (seen.has(s.id)) continue;
        seen.add(s.id);
        statuses.push({
          name: s.name,
          id: s.id,
          categoryKey: s.statusCategory?.key || 'undefined',
          categoryName: s.statusCategory?.name || 'No Category',
        });
      }
    }

    return statuses;
  }

  // ── Internal: Issue Mapping ──────────────────────────────────

  /**
   * Map a raw Jira API issue response to our JiraIssue interface.
   */
  private mapIssue(raw: any): JiraIssue {
    const f = raw.fields || {};
    return {
      key: raw.key,
      summary: f.summary || '',
      description: f.description ? this.extractADFText(f.description) : '',
      status: { name: f.status?.name || '', id: f.status?.id || '' },
      priority: { name: f.priority?.name || 'Medium' },
      assignee: f.assignee
        ? { displayName: f.assignee.displayName || '', emailAddress: f.assignee.emailAddress || '' }
        : null,
      created: f.created || '',
      updated: f.updated || '',
      duedate: f.duedate || null,
      labels: f.labels || [],
      issuetype: { name: f.issuetype?.name || 'Task' },
      project: { key: f.project?.key || '', name: f.project?.name || '' },
      parentKey: f.parent?.key || null,
      subtaskCount: Array.isArray(f.subtasks) ? f.subtasks.length : 0,
      timeTracking: f.timetracking
        ? {
            originalEstimate: f.timetracking.originalEstimate,
            remainingEstimate: f.timetracking.remainingEstimate,
            timeSpent: f.timetracking.timeSpent,
            originalEstimateSeconds: f.timetracking.originalEstimateSeconds,
            remainingEstimateSeconds: f.timetracking.remainingEstimateSeconds,
            timeSpentSeconds: f.timetracking.timeSpentSeconds,
          }
        : undefined,
      attachments: Array.isArray(f.attachment)
        ? f.attachment.map((a: any) => ({
            id: a.id,
            filename: a.filename,
            mimeType: a.mimeType,
            content: a.content,
            thumbnail: a.thumbnail || '',
            size: a.size,
          }))
        : undefined,
    };
  }

  // ── Internal: HTTP Request with Retry ─────────────────────────

  private async request<T = any>(endpoint: string, opts?: RequestInit): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    let lastError: JiraApiError | null = null;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      if (attempt > 0) {
        const delay = RETRY_BACKOFF_MS * Math.pow(2, attempt - 1);
        await this.sleep(delay);
      }

      try {
        const response = await fetch(url, {
          ...opts,
          headers: {
            Authorization: this.authHeader,
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(opts?.headers || {}),
          },
        });

        // Rate limited — check Retry-After header (doesn't consume a retry attempt)
        if (response.status === 429) {
          const retryAfter = response.headers.get('Retry-After');
          const seconds = retryAfter ? parseInt(retryAfter, 10) : NaN;
          const waitMs = !isNaN(seconds) ? seconds * 1000 : RETRY_BACKOFF_MS * Math.pow(2, attempt);
          console.warn(`[JiraClient] Rate limited (429). Waiting ${waitMs}ms...`);
          await this.sleep(waitMs);
          attempt--; // Don't consume a retry attempt for rate limits
          continue;
        }

        // Retryable server error
        if (RETRYABLE_STATUS_CODES.includes(response.status) && attempt < MAX_RETRIES) {
          console.warn(`[JiraClient] ${response.status} on ${endpoint}, retry ${attempt + 1}/${MAX_RETRIES}`);
          lastError = this.createError(response.status, `HTTP ${response.status}`);
          continue;
        }

        // 204 No Content (transitions, updates, etc.)
        if (response.status === 204) {
          return {} as T;
        }

        if (!response.ok) {
          const text = await response.text().catch(() => '');
          throw this.createError(response.status, `Jira API ${response.status}: ${text.substring(0, 300)}`);
        }

        return (await response.json()) as T;
      } catch (err: any) {
        // If it's our own JiraApiError and not retryable, re-throw immediately
        if (err.status && !RETRYABLE_STATUS_CODES.includes(err.status)) {
          throw err;
        }
        lastError = err;
        if (attempt === MAX_RETRIES) throw err;
      }
    }

    throw lastError || this.createError(500, 'All retry attempts failed');
  }

  // ── Internal: ADF Conversion ──────────────────────────────────

  /**
   * Convert plain text to Atlassian Document Format (ADF).
   * Splits on double newlines for paragraph separation.
   */
  private toADF(text: string): any {
    return {
      type: 'doc',
      version: 1,
      content: text.split('\n\n').map((paragraph) => ({
        type: 'paragraph',
        content: [{ type: 'text', text: paragraph }],
      })),
    };
  }

  /**
   * Extract plain text from an ADF document.
   * Recursively walks the node tree concatenating text nodes.
   */
  private extractADFText(doc: any): string {
    if (!doc) return '';
    if (typeof doc === 'string') return doc;
    if (!doc.content) return '';

    const extractNode = (node: any): string => {
      if (node.type === 'text') return node.text || '';
      if (node.content) return node.content.map(extractNode).join('');
      return '';
    };

    return doc.content
      .map((block: any) => extractNode(block))
      .filter(Boolean)
      .join('\n\n');
  }

  // ── Internal: Helpers ─────────────────────────────────────────

  private createError(status: number, message: string): JiraApiError {
    const err = new Error(message) as JiraApiError;
    err.status = status;
    return err;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
