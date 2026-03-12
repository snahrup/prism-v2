# AUDIT: ListeningView.tsx

**File**: `src/renderer/views/ListeningView.tsx` (608 lines -> 673 lines)
**Audited**: 2026-03-11
**Backend**: `src/core/api/routes/events.ts`, `src/core/api/middleware/sse.ts`
**Hooks**: `src/renderer/hooks/useListening.ts`, `src/renderer/hooks/useStreamCoordinator.ts`, `src/renderer/hooks/useChat.ts`
**Preload**: `src/preload/index.ts` (audio, tasks, listener, analyst, chat namespaces)
**Desired end-state**: `audits/desired-endstate/client/src/pages/Dashboard.tsx`

---

## Summary

ListeningView is the primary orchestrator view -- a split-pane layout with chat/insights on the left and a mini task board on the right, plus a collapsible transcript and stats bar. Unlike other audited views (ActionsView, TaskBoardView), this view was **not fundamentally broken** -- the data sources and shapes are correct. The bugs here are in the "memory leak / cleanup / robustness" category rather than "wrong data model entirely."

The desired end-state (Dashboard.tsx) is a fundamentally different design -- a multi-panel dashboard with Intelligence Fusion, Activity Timeline, Approvals, Meetings, Tickets, and Intervention Ledger cards. The current ListeningView serves a different purpose (real-time listening + chat). The end-state comparison reveals **structural gaps** (no metrics strip, no intelligence fusion panel, no intervention ledger summary) but those are feature additions, not bugs.

---

## Frontend Bugs Found & Fixed

### HIGH: Memory leak — resize handler document listeners not cleaned on unmount
- **Severity**: High (resource leak)
- **Root cause**: `handleResizeStart` adds `mousemove` and `mouseup` listeners to `document`. If the component unmounts while the user is actively dragging, these listeners are never removed.
- **Impact**: Orphaned event listeners on `document` after view switch. Could cause errors if `setChatPanelWidth` fires after unmount.
- **Fix**: Added `resizeCleanupRef` that stores a cleanup function during active drag. A separate `useEffect` calls `resizeCleanupRef.current?.()` on unmount.

### HIGH: Task load effect — no unmount guard, silent error swallowing
- **Severity**: High (setState after unmount + hidden failures)
- **Root cause**: The `.then()` callback from `window.prism.tasks.getAll()` could fire after the component unmounts, calling `setMiniTasks` on a dead component. The `.catch(() => {})` swallowed all errors silently.
- **Impact**: React warning "Can't perform a React state update on an unmounted component." Errors in task loading are invisible.
- **Fix**: Added `disposed` flag checked in both the `.then()` handler and the `onNew` subscription callback. Changed `.catch(() => {})` to `.catch((err) => console.warn(...))`. Added safety check `if (typeof unsub === 'function') unsub()` in cleanup.

### HIGH: Task data null safety — missing fallback for id/title fields
- **Severity**: High (potential crash)
- **Root cause**: Tasks are cast `as any` and accessed directly. If `t.id` or `t.title` is null/undefined, the MiniTaskRow component would render `null` or crash on string operations.
- **Impact**: Crash or blank task row if the IPC returns a task without an `id` or `title` field.
- **Fix**: Added nullish coalescing: `t.id ?? 'task-${Date.now()}'`, `t.title ?? '(untitled)'`.

### HIGH: No mounted ref — multiple effects risk setState after unmount
- **Severity**: High (memory leak / React warning)
- **Root cause**: The listening timer interval could fire `setListeningSecs` after the component unmounts.
- **Impact**: React warning + wasted computation.
- **Fix**: Added `mountedRef` with proper cleanup. Timer interval checks `mountedRef.current` before calling `setListeningSecs`.

### MEDIUM: Auto-open transcript uses stale closure / missing dep
- **Severity**: Medium (lint violation, fragile logic)
- **Root cause**: The `useEffect` at line 111 checked `transcriptOpen` in its body but did not include it in the dependency array `[transcript.length]`. This was intentional ("only auto-open once") but relied on the stale closure always having `false` -- which is fragile if React batching changes.
- **Impact**: Could potentially auto-open the transcript every time `transcript.length` changes if React re-renders between updates.
- **Fix**: Replaced with a `transcriptAutoOpened` ref that gates the one-shot behavior explicitly. No dependency array issue.

### MEDIUM: Insight keys use array index — React reconciliation broken
- **Severity**: Medium (incorrect DOM recycling)
- **Root cause**: `suggestions.slice(-10).map((s, i) => <div key={`insight-${i}`}>...)` uses array index as key. When new suggestions push into the array, all existing insights get new indices, causing React to unmount/remount every insight card instead of appending.
- **Impact**: Flash of re-rendering on every new insight. Loss of any internal state in insight cards.
- **Fix**: Added `insightIdsRef` (a `Map<string, string>`) that assigns a stable ID to each suggestion text the first time it's seen. A module-level counter `nextInsightId()` generates unique keys.

### LOW: Unused destructured props — `startTime`, `deepgramStatus`
- **Severity**: Low (dead code)
- **Root cause**: `startTime` and `deepgramStatus` were destructured from props but never referenced in the JSX or any effect. The timer is now self-managed with `listeningSecs`.
- **Impact**: No runtime issue, but confusing for maintainers.
- **Fix**: Removed `startTime` and `deepgramStatus` from the destructuring. They remain in the Props interface for ViewRouter compatibility (documented with JSDoc `@deprecated` / reserved notes).

### LOW: `chatResponses` and `activeWindow` props never consumed
- **Severity**: Low (dead interface surface)
- **Root cause**: `chatResponses` is declared in Props but never destructured. `activeWindow` is declared but never used in the view.
- **Impact**: Props are passed from ViewRouter but ignored. No crash, just wasted memory.
- **Fix**: Added JSDoc annotations marking `chatResponses` as `@deprecated` and `activeWindow` as reserved for future use. Did not remove from Props to avoid breaking ViewRouter contract.

---

## Backend Issues (DOCUMENTED, NOT FIXED)

### B1: SSE events.ts — no `task:new` or `task:updated` event type
- **Severity**: Medium
- **Location**: `src/core/api/routes/events.ts`
- **Issue**: The SSE event stream routes observation-based events (`block-modified`, `agent-decision`, `failure`, `tool-invoked`, etc.) but there is no explicit `task:new` or `task:updated` event type. The ListeningView subscribes to `window.prism.tasks.onNew()` via IPC, which works for the Electron renderer. But the dashboard (web UI) has no SSE equivalent for task events.
- **Impact**: The standalone web dashboard cannot receive real-time task updates.
- **Recommendation**: Add `task:new` and `task:updated` SSE event types. Subscribe to the task store's EventEmitter in the events route.

### B2: SSE events.ts — cleanup relies on polling, not `request.signal`
- **Severity**: Medium
- **Location**: `src/core/api/routes/events.ts`, lines 153-162
- **Issue**: Cleanup of subscriptions when the client disconnects relies on a `setInterval` polling `writer.open` every 5 seconds. The Hono `Context` exposes `c.req.raw.signal` (an `AbortSignal`) that fires immediately on disconnect. Using it would be more responsive and avoid the 0-5s delay in cleanup.
- **Impact**: Orphaned subscriptions persist for up to 5 seconds after client disconnect. Under load with many reconnecting dashboard clients, this could pile up.
- **Recommendation**: Use `c.req.raw.signal.addEventListener('abort', cleanup)` instead of polling.

### B3: SSE events.ts — no reconnection support (no `Last-Event-ID`)
- **Severity**: Low
- **Location**: `src/core/api/routes/events.ts`
- **Issue**: The SSE endpoint does not read the `Last-Event-ID` header from reconnecting clients, and events are not assigned IDs. If the client disconnects and reconnects, it misses all events during the gap.
- **Impact**: Dashboard SSE reconnections lose events. The Electron renderer uses IPC so this only affects the web dashboard.
- **Recommendation**: Assign monotonic IDs to SSE events. On reconnect, replay events since `Last-Event-ID` from a bounded buffer.

### B4: SSE middleware — `writeRaw` vs `write` inconsistency
- **Severity**: Low
- **Location**: `src/core/api/middleware/sse.ts` + `src/core/api/routes/events.ts`
- **Issue**: `writer.write(type, data)` wraps data in an `SSEEvent` envelope `{ type, data, timestamp }`. `writer.writeRaw(event, data)` sends raw data directly. The events route uses both: `write()` for `memory:update`, `suggestion:new`, `agent:health`, `message:new` and `writeRaw()` for `vision:capture`, `tool:activity`, `observation`. This means clients receive two different JSON shapes depending on the event type.
- **Impact**: Dashboard SSE client must handle both shapes, which is error-prone.
- **Recommendation**: Standardize on `writer.write()` for all events, or document the two shapes explicitly.

### B5: No `tasks:getAll` IPC handler validation
- **Severity**: Low
- **Location**: `src/main/ipc-bridge.ts` (inferred, not read in this audit)
- **Issue**: `window.prism.tasks.getAll()` returns `Promise<unknown>`. The ListeningView casts the result and checks `Array.isArray()`, which is good defensive coding. However, if the backend returns a non-array (e.g., `{ tasks: [...] }` wrapper), the entire task panel silently shows nothing.
- **Impact**: If the IPC handler shape changes, tasks disappear with no error.
- **Recommendation**: Add a shape assertion in the IPC bridge that always returns an array, or add a warning log if the response is not an array.

---

## Comparison to Desired End-State

The desired end-state (`Dashboard.tsx`) is a fundamentally different view architecture:

| Feature | ListeningView (current) | Dashboard.tsx (end-state) |
|---------|------------------------|--------------------------|
| **Layout** | 2-panel: chat+insights / mini task board | Multi-card grid: 2-column + sidebar |
| **Live Sources Strip** | Not present | Top bar showing connected sources with pulse indicators |
| **Key Metrics** | Timer + word count + insight count | 4 animated metric cards with trend indicators |
| **Intelligence Fusion** | Insight cards (analyst suggestions) | Source-blend visualizations with contribution bars |
| **Activity Timeline** | Transcript panel | Event timeline with icons, confidence bars, evidence links |
| **Approvals** | Not present | Inline approve/reject/defer buttons |
| **Meetings** | Not present (separate MeetingView) | Upcoming meetings with open loops + prepared assists |
| **Tickets** | Mini task board (right panel) | Active Jira tickets with priority badges + blocked indicators |
| **Audit Trail** | Not present | Prism Activity log with success/fail indicators |
| **Intervention Ledger** | Not present | Accepted/Modified/Declined counters + recent entries |

**Key takeaway**: The end-state is a dashboard-style home page, not a real-time listening orchestrator. The ListeningView may need to be **split** into two views: (1) a Dashboard/Home view matching the end-state, and (2) a focused Listening view for active transcription sessions. This is an architectural decision, not a bug.

---

## Files Modified

- `src/renderer/views/ListeningView.tsx` — 7 frontend fixes applied

## Files Read (Not Modified)

- `src/renderer/hooks/useListening.ts`
- `src/renderer/hooks/useStreamCoordinator.ts`
- `src/renderer/hooks/useChat.ts`
- `src/renderer/hooks/useAnalyst.ts`
- `src/renderer/components/ChatInput.tsx`
- `src/renderer/components/ChatMessageBubble.tsx`
- `src/renderer/components/ViewRouter.tsx`
- `src/renderer/App.tsx`
- `src/renderer/lib/markdown.ts`
- `src/renderer/lib/constants.ts`
- `src/renderer/lib/directives.ts`
- `src/core/api/routes/events.ts`
- `src/core/api/middleware/sse.ts`
- `src/preload/index.ts`
- `src/shared/types.ts`
- `src/shared/api-types.ts`
- `src/global.d.ts`
