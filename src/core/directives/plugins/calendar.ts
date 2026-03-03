import type { DirectivePlugin } from '../types';

/**
 * Calendar directives — create, respond to, and cancel calendar events.
 *
 * Directive formats:
 *   CALENDAR CREATE: <subject> | <start> | <end> | <attendees>
 *   CALENDAR RESPOND: <eventId> | <response>
 *   CALENDAR CANCEL: <eventId> | <reason>
 */

const calendarCreate: DirectivePlugin = {
  name: 'calendar-create',
  pattern: /^CALENDAR CREATE:\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+?)(?:\s*\|\s*(.+))?$/m,
  description: 'Create a new calendar event with subject, start, end, and optional attendees',
  riskLevel: 'medium',
  async execute(match, context) {
    const subject = match[1].trim();
    const start = match[2].trim();
    const end = match[3].trim();
    const attendeesRaw = match[4]?.trim() ?? '';

    const attendees = attendeesRaw
      ? attendeesRaw.split(',').map((a) => a.trim()).filter(Boolean)
      : [];

    context.observe(
      `Creating calendar event: "${subject}" (${start} – ${end})`,
      JSON.stringify({ subject, start, end, attendees }),
      'User requested calendar event creation via directive',
    );

    const tool = context.tools.get('calendar.createEvent');
    if (!tool) return 'Error: calendar.createEvent tool not available';

    const result = await tool.execute({
      subject,
      start,
      end,
      attendees: attendees.length > 0 ? { required: attendees } : undefined,
      isMeeting: attendees.length > 0,
    });
    const eventId = typeof result === 'object' && result !== null && 'entryId' in result
      ? (result as { entryId: string }).entryId
      : '';
    return `Calendar event created: "${subject}" from ${start} to ${end}${attendees.length > 0 ? ` with ${attendees.join(', ')}` : ''}${eventId ? ` (ID: ${eventId})` : ''}`;
  },
};

const calendarRespond: DirectivePlugin = {
  name: 'calendar-respond',
  pattern: /^CALENDAR RESPOND:\s*(.+?)\s*\|\s*(accept|tentative|decline)$/mi,
  description: 'Respond to a calendar invitation (accept, tentative, or decline)',
  riskLevel: 'medium',
  async execute(match, context) {
    const eventId = match[1].trim();
    const response = match[2].trim().toLowerCase() as 'accept' | 'tentative' | 'decline';

    context.observe(
      `Responding to calendar event ${eventId}: ${response}`,
      JSON.stringify({ eventId, response }),
      'User requested calendar response via directive',
    );

    const tool = context.tools.get('calendar.respondToEvent');
    if (!tool) return 'Error: calendar.respondToEvent tool not available';

    await tool.execute({ eventId, response });
    return `Calendar event ${eventId} — responded: ${response}`;
  },
};

const calendarCancel: DirectivePlugin = {
  name: 'calendar-cancel',
  pattern: /^CALENDAR CANCEL:\s*(.+?)(?:\s*\|\s*(.+))?$/m,
  description: 'Cancel a calendar event with an optional reason',
  riskLevel: 'high',
  async execute(match, context) {
    const eventId = match[1].trim();
    const reason = match[2]?.trim() ?? '';

    context.observe(
      `Cancelling calendar event ${eventId}`,
      JSON.stringify({ eventId, reason }),
      'User requested calendar cancellation via directive',
    );

    const tool = context.tools.get('calendar.cancelEvent');
    if (!tool) return 'Error: calendar.cancelEvent tool not available';

    await tool.execute({ eventId, reason });
    return `Calendar event ${eventId} cancelled${reason ? `: ${reason}` : ''}`;
  },
};

export const calendarPlugins: DirectivePlugin[] = [calendarCreate, calendarRespond, calendarCancel];
