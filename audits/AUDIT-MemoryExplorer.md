# Audit: MemoryExplorer.tsx

**View**: `src/dashboard/views/MemoryExplorer.tsx` (309 lines before fix)
**Backend**: `src/core/api/routes/memory.ts`
**API Client**: `src/dashboard/lib/api-client.ts`
**Types**: `src/shared/api-types.ts` (`MemoryEntry`, `MemorySearchResponse`)
**Auditor**: Claude Agent
**Date**: 2026-03-11

---

## Summary

The MemoryExplorer is a dashboard view for browsing and searching persistent memory entries via FTS5. It displays entries as cards with category color coding, confidence scores, access counts, and expandable metadata. Five frontend bugs were identified and fixed in-place. Three backend issues were documented but left unfixed.

---

## Frontend Bugs Found & Fixed

### FIX-1: Category dropdown self-destructs on filter (Severity: HIGH)

**Bug**: The `categories` state was derived from `entries` via a `useEffect`. When a user selected a category, the fetch returned only entries in that category. The category list was then rebuilt from those results, losing all other categories. Selecting "fact" would leave only "fact" in the dropdown -- the user could never navigate back to "decision" or "pattern" without manually clearing the filter.

**Root cause**: Circular dependency -- `selectedCategory` triggers fetch, fetch populates `entries`, `entries` rebuilds `categories`, rebuilt `categories` loses options.

**Fix**: Replaced the derived-from-results pattern with a one-time unfiltered fetch on mount (`limit: 500`) to populate the category dropdown. The dropdown list is loaded once and never mutated by filtered queries. Added a `categoriesLoaded` ref to prevent re-fetching.

### FIX-2: State updates after unmount (Severity: MEDIUM)

**Bug**: `fetchEntries` and `handleDelete` both set state (`setEntries`, `setLoading`, `setError`) after async operations complete. If the component unmounts while a fetch is in flight (e.g., user navigates away), React would log "Can't perform a React state update on an unmounted component" warnings, and in strict mode this can cause subtle memory leaks from retained closures.

**Fix**: Added a `mountedRef` that is set to `false` on cleanup. All state setters in async callbacks are now guarded with `if (!mountedRef.current) return`.

### FIX-3: Loading flash / anti-flash violation (Severity: MEDIUM)

**Bug**: Every fetch set `setLoading(true)` immediately, which replaced the visible entry list with "Searching..." text. For fast responses (local SQLite), this produced a distracting flash on every keystroke (after debounce) and on category change. Content disappeared and reappeared within ~50ms.

**Fix**: Changed the loading UX to show stale data with reduced opacity (`opacity: 0.6`) while loading, with a CSS transition. The "Searching..." skeleton only appears on the very first load when `entries` is empty. This prevents content flash while still indicating activity.

### FIX-4: Null-safety on confidence and accessCount (Severity: LOW)

**Bug**: `entry.confidence` was used in arithmetic (`* 100`) and comparison (`>= 0.8`) without null-guarding. If the database returned `null` (e.g., a record inserted without a confidence value before the default was enforced), `null * 100` produces `0` in JS but `null >= 0.8` is `false`, and `NaN.toFixed(0)` would render "NaN" in the UI. Similarly, `entry.accessCount` could be `undefined`.

**Fix**: Added `const confidence = entry.confidence ?? 0` in `MemoryCard`, and `entry.accessCount ?? 0` in the Hits display.

### FIX-5: Delete with no confirmation (Severity: LOW)

**Bug**: Clicking "Delete" immediately called the API with no confirmation. A misclick on the card (which is fully clickable for expand/collapse) followed by a stray click on the delete button could permanently destroy a memory entry.

**Fix**: Added `window.confirm('Delete this memory permanently?')` guard before the API call.

### FIX-6: Timestamp formatting fragility (Severity: LOW)

**Bug**: `new Date(entry.createdAt).toLocaleString()` assumed the timestamp was in milliseconds. SQLite timestamps stored via `Date.now()` are ms, but if any code path stores epoch-seconds (a common cross-system mismatch), dates would render as January 1970.

**Fix**: Added a `formatTimestamp()` helper with a heuristic: values below `1e12` are treated as epoch-seconds and multiplied by 1000. Also handles `null`, `0`, and `NaN` gracefully, returning `'unknown'` or `'invalid'` instead of crashing.

---

## Backend Issues (Documented Only -- NOT Fixed)

### BACKEND-1: `ok()` envelope spreads data to top level (Severity: MEDIUM)

**Location**: `src/core/api/middleware/sse.ts:118-126`

The `ok()` helper spreads object data onto the envelope:
```ts
if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
  return { ...base, ...(data as Record<string, unknown>) };
}
```

This means the response JSON has `results` at **both** `response.data.results` and `response.results`. The API client correctly reads from `envelope.data`, but any external consumer hitting the REST API directly could read from the wrong level. Worse, if the data object has a key named `ok`, `data`, or `timestamp`, it would **overwrite** the envelope fields (spread order: `base` first, then `data`, so data wins). This is a latent collision bug waiting to happen.

**Recommendation**: Remove the spread and only return `{ ok, data, timestamp }`. This is a breaking change for any consumer relying on top-level spread fields, so it should be coordinated across all route handlers and clients.

### BACKEND-2: Category+search fallback uses substring match, not FTS5 (Severity: LOW)

**Location**: `src/core/api/routes/memory.ts:38-42`

When both `category` and `q` are provided to `/memory/search`, the route falls back to loading all records in that category (up to 500) and doing a JavaScript `.includes()` filter:
```ts
const allInCat = deps.persistentStore.getByCategory(category, 500);
const lowerQ = q.toLowerCase();
results = allInCat
  .filter(r => r.key.toLowerCase().includes(lowerQ) || r.value.toLowerCase().includes(lowerQ))
  .slice(0, limit);
```

This bypasses FTS5 entirely, meaning: (a) no stemming, (b) no ranking by relevance, (c) loads up to 500 rows into memory for filtering, (d) only searches `key` and `value`, not other indexed fields. The persistent store's `search()` method uses the `memories_fts` virtual table which would be significantly more performant and correct.

**Recommendation**: Add a `searchByCategory(query, category, limit)` method to `PersistentStore` that combines the FTS5 query with a `WHERE category = ?` clause in SQL, avoiding the JS-side filter entirely.

### BACKEND-3: DELETE endpoint has no existence check (Severity: LOW)

**Location**: `src/core/api/routes/memory.ts:122-133`

The delete endpoint calls `deps.persistentStore.delete(id)` which runs `this.stmts.deleteById.run(id)`. SQLite's `DELETE WHERE id = ?` is a no-op if the row doesn't exist -- it silently succeeds. The endpoint returns `{ deleted: true }` regardless of whether the row actually existed.

**Recommendation**: Check `changes` from the SQLite run result. If `changes === 0`, return a 404 with an appropriate error message. This helps the frontend distinguish between "successfully deleted" and "was already gone."

---

## Data Flow Verification

```
Frontend                    API Client                  Backend Route              Store
────────                    ──────────                  ─────────────              ─────
searchQuery/category   -->  api.memory.list/search  --> GET /memory[/search]  --> persistentStore
                            request<T>() unwraps        c.json(ok({results,total}))
                            envelope.data as T          ok() wraps in ApiResponse
                            returns {results, total}    recordToEntry() maps MemoryRecord
```

**Envelope unwrap**: Verified correct. `request<T>()` reads `envelope.data`, which contains the inner `{ results, total }` object. The `ok()` spread does not interfere because the client only reads `.data`.

**Type alignment**: `MemoryEntry` (api-types) matches `recordToEntry()` output. The `MemoryRecord.source` is `string | null` while `MemoryEntry.source` is `string | undefined` -- the `recordToEntry` function correctly maps `r.source ?? undefined`.

**`MemorySearchResponse`** type matches the `{ results: MemoryEntry[]; total: number }` shape returned by both list and search endpoints. The API client's `memory.list` uses an inline type that matches `MemorySearchResponse` -- these could be unified but are not mismatched.

---

## Files Modified

| File | Action |
|------|--------|
| `src/dashboard/views/MemoryExplorer.tsx` | 6 bugs fixed in-place |

## Files with Backend Issues (Not Modified)

| File | Issues |
|------|--------|
| `src/core/api/middleware/sse.ts` | BACKEND-1: `ok()` envelope spread collision risk |
| `src/core/api/routes/memory.ts` | BACKEND-2: Category+search bypasses FTS5; BACKEND-3: DELETE returns success for nonexistent IDs |
