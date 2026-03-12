# AUDIT: ToolRegistry.tsx

**File**: `src/dashboard/views/ToolRegistry.tsx`
**Backend**: `src/core/api/routes/tools.ts`
**API Client**: `src/dashboard/lib/api-client.ts`
**Types**: `src/shared/api-types.ts` (ToolInfo, ToolListResponse), `src/core/tools/types.ts` (Tool)
**Date**: 2026-03-11

---

## Summary

ToolRegistry is the dashboard view for displaying all registered agent tools, grouped by enabled/disabled status. Each tool is shown as a card with name, health indicator, description, use count, last-used timestamp, and permission tags. Users can toggle tools on/off via `POST /tools/:name/toggle`. Data is fetched once on mount via `GET /tools` through the API client.

---

## Frontend Bugs Fixed

### F1. State-after-unmount on both async code paths

**Root cause**: `fetchTools` and `handleToggle` are async functions that call `setTools`, `setError`, `setLoading`, and `setToggling` after awaiting API calls. If the user navigates away from the Tool Registry tab while a fetch or toggle is in flight, these setState calls fire on an unmounted component.

**Fix**: Added `mountedRef = useRef(true)` with a cleanup effect that sets it to `false` on unmount. All setState calls in `fetchTools` and `handleToggle` are now gated by `if (!mountedRef.current) return`.

### F2. Null crash on `data.tools` when API returns unexpected shape

**Root cause**: `fetchTools` did `setTools(data.tools)` without validating that `data.tools` is actually an array. If the API returns a malformed response (e.g., missing `tools` key, or `tools: null`), this would set state to `undefined`/`null`, and the subsequent `.filter()` calls on `tools` would throw `TypeError: Cannot read properties of null (reading 'filter')`.

**Fix**: Changed to `setTools(Array.isArray(data.tools) ? data.tools : [])` so the component degrades gracefully to an empty list on bad data.

### F3. Null crash in search filter on missing `description`

**Root cause**: The search filter did `t.description.toLowerCase()` directly. If a tool has a missing or `undefined` description (possible if a tool was registered with only a name), this throws `TypeError: Cannot read properties of undefined (reading 'toLowerCase')`. The same risk applied to `t.name`.

**Fix**: Changed to `(t.name ?? '').toLowerCase()` and `(t.description ?? '').toLowerCase()`. Also hoisted the `searchQuery.trim().toLowerCase()` call out of the filter callback to avoid recomputing it on every iteration.

### F4. Null crash on `tool.permissions.length` in ToolCard

**Root cause**: The stats row accessed `tool.permissions.length` and `tool.permissions.join(', ')` without checking that `permissions` is an array. If the backend ever returns a tool with `permissions: undefined` or `permissions: null` (possible if the `Tool` object has no `permissions` field set), this throws.

**Fix**: Changed the guard to `Array.isArray(tool.permissions) && tool.permissions.length > 0`.

### F5. Null coalescing on `tool.useCount` and `tool.description` rendering

**Root cause**: `String(tool.useCount)` would produce `"undefined"` if `useCount` was missing. The description rendering in ToolCard displayed raw `undefined` text for tools without descriptions.

**Fix**: Added `?? 0` fallback on `useCount` and `?? 'No description'` fallback on the description display.

---

## Backend Issues (Documented, Not Fixed)

### B1. N+1 query pattern on `GET /tools` — per-tool `lastUsed` query

**File**: `src/core/api/routes/tools.ts:45-49`
**Issue**: After fetching all tools and bulk-querying use counts (lines 29-38), the route loops over every tool and runs an individual `SELECT MAX(attached_at)` query per tool to get `lastUsed`. With 40+ registered tools, this is 40+ separate SQLite queries per request.

**Recommended fix**: Batch the `lastUsed` lookup into a single query alongside the `useCounts` query:
```sql
SELECT tool_name, COUNT(*) as use_count, MAX(attached_at) as last_used
FROM tool_attachments
GROUP BY tool_name
```
This collapses 40+ queries into 1.

### B2. `healthCheckAll()` runs every health check on every list request

**File**: `src/core/api/routes/tools.ts:26`
**Issue**: `deps.toolRegistry.healthCheckAll()` (defined in `registry.ts:95-112`) runs `Promise.all()` over every tool's `healthCheck()` function on every `GET /tools` request. Health checks may hit external services (Jira, Outlook, Notion, etc.), adding significant latency. There is no caching — each page load or polling request triggers a full round of health checks.

**Impact**: If any integration is slow or timing out (e.g., VPN down, Jira unreachable), the entire tool list endpoint blocks until all health checks resolve or time out.

**Recommended fix**: Cache health results with a short TTL (e.g., 30s) in the `ToolRegistry` class. Return cached results on the list endpoint and refresh asynchronously.

### B3. `tool_attachments` table may not exist on fresh databases

**File**: `src/core/api/routes/tools.ts:29-33`
**Issue**: The `SELECT ... FROM tool_attachments GROUP BY tool_name` query assumes the `tool_attachments` table exists. The table is created in migration `003-v2-architecture.sql`, but if the migration hasn't run yet (fresh install, schema corruption), this query throws a SQLite error. The `try/catch` on line 23 will catch it and return a 500, but the error message (`Failed to list tools: ...`) gives no indication that the root cause is a missing table.

**Recommended fix**: Either ensure migrations always run before the API starts (bootstrap order), or wrap the attachment queries in their own try/catch with a graceful fallback (empty counts).

### B4. No input validation on toggle endpoint

**File**: `src/core/api/routes/tools.ts:64-97`
**Issue**: The `POST /tools/:name/toggle` endpoint parses the request body with `c.req.json().catch(() => ({}))` which silently swallows JSON parse errors. The `toolName` parameter from the URL is used directly without any sanitization or length validation. While the `deps.toolRegistry.get(toolName)` call provides a natural guard (returns `undefined` for nonexistent tools), there's no rate limiting or audit logging for toggle operations.

**Impact**: Low severity. The 404 guard prevents any real damage, but toggle operations should be logged to the observation log for the anti-black-box audit trail.

### B5. `ok()` helper double-spreads data at top level

**File**: `src/core/api/middleware/sse.ts:118-126`
**Issue**: The `ok()` helper spreads object data at the top level of the response:
```ts
return { ...base, ...(data as Record<string, unknown>) };
```
For `ok({ tools })`, this produces `{ ok: true, data: { tools: [...] }, tools: [...], timestamp }`. The `tools` array exists at both `response.data.tools` AND `response.tools`. The API client correctly reads from `envelope.data`, so this works, but the doubled payload wastes bandwidth and creates a confusing contract. The comment in `tools.ts:55-56` acknowledges this: `"TC032 expects json_data['tools'], TC033 expects json_data['data']['tools']"`.

This is an API-wide issue, not specific to ToolRegistry. See also AUDIT-BlockInspector B2.

### B6. No SSE event emitted on tool toggle

**File**: `src/core/api/routes/tools.ts:64-97`
**Issue**: When a tool is toggled on/off, the change is persisted to SQLite via `toolRegistry.enable/disable`, but no SSE event is broadcast. Other connected dashboard clients (or the Electron renderer) have no way to learn about the state change without polling. Other routes (e.g., memory blocks) emit SSE events on mutations.

**Recommended fix**: Broadcast a `tool:toggled` SSE event (or a generic `config:update`) after a successful toggle.

### B7. `useCount` hardcoded to `0` in `toolToInfo`, then overwritten

**File**: `src/core/api/routes/tools.ts:16`
**Issue**: The `toolToInfo` helper always sets `useCount: 0` with the comment `"Will be enriched from attachment history"`. The caller then overwrites it from the attachment query results. This isn't a bug per se, but the indirection means the helper function's return value is never used as-is — the `useCount` is always replaced. If someone calls `toolToInfo` from another context without the enrichment step, they get an incorrect `useCount: 0`.

**Recommended fix**: Either pass `useCount` as a parameter to `toolToInfo`, or move the enrichment into the helper.

---

## Architecture Notes

- **No polling or SSE subscription**: The view fetches tools once on mount and never refreshes. There is no `setInterval` poll and no SSE listener for tool state changes. If the user leaves this tab open, it goes stale. Other dashboard views (e.g., ObservationViewer, AgentMonitor) subscribe to SSE for live updates.
- **Toggle is optimistic-ish**: `handleToggle` waits for the server response before updating local state (not truly optimistic), which is correct but means the UI freezes briefly during the round trip. The `isToggling` spinner state handles this acceptably.
- **Category grouping unused**: The `ToolInfo` type includes a `category` field and `ToolRegistry.getCategories()` exists on the backend, but the view only groups by enabled/disabled. Category-based grouping or filtering would be a natural enhancement.
- **`tool.healthy` indicator accuracy**: The health dot relies on `healthCheckAll()` results from the initial fetch. Since there's no refresh, health indicators become stale immediately. A tool could go unhealthy (e.g., VPN disconnect) and the dot would still show green.
