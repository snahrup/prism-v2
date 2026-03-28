# AUDIT: ToolRegistry.tsx (Dashboard)

**File**: `src/dashboard/views/ToolRegistry.tsx` (237 lines)
**Date**: 2026-03-25
**Auditor**: 3-Pass Full Audit (Truth + Design + Modernization)

---

## PASS 1: TRUTH AUDIT — Data Flow Classification

### Architecture Map

```
ToolRegistry.tsx (dashboard — standalone web UI at :3790)
  └─ api.tools.list()                   (dashboard/lib/api-client.ts L112)
       └─ fetch('/prism-api/api/tools')
            └─ toolRoutes GET /          (core/api/routes/tools.ts L37-69)
                 ├─ deps.toolRegistry.getAll()    → ToolRegistry.getAll() → Map<string, Tool>
                 ├─ deps.toolRegistry.healthCheckAll() → per-tool healthCheck() (30s cache)
                 └─ deps.db.core.prepare(...)      → SQL: tool_attachments GROUP BY tool_name
                      → useCount + lastUsed stats

  └─ api.tools.toggle(name)             (dashboard/lib/api-client.ts L113-117)
       └─ fetch POST /prism-api/api/tools/:name/toggle
            └─ toolRoutes POST /:name/toggle  (core/api/routes/tools.ts L73-117)
                 ├─ deps.toolRegistry.enable/disable(name)
                 ├─ deps.toolRegistry._persistState() → SQLite config table
                 └─ deps.bus.broadcast('system', 'session-event', { type: 'tool:toggled' })

Not used by this view but available in API:
  └─ api.tools.attachments(agentId?, limit?)
       └─ GET /tools/attachments → ToolManager.getAttachmentHistory()
```

### Data Flow Table

| Feature | Source | Flow | Classification | Notes |
|---------|--------|------|----------------|-------|
| Tool list | `api.tools.list()` | HTTP → ToolRegistry.getAll() → Map.values() | **REAL** | Returns all 34 registered builtin tools from 9 categories |
| Health status (dot) | `tool.healthy` | ToolRegistry.healthCheckAll() with 30s cache | **PARTIAL** | Health check runs, but **every builtin tool lacks a `healthCheck()` method** — they all default to `true`. The green dot always shows healthy regardless of actual state. See BUG-001. |
| Use count | `tool.useCount` | SQL `COUNT(*)` from `tool_attachments` table | **REAL** | Queries real attachment audit trail from ToolManager. But see BUG-002 — will show 0 until agents start attaching tools. |
| Last used | `tool.lastUsed` | SQL `MAX(attached_at)` from `tool_attachments` table | **REAL** | Same source as useCount. Real timestamps when data exists. |
| Permissions | `tool.permissions` | Tool.permissions array from tool definition | **REAL** | Shows permission strings like `jira:read`, `jira:write`. These are the raw permission tags, not per-agent resolution. |
| Enable/disable toggle | `api.tools.toggle()` | HTTP → ToolRegistry.enable/disable → SQLite config persist | **REAL** | Toggle is fully functional. Persists across restarts via `config` table. Broadcasts SSE event for other listeners. |
| Enabled/disabled grouping | Client-side filter on `tool.enabled` | Local array partition | **REAL** | Simple client-side split, no data issues. |
| Search/filter | Client-side text match | Local filter on name + description | **REAL** | Works correctly. Null-safe with `??` guards. |
| Category | `tool.category` | From tool definition | **REAL** but **NOT DISPLAYED** | Category is in the `ToolInfo` type and returned by the API, but **the view never renders it**. See MISSING-001. |

### Builtin Tool Inventory (All 34 Registered)

All tools are defined as stubs (execute throws "Not implemented") then wired to real integration clients in `bootstrap.ts`. After bootstrap, the tools that have been wired to real clients:

| Category | Tools | Wired in bootstrap? | Integration |
|----------|-------|---------------------|-------------|
| **jira** (5) | search, getIssue, createIssue, addComment, transition | **YES** | JiraClient (Jira Cloud REST v3) |
| **calendar** (3) | getEvents, createEvent, findMeetingTimes | **YES** | MSGraphClient |
| **outlook** (5) | listEmails, getMessage, sendEmail, reply, createDraft | **YES** | MSGraphClient |
| **teams** (3) | getChats, getMessages, sendMessage | **YES** | MSGraphClient |
| **notion** (2) | pullFeed, updateFeed | **YES** | NotionClient |
| **graphrag** (7) | query, entities, relationships, communities, state, ingest, reindex | **YES** | GraphRAGClient |
| **subprocess** (5) | spawn, sendMessage, list, getOutput, kill | **YES** | SubprocessManager |
| **desktop** (3) | openUrl, clipboard, notify | **NO — STUBS** | No integration client |
| **workflow** (4) | list, create, trigger, delete | **NO — STUBS** | No integration client |

The view shows all 34 tools identically — there is no visual distinction between wired tools and stubs. See MISSING-002.

### Per-Agent Permission Matrix

The `DEFAULT_AGENT_PERMISSIONS` in `types.ts` controls which agents can use which tools:

| Agent | Permissions | Tool Count |
|-------|-------------|------------|
| chat | jira:rw, email:rw, calendar:rw, teams:rw, notion:rw, desktop:all, workflow:all, memory:all, nexus:all, subprocess:all, graphrag:rw | All 34 |
| listener | memory:rw, graphrag:read | 0 (no tool categories match) |
| memory | jira:read, email:read, calendar:read, memory:all, notion:read, nexus:all, graphrag:read | ~14 (read-only subset) |
| summary | memory:read | 0 |
| task | jira:rw, memory:read, calendar:read | ~8 |
| vision | desktop:screenshot, memory:write | 0 (desktop:screenshot not in any tool's permissions — tools use desktop:all) |

The view shows `tool.permissions` (the permission tags on the tool) but **does not show which agents can access each tool**. See MISSING-003.

### Critical Bugs

| ID | Severity | Location | Description |
|----|----------|----------|-------------|
| **BUG-001** | **Medium** | `tools.ts` L100, all builtin tools | Health dot is **permanently green** for all 34 tools. No builtin tool defines a `healthCheck()` method, so `healthCheckAll()` returns `true` for every tool. The 30s cache in `tools.ts` is caching a map of all-trues. Health indicator is **misleading** — it implies monitoring is happening when it isn't. |
| **BUG-002** | **Low** | `tools.ts` L43-47 | `useCount` query against `tool_attachments` only reflects ToolManager.attach() calls, not direct tool executions. If an agent calls a tool without going through ToolManager.attach() first, the count won't reflect it. This may be by design (attachment ≠ execution), but the UI label says "Uses" which implies execution count. |

### Missing Features

| ID | Priority | Description |
|----|----------|-------------|
| **MISSING-001** | **P1** | **Category not displayed**. The API returns `tool.category` (e.g., "jira", "calendar", "desktop") but the view ignores it. There's no category filter, no grouping by category, and no category badge on the card. With 34 tools, category is essential for navigation. |
| **MISSING-002** | **P2** | **No stub/wired distinction**. 7 tools (desktop + workflow) are permanently stubbed — calling them throws. The view shows them identically to wired tools with a green health dot, implying they work. Should either hide stubs, grey them out, or badge them as "Not Implemented". |
| **MISSING-003** | **P2** | **No per-agent view**. The permissions array shows raw tags like `jira:write` but doesn't show which agents can access the tool. The `getForAgent()` method exists in ToolRegistry — the API could expose this. |
| **MISSING-004** | **P2** | **No execution history**. The `GET /tools/attachments` endpoint exists and returns full attachment history with agent IDs, timestamps, and reasons. The api-client has `api.tools.attachments()`. The view doesn't use either. Could show a per-tool or global execution timeline. |
| **MISSING-005** | **P3** | **No SSE live updates**. The toggle broadcasts `tool:toggled` via SSE, but the view doesn't subscribe to events. If another dashboard tab toggles a tool, this view won't update. |
| **MISSING-006** | **P3** | **No tool parameter inspection**. Each tool has a `parameters` object with types, descriptions, and required flags. This metadata is not exposed in the API or rendered in the UI. Would be useful for developers/debugging. |

### Response Shape Analysis

The `ok()` helper produces `{ ok: true, data: { tools: [...] }, timestamp }`. The route also spreads `tools` at the top level for test compatibility (comment says TC032/TC033). The api-client unwraps `envelope.data`, so `api.tools.list()` returns `{ tools: ToolInfo[] }`. The view reads `data.tools` — **correct, no shape mismatch**.

For toggle: `ok({ name, enabled })` → unwrapped to `{ name, enabled }` → view reads `result.enabled` — **correct**.

---

## PASS 2: INTERFACE DESIGN AUDIT

### Visual Hierarchy

| Aspect | Assessment | Details |
|--------|------------|---------|
| Header | **Good** | Clean title + subtitle with counts. Summary stats (N registered, N enabled, N disabled) are immediately useful. |
| Search | **Good** | Full-width search in a card. Filters both name and description. |
| Section headers | **Good** | "ENABLED (N)" / "DISABLED (N)" uppercase labels with color coding (green/grey). Clear separation. |
| Card grid | **Good** | Auto-fill responsive grid at 340px min. Cards have color-coded top bar (green=enabled, grey=disabled). |
| Tool name | **Good** | Monospace, bold, with health dot inline. Scannable. |
| Description | **Good** | Secondary text below name. Null-safe with fallback. |
| Stats row | **Fair** | StatChips are subtle and compact. Could be more prominent. |
| Toggle button | **Good** | Clear enable/disable with color-coded border (red to disable, green to enable). Wait cursor during operation. |

### Information Density

| Area | Issue | Lines |
|------|-------|-------|
| **34 tools in flat list** | With no category grouping, the user must scroll through all tools. At 340px card width, roughly 3 columns × 12 rows. The search helps but category filters would be more efficient. | L122, L141 |
| **Permissions chip** | Raw permission strings like `jira:write, jira:read` are developer-facing, not user-facing. Could be humanized or replaced with agent names. | L216-218 |
| **No tool count per category** | Header shows total counts but no breakdown by category. | L72-73 |

### Interaction States

| State | Handled? | Details |
|-------|----------|---------|
| Loading | **Yes** | "Loading tools..." text shown. No skeleton/shimmer. |
| Error | **Yes** | Red error banner with message text. Dismissible? No — persists until next successful fetch. |
| Empty state | **Yes** | "No tools found." when filtered list is empty. |
| Toggle in-flight | **Yes** | Button shows "..." with wait cursor. Only one toggle at a time (toggling state tracks single name). |
| Toggle error | **Yes** | Sets error state. But does NOT revert the optimistic update — the view does `prev.map(...)` to update the tool state on success only, which is correct. Error path preserves original state. |
| Search no results | **Yes** | Falls through to empty state. |
| Keyboard navigation | **No** | No focus management, no keyboard shortcut for search. |
| Hover/focus states | **No** | Cards have no hover treatment. Toggle button has no focus ring. |

### Design System Compliance

| Token/Class | Usage | Correct? |
|-------------|-------|----------|
| `prism-card` | Search container + tool cards | **Yes** — maps to `.prism-card` in globals.css |
| `ui-text` | Headers, descriptions, labels | **Yes** |
| `mono-text` | Tool name, search input, stat chips | **Yes** |
| `agent-dot` | Health indicator | **Yes** — uses `.agent-dot.healthy` / `.agent-dot.unhealthy` |
| `--text-primary/secondary/tertiary` | Correct hierarchy | **Yes** |
| `--accent-success` | Enabled section header, enable button | **Yes** |
| `--accent-error` | Error banner, disable button | **Yes** |
| `--bg-primary` | Search input background | **Yes** |
| `--bg-tertiary` | StatChip background | **Yes** |
| `--border-default` | Search input border | **Yes** |
| `--radius-sm`, `--radius-md` | Correct usage | **Yes** |
| `--text-inverse` | Error banner text | **Yes** |

Design system compliance is **excellent**. Every color, spacing token, and class is used correctly.

### Accessibility

| Issue | Severity | Details |
|-------|----------|---------|
| **No ARIA roles** | Medium | Tool cards have no `role="listitem"`, no `aria-label`. Screen readers see flat divs. |
| **No focus ring on toggle** | Medium | Toggle button has no `:focus-visible` outline. Keyboard users can't see focus position. |
| **Color-only health indication** | Medium | Health dot uses only color (green/red). No text label, no icon, no aria-label. |
| **No skip-to-content** | Low | Standard dashboard issue, not specific to this view. |
| **Search has no label** | Low | Placeholder text "Search tools..." but no associated `<label>` or `aria-label`. |

---

## PASS 3: MODERNIZATION AUDIT

### React Patterns

| Pattern | Current | Recommended | Priority |
|---------|---------|-------------|----------|
| Data fetching | `useState` + `useEffect` + `useCallback` + `mountedRef` | Custom hook `useToolList()` or `useSWR`/`react-query`. The mounted-ref pattern is correct but boilerplate-heavy. | P2 |
| Component structure | `ToolRegistry` (238 lines) with `ToolCard` and `StatChip` inline | Already well-structured. ToolCard could move to its own file at scale, but current size is fine. | P3 |
| State management | Local `useState` for tools, loading, error, toggling, search | Appropriate for this view's complexity. No need for context/store. | None |
| Error handling | Single error string, no retry | Could add a retry button on the error banner. | P3 |

### TypeScript

| Issue | Location | Details |
|-------|----------|---------|
| **Type-safe throughout** | All | `ToolInfo` imported from `@shared/api-types`. Props are typed inline. No `any` casts. |
| **No type issues found** | — | This is one of the cleanest typed views in the dashboard. |

### Performance

| Issue | Severity | Details |
|-------|----------|---------|
| **No polling / SSE subscription** | Low | Data is fetched once on mount. No auto-refresh. If the dashboard stays open for hours, the data goes stale. The SSE infrastructure exists (`GET /events`) but isn't used. |
| **Filter recalculates every render** | None | `filteredTools`, `enabledTools`, `disabledTools` recalculate on every render. With 34 tools this is negligible. `useMemo` would be premature optimization. |
| **healthCheckAll() on every page load** | Low | The 30s server-side cache mitigates this. But the health checks are meaningless anyway (BUG-001). |

### CSS / Styling

| Issue | Priority | Details |
|-------|----------|---------|
| **All inline styles** | **P2** | Every element uses `style={{...}}` objects. This is consistent with other dashboard views but makes the code verbose and prevents pseudo-class styling (`:hover`, `:focus-visible`). |
| **No hover/focus states** | P2 | Cards and buttons lack interactive feedback because inline styles can't express `:hover`. |
| **`maxWidth: '1200px'`** | P3 | Hardcoded pixel max-width on the container. Should use a design token or CSS class. |
| **Card opacity for disabled** | Good | `opacity: 0.7` on disabled cards is a nice touch. |

### Code Organization

| Aspect | Assessment |
|--------|------------|
| File size | **Good** — 237 lines is well within manageable range |
| Component count | **Good** — 3 components (ToolRegistry, ToolCard, StatChip), well factored |
| Import hygiene | **Good** — only 3 imports, all used |
| Naming | **Good** — clear, consistent naming throughout |
| Comments | **Minimal** — one comment on search guard. Appropriate for straightforward code. |

---

## SUMMARY SCORECARD

| Dimension | Score | Key Issue |
|-----------|-------|-----------|
| **Data Truth** | 7/10 | Health dots are misleading (always green). Category data unused. No execution history. |
| **Interface Design** | 7/10 | Clean, compliant with design system. Lacks category navigation and hover states. |
| **Modernization** | 8/10 | Clean TypeScript, appropriate patterns. Inline styles limit interactivity. |
| **Accessibility** | 4/10 | No ARIA roles, no focus management, color-only indicators. |
| **Overall** | 7/10 | Solid foundation, minimal code, correct data flow. Needs category grouping and health check honesty. |
