/**
 * Outlook Email API Routes — Read, send, reply, draft via MS Graph.
 */
import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';
import type { MSGraphClient } from '../../integrations/ms-graph';

interface OutlookDeps extends CoreDependencies {
  msGraph?: MSGraphClient;
}

const ALLOWED_FOLDERS = new Set([
  'inbox', 'sentitems', 'drafts', 'deleteditems', 'junkemail', 'archive', 'outbox',
]);

const MAX_EMAIL_RESULTS = 100;

export function outlookRoutes(deps: OutlookDeps): Hono {
  const app = new Hono();

  // GET /outlook/status — auth check
  app.get('/status', (c) => {
    if (!deps.msGraph) {
      return c.json(ok({ configured: false, message: 'MS Graph not configured.' }));
    }
    return c.json(ok({ configured: true, ...deps.msGraph.getAuthStatus() }));
  });

  // GET /outlook/emails?folder=...&maxResults=...&unreadOnly=...
  app.get('/emails', async (c) => {
    if (!deps.msGraph) return c.json(err('MS Graph not configured', 503), 503);
    try {
      const folder = (c.req.query('folder') || 'inbox').toLowerCase();
      if (!ALLOWED_FOLDERS.has(folder)) {
        return c.json(err('Invalid folder name'), 400);
      }
      const rawMax = c.req.query('maxResults') ? parseInt(c.req.query('maxResults')!, 10) : 25;
      const top = Math.max(1, Math.min(rawMax, MAX_EMAIL_RESULTS));
      const emails = await deps.msGraph.getEmails({
        folder,
        top,
        unreadOnly: c.req.query('unreadOnly') === 'true',
      });
      return c.json(ok({ emails }));
    } catch (e) {
      return c.json(err('Failed to fetch emails', 500), 500);
    }
  });

  // POST /outlook/send — send email
  app.post('/send', async (c) => {
    if (!deps.msGraph) return c.json(err('MS Graph not configured', 503), 503);
    try {
      const body = await c.req.json() as {
        to: string;
        subject: string;
        body: string;
        cc?: string;
        importance?: 'low' | 'normal' | 'high';
        bodyType?: 'text' | 'html';
      };
      if (!body.to || !body.subject || !body.body) {
        return c.json(err('Missing required fields: to, subject, body'), 400);
      }

      await deps.msGraph.sendEmail({
        toRecipients: body.to.split(',').map(e => e.trim()),
        subject: body.subject,
        body: body.body,
        bodyType: body.bodyType || 'html',
        ccRecipients: body.cc ? body.cc.split(',').map(e => e.trim()) : undefined,
        importance: body.importance,
      });
      return c.json(ok({ sent: true }), 201);
    } catch (e) {
      return c.json(err('Failed to send email', 500), 500);
    }
  });

  // POST /outlook/reply — reply to email (supports replyAll via query param)
  app.post('/reply', async (c) => {
    if (!deps.msGraph) return c.json(err('MS Graph not configured', 503), 503);
    try {
      const body = await c.req.json() as { messageId: string; body: string; replyAll?: boolean };
      if (!body.messageId || !body.body) {
        return c.json(err('Missing required fields: messageId, body'), 400);
      }
      await deps.msGraph.replyToEmail(body.messageId, body.body, body.replyAll);
      return c.json(ok({ replied: true, replyAll: !!body.replyAll }));
    } catch (e) {
      return c.json(err('Failed to reply to email', 500), 500);
    }
  });

  // GET /outlook/people?q=... — search people
  app.get('/people', async (c) => {
    if (!deps.msGraph) return c.json(err('MS Graph not configured', 503), 503);
    const query = c.req.query('q');
    if (!query) return c.json(err('Missing query param: q'), 400);
    try {
      const people = await deps.msGraph.searchPeople(query);
      return c.json(ok({ people }));
    } catch (e) {
      return c.json(err('Failed to search people', 500), 500);
    }
  });

  return app;
}
