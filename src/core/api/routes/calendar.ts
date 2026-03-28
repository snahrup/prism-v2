/**
 * Calendar API Routes — Events, create, respond via MS Graph.
 */
import { Hono } from 'hono';
import type { CoreDependencies } from '../server';
import { ok, err } from '../middleware/sse';
import type { MSGraphClient } from '../../integrations/ms-graph';

interface CalendarDeps extends CoreDependencies {
  msGraph?: MSGraphClient;
}

export function calendarRoutes(deps: CalendarDeps): Hono {
  const app = new Hono();

  // GET /calendar/status — auth status
  app.get('/status', (c) => {
    if (!deps.msGraph) {
      return c.json(ok({ configured: false, message: 'MS Graph not configured. Set outlookClientId and outlookTenantId in settings.' }));
    }
    return c.json(ok({ configured: true, ...deps.msGraph.getAuthStatus() }));
  });

  // GET /calendar/events?startDate=...&endDate=...&maxResults=...
  app.get('/events', async (c) => {
    if (!deps.msGraph) return c.json(err('MS Graph not configured', 503), 503);
    try {
      const rawMax = c.req.query('maxResults') ? parseInt(c.req.query('maxResults')!, 10) : 50;
      const top = Math.max(1, Math.min(rawMax, 200));
      const events = await deps.msGraph.getEvents({
        startDate: c.req.query('startDate'),
        endDate: c.req.query('endDate'),
        top,
      });
      return c.json(ok({ events }));
    } catch (e) {
      return c.json(err('Failed to fetch events', 500), 500);
    }
  });

  // POST /calendar/events — create event
  app.post('/events', async (c) => {
    if (!deps.msGraph) return c.json(err('MS Graph not configured', 503), 503);
    try {
      const body = await c.req.json() as {
        subject: string;
        startTime: string;
        endTime: string;
        attendees?: string;
        body?: string;
        location?: string;
      };
      if (!body.subject || !body.startTime || !body.endTime) {
        return c.json(err('Missing required fields: subject, startTime, endTime'), 400);
      }

      const attendeeList = body.attendees
        ? body.attendees.split(',').map(e => e.trim()).filter(Boolean)
        : [];

      const event = await deps.msGraph.createEvent({
        subject: body.subject,
        start: body.startTime,
        end: body.endTime,
        location: body.location,
        body: body.body,
        attendees: attendeeList.length > 0 ? { required: attendeeList } : undefined,
      });
      return c.json(ok(event), 201);
    } catch (e) {
      return c.json(err('Failed to create event', 500), 500);
    }
  });

  // POST /calendar/events/:id/respond — accept/tentative/decline
  app.post('/events/:id/respond', async (c) => {
    if (!deps.msGraph) return c.json(err('MS Graph not configured', 503), 503);
    try {
      const body = await c.req.json() as { response: 'accept' | 'tentative' | 'decline' };
      if (!body.response) {
        return c.json(err('Missing required field: response'), 400);
      }
      await deps.msGraph.respondToEvent(c.req.param('id'), body.response);
      return c.json(ok({ responded: true }));
    } catch (e) {
      return c.json(err('Failed to respond to event', 500), 500);
    }
  });

  return app;
}
