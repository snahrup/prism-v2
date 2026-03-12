# AUDIT: CalendarView.tsx

**File**: `src/renderer/views/CalendarView.tsx` (767 lines post-fix)
**Auditor**: Claude Agent
**Date**: 2026-03-11
**Status**: FIXED (frontend) / DOCUMENTED (backend)

---

## Summary

CalendarView is a calendar integration view providing Agenda, Day, and Week views with event creation and meeting response capabilities. The view is fully built out with proper sub-components (AgendaView, DayView, WeekView, EventCard) and clean Claude Cowork design system styling.

**Critical finding**: The entire view is non-functional because `window.prism.calendar` does not exist -- there is no `calendar` namespace in the preload script, no IPC handlers in the bridge, and no calendar API routes. The view was ported from Prism v1 but the backend integration was never wired up. All fixes below are defensive measures to prevent crashes until the backend is implemented.

---

## Frontend Bugs Found & Fixed

### CRITICAL

| # | Bug | Fix | Line(s) |
|---|-----|-----|---------|
| 1 | **`window.prism.calendar` does not exist** -- preload exposes no `calendar` namespace. Every call to `cal.getEvents()`, `cal.getUpcoming()`, `cal.respondToMeeting()`, `cal.createEvent()` silently no-ops or could crash if `prism` itself were unavailable. | Changed `(window as any).prism.calendar` to `(window as any).prism?.calendar` with optional chaining for defensive access. Added `cal` to all `useCallback` dependency arrays. | 147 |
| 2 | **`onBack` prop accepted but never used** -- users have no way to navigate back to the Listening view. Every other lazy-loaded view receives and renders a back button. | Added `ArrowLeft` import, added header section with back button calling `onBack()`, matching the pattern from other views. | 11, 277-285 |

### HIGH

| # | Bug | Fix | Line(s) |
|---|-----|-----|---------|
| 3 | **State updates after unmount** -- All async callbacks (`loadEvents`, `loadUpcoming`, `handleRefresh`, `respondToMeeting`, `handleCreate`) perform `setState` calls after `await` without checking if the component is still mounted. If the user navigates away while a request is in flight, React will log "Can't perform a React state update on an unmounted component" warnings. | Added `mountedRef` (useRef) with cleanup effect. All async setState calls now guard with `if (!mountedRef.current) return`. | 138-141, 157-164, 172, 183, 217, 241, 249 |
| 4 | **`respondToMeeting` missing `cal` in dependency array** -- `useCallback` captures `cal` via closure but does not list it in deps. If `cal` reference ever changed (unlikely but technically incorrect), the callback would use a stale value. | Added `cal` to dependency array. | 221 |
| 5 | **`handleCreate` missing `cal` in dependency array** -- Same stale closure issue as #4. | Added `cal` to dependency array. | 251 |
| 6 | **`loadEvents` missing `cal` in dependency array** -- Same issue. | Added `cal` to dependency array. | 166 |
| 7 | **`loadUpcoming` has empty dependency array** -- Never re-runs even if `cal` becomes available after initial mount. | Added `cal` to dependency array. | 175 |

### MEDIUM

| # | Bug | Fix | Line(s) |
|---|-----|-----|---------|
| 8 | **`event.attendees` null crash** -- `event.attendees.length` at line 596 and `event.attendees.filter()` at line 600 will throw TypeError if `attendees` is `undefined` or `null`. While the TypeScript type says `CalendarAttendee[]`, real API responses may omit it. | Changed `event.attendees.length > 0` to `event.attendees?.length > 0`. The subsequent `.filter()` call is safe due to short-circuit evaluation. | 596 |

### LOW

| # | Issue | Status |
|---|-------|--------|
| 9 | **Dead types**: `FreeBusySlot` and `AvailabilityResult` interfaces are defined (lines 17-29) but never referenced outside their own definitions. | NOT FIXED -- likely planned for availability-checking feature. |
| 10 | **`BusyStatus` import** is only used inside the dead `FreeBusySlot` interface. | NOT FIXED -- same rationale as #9. |

---

## Backend Issues (DOCUMENTED ONLY -- NOT FIXED)

### CRITICAL: Missing Calendar IPC/Preload Infrastructure

The CalendarView calls `window.prism.calendar.*` methods, but the entire calendar namespace is missing from the stack:

1. **`src/preload/index.ts`** -- No `calendar` namespace exposed via `contextBridge.exposeInMainWorld`. The preload defines 17 namespaces (chat, audio, vision, blocks, settings, agents, observations, cortex, directives, tools, sessions, listener, analyst, digest, tasks, subprocess, bus, window, emailTemplates, notify, interventions, approvals, proactive, elevenlabs, global) but not `calendar`.

2. **`src/global.d.ts`** -- No `calendar` property in the `Window.prism` type declaration. TypeScript cannot see it, which is why the view uses `(window as any).prism.calendar`.

3. **`src/main/ipc-bridge.ts`** -- No `calendar:*` IPC handlers registered. The bridge has 18 numbered sections but none for calendar operations.

4. **No calendar API routes** -- `src/core/api/routes/` has no calendar route file. The Hono server does not expose calendar endpoints.

**Required backend work to make CalendarView functional:**

| File | What to add |
|------|-------------|
| `src/preload/index.ts` | `calendar` namespace with `getEvents`, `getUpcoming`, `respondToMeeting`, `createEvent` methods |
| `src/global.d.ts` | `calendar` type declaration in `Window.prism` |
| `src/main/ipc-bridge.ts` | IPC handlers for `calendar:getEvents`, `calendar:getUpcoming`, `calendar:respondToMeeting`, `calendar:createEvent` |
| `src/core/api/routes/calendar.ts` | (New file) Hono routes for calendar CRUD |
| `src/core/api/server.ts` | Mount calendar routes |

**Existing backend calendar infrastructure that IS available** (just not wired to the frontend):
- `src/core/integrations/ms-graph.ts` -- MS Graph client with calendar methods
- `src/core/tools/builtin/calendar.ts` -- Calendar tool definitions for agents
- `src/core/directives/plugins/calendar.ts` -- Calendar directive plugin for chat

### MEDIUM: `actions.ts` Route Observations

The `actions.ts` routes file (provided for review) is not related to CalendarView. It handles the Actions queue (approve/reject). No calendar-specific issues found in it. However:

- The `JSON.parse(row.payload)` on line 32 has no try/catch -- a corrupted payload row would crash the entire GET /actions endpoint.
- No pagination support beyond `limit` -- no offset parameter for large result sets.

### MEDIUM: `claude.ts` Observations

The `claude.ts` file is a vision-only client (`ClaudeVisionClient`) and has no calendar-related functionality. It is correctly scoped.

---

## Comparison with Desired End-State (Meetings.tsx)

The desired end-state mockup (`audits/desired-endstate/client/src/pages/Meetings.tsx`) shows significantly richer meeting UX patterns that CalendarView currently lacks:

| Feature | Mockup | CalendarView | Gap |
|---------|--------|-------------|-----|
| Status filters (all/upcoming/live/ended) | Yes | No | Missing -- CalendarView has no status filter |
| Live meeting banner with PulseIndicator | Yes | No | No live meeting awareness at all |
| Meeting detail dialog with tabs | Yes (Assists/Pre-Brief/Summary/Transcript/Agenda/Key Moments/Context) | No | Events are flat cards only; no detail expansion |
| Meeting assist cards with urgency levels | Yes | No | No AI assist integration |
| Confidence bars on assists | Yes | No | N/A since no assists |
| Animated transitions (Framer Motion) | Yes | No | CalendarView uses no animation library |
| Open loops / decisions tracking | Yes | No | No meeting intelligence features |
| Sentiment analysis display | Yes | No | No NLP integration |
| Key moments with timestamps | Yes | No | No moment detection |

**Assessment**: CalendarView is a calendar event viewer/manager. The mockup Meetings.tsx is a meeting intelligence hub. These serve different purposes -- CalendarView handles CRUD and schedule viewing, while Meetings.tsx handles AI-assisted meeting coaching. CalendarView would need to evolve substantially or be supplemented by MeetingView to match the mockup's capabilities.

---

## Files Modified

- `src/renderer/views/CalendarView.tsx` -- 8 bugs fixed

## Files Reviewed (No Changes)

- `src/core/api/routes/actions.ts`
- `src/core/integrations/claude.ts`
- `src/preload/index.ts`
- `src/shared/types.ts`
- `src/global.d.ts`
- `src/main/ipc-bridge.ts`
- `src/renderer/components/ViewRouter.tsx`
- `src/renderer/globals.css`
- `audits/desired-endstate/client/src/pages/Meetings.tsx`
