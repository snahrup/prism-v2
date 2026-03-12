# AUDIT: AgentMonitor.tsx

**File**: `src/dashboard/views/AgentMonitor.tsx`
**Backend**: `src/core/api/routes/agents.ts`
**API Client**: `src/dashboard/lib/api-client.ts`
**SSE Client**: `src/dashboard/lib/sse-client.ts`
**Types**: `src/shared/agent-types.ts`
**Date**: 2026-03-11

---

## Summary

AgentMonitor is the primary dashboard view for monitoring all 6 Prism agents. It displays health cards in a grid (status, circuit state, queries, success rate, avg response time, uptime, errors, last activity) with a restart button per agent. Below the grid it shows a log of recent SSE `agent:health` events. Data comes from `GET /agents` via the API client, with periodic 10s polling and SSE-triggered refreshes.

---

## Frontend Bugs Fixed

### F1. CRITICAL: State updates after unmount — memory leak and React warnings

**Root cause**: `fetchAgents` is an async callback that calls `setAgents`, `setError`, `setLoading` after an `await`. When the user navigates away from the Agent Monitor tab (component unmounts), the in-flight fetch still resolves and calls setState on an unmounted component. React logs "Can't perform a React state update on an unmounted component" warnings, and in older React versions this is a genuine memory leak.

The `handleRestart` function compounds this: it fires `setTimeout(fetchAgents, 2000)` on line 67 which is never cleared on unmount. If the user clicks Restart and switches tabs within 2 seconds, the timeout fires against an unmounted component.

**Fix**: Added `mountedRef` (`useRef(true)`) that is set to `false` on cleanup. All setState calls in `fetchAgents` and `handleRestart` are now gated by `if (!mountedRef.current) return`. The restart timeout is stored in `restartTimerRef` and cleared on unmount via a dedicated cleanup effect.

### F2. SSE-triggered fetch storm — every SSE event triggers a full API fetch

**Root cause**: The SSE refresh effect (original lines 56-60) watched `sseEvents.length` as a dependency and called `fetchAgents()` whenever it changed. The parent `App.tsx` accumulates up to 500 SSE events in its buffer, and `eventsByType('agent:health')` produces a new filtered array on every render. Each new `agent:health` SSE event increments the array length by 1, firing a new `fetchAgents()` call.

Under normal operation with 6 agents doing health polls every few seconds, this produces a continuous stream of redundant `GET /agents` requests — essentially a fetch storm that doubles the API load for no benefit.

**Fix**: Added 500ms debounce via `sseDebounceRef`. The effect now clears any pending debounce timer and schedules a new one. Multiple rapid SSE events within 500ms collapse into a single fetch. Also added `prevSSELengthRef` to avoid re-fetching when the length hasn't actually changed (e.g., on re-renders caused by other state changes).

### F3. SSE event list uses array index as React key — broken reconciliation

**Root cause**: The SSE event list (original line 146) used `key={i}` on elements rendered from `sseEvents.slice(0, 10)`. Since `App.tsx` prepends new events (`[event, ...prev]`), every index shifts when a new event arrives. React associates the wrong DOM node with the wrong event data, causing all 10 items to re-render instead of just inserting one new item at the top.

**Fix**: Replaced with a stable key using a module-level monotonically-increasing counter: `key={\`sse-${event.timestamp}-${i}-${sseKeyCounter++}\`}`. Each render assigns unique keys that don't shift when new events are prepended.

### F4. Missing `AgentStatus` value `'starting'` in CSS class mapping

**Root cause**: The `AgentStatus` type in `agent-types.ts` defines 5 values: `'starting' | 'healthy' | 'degraded' | 'unhealthy' | 'stopped'`. The status-to-CSS-class mapping in `AgentCard` (original lines 190-193) only handles `healthy`, `degraded`, `unhealthy`, and falls through to `'stopped'` for everything else. An agent in the `'starting'` state (which happens during bootstrap and after restarts) would incorrectly display with the `stopped` CSS class — red dot instead of a transitional indicator.

**Fix**: Added explicit `agent.status === 'starting' ? 'starting'` case to the mapping chain.

### F5. `AGENT_COLORS` lookup crashes silently on unknown agentId in SSE events

**Root cause**: In the SSE event list, `AGENT_COLORS[(data.agentId as AgentId) ?? 'chat']` has two problems:
1. The `??` nullish coalescing applies *before* the lookup — it defaults a null `agentId` to `'chat'` and then looks up `AGENT_COLORS['chat']`. But if `agentId` is a valid string that is not a known `AgentId` (e.g., a newly added agent type), the lookup returns `undefined` which becomes an invalid CSS `background` value, rendering the dot invisible.
2. In `AgentCard`, `AGENT_COLORS[agent.agentId]` also had no fallback.

**Fix**: Added `DEFAULT_AGENT_COLOR = 'var(--text-tertiary)'` constant. SSE event dots now resolve the color with `(agentId && AGENT_COLORS[agentId]) ?? DEFAULT_AGENT_COLOR`. AgentCard color lookup also falls back to `DEFAULT_AGENT_COLOR`.

### F6. `event.data` cast to Record without null guard — potential crash on non-object SSE data

**Root cause**: The SSE event list cast `event.data as Record<string, unknown>` without checking whether `event.data` is actually an object. The SSE client's `subscribeToEvents` function has a catch branch (sse-client.ts line 54) that sets `data: e.data` as a raw string when `JSON.parse` fails. If a malformed SSE message arrives, `event.data` could be a string, and `data.agentId` would be `undefined` (OK) but `data.summary` or `data.type` could return single characters from string indexing if the property access somehow resolved.

**Fix**: Added a type guard: `const data = (event.data != null && typeof event.data === 'object') ? event.data as Record<string, unknown> : {} as Record<string, unknown>`.

### F7. `lastActivity: 0` falsely displayed as "never" — fragile truthiness check

**Root cause**: The original check `agent.lastActivity ? formatTimestamp(agent.lastActivity) : 'never'` uses JavaScript truthiness. The backend sets `lastActivity: row.last_activity ?? 0` (agents.ts line 24) when `last_activity` is NULL, so `lastActivity === 0` is the "never active" sentinel. The truthiness check works because `0` is falsy, but this is accidental correctness — if the sentinel were ever changed to `-1` or if timestamp `0` (epoch) were valid, the logic would break.

**Fix**: Changed to explicit numeric comparison: `agent.lastActivity > 0 ? formatTimestamp(agent.lastActivity) : 'never'`.

### F8. Defensive null coalescing on numeric AgentHealth fields

**Root cause**: `agent.avgResponseMs.toFixed(0)`, `agent.queriesTotal`, `agent.queriesFailed`, `agent.errorCount` are all accessed directly without null guards. The TypeScript types declare these as `number` (not optional), and the backend always provides them. However, if the `agent_health` table has a row with NULL in any of these columns (e.g., a freshly inserted row before the first health poll), the SQLite driver returns `null`, which flows through `rowToHealth` without coercion, and `.toFixed()` on `null` throws `TypeError: Cannot read properties of null`.

**Fix**: Added `?? 0` fallback on all four numeric fields before use: `queriesTotal`, `queriesFailed`, `avgResponseMs`, `errorCount`, and `agent.uptime`.

### F9. Circuit state fallthrough label was misleading

**Root cause**: The original circuit label mapping had a catch-all `'Half-Open (probing)'` for any value that wasn't `'closed'` or `'open'`. This means if `circuitState` were ever null, undefined, or an unexpected string, it would display as "Half-Open (probing)" which is factually incorrect.

**Fix**: Added explicit `'half-open'` check, with a catch-all that displays the raw value via `String(agent.circuitState ?? 'unknown')`.

---

## Backend Issues (Documented, Not Fixed)

### B1. `ok()` helper double-spreads data — inflated response payloads

**File**: `src/core/api/middleware/sse.ts:118-126`
**Issue**: The `ok()` helper spreads object data at the top level in addition to putting it under `.data`:
```ts
if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
  return { ...base, ...(data as Record<string, unknown>) };
}
```
For the agents route, `ok({ agents })` produces `{ ok: true, data: { agents: [...] }, agents: [...], timestamp }`. The `agents` array appears twice in the JSON payload. For 6 agents with full health data, this roughly doubles the response size. The API client only reads `envelope.data`, making the top-level spread pure waste.

**Impact**: Bandwidth waste, larger JSON parse overhead. Not a correctness bug since the client reads `.data`.

**Recommended fix**: Remove the spread behavior from `ok()`. This requires auditing all consumers to ensure nothing reads from the top-level spread. If some consumers rely on it, add a separate helper.

### B2. `rowToHealth` does not coerce NULL numeric columns

**File**: `src/core/api/routes/agents.ts:19-33`
**Issue**: The `HealthRow` interface types `error_count`, `queries_total`, `queries_failed`, `avg_response_ms` as `number`, but SQLite can return `null` for any column. The `rowToHealth` function only applies `?? 0` to `last_activity` and `?? undefined` to `circuit_opened_at`. The other numeric fields are passed through as-is. If a row has NULLs in these columns (e.g., freshly inserted health row, or a migration that added columns without defaults), the frontend receives `null` instead of `0`.

**Recommended fix**: Apply `?? 0` to all numeric fields in `rowToHealth`:
```ts
errorCount: row.error_count ?? 0,
queriesTotal: row.queries_total ?? 0,
queriesFailed: row.queries_failed ?? 0,
avgResponseMs: row.avg_response_ms ?? 0,
```

### B3. No input validation on `POST /agents/:id/restart`

**File**: `src/core/api/routes/agents.ts:70-81`
**Issue**: The `agentId` parameter from the URL path is cast directly to `AgentId` with `as AgentId` (line 71) without validation. Any arbitrary string passes through to `deps.supervisor.restart()`. If the supervisor doesn't validate internally, this could cause unexpected behavior or cryptic errors.

**Recommended fix**: Validate against the known `AgentId` union before calling restart:
```ts
const validIds: AgentId[] = ['chat', 'listener', 'memory', 'summary', 'task', 'vision'];
if (!validIds.includes(agentId)) {
  return c.json(err(`Unknown agent: ${agentId}`, 400), 400);
}
```

### B4. SSE reconnection does not clean up previous EventSource before reconnecting

**File**: `src/dashboard/lib/sse-client.ts:99-121`
**Issue**: In `createReconnectingSSE`, when the `onerror` callback fires and schedules a reconnect, the current `EventSource` is never explicitly closed before `connect()` creates a new one. The old `unsubscribe` reference is overwritten by the new `connect()` call's assignment at line 102, but the old EventSource may still be in a reconnecting state (browsers auto-reconnect EventSource on error). This can result in multiple concurrent EventSource connections.

**Recommended fix**: Close the previous connection before reconnecting:
```ts
() => {
  // On error — close current and schedule reconnect
  unsubscribe?.();  // close the failing EventSource
  onStatusChange?.(false);
  if (!stopped) {
    reconnectTimer = setTimeout(() => {
      backoff = Math.min(backoff * 2, 30_000);
      connect();
    }, backoff);
  }
},
```

### B5. `GET /agents` query has no error boundary for missing `agent_health` table

**File**: `src/core/api/routes/agents.ts:41-43`
**Issue**: The `try/catch` on the SQL query catches errors and returns a 500 response, which is correct. However, during initial bootstrap before migrations run, the `agent_health` table may not exist. The error message would be the raw SQLite error (`no such table: agent_health`), which leaks implementation details to the client. A more graceful degradation would return an empty array with a specific error code.

### B6. SSE event type mismatch between `api-types.ts` and `sse-client.ts`

**File**: `src/shared/api-types.ts:148-161` vs `src/dashboard/lib/sse-client.ts:5-13`
**Issue**: The `SSEEventType` union is defined in both files with different members:
- `api-types.ts` includes: `session:registered`, `session:ended`, `action:created`, `action:resolved`, `directive:executed`, `transcript:update`, `cortex:insight`, `digest:complete`
- `sse-client.ts` includes: `suggestion:new`, `tool:activity`, `vision:capture`, `connected`

Neither is a superset of the other. The SSE client only listens for its 8 event types, so any events the server sends with types from the `api-types.ts` list (like `session:registered`, `action:created`) would be silently dropped. The `onmessage` fallback handler partially compensates but assigns them as `parsed.type ?? 'observation'`, losing the type safety.

**Recommended fix**: Unify the `SSEEventType` definitions into a single source of truth in `shared/`, and have the SSE client dynamically listen for all types.

---

## Architecture Observations

1. **Data flow is sound**: `api.agents.list()` returns `AgentListResponse` (unwrapped from envelope), which has `{ agents: AgentHealth[] }`. The component accesses `data.agents` correctly. No data shape mismatch.

2. **Polling + SSE hybrid is reasonable** but the 10s polling interval is aggressive given that SSE events already trigger refreshes. Consider increasing to 30s or making it configurable, with SSE as the primary update channel.

3. **No loading/error state on individual agent cards**: If a restart fails, the error banner appears at the top of the page. For a 6-card grid, it would be more user-friendly to show the error inline on the specific card that failed.

4. **`sseKeyCounter` is module-scoped**: This is intentional — it survives component re-mounts and ensures globally unique keys. In a hot-module-reload scenario during development, the counter resets, but this only affects key uniqueness during HMR (cosmetic, not a bug).
