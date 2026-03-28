# AUDIT: MeetingView

**Date**: 2026-03-25
**Auditor**: Claude Code (3-pass deep audit)

## Files Audited

| File | Path | Lines |
|------|------|-------|
| MeetingView.tsx | `src/renderer/views/MeetingView.tsx` | 221 |
| useMeeting.ts | `src/renderer/hooks/useMeeting.ts` | 232 |
| MeetingCoachingCards.tsx | `src/renderer/components/MeetingCoachingCards.tsx` | 102 |
| App.tsx | `src/renderer/App.tsx` | 546 |
| ViewRouter.tsx | `src/renderer/components/ViewRouter.tsx` | 331 |
| preload/index.ts | `src/preload/index.ts` | 699 |
| ipc-bridge.ts | `src/main/ipc-bridge.ts` | L1080-1230 (meeting section) |
| global.d.ts | `src/global.d.ts` | L224-229 |
| globals.css | `src/renderer/globals.css` | keyframes at L364 |
| design-system.ts | `src/shared/design-system.ts` | token reference |
| types.ts | `src/shared/types.ts` | AppView type |

---

## Architecture Chain

```
MeetingView.tsx (pure presentational component, receives all data as props)
  |
  +-- ViewRouter.tsx (L190-207) passes props from App.tsx
  |     - meetingPhase, meetingPrep, meetingDebrief, meetingInfo, meetingStartedAt
  |     - coachingCards, onDismissCoachingCard, onStartMeeting, onEndMeeting, onClearMeeting
  |     - Type casts: meetingPrep/Debrief/Info cast from `unknown` to `string | Record<string,unknown>`
  |
  +-- App.tsx (L102) instantiates useMeeting() hook
  |     - meeting.* values passed to ViewRouter (L367-376)
  |
  +-- useMeeting.ts (the real data hub)
  |     |
  |     +-- window.prism.agents.onMessage() -- listens to 'agent:message' IPC channel
  |     |     - Legacy format: m.type === 'meeting:phase-change' | 'meeting:prep-ready' | etc.
  |     |     - v2 format: m.type === 'report' && m.payload.kind === 'meeting-phase-change' | etc.
  |     |
  |     +-- window.prism.analyst.onSuggestion() -- listens to 'analyst:suggestion' IPC channel
  |     |     - Transforms analyst suggestions into coaching cards during active meetings
  |     |
  |     +-- window.prism.blocks.get('meeting_context') -- reads memory block on meeting start
  |     +-- window.prism.digest.generate('', '') -- triggers debrief via digest pipeline
  |
  +-- ipc-bridge.ts (L1083-1116) -- meeting:start / meeting:end / meeting:status handlers
  |     - Maintains local meetingState: { phase, startedAt }
  |     - Broadcasts 'meeting:phase-change' to renderer
  |     - Publishes to agent bus so listener/memory agents can react
  |
  +-- preload/index.ts (L636-652) -- window.prism.meeting namespace
        - start(), end(), getStatus(), onPhaseChange()
```

### Key Finding: Dual Path, Neither Complete

The meeting lifecycle has **two communication paths** that are **partially redundant and partially disconnected**:

1. **Explicit IPC path**: `window.prism.meeting.start()` / `.end()` / `.onPhaseChange()` -- exposed in preload but **never called** by useMeeting or any renderer code.

2. **Bus message path**: `window.prism.agents.onMessage()` -- useMeeting listens here for meeting events from agents, but `handleStartMeeting` and `handleEndMeeting` in useMeeting **only set local React state** and do NOT call `window.prism.meeting.start()` or `window.prism.meeting.end()`.

**Result**: Starting/ending a meeting from the UI does NOT notify the backend agents. The backend meeting state and the frontend meeting state are completely disconnected.

---

## Findings Table

| # | Severity | Category | Finding | File:Line | Status |
|---|----------|----------|---------|-----------|--------|
| 1 | **CRITICAL** | Data Flow | `handleStartMeeting` (useMeeting L151) sets local state but never calls `window.prism.meeting.start()`. Backend agents are NOT notified when user starts a meeting from UI. Meeting phase exists only in React state. | useMeeting.ts:151-168 | BROKEN |
| 2 | **CRITICAL** | Data Flow | `handleEndMeeting` (useMeeting L170) sets local state and calls `digest.generate('','')` but never calls `window.prism.meeting.end()`. Backend not notified of meeting end. IPC bridge state remains 'inactive'. | useMeeting.ts:170-192 | BROKEN |
| 3 | **HIGH** | Dead Code | `window.prism.meeting.onPhaseChange()` is exposed in preload (L650) and typed in global.d.ts (L228) but **never subscribed to** anywhere in renderer code. | preload/index.ts:650, global.d.ts:228 | DEAD |
| 4 | **HIGH** | Dead Code | `focusDebrief` state + `setFocusDebrief` + `dismissFocusDebrief` (useMeeting L40, L93-95, L211-213) -- state is set on `focus:debrief-complete` bus message type but **never consumed** by any component. Not in return value props of MeetingView or any other view. | useMeeting.ts:40,93-95,211-213,225 | DEAD |
| 5 | **HIGH** | Dead Code | `handleDismissPrep` (useMeeting L201-205) -- returned from hook but **never consumed** by App.tsx, never passed to any view. | useMeeting.ts:201-205,229 | DEAD |
| 6 | **HIGH** | Dead Code | `handleAddMeetingContext` (useMeeting L207-209) -- empty stub, returned from hook but **never consumed** by any component. Comment says "v2: Will be routed through chat agent" but no implementation. | useMeeting.ts:207-209,229 | STUB/DEAD |
| 7 | **MEDIUM** | Type Safety | `meetingPrep`, `meetingDebrief`, `meetingInfo` are all typed as `unknown` in useMeeting (L37-39), then cast to `string \| Record<string,unknown>` in ViewRouter (L195-197). No runtime validation. If backend sends an array or number, `renderContent` will JSON.stringify it but layout assumptions may break. | useMeeting.ts:37-39, ViewRouter.tsx:195-197 | MISMATCHED |
| 8 | **MEDIUM** | Data Flow | `handleStartMeeting` reads `meeting_context` block (useMeeting L158) but only on manual start. If meeting starts via backend bus message (L101-104), `meetingInfo` is only set if payload has `meetingInfo` field. Calendar-triggered meetings may not populate this. | useMeeting.ts:101-108,158-163 | PARTIAL |
| 9 | **MEDIUM** | UX | `handleEndMeeting` calls `digest.generate('', '')` with **empty strings** for both transcript and conversation (L176). The digest pipeline receives no data to work with. Debrief quality depends entirely on whether the summary agent can read memory blocks independently. | useMeeting.ts:176 | MISLEADING |
| 10 | **MEDIUM** | Performance | The coaching card TTL timer cleanup in useEffect cleanup (useMeeting L146-148) correctly clears all timers, but individual card dismiss (L215-222) doesn't guard against the card already being removed by the auto-dismiss timer, causing a no-op `clearTimeout` on an already-deleted timer entry. Harmless but sloppy. | useMeeting.ts:215-222 | MINOR |
| 11 | **MEDIUM** | Performance | Coaching card array manipulation: `setCoachingCards((prev) => [...prev.slice(-(4 - newCards.length)), ...newCards].slice(-5))` (useMeeting L137) -- if `newCards.length > 4`, the first slice uses a positive start index (e.g., slice(1)), which keeps everything, then the final slice(-5) caps at 5. Logic is correct but unnecessarily complex. | useMeeting.ts:137 | MINOR |
| 12 | **LOW** | Accessibility | MeetingView buttons (L125-133, L169-177, L203-212) have no `aria-label` attributes. The "Start Meeting", "End Meeting", and "Dismiss" buttons have visible text so this is acceptable, but the phase indicator (L76-89) has no `aria-live` region for screen readers to announce phase transitions. | MeetingView.tsx:76-89 | MISSING |
| 13 | **LOW** | Accessibility | No keyboard navigation support for coaching card dismissal. Cards can only be dismissed via mouse click on the X button (MeetingCoachingCards L69-79). | MeetingCoachingCards.tsx:69-79 | MISSING |
| 14 | **LOW** | Design System | MeetingCoachingCards uses hardcoded RGBA colors for `bg` and `border` (L18-20, L23-25, L29-31, L35-37) instead of design system CSS variables with opacity. Should use `var(--accent-success)` with opacity modifiers or define card-specific tokens. | MeetingCoachingCards.tsx:18-37 | PARTIAL |
| 15 | **LOW** | Design System | `MeetingCoachingCards` width is hardcoded to `20rem` (L52) with `alignItems: 'flex-end'`. In the MeetingView parent, the container is `maxWidth: '40rem'` (L155). Cards occupy half the available width and are right-aligned, which may look odd without other content filling the left side. | MeetingCoachingCards.tsx:52, MeetingView.tsx:155 | DESIGN |
| 16 | **LOW** | Code Quality | `renderContent` (MeetingView L59-67) is defined as a nested function inside the component. It captures no props or state, so it should be extracted as a module-level utility. | MeetingView.tsx:59-67 | MINOR |
| 17 | **LOW** | CSS | No `slideInRight` keyframe in `src/shared/globals.css`. It exists only in `src/renderer/globals.css` (L364). If MeetingCoachingCards is ever rendered in the dashboard context, the animation would be missing. Currently fine since it's only in the renderer. | renderer/globals.css:364 | OK (context-bound) |
| 18 | **LOW** | Missing Feature | No loading state for the prep phase. When `meetingPhase === 'prep'` and `meetingPrep` is null/undefined, nothing renders (L137 guard: `meetingPhase === 'prep' && meetingPrep`). User sees the "Preparing briefing materials..." subtitle but no spinner or skeleton. | MeetingView.tsx:137 | MISSING |
| 19 | **INFO** | Architecture | MeetingView is a pure presentational component (no hooks, no side effects, no API calls). All logic lives in useMeeting. This is a good separation of concerns. | MeetingView.tsx | CORRECT |
| 20 | **INFO** | Architecture | ViewRouter wraps MeetingView in both `Suspense` (L192) and `ViewErrorBoundary` (L191). Good resilience pattern. | ViewRouter.tsx:190-207 | CORRECT |
| 21 | **INFO** | Architecture | The `formatElapsed` utility (MeetingView L25-31) is correctly extracted as a module-level function. | MeetingView.tsx:25-31 | CORRECT |
| 22 | **INFO** | Architecture | Timer cleanup in useEffect (MeetingView L48-54) correctly returns cleanup function and depends on `[meetingPhase, meetingStartedAt]`. | MeetingView.tsx:48-54 | CORRECT |
| 23 | **INFO** | Architecture | `meetingPhaseRef` (useMeeting L45-46) correctly uses a ref to avoid stale closure in the `onSuggestion` callback. | useMeeting.ts:45-46 | CORRECT |

---

## Items Verified Correct

1. **Timer lifecycle** (MeetingView L48-54): Cleanup via `clearInterval` on dependency change or unmount. 15s interval is appropriate for elapsed display.
2. **Error boundary** (ViewRouter L191): MeetingView is wrapped in `ViewErrorBoundary` with `onReset` pointing to `goHome`.
3. **Lazy loading** (ViewRouter L18): MeetingView is lazy-loaded with named export extraction.
4. **Coaching card auto-dismiss** (useMeeting L49-55): Timer-based with proper ref tracking and cleanup.
5. **Design system compliance**: `prism-grid-bg`, `prism-card`, `ui-text`, `ai-text`, `mono-text` CSS classes all map to defined styles in `globals.css`.
6. **CSS variables**: `--space-xl`, `--space-lg`, `--space-md`, `--space-sm`, `--space-xs`, `--text-primary`, `--text-secondary`, `--text-tertiary`, `--accent-primary`, `--accent-error`, `--bg-tertiary`, `--border-subtle`, `--radius-sm`, `--radius-md` all defined.
7. **Prop defaults** (MeetingView L38-43): All optional props have safe defaults (empty string, empty array, no-op functions).

---

## PASS 2: Interface Design Assessment

### Visual Hierarchy
- **Good**: Clear phase-based content switching. Only relevant content shown per phase.
- **Good**: Phase header with contextual subtitle provides orientation.
- **Issue**: No visual distinction between the five phases beyond text change. No icons, no color-coded phase indicators.
- **Issue**: Active meeting timer (`2rem` font) is smaller than the "Meeting Mode" heading (`1.5rem`). Timer should be the hero element during active meetings.

### Information Density
- **Good**: Content is properly constrained to `maxWidth: 40rem` (30rem for inactive card).
- **Issue**: Empty state (inactive) is sparse -- just a paragraph and a button. Could show upcoming calendar events or recent meeting history.

### Interaction Patterns
- **Good**: Clear CTA per phase (Start Meeting / End Meeting / Dismiss).
- **Issue**: No confirmation dialog for "End Meeting" -- a single click ends the session and triggers debrief.
- **Issue**: No way to add manual context or notes during an active meeting.

### Empty/Loading/Error States
- **Loading**: Prep phase shows "Preparing briefing materials..." text but no spinner when `meetingPrep` is null.
- **Loading**: Debrief phase shows "Generating debrief..." italic text -- adequate but no progress indication.
- **Error**: No error display capability. If debrief generation fails, the error is silently set as the debrief text (useMeeting L183-184, L188-190). This works but the error message renders in the same style as successful debrief content.
- **Empty**: No fallback if meeting phase is an unexpected string (e.g., typo in backend). The subtitle renders nothing; the content area renders nothing.

### Design System Compliance
- **Compliant**: Uses `prism-grid-bg`, `prism-card`, `ui-text`, `ai-text`, `mono-text` correctly.
- **Partial**: MeetingCoachingCards uses hardcoded RGBA instead of design tokens (Finding #14).
- **Missing**: No use of Spectral font for AI-generated content in prep/debrief blocks. The `ai-text` class is applied but the actual content rendering via `renderContent` just dumps text/JSON.

### Accessibility
- **Missing**: No `aria-live` region for phase transitions (Finding #12).
- **Missing**: No keyboard dismiss for coaching cards (Finding #13).
- **Good**: Coaching card dismiss button has `aria-label` (MeetingCoachingCards L71).
- **Missing**: No focus management when phase transitions occur.

---

## PASS 3: Modernization Assessment

### React Patterns
- **Good**: MeetingView is a pure functional component with no hooks (except the timer). Easy to test.
- **Good**: useMeeting uses `useCallback` for all handlers.
- **Issue**: useMeeting's `scheduleCardDismiss` is stable (empty deps), but it's in the dependency array of the main `useEffect` (L149). Since it's stable via `useCallback([])`, this is fine, but could use `useRef` pattern instead.
- **Missing**: MeetingView is not wrapped in `React.memo()`. Since it receives primitive + object props from ViewRouter, it re-renders on any parent state change.

### TypeScript
- **Issue**: Heavy use of `unknown` types with manual casting (useMeeting L37-40, L67-68, L100, L127). Should define proper interfaces for bus message shapes and meeting data payloads.
- **Issue**: `as Record<string, unknown>` casts throughout useMeeting (L68, L100, L126) -- no type narrowing, no runtime validation.

### Performance
- **Good**: 15s timer interval is reasonable for elapsed time display.
- **Issue**: All bus messages flow through the `onMessage` handler (useMeeting L67), not just meeting-related ones. Every agent bus message triggers the handler, though most fall through without state changes. Consider filtering at the IPC level or using a dedicated meeting channel.
- **Minor**: Coaching card array operations create new arrays on every update. For <5 cards this is negligible.

### Code Organization
- **Good**: MeetingView at 221 lines is appropriately sized.
- **Good**: useMeeting at 232 lines is reasonable but could be split if meeting features grow.
- **Issue**: All inline styles. No CSS classes specific to MeetingView. Difficult to maintain and theme.

### Inline Styles vs. CSS
- **Issue**: MeetingView uses exclusively inline styles (L70-215). No CSS module or styled component. This means:
  - No hover states on buttons (except via JS event handlers elsewhere)
  - No media queries for responsive behavior
  - No `:focus-visible` styling
  - Duplicated style objects across phases
