import type { Tool } from '../types';

const stub = async (): Promise<never> => {
  throw new Error('Not implemented — wire to integration client');
};

export const calendarTools: Tool[] = [
  {
    name: 'calendar.getEvents',
    description: 'Get upcoming calendar events from Outlook',
    category: 'calendar',
    parameters: {
      startDate: { type: 'string', description: 'Start date (ISO 8601)', required: true },
      endDate: { type: 'string', description: 'End date (ISO 8601)', required: true },
      maxResults: { type: 'number', description: 'Max events to return (default 20)' },
    },
    permissions: ['calendar:read'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'calendar.createEvent',
    description: 'Create a new calendar event',
    category: 'calendar',
    parameters: {
      subject: { type: 'string', description: 'Event subject/title', required: true },
      startTime: { type: 'string', description: 'Start time (ISO 8601)', required: true },
      endTime: { type: 'string', description: 'End time (ISO 8601)', required: true },
      attendees: { type: 'string', description: 'Attendee email addresses, comma-separated' },
      body: { type: 'string', description: 'Event body/description' },
      location: { type: 'string', description: 'Event location' },
    },
    permissions: ['calendar:write'],
    enabled: true,
    execute: stub,
  },
  {
    name: 'calendar.findMeetingTimes',
    description: 'Find available meeting times for a set of attendees',
    category: 'calendar',
    parameters: {
      attendees: { type: 'string', description: 'Attendee email addresses, comma-separated', required: true },
      durationMinutes: { type: 'number', description: 'Meeting duration in minutes', required: true },
      startDate: { type: 'string', description: 'Search window start (ISO 8601)' },
      endDate: { type: 'string', description: 'Search window end (ISO 8601)' },
    },
    permissions: ['calendar:read'],
    enabled: true,
    execute: stub,
  },
];
