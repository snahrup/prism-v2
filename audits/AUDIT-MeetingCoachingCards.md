# Audit: MeetingCoachingCards.tsx

**File**: `src/renderer/components/MeetingCoachingCards.tsx` (101 lines post-fix)
**Auditor**: Claude Agent
**Date**: 2026-03-11
**Status**: STUB -- 1 accessibility bug FIXED, 1 minor observation DOCUMENTED

---

## Summary

MeetingCoachingCards is a pure presentational component that renders toast-style coaching cards during active meetings. It receives an array of `MeetingCoachingCard` objects and a dismiss callback as props. Each card is styled by type (`say-this`, `correction`, `data`, `heads-up`) with a color-coded border/background. Cards animate in via `slideInRight` and include a dismiss button.

**Stub assessment**: This component is a **stub**. It contains zero state, zero effects, zero hooks, and zero API calls. It is purely a props-to-JSX renderer at 99 lines (53 lines of actual logic excluding the 41-line static `CARD_STYLES` object). All lifecycle management (auto-dismiss timers, adding/removing cards) is handled by the parent `useMeeting` hook. The component itself is a stateless mapping function.

**Consumer**: Used exclusively by `MeetingView.tsx` (line 104), which passes `coachingCards` and `onDismissCard` as props with safe defaults (`STUB_CARDS = []` and `() => {}`).

---

## Frontend Bug Fixed

### FIX-1: Dismiss button missing aria-label and using raw "x" text (Severity: Low)

**Before**: The dismiss button used a bare `x` character with no `aria-label`. Screen readers would announce "x button" which gives no indication of what the button does or which card it dismisses. The "x" character also renders inconsistently across fonts and is not the semantic multiplication/close symbol.

**After**: Added `aria-label={`Dismiss ${style.label} card`}` so screen readers announce e.g. "Dismiss SAY THIS card button". Replaced the bare `x` character with the `&times;` HTML entity (multiplication sign, commonly used for close buttons) for consistent rendering. Added `lineHeight: 1` to prevent vertical alignment jitter from the entity glyph.

```tsx
// Before
<button onClick={() => onDismiss(card.id)} style={{...}}>x</button>

// After
<button
  onClick={() => onDismiss(card.id)}
  aria-label={`Dismiss ${style.label} card`}
  style={{..., lineHeight: 1}}
>&times;</button>
```

---

## Minor Observations (No Fix Required)

### OBS-1: No null-safety on CARD_STYLES lookup

Line 54 does `const style = CARD_STYLES[card.type]` without a fallback. If the `MeetingCoachingCard` type union is ever extended (e.g., a new `'warning'` type is added by the listener agent) without updating `CARD_STYLES`, the lookup returns `undefined` and the component will crash with "Cannot read property 'border' of undefined" on the next line.

This is safe today because the `CoachingCardType` is derived from `MeetingCoachingCard['type']` which is the same union used as the `Record` key, so TypeScript enforces exhaustiveness at compile time. However, a runtime guard would prevent crashes if an agent sends a malformed message:

```tsx
const style = CARD_STYLES[card.type];
if (!style) return null; // defensive guard
```

### OBS-2: Container has fixed width of 20rem

The outer `<div>` is hardcoded to `width: '20rem'`. In MeetingView, the parent container is `maxWidth: '40rem'` with `alignItems: 'center'`. The coaching cards will always render at half the parent width, right-aligned (`alignItems: 'flex-end'`). This is likely intentional for the toast-like UI, but means on narrow screens (widget mode) the cards may overflow or appear cramped.

### OBS-3: Animation replays on re-render

The `slideInRight` CSS animation fires on every render cycle because it is applied as an inline style. If the parent re-renders (e.g., the meeting timer updates every minute), existing cards will not re-animate because React preserves DOM nodes with stable `key` props. However, if the `key` changes for an existing card (it won't -- `card.id` is stable), the animation would replay. This is correct behavior but worth noting.

---

## Files Reviewed

| File | Role |
|------|------|
| `src/renderer/components/MeetingCoachingCards.tsx` | Audit target |
| `src/renderer/hooks/useMeeting.ts` | Source of `MeetingCoachingCard` type, card lifecycle management |
| `src/renderer/views/MeetingView.tsx` | Only consumer of this component |
| `src/shared/types.ts` | Core domain types -- no `MeetingCoachingCard` here (it lives in the hook) |
| `src/renderer/globals.css` | Confirms `slideInRight` keyframes and CSS variables exist |
