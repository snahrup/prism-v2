# AUDIT: MeetingView.tsx

**File**: `src/renderer/views/MeetingView.tsx`
**Audited**: 2026-03-11
**Backend**: `src/core/agents/listener-agent.ts`, `src/core/agents/memory-agent.ts`, `src/core/agents/summary-agent.ts`
**Hooks**: `src/renderer/hooks/useMeeting.ts` (MODIFIED)
**Component**: `src/renderer/components/MeetingCoachingCards.tsx`
**Preload**: `src/preload/index.ts` (agents.onMessage, analyst.onSuggestion, blocks.get, digest.generate)
**IPC Bridge**: `src/main/ipc-bridge.ts`
**Types**: `src/shared/types.ts`, `src/shared/agent-types.ts`, `src/shared/message-types.ts`

---

## Summary

MeetingView is a lifecycle view consolidating meeting prep, live coaching cards, active timer, and debrief into one screen. The view component itself is a clean presentational component with no bugs. The bugs were all in the `useMeeting` hook which supplies data to the view -- three significant issues (all fixed) relating to disconnected data pipelines. The meeting coaching system was completely dead at runtime because `useMeeting` listened for bus message types that the backend never emits, and neither start nor end meeting actions communicated with the backend.

**Core problem fixed**: The `useMeeting` hook now subscribes to `analyst:suggestion` events (where the listener agent's coaching output actually flows) and transforms them into coaching cards during active meetings. It also reads the `meeting_context` memory block on meeting start and triggers debrief generation via `digest.generate` on meeting end.

**Remaining backend gap**: No automated meeting lifecycle exists. Calendar-triggered meeting detection, automatic prep generation, and meeting mode switching in the listener agent all require backend work (documented below).

---

## Frontend Bugs Found & Fixed

### F1 [HIGH]: Coaching cards never arrive — wrong event subscription

- **Severity**: High (core feature completely dead)
- **Root cause**: `useMeeting` subscribed only to `window.prism.agents.onMessage()` and filtered for `m.type === 'meeting:coaching-card'`. This type is never emitted by any backend component. The listener agent's coaching output (SAY THIS, CORRECTION, DATA, HEADS UP) flows through the bus as `analyst-report` kind, which the ipc-bridge forwards as `analyst:suggestion` events. The `useMeeting` hook never subscribed to `analyst:suggestion`.
- **Impact**: Coaching cards were always empty during active meetings. The listener agent was producing coaching output that went nowhere in the meeting view.
- **Fix**: Added subscription to `window.prism.analyst.onSuggestion()` in the `useMeeting` hook. During active meeting phase, analyst suggestions are transformed into `MeetingCoachingCard` objects with proper type mapping (`suggest` -> `say-this`, `correction` -> `correction`, `data` -> `data`, `status` -> `heads-up`). Cards are auto-dismissed after 8 seconds. A `meetingPhaseRef` ref is used so the callback always sees the current phase without needing to be recreated.

### F2 [HIGH]: "End Meeting" produces infinite "Generating debrief..." with no generation

- **Severity**: High (broken UX, stuck state)
- **Root cause**: `handleEndMeeting` called `setMeetingPhase('debrief')` but never triggered any debrief generation. The view shows "Generating debrief..." text during the `debrief` phase, but no code ever called the summary agent or transitioned to `debrief-complete`. The user was stuck in a dead-end state.
- **Impact**: After ending a meeting, the user sees "Generating debrief..." forever with no way to recover except clicking Dismiss (which doesn't appear until `debrief-complete` phase).
- **Fix**: `handleEndMeeting` now calls `window.prism.digest.generate('', '')` to trigger the summary agent, which reads `meeting_context`, `transcript_summary`, and other blocks to produce a digest. On success, it sets `meetingDebrief` with the result and transitions to `debrief-complete`. On failure, it shows the error message and still transitions to `debrief-complete` so the user can dismiss.

### F3 [MEDIUM]: "Start Meeting" doesn't populate meeting context from backend

- **Severity**: Medium (missed data source)
- **Root cause**: `handleStartMeeting` only set local React state (`meetingPhase` and `meetingStartedAt`). It never read any existing meeting data from the backend. The listener agent actively maintains a `meeting_context` memory block with decisions and action items, but this data was never fetched.
- **Impact**: The "Meeting Info" card section was always empty, even when the listener agent had accumulated meeting context from ongoing transcription.
- **Fix**: `handleStartMeeting` now reads the `meeting_context` memory block via `window.prism.blocks.get('meeting_context')` and populates `meetingInfo` with its value. This is wrapped in a try/catch since it's non-critical.

### F4 [MEDIUM]: Bus message payload inspection missing

- **Severity**: Medium (future-proofing)
- **Root cause**: The hook only checked for legacy `meeting:*` message types at the top level of the bus message. But the ipc-bridge forwards bus messages with `type: 'report'` and meeting data nested inside `payload`. The hook never inspected `payload.kind` for meeting-specific report types.
- **Impact**: Even if the backend starts emitting meeting reports through the bus (e.g., `payload.kind === 'meeting-phase-change'`), the hook wouldn't pick them up.
- **Fix**: Added payload inspection for bus messages with `type === 'report'`. Checks `payload.kind` for `meeting-phase-change`, `meeting-prep`, and `meeting-debrief` to handle future backend meeting lifecycle events.

---

## Backend Issues (DOCUMENTED ONLY -- not fixed)

### B1 [CRITICAL]: No automated meeting lifecycle coordinator

- **File**: `src/core/agents/listener-agent.ts`, `src/main/ipc-bridge.ts`
- **Issue**: There is no backend service that watches calendar events, detects meeting start/end, and emits meeting lifecycle events. The listener agent has a `mode` property and a `meeting` mode prompt (`MODE_INSTRUCTIONS.meeting`), but nothing ever switches it to meeting mode. Calendar events from MS Graph are available via the calendar tools, but there's no automated watcher that says "a meeting is starting in 2 minutes, switch to meeting mode."
- **Fix needed**: Either:
  1. Add a meeting lifecycle coordinator that polls calendar events and emits phase-change bus messages, OR
  2. Add a proactive rule (the engine already has `builtin-meeting-prep` pattern) that triggers mode switches, OR
  3. Wire `handleStartMeeting` to send an IPC message that switches the listener agent's `mode` property to `'meeting'`

### B2 [HIGH]: No meeting IPC namespace in preload

- **File**: `src/preload/index.ts`
- **Issue**: There is no `window.prism.meeting` namespace. Meeting start/end actions should have dedicated IPC channels like `meeting:start` and `meeting:end` rather than relying on generic bus messages or chat directives. Currently `handleStartMeeting` uses `blocks.get()` as a workaround.
- **Fix needed**: Add a `meeting` namespace to preload with `start`, `end`, `status`, `onPhaseChange` channels. Add corresponding IPC handlers that coordinate the listener agent's mode switching.

### B3 [HIGH]: Listener agent mode never switches to 'meeting'

- **File**: `src/core/agents/listener-agent.ts` (line 69: `mode: AssistantMode = 'proactive'`)
- **Issue**: The listener agent defaults to `proactive` mode and nothing changes it. The `meeting` mode provides specialized short-form coaching (SAY THIS / CORRECTION / DATA / HEADS UP format), but this mode is never activated. The agent always runs in proactive mode, which produces longer conversational responses.
- **Fix needed**: Wire the meeting start flow to set `agents.listener.mode = 'meeting'` via IPC or bus message. Wire meeting end to restore previous mode.

### B4 [MEDIUM]: Meeting prep generation not implemented

- **File**: No file exists for this feature
- **Issue**: The MeetingView has a "Meeting Prep" section that shows during the `prep` phase, but no backend code generates meeting prep. Calendar event details, attendee context from `people_network`, and relevant Jira tickets could be assembled into prep materials.
- **Fix needed**: Create a meeting prep service that reads the upcoming calendar event, cross-references attendees with `people_network`, and generates a prep briefing. Emit `meeting-prep` bus report.

### B5 [LOW]: `useMeeting` focus debrief data is unused

- **File**: `src/renderer/hooks/useMeeting.ts`
- **Issue**: The hook handles `focus:debrief-complete` messages and exposes `focusDebrief` / `dismissFocusDebrief`, but no component ever consumes these values. The focus mode debrief data is collected but never displayed.
- **Fix needed**: Either remove the focus debrief handling or add a FocusDebriefModal component.

---

## Data Path Trace

```
BEFORE FIX:
  User clicks "Start Meeting"
    -> useMeeting.handleStartMeeting()
    -> setMeetingPhase('active'), setMeetingStartedAt(Date.now())
    -> [DEAD END: no backend notification, no data fetched]

  Coaching card flow:
    Listener Agent analyzes transcript
    -> _postAnalystReport() posts analyst-report to bus
    -> IPC bridge forwards as 'analyst:suggestion' to renderer
    -> useMeeting listens for 'meeting:coaching-card' on agents.onMessage
    -> [NEVER ARRIVES -- wrong channel, wrong event type]

  User clicks "End Meeting"
    -> useMeeting.handleEndMeeting()
    -> setMeetingPhase('debrief')
    -> [STUCK: "Generating debrief..." forever, no generation triggered]

AFTER FIX:
  User clicks "Start Meeting"
    -> useMeeting.handleStartMeeting()
    -> setMeetingPhase('active'), setMeetingStartedAt(Date.now())
    -> reads meeting_context block via window.prism.blocks.get()
    -> populates meetingInfo with existing context

  Coaching card flow:
    Listener Agent analyzes transcript
    -> _postAnalystReport() posts analyst-report to bus
    -> IPC bridge forwards as 'analyst:suggestion' to renderer
    -> useMeeting subscribes to window.prism.analyst.onSuggestion()
    -> during active meeting: transforms suggestions into MeetingCoachingCards
    -> cards render in MeetingCoachingCards component, auto-dismiss after 8s

  User clicks "End Meeting"
    -> useMeeting.handleEndMeeting()
    -> setMeetingPhase('debrief')
    -> calls window.prism.digest.generate() to trigger summary agent
    -> summary agent reads meeting_context, transcript_summary, etc.
    -> on completion: sets meetingDebrief, transitions to debrief-complete
    -> on failure: shows error message, still transitions to debrief-complete
```

---

## Prop Flow Verification

```
App.tsx
  -> useMeeting() hook
    -> meetingPhase, meetingPrep, meetingDebrief, meetingInfo, meetingStartedAt
    -> coachingCards, dismissCoachingCard
    -> handleStartMeeting, handleEndMeeting, handleClearMeeting
  -> ViewRouter (props passed through)
    -> MeetingView (receives all props correctly, types match)
      -> MeetingCoachingCards (receives cards + onDismiss correctly)
```

All prop types match between ViewRouter and MeetingView. The `meetingPrep`/`meetingDebrief`/`meetingInfo` props are cast from `unknown` to `string | Record<string, unknown>` in ViewRouter (lines 195-197), which matches MeetingView's prop types. The `renderContent` helper in MeetingView safely handles both shapes.

---

## Files Modified

| File | Change |
|------|--------|
| `src/renderer/hooks/useMeeting.ts` | Fixed coaching card subscription (F1), wired debrief generation (F2), added meeting context read on start (F3), added bus payload inspection (F4) |

## Files Read (not modified)

| File | Why |
|------|-----|
| `src/renderer/views/MeetingView.tsx` | Primary audit target -- confirmed no bugs in the view itself |
| `src/renderer/components/MeetingCoachingCards.tsx` | Verified card rendering and type alignment |
| `src/renderer/components/ViewRouter.tsx` | Verified prop forwarding and lazy import pattern |
| `src/renderer/App.tsx` | Verified useMeeting hook consumption and prop plumbing |
| `src/preload/index.ts` | Verified available IPC namespaces (no meeting namespace exists) |
| `src/global.d.ts` | Verified type declarations match preload |
| `src/main/ipc-bridge.ts` | Traced bus message forwarding, confirmed analyst:suggestion path |
| `src/core/agents/listener-agent.ts` | Confirmed coaching output flow and meeting mode support |
| `src/core/storage/memory-blocks.ts` | Verified getBlock() return shape for meeting_context read |
| `src/shared/types.ts` | Verified data shapes |
| `src/shared/agent-types.ts` | Verified MemoryBlockSchema, confirmed meeting_context block exists |
| `src/shared/message-types.ts` | Verified BusMessage shape, confirmed no meeting message types |

---

## Component Assessment

| Aspect | Rating | Notes |
|--------|--------|-------|
| Layout/Styling | Good | Claude Cowork design system, proper card structure |
| Prop Interface | Good | Clean, well-typed, sensible defaults |
| Timer Logic | Good | Ticks every 15s, proper cleanup |
| Coaching Cards | Fixed | Now receives cards via analyst:suggestion during meetings |
| Debrief Generation | Fixed | Now triggers summary agent, handles success/failure |
| Meeting Context | Fixed | Reads meeting_context block on start |
| Backend Wiring | Partial | Manual flow works; automated calendar-triggered flow needs backend |
| Error Handling | Good | renderContent wraps JSON.stringify; debrief catches failures |
| Accessibility | Poor | No ARIA labels, no keyboard navigation on buttons |
| Cleanup | Good | useEffect properly cleans up timers and subscriptions |
