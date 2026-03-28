# AUDIT: ObservationViewer

**Target**: `src/dashboard/views/ObservationViewer.tsx` + `src/dashboard/lib/api-client.ts` (observations namespace) + `src/core/api/routes/observations.ts` + `src/core/storage/observation-log.ts`
**Date**: 2026-03-25
**Auditor**: Claude Opus 4.6

---

## Architecture Chain

```
ObservationViewer.tsx (403 LOC, dashboard view)
  Props: sseEvents: SSEEvent[] — fed by dashboard App.tsx (all SSE events, unfiltered)
    Dashboard App.tsx subscribes via createReconnectingSSE -> /prism-api/api/stream/events
      events.ts SSE route -> ObservationLog.on('observation') -> maps to typed SSE events

  Fetch path:
    api.observations.list({ agent, type, limit: 200 })
      -> api-client.ts request<ObservationsResponse>('/observations?...')
        -> Hono route GET /observations (observations.ts)
          -> raw SQL: SELECT * FROM observations WHERE ... ORDER BY timestamp DESC LIMIT ?
            -> rowToEntry() maps snake_case -> camelCase
              -> returns { observations: ObservationEntry[], total: number }

  Stats path (BYPASSES api-client):
    fetch('/prism-api/api/observations/stats?hours=1')
      -> Hono route GET /observations/stats (observations.ts)
        -> ObservationLog.getStats(sinceMs) + raw SQL byType/total queries
          -> returns { ok, data: { byAgent, byType, total, sinceMs } }

  Search path (available in api-client, NOT used by ObservationViewer):
    api.observations.search(q, limit)
      -> Hono route GET /observations/search?q=
        -> ObservationLog.search() -> FTS5 full-text search

  SSE real-time path:
    sseEvents prop filtered by type === 'observation'
      -> triggers fetchObservations() on count change
      BUT: server NEVER emits event with type 'observation' (see T1)
```

---

## PASS 1: TRUTH AUDIT

### Data Flow Classification

| Data Source | Flow | Classification | Notes |
|---|---|---|---|
| `observations` (state) | api.observations.list -> HTTP GET /observations -> SQLite SELECT | **REAL** | Queries real SQLite `observations` table. Data written by ObservationLog.log() from all 6 agents. |
| `stats` (state) | raw fetch /observations/stats -> SQLite aggregate queries | **REAL** | Real aggregation over observation rows. Last 1 hour window. |
| `filterAgent` (state) | Local filter -> query param to API | **REAL** | Passed as `agent_id = ?` WHERE clause in SQL. |
| `filterType` (state) | Local filter -> query param to API | **REAL** | Passed as `type = ?` WHERE clause in SQL. |
| `sseEvents` (prop) | SSE stream from /api/stream/events | **MISLEADING** | Events arrive but observation-type SSE detection is broken (see T1). |
| `autoScroll` (state) | Local UI toggle | **REAL** | Controls scroll-to-top behavior on new data. |
| `expandedId` (state) | Local UI toggle | **REAL** | Single-expand accordion for observation detail. |
| ObservationLog.log() | Agents call convenience methods -> INSERT INTO observations | **REAL** | 9 convenience methods cover all standard types. |
| ObservationLog.search() | FTS5 on observations_fts | **REAL** | Wired to route, wired in api-client, but **NOT used by ObservationViewer**. |
| ObservationLog.getStats() | GROUP BY agent_id, type | **REAL** | Returns per-agent { total, failures, decisions }. Route augments with byType. |

### Findings

| # | Severity | Line(s) | File | Finding |
|---|---|---|---|---|
| T1 | **HIGH** | OV:75-77, events.ts:27-82 | ObservationViewer.tsx, events.ts | **SSE observation detection is broken**: ObservationViewer filters `sseEvents` for `e.type === 'observation'`, but the SSE event route in `events.ts` NEVER emits an event with type `'observation'`. Observations are remapped: `block-modified` -> `'memory:update'`, `agent-decision` -> `'suggestion:new'`, `failure/recovery` -> `'agent:health'`, `tool-*` -> `'message:new'`, default -> `'message:new'`. The SSE client type union includes `'observation'` but the server never sends it. **Result**: `observationEventCount` is always 0. Real-time updates rely entirely on the 15-second polling interval. |
| T2 | **HIGH** | OV:98-113 | ObservationViewer.tsx | **Stats fetch bypasses api-client**: `fetchStats()` uses raw `fetch('/prism-api/api/observations/stats?hours=1')` instead of `api.observations.stats()`. Comment explains: "Stats endpoint returns flat JSON (no data wrapper)." But the route DOES use `ok()` wrapper (observations.ts L122: `return c.json(ok({ byAgent, byType, total, sinceMs }))`). The raw fetch reads `json.byType` and `json.total` from the top level, but the actual shape is `{ ok: true, data: { byAgent, byType, total, sinceMs }, timestamp }`. This means `json.byType` is `undefined` and `json.total` is `undefined`, so the `if (json.byType && typeof json.total === 'number')` guard fails. **Stats bar never renders.** |
| T3 | **MEDIUM** | OV:288, observations.ts:53 | ObservationViewer.tsx, observations.ts | **snake_case leak guard is defensive but papering over a real issue**: Line 288 has `(obs.agentId ?? (obs as unknown as Record<string, unknown>).agent_id ?? 'unknown')`. The route's `rowToEntry()` already maps `agent_id` -> `agentId`, so this guard should never trigger for HTTP-fetched data. But it suggests a past bug where raw SQLite rows leaked through. The route's `rowToEntry` is a standalone function (not the class method), duplicating the mapping logic from ObservationLog.rowToEntry(). |
| T4 | **MEDIUM** | observations.ts:80, observation-log.ts:145-151 | observations.ts, observation-log.ts | **Search route double-maps rows**: The search route calls `deps.observationLog.search(q, limit)` which already calls `this.rowToEntry()` internally, returning `ObservationEntry[]`. Then the route casts the result to `ObservationRow[]` and maps through its own `rowToEntry()` again. This double-mapping is harmless (camelCase in -> camelCase out) but creates unnecessary confusion and a maintenance trap. |
| T5 | **MEDIUM** | OV:85 | ObservationViewer.tsx | **Limit hardcoded to 200**: `fetchObservations` always requests `limit: 200`. No pagination controls exist. For a high-throughput system (agents logging every 20s), 200 rows covers only ~67 minutes of 3-observations-per-minute activity. Users cannot scroll back further or load more. |
| T6 | **LOW** | OV:41-46, agent-types.ts:97-110 | ObservationViewer.tsx, agent-types.ts | **OBS_TYPES array includes `subprocess-spawn`, `subprocess-exit`, `knowledge-extraction`, `soul-update`**: These types exist in the `ObservationType` union AND in the filter dropdown AND in the label/class maps. But `ObservationLog` has no convenience methods for them and no agent code calls `log()` with these types. They are forward-looking placeholders. The filter dropdown will show them but selecting them will always return 0 results. Not broken, but potentially confusing. |
| T7 | **LOW** | globals.css:260-270 | globals.css | **Missing CSS classes for newer observation types**: `obs-subprocess-spawn`, `obs-subprocess-exit`, `obs-knowledge-extraction`, `obs-soul-update` are referenced in `OBS_TYPE_CLASSES` (mapped to existing classes like `obs-agent-decision` and `obs-tool-result`), but the CSS only defines 9 classes through `obs-context-budget-trim`. The reuse mapping works but is semantically imprecise. |
| T8 | **LOW** | OV:167 | ObservationViewer.tsx | **Stats bar truncates to 6 types**: `.slice(0, 6)` on `Object.entries(stats.byType)` means less-frequent observation types are hidden. No "show all" option. (Currently moot since stats never render per T2.) |
| T9 | **LOW** | OV:137-141 | ObservationViewer.tsx | **Auto-scroll scrolls to TOP**: `listRef.current.scrollTop = 0`. Since observations are ordered newest-first (`ORDER BY timestamp DESC`), scrolling to top is correct for "follow newest." However, this fires on every `observations` state change, even when the user manually expands a row (which doesn't change observations array but could trigger re-renders). |
| T10 | **INFO** | OV:292 | ObservationViewer.tsx | **Fallback timestamp**: `new Date(obs.timestamp || Date.now())` — if timestamp is 0 or falsy, shows current time. ObservationLog.log() always sets `Date.now()`, so this is a safe guard. |
| T11 | **INFO** | observation-log.ts:24 | observation-log.ts | **Observation IDs use base36 timestamp + random suffix**: `obs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`. Collision probability is negligible for single-process use. |

### Critical Path Summary

1. **T1 (SSE broken)**: Real-time updates don't work. The view falls back to 15s polling.
2. **T2 (Stats broken)**: The stats bar never renders because the raw fetch reads the wrong response shape.
3. **T5 (No pagination)**: Only 200 most recent observations are accessible.

### Features Available But Not Used

1. **Full-text search** — `api.observations.search()` is wired end-to-end (api-client -> route -> FTS5) but ObservationViewer has no search input.
2. **`since` parameter** — The API supports `since` (timestamp) filtering for incremental fetches. Not used; every poll fetches the full 200.
3. **Per-agent stats** — `getStats()` returns `byAgent` with total/failures/decisions breakdown. The viewer only uses `byType` and `total`.

---

## PASS 2: INTERFACE DESIGN

### Visual Hierarchy Assessment

| Aspect | Rating | Notes |
|---|---|---|
| **Information density** | High (good) | Compact row design with timestamp/agent/type/summary in a single line. Expandable detail. Appropriate for an audit/debugging view. |
| **Header** | Good | Clear title + descriptive subtitle. Sets expectation ("anti-black-box"). |
| **Stats bar** | Dead (T2) | Would be good if it worked — compact pills showing last-hour activity counts. |
| **Filters** | Adequate | Two dropdowns (agent, type) + auto-scroll toggle. No search, no date range, no sort options. |
| **Observation rows** | Good | Left border color-coded by agent. Type badge with semantic coloring. Summary truncated with ellipsis, expands on click. |
| **Expanded detail** | Good | Shows reasoning (human-readable) separately from detail (JSON). Proper `pre` formatting with word-break. Max-height 300px with overflow. |
| **Empty state** | Minimal | Just "No observations found." — no icon, no guidance. |
| **Error state** | Adequate | Red banner with error message. No retry button. |
| **Loading state** | Minimal | Text-only "Loading observations..." — no skeleton, no spinner. |

### Interaction Design

| Interaction | Implementation | Assessment |
|---|---|---|
| **Filter by agent** | Dropdown -> re-fetch | Works. Triggers full re-fetch via `fetchObservations` dependency on `filterAgent`. |
| **Filter by type** | Dropdown -> re-fetch | Works. Same mechanism. |
| **Expand row** | Click anywhere on row | Good. Single-expand accordion (clicking another row collapses previous). |
| **Auto-scroll toggle** | Checkbox | Clear labeling. Positioned top-right with `marginLeft: auto`. |
| **Keyboard navigation** | None | No keyboard shortcuts, no tab navigation between rows, no focus management. |

### Design System Compliance

| Token/Pattern | Used Correctly? | Notes |
|---|---|---|
| `--text-primary/secondary/tertiary` | Yes | Proper hierarchy: summary is primary, timestamps are tertiary, reasoning is secondary. |
| `--bg-primary/elevated/tertiary` | Yes | Elevated background on expanded rows. Tertiary for JSON detail block. |
| `--accent-*` | Yes (via CSS classes) | Observation type colors defined in globals.css map to semantic accent variables. |
| `--agent-*` | Yes | Agent-specific colors for left border and agent name text. |
| `--radius-sm/md` | Yes | Consistent border radius on rows, badges, filters. |
| `--shadow-sm` | Yes | Subtle shadow on expanded rows only. |
| `--duration-fast` / `--ease-default` | Yes | Background transition on hover/expand. |
| `.mono-text` / `.ui-text` / `.ai-text` | Yes | Correct font family usage: mono for timestamps/IDs/badges, ui for labels, ai for reasoning text. |
| `.prism-panel` / `.prism-card` | Yes | Stats bar uses panel, filter bar uses card. |
| `maxWidth: '1400px'` | Matches pattern | Other dashboard views use similar max-width. |

### Density & Spacing

- Row gap is 0.25rem (4px) — very tight, appropriate for a log view
- Row padding is 0.625rem 1rem — comfortable click target
- Expanded detail has proper left indent (6.25rem) to align with summary text
- Stats pills have tight padding (0.5rem 0.75rem)
- Overall vertical spacing is well-calibrated for a data-dense view

### Missing Interaction States

1. **Hover state on rows** — No visual feedback on hover (background change would help scanability)
2. **Active/focus state** — No focus ring for keyboard navigation
3. **Filter clear buttons** — No way to quickly reset filters except re-selecting "All Agents" / "All Types"
4. **Bulk collapse** — No "collapse all" when a detail is expanded

### Accessibility

| Issue | Severity | Details |
|---|---|---|
| No ARIA roles | Medium | Observation list should be `role="log"` with `aria-live="polite"` for screen reader announcements. |
| No keyboard navigation | Medium | Rows are `<div>` with `onClick` but no `tabIndex`, `role="button"`, or `onKeyDown`. |
| No focus management | Low | Expanding a row doesn't announce the detail to screen readers. |
| Color-only type distinction | Low | Type badges use color CSS classes but also have text labels, so this is partially addressed. |
| Select elements lack labels | Low | Filter dropdowns have no `<label>` elements or `aria-label` attributes. |
| Auto-scroll checkbox lacks label association | Low | Label wraps the input (which works for click) but `htmlFor`/`id` would be more robust. |

---

## PASS 3: MODERNIZATION

### React Patterns

| Pattern | Current | Recommendation |
|---|---|---|
| **Component structure** | Single file, two components (ObservationViewer + ObservationRow) | Fine for current size. Extract ObservationRow to own file if it grows. |
| **State management** | useState for everything | Appropriate. No need for useReducer at this complexity level. |
| **Data fetching** | useEffect + setInterval + manual fetch | Replace with a custom hook (e.g., `useObservations`) that encapsulates fetch, poll, SSE, and filter state. Separates data concerns from presentation. |
| **Memoization** | useMemo for `observationEventCount` | Good. `ObservationRow` should be wrapped in `React.memo` — it receives stable props (observation object, expanded boolean, toggle callback). Currently re-renders all rows when any state changes. |
| **Ref cleanup** | mountedRef pattern | Correct pattern. Could be replaced with AbortController for fetch cancellation (more modern). |
| **Event handling** | Inline arrow functions in JSX | `onToggle={() => setExpandedId(...)}` creates new function per row per render. Minor perf concern with 200 rows. Use `useCallback` with ID parameter or event delegation. |

### TypeScript

| Issue | Severity | Details |
|---|---|---|
| `as unknown as Record<string, unknown>` cast | Low | Line 288 in ObservationRow — defensive guard. Should be unnecessary if API contract is correct. |
| `as AgentId \| ''` / `as ObservationType \| ''` | Info | Select onChange casts. Correct usage — the HTML value is a string that maps to union members. |
| `OBS_TYPE_CLASSES` and `OBS_TYPE_LABELS` duplicated keys | Info | Both use `ObservationType` as key. Could use a single config object: `{ class, label, color }`. |
| No explicit return type on ObservationViewer | Info | JSX.Element is inferred. Adding explicit return type is optional but aids documentation. |
| `formatJSON` is loosely typed | Info | `value: unknown` is correct for the JSON formatting use case. |

### Performance

| Concern | Severity | Details |
|---|---|---|
| **200 rows re-render on any state change** | Medium | ObservationRow is not memoized. Filter change, expand toggle, or poll refresh re-renders all 200 rows. Wrap in `React.memo`. |
| **15-second polling re-fetches entire list** | Medium | Even when no new observations exist, `fetchObservations` replaces the entire `observations` array, triggering re-render. Use `since` parameter to fetch only new rows and append. Or compare `observations[0].id` with response to skip if unchanged. |
| **Stats fetch creates new object every 15s** | Low | `setStats({ byType, total })` creates a new object reference even if values haven't changed. Low impact since stats bar doesn't render (T2). |
| **`sseEvents.filter()` runs on every render** | Low | The `useMemo` with `[sseEvents]` dependency re-runs whenever `sseEvents` changes (which happens for ALL SSE events, not just observations). Since the filter always returns 0 (T1), this is a no-op but still processes the array. |
| **formatJSON double-parses** | Negligible | `JSON.stringify(JSON.parse(value), null, 2)` — parses then re-stringifies for formatting. Only runs on expanded rows. |

### Code Organization

| Suggestion | Priority | Details |
|---|---|---|
| Extract `useObservations` hook | Medium | Move all fetch logic, polling, SSE integration, and filter state into a dedicated hook. The view becomes pure presentation. |
| Consolidate observation type config | Low | Merge `OBS_TYPE_CLASSES`, `OBS_TYPE_LABELS`, and `OBS_TYPES` into a single `OBSERVATION_TYPE_CONFIG` map. |
| Extract `ObservationRow` to own file | Low | Only if it grows. Currently 110 lines including JSX, which is manageable. |
| Move `formatJSON` to shared utils | Low | It's a generic utility. Other views (MessageLog, BlockInspector) might need it too. |

### CSS / Styling

| Observation | Notes |
|---|---|
| All styles are inline | Consistent with other dashboard views. No CSS modules or styled-components in the dashboard. Inline styles use design system CSS variables correctly. |
| No hover styles | Inline styles can't express `:hover`. Would need CSS class or `onMouseEnter`/`onMouseLeave` state. |
| `maxHeight: 'calc(100vh - 340px)'` | Magic number. Works but fragile if header/filter bar heights change. |
| Type badge uses `minWidth: '6rem'` | Ensures alignment across rows. Good for scanability. |

---

## Summary Scorecard

| Dimension | Score | Key Issue |
|---|---|---|
| **Data truth** | 6/10 | Core list fetch is real. SSE real-time is broken (T1). Stats are broken (T2). No search UI. No pagination. |
| **Interface design** | 7/10 | Good density and design system compliance. Missing search, pagination, hover states, keyboard nav. |
| **Accessibility** | 3/10 | No ARIA, no keyboard nav, no focus management. |
| **React/TypeScript** | 6/10 | Reasonable patterns but missing memoization, hook extraction, and modern fetch patterns. |
| **Performance** | 5/10 | 200-row full re-render on every poll. No incremental updates. No virtualization. |
| **Overall** | 5.5/10 | Solid foundation with two critical bugs (T1, T2) that make the real-time and stats features completely non-functional. |
