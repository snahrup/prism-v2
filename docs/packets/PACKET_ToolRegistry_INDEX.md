# PACKET INDEX: ToolRegistry Remediation

**Source Audit**: `docs/audits/AUDIT-ToolRegistry.md`
**Date**: 2026-03-25
**Total Packets**: 6
**Estimated Total Effort**: ~5-7 hours

---

## Sequencing Rationale

Packet 1 fixes the misleading health dots — the single most dishonest piece of the UI. Packet 2 adds category grouping, which is the biggest usability win for navigating 34 tools. Packet 3 exposes execution history that's already built but unused. Packet 4 extracts inline styles and adds interactive states. Packet 5 adds accessibility. Packet 6 wires SSE for live updates.

Packets 1-3 are independent and can ship in any order. Packet 4 depends on nothing. Packets 5-6 are independent polish.

---

## Packet 1: Fix Misleading Health Indicators (BUG-001)

**Priority**: P0
**Effort**: 45 min
**Files**: `src/dashboard/views/ToolRegistry.tsx`, `src/core/api/routes/tools.ts`, `src/shared/api-types.ts`

### Tasks

1. **Add `wired` field to `ToolInfo`** in `api-types.ts`. Boolean indicating whether the tool's execute function has been replaced from the stub. This is the ground truth — a tool is "healthy" only if it's actually wired to a real integration.
2. **Detect wired status in tools route** (`tools.ts`). After bootstrap, wired tools have had their `execute` replaced. Option A: Add a `wired` property to the `Tool` interface and set it in bootstrap when overwriting execute. Option B: Try-catch a no-arg call to `tool.healthCheck()` — but this is fragile. Option A is cleaner.
3. **Update ToolCard health dot logic**:
   - `wired && healthy` → green dot with `.healthy` class
   - `wired && !healthy` → red dot with `.unhealthy` class
   - `!wired` → grey dot with `.stopped` class + "(stub)" text badge
4. **Add health check methods to wired tools** (stretch — not required for this packet). Wire `healthCheck()` on jira, calendar, outlook, teams, notion tools to ping their respective API endpoints. GraphRAG tools already have a natural health check (corpus state endpoint). This turns the green dot from decorative to meaningful.

### Acceptance Criteria
- Desktop (3) and Workflow (4) tools show grey dots with "stub" indicator
- Wired tools show green dots (or red if health check added and failing)
- No tool shows green unless it can actually execute

---

## Packet 2: Category Grouping + Filter

**Priority**: P1
**Effort**: 1.5 hours
**Files**: `src/dashboard/views/ToolRegistry.tsx`

### Tasks

1. **Add category filter bar** below search. Horizontal pill/chip row showing all categories with counts: `jira (5)`, `calendar (3)`, `outlook (5)`, `teams (3)`, `notion (2)`, `graphrag (7)`, `subprocess (5)`, `desktop (3)`, `workflow (4)`. Derive from `tools.map(t => t.category)`. "All" pill selected by default.
2. **Add `selectedCategory` state**. When a category pill is selected, filter `filteredTools` by category in addition to search query.
3. **Group tools by category within enabled/disabled sections**. Add category subheadings within each section. Each subheading shows category name + tool count.
4. **Add category badge to ToolCard**. Small chip/tag below the tool name showing category (e.g., `jira`, `calendar`). Use the same `StatChip` component or a similar treatment.
5. **Update header subtitle** to include category breakdown: "34 registered tools across 9 categories."

### Acceptance Criteria
- Category filter pills render with correct counts
- Clicking a category filters the grid to only that category's tools
- Category combines with search (AND logic)
- "All" resets to full list
- Each tool card shows its category

---

## Packet 3: Execution History Panel

**Priority**: P2
**Effort**: 1.5 hours
**Files**: `src/dashboard/views/ToolRegistry.tsx`, `src/dashboard/lib/api-client.ts` (already has `api.tools.attachments()`)

### Tasks

1. **Add expandable detail section to ToolCard**. Click on a tool card (not the toggle button) to expand a detail panel showing:
   - Parameter definitions (from `tool.parameters` — needs API exposure, see subtask 4)
   - Recent attachment history (from `api.tools.attachments(undefined, 10)` filtered client-side, or add per-tool endpoint)
   - Which agents can use this tool (derive from `DEFAULT_AGENT_PERMISSIONS` — needs API exposure)
2. **Add global "Recent Activity" section** at the top of the view (collapsible). Calls `api.tools.attachments(undefined, 20)` to show the 20 most recent tool attachments across all agents. Each row: timestamp, agent name, tool name, reason.
3. **Add `agentAccess` field to ToolInfo** in the API. Array of agent IDs that have permission to use this tool. Computed server-side via `ToolRegistry.getForAgent()` check for each agent.
4. **Add `parameters` field to ToolInfo** in the API. The raw parameters object from the Tool definition. Render as a compact parameter table in the expanded card: name, type, required, description.

### Acceptance Criteria
- Clicking a tool card expands to show parameters and agent access
- Recent Activity section shows real attachment history with timestamps
- Agent access shows correct agent IDs per tool (matching DEFAULT_AGENT_PERMISSIONS)

---

## Packet 4: Style Extraction + Interactive States

**Priority**: P2
**Effort**: 1 hour
**Files**: `src/dashboard/views/ToolRegistry.tsx`, `src/shared/globals.css`

### Tasks

1. **Extract inline styles to CSS classes** in `globals.css`. Target classes:
   - `.tool-card` — the card container (padding, overflow, opacity treatment)
   - `.tool-card-bar` — the 2px color bar at top
   - `.tool-card-header` — flex row with name + toggle
   - `.tool-card-stats` — stats chip row
   - `.tool-toggle-btn` — toggle button base styles
   - `.tool-search` — search input
   - `.tool-section-heading` — "ENABLED" / "DISABLED" section headers
   - `.tool-grid` — the auto-fill grid container
2. **Add hover state** to `.tool-card`: subtle border highlight or background shift on hover. Use `border-color: var(--accent-primary)` or `background: var(--bg-secondary)`.
3. **Add focus-visible ring** to `.tool-toggle-btn`: `outline: 2px solid var(--accent-primary); outline-offset: 2px`.
4. **Add hover state** to `.tool-toggle-btn`: slight background fill matching the border color at 10% opacity.
5. **Replace `maxWidth: '1200px'`** with a CSS class using `var(--content-max-width)` or a new token.

### Acceptance Criteria
- Zero inline `style={{}}` objects remain in ToolRegistry.tsx (all migrated to CSS classes)
- Cards have visible hover feedback
- Toggle button has focus-visible ring for keyboard navigation
- Visual appearance is identical to current (no regressions)

---

## Packet 5: Accessibility

**Priority**: P2
**Effort**: 45 min
**Files**: `src/dashboard/views/ToolRegistry.tsx`

### Tasks

1. **Add `role="list"` to grid containers** and `role="listitem"` to each ToolCard wrapper.
2. **Add `aria-label` to ToolCard**: `"Tool: jira.search, enabled, healthy"` (dynamic based on state).
3. **Add `aria-label` to toggle button**: `"Disable jira.search"` or `"Enable jira.search"` based on current state.
4. **Add `aria-label` to health dot**: `"Health status: healthy"` or `"Health status: unhealthy"`.
5. **Add `<label>` to search input** (visually hidden): `"Search tools"`.
6. **Add `aria-live="polite"` to error banner** so screen readers announce errors.
7. **Add `aria-busy="true"` to grid container** while loading.

### Acceptance Criteria
- Screen reader can navigate tool list and understand each tool's name, state, and health
- Toggle button is announced with its action (enable/disable)
- Error messages are announced
- Loading state is announced

---

## Packet 6: SSE Live Updates

**Priority**: P3
**Effort**: 1 hour
**Files**: `src/dashboard/views/ToolRegistry.tsx`

### Tasks

1. **Subscribe to SSE event stream** on mount. Connect to `/prism-api/api/events` using `EventSource`. Listen for `tool:toggled` events (broadcast by the toggle route).
2. **On `tool:toggled` event**, update the local tools state to reflect the new enabled/disabled state. This keeps multiple dashboard tabs in sync.
3. **Optionally subscribe to `agent:health`** events and update tool health status if agent health changes affect tool availability.
4. **Add reconnection logic**. If the EventSource disconnects, retry with exponential backoff (1s, 2s, 4s, max 30s). Show a subtle "Disconnected" indicator in the header if the SSE connection is down.
5. **Clean up EventSource on unmount** to prevent memory leaks.

### Acceptance Criteria
- Opening two dashboard tabs and toggling a tool in one updates the other in real time
- SSE reconnects automatically after connection loss
- No EventSource leak on unmount (verify in DevTools)
