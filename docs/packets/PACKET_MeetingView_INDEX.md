# PACKET INDEX: MeetingView Remediation

**Source audit**: `docs/audits/AUDIT-MeetingView.md` (2026-03-25)
**Total packets**: 5 (A-E)
**Sequencing**: Foundation fixes first, then UI polish, then modernization.

---

## Packet A: Wire Backend Meeting Lifecycle (FOUNDATION)

**Objective**: Connect the frontend meeting controls to the backend so agents are notified of meeting start/end.

**Scope**:
- `src/renderer/hooks/useMeeting.ts` -- `handleStartMeeting` and `handleEndMeeting`

**Non-scope**:
- Backend agent behavior changes
- New meeting features (add context, participants)

**Findings addressed**: #1, #2

**Changes**:

1. **useMeeting.ts L151-168** (`handleStartMeeting`): Call `window.prism.meeting.start(info)` BEFORE setting local state. Use the returned `{ startedAt }` value from backend instead of `Date.now()` to keep clocks in sync.

```typescript
const handleStartMeeting = useCallback(async (info?: unknown) => {
  try {
    const result = await window.prism.meeting.start(info);
    const r = result as { success?: boolean; startedAt?: number | null };
    setMeetingPhase('active');
    setMeetingStartedAt(r?.startedAt ?? Date.now());
    // Still read meeting_context block for UI display
    const block = await window.prism.blocks.get('meeting_context');
    if (block) {
      const b = block as { value?: string };
      if (b.value) setMeetingInfo(b.value);
    }
  } catch (err) {
    // Fallback to local-only if backend fails
    setMeetingPhase('active');
    setMeetingStartedAt(Date.now());
  }
}, []);
```

2. **useMeeting.ts L170-192** (`handleEndMeeting`): Call `window.prism.meeting.end()` to notify backend, then trigger debrief.

```typescript
const handleEndMeeting = useCallback(async () => {
  setMeetingPhase('debrief');
  try {
    await window.prism.meeting.end();
  } catch {
    // Non-critical -- debrief still proceeds locally
  }
  // ... existing digest.generate logic
}, []);
```

3. **Optional improvement**: Subscribe to `window.prism.meeting.onPhaseChange()` as a secondary sync path so backend-initiated phase changes (e.g., calendar auto-trigger) are captured even if the bus message path fails.

**Dependencies**: None (preload + IPC handlers already exist)

**Acceptance criteria**:
- [ ] Clicking "Start Meeting" in UI calls `meeting:start` IPC handler (verify via console log in ipc-bridge)
- [ ] Clicking "End Meeting" calls `meeting:end` IPC handler
- [ ] Backend `meetingState` reflects current phase after UI interactions
- [ ] Agent bus receives `meeting:phase-change` events when meeting starts/ends from UI
- [ ] Graceful fallback if IPC call fails (meeting still works in degraded local-only mode)

---

## Packet B: Remove Dead Code & Stubs (FOUNDATION)

**Objective**: Clean up unused state, handlers, and exports that add confusion and maintenance burden.

**Scope**:
- `src/renderer/hooks/useMeeting.ts`

**Non-scope**:
- Adding new features to replace removed stubs

**Findings addressed**: #4, #5, #6

**Changes**:

1. **Remove `focusDebrief`**: Delete state declaration (L40), setter call (L93-95), `dismissFocusDebrief` callback (L211-213), and remove from return object (L225, L229).

2. **Remove `handleDismissPrep`**: Delete callback (L201-205), remove from return object (L229). If prep dismissal is needed later, it can be re-added.

3. **Remove `handleAddMeetingContext`**: Delete empty stub (L207-209), remove from return object (L229).

4. **Remove `focus:debrief-complete`** handler branch (L93-95) from the onMessage listener.

**Dependencies**: Verify no other files import `focusDebrief`, `handleDismissPrep`, `handleAddMeetingContext`, or `dismissFocusDebrief` from useMeeting. (Confirmed: none do.)

**Acceptance criteria**:
- [ ] useMeeting return type no longer includes `focusDebrief`, `handleDismissPrep`, `handleAddMeetingContext`, `dismissFocusDebrief`
- [ ] TypeScript compiles cleanly
- [ ] No runtime errors in Meeting view

---

## Packet C: Type Safety & Error Display (QUALITY)

**Objective**: Replace `unknown` types with proper interfaces. Surface errors distinctly from debrief content.

**Scope**:
- `src/renderer/hooks/useMeeting.ts` -- state types and bus message parsing
- `src/renderer/views/MeetingView.tsx` -- error state display

**Non-scope**:
- Backend message format changes

**Findings addressed**: #7, #9, #18

**Changes**:

1. **Define meeting data interfaces** in useMeeting.ts (or shared/types.ts):

```typescript
interface MeetingPrepData {
  summary: string;
  attendees?: string[];
  agenda?: string[];
  context?: string;
}

interface MeetingDebriefData {
  summary: string;
  decisions?: string[];
  actionItems?: string[];
  error?: string;
}

interface MeetingBusMessage {
  type: string;
  payload?: {
    kind?: string;
    phase?: string;
    content?: string;
    meetingInfo?: string;
  };
  phase?: string;
  prep?: unknown;
  debrief?: unknown;
  card?: MeetingCoachingCard;
}
```

2. **Replace `unknown` state types** (useMeeting L37-39) with `string | MeetingPrepData | null`, etc.

3. **Add a `debriefError` state** to useMeeting. In `handleEndMeeting`, set it on failure instead of setting `meetingDebrief` to the error string. Pass it to MeetingView as a separate prop.

4. **Add a loading spinner** for prep phase when `meetingPrep` is null (MeetingView L137 area).

5. **Pass meaningful data to `digest.generate()`** (useMeeting L176) instead of empty strings. At minimum, read transcript from session store or memory blocks.

**Dependencies**: Packet A (backend wiring) should land first so debrief errors can be tested end-to-end.

**Acceptance criteria**:
- [ ] No `unknown` types in useMeeting state declarations
- [ ] Failed debrief displays an error banner, not error text styled as debrief content
- [ ] Prep phase shows a spinner/skeleton while waiting for data
- [ ] TypeScript compiles with strict null checks

---

## Packet D: UI Polish & Accessibility (DESIGN)

**Objective**: Improve visual hierarchy, add missing accessibility features, and align coaching cards with design system.

**Scope**:
- `src/renderer/views/MeetingView.tsx`
- `src/renderer/components/MeetingCoachingCards.tsx`

**Non-scope**:
- Data flow changes
- New features

**Findings addressed**: #12, #13, #14, #15

**Changes**:

1. **Add `aria-live="polite"` region** around the phase subtitle (MeetingView L76-89) so screen readers announce phase transitions.

2. **Add keyboard dismiss** to coaching cards: `onKeyDown={(e) => { if (e.key === 'Escape' || e.key === 'Enter') onDismiss(card.id); }}` with `tabIndex={0}` on the card container (MeetingCoachingCards L57).

3. **Replace hardcoded RGBA** in CARD_STYLES (MeetingCoachingCards L18-37) with design system token references:
   - `bg`: Use `color-mix(in srgb, var(--accent-success) 10%, transparent)` or define `--coaching-say-bg` etc.
   - `border`: Similar approach.

4. **Fix coaching card width**: Change from hardcoded `20rem` to `100%` (MeetingCoachingCards L52). Let the parent container (`maxWidth: 40rem`) control sizing.

5. **Promote the timer** during active meetings: Increase from `2rem` to `3rem` or larger. Make it the visual anchor of the active phase.

6. **Add `:focus-visible` styles** to all buttons. This requires extracting inline styles to CSS classes (or using a utility approach).

7. **Add confirmation for "End Meeting"**: Either a second click ("Click again to confirm") or a brief dialog.

**Dependencies**: None

**Acceptance criteria**:
- [ ] Screen reader announces phase transitions
- [ ] Coaching cards dismissable via keyboard (Escape key)
- [ ] No hardcoded color values in MeetingCoachingCards
- [ ] Active meeting timer is the most prominent visual element
- [ ] End Meeting has some form of confirmation guard

---

## Packet E: Modernization & Performance (REFACTOR)

**Objective**: Apply React best practices, reduce unnecessary re-renders, extract inline styles.

**Scope**:
- `src/renderer/views/MeetingView.tsx`
- `src/renderer/hooks/useMeeting.ts`
- `src/renderer/components/MeetingCoachingCards.tsx`

**Non-scope**:
- Feature additions

**Findings addressed**: #10, #11, #16

**Changes**:

1. **Wrap MeetingView in `React.memo()`** to prevent re-renders when parent state changes that don't affect meeting props.

2. **Extract `renderContent`** (MeetingView L59-67) to a shared utility in `src/renderer/lib/` since it's a pure function with no component dependencies.

3. **Create `MeetingView.module.css`** (or add classes to `globals.css`) to replace inline styles. Key classes:
   - `.meeting-container`, `.phase-header`, `.meeting-card`, `.meeting-timer`, `.meeting-btn-primary`, `.meeting-btn-danger`, `.meeting-btn-muted`
   - Include hover/focus-visible states in CSS.

4. **Filter bus messages earlier**: In useMeeting's `onMessage` handler (L67-115), add an early return for messages that are clearly not meeting-related (e.g., check `m.type` or `m.from` before processing). Most bus messages are not meeting-related.

5. **Simplify coaching card array logic** (useMeeting L137): Replace the complex double-slice with a clearer approach:
   ```typescript
   setCoachingCards((prev) => [...prev, ...newCards].slice(-5));
   ```

6. **Guard against double-dismiss** (useMeeting L215-222): Check if the card exists before attempting timer cleanup:
   ```typescript
   const dismissCoachingCard = useCallback((id: string) => {
     setCoachingCards((prev) => {
       const exists = prev.some((c) => c.id === id);
       if (!exists) return prev; // Already dismissed by auto-timer
       return prev.filter((c) => c.id !== id);
     });
     const timer = cardTimersRef.current.get(id);
     if (timer) {
       clearTimeout(timer);
       cardTimersRef.current.delete(id);
     }
   }, []);
   ```

**Dependencies**: Packet D (CSS extraction) should land first or be combined.

**Acceptance criteria**:
- [ ] MeetingView does not re-render when unrelated App state changes (verify with React DevTools Profiler)
- [ ] No inline `style={{}}` objects in MeetingView (all moved to CSS)
- [ ] `renderContent` is importable from `src/renderer/lib/`
- [ ] Bus message handler has early-exit for non-meeting messages

---

## Packet Dependency Graph

```
Packet A (Backend Wiring)  ──┐
                              ├──> Packet C (Type Safety)
Packet B (Dead Code Cleanup) ─┘
                                        │
Packet D (UI/A11y) ─────────────────────┤
                                        │
                                        v
                              Packet E (Modernization)
```

**Recommended execution order**: A + B (parallel) --> C --> D --> E
