# PACKET INDEX: MessageLog

**Source audit**: `docs/audits/AUDIT-MessageLog.md`
**Created**: 2026-03-25
**Packets**: 20, sequenced by dependency and impact

---

## Packet Index

| ID | Title | Severity | Effort | Pass |
|----|-------|----------|--------|------|
| ML-001 | Fix merged pagination in message route | CRITICAL | 2h | Truth |
| ML-002 | Apply agent filter to cross-session messages | HIGH | 1h | Truth |
| ML-003 | Add source indicator (bus vs cross-session) | HIGH | 1.5h | Truth |
| ML-004 | Add payload preview to collapsed rows | HIGH | 1.5h | Design |
| ML-005 | Reconcile SSEEventType definitions | MEDIUM | 1h | Truth |
| ML-006 | Resolve type enum mismatch for filter dropdown | MEDIUM | 1h | Truth |
| ML-007 | Add ARIA roles, labels, and keyboard navigation | MEDIUM | 2h | Design |
| ML-008 | Add priority filter dropdown | MEDIUM | 0.5h | Design |
| ML-009 | Add text search on payload | MEDIUM | 2h | Design |
| ML-010 | Add date display and time grouping | MEDIUM | 1.5h | Design |
| ML-011 | Visual emphasis for CRITICAL/HIGH priority rows | MEDIUM | 1h | Design |
| ML-012 | Memoize MessageRow component | MEDIUM | 0.5h | Modernization |
| ML-013 | Add row hover state | MEDIUM | 0.5h | Design |
| ML-014 | Debounce SSE-triggered re-fetches | MEDIUM | 1h | Modernization |
| ML-015 | Conditional polling (disable when SSE connected) | LOW | 1h | Modernization |
| ML-016 | Add error boundary around MessageLog | MEDIUM | 0.5h | Modernization |
| ML-017 | Extract data fetching into custom hook | LOW | 1.5h | Modernization |
| ML-018 | Add date/time range filter | LOW | 1.5h | Design |
| ML-019 | Add retry button to error state | LOW | 0.25h | Design |
| ML-020 | Fix time fallback for missing timestamps | LOW | 0.25h | Truth |

---

## Packet Details

### ML-001: Fix merged pagination in message route

**Severity**: CRITICAL | **Effort**: 2h | **Pass**: Truth (BUG-003)

The `/messages` route applies `LIMIT/OFFSET` independently to `messages` and `cross_messages` tables, then merges and re-slices. This produces incorrect results on pages beyond page 1. Fix: either use a SQL UNION query with a single LIMIT/OFFSET applied to the combined result, or query both tables without offset, merge in memory, then apply offset/limit to the merged array (acceptable since total volume is bounded by limit).

**Affected files**:
- `src/core/api/routes/messages.ts` (lines 80-143)

---

### ML-002: Apply agent filter to cross-session messages

**Severity**: HIGH | **Effort**: 1h | **Pass**: Truth (BUG-001)

When `agentId` filter is set, bus messages are filtered by `from_agent = ? OR to_agent = ?`, but cross-session messages are returned unfiltered. The total count is also wrong. Fix: either exclude cross-session messages when filtering by agent (since they have no agent concept), or add a `fromSessionName` filter and make the UI surface it.

**Affected files**:
- `src/core/api/routes/messages.ts` (lines 83-106 vs 109-128)

---

### ML-003: Add source indicator (bus vs cross-session)

**Severity**: HIGH | **Effort**: 1.5h | **Pass**: Truth (MISSING-001)

Bus messages and cross-session messages are coerced into the same BusMessage shape by `normalizeMessageResponse()`, erasing their origin. Add a `source: 'bus' | 'cross-session'` field to the response (from the route handler) and display a subtle badge or icon in the MessageRow to distinguish internal agent communication from cross-session messages.

**Affected files**:
- `src/core/api/routes/messages.ts` (add source field to response items)
- `src/dashboard/views/MessageLog.tsx` (lines 46-86 normalizer, lines 275-385 MessageRow)

---

### ML-004: Add payload preview to collapsed rows

**Severity**: HIGH | **Effort**: 1.5h | **Pass**: Design (MISSING-002)

Add a truncated one-line payload preview (80-120 chars) to the collapsed message row. For string payloads, show the first line. For object payloads, show a summary (e.g., `{kind: "analyst-report", suggestions: 3}`). This is the highest-impact UX improvement for scanability.

**Affected files**:
- `src/dashboard/views/MessageLog.tsx` (MessageRow component, add after status column ~line 343)

---

### ML-005: Reconcile SSEEventType definitions

**Severity**: MEDIUM | **Effort**: 1h | **Pass**: Truth (Addendum)

The dashboard `sse-client.ts` and the shared `api-types.ts` define different `SSEEventType` unions. The dashboard should import from `@shared/api-types` instead of maintaining its own definition. The SSE client event listener loop should be updated to listen for all types defined in the shared type.

**Affected files**:
- `src/dashboard/lib/sse-client.ts` (lines 5-13, 38-47)
- `src/shared/api-types.ts` (reference, no changes needed)

---

### ML-006: Resolve type enum mismatch for filter dropdown

**Severity**: MEDIUM | **Effort**: 1h | **Pass**: Truth (BUG-002)

The `MSG_TYPES` constant (line 38) lists bus MessageType values only. Cross-session messages use a different type enum (`info`, `alert`, `discovery`, `request`, `response`). The filter dropdown should either: (a) show a unified superset of both enums, or (b) separate bus and cross-session type filtering with labeled optgroups.

**Affected files**:
- `src/dashboard/views/MessageLog.tsx` (line 38 MSG_TYPES, lines 181-196 select element)

---

### ML-007: Add ARIA roles, labels, and keyboard navigation

**Severity**: MEDIUM | **Effort**: 2h | **Pass**: Design (Accessibility)

- Add `role="log"` and `aria-live="polite"` to the message list container.
- Add `role="button"`, `tabIndex={0}`, `aria-expanded`, and `onKeyDown` (Enter/Space) to MessageRow.
- Add `aria-label` to filter selects and pagination buttons.
- Add `role="alert"` to the error banner.

**Affected files**:
- `src/dashboard/views/MessageLog.tsx` (lines 255, 293, 164-196, 200-233, 236-247)

---

### ML-008: Add priority filter dropdown

**Severity**: MEDIUM | **Effort**: 0.5h | **Pass**: Design (MISSING-003)

Add a third filter dropdown for message priority (Critical, High, Normal, Low). The API route already supports priority in the SQL query via AgentBus.getRecentMessages. Requires adding `priority` query param support to the route handler.

**Affected files**:
- `src/dashboard/views/MessageLog.tsx` (add state + select element in filter bar)
- `src/core/api/routes/messages.ts` (add `priority` query param handling)

---

### ML-009: Add text search on payload

**Severity**: MEDIUM | **Effort**: 2h | **Pass**: Design (MISSING-004)

Add a search input that filters messages by payload content. Backend: add `LIKE` query on the `payload` column in the messages route (FTS5 is not set up on the messages table, so LIKE is the pragmatic approach). Frontend: add a search input with debounced onChange.

**Affected files**:
- `src/dashboard/views/MessageLog.tsx` (add search input + state)
- `src/core/api/routes/messages.ts` (add `q` or `search` query param)
- `src/dashboard/lib/api-client.ts` (add `search` param to messages.list)

---

### ML-010: Add date display and time grouping

**Severity**: MEDIUM | **Effort**: 1.5h | **Pass**: Design (DESIGN-001 partial)

- Include the date in timestamp display when messages span multiple days.
- Insert date separator rows ("Today", "Yesterday", "Mar 23") between message groups from different days.
- Show relative time on hover tooltip ("2 minutes ago").

**Affected files**:
- `src/dashboard/views/MessageLog.tsx` (MessageRow timestamp, MessageLog list rendering)

---

### ML-011: Visual emphasis for CRITICAL/HIGH priority rows

**Severity**: MEDIUM | **Effort**: 1h | **Pass**: Design (DESIGN-001)

Add left border accent or subtle background tint for CRITICAL (red) and HIGH (amber) priority messages. Consider a pulsing dot for CRITICAL. This breaks the visual monotony and draws attention to important messages.

**Affected files**:
- `src/dashboard/views/MessageLog.tsx` (MessageRow container styles, lines 294-301)

---

### ML-012: Memoize MessageRow component

**Severity**: MEDIUM | **Effort**: 0.5h | **Pass**: Modernization (Addendum)

Wrap `MessageRow` in `React.memo()` with a custom comparison function that compares `msg.msgId` and `expanded`. This eliminates 49 of 50 unnecessary re-renders when expanding/collapsing a single row.

**Affected files**:
- `src/dashboard/views/MessageLog.tsx` (line 275, wrap in React.memo)

---

### ML-013: Add row hover state

**Severity**: MEDIUM | **Effort**: 0.5h | **Pass**: Design

Rows have `cursor: pointer` and a `transition` defined but no hover background change. Add a CSS class or use `onMouseEnter`/`onMouseLeave` state to show a subtle background tint on hover. Alternatively, extract row styles to a CSS class with `:hover` pseudo-class.

**Affected files**:
- `src/dashboard/views/MessageLog.tsx` (MessageRow, lines 294-301)
- Optionally: dashboard CSS file for hover class

---

### ML-014: Debounce SSE-triggered re-fetches

**Severity**: MEDIUM | **Effort**: 1h | **Pass**: Modernization

Replace the ref-based SSE debounce (lines 141-146) with a proper time-based debounce (e.g., at most one re-fetch per 2 seconds after an SSE event). In a busy system, multiple `message:new` SSE events can arrive per second, each triggering a full HTTP re-fetch.

**Affected files**:
- `src/dashboard/views/MessageLog.tsx` (lines 141-146)

---

### ML-015: Conditional polling (disable when SSE connected)

**Severity**: LOW | **Effort**: 1h | **Pass**: Modernization

Pass `sseConnected` status from App.tsx to MessageLog. When SSE is connected, disable the 15-second polling interval. Re-enable polling when SSE disconnects.

**Affected files**:
- `src/dashboard/App.tsx` (pass sseConnected prop)
- `src/dashboard/views/MessageLog.tsx` (Props interface, polling useEffect)

---

### ML-016: Add error boundary around MessageLog

**Severity**: MEDIUM | **Effort**: 0.5h | **Pass**: Modernization

If `formatPayload()` or message property access throws, the entire view unmounts. Add an error boundary component around MessageLog or individual MessageRow components.

**Affected files**:
- `src/dashboard/views/MessageLog.tsx` (wrap in error boundary)
- Potentially: `src/dashboard/components/ErrorBoundary.tsx` (create if not exists)

---

### ML-017: Extract data fetching into custom hook

**Severity**: LOW | **Effort**: 1.5h | **Pass**: Modernization

Extract the fetch + polling + SSE trigger + pagination logic into a `useMessageList({ agentId, type, page, sseEvents })` hook. This reduces the component to pure presentation and makes the data logic testable independently.

**Affected files**:
- `src/dashboard/hooks/useMessageList.ts` (new file)
- `src/dashboard/views/MessageLog.tsx` (simplify to presentation)

---

### ML-018: Add date/time range filter

**Severity**: LOW | **Effort**: 1.5h | **Pass**: Design (MISSING-005)

Expose the existing `since` API parameter in the UI. Add a time range selector (e.g., "Last 1h", "Last 24h", "Last 7d", or date picker). The API client already supports `since` as a parameter.

**Affected files**:
- `src/dashboard/views/MessageLog.tsx` (add time range UI + state)

---

### ML-019: Add retry button to error state

**Severity**: LOW | **Effort**: 0.25h | **Pass**: Design

Add a "Retry" button to the error banner that calls `fetchMessages(true)`.

**Affected files**:
- `src/dashboard/views/MessageLog.tsx` (lines 236-247)

---

### ML-020: Fix time fallback for missing timestamps

**Severity**: LOW | **Effort**: 0.25h | **Pass**: Truth (BUG-005)

Line 289: if `msg.createdAt` is falsy (0, undefined), `new Date()` is used, making the message appear to have just arrived. Replace with a fallback that shows "Unknown" or a dash instead of the current time.

**Affected files**:
- `src/dashboard/views/MessageLog.tsx` (line 289)

---

## Dependency Graph

```
ML-001 (fix pagination) -- standalone, highest priority
ML-002 (agent filter)   -- standalone, can pair with ML-001
ML-003 (source indicator) -- depends on route changes, can pair with ML-001/ML-002
ML-004 (payload preview) -- standalone UI work
ML-005 (SSE types)      -- standalone, affects all dashboard views
ML-006 (type enum)      -- standalone, pairs with ML-002
ML-007 (a11y)           -- standalone, large scope
ML-008 (priority filter) -- standalone, small
ML-009 (text search)    -- requires backend + frontend changes
ML-010 (date grouping)  -- standalone UI work
ML-011 (priority emphasis) -- standalone, pairs with ML-013
ML-012 (memo)           -- standalone, quick win
ML-013 (hover)          -- standalone, quick win
ML-014 (debounce)       -- standalone, pairs with ML-015
ML-015 (conditional poll) -- requires App.tsx prop threading
ML-016 (error boundary) -- standalone, quick win
ML-017 (custom hook)    -- standalone refactor, pairs with ML-014/ML-015
ML-018 (time range)     -- standalone UI work
ML-019 (retry button)   -- standalone, quick win
ML-020 (time fallback)  -- standalone, quick win
```

## Recommended Execution Order

**Sprint 1 (Backend fixes)**: ML-001, ML-002, ML-006
**Sprint 2 (UX wins)**: ML-004, ML-003, ML-011, ML-013, ML-010
**Sprint 3 (Accessibility + Performance)**: ML-007, ML-012, ML-014, ML-016
**Sprint 4 (Features)**: ML-008, ML-009, ML-018
**Sprint 5 (Polish)**: ML-005, ML-015, ML-017, ML-019, ML-020

**Total estimated effort**: ~22.75h across 20 packets
