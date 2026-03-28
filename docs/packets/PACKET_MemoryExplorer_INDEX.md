# PACKET INDEX: MemoryExplorer

**Source**: `docs/audits/AUDIT-MemoryExplorer.md`
**Date**: 2026-03-25
**Component**: `src/dashboard/views/MemoryExplorer.tsx`

---

## Work Packets

### PKT-ME-001: Fix KnowledgeStore filter signature mismatches

- **Severity**: HIGH
- **Effort**: Small (1-2 hours)
- **Audit Refs**: #3, #5
- **Description**: `listByImportance` and `listBySalience` in `KnowledgeStore` each accept only a `limit` parameter, but the knowledge route handler passes `minImportance`/`minSalience` as the first argument, causing the float to be used as the SQL `LIMIT` value (truncated to 0 or 1). Fix requires either: (a) adding `WHERE importance >= ?` / `WHERE salience >= ?` clauses to the prepared statements and updating the method signatures to accept a threshold + limit, or (b) removing the broken `minImportance`/`minSalience` query params from the route and api-client.
- **Affected Files**:
  - `src/core/storage/knowledge-store.ts` (methods + prepared statements)
  - `src/core/api/routes/knowledge.ts` (lines 20-26, 75-77)
  - `src/dashboard/lib/api-client.ts` (lines 191-206)

### PKT-ME-002: Decompose 1341-line monolith into modules

- **Severity**: HIGH
- **Effort**: Medium (3-5 hours)
- **Audit Refs**: #26
- **Description**: Split `MemoryExplorer.tsx` into separate files. Suggested structure:
  ```
  src/dashboard/views/memory-explorer/
    index.tsx            # Tab shell + routing (current lines 99-152)
    MemoriesTab.tsx      # lines 156-339
    KnowledgeItemsTab.tsx # lines 343-468
    CategoriesTab.tsx    # lines 562-798
    SoulsTab.tsx         # lines 802-975
    PacketsTab.tsx       # lines 979-1139
    cards/
      MemoryCard.tsx     # lines 1143-1255
      KnowledgeItemCard.tsx # lines 470-558
      SoulCard.tsx       # lines 873-975
      PacketCard.tsx     # lines 1058-1139
    shared/
      BarStat.tsx, StatPair.tsx, MetaItem.tsx
      ErrorBanner.tsx, LoadingText.tsx, EmptyText.tsx
      constants.ts       # color maps, AGENT_IDS, TABS
      types.ts           # KnowledgeItem, KnowledgeCategory, AgentSoul, AgentPacket
  ```
- **Affected Files**:
  - `src/dashboard/views/MemoryExplorer.tsx` (delete or convert to barrel export)
  - New files as listed above

### PKT-ME-003: Extract inline styles to CSS classes

- **Severity**: HIGH
- **Effort**: Large (5-8 hours)
- **Audit Refs**: #29
- **Description**: Replace ~150 inline `style={{}}` objects with CSS classes (Tailwind utility classes or CSS module). This enables pseudo-class states (hover/focus/active), media queries, referential stability (no re-allocation per render), and dramatically reduces JSX verbosity. Identify recurring patterns (card padding, badge styles, toolbar layout, mono-text sizing) and create reusable classes. Best done after PKT-ME-002 decomposition.
- **Affected Files**:
  - All files created in PKT-ME-002
  - `src/dashboard/styles/` or equivalent CSS location

### PKT-ME-004: Add dedicated categories endpoint for memory dropdown

- **Severity**: MEDIUM
- **Effort**: Small (1-2 hours)
- **Audit Refs**: #1
- **Description**: The MemoriesTab fetches 500 full memory records just to extract unique category names for a dropdown. Add a `GET /memory/categories` endpoint that returns `SELECT DISTINCT category FROM persistent_store ORDER BY category`. Update the dashboard to use it.
- **Affected Files**:
  - `src/core/api/routes/memory.ts` (add route)
  - `src/core/storage/persistent-store.ts` (add `getCategories()` method)
  - `src/dashboard/lib/api-client.ts` (add `memory.categories()`)
  - `src/dashboard/views/MemoryExplorer.tsx` (or `MemoriesTab.tsx` post-decomposition, lines 177-191)

### PKT-ME-005: Add SSE event subscriptions for real-time updates

- **Severity**: MEDIUM
- **Effort**: Medium (3-4 hours)
- **Audit Refs**: #10, #11
- **Description**: MemoryExplorer does not subscribe to the SSE event stream. When agents write memory blocks, extract knowledge, or assemble packets, the dashboard shows stale data until manual refresh or 30s poll. Wire up `EventSource` to `/api/stream/events` and refresh the active tab's data when relevant events arrive (e.g., `memory-stored`, `knowledge-extracted`, `packet-assembled`). Remove the 30s polling interval from PacketsTab once SSE is wired.
- **Affected Files**:
  - `src/dashboard/views/MemoryExplorer.tsx` (or post-decomposition tab files)
  - Possibly `src/dashboard/lib/api-client.ts` (add SSE helper)
  - `src/core/api/routes/events.ts` (verify relevant event types are emitted)

### PKT-ME-006: Add pagination to all list views

- **Severity**: MEDIUM
- **Effort**: Medium (3-4 hours)
- **Audit Refs**: #16
- **Description**: All tabs fetch a fixed limit (50 or 100) and render everything. For growing datasets, add offset-based pagination with "Load More" or page controls. Display total count from API response. Requires `offset` parameter support in the API routes (memory route already supports it via query params but the dashboard never passes it).
- **Affected Files**:
  - `src/dashboard/views/MemoryExplorer.tsx` (or post-decomposition tab files)
  - `src/core/api/routes/knowledge.ts` (add offset support to item/category list routes)

### PKT-ME-007: Add ARIA attributes and keyboard navigation

- **Severity**: MEDIUM
- **Effort**: Small (2-3 hours)
- **Audit Refs**: #14, #24
- **Description**: Add proper ARIA roles to the tab interface (`role="tablist"`, `role="tab"`, `aria-selected`, `aria-controls`, `role="tabpanel"`). Add `aria-expanded` to expandable cards. Add `aria-label` to delete buttons. Add `role="alert"` to error banners. Add hidden `<label>` elements for search inputs.
- **Affected Files**:
  - `src/dashboard/views/MemoryExplorer.tsx` (or post-decomposition files)

### PKT-ME-008: Extract shared hooks (useIsMounted, useDebouncedFetch)

- **Severity**: MEDIUM
- **Effort**: Small (1-2 hours)
- **Audit Refs**: #30, #31
- **Description**: The `mountedRef` pattern is repeated 5 times and the debounced-fetch-on-filter-change pattern is repeated 4 times. Extract into `useIsMounted()` and `useDebouncedFetch(fetchFn, deps, delay)` hooks. These hooks will benefit other dashboard views too.
- **Affected Files**:
  - New: `src/dashboard/hooks/useIsMounted.ts`
  - New: `src/dashboard/hooks/useDebouncedFetch.ts`
  - `src/dashboard/views/MemoryExplorer.tsx` (or post-decomposition tab files)

### PKT-ME-009: Add error boundaries around tab content

- **Severity**: MEDIUM
- **Effort**: Small (1 hour)
- **Audit Refs**: #35
- **Description**: A rendering error in any card component (e.g., malformed API data) crashes the entire MemoryExplorer. Wrap each tab's content in a React error boundary that catches render errors and shows a recovery UI.
- **Affected Files**:
  - `src/dashboard/views/MemoryExplorer.tsx` (or post-decomposition index)
  - New or existing: `src/dashboard/components/ErrorBoundary.tsx`

### PKT-ME-010: Fix silent error swallowing in category expansion

- **Severity**: MEDIUM
- **Effort**: Small (30 min)
- **Audit Refs**: #6
- **Description**: `CategoriesTab.handleToggle` (line 608) has `catch {}` that silently swallows fetch errors. User sees an empty expansion with no indication of failure. Add error state display within the expanded section.
- **Affected Files**:
  - `src/dashboard/views/MemoryExplorer.tsx` (lines 604-612, or post-decomposition CategoriesTab)

### PKT-ME-011: Strongly type knowledge API responses

- **Severity**: MEDIUM
- **Effort**: Medium (2-3 hours)
- **Audit Refs**: #27, #28
- **Description**: API client knowledge methods return `unknown[]` and dashboard uses `as` casts. Define proper shared types for `KnowledgeItem`, `KnowledgeCategory`, `AgentSoul`, `AgentPacket` in `@shared/types.ts` (or `@shared/knowledge-types.ts`). Update api-client.ts to use them. Remove index signatures `[key: string]: unknown` from component-level interfaces.
- **Affected Files**:
  - `src/shared/types.ts` or new `src/shared/knowledge-types.ts`
  - `src/dashboard/lib/api-client.ts` (lines 188-213)
  - `src/dashboard/views/MemoryExplorer.tsx` (lines 53-95)
  - `src/core/api/routes/knowledge.ts` (return types)

### PKT-ME-012: Add "Create Memory" form

- **Severity**: MEDIUM
- **Effort**: Small (2-3 hours)
- **Audit Refs**: #36
- **Description**: The API supports `POST /memory` and the api-client has `memory.create()`, but the MemoriesTab is read-only + delete-only. Add a collapsible form or modal to create new memory entries (category, key, value, source, confidence).
- **Affected Files**:
  - `src/dashboard/views/MemoryExplorer.tsx` (or post-decomposition MemoriesTab)

### PKT-ME-013: Add React.memo to card components

- **Severity**: LOW
- **Effort**: Small (30 min)
- **Audit Refs**: #33
- **Description**: Wrap `MemoryCard`, `KnowledgeItemCard`, `SoulCard`, `PacketCard` with `React.memo()` to prevent re-rendering all cards when one card's expand state changes or when the parent re-renders.
- **Affected Files**:
  - `src/dashboard/views/MemoryExplorer.tsx` (or post-decomposition card files)

### PKT-ME-014: Pause PacketsTab polling when tab is hidden

- **Severity**: LOW
- **Effort**: Small (30 min)
- **Audit Refs**: #34
- **Description**: PacketsTab's 30s `setInterval` continues running when the user switches to another tab, wasting API calls. Clear the interval when `activeTab !== 'packets'` or use a visibility-aware hook.
- **Affected Files**:
  - `src/dashboard/views/MemoryExplorer.tsx` (or post-decomposition PacketsTab)

### PKT-ME-015: Add knowledge stats summary

- **Severity**: LOW
- **Effort**: Small (1-2 hours)
- **Audit Refs**: #37
- **Description**: Add a stats bar or summary section showing aggregate knowledge metrics (total items by type, avg confidence, avg importance, category count, soul count) using `api.knowledge.stats()`.
- **Affected Files**:
  - `src/dashboard/views/MemoryExplorer.tsx` (or post-decomposition, new StatsBar component)

---

## Execution Order (recommended)

1. **PKT-ME-001** -- Fix broken API signatures (blocks external callers now)
2. **PKT-ME-002** -- Decompose monolith (enables all subsequent UI work)
3. **PKT-ME-003** -- Extract inline styles (cleaner codebase for further changes)
4. **PKT-ME-008** -- Extract shared hooks (reduces duplication across tabs)
5. **PKT-ME-011** -- Strongly type API responses (catches bugs early)
6. **PKT-ME-004** -- Categories endpoint (quick performance win)
7. **PKT-ME-010** -- Fix silent error swallowing (quick fix)
8. **PKT-ME-009** -- Error boundaries (resilience)
9. **PKT-ME-007** -- ARIA/accessibility (compliance)
10. **PKT-ME-005** -- SSE subscriptions (real-time updates)
11. **PKT-ME-006** -- Pagination (scalability)
12. **PKT-ME-012** -- Create Memory form (feature)
13. **PKT-ME-013** -- React.memo (performance polish)
14. **PKT-ME-014** -- Pause hidden polling (performance polish)
15. **PKT-ME-015** -- Knowledge stats (feature polish)

**Total estimated effort**: 25-40 hours
