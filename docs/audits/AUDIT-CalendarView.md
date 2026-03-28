# AUDIT: CalendarView.tsx

**File**: `src/renderer/views/CalendarView.tsx` (767 lines)
**Date**: 2026-03-25
**Auditor**: 3-Pass Full Audit (Truth + Design + Modernization)

---

## PASS 1: TRUTH AUDIT — Data Flow Classification

### Architecture Map

```
CalendarView.tsx
  └─ window.prism.calendar.*        (preload/index.ts L525-552)
       └─ ipcRenderer.invoke(...)    (4 channels)
            └─ ipc-bridge.ts L888-934   (ipcMain.handle)
                 └─ MSGraphClient       (src/core/integrations/ms-graph.ts)
                      └─ https://graph.microsoft.com/v1.0/me/calendarView
                           (REAL MS Graph API, auth token required)

HTTP API (parallel path, unused by renderer):
  /api/calendar/* → calendarRoutes → MSGraphClient
```

### Data Flow Table

| Feature | Source | Flow | Classification | Notes |
|---------|--------|------|----------------|-------|
| Load events | `cal.getEvents(start, end)` | IPC → MSGraphClient.getEvents → Graph API `/me/calendarView` | **REAL** | Returns real CalendarEvent[] from MS Graph |
| Load upcoming | `cal.getUpcoming(3)` | IPC → MSGraphClient.getEvents (next 24h, top N) | **REAL** | IPC bridge constructs date range manually |
| Respond to meeting | `cal.respondToMeeting(id, resp)` | IPC → MSGraphClient.respondToEvent → `POST /me/events/{id}/{action}` | **REAL** but **DEAD CODE** | See BUG-001 below |
| Create event | `cal.createEvent(req)` | IPC → MSGraphClient.createEvent → `POST /me/events` | **REAL** | Full field mapping including attendees |
| COM status indicator | `comStatus` state | Set to `'connected'` on success, `'disconnected'` on catch | **MISLEADING** | L125: var is called `comStatus` (COM bridge reference from Prism v1). Actually tracks MS Graph API reachability, not a COM connection |
| FreeBusySlot / AvailabilityResult types | Local interfaces L17-29 | Never used anywhere | **DEAD CODE** | Leftover from planned availability checking feature |

### Critical Bugs

| ID | Severity | Line(s) | Description |
|----|----------|---------|-------------|
| **BUG-001** | **CRITICAL** | L610 | Response buttons gated on `event.meetingStatus === 'received'` but `MSGraphClient.mapMeetingStatus()` (ms-graph.ts L506-516) only ever returns `'meeting'` or `'non-meeting'`. The value `'received'` is in the union type (`shared/types.ts` L182) but **never produced by the mapper**. Result: **response buttons never render**, making accept/tentative/decline completely non-functional. |
| **BUG-002** | Medium | L147 | `const cal = (window as any).prism?.calendar` casts to `any`, bypassing TypeScript safety. The comment says "not yet wired" but calendar IS wired in preload (L525-552) and ipc-bridge (L888-934). The `any` cast is unnecessary — `window.prism.calendar` exists in `global.d.ts` L179. |
| **BUG-003** | Low | L1 | File header comment says "Outlook Calendar integration via COM bridge" — this is a Prism v1 holdover. The integration is via MS Graph REST API, not COM. |
| **BUG-004** | Low | L596 | `event.attendees?.length > 0` — optional chaining on an array property that's always defined per the CalendarEvent type. Not a bug per se, but the `?` suggests uncertainty about the type contract. |

### Unused Imports / Dead Code

| Line(s) | Item | Status |
|----------|------|--------|
| L17-29 | `FreeBusySlot`, `AvailabilityResult` interfaces | Never referenced. Dead. |
| L9 | `CalendarCreateRequest` import | Used in handleCreate (L229). Live. |
| L9 | `BusyStatus` import | Used in FreeBusySlot (dead). Type itself is used implicitly via BUSY_STATUS_CONFIG keys. |

---

## PASS 2: INTERFACE DESIGN AUDIT

### Visual Hierarchy

| Aspect | Assessment | Details |
|--------|------------|---------|
| Header | Good | Clean back-button + title + subtitle pattern. Consistent with other views. |
| "Next up" strip | Good | Horizontal pill layout with clock icons. Compact, scannable. |
| View mode tabs | Good | Agenda/Day/Week toggle with accent highlight. |
| Date navigation | Good | Prev/Today/Next with chevrons. Standard calendar pattern. |
| Event cards | Good | Consistent card treatment with busy-status color coding. |
| Week view | Fair | 7-column grid works but events are very small at narrow widths. No responsive breakpoint. |
| Create form | Fair | Grid layout, functional but no validation feedback. |

### Information Density

| Area | Issue | Line(s) |
|------|-------|---------|
| Upcoming strip | At 3 events, horizontal pills can overflow. No overflow handling (scroll, ellipsis, or "+N more"). | L291-305 |
| Day view hours | Only shows 8 AM - 6 PM (DAY_HOURS = 8..18). Early/late events invisible. | L55 |
| Week view | Events truncated to 1 line. No indication of event count overflow per day cell. | L745-757 |
| Event card | Organizer always shown even when user is organizer. No "You" shorthand. | L605-607 |

### Interaction States

| Interaction | Has Loading? | Has Error? | Has Empty? | Has Disabled? |
|-------------|-------------|------------|------------|---------------|
| Initial load | Yes (Loader2 spinner) | No — silently sets `comStatus` | N/A | N/A |
| Refresh | Yes (spinning icon) | No (swallowed) | N/A | Yes (disabled during refresh) |
| Respond to meeting | Yes (per-event spinner) | No (console.error only) | N/A | Yes (opacity 0.6) |
| Create event | Yes (Loader2 in button) | No (console.error only) | N/A | Yes (opacity 0.6) |
| Empty state | N/A | N/A | Yes — Agenda only (L511-518) | N/A |

**Missing**: No error toast/banner for any failure. User sees no feedback when operations fail.

### Design System Compliance

| Token | Used Correctly? | Notes |
|-------|----------------|-------|
| `--accent-primary` | Yes | View tabs, create button, today highlight |
| `--bg-elevated` / `--bg-secondary` | Yes (via `.prism-card`, `.prism-panel`) | |
| `--text-primary/secondary/tertiary` | Yes | Proper hierarchy |
| `--border-subtle` | Yes | Separators, card borders |
| `--radius-md` / `--radius-sm` | Yes | |
| `--font-ui` | Partial | Used in `inputStyle()` only. Body text relies on CSS cascade. |
| `--font-mono` | Via `.mono-text` class | Used for hour labels in Day view. |
| Grid background | Yes | `.prism-grid-bg` on root div |

### Accessibility

| Issue | Severity | Line(s) |
|-------|----------|---------|
| No `aria-label` on navigation buttons (back, prev, next, today, refresh) | Medium | L278, L346, L349, L352, L361 |
| No `aria-current="date"` on today column in week view | Low | L714 |
| No keyboard navigation for week view day selection | Medium | L732 (div with onClick, not button) |
| No `role="grid"` or `role="row"` on week view grid | Medium | L711 |
| Color-only busy status differentiation (no pattern/icon alternative) | Low | L39-45 |
| Create form inputs have no `id`/`htmlFor` label association | Medium | L405-416 |
| No focus management when create form opens/closes | Low | L366-369 |

---

## PASS 3: MODERNIZATION AUDIT

### React Patterns

| Issue | Severity | Line(s) | Recommendation |
|-------|----------|---------|----------------|
| 6 separate `useState` calls for create form | Medium | L129-135 | Extract to `useReducer` or a `useCreateEventForm` hook |
| `(window as any).prism?.calendar` bypasses types | Medium | L147 | Use `window.prism.calendar` directly — it's typed in global.d.ts |
| Inline style objects created every render | Medium | Throughout | Extract to `const` outside component or use CSS classes |
| `mountedRef` pattern for async safety | Low | L138-141 | Consider `useAbortController` or React 18 cleanup patterns |
| `actionLoading` as `Set<string>` in state | Low | L126 | Sets in React state can be tricky (reference equality). Working but fragile. |
| All sub-components defined in same file | Low | All | File is 767 lines. Consider extracting EventCard, AgendaView, DayView, WeekView to `components/calendar/` |

### TypeScript

| Issue | Severity | Line(s) | Recommendation |
|-------|----------|---------|----------------|
| `(window as any).prism?.calendar` | Medium | L147 | Remove `any` cast. `window.prism.calendar` is typed. |
| `FreeBusySlot`, `AvailabilityResult` unused | Low | L17-29 | Remove dead interfaces |
| `textTransform: 'uppercase' as const` | Low | L460 | Unnecessary `as const` — CSSProperties already allows `'uppercase'` |
| Sub-component props are inline object types | Low | L503-509, L551-556, etc. | Extract to named interfaces for readability |

### Performance

| Issue | Severity | Line(s) | Recommendation |
|-------|----------|---------|----------------|
| `loadEvents` and `loadUpcoming` fire independently — two awaits | Low | L177-178 | Already parallel via separate useEffects. Fine. |
| `groupEventsByDate` + `sortedDateKeys` recompute from same source | Low | L255-256 | Both are `useMemo`-wrapped. Fine. |
| Week view: `events.filter(...)` inside `.map()` per day | Low | L729 | Pre-group events by date once. Minor for <200 events. |
| Day view: `timedEvents.filter(...)` per hour in `.map()` | Low | L662 | Same — pre-group by hour. Minor. |
| No debounce on rapid date navigation clicks | Low | L188-202 | Could fire many API calls in quick succession |

### CSS / Styling

| Issue | Severity | Line(s) | Recommendation |
|-------|----------|---------|----------------|
| Massive inline `style={{}}` objects on nearly every element | High | Throughout (50+ instances) | Extract to CSS modules, Tailwind utilities, or a `calendarStyles` constants object |
| `inputStyle()` and `labelStyle()` return new objects every call | Low | L443-465 | Make them `const` outside the function, or CSS classes |
| Mix of Tailwind utility classes and inline styles on same elements | Medium | e.g., L275, L288, L561 | Pick one approach for consistency |
| Hardcoded `rgba(196, 112, 75, 0.2)` | Low | L734 | Should use `var(--accent-primary)` with opacity modifier |
| Week view `minHeight: 'calc(100vh - 260px)'` | Medium | L711 | Magic number 260px. Fragile if header height changes. Use flex layout instead. |

### Code Organization

| Issue | Recommendation |
|-------|----------------|
| 767-line single file | Split: `CalendarView.tsx` (main), `components/calendar/EventCard.tsx`, `components/calendar/AgendaView.tsx`, `components/calendar/DayView.tsx`, `components/calendar/WeekView.tsx`, `components/calendar/BusyBadge.tsx` |
| Helper functions at top level | Extract date helpers to `lib/date-utils.ts` — they're general purpose |
| Constants (BUSY_STATUS_CONFIG, etc.) | Extract to `lib/calendar-constants.ts` |
| Create form inline in main component | Extract to `components/calendar/CreateEventForm.tsx` |

### Event Cleanup

| Issue | Line(s) | Notes |
|-------|---------|-------|
| No SSE/WebSocket subscription | N/A | View uses only IPC. No cleanup needed for event streams. |
| No `useEffect` cleanup for data fetching | L177-178 | `mountedRef` guards prevent state updates on unmounted component. Adequate but not ideal. |
| No abort controller for fetch cancellation | L149-166 | If user navigates away mid-fetch, request completes silently. Low risk. |

---

## Summary Scorecard

| Category | Score | Key Issue |
|----------|-------|-----------|
| **Data Integrity** | 7/10 | Backend fully wired and REAL. BUG-001 (dead response buttons) is critical. |
| **UI/UX** | 6/10 | Clean design but no error feedback, limited accessibility, no responsive week view. |
| **Code Quality** | 5/10 | Inline styles everywhere, 767-line monolith, dead code, outdated comments. |
| **TypeScript** | 7/10 | Good type usage overall, marred by unnecessary `any` cast and dead interfaces. |
| **Performance** | 8/10 | Appropriate memoization. Minor filter-in-loop patterns. No blocking issues. |
| **Accessibility** | 4/10 | Missing aria labels, keyboard nav, focus management, semantic roles. |
| **Design System** | 7/10 | Uses tokens and classes correctly. Inconsistent style approach (inline vs Tailwind). |

**Overall**: 6.3/10 — Solid data foundation with real MS Graph integration, but the critical response-button bug, heavy inline styles, and accessibility gaps need attention.
