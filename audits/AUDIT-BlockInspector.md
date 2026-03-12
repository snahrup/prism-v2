# AUDIT: BlockInspector.tsx

**File**: `src/dashboard/views/BlockInspector.tsx`
**Backend**: `src/core/api/routes/blocks.ts`
**API Client**: `src/dashboard/lib/api-client.ts`
**Date**: 2026-03-11

---

## Summary

BlockInspector is the dashboard view for inspecting all 15+ memory blocks: their current values, ownership, capacity, and modification history. It consumes `GET /blocks` and `GET /blocks/:label/history` via the API client and refreshes on SSE `memory:update` events.

---

## Frontend Bugs Fixed

### F1. CRITICAL: Data shape mismatch on `api.blocks.list()` — view would never load

**Root cause**: The backend `GET /blocks` returns a **raw JSON array** (`c.json(blocks)` at blocks.ts:99), NOT wrapped in the `ok()` envelope. The API client's `request<T>()` function expects every response to be an `ApiResponse<T>` envelope (`{ ok: true, data: T }`). When it receives the raw array, `envelope.ok` is `undefined` (falsy), so the client throws `"Unknown API error"`. Even if it didn't throw, `envelope.data` would be `undefined`, so `data.blocks` would crash.

The original frontend code then did `data.blocks as BlockWithSchema[]`, which assumed the unwrapped data had a `blocks` property matching the `MemoryBlocksResponse` type. Since the backend returns a flat array, this would be `undefined`.

**Fix**: `fetchBlocks` now handles both shapes:
```ts
const list: BlockWithSchema[] = Array.isArray(res) ? res : (res?.blocks ?? []);
```

### F2. State-after-unmount on async fetches

**Root cause**: Both `fetchBlocks` and `fetchHistory` are async callbacks that call `setBlocks`, `setError`, `setLoading`, `setHistory`, `setHistoryLoading` after `await`. If the component unmounts while a fetch is in flight (user navigates away from Block Inspector tab), React would log warnings about state updates on unmounted components.

**Fix**: Added `mountedRef` (`useRef(true)`) that is set to `false` on cleanup. All setState calls in async callbacks are now gated by `if (!mountedRef.current) return`.

### F3. SSE effect fires duplicate fetch on mount

**Root cause**: The SSE-triggered effect checked `if (sseEvents.length > 0)` on every render. When the component mounts while the parent `App` already has accumulated SSE events in its buffer (up to 500), the condition is immediately true, causing a redundant fetch alongside the initial mount fetch.

**Fix**: Added `prevSSECountRef` to track the previous event count. The effect now only fires `fetchBlocks()` when `sseEvents.length > prevCount`, meaning only genuinely new events trigger a refresh.

### F4. Null crashes throughout on missing `schema`

**Root cause**: Both `BlockCard` and the detail panel accessed `block.schema.owner`, `block.schema.maxChars`, `block.schema.persistent`, `block.schema.description`, `block.schema.readers` without optional chaining. If the backend ever returns a block where `schema` is the fallback object with empty/missing fields (blocks.ts:72-79), or if the `JSON.parse(row.readers)` call fails, `.join(', ')` on the `readers` array would throw.

**Fix**: Added `?.` optional chaining and `?? fallback` on all `schema` property accesses in both `BlockCard` and the detail panel. Readers access guarded with `Array.isArray()` check.

### F5. Removed unused `MemoryBlockState` import

The `BlockWithSchema` interface was `extends MemoryBlockState` but accessed the `schema` property that isn't on `MemoryBlockState`. Replaced with an explicit inline interface listing all fields. Removed the now-unused `MemoryBlockState` import.

### F6. `updatedBy` color fallback missing

**Root cause**: `AGENT_COLORS[selectedBlockData.updatedBy]` had no fallback. The backend casts `updatedBy` with `as AgentId`, but blocks that have never been written have `updatedBy: 'memory'` as a default. If somehow a non-AgentId value appeared, the lookup would return `undefined` and the `MetaItem` color would be unset.

**Fix**: Added `?? 'var(--text-secondary)'` fallback on all `AGENT_COLORS[...]` lookups and `?? 'unknown'` on the displayed value.

---

## Backend Issues (Documented, Not Fixed)

### B1. CRITICAL: `GET /blocks` returns raw array, breaks API client envelope

**File**: `src/core/api/routes/blocks.ts:99`
**Issue**: `return c.json(blocks)` returns a raw array instead of wrapping it with `ok({ blocks })`. Every other route in the codebase uses the `ok()` helper from `src/core/api/middleware/sse.ts` to wrap responses in the `ApiResponse<T>` envelope `{ ok: true, data: T, timestamp }`.

The comment on line 98 says `"TC007 expects json_data to be a list directly"` which suggests this was done intentionally for a test case, but it breaks the API client's `request<T>()` function which expects the envelope. This is the root cause of bug F1.

**Recommended fix**: Change line 99 to `return c.json(ok({ blocks }))` and update TC007 to expect the envelope.

### B2. `ok()` helper double-spreads data — shape ambiguity

**File**: `src/core/api/middleware/sse.ts:118-126`
**Issue**: The `ok()` helper spreads object data at the top level:
```ts
if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
  return { ...base, ...(data as Record<string, unknown>) };
}
```
This means `ok({ modifications: [...] })` produces `{ ok: true, data: { modifications: [...] }, modifications: [...], timestamp }` — the `modifications` key exists BOTH inside `data` and at the top level. The API client unwraps `envelope.data`, so it works, but this double-spreading creates a confusing response shape and increases payload size.

### B3. History endpoint aliases are confusing and over-broad

**File**: `src/core/api/routes/blocks.ts:114`
**Issue**: The `GET /blocks/:label/history` route returns `ok({ history, items, modifications })` — three aliases for the same array. The comment says `"TC008 expects 'items', TC010 expects 'modifications'"`. This suggests tests are checking different property names for the same data, which is a code smell. The `MemoryBlockHistoryResponse` type in `api-types.ts` only declares `modifications`, so `items` and `history` are undeclared ghost properties.

### B4. `JSON.parse(row.readers)` can throw in `rowToSchema()`

**File**: `src/core/api/routes/blocks.ts:41`
**Issue**: `JSON.parse(row.readers)` is unguarded. If the `readers` column in SQLite contains malformed JSON (e.g., from a manual DB edit or migration bug), this will throw and crash the entire `GET /blocks` request with a 500. Should be wrapped in try/catch with a fallback to `[]`.

### B5. No pagination on `GET /blocks`

**File**: `src/core/api/routes/blocks.ts:50-103`
**Issue**: The endpoint loads ALL block states and ALL block schemas from SQLite in a single query with no `LIMIT`. With 16 blocks this is fine, but if blocks ever grow significantly (or if working memory grows block-like entries), this becomes a performance concern. Every other list endpoint in the API accepts `?limit` and `?offset` parameters.

### B6. `stateRows.find()` is O(n) inside a loop

**File**: `src/core/api/routes/blocks.ts:85`
**Issue**: Inside the `for...of schemaMap` loop, `stateRows.find(r => r.label === label)` is an O(n) search for each schema entry. With 16 blocks this is irrelevant, but if this pattern is copied to larger datasets it would be O(n*m). Should use a Set for the lookup.

---

## SSE Integration Assessment

The SSE client (`sse-client.ts`) and reconnection logic (`createReconnectingSSE`) are well-implemented:
- Exponential backoff with 30s ceiling on reconnect
- Proper cleanup via `stop()` that clears timers and closes EventSource
- `stopped` flag prevents reconnect after intentional stop

**One note**: The SSE client does NOT close the old EventSource before reconnecting on error. The `onerror` handler schedules a reconnect via `setTimeout(connect, backoff)`, but `connect()` calls `subscribeToEvents()` which creates a NEW EventSource without closing the old one. The old EventSource's `onerror` will keep firing, potentially creating multiple parallel connections. The `unsubscribe` variable gets overwritten, so the old connection is leaked.

This is a **backend-adjacent issue** documented here but not fixed since it's in `sse-client.ts`:
- `connect()` should call `unsubscribe?.()` before creating a new subscription.

---

## Verdict

| Category | Before | After |
|----------|--------|-------|
| Data loads at all | No (F1 crash) | Yes |
| Null safety | Crashes on missing schema | Fully guarded |
| Unmount safety | Console warnings | Clean |
| SSE double-fetch | On every mount with events | Only on new events |
| Backend envelope | Broken (raw array) | Frontend handles both shapes |
