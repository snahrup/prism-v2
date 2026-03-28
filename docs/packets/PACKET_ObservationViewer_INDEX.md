# PACKET INDEX: ObservationViewer

**Source Audit**: `docs/audits/AUDIT-ObservationViewer.md`
**Date**: 2026-03-25

---

## Packet Sequence

Execute in order. Each packet is self-contained and testable.

---

### PACKET 1: Critical Bug Fixes (SSE + Stats)

**Goal**: Fix the two critical bugs that render real-time updates and stats completely non-functional.
**Effort**: Small (1-2 hours)
**Files**: `src/dashboard/views/ObservationViewer.tsx`, `src/core/api/routes/events.ts`

| # | Task | Audit Ref | Details |
|---|---|---|---|
| 1.1 | Fix SSE observation detection | T1 | The server never emits events with type `'observation'`. Two options: **(a) Preferred**: In `events.ts`, add a dedicated `observation` SSE event emission alongside the existing remapped events. After each `switch` case `writer.write(...)`, also emit `writer.writeRaw('observation', JSON.stringify(entry))`. This gives the ObservationViewer a direct feed without breaking other consumers. **(b) Alternative**: In `ObservationViewer.tsx`, change the `sseEvents.filter()` to match the actual SSE types the server emits: `['memory:update', 'suggestion:new', 'agent:health', 'message:new'].some(t => e.type === t && e.data?.observationId)`. Option (a) is cleaner. |
| 1.2 | Fix stats fetch response parsing | T2 | Replace the raw `fetch()` in `fetchStats()` with `api.observations.stats(1)`. The api-client already unwraps the `{ ok, data }` envelope, so the result will be `{ byAgent, byType, total, sinceMs }` directly. Remove the comment about "flat shape" — the route uses `ok()` wrapper. If you must keep the raw fetch, read from `json.data.byType` and `json.data.total` instead of the top level. |
| 1.3 | Fix search route double-mapping | T4 | In `observations.ts` search route (L80-81), `ObservationLog.search()` already returns `ObservationEntry[]` (camelCase). Remove the cast to `ObservationRow[]` and the second `rowToEntry()` pass. Change to: `const results = deps.observationLog.search(q, limit);` and return directly. |

**Verification**:
- Open ObservationViewer in dashboard. Trigger an agent action (e.g., send a chat message). The new observation should appear within 1-2 seconds (SSE), not after 15 seconds (poll).
- Stats bar should render with "Last 1h: N" and type breakdown pills.
- Hit `/api/observations/search?q=failure` and confirm response has camelCase `agentId` fields (not `agent_id`).

---

### PACKET 2: Search + Pagination

**Goal**: Wire up the existing search infrastructure and add pagination so the view is usable at scale.
**Effort**: Medium (2-3 hours)
**Files**: `src/dashboard/views/ObservationViewer.tsx`
**Depends on**: Packet 1

| # | Task | Audit Ref | Details |
|---|---|---|---|
| 2.1 | Add search input | Audit "Features Available But Not Used" | Add a text input to the filter bar. On submit (Enter key or debounced 300ms), call `api.observations.search(query, 200)`. When search is active, replace the polling list with search results. Clear search to return to live feed. Style with `mono-text` class, same dimensions as filter dropdowns. |
| 2.2 | Add pagination controls | T5 | Add "Load More" button at the bottom of the list (or infinite scroll with IntersectionObserver). Track `offset` state. On "Load More", fetch next page with `since` set to the last observation's timestamp. Append to existing observations array. Show total count from API response ("Showing 200 of 1,234"). |
| 2.3 | Use incremental fetch for polling | Pass 3 perf | Change the 15s poll to use `since` parameter set to the newest observation's timestamp. Prepend new observations to the array instead of replacing. Skip re-render if no new observations returned. |
| 2.4 | Add "Clear filters" button | Pass 2 | Add a small "Reset" or "x" button that clears agent filter, type filter, and search query in one click. Only visible when any filter is active. |
| 2.5 | Add date range filter | Pass 2 | Add "Last 1h / 6h / 24h / All" quick-select buttons. Map to `since` parameter in the API call. Default to "Last 1h" for performance. |

**Verification**: Type "failure" in search — results filter to failure observations. Click "Load More" — additional observations appear. Change time range — count updates. Clear filters — returns to default live feed.

---

### PACKET 3: Performance + Memoization

**Goal**: Eliminate unnecessary re-renders and prepare for high-throughput observation volumes.
**Effort**: Small-Medium (1-2 hours)
**Files**: `src/dashboard/views/ObservationViewer.tsx`
**Depends on**: Packet 2

| # | Task | Audit Ref | Details |
|---|---|---|---|
| 3.1 | Memoize ObservationRow | Pass 3 perf | Wrap `ObservationRow` with `React.memo`. The component receives `observation` (object), `expanded` (boolean), and `onToggle` (function). Ensure `onToggle` is stable — either use `useCallback` with observation ID, or use event delegation on the parent container. |
| 3.2 | Extract useObservations hook | Pass 3 code org | Create `src/dashboard/hooks/useObservations.ts`. Move all fetch logic, polling, SSE integration, filter state, and stats fetch into the hook. The view receives `{ observations, stats, loading, error, filters, setFilterAgent, setFilterType, ... }`. |
| 3.3 | Consolidate observation type config | Pass 3 code org | Replace `OBS_TYPE_CLASSES`, `OBS_TYPE_LABELS`, and `OBS_TYPES` with a single `OBSERVATION_TYPE_CONFIG: Record<ObservationType, { label: string; cssClass: string }>`. Derive the arrays from it. |
| 3.4 | Remove snake_case guard | T3 | After confirming Packet 1.3 fixes the search route, remove the defensive `(obs as unknown as Record<string, unknown>).agent_id` fallback in ObservationRow (L288). The API contract guarantees camelCase. |
| 3.5 | Add virtualization for large lists | Pass 3 perf | If observation count exceeds 500+ after pagination is added, consider adding `react-window` or a simple virtual scroll. The fixed-height row layout (without expansion) is ideal for virtualization. Expanded rows would need variable-height support (`VariableSizeList`). |

**Verification**: Open React DevTools Profiler. Expand a row — only that row and the previously expanded row should re-render (not all 200). Filter change should not cause visible jank. Hook extraction should not change any visible behavior.

---

### PACKET 4: UI Polish + Missing States

**Goal**: Add hover states, improve empty/loading/error states, add missing interactions.
**Effort**: Small (1-2 hours)
**Files**: `src/dashboard/views/ObservationViewer.tsx`, `src/shared/globals.css`
**Depends on**: Packet 3

| # | Task | Audit Ref | Details |
|---|---|---|---|
| 4.1 | Add hover state to rows | Pass 2 | Add `onMouseEnter`/`onMouseLeave` with a `hoveredId` state, or add a CSS class `.obs-row:hover { background: var(--bg-elevated); }` (requires moving row styles to CSS). Subtle background change on hover aids scanability. |
| 4.2 | Improve loading state | Pass 2 | Replace "Loading observations..." text with a skeleton loader (3-4 rows of shimmer bars matching the row layout). Use design system animation tokens. |
| 4.3 | Improve empty state | Pass 2 | Add an icon (eye or radar), "No observations yet" heading, and subtext "Agent observations will appear here as agents process data." Center vertically. |
| 4.4 | Add retry button to error state | Pass 2 | Add a "Retry" button next to the error message that calls `fetchObservations()`. Style as a small secondary button. |
| 4.5 | Add per-agent stats to stats bar | Audit "Features Available But Not Used" | The API returns `byAgent` with total/failures/decisions per agent. Show small agent-colored dots with counts in the stats bar, or a mini agent activity heatmap. |
| 4.6 | Add CSS classes for newer observation types | T7 | Add to `globals.css`: `.obs-subprocess-spawn`, `.obs-subprocess-exit` (use `--accent-info`), `.obs-knowledge-extraction` (use `--accent-secondary`), `.obs-soul-update` (use `--accent-warning`). Update `OBS_TYPE_CLASSES` to use the dedicated classes instead of reusing existing ones. |

**Verification**: Hover over rows — subtle background highlight appears. Disconnect API — error with retry button shows. Click retry — data reloads. Empty state shows guidance text.

---

### PACKET 5: Accessibility

**Goal**: Make the view usable with screen readers and keyboard navigation.
**Effort**: Small (1 hour)
**Files**: `src/dashboard/views/ObservationViewer.tsx`
**Depends on**: Packet 4

| # | Task | Audit Ref | Details |
|---|---|---|---|
| 5.1 | Add ARIA roles to observation list | Pass 2 a11y | Add `role="log"` and `aria-live="polite"` to the scrolling container. Add `aria-label="Agent observation log"`. |
| 5.2 | Make rows keyboard-navigable | Pass 2 a11y | Add `tabIndex={0}`, `role="button"`, and `onKeyDown` (Enter/Space to toggle) to each observation row div. Add `aria-expanded={expanded}` for the accordion behavior. |
| 5.3 | Label filter controls | Pass 2 a11y | Add `aria-label="Filter by agent"` and `aria-label="Filter by observation type"` to the select elements. Or add visible `<label>` elements (better). |
| 5.4 | Associate checkbox with label | Pass 2 a11y | Add `id="auto-scroll-toggle"` to the checkbox and `htmlFor="auto-scroll-toggle"` to the label. Current wrapping label works for click but is less robust for assistive technology. |
| 5.5 | Add skip-to-content for expanded detail | Pass 2 a11y | When a row expands, move focus to the detail section. Add `aria-describedby` linking the row to its expanded detail. |

**Verification**: Tab through the view — focus moves through filters, then through observation rows. Enter on a row expands it. Screen reader announces "Agent observation log, live region" and reads observation summaries.
