# AUDIT: MemoryExplorer.tsx

**File**: `src/dashboard/views/MemoryExplorer.tsx` (1341 lines)
**Date**: 2026-03-25
**Auditor**: Claude Code (Opus)
**Scope**: 3-pass audit (Truth, Interface Design, Modernization)

---

## Pass 1 -- Truth Audit

Traces every data fetch, event subscription, user action, and API call through the full stack: dashboard component -> api-client -> HTTP route -> core service.

### Tab: Memories (lines 156-339)

| Action | Dashboard Call | API Client | HTTP Route | Core Service | Verdict |
|--------|--------------|------------|------------|--------------|---------|
| List memories | `api.memory.list({ category, limit })` | `GET /memory?category=&limit=` | `memoryRoutes GET /` (memory.ts:100) | `persistentStore.getByCategory()` / `persistentStore.getRecent()` | **REAL** |
| Search memories | `api.memory.search(q, { category, limit })` | `GET /memory/search?q=&category=&limit=` | `memoryRoutes GET /search` (memory.ts:25) | `persistentStore.search()` / `persistentStore.getByCategory()` + client-side filter | **REAL** |
| Delete memory | `api.memory.delete(id)` | `DELETE /memory/:id` | `memoryRoutes DELETE /:id` (memory.ts:122) | `persistentStore.delete(id)` | **REAL** |
| Load categories (dropdown) | `api.memory.list({ limit: 500 })` (line 181) | `GET /memory?limit=500` | Same as list | `persistentStore.getRecent(500)` | **REAL** -- wasteful |

**Findings:**

1. **MEDIUM** -- Category list loading (line 177-191): Fetches up to 500 full memory records just to extract unique category strings. No dedicated `/memory/categories` endpoint exists. Wasteful network transfer + client-side extraction.
2. **LOW** -- Search with category filter (memory.ts:38-43): When both `q` and `category` are specified, the route does a client-side filter (`getByCategory` then `.filter()`) instead of using FTS5 with category constraint. Functional but O(n) scan.

### Tab: Knowledge Items (lines 343-468)

| Action | Dashboard Call | API Client | HTTP Route | Core Service | Verdict |
|--------|--------------|------------|------------|--------------|---------|
| List items | `api.knowledge.items({ type, limit })` | `GET /knowledge/items?type=&limit=` | `knowledgeRoutes GET /items` (knowledge.ts:16) | `store.listByType()` / `store.listItems()` | **REAL** |
| Search items | `api.knowledge.searchItems(q, 50)` | `GET /knowledge/items/search?q=&limit=` | `knowledgeRoutes GET /items/search` (knowledge.ts:38) | `store.searchItems(q, limit)` | **REAL** |
| Delete item | `api.knowledge.deleteItem(id)` | `DELETE /knowledge/items/:id` | `knowledgeRoutes DELETE /items/:id` (knowledge.ts:62) | `store.deleteItem(id)` | **REAL** |
| minImportance filter | `api.knowledge.items({ minImportance })` | `GET /knowledge/items?minImportance=` | knowledge.ts:25-26 | `store.listByImportance(minImportance, limit)` | **BROKEN** |

**Findings:**

3. **HIGH** -- `listByImportance` signature mismatch (knowledge.ts:26): Route calls `store.listByImportance(minImportance, limit)` but `KnowledgeStore.listByImportance(limit = 50)` only takes one argument. The `minImportance` float (e.g., 0.7) is passed as the `limit` parameter, which the SQLite prepared statement receives as `LIMIT 0` (since floats < 1 truncate to 0). The actual `limit` argument is silently discarded as a second unused parameter. The underlying SQL is `SELECT * FROM knowledge_items ORDER BY importance DESC LIMIT ?` -- there is no `WHERE importance >= ?` clause at all. The API contract for `minImportance` filtering is completely broken.

4. **LOW** -- Dashboard never uses `minImportance`. The `KnowledgeItemsTab` (line 364) only passes `type` and `limit`, never `minImportance`. So the bug at finding #3 is not user-visible from this component, but the API contract is broken for any external caller.

### Tab: Categories (lines 562-798)

| Action | Dashboard Call | API Client | HTTP Route | Core Service | Verdict |
|--------|--------------|------------|------------|--------------|---------|
| List categories | `api.knowledge.categories({ limit: 100 })` | `GET /knowledge/categories?limit=100` | `knowledgeRoutes GET /categories` (knowledge.ts:72) | `store.listCategories(limit)` | **REAL** |
| Expand category (get items) | `api.knowledge.getCategory(id)` | `GET /knowledge/categories/:id` | `knowledgeRoutes GET /categories/:id` (knowledge.ts:86) | `store.getCategory(id)` + `store.getItem()` per itemId | **REAL** |
| Delete category | `api.knowledge.deleteCategory(id)` | `DELETE /knowledge/categories/:id` | `knowledgeRoutes DELETE /categories/:id` (knowledge.ts:99) | `store.deleteCategory(id)` | **REAL** |
| minSalience filter | `api.knowledge.categories({ minSalience })` | `GET /knowledge/categories?minSalience=` | knowledge.ts:76-77 | `store.listBySalience(minSalience, limit)` | **BROKEN** |

**Findings:**

5. **HIGH** -- `listBySalience` signature mismatch (knowledge.ts:77): Same bug pattern as #3. Route calls `store.listBySalience(minSalience, limit)` but `KnowledgeStore.listBySalience(limit = 20)` only takes one argument. The `minSalience` float gets passed as `limit`. The underlying SQL is `SELECT * FROM knowledge_categories ORDER BY salience DESC LIMIT ?` -- no `WHERE salience >= ?` clause. The API `minSalience` filter is completely broken.

6. **MEDIUM** -- Expand category silently swallows errors (line 608): `catch {}` with no logging or user feedback. If `getCategory` fails, the user sees an empty expansion with no indication of failure.

### Tab: Souls (lines 802-975)

| Action | Dashboard Call | API Client | HTTP Route | Core Service | Verdict |
|--------|--------------|------------|------------|--------------|---------|
| List souls | `api.knowledge.souls()` | `GET /knowledge/souls` | `knowledgeRoutes GET /souls` (knowledge.ts:121) | `persistentStore.getByCategory('soul', 10)` | **REAL** -- hardcoded limit |
| Get single soul | Not used from dashboard | `GET /knowledge/soul/:agentId` | knowledge.ts:110 | `persistentStore.get('soul', agentId)` | **REAL** -- not called |

**Findings:**

7. **LOW** -- Souls endpoint hardcodes `limit: 10` (knowledge.ts:123). Since there are exactly 6 agents this works today, but it is a magic number.

8. **LOW** -- Placeholder fill logic (line 825): Component fills in empty `{ agentId }` objects for agents without souls. Graceful degradation is correct.

### Tab: Packets (lines 979-1139)

| Action | Dashboard Call | API Client | HTTP Route | Core Service | Verdict |
|--------|--------------|------------|------------|--------------|---------|
| List packets | `api.knowledge.packets()` | `GET /knowledge/packets` | `knowledgeRoutes GET /packets` (knowledge.ts:132) | `assembler.getAllPackets()` | **REAL** |

**Findings:**

9. **LOW** -- Packets endpoint returns 503 when ContextAssembler not available (knowledge.ts:134). Dashboard handles this gracefully via error state + placeholder cards.

10. **MEDIUM** -- Auto-refresh interval (line 1015-1018): PacketsTab polls every 30s with `setInterval`. No SSE subscription to the event stream (`/api/stream/events`). The dashboard has an SSE event system but PacketsTab does not use it.

### Cross-Cutting Findings

11. **MEDIUM** -- No SSE event subscriptions anywhere in the component. The API has `GET /api/stream/events` (eventRoutes) for real-time updates, but MemoryExplorer uses manual fetch + polling only. Memory writes, knowledge extractions, and packet assemblies from agents are not reflected in real-time.

12. **LOW** -- KnowledgeStore unavailability (knowledge.ts:10-13): If `knowledgeStore` is not in deps, all knowledge routes return 503. Dashboard tabs show errors but handle them gracefully.

---

## Pass 2 -- Interface Design Assessment

### Layout & Information Hierarchy

13. **LOW** -- `maxWidth: '1200px'` (line 103) is hardcoded inline with no `margin: '0 auto'`. Content is left-aligned on wide displays with empty space on the right.

14. **LOW** -- Tab bar (lines 115-142) has no keyboard navigation. Tabs are `<button>` elements (good for click/focus), but no `role="tablist"`, `role="tab"`, `aria-selected`, or `aria-controls` attributes.

15. **LOW** -- No total count displayed. The Memories tab fetches `total` from the API but never shows it. Users cannot tell if they are seeing 50 of 50 or 50 of 5,000.

### Interaction Patterns

16. **MEDIUM** -- No pagination. All tabs use `limit: 50` or `limit: 100` and display everything in a flat list. For large datasets this creates long scrolling and slow renders.

17. **LOW** -- Delete confirmation uses `window.confirm()` (lines 226, 382, 617). Functional but inconsistent with the dashboard's design system.

18. **LOW** -- MemoryCard expand/collapse (line 1158): The entire card is clickable, but the delete button inside uses `e.stopPropagation()` (line 1236). Fragile -- any new interactive element must also stop propagation.

### Responsive Design

19. **MEDIUM** -- Search/filter toolbar (lines 240-300) uses `flexWrap: 'wrap'` which helps, but the search input `minWidth: '240px'` can cause horizontal overflow on very narrow viewports (< 400px).

20. **LOW** -- SoulCard and PacketCard grids (lines 865, 1050) use `minmax(340px, 1fr)`. Acceptable collapse behavior.

### Error / Empty / Loading States

21. **LOW** -- Loading states are plain text ("Loading...", "Searching...") with no animation or skeleton.

22. **LOW** -- Error banners have no dismiss button. Errors persist until a successful fetch.

23. **MEDIUM** -- Error banner uses colored background but has no `role="alert"` or `aria-live` attribute for screen readers.

### Accessibility

24. **MEDIUM** -- No ARIA attributes on interactive elements:
    - Tab bar lacks `role="tablist"` / `role="tab"` / `aria-selected`
    - Expand/collapse indicators ("^" / "v") have no `aria-expanded`
    - Delete buttons have no `aria-label` describing what is being deleted
    - Search input has no associated `<label>`

25. **LOW** -- Color-only information: Category and type badges use color to differentiate. No secondary indicator (icon, pattern) for colorblind users.

---

## Pass 3 -- Modernization Review

### Monolithic Patterns

26. **HIGH** -- 1341-line single file containing 5 tab components, 7 sub-components, 3 utility functions, 3 constant maps, and 5 type interfaces. Should be decomposed:
    - Each tab as its own file under `views/memory-explorer/`
    - Shared components (`BarStat`, `StatPair`, `ErrorBanner`, `LoadingText`, `EmptyText`, `MetaItem`) in a shared directory
    - Types in `@shared/types.ts` or dedicated file
    - Color constants in design tokens

### TypeScript Types

27. **MEDIUM** -- Interfaces use index signatures `[key: string]: unknown` (lines 62, 73, 84, 95) as escape hatches. These mask type errors and allow unchecked property access.

28. **MEDIUM** -- API client knowledge methods use `unknown[]` extensively (api-client.ts:191-213). Dashboard casts these with `as KnowledgeItem[]` (line 367) -- unsafe assertions that won't catch runtime shape mismatches.

### Inline Styles

29. **HIGH** -- Every element uses inline `style={{}}` objects (~150+ declarations). Consequences:
    - New object allocation on every render
    - No hover/focus/active states possible
    - No media queries for responsive design
    - Extremely verbose JSX
    - Duplicated style patterns across all tabs

### Performance

30. **MEDIUM** -- `mountedRef` + unmount-guard pattern repeated 5 times (lines 167-172, 349-354, 569-574, 806-811, 983-988). Should be a `useIsMounted()` hook.

31. **MEDIUM** -- Debounced fetch pattern repeated 4 times (lines 220-223, 376-379). Should be a `useDebouncedFetch()` hook.

32. **LOW** -- Category dropdown in MemoriesTab fetches 500 records on mount (line 181) even if the user never uses the filter.

33. **LOW** -- Card components (`MemoryCard`, `KnowledgeItemCard`, `SoulCard`, `PacketCard`) not wrapped with `React.memo()`. Expanding one card re-renders all cards.

34. **LOW** -- PacketsTab `setInterval` (line 1015-1018) does not pause when the tab is hidden (tab switch), wasting API calls.

### Missing Error Boundaries

35. **MEDIUM** -- No error boundary wraps tab content. A rendering error in any card crashes the entire MemoryExplorer view.

### Missing Features (vs. API capabilities)

36. **MEDIUM** -- No "Create Memory" UI. The API supports `POST /memory` and the api-client has `memory.create()`, but the view is read-only + delete-only.

37. **LOW** -- No knowledge stats display. `GET /knowledge/stats` and `knowledge.stats()` exist but are not surfaced.

38. **LOW** -- No block inspection link. Memory blocks are in a separate view; no cross-reference here.

---

## Summary Table

| ID | Severity | Pass | Summary |
|----|----------|------|---------|
| 1 | MEDIUM | Truth | Category list loads 500 full records to extract names |
| 2 | LOW | Truth | Search+category filter uses O(n) client-side scan |
| 3 | HIGH | Truth | `listByImportance` signature mismatch -- minImportance passed as limit |
| 4 | LOW | Truth | Dashboard never uses minImportance (bug is latent) |
| 5 | HIGH | Truth | `listBySalience` signature mismatch -- minSalience passed as limit |
| 6 | MEDIUM | Truth | Category expand silently swallows errors |
| 7 | LOW | Truth | Souls endpoint hardcodes limit: 10 |
| 8 | LOW | Truth | Placeholder fill logic is correct (info only) |
| 9 | LOW | Truth | Packets 503 handled gracefully (info only) |
| 10 | MEDIUM | Truth | PacketsTab polls instead of using SSE events |
| 11 | MEDIUM | Truth | No SSE subscriptions anywhere in component |
| 12 | LOW | Truth | KnowledgeStore unavailability handled gracefully (info only) |
| 13 | LOW | Design | Content not centered on wide displays |
| 14 | LOW | Design | Tab bar lacks ARIA tablist roles |
| 15 | LOW | Design | No total count displayed |
| 16 | MEDIUM | Design | No pagination for large datasets |
| 17 | LOW | Design | window.confirm for deletes |
| 18 | LOW | Design | Full-card click + stopPropagation fragility |
| 19 | MEDIUM | Design | Search toolbar may overflow on narrow viewports |
| 20 | LOW | Design | Card grids collapse gracefully (info only) |
| 21 | LOW | Design | Plain text loading states |
| 22 | LOW | Design | Error banners have no dismiss button |
| 23 | MEDIUM | Design | Error banner lacks role="alert" |
| 24 | MEDIUM | Design | No ARIA attributes on interactive elements |
| 25 | LOW | Design | Color-only differentiation |
| 26 | HIGH | Modernization | 1341-line monolith needs decomposition |
| 27 | MEDIUM | Modernization | Index signature escape hatches on interfaces |
| 28 | MEDIUM | Modernization | API client uses unknown[] with unsafe casts |
| 29 | HIGH | Modernization | 150+ inline style objects; no CSS classes |
| 30 | MEDIUM | Modernization | Repeated mountedRef boilerplate |
| 31 | MEDIUM | Modernization | Repeated debounced-fetch pattern |
| 32 | LOW | Modernization | Eager category fetch on mount |
| 33 | LOW | Modernization | Card components not memoized |
| 34 | LOW | Modernization | PacketsTab interval runs when tab hidden |
| 35 | MEDIUM | Modernization | No error boundaries |
| 36 | MEDIUM | Modernization | No "Create Memory" UI |
| 37 | LOW | Modernization | No knowledge stats display |
| 38 | LOW | Modernization | No block inspection link |

**Totals**: 4 HIGH, 14 MEDIUM, 20 LOW
