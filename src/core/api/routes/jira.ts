/**
 * Jira API Routes — Full CRUD for Jira issues, projects, transitions, comments, worklogs.
 *
 * Used by JiraBoardView (renderer) and dashboard. Proxies to JiraClient.
 */
import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';
import type { JiraClient } from '../../integrations/jira';

interface JiraDeps extends CoreDependencies {
  jira?: JiraClient;
}

// ── Validation ──────────────────────────────────────────────────

/** Strict Jira issue key pattern: PROJECT-123 */
const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]+-\d+$/;

/** Strict Jira project key pattern: PROJ or PR2 */
const PROJECT_KEY_RE = /^[A-Z][A-Z0-9_]+$/;

const MAX_RESULTS_CAP = 200;

/** Whitelist of fields callers may update via PUT /issues/:key */
const ALLOWED_UPDATE_FIELDS = new Set([
  'summary', 'description', 'labels', 'priority', 'assignee',
  'duedate', 'components', 'fixVersions', 'customfield',
]);

function isAllowedUpdateField(key: string): boolean {
  return ALLOWED_UPDATE_FIELDS.has(key) || key.startsWith('customfield_');
}

export function jiraRoutes(deps: JiraDeps): Hono {
  const app = new Hono();

  const JIRA_NOT_CONFIGURED = 'Jira not configured. Set jiraBaseUrl, jiraEmail, jiraApiToken in settings.';

  // ── Middleware: validate :key parameter ──────────────────────
  app.use('/issues/:key/*', async (c, next) => {
    const key = c.req.param('key');
    if (!ISSUE_KEY_RE.test(key)) {
      return c.json(err('Invalid issue key format'), 400);
    }
    return next();
  });
  app.use('/issues/:key', async (c, next) => {
    const key = c.req.param('key');
    if (!ISSUE_KEY_RE.test(key)) {
      return c.json(err('Invalid issue key format'), 400);
    }
    return next();
  });

  // GET /jira/status — connection check (200 even when not configured — it's a health probe)
  app.get('/status', async (c) => {
    if (!deps.jira) {
      return c.json(ok({ configured: false, message: JIRA_NOT_CONFIGURED }));
    }
    try {
      const status = await deps.jira.checkConnection();
      return c.json(ok({ configured: true, ...status }));
    } catch {
      return c.json(err('Jira connection check failed', 500), 500);
    }
  });

  // GET /jira/projects — list all projects
  app.get('/projects', async (c) => {
    if (!deps.jira) return c.json(err(JIRA_NOT_CONFIGURED, 503), 503);
    try {
      const projects = await deps.jira.getProjects();
      return c.json(ok({ projects }));
    } catch {
      return c.json(err('Failed to fetch projects', 500), 500);
    }
  });

  // GET /jira/projects/:key/statuses — get statuses for a project
  app.get('/projects/:key/statuses', async (c) => {
    if (!deps.jira) return c.json(err(JIRA_NOT_CONFIGURED, 503), 503);
    const key = c.req.param('key');
    if (!PROJECT_KEY_RE.test(key)) {
      return c.json(err('Invalid project key format'), 400);
    }
    try {
      const statuses = await deps.jira.getProjectStatuses(key);
      return c.json(ok({ statuses }));
    } catch {
      return c.json(err('Failed to fetch statuses', 500), 500);
    }
  });

  // GET /jira/search?jql=...&maxResults=... — search issues via JQL
  app.get('/search', async (c) => {
    if (!deps.jira) return c.json(err(JIRA_NOT_CONFIGURED, 503), 503);
    const jql = c.req.query('jql');
    if (!jql) return c.json(err('Missing required query param: jql'), 400);
    const maxResults = Math.min(
      parseInt(c.req.query('maxResults') || '50', 10) || 50,
      MAX_RESULTS_CAP,
    );
    try {
      const issues = await deps.jira.searchIssues(jql, maxResults);
      return c.json(ok({ issues }));
    } catch {
      return c.json(err('Jira search failed', 500), 500);
    }
  });

  // GET /jira/issues/:key — get single issue
  app.get('/issues/:key', async (c) => {
    if (!deps.jira) return c.json(err(JIRA_NOT_CONFIGURED, 503), 503);
    try {
      const issue = await deps.jira.getIssue(c.req.param('key'));
      return c.json(ok(issue));
    } catch {
      return c.json(err('Failed to fetch issue', 500), 500);
    }
  });

  // POST /jira/issues — create issue
  app.post('/issues', async (c) => {
    if (!deps.jira) return c.json(err(JIRA_NOT_CONFIGURED, 503), 503);
    try {
      const body = await c.req.json() as {
        projectKey: string;
        summary: string;
        description?: string;
        issueType?: string;
        labels?: string;
        priority?: string;
      };
      if (!body.projectKey || !body.summary) {
        return c.json(err('Missing required fields: projectKey, summary'), 400);
      }
      if (!PROJECT_KEY_RE.test(body.projectKey)) {
        return c.json(err('Invalid project key format'), 400);
      }
      const issue = await deps.jira.createIssue({
        project: body.projectKey,
        summary: body.summary,
        description: body.description,
        issuetype: body.issueType || 'Task',
        labels: body.labels ? body.labels.split(',').map(l => l.trim()) : undefined,
        priority: body.priority,
      });
      return c.json(ok(issue), 201);
    } catch {
      return c.json(err('Failed to create issue', 500), 500);
    }
  });

  // PUT /jira/issues/:key — update issue fields (whitelisted fields only)
  app.put('/issues/:key', async (c) => {
    if (!deps.jira) return c.json(err(JIRA_NOT_CONFIGURED, 503), 503);
    try {
      const body = await c.req.json() as Record<string, unknown>;
      const filtered: Record<string, unknown> = {};
      for (const key of Object.keys(body)) {
        if (isAllowedUpdateField(key)) {
          filtered[key] = body[key];
        }
      }
      if (Object.keys(filtered).length === 0) {
        return c.json(err('No allowed update fields provided'), 400);
      }
      await deps.jira.updateIssue(c.req.param('key'), filtered);
      return c.json(ok({ updated: true }));
    } catch {
      return c.json(err('Failed to update issue', 500), 500);
    }
  });

  // GET /jira/issues/:key/transitions — get available transitions
  app.get('/issues/:key/transitions', async (c) => {
    if (!deps.jira) return c.json(err(JIRA_NOT_CONFIGURED, 503), 503);
    try {
      const transitions = await deps.jira.getTransitions(c.req.param('key'));
      return c.json(ok({ transitions }));
    } catch {
      return c.json(err('Failed to fetch transitions', 500), 500);
    }
  });

  // POST /jira/issues/:key/transitions — transition issue
  app.post('/issues/:key/transitions', async (c) => {
    if (!deps.jira) return c.json(err(JIRA_NOT_CONFIGURED, 503), 503);
    try {
      const body = await c.req.json() as { transitionName: string; comment?: string };
      if (!body.transitionName) {
        return c.json(err('Missing required field: transitionName'), 400);
      }
      const key = c.req.param('key');
      const success = await deps.jira.transitionTo(key, body.transitionName);
      // Attempt comment separately — report partial success if transition worked but comment failed
      let commentError: string | null = null;
      if (success && body.comment) {
        try {
          await deps.jira.addComment(key, body.comment);
        } catch {
          commentError = 'Transition succeeded but comment failed to post';
        }
      }
      return c.json(ok({ transitioned: success, commentError }));
    } catch {
      return c.json(err('Failed to transition issue', 500), 500);
    }
  });

  // GET /jira/issues/:key/comments — get comments
  app.get('/issues/:key/comments', async (c) => {
    if (!deps.jira) return c.json(err(JIRA_NOT_CONFIGURED, 503), 503);
    try {
      const comments = await deps.jira.getComments(c.req.param('key'));
      return c.json(ok({ comments }));
    } catch {
      return c.json(err('Failed to fetch comments', 500), 500);
    }
  });

  // POST /jira/issues/:key/comments — add comment
  app.post('/issues/:key/comments', async (c) => {
    if (!deps.jira) return c.json(err(JIRA_NOT_CONFIGURED, 503), 503);
    try {
      const body = await c.req.json() as { body: string };
      if (!body.body) {
        return c.json(err('Missing required field: body'), 400);
      }
      const comment = await deps.jira.addComment(c.req.param('key'), body.body);
      return c.json(ok(comment), 201);
    } catch {
      return c.json(err('Failed to add comment', 500), 500);
    }
  });

  // GET /jira/issues/:key/subtasks — search for child issues via JQL
  app.get('/issues/:key/subtasks', async (c) => {
    if (!deps.jira) return c.json(err(JIRA_NOT_CONFIGURED, 503), 503);
    try {
      // Key is already validated by middleware above
      const key = c.req.param('key');
      const jql = `parent = ${key} ORDER BY created ASC`;
      const subtasks = await deps.jira.searchIssues(jql, 100);
      return c.json(ok({ subtasks }));
    } catch {
      return c.json(err('Failed to fetch subtasks', 500), 500);
    }
  });

  // POST /jira/issues/:key/worklog — log work
  app.post('/issues/:key/worklog', async (c) => {
    if (!deps.jira) return c.json(err(JIRA_NOT_CONFIGURED, 503), 503);
    try {
      const body = await c.req.json() as { timeSpent: string; comment?: string; started?: string };
      if (!body.timeSpent) {
        return c.json(err('Missing required field: timeSpent'), 400);
      }
      const worklog = await deps.jira.logWork(c.req.param('key'), body.timeSpent, body.comment, body.started);
      return c.json(ok(worklog), 201);
    } catch {
      return c.json(err('Failed to log work', 500), 500);
    }
  });

  // GET /jira/issues/:key/worklogs — get worklogs
  app.get('/issues/:key/worklogs', async (c) => {
    if (!deps.jira) return c.json(err(JIRA_NOT_CONFIGURED, 503), 503);
    try {
      const worklogs = await deps.jira.getWorklogs(c.req.param('key'));
      return c.json(ok({ worklogs }));
    } catch {
      return c.json(err('Failed to fetch worklogs', 500), 500);
    }
  });

  return app;
}
