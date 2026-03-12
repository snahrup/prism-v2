# KnowledgeGraph View Audit
Audited: 2026-03-11
File: `src/dashboard/views/KnowledgeGraph.tsx` (446 lines -> 339 lines after fixes)
API client fix: `src/dashboard/lib/api-client.ts` (line 173)

## Frontend Bugs Fixed

### 1. HIGH — State updates after unmount (memory leak + React warning)
**Problem:** The `handleQuery` function and `fetchAll` callback are async and update state (`setQuerying`, `setQueryResult`, `setStatus`, `setEntities`, `setRelationships`, `setLoading`, `setError`) after `await` calls. If the component unmounts while a fetch or query is in-flight (e.g., user navigates away), React will warn about state updates on an unmounted component, and the stale closure will hold references to the component's state dispatcher, preventing garbage collection.
**Fix:** Added a `mountedRef` (`useRef(true)`) that is set to `false` in the cleanup of a dedicated `useEffect`. Both `fetchAll` and `handleQuery` now check `mountedRef.current` before every state update after an `await` boundary.

### 2. HIGH — SSE events trigger unbounded API request flood
**Problem:** Every `memory:update` SSE event immediately called `fetchAll()`, which hits 3 API endpoints (`/graphrag/status`, `/graphrag/entities`, `/graphrag/relationships`). In a busy system with frequent memory updates, this creates a flood of concurrent requests. Multiple in-flight `fetchAll` calls can also cause state thrashing as responses arrive out of order.
**Fix:** Introduced `debouncedFetchAll` via a `useCallback` + `setTimeout` (500ms debounce). SSE event handlers now call `debouncedFetchAll()` instead of `fetchAll()` directly. The debounce timer ref is cleared on unmount to prevent leaks. The initial load still calls `fetchAll()` directly (no debounce on mount).

### 3. MEDIUM — O(n*m) degree computation on every render (performance)
**Problem:** The `topEntities` calculation ran inline in the render body (not memoized). For each of the `entities` array, it filtered the entire `relationships` array to count degree. This O(entities * relationships) computation ran on every render, including renders triggered by unrelated state changes like `queryInput` typing. Additionally, the same O(n*m) degree computation was repeated inside the `.map()` JSX for each of the 12 displayed entities, doubling the work.
**Fix:** Added a `useMemo`-based `degreeMap` that builds a `Map<string, number>` from a single pass over `relationships` (O(m)). The `topEntities` array is also `useMemo`-ized, using `degreeMap` for O(1) degree lookups. The JSX `.map()` now reads from `degreeMap` instead of recomputing. Total complexity: O(n + m) instead of O(n * m * 2).

### 4. MEDIUM — `corpusStats.text_units` type missing from api-client (silent data loss)
**Problem:** The `api.graphrag.status()` return type in `api-client.ts` defined `corpusStats` as `{ entities: number; relationships: number; communities: number }` -- missing the `text_units` and `last_index_time` fields. The backend route returns these fields (they come from `GraphRAGCorpusState.outputStats` which includes `text_units?: number` and `last_index_time?: string`). TypeScript would not flag `stats?.text_units` as an error because the component defined its own `CorpusStats` interface locally, but the api-client's narrower type meant `text_units` would be silently stripped during type inference, always showing 0 in the "Text Units" stat card.
**Fix:** Added `text_units?: number` and `last_index_time?: string` to the `corpusStats` type in `api-client.ts` graphrag.status return type.

### 5. LOW — Unused `sseRef` stored but never read
**Problem:** `sseRef.current = sse` was assigned on line 101 but the ref was never read anywhere in the component. This is dead code that suggests an incomplete feature (perhaps manual reconnect or status display was planned).
**Fix:** Removed the `sseRef` entirely. The SSE lifecycle is fully managed by the `useEffect` cleanup function.

### 6. LOW — Weak `key` prop using fallback index
**Problem:** `key={entity.id || i}` used the array index `i` as a fallback key. If any entity had a falsy `id` (empty string, null, undefined), React would use the index, which breaks reconciliation when the list is reordered or filtered. Since entities come from GraphRAG with guaranteed IDs, the fallback is defensive but misleading.
**Fix:** Changed to `key={entity.id}`. Entities from GraphRAG always have IDs; if they don't, the data is malformed and the index fallback would mask the problem.

## Backend Issues (documented, not fixed)

### B1. `src/core/api/routes/graphrag.ts` — HIGH — No circuit breaker on GraphRAG client
**Problem:** The GraphRAG routes proxy directly to the external GraphRAG Workbench with no circuit breaker. If GraphRAG Workbench goes down permanently, every dashboard page load will trigger a status check that hangs for up to 30 seconds (the `REQUEST_TIMEOUT_MS` in the client). The retry logic (3 retries with exponential backoff) means each status check could take up to ~45 seconds before failing. With SSE-triggered refreshes, this can stack up and exhaust connection resources.
**Fix needed:** Add a circuit breaker wrapper around `deps.graphrag` calls in the route handlers, similar to the pattern used elsewhere in Prism. After N consecutive failures, the circuit should open and return a cached "disconnected" status immediately for a cooldown period.

### B2. `src/core/api/routes/graphrag.ts` — MEDIUM — Error responses return 500 for all failures
**Problem:** Lines 27, 44, 58, 70, 83 all catch any error and return HTTP 500. A timeout (ECONNREFUSED, ETIMEDOUT) is not a server error -- it's a gateway error (502/504). A misconfigured URL is a client error (400). Returning 500 for everything makes it impossible for the dashboard to distinguish between "GraphRAG is down" and "Prism has a bug."
**Fix needed:** Differentiate error types: connection failures should return 502, timeouts should return 504, and parsing errors should return 502. Only unexpected errors should be 500.

### B3. `src/core/integrations/graphrag.ts` — MEDIUM — `triggerIndex()` swallows all errors silently
**Problem:** Lines 196-205: `triggerIndex()` uses a 5-second abort and catches all errors with an empty catch block. There is no way for callers to know if the index trigger actually reached GraphRAG Workbench. If the URL is wrong, the server is down, or the endpoint has changed, the method silently succeeds.
**Fix needed:** At minimum, check that the initial fetch response status is 200 before aborting. Log a warning if the connection fails. Consider returning a boolean indicating whether the request was acknowledged.

### B4. `src/core/integrations/graphrag.ts` — LOW — No `stop()` / cleanup method
**Problem:** The `GraphRAGClient` class has no `stop()` or `destroy()` method. While it doesn't hold persistent connections (each request is independent), the bootstrap/shutdown sequence in Prism expects services to have cleanup methods. If the client is ever enhanced to maintain a health-check interval or WebSocket connection, there's no lifecycle hook to clean it up.
**Fix needed:** Add a `stop(): void` method (can be a no-op initially) for consistency with other integration clients and to support future connection pooling or health-check intervals.

### B5. `src/core/api/routes/graphrag.ts` — LOW — `/graphrag/status` returns `ok: true` even when GraphRAG is not configured
**Problem:** Line 21: When `deps.graphrag` is undefined, the route returns `{ ok: true, data: { configured: false, message: '...' } }`. Returning `ok: true` for a "not configured" state is semantically confusing. The `ok` field should indicate whether the API call itself succeeded (which it did), but the `message` field is non-standard -- no other route uses it. The dashboard ignores it (it checks `configured` directly).
**Fix needed:** Either remove the `message` field (the dashboard doesn't use it) or standardize it. This is cosmetic but inconsistent with other routes.
