/**
 * MeetingView — Meeting lifecycle view (prep, active coaching, debrief).
 *
 * v2: New view — consolidates meeting prep cards, live coaching, and
 * debrief into one dedicated view. Uses Claude Cowork design system.
 */
import { useState, useEffect } from 'react';
import MeetingCoachingCards from '../components/MeetingCoachingCards';
import type { MeetingCoachingCard } from '../hooks/useMeeting';

interface MeetingViewProps {
  meetingPhase?: string;
  meetingPrep?: string | Record<string, unknown>;
  meetingDebrief?: string | Record<string, unknown>;
  meetingInfo?: string | Record<string, unknown>;
  meetingStartedAt?: number;
  coachingCards?: MeetingCoachingCard[];
  onDismissCard?: (id: string) => void;
  onStartMeeting?: () => void;
  onEndMeeting?: () => void;
  onClearMeeting?: () => void;
}

/** Format elapsed minutes into "Xh Ym" or "Y min" */
function formatElapsed(minutes: number): string {
  if (minutes < 1) return '<1 min';
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function MeetingView({
  meetingPhase = 'inactive',
  meetingPrep,
  meetingDebrief,
  meetingInfo,
  meetingStartedAt = 0,
  coachingCards = [],
  onDismissCard = () => {},
  onStartMeeting = () => {},
  onEndMeeting = () => {},
  onClearMeeting = () => {},
}: MeetingViewProps) {
  // Live elapsed timer — ticks every 15s during active meetings so the
  // display stays current without excessive re-renders.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (meetingPhase !== 'active' || !meetingStartedAt) return;
    // Tick immediately, then every 15 seconds
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, [meetingPhase, meetingStartedAt]);

  const elapsed = meetingStartedAt ? Math.floor((now - meetingStartedAt) / 60_000) : 0;

  /** Render a prep/debrief/info block — handles string or object shapes safely */
  function renderContent(data: string | Record<string, unknown> | null | undefined) {
    if (data == null) return null;
    if (typeof data === 'string') return data;
    try {
      return JSON.stringify(data, null, 2);
    } catch {
      return String(data);
    }
  }

  return (
    <div className="prism-grid-bg gs-page-enter" style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      padding: 'var(--space-xl)', height: '100%', gap: 'var(--space-lg)',
      overflowY: 'auto',
    }}>
      {/* Phase Header */}
      <div className="gs-hero-enter" style={{ textAlign: 'center' }}>
        <h1 className="ui-text" style={{
          fontSize: '1.5rem', fontWeight: 600, color: 'var(--text-primary)',
          marginBottom: 'var(--space-xs)',
        }}>
          Meeting Mode
        </h1>
        <p className="ui-text" style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
          {meetingPhase === 'inactive' && 'No active meeting. Start one or Prism will detect calendar events automatically.'}
          {meetingPhase === 'prep' && 'Preparing briefing materials...'}
          {meetingPhase === 'active' && `Active meeting \u2014 ${formatElapsed(elapsed)} elapsed`}
          {meetingPhase === 'debrief' && 'Generating meeting debrief...'}
          {meetingPhase === 'debrief-complete' && 'Meeting debrief ready.'}
        </p>
      </div>

      {/* Meeting info banner — shown in prep and active phases when meetingInfo is available */}
      {meetingInfo && (meetingPhase === 'prep' || meetingPhase === 'active') && (
        <div className="prism-card gs-stagger-card" style={{
          padding: 'var(--space-md)', maxWidth: '40rem', width: '100%',
          borderLeft: '3px solid var(--accent-primary)',
          '--i': 0,
        } as React.CSSProperties}>
          <h3 className="ui-text" style={{
            fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-tertiary)',
            textTransform: 'uppercase', letterSpacing: '0.05em',
            marginBottom: 'var(--space-xs)',
          }}>Meeting Info</h3>
          <div className="ai-text" style={{
            fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: 1.6,
            whiteSpace: 'pre-wrap',
          }}>
            {renderContent(meetingInfo)}
          </div>
        </div>
      )}

      {/* Phase-specific content */}
      {meetingPhase === 'inactive' && (
        <div className="prism-card gs-stagger-card" style={{
          padding: 'var(--space-lg)', maxWidth: '30rem', width: '100%',
          textAlign: 'center',
          '--i': 1,
        } as React.CSSProperties}>
          <p className="ai-text" style={{
            fontSize: '0.875rem', color: 'var(--text-secondary)',
            marginBottom: 'var(--space-md)',
          }}>
            When a calendar event starts, Prism will automatically enter Meeting Mode.
            You can also start a manual meeting session.
          </p>
          <button
            onClick={onStartMeeting}
            style={{
              padding: '0.625rem 1.5rem', borderRadius: 'var(--radius-sm)',
              background: 'var(--accent-primary)', color: 'white',
              fontSize: '0.875rem', fontWeight: 500, border: 'none',
              cursor: 'pointer',
            }}
          >Start Meeting</button>
        </div>
      )}

      {meetingPhase === 'prep' && meetingPrep && (
        <div className="prism-card gs-stagger-card" style={{
          padding: 'var(--space-lg)', maxWidth: '40rem', width: '100%',
          '--i': 1,
        } as React.CSSProperties}>
          <h2 className="ui-text" style={{
            fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)',
            marginBottom: 'var(--space-sm)',
          }}>Meeting Prep</h2>
          <div className="ai-text" style={{
            fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: 1.75,
            whiteSpace: 'pre-wrap',
          }}>
            {renderContent(meetingPrep)}
          </div>
        </div>
      )}

      {meetingPhase === 'active' && (
        <div style={{ width: '100%', maxWidth: '40rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 'var(--space-md)' }}>
          {/* Coaching cards */}
          <MeetingCoachingCards cards={coachingCards} onDismiss={onDismissCard} />

          {/* Meeting timer */}
          <div className="prism-card gs-stagger-card" style={{ padding: 'var(--space-md)', textAlign: 'center', width: '100%', '--i': 1 } as React.CSSProperties}>
            <span className="mono-text" style={{ fontSize: '2rem', color: 'var(--accent-primary)' }}>
              {formatElapsed(elapsed)}
            </span>
            <p className="ui-text" style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', marginTop: 'var(--space-xs)' }}>
              Prism is listening and coaching in real-time
            </p>
          </div>

          <button
            onClick={onEndMeeting}
            style={{
              padding: '0.625rem 1.5rem', borderRadius: 'var(--radius-sm)',
              background: 'var(--accent-error)', color: 'white',
              fontSize: '0.875rem', fontWeight: 500, border: 'none',
              cursor: 'pointer',
            }}
          >End Meeting</button>
        </div>
      )}

      {(meetingPhase === 'debrief' || meetingPhase === 'debrief-complete') && (
        <div className="prism-card gs-stagger-card" style={{
          padding: 'var(--space-lg)', maxWidth: '40rem', width: '100%',
          '--i': 1,
        } as React.CSSProperties}>
          <h2 className="ui-text" style={{
            fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)',
            marginBottom: 'var(--space-sm)',
          }}>Meeting Debrief</h2>
          {meetingPhase === 'debrief' && (
            <p className="ui-text" style={{ fontSize: '0.875rem', color: 'var(--text-tertiary)', fontStyle: 'italic' }}>
              Generating debrief...
            </p>
          )}
          {meetingDebrief && (
            <div className="ai-text" style={{
              fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: 1.75,
              whiteSpace: 'pre-wrap',
            }}>
              {renderContent(meetingDebrief)}
            </div>
          )}
          {meetingPhase === 'debrief-complete' && (
            <button
              onClick={onClearMeeting}
              style={{
                marginTop: 'var(--space-md)',
                padding: '0.5rem 1rem', borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-tertiary)', color: 'var(--text-secondary)',
                fontSize: '0.875rem', border: '1px solid var(--border-subtle)',
                cursor: 'pointer',
              }}
            >Dismiss</button>
          )}
        </div>
      )}
    </div>
  );
}

export default MeetingView;
