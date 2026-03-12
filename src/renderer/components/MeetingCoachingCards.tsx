/**
 * MeetingCoachingCards — Toast-style coaching cards during active meetings.
 * Auto-fade after 8s. Uses CSS transitions instead of framer-motion.
 *
 * v2: Uses design-system CSS variables.
 */
import type { MeetingCoachingCard } from '../hooks/useMeeting';

type CoachingCardType = MeetingCoachingCard['type'];

const CARD_STYLES: Record<CoachingCardType, {
  bg: string;
  border: string;
  label: string;
  accent: string;
}> = {
  'say-this': {
    bg: 'rgba(107, 143, 113, 0.1)',
    border: 'rgba(107, 143, 113, 0.3)',
    label: 'SAY THIS',
    accent: 'var(--accent-success)',
  },
  'correction': {
    bg: 'rgba(196, 148, 75, 0.1)',
    border: 'rgba(196, 148, 75, 0.3)',
    label: 'CORRECTION',
    accent: 'var(--accent-warning)',
  },
  'data': {
    bg: 'rgba(123, 143, 161, 0.1)',
    border: 'rgba(123, 143, 161, 0.3)',
    label: 'DATA',
    accent: 'var(--accent-info)',
  },
  'heads-up': {
    bg: 'rgba(139, 107, 154, 0.1)',
    border: 'rgba(139, 107, 154, 0.3)',
    label: 'HEADS UP',
    accent: 'var(--agent-memory)',
  },
};

interface Props {
  cards: MeetingCoachingCard[];
  onDismiss: (id: string) => void;
}

export default function MeetingCoachingCards({ cards, onDismiss }: Props) {
  if (cards.length === 0) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '0.75rem', width: '20rem', alignItems: 'flex-end' }}>
      {cards.map((card) => {
        const style = CARD_STYLES[card.type];

        return (
          <div
            key={card.id}
            style={{
              position: 'relative', width: '100%',
              borderRadius: 'var(--radius-md)', border: `1px solid ${style.border}`,
              background: style.bg, backdropFilter: 'blur(8px)',
              boxShadow: 'var(--shadow-md)', padding: '0.75rem', paddingRight: '2rem',
              cursor: 'default',
              animation: 'slideInRight 200ms var(--ease-default)',
            }}
          >
            {/* Dismiss X */}
            <button
              onClick={() => onDismiss(card.id)}
              aria-label={`Dismiss ${style.label} card`}
              style={{
                position: 'absolute', top: '0.375rem', right: '0.375rem',
                padding: '0.125rem', borderRadius: 'var(--radius-sm)',
                color: 'var(--text-tertiary)', background: 'transparent',
                border: 'none', cursor: 'pointer', fontSize: '0.875rem',
                lineHeight: 1,
              }}
            >&times;</button>

            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.375rem', marginBottom: '0.25rem' }}>
              <span className="ui-text" style={{
                fontSize: '0.625rem', fontWeight: 700,
                letterSpacing: '0.05em', textTransform: 'uppercase',
                color: style.accent,
              }}>
                {style.label}
              </span>
            </div>

            {/* Content */}
            <p className="ui-text" style={{ fontSize: '0.875rem', color: 'var(--text-primary)', lineHeight: 1.4 }}>
              {card.content}
            </p>
          </div>
        );
      })}
    </div>
  );
}
