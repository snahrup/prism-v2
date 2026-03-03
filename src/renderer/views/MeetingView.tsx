/**
 * MeetingView — Meeting lifecycle view (prep, active coaching, debrief).
 *
 * v2: New view — consolidates meeting prep cards, live coaching, and
 * debrief into one dedicated view. Uses Claude Cowork design system.
 */
import { usePrismState } from '../contexts/PrismContext';
import MeetingCoachingCards from '../components/MeetingCoachingCards';
import type { MeetingCoachingCard } from '../hooks/useMeeting';

// Stub meeting state — will be wired through PrismContext in next pass
const STUB_CARDS: MeetingCoachingCard[] = [];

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

export function MeetingView({
  meetingPhase = 'inactive',
  meetingPrep,
  meetingDebrief,
  meetingInfo,
  meetingStartedAt = 0,
  coachingCards = STUB_CARDS,
  onDismissCard = () => {},
  onStartMeeting = () => {},
  onEndMeeting = () => {},
  onClearMeeting = () => {},
}: MeetingViewProps) {
  const elapsed = meetingStartedAt ? Math.floor((Date.now() - meetingStartedAt) / 60000) : 0;

  return (
    <div className="prism-grid-bg" style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      padding: 'var(--space-xl)', height: '100%', gap: 'var(--space-lg)',
    }}>
      {/* Phase Header */}
      <div style={{ textAlign: 'center' }}>
        <h1 className="ui-text" style={{
          fontSize: '1.5rem', fontWeight: 600, color: 'var(--text-primary)',
          marginBottom: 'var(--space-xs)',
        }}>
          Meeting Mode
        </h1>
        <p className="ui-text" style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
          {meetingPhase === 'inactive' && 'No active meeting. Start one or Prism will detect calendar events automatically.'}
          {meetingPhase === 'prep' && 'Preparing briefing materials...'}
          {meetingPhase === 'active' && `Active meeting -- ${elapsed} min elapsed`}
          {meetingPhase === 'debrief' && 'Generating meeting debrief...'}
          {meetingPhase === 'debrief-complete' && 'Meeting debrief ready.'}
        </p>
      </div>

      {/* Phase-specific content */}
      {meetingPhase === 'inactive' && (
        <div className="prism-card" style={{
          padding: 'var(--space-lg)', maxWidth: '30rem', width: '100%',
          textAlign: 'center',
        }}>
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
        <div className="prism-card" style={{
          padding: 'var(--space-lg)', maxWidth: '40rem', width: '100%',
        }}>
          <h2 className="ui-text" style={{
            fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)',
            marginBottom: 'var(--space-sm)',
          }}>Meeting Prep</h2>
          <div className="ai-text" style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: 1.75 }}>
            {typeof meetingPrep === 'string' ? meetingPrep : JSON.stringify(meetingPrep, null, 2)}
          </div>
        </div>
      )}

      {meetingPhase === 'active' && (
        <div style={{ width: '100%', maxWidth: '40rem', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 'var(--space-md)' }}>
          {/* Coaching cards */}
          <MeetingCoachingCards cards={coachingCards} onDismiss={onDismissCard} />

          {/* Meeting timer */}
          <div className="prism-card" style={{ padding: 'var(--space-md)', textAlign: 'center', width: '100%' }}>
            <span className="mono-text" style={{ fontSize: '2rem', color: 'var(--accent-primary)' }}>
              {elapsed} min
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
        <div className="prism-card" style={{
          padding: 'var(--space-lg)', maxWidth: '40rem', width: '100%',
        }}>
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
            <div className="ai-text" style={{ fontSize: '0.875rem', color: 'var(--text-secondary)', lineHeight: 1.75 }}>
              {typeof meetingDebrief === 'string' ? meetingDebrief : JSON.stringify(meetingDebrief, null, 2)}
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
