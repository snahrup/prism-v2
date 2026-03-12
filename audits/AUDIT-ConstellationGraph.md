# ConstellationGraph Component Audit
Audited: 2026-03-11
File: `src/dashboard/components/ConstellationGraph.tsx` (1087 lines -> 1111 lines after fixes)

## Frontend Bugs Fixed

### 1. HIGH — SSE never reconnects after error
**Problem:** The `EventSource.onerror` handler (line 1021-1023) contained only a comment `// SSE will auto-reconnect`. While `EventSource` does auto-reconnect for transient network errors, it transitions to `CLOSED` state on HTTP-level errors (4xx/5xx) and stays dead. The component had no reconnection logic. The existing `sse-client.ts` module provides `createReconnectingSSE` but this component used raw `EventSource` instead.
**Fix:** Wrapped the SSE setup in a `connect()` function with exponential backoff reconnection (1s initial, 30s max). On `onerror`, the EventSource is closed and a reconnect is scheduled. The backoff resets on successful `connected` event. The cleanup function sets a `stopped` flag and clears the reconnect timer.

### 2. HIGH — SSE URL hardcoded to localhost:3788 (breaks behind proxy)
**Problem:** Default `sseUrl` prop was `http://localhost:3788/api/stream/events` -- an absolute URL pointing directly at the API server. The dashboard API client (`api-client.ts`) and SSE client (`sse-client.ts`) both use relative paths with the `/prism-api/` proxy prefix. When the dashboard is served behind a reverse proxy or from a different origin, the hardcoded URL would fail with CORS or connection errors.
**Fix:** Changed default `sseUrl` to `/prism-api/api/stream/events` to match the proxy convention used by the rest of the dashboard.

### 3. HIGH — Memory leak: setTimeout without cleanup
**Problem:** The setup `useEffect` (line 1045-1052) created 4 cascading `setTimeout` calls for demo particle animations. None were cleared on unmount. If the component unmounted within 1.7 seconds of mounting, the timeouts would fire and mutate refs on an unmounted component.
**Fix:** Collected all timeout IDs into a `demoTimers` array and clear them all in the cleanup function.

### 4. MEDIUM — Dead state: `nodeCount` useState never read in JSX
**Problem:** `const [nodeCount, setNodeCount] = useState(0)` was defined but never used in the component's render output. Every call to `setNodeCount` (in `initializeNodes` and `addExternalNode`) triggered an unnecessary React re-render of a canvas-only component that manages its own drawing.
**Fix:** Removed the `nodeCount` state entirely. Added an `onNodeCountChange` prop callback (via a ref to avoid stale closures) so parents can track node count changes if needed. Also removed a dead `useEffect` that only called `setNodeCount`.

### 5. LOW — Unused imports: `useMemo`, `ObservationEntry`, `ObservationType`
**Problem:** `useMemo` was imported from React but never used. `ObservationEntry` and `ObservationType` were imported from `@shared/agent-types` but only re-exported (and no consumer imported them from this module). `useState` became unused after fix #4.
**Fix:** Removed `useMemo`, `useState`, `ObservationEntry`, `ObservationType` from imports. Removed `ObservationType` from re-exports.

### 6. LOW — Unnecessary re-renders from unused `sseConnected` state
**Problem:** After adding reconnection logic, a `sseConnected` state was being set on each connect/disconnect cycle, but was never read in the JSX. Since this is a pure canvas component with no React DOM output that uses this state, each state update triggered a pointless re-render.
**Fix:** Removed the `sseConnected` state. The parent `ConstellationView` already tracks connection status via its own SSE instance.

## Backend Issues (documented, not fixed)

### B1. `src/core/api/routes/events.ts` — HIGH — `session:registered` and `session:ended` events are never emitted
**Problem:** The ConstellationGraph component listens for `session:registered` and `session:ended` SSE events (lines 976-997), but the SSE event route (`events.ts`) never subscribes to session registration/end events. The session route (`sessions.ts`) handles POST/DELETE for session lifecycle but does not emit SSE events. External session nodes will never appear in the constellation graph via SSE.
**Fix needed:** In `events.ts`, subscribe to session lifecycle events (or have `sessionRoutes` emit events on the bus when sessions register/end) and write `session:registered` / `session:ended` SSE events with the `SessionRegistration` payload. The handlers are already in place on the client side.

### B2. `src/core/api/routes/events.ts` — MEDIUM — `tool:activity` uses `writeRaw` but `message:new` uses `write` (inconsistent envelope shape)
**Problem:** Some events use `writer.write()` which wraps in `{type, data, timestamp}` envelope, while others use `writer.writeRaw()` which sends raw JSON. On the client side, the ConstellationGraph SSE handlers attempt to unwrap via `data.data ?? data` but this is fragile -- for `writeRaw` events like `tool:activity` and `observation`, there is no `.data` wrapper, so `data.agentId` works directly. For `write` events like `message:new`, the actual payload is nested under `.data`. This inconsistency forces defensive double-unwrapping on every event handler.
**Fix needed:** Standardize all events to use either `writer.write()` (with consistent envelope) or `writer.writeRaw()`. The client handlers already use `data.data ?? data` as a workaround, but it's fragile and easy to get wrong.

### B3. `src/core/api/routes/agents.ts:42` — LOW — Missing SQL injection protection for agent_id param
**Problem:** Line 57: `c.req.param('id')` is passed directly to a prepared statement via `?` placeholder, which IS safe. This is actually fine -- better-sqlite3 parameterized queries prevent SQL injection. No issue here on re-inspection.

### B4. `src/core/api/routes/sessions.ts:136` — MEDIUM — `sql` string concatenation for query building
**Problem:** The sessions list endpoint builds SQL via string concatenation (`sql += ' WHERE status = ?'`). While the actual values use parameterized binding (`params.push(status)`), the pattern of building SQL strings via concatenation is error-prone and could become an injection surface if someone later adds unparameterized values.
**Fix needed:** Use a query builder or at minimum add a comment documenting that all user input MUST go through params.

### B5. `src/core/api/routes/sessions.ts:140` — MEDIUM — Response shape mismatch with `SessionListResponse` type
**Problem:** The sessions GET route returns `{ ...ok(sessions), sessions }` -- the `ok()` helper spreads the array as `data`, then adds a `sessions` key at top level. But the `SessionListResponse` type expects `{ sessions: SessionRegistration[] }`. The API client unwraps `envelope.data` which would be the raw array (since `ok()` with an array returns `{ ok, data: [...], timestamp }`). The client expects `data` to be `SessionListResponse` (an object with a `sessions` key), but it's actually the raw array. This would cause `api.sessions.list()` to return the array directly, not `{ sessions: [...] }`.
**Fix needed:** Change the route to return `c.json(ok({ sessions }))` so the envelope wraps `{ sessions: [...] }` as the data, matching `SessionListResponse`.

## Design Gap vs Desired End-State

Comparing `ConstellationGraph.tsx` against the desired end-state `motion.tsx` patterns:

1. **No Framer Motion animations**: The desired end-state uses Framer Motion extensively (`PageTransition`, `StaggerList`, `FadeIn`, `AnimatedCounter`, `ConfidenceBar`, `SourceBadge`, `Skeleton`). ConstellationGraph is a raw Canvas2D component with hand-rolled physics -- this is intentional for performance and appropriate for a force-directed graph. However, the containing view (`ConstellationView`) could benefit from `PageTransition` wrapping, `StaggerList` for the legend items, and `Skeleton` loading states while SSE connects.

2. **No loading/skeleton state**: The desired end-state includes `Skeleton`, `SkeletonCard`, and `SkeletonList` for anti-flash loading patterns. The ConstellationGraph renders immediately (canvas draws on first frame) so flash is not an issue for the graph itself. However, the details panel in ConstellationView has no loading state when waiting for observations.

3. **No animated counters or confidence bars**: The desired end-state has `AnimatedCounter` and `ConfidenceBar` components. The ConstellationView metrics panel shows static values (position, radius, last activity) that could benefit from `AnimatedCounter` for the node count badge.

4. **No source badges**: The desired end-state has `SourceBadge` for identifying data sources. Observation items in the details panel could use these to badge agent sources.

5. **Missing compact spacing pattern**: The desired end-state emphasizes tight, information-dense layouts. The ConstellationView details panel is already fairly compact but observation items could be denser.

6. **No dismiss/swipe interactions**: The desired end-state has `DismissCard` for card interactions. Not applicable to the constellation graph context.

Overall, the ConstellationGraph itself is well-designed for its purpose -- a performant Canvas2D visualization does not need Framer Motion. The gaps are primarily in the surrounding view chrome (ConstellationView), not the graph component itself.
