# AUDIT: ObservationViewer.tsx

**File**: `src/dashboard/views/ObservationViewer.tsx` (406 lines after fixes)
**Backend**: `src/core/api/routes/observations.ts`
**API Client**: `src/dashboard/lib/api-client.ts`
**SSE Client**: `src/dashboard/lib/sse-client.ts`
**Types**: `src/shared/agent-types.ts`
**Date**: 2026-03-11

---

## Frontend Bugs Found & Fixed

### FIX-1: Data shape mismatch on `fetchObservations` (CRITICAL -- blank screen)

**Root cause**: The API client's generic `request<T>()` unwraps `envelope.data` (line 25 of api-client.ts). The backend route builds the response as `{ ...ok(observations), observations, total }`. The `ok()` helper (sse.ts lines 118-126) receives the raw `ObservationEntry[]` array; since `!Array.isArray(data)` is false for arrays, it does NOT spread the array into the envelope. So `envelope.data` is the raw array, not an `ObservationsResponse` object. The frontend then called `data.observations` on the raw array, which is `undefined` -- resulting in zero observations rendered.

**Fix**: Handle both shapes: `Array.isArray(data) ? data : (data?.observations ?? [])`.

### FIX-2: `fetchStats` returns undefined (CRITICAL -- stats bar never renders)

**Root cause**: The stats endpoint returns flat JSON `{ ok, byAgent, byType, total, sinceMs }` with no `data` wrapper (line 126 of observations.ts). The API client's `request()` reads `envelope.data`, which is `undefined` since there is no `data` key. The frontend then calls `.byType` and `.total` on `undefined`.

**Fix**: Bypassed the API client for stats; uses direct `fetch()` to get the flat JSON shape. Added validation before setting state.

### FIX-3: SSE event over-triggering (performance -- excessive re-fetches)

**Root cause**: The SSE effect depended on `sseEvents.length`, but the parent component (`App.tsx` line 156) passes ALL SSE events (all types), not just observation events. Every agent health ping, memory update, or message event incremented the length and triggered a redundant re-fetch.

**Fix**: Added `useMemo` to derive `observationEventCount` filtering only `type === 'observation'` events. The effect now depends on that count.

### FIX-4: State-after-unmount memory leak

**Root cause**: Both `fetchObservations` and `fetchStats` are async callbacks that call `setState` after awaiting network responses. If the component unmounts during the fetch (e.g., user navigates to another dashboard view), React logs a warning and the state update is wasted.

**Fix**: Added `mountedRef` with cleanup effect. All `setState` calls gated behind `if (!mountedRef.current) return`.

### FIX-5: Missing filter options for subprocess types

**Root cause**: `subprocess-spawn` and `subprocess-exit` were defined in `OBS_TYPE_CLASSES` and `OBS_TYPE_LABELS` but missing from the `OBS_TYPES` array used to populate the filter dropdown. Users could never filter by these types.

**Fix**: Added both to the `OBS_TYPES` array.

### FIX-6: snake_case field guard on `ObservationRow`

**Root cause**: If any code path returns raw SQLite rows without passing through `rowToEntry()`, `agent_id` (snake_case) arrives instead of `agentId` (camelCase). The `ObservationLog.getRecent()` and `.search()` methods (observation-log.ts lines 120-138) return raw rows typed as `ObservationEntry[]` but the actual SQLite column is `agent_id`. While the HTTP route maps through `rowToEntry()`, any future SSE-pushed observation or code path change could leak snake_case.

**Fix**: Added fallback: `obs.agentId ?? (obs as any).agent_id ?? 'unknown'`. Also guards `obs.type` and `obs.timestamp` with fallbacks to prevent null crashes.

### FIX-7: `formatJSON` crash on non-string input

**Root cause**: If `obs.detail` is already a parsed object (possible from SSE event data or future API changes), `JSON.parse(str)` throws, and the catch returns `str` which would be `[object Object]`.

**Fix**: Changed parameter type to `unknown`. If input is not a string, stringify directly. Handles both shapes cleanly.

---

## Backend Issues Found (DOCUMENTED ONLY -- not fixed)

### BACKEND-1: `ok()` envelope inconsistency on list endpoint

**File**: `src/core/api/routes/observations.ts` line 63
**Issue**: The response is `{ ...ok(observations), observations, total }`. The `ok()` helper puts the array into `data` (since arrays don't get spread). The spread then adds `ok`, `data`, and `timestamp` from the helper, plus `observations` and `total` from the explicit keys. This means the response has BOTH `data` (the array) and `observations` (the same array) -- redundant and confusing. Any client using the standard `request()` unwrapper gets the raw array from `data`, not the `ObservationsResponse` shape.

**Recommended fix**: Use `ok({ observations, total })` so the helper spreads the object into the envelope, making `envelope.data` = `{ observations, total }` AND top-level `observations`/`total` available. OR return `c.json({ ok: true, observations, total, timestamp: Date.now() })` directly.

### BACKEND-2: Stats endpoint bypasses `ok()` envelope

**File**: `src/core/api/routes/observations.ts` lines 126-132
**Issue**: The stats endpoint returns `{ ok: true, byAgent, byType, total, sinceMs }` directly without using the `ok()` helper or including a `data` key. The comment says "Return flat (no ok() wrapper) so test can iterate top-level keys." This breaks any client that uses the standard `request()` unwrapper which expects `envelope.data`.

**Recommended fix**: Wrap in `ok()` using an object: `return c.json(ok({ byAgent, byType, total, sinceMs }))`. Update tests to read from `data` if needed. This makes the API consistent with all other endpoints.

### BACKEND-3: `ObservationLog.getRecent()` returns snake_case rows typed as camelCase

**File**: `src/core/storage/observation-log.ts` lines 120-129
**Issue**: `getRecent()` does `SELECT * FROM observations` and casts the result as `ObservationEntry[]`. But SQLite stores `agent_id` (snake_case), while `ObservationEntry` defines `agentId` (camelCase). The TypeScript type assertion lies about the shape. Any consumer of `getRecent()` that accesses `.agentId` gets `undefined`.

**Same issue on**: `search()` method (lines 132-138).

**Recommended fix**: Add a mapping step similar to `rowToEntry()` in the route file. Or create a shared `mapRow()` utility.

### BACKEND-4: `ObservationLog.search()` FTS match error risk

**File**: `src/core/storage/observation-log.ts` lines 132-138
**Issue**: The search query is passed directly as an FTS5 MATCH parameter. If the query contains FTS5 special characters (quotes, AND, OR, NOT, parentheses, asterisks), SQLite will throw a syntax error. No sanitization or escaping is performed.

**Recommended fix**: Escape or quote the user query, e.g., wrap in double quotes for phrase matching, or strip FTS5 operators.

### BACKEND-5: Route search endpoint casts through `unknown` to bypass type check

**File**: `src/core/api/routes/observations.ts` line 81
**Issue**: `deps.observationLog.search()` returns `ObservationEntry[]` (per its type signature), but the route casts it as `unknown as ObservationRow[]` to pass through `rowToEntry()`. This works because the actual runtime shape IS `ObservationRow` (snake_case from SQLite), but the double-cast masks a type lie in ObservationLog.

**Recommended fix**: Fix the return type of `ObservationLog.search()` to return `ObservationRow[]` or add proper mapping inside the method.

### BACKEND-6: No rate limiting or debounce on observation list queries

**File**: `src/core/api/routes/observations.ts`
**Issue**: The dashboard polls every 15 seconds AND re-fetches on every SSE observation event. Under high observation volume (many agents active), this could create a thundering-herd effect on the SQLite database. The `COUNT(*)` subquery on every list request doubles the load.

**Recommended fix**: Cache the count result for a short TTL (e.g., 5 seconds). Consider adding `If-None-Match` / `ETag` support to skip re-serialization when data hasn't changed.

### BACKEND-7: SSE reconnection does not close old EventSource before creating new one

**File**: `src/dashboard/lib/sse-client.ts` lines 99-121
**Issue**: In `createReconnectingSSE`, when a reconnect happens, `connect()` is called again which creates a new `EventSource` via `subscribeToEvents()`. But the old `unsubscribe` reference is overwritten without being called first. If the old EventSource is still in an error/reconnecting state (not yet closed by the browser), two connections could exist simultaneously.

**Recommended fix**: Call `unsubscribe?.()` at the start of `connect()` before creating a new EventSource.

---

## Summary

| Category | Count | Severity |
|----------|-------|----------|
| Frontend fixes applied | 7 | 2 critical, 2 moderate, 3 minor |
| Backend issues documented | 7 | 1 critical (BACKEND-2), 3 moderate, 3 minor |

The two critical frontend fixes (FIX-1 and FIX-2) would have resulted in a completely non-functional view: empty observation list and no stats bar. Both stem from the same root cause -- inconsistent envelope wrapping between the backend routes and the generic API client unwrapper.
