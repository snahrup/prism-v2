/**
 * CalendarView -- Outlook Calendar integration via COM bridge.
 *
 * Ported from Prism v1 with Claude Cowork design system.
 * Provides Day, Week, and Agenda views of calendar events,
 * meeting response actions, event creation with availability checking.
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { CalendarEvent, CalendarCreateRequest, BusyStatus } from '../../shared/types';
import {
  Calendar, Clock, MapPin, Users, Plus, ArrowLeft,
  ChevronLeft, ChevronRight, Loader2, Video, RefreshCw,
} from 'lucide-react';

// ── Types ────────────────────────────────────────────────

interface FreeBusySlot {
  start: string;
  end: string;
  status: BusyStatus;
}

interface AvailabilityResult {
  contact: { name: string; email: string };
  dateRange: { start: string; end: string };
  slotDuration: number;
  freeSlots: FreeBusySlot[];
  busySlots: FreeBusySlot[];
}

interface Props {
  onBack: () => void;
}

// ── Constants ────────────────────────────────────────────────

type ViewMode = 'agenda' | 'day' | 'week';

const BUSY_STATUS_CONFIG: Record<string, { label: string; color: string; bg: string }> = {
  free:               { label: 'Free',       color: 'var(--accent-success)',  bg: 'rgba(107, 143, 113, 0.12)' },
  busy:               { label: 'Busy',       color: 'var(--accent-error)',    bg: 'rgba(184, 92, 92, 0.12)' },
  tentative:          { label: 'Tentative',  color: 'var(--accent-warning)',  bg: 'rgba(196, 148, 75, 0.12)' },
  oof:                { label: 'OOF',        color: '#8B6B9A',               bg: 'rgba(139, 107, 154, 0.12)' },
  'working-elsewhere': { label: 'Remote',    color: 'var(--accent-info)',     bg: 'rgba(123, 143, 161, 0.12)' },
};

const RESPONSE_CONFIG: Record<string, { label: string; color: string }> = {
  accepted:  { label: 'Accepted',    color: 'var(--accent-success)' },
  tentative: { label: 'Tentative',   color: 'var(--accent-warning)' },
  declined:  { label: 'Declined',    color: 'var(--accent-error)' },
  organized: { label: 'Organizer',   color: 'var(--accent-info)' },
  none:      { label: 'No Response', color: 'var(--text-tertiary)' },
};

const DAY_HOURS = Array.from({ length: 11 }, (_, i) => i + 8);
const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// ── Helpers ──────────────────────────────────────────────────

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatDate(date: Date): string {
  return date.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
}

function formatShortDate(date: Date): string {
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

function getMonday(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

function toLocalISOString(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function groupEventsByDate(events: CalendarEvent[]): Map<string, CalendarEvent[]> {
  const map = new Map<string, CalendarEvent[]>();
  for (const ev of events) {
    const key = startOfDay(new Date(ev.start)).toISOString();
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(ev);
  }
  for (const [, group] of map) {
    group.sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
  }
  return map;
}

// ── Component ────────────────────────────────────────────────

export default function CalendarView({ onBack }: Props) {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [upcoming, setUpcoming] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>('agenda');
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [showCreate, setShowCreate] = useState(false);
  const [comStatus, setComStatus] = useState<'connected' | 'disconnected' | 'unknown'>('unknown');
  const [actionLoading, setActionLoading] = useState<Set<string>>(new Set());

  // Create form state
  const [createSubject, setCreateSubject] = useState('');
  const [createLocation, setCreateLocation] = useState('');
  const [createStart, setCreateStart] = useState('');
  const [createEnd, setCreateEnd] = useState('');
  const [createBody, setCreateBody] = useState('');
  const [createAttendees, setCreateAttendees] = useState('');
  const [creating, setCreating] = useState(false);

  // ── Unmount guard ──────────────────────────────────────────────
  const mountedRef = useRef(true);
  useEffect(() => {
    return () => { mountedRef.current = false; };
  }, []);

  // ── Data loading ─────────────────────────────────────────────

  // NOTE: window.prism.calendar is not yet wired in preload/ipc-bridge.
  // Using optional chaining throughout to prevent crashes until backend is ready.
  const cal = (window as any).prism?.calendar;

  const loadEvents = useCallback(async () => {
    if (!cal?.getEvents) { setLoading(false); return; }
    try {
      let start: Date, end: Date;
      if (viewMode === 'day') { start = startOfDay(selectedDate); end = addDays(start, 1); }
      else if (viewMode === 'week') { start = getMonday(selectedDate); end = addDays(start, 7); }
      else { start = startOfDay(selectedDate); end = addDays(start, 14); }
      const result = await cal.getEvents(start.toISOString(), end.toISOString());
      if (!mountedRef.current) return;
      setEvents(result || []);
      setComStatus('connected');
    } catch {
      if (!mountedRef.current) return;
      setComStatus('disconnected');
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [cal, viewMode, selectedDate]);

  const loadUpcoming = useCallback(async () => {
    if (!cal?.getUpcoming) return;
    try {
      const result = await cal.getUpcoming(3);
      if (!mountedRef.current) return;
      setUpcoming(result || []);
    } catch { /* swallow — calendar may be unavailable */ }
  }, [cal]);

  useEffect(() => { setLoading(true); loadEvents(); }, [loadEvents]);
  useEffect(() => { loadUpcoming(); }, [loadUpcoming]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([loadEvents(), loadUpcoming()]);
    if (mountedRef.current) setRefreshing(false);
  }, [loadEvents, loadUpcoming]);

  // ── Navigation ───────────────────────────────────────────────

  const navigateBack = useCallback(() => {
    setSelectedDate((prev) => {
      if (viewMode === 'day') return addDays(prev, -1);
      if (viewMode === 'week') return addDays(prev, -7);
      return addDays(prev, -14);
    });
  }, [viewMode]);

  const navigateForward = useCallback(() => {
    setSelectedDate((prev) => {
      if (viewMode === 'day') return addDays(prev, 1);
      if (viewMode === 'week') return addDays(prev, 7);
      return addDays(prev, 14);
    });
  }, [viewMode]);

  const goToToday = useCallback(() => setSelectedDate(new Date()), []);

  // ── Meeting response ─────────────────────────────────────────

  const respondToMeeting = useCallback(async (entryId: string, response: 'accept' | 'tentative' | 'decline') => {
    if (!cal?.respondToMeeting) return;
    setActionLoading((prev) => new Set(prev).add(entryId));
    try {
      await cal.respondToMeeting(entryId, response);
      await loadEvents();
    } catch (err) {
      console.error('[CalendarView] Respond failed:', err);
    } finally {
      if (mountedRef.current) {
        setActionLoading((prev) => { const next = new Set(prev); next.delete(entryId); return next; });
      }
    }
  }, [cal, loadEvents]);

  // ── Create event ─────────────────────────────────────────────

  const handleCreate = useCallback(async () => {
    if (!createSubject.trim() || !createStart || !createEnd || !cal?.createEvent) return;
    setCreating(true);
    try {
      const req: CalendarCreateRequest = {
        subject: createSubject.trim(),
        start: new Date(createStart).toISOString(),
        end: new Date(createEnd).toISOString(),
        location: createLocation.trim() || undefined,
        body: createBody.trim() || undefined,
      };
      if (createAttendees.trim()) {
        const emails = createAttendees.split(',').map((e) => e.trim()).filter(Boolean);
        if (emails.length > 0) { req.attendees = { required: emails }; req.isMeeting = true; }
      }
      await cal.createEvent(req);
      if (!mountedRef.current) return;
      setCreateSubject(''); setCreateLocation(''); setCreateStart('');
      setCreateEnd(''); setCreateBody(''); setCreateAttendees('');
      setShowCreate(false);
      await Promise.all([loadEvents(), loadUpcoming()]);
    } catch (err) {
      console.error('[CalendarView] Create failed:', err);
    } finally {
      if (mountedRef.current) setCreating(false);
    }
  }, [cal, createSubject, createLocation, createStart, createEnd, createBody, createAttendees, loadEvents, loadUpcoming]);

  // ── Computed data ────────────────────────────────────────────

  const groupedEvents = useMemo(() => groupEventsByDate(events), [events]);
  const sortedDateKeys = useMemo(() => Array.from(groupedEvents.keys()).sort((a, b) => new Date(a).getTime() - new Date(b).getTime()), [groupedEvents]);
  const weekDates = useMemo(() => {
    const monday = getMonday(selectedDate);
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  }, [selectedDate]);
  const dayEvents = useMemo(() => events.filter((ev) => isSameDay(new Date(ev.start), selectedDate)).sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime()), [events, selectedDate]);

  const headerLabel = useMemo(() => {
    if (viewMode === 'day') return formatDate(selectedDate);
    if (viewMode === 'week') {
      const monday = getMonday(selectedDate);
      return `${formatShortDate(monday)} - ${formatShortDate(addDays(monday, 6))}`;
    }
    return `${formatShortDate(selectedDate)} - ${formatShortDate(addDays(selectedDate, 13))}`;
  }, [viewMode, selectedDate]);

  // ── Render ───────────────────────────────────────────────────

  return (
    <div className="prism-grid-bg flex flex-col gap-4 h-full" style={{ padding: '1.5rem' }}>
      {/* Header with back button */}
      <div className="flex items-center gap-3">
        <button onClick={onBack} style={{ padding: '0.375rem', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}>
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div>
          <h2 style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', margin: 0 }}>Calendar</h2>
          <span style={{ fontSize: '0.6875rem', color: 'var(--text-tertiary)' }}>Outlook Calendar integration</span>
        </div>
      </div>

      {/* Upcoming meetings + COM status */}
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <span style={{ fontSize: '0.5625rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-tertiary)', fontWeight: 600, whiteSpace: 'nowrap' }}>Next up</span>
          {upcoming.length === 0 ? (
            <span style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>No upcoming events</span>
          ) : (
            upcoming.map((ev) => (
              <div key={ev.entryId} className="flex items-center gap-2" style={{
                padding: '0.25rem 0.625rem', borderRadius: 'var(--radius-md)',
                background: 'var(--bg-tertiary)', fontSize: '0.75rem',
              }}>
                <Clock className="w-3 h-3" style={{ color: 'var(--text-tertiary)' }} />
                <span style={{ color: 'var(--text-primary)', fontWeight: 500 }} className="truncate">{ev.subject}</span>
                <span style={{ color: 'var(--text-tertiary)', whiteSpace: 'nowrap' }}>{formatTime(ev.start)}</span>
                <BusyBadge status={ev.busyStatus} />
              </div>
            ))
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="agent-dot" style={{ background: comStatus === 'connected' ? 'var(--accent-success)' : comStatus === 'disconnected' ? 'var(--accent-error)' : 'var(--text-tertiary)', width: '6px', height: '6px' }} />
          <span style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            {comStatus === 'connected' ? 'Connected' : comStatus === 'disconnected' ? 'Offline' : 'Unknown'}
          </span>
        </div>
      </div>

      <div style={{ borderTop: '1px solid var(--border-subtle)' }} />

      {/* Toolbar */}
      <div className="flex items-center gap-3">
        {/* View mode tabs */}
        <div className="flex items-center gap-1">
          {(['agenda', 'day', 'week'] as ViewMode[]).map((mode) => (
            <button
              key={mode}
              onClick={() => setViewMode(mode)}
              style={{
                padding: '0.375rem 0.75rem',
                borderRadius: 'var(--radius-md)',
                fontSize: '0.75rem',
                fontWeight: 500,
                background: viewMode === mode ? 'var(--accent-primary)' : 'var(--bg-tertiary)',
                color: viewMode === mode ? 'var(--text-inverse)' : 'var(--text-secondary)',
                border: 'none',
                cursor: 'pointer',
                transition: 'all var(--duration-fast) var(--ease-default)',
              }}
            >
              {mode.charAt(0).toUpperCase() + mode.slice(1)}
            </button>
          ))}
        </div>

        <div style={{ width: '1px', height: '24px', background: 'var(--border-subtle)' }} />

        {/* Date navigation */}
        <div className="flex items-center gap-1">
          <button onClick={navigateBack} style={{ padding: '0.25rem', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}>
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button onClick={goToToday} style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}>
            Today
          </button>
          <button onClick={navigateForward} style={{ padding: '0.25rem', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <span style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--text-primary)', marginLeft: '0.25rem' }}>{headerLabel}</span>

        <div className="flex-1" />

        <button onClick={handleRefresh} disabled={refreshing} style={{ padding: '0.375rem', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}>
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
        <button
          onClick={() => {
            const now = new Date(); now.setMinutes(0, 0, 0); now.setHours(now.getHours() + 1);
            const end = new Date(now); end.setHours(end.getHours() + 1);
            setCreateStart(toLocalISOString(now)); setCreateEnd(toLocalISOString(end));
            setShowCreate(true);
          }}
          style={{
            display: 'flex', alignItems: 'center', gap: '0.375rem',
            padding: '0.375rem 0.75rem', fontSize: '0.75rem',
            background: 'var(--accent-primary)', color: 'var(--text-inverse)',
            borderRadius: 'var(--radius-md)', border: 'none', cursor: 'pointer',
          }}
        >
          <Plus className="w-3.5 h-3.5" /> New Event
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 min-h-0 overflow-y-auto" style={{ paddingRight: '0.5rem' }}>
        {loading ? (
          <div className="flex items-center justify-center py-16" style={{ color: 'var(--text-secondary)', fontSize: '0.8125rem' }}>
            <Loader2 className="w-5 h-5 animate-spin" style={{ marginRight: '0.5rem' }} /> Loading calendar...
          </div>
        ) : (
          <>
            {viewMode === 'agenda' && <AgendaView groupedEvents={groupedEvents} sortedDateKeys={sortedDateKeys} actionLoading={actionLoading} onRespond={respondToMeeting} />}
            {viewMode === 'day' && <DayView events={dayEvents} date={selectedDate} actionLoading={actionLoading} onRespond={respondToMeeting} />}
            {viewMode === 'week' && <WeekView events={events} weekDates={weekDates} onSelectDay={(date) => { setSelectedDate(date); setViewMode('day'); }} />}
          </>
        )}
      </div>

      {/* Create event form */}
      {showCreate && (
        <div className="prism-panel shrink-0" style={{ padding: '1.25rem' }}>
          <div className="flex items-center gap-2" style={{ marginBottom: '0.75rem' }}>
            <Calendar className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
            <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)' }}>New Event</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
            <input placeholder="Subject" value={createSubject} onChange={(e) => setCreateSubject(e.target.value)} style={inputStyle()} className="col-span-2" />
            <input placeholder="Location" value={createLocation} onChange={(e) => setCreateLocation(e.target.value)} style={inputStyle()} className="col-span-2" />
            <div>
              <label style={labelStyle()}>Start</label>
              <input type="datetime-local" value={createStart} onChange={(e) => setCreateStart(e.target.value)} style={inputStyle()} />
            </div>
            <div>
              <label style={labelStyle()}>End</label>
              <input type="datetime-local" value={createEnd} onChange={(e) => setCreateEnd(e.target.value)} style={inputStyle()} />
            </div>
            <textarea placeholder="Description (optional)" value={createBody} onChange={(e) => setCreateBody(e.target.value)} style={{ ...inputStyle(), minHeight: '60px', gridColumn: 'span 2', resize: 'vertical' }} />
            <input placeholder="Attendees (comma-separated emails)" value={createAttendees} onChange={(e) => setCreateAttendees(e.target.value)} style={inputStyle()} className="col-span-2" />
          </div>
          <div className="flex gap-2" style={{ paddingTop: '0.75rem', borderTop: '1px solid var(--border-subtle)', marginTop: '0.75rem' }}>
            <button onClick={handleCreate} disabled={creating || !createSubject.trim() || !createStart || !createEnd} style={{
              flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.375rem',
              padding: '0.5rem', fontSize: '0.75rem', borderRadius: 'var(--radius-md)',
              background: 'var(--accent-primary)', color: 'var(--text-inverse)',
              border: 'none', cursor: 'pointer', opacity: creating ? 0.6 : 1,
            }}>
              {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              {creating ? 'Creating...' : 'Create Event'}
            </button>
            <button onClick={() => setShowCreate(false)} disabled={creating} style={{
              padding: '0.5rem 0.75rem', fontSize: '0.75rem', borderRadius: 'var(--radius-md)',
              background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)',
            }}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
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

function labelStyle(): React.CSSProperties {
  return {
    display: 'block',
    fontSize: '0.5625rem',
    textTransform: 'uppercase' as const,
    letterSpacing: '0.05em',
    color: 'var(--text-tertiary)',
    fontWeight: 500,
    marginBottom: '0.25rem',
  };
}

// ── Sub-components ───────────────────────────────────────────

function BusyBadge({ status }: { status: string }) {
  const cfg = BUSY_STATUS_CONFIG[status] || BUSY_STATUS_CONFIG.busy;
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center',
      padding: '0.125rem 0.375rem',
      borderRadius: 'var(--radius-sm)',
      fontSize: '0.5625rem', fontWeight: 500,
      background: cfg.bg, color: cfg.color,
    }}>
      {cfg.label}
    </span>
  );
}

function ResponseBadge({ status }: { status: string }) {
  const cfg = RESPONSE_CONFIG[status] || RESPONSE_CONFIG.none;
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center',
      padding: '0.125rem 0.375rem',
      borderRadius: 'var(--radius-sm)',
      fontSize: '0.5625rem', fontWeight: 500,
      border: '1px solid var(--border-subtle)',
      color: cfg.color,
    }}>
      {cfg.label}
    </span>
  );
}

// ── Agenda View ──────────────────────────────────────────────

function AgendaView({
  groupedEvents, sortedDateKeys, actionLoading, onRespond,
}: {
  groupedEvents: Map<string, CalendarEvent[]>;
  sortedDateKeys: string[];
  actionLoading: Set<string>;
  onRespond: (entryId: string, response: 'accept' | 'tentative' | 'decline') => void;
}) {
  if (sortedDateKeys.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16" style={{ color: 'var(--text-tertiary)' }}>
        <Calendar className="w-10 h-10" style={{ opacity: 0.1, marginBottom: '0.75rem' }} />
        <h4 style={{ fontSize: '0.8125rem', fontWeight: 500, color: 'var(--text-secondary)' }}>No events in range</h4>
        <p style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', marginTop: '0.25rem' }}>Try navigating to a different date range.</p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {sortedDateKeys.map((dateKey) => {
        const date = new Date(dateKey);
        const eventsForDay = groupedEvents.get(dateKey)!;
        const isToday = isSameDay(date, new Date());

        return (
          <div key={dateKey} style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <div className="flex items-center gap-2">
              <span style={{ fontSize: '0.75rem', fontWeight: 600, color: isToday ? 'var(--accent-primary)' : 'var(--text-tertiary)' }}>
                {isToday ? 'Today' : formatDate(date)}
              </span>
              {isToday && <span style={{ fontSize: '0.5625rem', color: 'var(--accent-primary)', fontWeight: 500 }}>{formatShortDate(date)}</span>}
              <span style={{ fontSize: '0.5625rem', background: 'var(--bg-tertiary)', borderRadius: 'var(--radius-sm)', padding: '0rem 0.375rem', color: 'var(--text-tertiary)' }}>
                {eventsForDay.length}
              </span>
            </div>
            {eventsForDay.map((ev) => (
              <EventCard key={ev.entryId} event={ev} isActionLoading={actionLoading.has(ev.entryId)} onRespond={onRespond} />
            ))}
          </div>
        );
      })}
    </div>
  );
}

// ── Event Card ───────────────────────────────────────────────

function EventCard({
  event, isActionLoading, onRespond,
}: {
  event: CalendarEvent;
  isActionLoading: boolean;
  onRespond: (entryId: string, response: 'accept' | 'tentative' | 'decline') => void;
}) {
  return (
    <div className="prism-card" style={{ padding: '1rem' }}>
      {/* Top row: time + badges */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex items-center gap-1.5" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
          <Clock className="w-3 h-3" />
          {event.allDayEvent ? <span>All Day</span> : <span>{formatTime(event.start)} - {formatTime(event.end)}</span>}
        </div>
        <BusyBadge status={event.busyStatus} />
        <ResponseBadge status={event.responseStatus} />
        {event.isRecurring && (
          <span style={{ fontSize: '0.5625rem', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)', padding: '0rem 0.375rem', color: 'var(--text-tertiary)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
            <RefreshCw className="w-2.5 h-2.5" /> Recurring
          </span>
        )}
        {event.meetingStatus === 'canceled' && (
          <span style={{ fontSize: '0.5625rem', background: 'rgba(184, 92, 92, 0.12)', color: 'var(--accent-error)', borderRadius: 'var(--radius-sm)', padding: '0rem 0.375rem' }}>
            Cancelled
          </span>
        )}
      </div>

      {/* Subject */}
      <h3 style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-primary)', marginTop: '0.5rem' }}>{event.subject}</h3>

      {/* Location */}
      {event.location && (
        <div className="flex items-center gap-1.5" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
          {event.location.toLowerCase().includes('teams') || event.location.toLowerCase().includes('zoom') || event.location.toLowerCase().includes('meet') ? (
            <Video className="w-3 h-3 shrink-0" style={{ color: 'var(--accent-info)' }} />
          ) : (
            <MapPin className="w-3 h-3 shrink-0" />
          )}
          <span className="truncate">{event.location}</span>
        </div>
      )}

      {/* Attendees */}
      {event.attendees?.length > 0 && (
        <div className="flex items-center gap-1.5" style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
          <Users className="w-3 h-3 shrink-0" />
          <span>{event.attendees.length} attendee{event.attendees.length !== 1 ? 's' : ''}</span>
          <span style={{ color: 'var(--text-tertiary)' }}>({event.attendees.filter((a) => a.type === 'required').length} required)</span>
        </div>
      )}

      {/* Organizer */}
      <div style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)', marginTop: '0.25rem' }}>
        Organized by <span style={{ color: 'var(--text-secondary)' }}>{event.organizer}</span>
      </div>

      {/* Response buttons */}
      {event.meetingStatus === 'received' && event.responseStatus !== 'organized' && (
        <div className="flex gap-2" style={{ paddingTop: '0.5rem', marginTop: '0.5rem', borderTop: '1px solid var(--border-subtle)' }}>
          {(['accept', 'tentative', 'decline'] as const).map((action) => (
            <button
              key={action}
              onClick={() => onRespond(event.entryId, action)}
              disabled={isActionLoading}
              style={{
                flex: 1, padding: '0.375rem', fontSize: '0.75rem',
                borderRadius: 'var(--radius-sm)', border: 'none', cursor: 'pointer',
                fontWeight: 500,
                background: action === 'accept' ? 'var(--accent-success)' : action === 'decline' ? 'var(--accent-error)' : 'var(--bg-tertiary)',
                color: action === 'tentative' ? 'var(--text-primary)' : 'var(--text-inverse)',
                opacity: isActionLoading ? 0.6 : 1,
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.25rem',
              }}
            >
              {isActionLoading && <Loader2 className="w-3 h-3 animate-spin" />}
              {action.charAt(0).toUpperCase() + action.slice(1)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Day View ─────────────────────────────────────────────────

function DayView({ events, date, actionLoading, onRespond }: {
  events: CalendarEvent[]; date: Date;
  actionLoading: Set<string>;
  onRespond: (entryId: string, response: 'accept' | 'tentative' | 'decline') => void;
}) {
  const allDayEvents = events.filter((ev) => ev.allDayEvent);
  const timedEvents = events.filter((ev) => !ev.allDayEvent);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      {allDayEvents.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.375rem' }}>
          <span style={labelStyle()}>All Day</span>
          {allDayEvents.map((ev) => (
            <EventCard key={ev.entryId} event={ev} isActionLoading={actionLoading.has(ev.entryId)} onRespond={onRespond} />
          ))}
          <div style={{ borderTop: '1px solid var(--border-subtle)', marginTop: '0.25rem' }} />
        </div>
      )}

      {/* Timeline grid */}
      <div style={{ position: 'relative' }}>
        {DAY_HOURS.map((hour) => {
          const hourEvents = timedEvents.filter((ev) => new Date(ev.start).getHours() === hour);
          return (
            <div key={hour} className="flex" style={{ minHeight: '56px', borderBottom: '1px solid var(--border-subtle)' }}>
              <div style={{ width: '4rem', flexShrink: 0, paddingRight: '0.5rem', paddingTop: '0.25rem', textAlign: 'right' }}>
                <span className="mono-text" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)' }}>
                  {hour === 0 ? '12 AM' : hour < 12 ? `${hour} AM` : hour === 12 ? '12 PM' : `${hour - 12} PM`}
                </span>
              </div>
              <div style={{ flex: 1, paddingLeft: '0.75rem', borderLeft: '1px solid var(--border-subtle)', padding: '0.25rem 0 0.25rem 0.75rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                {hourEvents.map((ev) => {
                  const busyCfg = BUSY_STATUS_CONFIG[ev.busyStatus] || BUSY_STATUS_CONFIG.busy;
                  return (
                    <div key={ev.entryId} style={{
                      borderRadius: 'var(--radius-md)',
                      padding: '0.375rem 0.625rem',
                      background: busyCfg.bg,
                      border: `1px solid ${busyCfg.color}25`,
                      minHeight: `${Math.max(28, (ev.duration / 60) * 48)}px`,
                    }}>
                      <div style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-primary)' }} className="truncate">{ev.subject}</div>
                      {ev.location && (
                        <div className="flex items-center gap-1" style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)', marginTop: '0.125rem' }}>
                          <MapPin className="w-2.5 h-2.5" /> <span className="truncate">{ev.location}</span>
                        </div>
                      )}
                      <div style={{ fontSize: '0.625rem', color: 'var(--text-tertiary)', marginTop: '0.125rem' }}>
                        {formatTime(ev.start)} - {formatTime(ev.end)}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Week View ────────────────────────────────────────────────

function WeekView({ events, weekDates, onSelectDay }: {
  events: CalendarEvent[]; weekDates: Date[];
  onSelectDay: (date: Date) => void;
}) {
  const today = new Date();

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '0.25rem', minHeight: 'calc(100vh - 260px)' }}>
      {/* Column headers */}
      {weekDates.map((date, i) => {
        const isToday = isSameDay(date, today);
        return (
          <button key={i} onClick={() => onSelectDay(date)} style={{
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.125rem',
            padding: '0.5rem', borderRadius: 'var(--radius-md)', border: 'none', cursor: 'pointer',
            background: isToday ? 'var(--accent-primary-muted)' : 'transparent',
          }}>
            <span style={{ fontSize: '0.5625rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-tertiary)', fontWeight: 500 }}>{WEEK_DAYS[i]}</span>
            <span style={{ fontSize: '0.8125rem', fontWeight: 600, color: isToday ? 'var(--accent-primary)' : 'var(--text-primary)' }}>{date.getDate()}</span>
          </button>
        );
      })}

      {/* Day columns */}
      {weekDates.map((date, i) => {
        const dayEvs = events.filter((ev) => isSameDay(new Date(ev.start), date)).sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
        const isToday = isSameDay(date, today);
        return (
          <div key={`col-${i}`} onClick={() => onSelectDay(date)} style={{
            borderRadius: 'var(--radius-md)',
            border: isToday ? '1px solid rgba(196, 112, 75, 0.2)' : '1px solid var(--border-subtle)',
            background: isToday ? 'var(--accent-primary-muted)' : 'transparent',
            padding: '0.375rem', cursor: 'pointer',
            display: 'flex', flexDirection: 'column', gap: '0.25rem',
            transition: 'border-color var(--duration-fast)',
          }}>
            {dayEvs.length === 0 ? (
              <div className="flex items-center justify-center h-full">
                <span style={{ fontSize: '0.5625rem', color: 'var(--text-tertiary)', opacity: 0.3 }}>-</span>
              </div>
            ) : (
              dayEvs.map((ev) => {
                const busyCfg = BUSY_STATUS_CONFIG[ev.busyStatus] || BUSY_STATUS_CONFIG.busy;
                return (
                  <div key={ev.entryId} style={{
                    borderRadius: 'var(--radius-sm)',
                    padding: '0.25rem 0.5rem',
                    background: busyCfg.bg,
                    border: `1px solid ${busyCfg.color}20`,
                    fontSize: '0.625rem',
                  }} title={`${ev.subject} (${formatTime(ev.start)} - ${formatTime(ev.end)})`}>
                    <div style={{ fontWeight: 500, color: 'var(--text-secondary)' }}>{formatTime(ev.start)}</div>
                    <div style={{ color: 'var(--text-tertiary)' }} className="truncate">{ev.subject}</div>
                  </div>
                );
              })
            )}
          </div>
        );
      })}
    </div>
  );
}
