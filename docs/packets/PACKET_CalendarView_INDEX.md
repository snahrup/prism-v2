# PACKET INDEX: CalendarView Remediation

**Source Audit**: `docs/audits/AUDIT-CalendarView.md`
**Date**: 2026-03-25
**Total Packets**: 7
**Estimated Total Effort**: ~6-8 hours

---

## Sequencing Rationale

Packet 1 fixes the critical bug that makes response buttons non-functional. Packet 2 removes dead code and fixes misleading comments — cleanup before restructuring. Packets 3-4 are the structural split and style extraction. Packet 5 adds error handling. Packet 6 addresses accessibility. Packet 7 is polish (responsive week view, debounce).

Packets 1-2 can ship independently. Packets 3-4 should ship together. Packets 5-7 are independent.

---

## Packet 1: Fix Response Buttons (BUG-001 — Critical)

**Priority**: P0
**Effort**: 30 min
**Files**: `src/core/integrations/ms-graph.ts`, `src/renderer/views/CalendarView.tsx`

### Tasks

1. **Fix `mapMeetingStatus` in ms-graph.ts** (L506-516): Map Graph API `type` values to include `'received'`. The Graph API response type `"singleInstance"` with `responseStatus.response !== "organizer"` should yield `'received'` for meetings where the user was invited. Alternatively, derive `meetingStatus` from a combination of `type` and `responseStatus`.
2. **Alternative approach**: Change the gate in CalendarView.tsx L610 from `meetingStatus === 'received'` to `meetingStatus === 'meeting' && responseStatus !== 'organized'`. This is the safer fix — it shows response buttons for any meeting where the user is not the organizer.
3. **Test**: Verify response buttons appear for meetings where user is an attendee (not organizer). Verify accept/tentative/decline calls succeed.

### Acceptance Criteria
- Response buttons render for meetings where the user is an invited attendee
- Clicking accept/tentative/decline hits the Graph API and refreshes the event list
- Buttons do NOT appear when user is the organizer

---

## Packet 2: Dead Code Removal + Comment Fixes

**Priority**: P1
**Effort**: 15 min
**Files**: `src/renderer/views/CalendarView.tsx`

### Tasks

1. **Remove dead interfaces** (L17-29): Delete `FreeBusySlot` and `AvailabilityResult` — never referenced.
2. **Remove dead import**: `BusyStatus` on L9 is only used by the deleted `FreeBusySlot`. Check if anything else references it; if not, remove.
3. **Fix file header comment** (L1-6): Change "via COM bridge" to "via MS Graph API". Remove "Ported from Prism v1" — this is its own thing now.
4. **Fix comStatus variable** (L125): Rename from `comStatus` to `apiStatus` or `connectionStatus`. Update all references (L125, L159, L162, L308-311).
5. **Remove defensive comment** (L145-146): The "NOTE: window.prism.calendar is not yet wired" comment is incorrect — it IS wired. Remove comment.
6. **Fix any cast** (L147): Change `(window as any).prism?.calendar` to `window.prism.calendar`.

### Acceptance Criteria
- No dead interfaces or misleading comments remain
- TypeScript compiles with no regressions
- Variable names accurately describe what they track

---

## Packet 3: Component Extraction (File Split)

**Priority**: P2
**Effort**: 1.5 hours
**Files**: New files in `src/renderer/components/calendar/`

### Tasks

1. **Create `components/calendar/` directory** with:
   - `EventCard.tsx` — extracted from L551-635 (EventCard + BusyBadge + ResponseBadge)
   - `AgendaView.tsx` — extracted from L503-547
   - `DayView.tsx` — extracted from L639-700
   - `WeekView.tsx` — extracted from L704-766
   - `CreateEventForm.tsx` — extracted from the create form JSX (L398-436) + form state + handleCreate
   - `calendar-constants.ts` — BUSY_STATUS_CONFIG, RESPONSE_CONFIG, DAY_HOURS, WEEK_DAYS
2. **Extract date helpers** to `src/renderer/lib/date-utils.ts`: `formatTime`, `formatDate`, `formatShortDate`, `isSameDay`, `startOfDay`, `addDays`, `getMonday`, `toLocalISOString`, `groupEventsByDate`
3. **Create named prop interfaces** for each sub-component (e.g., `EventCardProps`, `AgendaViewProps`)
4. **Slim CalendarView.tsx** to ~150 lines: imports, state, data loading hooks, layout shell, sub-component composition

### Acceptance Criteria
- CalendarView.tsx < 200 lines
- All sub-components have named prop interfaces
- No behavioral changes — visual output identical
- TypeScript compiles, all imports resolve

---

## Packet 4: Style Extraction (Inline Style Cleanup)

**Priority**: P2
**Effort**: 1.5 hours
**Files**: All calendar component files from Packet 3

### Tasks

1. **Replace inline `style={{}}` objects** with either:
   - CSS classes in a new `styles/calendar.css` (preferred for complex styles), or
   - Tailwind utility classes (for simple one-off styles like padding/margin)
2. **Convert `inputStyle()` and `labelStyle()` functions** to CSS classes (`.calendar-input`, `.calendar-label`)
3. **Replace hardcoded colors**: `rgba(196, 112, 75, 0.2)` in WeekView L734 should use CSS variable
4. **Replace magic number**: `calc(100vh - 260px)` in WeekView L711 with flex-based layout
5. **Standardize approach**: Pick Tailwind-first with CSS escape hatches for complex styles. No more inline `style={{}}`.

### Acceptance Criteria
- Zero inline `style={{}}` objects remain (or <5 for truly dynamic values like computed heights)
- All colors reference CSS custom properties
- No magic pixel numbers
- Visual output identical before/after

---

## Packet 5: Error Handling + User Feedback

**Priority**: P2
**Effort**: 1 hour
**Files**: CalendarView.tsx (or extracted components), potentially a shared toast/banner component

### Tasks

1. **Add error state** (`error: string | null`) to CalendarView
2. **Surface errors from all async operations** (loadEvents, respondToMeeting, handleCreate) — replace `console.error` with user-visible error banner
3. **Add error banner component** at top of view (dismissible, auto-hide after 8s)
4. **Add success feedback** for create event and meeting response (brief toast or inline confirmation)
5. **Add "not configured" state**: When `window.prism.calendar` calls return empty and `apiStatus === 'disconnected'`, show a helpful message about configuring MS Graph credentials in Settings

### Acceptance Criteria
- Failed API calls show a visible error message
- Successful mutations show brief confirmation
- Unconfigured state shows setup guidance
- No `console.error`-only error handling remains

---

## Packet 6: Accessibility

**Priority**: P3
**Effort**: 1 hour
**Files**: All calendar component files

### Tasks

1. **Add `aria-label`** to all icon-only buttons: back, prev date, next date, today, refresh
2. **Add `role="grid"`, `role="row"`, `role="gridcell"`** to week view structure
3. **Convert week view day columns** from `<div onClick>` to `<button>` for keyboard accessibility
4. **Add `aria-current="date"`** to today's column in week view
5. **Associate form labels**: Add `id` to inputs and `htmlFor` to labels in create form
6. **Add focus management**: Auto-focus subject input when create form opens
7. **Add `aria-live="polite"`** to loading/status indicators

### Acceptance Criteria
- All interactive elements are keyboard-navigable
- Screen reader can identify today, navigate week grid, and use create form
- No unlabeled buttons remain

---

## Packet 7: Polish + Responsive

**Priority**: P3
**Effort**: 1 hour
**Files**: WeekView component, CalendarView data loading

### Tasks

1. **Responsive week view**: At narrow widths (<768px), collapse to 1-column stacked layout or switch to agenda view automatically
2. **Debounce date navigation**: Prevent rapid API calls when clicking prev/next quickly. 300ms debounce.
3. **Expand DAY_HOURS range**: Currently 8-18. Make it dynamic based on actual event times (find earliest/latest event, pad by 1 hour)
4. **Upcoming events overflow**: When >3 upcoming events, show first 2 + "+N more" pill
5. **"You" shorthand for organizer**: When `event.organizer` matches the authenticated user, show "You" instead of full name

### Acceptance Criteria
- Week view usable on narrow screens
- No rapid-fire API calls from fast navigation
- Day view shows all events regardless of hour
- Upcoming strip handles overflow gracefully

---

## Dependency Graph

```
Packet 1 (BUG-001 fix) ──── standalone, ship immediately
Packet 2 (dead code)   ──── standalone, ship immediately
Packet 3 (file split)  ──┬─ ship together
Packet 4 (styles)       ──┘
Packet 5 (errors)       ──── after Packet 3 (works on extracted components)
Packet 6 (a11y)         ──── after Packet 3
Packet 7 (polish)       ──── after Packet 3
```
