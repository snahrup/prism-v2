/**
 * useMeeting — Meeting lifecycle (prep, active, debrief) and coaching cards.
 *
 * v2 adapter: Subscribes to both agent bus messages and analyst suggestion
 * events to receive meeting-related data. During active meetings, analyst
 * suggestions are transformed into coaching cards.
 *
 * Data flow:
 *   ListenerAgent -> AnalystReport -> ipc-bridge ('analyst:suggestion') -> useMeeting
 *   Bus messages with meeting payload -> ipc-bridge ('agent:message') -> useMeeting
 */
import { useState, useCallback, useEffect, useRef } from 'react';

export interface MeetingCoachingCard {
  id: string;
  type: 'say-this' | 'correction' | 'data' | 'heads-up';
  content: string;
  timestamp: number;
}

const COACHING_CARD_TTL_MS = 8_000;

/** Map analyst suggestion types to coaching card types */
function mapSuggestionType(type: string): MeetingCoachingCard['type'] {
  switch (type) {
    case 'suggest': return 'say-this';
    case 'correction': return 'correction';
    case 'data': return 'data';
    case 'status': return 'heads-up';
    case 'redirect': return 'heads-up';
    default: return 'data';
  }
}

export function useMeeting() {
  const [meetingPhase, setMeetingPhase] = useState<string>('inactive');
  const [meetingPrep, setMeetingPrep] = useState<unknown>(null);
  const [meetingDebrief, setMeetingDebrief] = useState<unknown>(null);
  const [meetingInfo, setMeetingInfo] = useState<unknown>(null);
  const [coachingCards, setCoachingCards] = useState<MeetingCoachingCard[]>([]);
  const [meetingStartedAt, setMeetingStartedAt] = useState<number>(0);
  const cardTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  // Track meeting phase in a ref so event handlers always see the current value
  const meetingPhaseRef = useRef(meetingPhase);
  useEffect(() => { meetingPhaseRef.current = meetingPhase; }, [meetingPhase]);

  /** Schedule auto-dismiss for a coaching card */
  const scheduleCardDismiss = useCallback((cardId: string) => {
    const timer = setTimeout(() => {
      setCoachingCards((prev) => prev.filter((c) => c.id !== cardId));
      cardTimersRef.current.delete(cardId);
    }, COACHING_CARD_TTL_MS);
    cardTimersRef.current.set(cardId, timer);
  }, []);

  // Subscribe to agent bus messages and analyst suggestions
  useEffect(() => {
    const disposers: Array<() => void> = [];

    // 1. Listen for bus messages that carry meeting lifecycle data.
    //    The ipc-bridge forwards bus messages as { msgId, from, to, type, priority, payload, timestamp }.
    //    The `type` field is MessageType ('report', 'request', etc.), and meeting-specific data
    //    would be nested inside `payload`. Also handle the legacy `meeting:*` type format
    //    in case the backend adds dedicated meeting events in the future.
    disposers.push(
      window.prism.agents.onMessage((msg: unknown) => {
        const m = msg as Record<string, unknown>;

        // Legacy format: direct meeting event types (for future backend support)
        if (m.type === 'meeting:phase-change') {
          const phase = m.phase as string;
          setMeetingPhase(phase);
          if (phase === 'active') setMeetingStartedAt(Date.now());
          if (phase !== 'active') {
            setCoachingCards([]);
            for (const timer of cardTimersRef.current.values()) clearTimeout(timer);
            cardTimersRef.current.clear();
          }
        }
        if (m.type === 'meeting:prep-ready') {
          setMeetingPrep(m.prep);
        }
        if (m.type === 'meeting:debrief-complete') {
          setMeetingDebrief(m.debrief);
          setMeetingPhase('debrief-complete');
        }
        if (m.type === 'meeting:coaching-card') {
          const card = m.card as MeetingCoachingCard;
          setCoachingCards((prev) => [...prev.slice(-4), card]);
          scheduleCardDismiss(card.id);
        }
        // v2 format: bus message with payload containing meeting data.
        // Check payload.kind for meeting-related reports from agents.
        if (m.type === 'report' && m.payload) {
          const payload = m.payload as Record<string, unknown>;
          if (payload.kind === 'meeting-phase-change') {
            const phase = payload.phase as string;
            setMeetingPhase(phase);
            if (phase === 'active') setMeetingStartedAt(Date.now());
          }
          if (payload.kind === 'meeting-prep') {
            setMeetingPrep(payload.content);
            setMeetingInfo(payload.meetingInfo);
          }
          if (payload.kind === 'meeting-debrief') {
            setMeetingDebrief(payload.content);
            setMeetingPhase('debrief-complete');
          }
        }
      }),
    );

    // 2. Subscribe to backend meeting phase changes (e.g. triggered by IPC from
    //    other windows or the backend itself). Syncs local state with the
    //    authoritative meeting state in the main process.
    disposers.push(
      window.prism.meeting.onPhaseChange((data) => {
        setMeetingPhase(data.phase);
        if (data.phase === 'active' && data.startedAt) {
          setMeetingStartedAt(data.startedAt);
        }
        if (data.phase !== 'active') {
          setCoachingCards([]);
          for (const timer of cardTimersRef.current.values()) clearTimeout(timer);
          cardTimersRef.current.clear();
        }
      }),
    );

    // 3. Subscribe to analyst suggestions — during active meetings, these contain
    //    coaching output from the ListenerAgent that should be displayed as cards.
    //    The ipc-bridge emits 'analyst:suggestion' with { suggestions: [...], text, ... }
    disposers.push(
      window.prism.analyst.onSuggestion((report: unknown) => {
        // Only transform to coaching cards during active meeting
        if (meetingPhaseRef.current !== 'active') return;

        const r = report as Record<string, unknown>;
        const suggestions = r.suggestions as Array<{ id: string; type: string; content: string }> | undefined;
        if (!Array.isArray(suggestions) || suggestions.length === 0) return;

        const newCards: MeetingCoachingCard[] = suggestions.map((s) => ({
          id: s.id || `cc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          type: mapSuggestionType(s.type),
          content: s.content,
          timestamp: Date.now(),
        }));

        setCoachingCards((prev) => [...prev.slice(-(4 - newCards.length)), ...newCards].slice(-5));
        for (const card of newCards) {
          scheduleCardDismiss(card.id);
        }
      }),
    );

    return () => {
      disposers.forEach((d) => d());
      for (const timer of cardTimersRef.current.values()) clearTimeout(timer);
      cardTimersRef.current.clear();
    };
  }, [scheduleCardDismiss]);

  const handleStartMeeting = useCallback(async (_info?: unknown) => {
    setMeetingPhase('active');
    setMeetingStartedAt(Date.now());

    // Notify the backend so agents (listener, memory) react to the meeting lifecycle
    try {
      await window.prism.meeting.start(_info);
    } catch {
      // Non-critical — local state is already set, backend notification is best-effort
    }

    // Read the meeting_context memory block (which the listener agent writes to)
    // to populate meetingInfo with any existing meeting data.
    try {
      const block = await window.prism.blocks.get('meeting_context');
      if (block) {
        const b = block as { value?: string };
        if (b.value) {
          setMeetingInfo(b.value);
        }
      }
    } catch {
      // Non-critical — meeting can proceed without context block
    }
  }, []);

  const handleEndMeeting = useCallback(async () => {
    setMeetingPhase('debrief');

    // Notify the backend so agents react to meeting end
    try {
      await window.prism.meeting.end();
    } catch {
      // Non-critical — continue with debrief generation regardless
    }

    // Trigger debrief generation via the digest/summary pipeline.
    // The summary agent reads meeting_context, transcript_summary, etc.
    try {
      const result = await window.prism.digest.generate('', '');
      const r = result as { success?: boolean; response?: string; error?: string } | null;
      if (r && typeof r === 'object') {
        if (r.response || r.success) {
          setMeetingDebrief(r.response || 'Meeting debrief generated. Check the Digest view for details.');
          setMeetingPhase('debrief-complete');
        } else if (r.error) {
          setMeetingDebrief(`Debrief generation failed: ${r.error}`);
          setMeetingPhase('debrief-complete');
        }
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      setMeetingDebrief(`Debrief generation failed: ${errMsg}`);
      setMeetingPhase('debrief-complete');
    }
  }, []);

  const handleClearMeeting = useCallback(() => {
    setMeetingPhase('inactive');
    setMeetingPrep(null);
    setMeetingDebrief(null);
    setMeetingInfo(null);
  }, []);

  const handleAddMeetingContext = useCallback(async (_text: string) => {
    // v2: Will be routed through chat agent
  }, []);

  const dismissCoachingCard = useCallback((id: string) => {
    setCoachingCards((prev) => prev.filter((c) => c.id !== id));
    const timer = cardTimersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      cardTimersRef.current.delete(id);
    }
  }, []);

  return {
    meetingPhase, meetingPrep, meetingDebrief, meetingInfo,
    meetingStartedAt,
    coachingCards, dismissCoachingCard,
    handleStartMeeting, handleEndMeeting, handleClearMeeting,
    handleAddMeetingContext,
  } as const;
}
