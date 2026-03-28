/**
 * MS Graph Client — Unified Microsoft 365 integration via Microsoft Graph API.
 *
 * Provides access to:
 * - Outlook Email (read, send, reply)
 * - Calendar (events, create, respond)
 * - Teams (chats, messages, send)
 * - People (contact search)
 *
 * Uses device code / existing token flow for auth.
 * All methods hit real Graph API endpoints with proper error handling and retry.
 */

import type {
  OutlookEmail,
  OutlookDraft,
  OutlookAuthStatus,
  CalendarEvent,
  CalendarAttendee,
  CalendarCreateRequest,
  MeetingResponse,
  BusyStatus,
  TeamsChat,
  TeamsMessage,
} from '@shared/types';

// ── Retry / Rate-Limit Config ───────────────────────────────────

const MAX_RETRIES = 3;
const RETRY_BACKOFF_MS = 1000;
const RETRYABLE_STATUS_CODES = [429, 503, 504];

// ── Types ───────────────────────────────────────────────────────

interface GraphError {
  status: number;
  code: string;
  message: string;
}

// ── Client ──────────────────────────────────────────────────────

export class MSGraphClient {
  private accessToken: string | null = null;
  private userEmail: string | null = null;
  private baseUrl = 'https://graph.microsoft.com/v1.0';

  constructor(private config: { clientId: string; tenantId: string }) {}

  // ── Authentication ──────────────────────────────────────────

  /**
   * Set an existing access token (e.g., from MSAL cache or device code flow).
   * Returns true if the token is valid (can hit /me).
   */
  async authenticate(existingToken?: string): Promise<boolean> {
    if (existingToken) {
      this.accessToken = existingToken;
    }

    if (!this.accessToken) {
      return false;
    }

    try {
      const me = await this.request<{ mail?: string; userPrincipalName?: string }>('/me');
      this.userEmail = me.mail || me.userPrincipalName || null;
      return true;
    } catch {
      this.accessToken = null;
      this.userEmail = null;
      return false;
    }
  }

  getAuthStatus(): OutlookAuthStatus {
    return {
      authenticated: !!this.accessToken,
      userEmail: this.userEmail || '',
      error: this.accessToken ? undefined : 'Not authenticated — call authenticate() with a valid token',
    };
  }

  // ── Email ─────────────────────────────────────────────────────

  /**
   * Fetch emails from the user's mailbox.
   * Defaults to Inbox, top 25, all messages.
   */
  async getEmails(options?: {
    folder?: string;
    top?: number;
    unreadOnly?: boolean;
    search?: string;
  }): Promise<OutlookEmail[]> {
    const folder = options?.folder || 'inbox';
    const top = options?.top || 25;
    const filter = options?.unreadOnly ? '&$filter=isRead eq false' : '';
    const search = options?.search ? `&$search="${encodeURIComponent(options.search)}"` : '';

    const data = await this.request<{ value: any[] }>(
      `/me/mailFolders/${folder}/messages?$top=${top}&$orderby=receivedDateTime desc&$select=id,subject,from,toRecipients,ccRecipients,bodyPreview,body,receivedDateTime,isRead,hasAttachments,importance,flag,conversationId,parentFolderId,webLink${filter}${search}`
    );

    return (data.value || []).map((m: any) => this.mapEmail(m));
  }

  /**
   * Send an email from the authenticated user.
   */
  async sendEmail(draft: OutlookDraft): Promise<void> {
    const message: any = {
      subject: draft.subject,
      body: {
        contentType: draft.bodyType === 'html' ? 'HTML' : 'Text',
        content: draft.body,
      },
      toRecipients: draft.toRecipients.map((addr) => ({
        emailAddress: { address: addr },
      })),
    };

    if (draft.ccRecipients?.length) {
      message.ccRecipients = draft.ccRecipients.map((addr) => ({
        emailAddress: { address: addr },
      }));
    }

    if (draft.importance) {
      message.importance = draft.importance;
    }

    await this.request('/me/sendMail', {
      method: 'POST',
      body: JSON.stringify({ message, saveToSentItems: true }),
    });
  }

  /**
   * Get a single email message by ID.
   */
  async getMessage(messageId: string): Promise<OutlookEmail> {
    const data = await this.request<any>(
      `/me/messages/${messageId}?$select=id,subject,bodyPreview,body,from,toRecipients,ccRecipients,receivedDateTime,isRead,hasAttachments,importance,flag`
    );
    return this.mapEmail(data);
  }

  /**
   * Reply to an existing email. Set replyAll=true to reply to all recipients.
   */
  async replyToEmail(messageId: string, body: string, replyAll?: boolean): Promise<void> {
    const endpoint = replyAll ? 'replyAll' : 'reply';
    await this.request(`/me/messages/${messageId}/${endpoint}`, {
      method: 'POST',
      body: JSON.stringify({
        comment: body,
      }),
    });
  }

  // ── Calendar ──────────────────────────────────────────────────

  /**
   * Fetch calendar events within a date range.
   * Defaults to today through 7 days out, top 50.
   */
  async getEvents(options?: {
    startDate?: string;
    endDate?: string;
    top?: number;
  }): Promise<CalendarEvent[]> {
    const now = new Date();
    const startDate = options?.startDate || now.toISOString();
    const endDate =
      options?.endDate || new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const top = options?.top || 50;

    const data = await this.request<{ value: any[] }>(
      `/me/calendarView?startDateTime=${encodeURIComponent(startDate)}&endDateTime=${encodeURIComponent(endDate)}&$top=${top}&$orderby=start/dateTime&$select=id,subject,start,end,location,body,organizer,showAs,isRecurring,isAllDay,type,responseStatus,attendees,categories,reminderMinutesBeforeStart`
    );

    return (data.value || []).map((e: any) => this.mapCalendarEvent(e));
  }

  /**
   * Create a new calendar event.
   */
  async createEvent(event: CalendarCreateRequest): Promise<CalendarEvent> {
    const body: any = {
      subject: event.subject,
      start: { dateTime: event.start, timeZone: 'UTC' },
      end: { dateTime: event.end, timeZone: 'UTC' },
    };

    if (event.location) {
      body.location = { displayName: event.location };
    }
    if (event.body) {
      body.body = { contentType: 'HTML', content: event.body };
    }
    if (event.busyStatus) {
      body.showAs = this.busyStatusToShowAs(event.busyStatus);
    }
    if (event.reminder !== undefined) {
      body.isReminderOn = event.reminder > 0;
      body.reminderMinutesBeforeStart = event.reminder;
    }
    if (event.categories?.length) {
      body.categories = event.categories;
    }

    // Attendees
    const attendees: any[] = [];
    if (event.attendees?.required) {
      for (const email of event.attendees.required) {
        attendees.push({
          emailAddress: { address: email },
          type: 'required',
        });
      }
    }
    if (event.attendees?.optional) {
      for (const email of event.attendees.optional) {
        attendees.push({
          emailAddress: { address: email },
          type: 'optional',
        });
      }
    }
    if (attendees.length) {
      body.attendees = attendees;
    }

    const raw = await this.request<any>('/me/events', {
      method: 'POST',
      body: JSON.stringify(body),
    });

    return this.mapCalendarEvent(raw);
  }

  /**
   * Respond to a meeting invitation (accept, tentative, decline).
   */
  async respondToEvent(eventId: string, response: MeetingResponse): Promise<void> {
    const endpoint = `/me/events/${eventId}/${response}`;
    await this.request(endpoint, {
      method: 'POST',
      body: JSON.stringify({ sendResponse: true }),
    });
  }

  // ── Teams ─────────────────────────────────────────────────────

  /**
   * Fetch the user's recent chats.
   */
  async getChats(top?: number): Promise<TeamsChat[]> {
    const limit = top || 25;
    const data = await this.request<{ value: any[] }>(
      `/me/chats?$top=${limit}&$orderby=lastMessagePreview/createdDateTime desc&$expand=lastMessagePreview`
    );

    return (data.value || []).map((c: any) => this.mapChat(c));
  }

  /**
   * Fetch messages from a specific chat.
   */
  async getChatMessages(chatId: string, top?: number): Promise<TeamsMessage[]> {
    const limit = top || 50;
    const data = await this.request<{ value: any[] }>(
      `/me/chats/${chatId}/messages?$top=${limit}&$orderby=createdDateTime desc`
    );

    return (data.value || [])
      .filter((m: any) => m.messageType === 'message') // skip system messages
      .map((m: any) => this.mapTeamsMessage(m));
  }

  /**
   * Send a message to a chat.
   */
  async sendChatMessage(chatId: string, content: string): Promise<void> {
    await this.request(`/me/chats/${chatId}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        body: { contentType: 'html', content },
      }),
    });
  }

  // ── People / Contacts ─────────────────────────────────────────

  /**
   * Search for people by name or email using the People API.
   */
  async searchPeople(query: string): Promise<Array<{ name: string; email: string }>> {
    const data = await this.request<{ value: any[] }>(
      `/me/people?$search="${encodeURIComponent(query)}"&$top=10&$select=displayName,scoredEmailAddresses`
    );

    return (data.value || [])
      .filter((p: any) => p.scoredEmailAddresses?.length)
      .map((p: any) => ({
        name: p.displayName || '',
        email: p.scoredEmailAddresses[0]?.address || '',
      }));
  }

  // ── Internal: HTTP Request with Retry ─────────────────────────

  private async request<T = any>(endpoint: string, opts?: RequestInit): Promise<T> {
    if (!this.accessToken) {
      throw this.createError(401, 'NoToken', 'Not authenticated — call authenticate() first');
    }

    const url = `${this.baseUrl}${endpoint}`;
    let lastError: GraphError | null = null;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      if (attempt > 0) {
        const delay = RETRY_BACKOFF_MS * Math.pow(2, attempt - 1);
        await this.sleep(delay);
      }

      try {
        const response = await fetch(url, {
          ...opts,
          headers: {
            Authorization: `Bearer ${this.accessToken}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...(opts?.headers || {}),
          },
        });

        // Rate limited — check Retry-After header (doesn't consume a retry attempt)
        if (response.status === 429) {
          const retryAfter = response.headers.get('Retry-After');
          const waitMs = this.parseRetryAfter(retryAfter, attempt);
          console.warn(`[MSGraph] Rate limited (429). Waiting ${waitMs}ms...`);
          await this.sleep(waitMs);
          attempt--; // Don't consume a retry attempt for rate limits
          continue;
        }

        // Retryable server error (503, 504 only — 429 handled above)
        if (response.status !== 429 && RETRYABLE_STATUS_CODES.includes(response.status) && attempt < MAX_RETRIES) {
          console.warn(`[MSGraph] ${response.status} on ${endpoint}, retry ${attempt + 1}/${MAX_RETRIES}`);
          lastError = this.createError(response.status, 'ServerError', `HTTP ${response.status}`);
          continue;
        }

        // 204 No Content
        if (response.status === 204) {
          return {} as T;
        }

        if (!response.ok) {
          const body = await response.text().catch(() => '');
          let code = 'UnknownError';
          let message = `Graph API ${response.status}: ${body.substring(0, 300)}`;

          try {
            const parsed = JSON.parse(body);
            code = parsed.error?.code || code;
            message = parsed.error?.message || message;
          } catch {
            // body wasn't JSON, use raw text
          }

          throw this.createError(response.status, code, message);
        }

        return (await response.json()) as T;
      } catch (err: any) {
        // If it's our own GraphError, re-throw (unless retryable)
        if (err.code && !RETRYABLE_STATUS_CODES.includes(err.status)) {
          throw err;
        }
        lastError = err;
        if (attempt === MAX_RETRIES) throw err;
      }
    }

    throw lastError || this.createError(500, 'RetryExhausted', 'All retry attempts failed');
  }

  // ── Internal: Mappers ─────────────────────────────────────────

  private mapEmail(m: any): OutlookEmail {
    return {
      id: m.id,
      subject: m.subject || '(no subject)',
      from: {
        name: m.from?.emailAddress?.name || '',
        address: m.from?.emailAddress?.address || '',
      },
      toRecipients: (m.toRecipients || []).map((r: any) => ({
        name: r.emailAddress?.name || '',
        address: r.emailAddress?.address || '',
      })),
      ccRecipients: (m.ccRecipients || []).map((r: any) => ({
        name: r.emailAddress?.name || '',
        address: r.emailAddress?.address || '',
      })),
      bodyPreview: m.bodyPreview || '',
      body: {
        contentType: m.body?.contentType || 'text',
        content: m.body?.content || '',
      },
      receivedDateTime: m.receivedDateTime || '',
      isRead: m.isRead ?? true,
      hasAttachments: m.hasAttachments ?? false,
      importance: m.importance || 'normal',
      flag: { flagStatus: m.flag?.flagStatus || 'notFlagged' },
      conversationId: m.conversationId || '',
      parentFolderId: m.parentFolderId || '',
      webLink: m.webLink || '',
    };
  }

  private mapCalendarEvent(e: any): CalendarEvent {
    const startDt = e.start?.dateTime || '';
    const endDt = e.end?.dateTime || '';
    const startMs = startDt ? new Date(startDt).getTime() : 0;
    const endMs = endDt ? new Date(endDt).getTime() : 0;
    const durationMinutes = startMs && endMs ? Math.round((endMs - startMs) / 60000) : 0;

    return {
      entryId: e.id || '',
      subject: e.subject || '(no subject)',
      start: startDt,
      end: endDt,
      duration: durationMinutes,
      location: e.location?.displayName || '',
      body: e.body?.content || '',
      organizer: e.organizer?.emailAddress?.name || e.organizer?.emailAddress?.address || '',
      busyStatus: this.showAsToBusyStatus(e.showAs),
      isRecurring: e.isRecurring ?? false,
      allDayEvent: e.isAllDay ?? false,
      meetingStatus: this.mapMeetingStatus(e.type, e.responseStatus?.response),
      responseStatus: this.mapResponseStatus(e.responseStatus?.response),
      attendees: (e.attendees || []).map((a: any) => this.mapAttendee(a)),
      categories: e.categories || [],
      reminder: e.reminderMinutesBeforeStart ?? 15,
    };
  }

  private mapAttendee(a: any): CalendarAttendee {
    return {
      name: a.emailAddress?.name || '',
      email: a.emailAddress?.address || '',
      type: a.type === 'optional' ? 'optional' : 'required',
      responseStatus: this.mapResponseStatus(a.status?.response),
    };
  }

  private mapChat(c: any): TeamsChat {
    const preview = c.lastMessagePreview;
    return {
      id: c.id || '',
      name: c.topic || c.chatType || 'Chat',
      lastMessage: preview?.body?.content || undefined,
      lastMessageTime: preview?.createdDateTime || undefined,
      unreadCount: undefined, // Graph v1.0 doesn't expose unread count directly
    };
  }

  private mapTeamsMessage(m: any): TeamsMessage {
    return {
      id: m.id || '',
      sender: m.from?.user?.displayName || m.from?.application?.displayName || 'Unknown',
      content: m.body?.content || '',
      timestamp: m.createdDateTime || '',
      isMine: false, // Caller should compare sender to current user if needed
    };
  }

  // ── Internal: Enum Mappers ────────────────────────────────────

  private showAsToBusyStatus(showAs: string | undefined): BusyStatus {
    switch (showAs) {
      case 'free': return 'free';
      case 'tentative': return 'tentative';
      case 'busy': return 'busy';
      case 'oof': return 'oof';
      case 'workingElsewhere': return 'working-elsewhere';
      default: return 'busy';
    }
  }

  private busyStatusToShowAs(status: BusyStatus): string {
    switch (status) {
      case 'free': return 'free';
      case 'tentative': return 'tentative';
      case 'busy': return 'busy';
      case 'oof': return 'oof';
      case 'working-elsewhere': return 'workingElsewhere';
      default: return 'busy';
    }
  }

  private mapMeetingStatus(type: string | undefined, responseStatus?: string): CalendarEvent['meetingStatus'] {
    switch (type) {
      case 'singleInstance':
      case 'occurrence':
      case 'seriesMaster':
      case 'exception':
        // If user is not the organizer and hasn't responded, it's a received invite
        if (responseStatus && responseStatus !== 'organizer' &&
            responseStatus !== 'accepted' && responseStatus !== 'tentativelyAccepted' &&
            responseStatus !== 'declined') {
          return 'received';
        }
        return 'meeting';
      default:
        return 'non-meeting';
    }
  }

  private mapResponseStatus(response: string | undefined): CalendarEvent['responseStatus'] {
    switch (response) {
      case 'organizer': return 'organized';
      case 'tentativelyAccepted': return 'tentative';
      case 'accepted': return 'accepted';
      case 'declined': return 'declined';
      case 'none':
      case 'notResponded':
      default: return 'none';
    }
  }

  // ── Internal: Helpers ─────────────────────────────────────────

  /** Parse Retry-After header (seconds or HTTP-date) into milliseconds. */
  private parseRetryAfter(header: string | null, attempt: number): number {
    if (!header) return RETRY_BACKOFF_MS * Math.pow(2, attempt);
    const seconds = parseInt(header, 10);
    if (!isNaN(seconds)) return seconds * 1000;
    // Try parsing as HTTP-date
    const date = new Date(header);
    if (!isNaN(date.getTime())) {
      const delta = date.getTime() - Date.now();
      return delta > 0 ? delta : RETRY_BACKOFF_MS;
    }
    return RETRY_BACKOFF_MS * Math.pow(2, attempt);
  }

  private createError(status: number, code: string, message: string): GraphError & Error {
    const err = new Error(message) as Error & GraphError;
    err.status = status;
    err.code = code;
    return err;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
