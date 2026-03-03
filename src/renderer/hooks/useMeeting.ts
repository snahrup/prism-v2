/**
 * useMeeting — Meeting lifecycle (prep, active, debrief) and coaching cards.
 *
 * v2 adapter: Subscribes to agent lifecycle events for meeting phase changes
 * instead of dedicated meeting IPC channels. Coaching cards arrive via
 * agent bus messages.
 */
import { useState, useCallback, useEffect, useRef } from 'react';

export interface MeetingCoachingCard {
  id: string;
  type: 'say-this' | 'correction' | 'data' | 'heads-up';
  content: string;
  timestamp: number;
}

const COACHING_CARD_TTL_MS = 8_000;

export function useMeeting() {
  const [meetingPhase, setMeetingPhase] = useState<string>('inactive');
  const [meetingPrep, setMeetingPrep] = useState<unknown>(null);
  const [meetingDebrief, setMeetingDebrief] = useState<unknown>(null);
  const [meetingInfo, setMeetingInfo] = useState<unknown>(null);
  const [focusDebrief, setFocusDebrief] = useState<unknown>(null);
  const [coachingCards, setCoachingCards] = useState<MeetingCoachingCard[]>([]);
  const [meetingStartedAt, setMeetingStartedAt] = useState<number>(0);
  const cardTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  // v2: Subscribe to agent lifecycle events for meeting-related messages
  useEffect(() => {
    const disposers = [
      // Listen for agent messages that carry meeting info
      window.prism.agents.onMessage((msg: unknown) => {
        const m = msg as Record<string, unknown>;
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
          const timer = setTimeout(() => {
            setCoachingCards((prev) => prev.filter((c) => c.id !== card.id));
            cardTimersRef.current.delete(card.id);
          }, COACHING_CARD_TTL_MS);
          cardTimersRef.current.set(card.id, timer);
        }
        if (m.type === 'focus:debrief-complete') {
          setFocusDebrief(m.debrief);
        }
      }),
    ];

    return () => {
      disposers.forEach((d) => d());
      for (const timer of cardTimersRef.current.values()) clearTimeout(timer);
      cardTimersRef.current.clear();
    };
  }, []);

  const handleStartMeeting = useCallback(async (_info?: unknown) => {
    // v2: Will be wired via chat directive "start meeting"
    setMeetingPhase('active');
    setMeetingStartedAt(Date.now());
  }, []);

  const handleEndMeeting = useCallback(async () => {
    setMeetingPhase('debrief');
  }, []);

  const handleClearMeeting = useCallback(() => {
    setMeetingPhase('inactive');
    setMeetingPrep(null);
    setMeetingDebrief(null);
    setMeetingInfo(null);
  }, []);

  const handleDismissPrep = useCallback(() => {
    setMeetingPhase('inactive');
    setMeetingPrep(null);
    setMeetingInfo(null);
  }, []);

  const handleAddMeetingContext = useCallback(async (_text: string) => {
    // v2: Will be routed through chat agent
  }, []);

  const dismissFocusDebrief = useCallback(() => {
    setFocusDebrief(null);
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
    meetingPhase, meetingPrep, meetingDebrief, meetingInfo, focusDebrief,
    meetingStartedAt,
    coachingCards, dismissCoachingCard,
    handleStartMeeting, handleEndMeeting, handleClearMeeting,
    handleDismissPrep, handleAddMeetingContext, dismissFocusDebrief,
  } as const;
}
