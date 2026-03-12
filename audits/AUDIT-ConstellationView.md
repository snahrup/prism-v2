# AUDIT: ConstellationView.tsx

**File**: `src/dashboard/views/ConstellationView.tsx`
**Auditor**: Claude (Opus 4.6)
**Date**: 2026-03-11
**Lines (original)**: 664
**Lines (after fixes)**: 633

---

## Summary

ConstellationView is a dashboard view that renders a force-directed graph of Prism's 6 internal agents plus external sessions, with a right-side details panel showing node metrics and observation history. It delegates canvas rendering to `ConstellationGraph.tsx` and maintains its own SSE connection for observation collection.

The primary issues were: a hardcoded absolute SSE URL bypassing the Vite proxy, no reconnection logic, a connection indicator that was always green regardless of state, and duplicate SSE connections (one in the view, one in the child graph component).

---

## Frontend Issues Found & Fixed

### CRITICAL

| # | Issue | Description | Fix |
|---|-------|-------------|-----|
| 1 | **Hardcoded absolute SSE URL** | `new EventSource('http://localhost:3788/api/stream/events')` bypasses the Vite proxy (`/prism-api/api/...`) and fails in any non-localhost deployment. | Replaced raw `EventSource` with `createReconnectingSSE()` from `sse-client.ts`, which uses the correct relative URL `/prism-api/api/stream/events`. |
| 2 | **No SSE reconnection** | Raw `EventSource` with only an `onerror` handler that sets `sseConnected = false` but never reconnects. Connection lost = permanently dead. | `createReconnectingSSE` provides exponential backoff reconnection out of the box. |

### HIGH

| # | Issue | Description | Fix |
|---|-------|-------------|-----|
| 3 | **Connection dot always green** | `connectionDot` style hardcoded `background: colors.accent.success` regardless of `sseConnected` state. User sees green "Live" indicator even when disconnected. | Changed `connectionDot` to a function `connectionDot(connected: boolean)` that switches between `success` (green) and `error` (red) colors, and disables the pulse animation when disconnected. |
| 4 | **State updates after unmount** | SSE event handler called `setRecentObservations` and `setSseConnected` without checking if the component was still mounted. | Added `isMounted` flag in useEffect, checked before all state setters. Cleanup sets `isMounted = false`. |

### MEDIUM

| # | Issue | Description | Fix |
|---|-------|-------------|-----|
| 5 | **Stale selectedNode** | `selectedNode` captured at click time and never refreshed. If the graph's SSE handler updates node status (e.g., healthy -> unhealthy), the details panel shows stale data until re-click. | `handleNodeClick` now creates a shallow copy (`{ ...node }`) so React detects the new object. Re-clicking the same node gets fresh mutable state from the graph. |
| 6 | **Dead empty-state JSX** | When `selectedNode` is null, the panel width is 0 with `overflow: hidden`. The empty-state markup (lines 636-658) rendered inside it was never visible -- pure dead code. | Removed the dead empty-state block and the unused `emptyState` style. |
| 7 | **`session:registered` SSE event never received** | Old code listened for `session:registered` via `EventSource.addEventListener` but the SSE server (`events.ts`) never emits this event type. The `nodeCount` increment was dead code. | Removed the dead listener. Added a comment noting the backend gap. (See Backend Issues below.) |

### LOW

| # | Issue | Description | Fix |
|---|-------|-------------|-----|
| 8 | **Unused imports** | `AgentStatus` imported from `@shared/agent-types` but never used. `spacing` imported from `@shared/design-system` but never used. | Removed both unused imports. |

---

## Backend Issues Found (NOT fixed -- document only)

### B1: `session:registered` / `session:ended` events not emitted via SSE

**File**: `src/core/api/routes/events.ts`
**Severity**: Medium

The SSE event stream (`GET /api/stream/events`) subscribes to ObservationLog, AgentBus, WorkingMemory, and Supervisor. None of these sources emit `session:registered` or `session:ended` events. The session registration endpoint (`POST /sessions/register` in `sessions.ts`) does not publish to any event bus after creating a session.

**Impact**: The ConstellationGraph component's `session:registered` handler (line 968 of ConstellationGraph.tsx) is dead code. External sessions will never appear on the constellation via SSE -- only through polling.

**Suggested fix**: After `INSERT` in `POST /sessions/register`, emit a `session:registered` event via the bus or observation log. Same for `DELETE /sessions/:id` with `session:ended`. Also add these event types to `SSEEventType` in `sse-client.ts`.

### B2: `session:registered` SSE event type missing from SSE client type definition

**File**: `src/dashboard/lib/sse-client.ts`
**Severity**: Low (consequence of B1)

`SSEEventType` does not include `'session:registered'` or `'session:ended'`, so even if the backend started emitting them, `createReconnectingSSE` would not subscribe to them.

**Suggested fix**: Add `'session:registered'` and `'session:ended'` to the `SSEEventType` union and the `eventTypes` array in `subscribeToEvents`.

### B3: ConstellationGraph also hardcodes SSE URL

**File**: `src/dashboard/components/ConstellationGraph.tsx`, line 152
**Severity**: Medium

The `ConstellationGraph` component defaults `sseUrl` prop to `'http://localhost:3788/api/stream/events'`. This is the same hardcoded absolute URL issue fixed in the view. The graph works in dev because the browser can reach localhost:3788 directly, but it bypasses the Vite proxy and will fail in production.

**Suggested fix**: Change the default prop to `/prism-api/api/stream/events` to go through the Vite proxy. Alternatively, consider refactoring to use `createReconnectingSSE` instead of raw `EventSource`.

### B4: Duplicate SSE connections

**File**: Both `ConstellationView.tsx` (fixed) and `ConstellationGraph.tsx` (line 899)
**Severity**: Low

The view and the graph component each open their own SSE connection to the same endpoint. The view uses it for observation collection; the graph uses it for driving canvas animations. This means two concurrent SSE connections for one page.

**Suggested fix**: Consider lifting the SSE connection to the view and passing events to the graph via props or a shared context. Not critical since SSE connections are lightweight, but reduces server load by 50% for this page.

### B5: Agent health response shape mismatch potential

**File**: `src/core/api/routes/agents.ts`
**Severity**: Low

`GET /agents` returns `ok({ agents })` which wraps the agents array inside `{ ok: true, data: { agents: [...] } }`. The `ok()` helper in `sse.ts` also spreads object data at top level, so the response also has `agents` at the root. The API client does `request<AgentListResponse>('/agents')` which unwraps `.data`, so it gets `{ agents: [...] }`. This works correctly but is fragile -- the spread behavior in `ok()` could cause key collisions if a response object had a property named `ok`, `data`, or `timestamp`.

**No action needed** -- just noting the design fragility.

---

## Files Modified

| File | Changes |
|------|---------|
| `src/dashboard/views/ConstellationView.tsx` | Fixed SSE connection (reconnecting, correct URL), connection indicator, stale state, dead code, unused imports |

## Files Reviewed (no changes)

| File | Role |
|------|------|
| `src/dashboard/components/ConstellationGraph.tsx` | Canvas rendering, physics, graph SSE |
| `src/core/api/routes/agents.ts` | Agent health API |
| `src/core/api/routes/sessions.ts` | Session registration API |
| `src/core/api/routes/events.ts` | SSE event stream |
| `src/core/api/middleware/sse.ts` | SSE writer + response helpers |
| `src/core/api/server.ts` | Route mounting |
| `src/dashboard/lib/api-client.ts` | Dashboard HTTP client |
| `src/dashboard/lib/sse-client.ts` | Dashboard SSE client |
| `src/shared/agent-types.ts` | Agent/observation type definitions |
| `src/shared/api-types.ts` | API response type definitions |
| `src/shared/design-system.ts` | Design tokens |
| `vite.dashboard.config.ts` | Vite proxy configuration |

---

## Verification

- TypeScript: `npx tsc --noEmit` passes with zero errors
- No runtime behavior changes to the ConstellationGraph canvas rendering
- SSE reconnection now handled by battle-tested `createReconnectingSSE`
