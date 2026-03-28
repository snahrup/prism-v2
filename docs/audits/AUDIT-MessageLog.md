# AUDIT: MessageLog.tsx (Dashboard)

**File**: `src/dashboard/views/MessageLog.tsx` (393 lines)
**Date**: 2026-03-25
**Auditor**: 3-Pass Full Audit (Truth + Design + Modernization)

---

## PASS 1: TRUTH AUDIT -- Data Flow Classification

### Architecture Map

```
MessageLog.tsx (dashboard -- standalone web UI at :3790)
  |-- api.messages.list({ agentId?, type?, limit, offset })
  |     (dashboard/lib/api-client.ts L49-58)
  |     |-- fetch('/prism-api/api/messages?...')
  |           |-- messageRoutes GET /
  |                 (core/api/routes/messages.ts L70-149)
  |                 |-- deps.db.core 'SELECT * FROM messages ...'
  |                 |     ORDER BY created_at DESC, LIMIT/OFFSET
  |                 |     rowToBusMessage() -> BusMessage[]
  |                 |-- deps.db.core 'SELECT * FROM cross_messages ...'
  |                 |     ORDER BY created_at DESC, LIMIT/OFFSET
  |                 |     rowToCrossMessage() -> CrossSessionMessage[]
  |                 |-- Merge both lists, sort by time DESC, slice(0, limit)
  |                 |-- Return { messages: [...mixed], total: busTotal + crossTotal }
  |
  |-- normalizeMessageResponse(raw)
  |     (MessageLog.tsx L46-86)
  |     Coerces mixed BusMessage / CrossSessionMessage items
  |     into BusMessage shape for unified rendering
  |
  |-- SSE auto-refresh trigger
        (dashboard/App.tsx L159)
        App filters sseEvents by type 'message:new' -> passed as prop
        MessageLog.tsx L141-146: on new SSE events, re-fetches via HTTP

SSE event source for 'message:new':
  core/api/routes/events.ts L88-113
  |-- bus.on('message') -> writer.write('message:new', { msgId, fromAgent, toAgent, type, priority })
  |-- observationLog 'tool-invoked'/'tool-result' -> writer.write('message:new', { source: 'tool-activity' })
  |-- observationLog default types -> writer.write('message:new', { source: 'observation' })

Data persistence (write side):
  AgentBus._persist(msg) -> INSERT INTO messages (agent-bus.ts L249-268)
  POST /messages -> INSERT INTO cross_messages (messages.ts L152-194)
```

### Data Flow Table

| Feature | Source | Flow | Classification | Notes |
|---------|--------|------|----------------|-------|
| Bus messages list | `deps.db.core SELECT * FROM messages` | HTTP -> SQLite query -> rowToBusMessage() | **REAL** | Direct query against the `messages` table populated by AgentBus._persist(). Real agent-to-agent messages. |
| Cross-session messages | `deps.db.core SELECT * FROM cross_messages` | HTTP -> SQLite query -> rowToCrossMessage() | **REAL** | Written by POST /messages (Nexus replacement). Real cross-session communication. |
| Agent filter (`agentId`) | Query param -> SQL `(from_agent = ? OR to_agent = ?)` on bus msgs only | **REAL** | Filters bus messages by agent involvement (either sender or receiver). Does NOT filter cross-session messages -- those always included. See BUG-001. |
| Type filter (`type`) | Query param -> SQL `type = ?` on BOTH bus and cross msgs | **REAL** | Filters both message sources by type. But type enums differ between bus (10 types) and cross-session (5 types) -- overlap is partial. See BUG-002. |
| Pagination (limit/offset) | Query params -> SQL LIMIT/OFFSET on EACH source independently | **PARTIAL** | Both bus and cross queries apply the same LIMIT/OFFSET independently, then merge and re-slice. See BUG-003 for the broken pagination math. |
| Total count | `busTotal + crossTotal` from COUNT(*) queries | **PARTIAL** | Total is the sum of both tables, but the actual returned messages are merged and sliced to `limit`. Pagination using this total is broken for merged results. See BUG-003. |
| SSE auto-refresh | `sseEvents` prop from App.tsx | App subscribes to SSE `message:new` events, passes filtered array | **REAL** | When new SSE events arrive, MessageLog re-fetches via HTTP. The SSE data itself is not displayed -- it's only a refresh trigger. |
| Polling refresh | `setInterval` every 15s | Skips when `document.hidden` | **REAL** | Fallback refresh in case SSE is disconnected. Correct visibility check. |
| Priority display | `msg.priority` -> `PRIORITY_LABELS` map | **REAL** for bus messages, **HARDCODED** for cross-session | Cross-session messages get `priority: 2` (NORMAL) hardcoded in normalizeMessageResponse(). Bus messages have real priorities from AgentBus._buildMessage(). |
| Status display | `msg.status` | **REAL** for bus messages, **SYNTHETIC** for cross-session | Cross-session messages map `read: true -> 'processed'`, `read: false -> 'delivered'`. Bus messages have real status from SQLite. |
| From/To agents | `msg.fromAgent` / `msg.toAgent` | **REAL** for bus, **ADAPTED** for cross-session | Cross-session messages use `fromSessionName ?? fromSessionId ?? 'external'` as fromAgent, and `toSessionId ?? null` as toAgent. This is semantically different -- session names are not agent IDs. |
| Timestamp display | `msg.createdAt` | **REAL** | Both sources persist `created_at` as epoch ms. Displayed via `toLocaleTimeString()`. |
| Payload display | `msg.payload` -> `formatPayload()` | **REAL** for bus, **ADAPTED** for cross-session | Bus payloads are JSON.parse'd from SQLite. Cross-session messages map `content` string to `payload`. |
| Message count in header | `{total} total messages` | **PARTIAL** | Shows the raw sum of both COUNT(*) queries. Not the count of what's actually displayed. When filtered, the total still includes unfiltered cross-session messages (when agentId filter is set). See BUG-001. |

### Critical Bugs

| ID | Severity | Location | Description |
|----|----------|----------|-------------|
| **BUG-001** | **High** | `messages.ts` L83-106 vs L109-128 | **Agent filter does not apply to cross-session messages**. When `agentId` is set, bus messages are filtered by `from_agent = ? OR to_agent = ?`, but cross-session messages have no corresponding filter -- they are ALWAYS returned unfiltered (except by type/since). This means filtering by "chat" agent still shows all cross-session messages. The total count is also wrong: `busTotal` is filtered but `crossTotal` is not. |
| **BUG-002** | **Medium** | `messages.ts` L90 + L113, MessageLog.tsx L38 | **Type enum mismatch between bus and cross-session**. Bus `MessageType` has 10 values (report, request, response, alert, directive-result, session-event, digest-trigger, meeting-prep-trigger, directive-trigger, proactive-notify). Cross-session `type` has 5 values (info, alert, discovery, request, response). Only 'alert', 'request', 'response' overlap. The filter dropdown shows bus types only. Filtering by 'report' correctly excludes cross-session messages, but filtering by 'alert' conflates bus alerts (from agents) with cross-session alerts (from other Claude Code sessions) -- these are semantically different. |
| **BUG-003** | **High** | `messages.ts` L80-143 | **Pagination is broken for merged results**. Both bus and cross-session queries apply the same `LIMIT` and `OFFSET` independently. On page 2 (offset=50), both queries skip 50 rows each, so 100 rows are skipped total. But the `total` count is `busTotal + crossTotal` (full counts). The page count displayed in the UI (`Math.ceil(total / LIMIT)`) assumes a single unified sequence, but the actual data delivery is two parallel offset streams merged. Result: pages beyond page 1 may show gaps, duplicates, or unexpected ordering. Example: if there are 60 bus msgs and 10 cross msgs, total=70, pages=2. Page 2 should show msgs 51-70. But the bus query skips 50 (returns 10), and the cross query skips 50 (returns 0). So page 2 shows only 10 messages instead of the expected 20. |
| **BUG-004** | **Low** | `messages.ts` L134-141 | **Merge sort uses fragile property detection**. The merge sort checks `'createdAt' in a` to distinguish BusMessage from CrossSessionMessage. This works but is brittle -- if any property is renamed or if a cross-session message happens to have a `createdAt` field, the sort breaks. The `(a as any)` casts bypass TypeScript safety. |
| **BUG-005** | **Low** | MessageLog.tsx L289 | **Time fallback to `new Date()`**. If `msg.createdAt` is falsy (e.g., 0, undefined), the row displays the current time instead of indicating missing data. This is misleading -- a message with no timestamp appears to have just arrived. |

### Missing Features

| ID | Priority | Description |
|----|----------|-------------|
| **MISSING-001** | **P1** | **No source indicator**. Bus messages and cross-session messages are displayed identically. Users cannot tell whether a message is agent-to-agent communication or a cross-session message from another Claude Code session. The `normalizeMessageResponse` coercion erases this distinction. |
| **MISSING-002** | **P1** | **No payload preview in collapsed row**. The message row shows timestamp, priority, from/to, type, and status -- but no hint of what the message contains. Users must expand every row to see the payload. A truncated one-line preview would dramatically improve scanability. |
| **MISSING-003** | **P2** | **No priority filter**. Agent/Type filters exist but there is no priority filter dropdown. For a busy system, filtering to CRITICAL/HIGH priority only would be essential for debugging. |
| **MISSING-004** | **P2** | **No text search**. With potentially thousands of messages, there is no way to search payload content. The bus SQLite table does not have FTS5 (unlike session-store and persistent-store), but a LIKE query on the payload column would be a starting point. |
| **MISSING-005** | **P2** | **No date/time range filter**. The `since` parameter exists in the API and api-client but is never exposed in the UI. Users can only browse sequentially via pagination. |
| **MISSING-006** | **P2** | **No auto-scroll / live tail mode**. For a message log, the most natural interaction is tailing new messages in real-time. The current design fetches a page and only refreshes on SSE or 15s poll. A "live tail" toggle that auto-scrolls to new messages would match the mental model of a log viewer. |
| **MISSING-007** | **P3** | **No message count badges per agent/type**. The filter dropdowns show raw names ("chat", "listener") without counts. Adding `(42)` next to each option would help users understand message distribution. |
| **MISSING-008** | **P3** | **No export/copy**. No way to copy a message payload, export filtered results, or share a message link. |

### Response Shape Analysis

The route returns `ok({ messages: [...mixed], total })`. The `ok()` helper wraps this as `{ ok: true, data: { messages, total }, timestamp }`. The api-client unwraps `envelope.data`, so `api.messages.list()` returns `{ messages, total }` directly. But the `messages` array contains a mix of `BusMessage` objects and `CrossSessionMessage`-with-`fromSession` objects. The `normalizeMessageResponse()` function in MessageLog.tsx handles this correctly by checking for `msgId` to distinguish the two shapes and coercing cross-session messages into BusMessage form. The coercion is defensive and handles missing fields gracefully.

However, the api-client declares the return type as `MessageListResponse` which is `{ messages: BusMessage[]; total: number }`. The actual response contains mixed types that don't conform to this interface. TypeScript is satisfied because the api-client's `request<T>` function casts the response, but the runtime types don't match the declared types. The `normalizeMessageResponse()` function works around this at runtime.

---

## PASS 2: INTERFACE DESIGN AUDIT

### Visual Hierarchy

| Aspect | Assessment | Details |
|--------|------------|---------|
| Header | **Good** | Clean title + subtitle with total count. Subtitle describes the view's purpose. |
| Filter bar | **Good** | Two dropdowns + pagination in a single `prism-card`. Compact, clear. |
| Pagination | **Good** | Prev/Next with page counter. Disabled states are visually distinct (grey bg + not-allowed cursor). |
| Message rows | **Fair** | Dense tabular layout with 5 columns: time, priority, from->to, type badge, status. Scannable but monotonous -- all rows look identical. See DESIGN-001. |
| Expanded payload | **Good** | Clean expansion with monospace pre block. ID/requestId/processedAt metadata shown below. Left padding (5.5rem) aligns with the row content. |
| Error state | **Good** | Red banner with white text. Highly visible. |
| Loading state | **Minimal** | Plain text "Loading messages..." No skeleton, no spinner. |
| Empty state | **Minimal** | Plain text "No messages found." No illustration, no guidance. |

### Information Density

| Area | Issue |
|------|-------|
| **No payload preview** | Each row is ~32px tall with only metadata. The most important information (what the message says) requires expanding. In a log viewer, this forces excessive clicking. |
| **Priority column wastes space** | The NORMAL priority label appears on ~90% of rows (most bus messages are priority 2). This column has very low information entropy -- it's mostly the same value repeated. |
| **Status column is low-value** | Bus messages are typically 'pending' or 'processed'. Cross-session messages are 'delivered' or 'processed'. This column rarely provides actionable information for debugging. |
| **From->To column is excellent** | Color-coded agent names with arrow is the best column. Immediately shows communication patterns. |
| **Type badge is excellent** | Color-coded pill with type name. Good scanability. |

### DESIGN-001: Row Monotony

Every message row looks identical structurally. In a real system with hundreds of messages, the log becomes a wall of same-height, same-color rows. Visual breaks are needed:

- **CRITICAL/HIGH priority rows should visually stand out** -- left border accent, background tint, or bolder text.
- **Different message types should have stronger visual differentiation** -- alerts could have a red left border, reports could have a green one.
- **Time grouping** -- insert time separators ("10 minutes ago", "1 hour ago") between message groups.

### Interaction States

| State | Handled? | Details |
|-------|----------|---------|
| Loading | **Yes** | Text-only. No skeleton/shimmer. |
| Error | **Yes** | Red banner. Not dismissible. Clears on next successful fetch. |
| Empty | **Yes** | Text-only. No guidance on why empty. |
| Row hover | **No** | No visual feedback on hover. Cursor is `pointer` but no background change, no shadow lift. |
| Row expanded | **Yes** | Background changes to `var(--bg-elevated)`, shadow added. Good visual distinction. |
| Row click target | **Partial** | Entire row is clickable (good), but the click target includes the expanded payload area (clicking the payload re-collapses -- potentially annoying when trying to select text in the pre block). |
| Pagination disabled | **Yes** | Grey background, not-allowed cursor, HTML `disabled` attribute. Correct. |
| Filter change | **Yes** | Resets page to 0 on filter change. Correct behavior. |
| Multiple expanded | **No** | Only one row can be expanded at a time. Expanding a new row collapses the previous. This is fine for a log viewer but could be annoying when comparing two messages. |
| Keyboard navigation | **No** | No keyboard shortcuts. No arrow key navigation between rows. No Enter to expand. |

### Design System Compliance

| Token/Class | Usage | Correct? |
|-------------|-------|----------|
| `prism-card` | Filter bar container | **Yes** |
| `ui-text` | Header, loading, empty, error | **Yes** |
| `mono-text` | Timestamps, priority labels, agent names, type badges, payload, pagination, metadata | **Yes** |
| `--text-primary` | Header title | **Yes** |
| `--text-secondary` | Header subtitle, payload text, from-agent fallback color | **Yes** |
| `--text-tertiary` | Timestamps, arrows, broadcast label, status, metadata, loading/empty text, pagination text | **Yes** |
| `--text-inverse` | Error banner text | **Yes** |
| `--bg-primary` | Select inputs background | **Yes** |
| `--bg-elevated` | Expanded row background | **Yes** |
| `--bg-tertiary` | Type badge background, payload pre block background, disabled pagination | **Yes** |
| `--accent-error` | Error banner background, CRITICAL priority color | **Yes** |
| `--accent-warning` | HIGH priority color | **Yes** |
| `--accent-success` | Report type color | **Yes** |
| `--accent-primary` | Request type color | **Yes** |
| `--accent-info` | Response type color, external agent color | **Yes** |
| `--accent-secondary` | Directive-result type color | **Yes** |
| `--border-default` | Select inputs border, pagination buttons border | **Yes** |
| `--radius-sm` | Row border-radius, type badge, pagination buttons, payload pre | **Yes** |
| `--radius-md` | Select inputs, error banner | **Yes** |
| `--shadow-sm` | Expanded row shadow | **Yes** |
| `--duration-fast` | Row background transition | **Yes** |
| `--ease-default` | Row background transition | **Yes** |
| Agent CSS vars (`--agent-chat`, etc.) | Agent color coding | **Yes** -- assumes globals.css defines these |

Design system compliance is **excellent**. All tokens and classes used correctly. The `AGENT_COLORS` map correctly references CSS custom properties for agent identity colors.

### Accessibility

| Issue | Severity | Details |
|-------|----------|---------|
| **No ARIA roles on message list** | Medium | The message list is a plain `div`. Should be `role="list"` with `role="listitem"` on each row, or `role="log"` for a log viewer with `aria-live="polite"`. |
| **No ARIA on expandable rows** | Medium | Rows are clickable divs with no `role="button"`, no `aria-expanded`, no `tabindex`. Screen readers cannot discover or interact with these. |
| **Select inputs have no labels** | Medium | Filter dropdowns use `<select>` with first-option-as-label pattern ("All Agents", "All Types"). Should have associated `<label>` elements or `aria-label` attributes. |
| **Color-only priority indication** | Medium | Priority uses color alone (red, amber, grey) to convey severity. The text label helps, but the color is the primary visual signal. |
| **No keyboard interaction** | Medium | Rows are not focusable. No `tabindex`, no `onKeyDown` handlers. Keyboard-only users cannot expand messages. |
| **Pagination buttons lack aria-label** | Low | "Prev" and "Next" are clear enough, but `aria-label="Previous page"` / `"Next page"` would be more explicit. |
| **Error banner not announced** | Low | No `role="alert"` or `aria-live` on the error banner. Screen readers won't announce errors. |

---

## PASS 3: MODERNIZATION AUDIT

### React Patterns

| Pattern | Current | Recommended | Priority |
|---------|---------|-------------|----------|
| Data fetching | `useState` + `useEffect` + `useCallback` + `mountedRef` | Custom hook `useMessageList(filters)` extracting the fetch + polling + SSE trigger logic. The mountedRef pattern is correct but boilerplate. | P2 |
| Component structure | `MessageLog` (270 lines) + `MessageRow` (110 lines) + `formatPayload` (5 lines) = 393 lines in one file | Well-factored. `MessageRow` is correctly extracted as a separate function component. Could move to its own file at scale but current size is manageable. | P3 |
| State management | 8 useState hooks (messages, total, loading, error, filterAgent, filterType, expandedId, page) | Appropriate for this view's complexity. Could consolidate loading/error into a reducer, but not necessary. | None |
| SSE event handling | Ref-based comparison (`sseCountRef`) to debounce SSE-triggered refreshes | Clever and correct. The ref comparison prevents unnecessary re-fetches when the same sseEvents array is passed. | None |
| Normalization | `normalizeMessageResponse()` inline in the component file | Should live in `dashboard/lib/normalize.ts` or similar. It contains domain logic (cross-session message adaptation) that could be unit tested independently. | P3 |

### TypeScript

| Issue | Location | Details |
|-------|----------|---------|
| **Inline prop types** | L88-90, L276-282 | `Props` interface is clean. `MessageRow` props are typed inline -- acceptable for a non-exported component. |
| **`any` casts in normalizeMessageResponse** | L65, L72-82 | `items.map((item: any, idx)` is necessary because the response is a mixed type array. The runtime checks (`'msgId' in item`) provide safety. Acceptable trade-off. |
| **BusMessage type assertion on fromAgent** | L73, L74 | `(item?.fromSessionName ?? ... ?? 'external') as BusMessage['fromAgent']` -- technically invalid since session names are not in the `AgentId | 'system' | 'external'` union. TypeScript allows it via the assertion but the type is wrong at runtime. |
| **`SSEEvent` import from sse-client** | L3 | SSEEvent is imported from `../lib/sse-client` but a different `SSEEvent` also exists in `@shared/api-types`. These have slightly different shapes (sse-client's has optional `timestamp`, api-types' has required `timestamp`). No actual bug since the view only checks `sseEvents.length`, but the dual definition is confusing. |

### Performance

| Issue | Severity | Details |
|-------|----------|---------|
| **15s polling interval** | Low | Polling runs every 15s even when SSE is connected and delivering events. The SSE trigger already causes a re-fetch on new messages. The polling is a fallback but wastes bandwidth when SSE is healthy. Could disable polling when SSE is connected. |
| **Full re-fetch on every SSE event** | Medium | Every `message:new` SSE event triggers a complete HTTP re-fetch of the paginated message list. In a busy system (6 agents posting reports, tool invocations, etc.), this could mean dozens of re-fetches per minute. The SSE event already contains message metadata (msgId, fromAgent, etc.) -- could optimistically prepend to the list instead of re-fetching. |
| **No virtualization** | Low | Renders up to 50 message rows in a flat list. At 50 items this is fine. If LIMIT increased, would need virtualization (react-window). |
| **`normalizeMessageResponse` runs on every fetch** | None | Iterates the message array once. Negligible cost at 50-100 items. |
| **`formatPayload` JSON parse attempt** | None | Only runs on expanded messages. Try/catch on JSON.parse is the correct pattern. |

### CSS / Styling

| Issue | Priority | Details |
|-------|----------|---------|
| **All inline styles** | **P2** | Every element uses `style={{...}}` objects. Consistent with other dashboard views but prevents pseudo-class styling (`:hover`, `:focus-visible`, `:active`). |
| **No hover state on rows** | P2 | `cursor: 'pointer'` is set but no background change on hover. Users get the hand cursor but no visual confirmation of the clickable area. |
| **No hover on filter selects** | P3 | Selects have no custom hover styling. Browser defaults apply. |
| **Hardcoded `maxWidth: '1400px'`** | P3 | Should use design token. Matches `layout.dashboardMaxWidth` from design-system.ts but is hardcoded as a string, not referenced from the token. |
| **Magic numbers in padding/spacing** | P3 | Values like `'5.5rem'` (expanded payload indent), `'0.625rem 1rem'` (row padding), `'10rem'` (from/to min-width) are hardcoded. Should derive from spacing tokens where possible. |
| **Row gap `0.25rem`** | Good | Tight gap between rows is appropriate for a dense log view. |

### Code Organization

| Aspect | Assessment |
|--------|------------|
| File size | **Good** -- 393 lines is on the higher end but well-structured with clear sections |
| Component count | **Good** -- 2 components (MessageLog, MessageRow) + 2 helpers (normalizeMessageResponse, formatPayload) |
| Constants | **Good** -- AGENT_COLORS, PRIORITY_LABELS, TYPE_COLORS, AGENT_IDS, MSG_TYPES all at top of file |
| Import hygiene | **Good** -- 4 imports, all used. Type-only imports correctly marked. |
| Naming | **Good** -- clear, consistent naming throughout |
| Comments | **Fair** -- JSDoc on normalizeMessageResponse is excellent. No other comments. MessageRow could use a brief description. |

---

## SUMMARY SCORECARD

| Dimension | Score | Key Issue |
|-----------|-------|-----------|
| **Data Truth** | 5/10 | Pagination is fundamentally broken for merged bus+cross results (BUG-003). Agent filter doesn't apply to cross-session messages (BUG-001). Type enum mismatch between sources (BUG-002). |
| **Interface Design** | 6/10 | Clean design system compliance, good type badges and agent colors. Lacks payload preview, row hover states, priority visual emphasis, and time grouping. |
| **Modernization** | 7/10 | Good TypeScript, correct React patterns, appropriate component factoring. Inline styles limit interactivity. Full re-fetch on SSE events is wasteful. |
| **Accessibility** | 3/10 | No ARIA roles, no keyboard navigation, no focus management, no labels on selects. Clickable divs with no semantic markup. |
| **Overall** | 5.5/10 | The view reads real data from real sources and the normalization layer is well-crafted. But the merged bus+cross pagination is mathematically broken, the agent filter leaks cross-session messages, and the UI lacks the payload preview and visual differentiation needed for a useful log viewer. |

---

## ADDENDUM (2026-03-25, second audit pass)

### Additional Finding: SSEEventType definition drift

**Severity: MEDIUM** | **Location**: `src/dashboard/lib/sse-client.ts` L5-13 vs `src/shared/api-types.ts` L149-161

The dashboard SSE client defines its own `SSEEventType` union with 8 members (`agent:health`, `message:new`, `memory:update`, `suggestion:new`, `tool:activity`, `vision:capture`, `observation`, `connected`). The shared `api-types.ts` defines a different 12-member union (`agent:health`, `message:new`, `memory:update`, `session:registered`, `session:ended`, `action:created`, `action:resolved`, `directive:executed`, `transcript:update`, `suggestion:new`, `cortex:insight`, `digest:complete`). The dashboard client listens for `tool:activity` and `vision:capture` which are never emitted by the server under those event names. The server emits `session:registered`, `session:ended`, `cortex:insight`, and `digest:complete` which the dashboard client never listens for. For the MessageLog specifically, `message:new` is in both unions so the auto-refresh trigger works correctly, but this type drift will cause bugs in other views.

### Additional Finding: Redundant polling when SSE is healthy

**Severity: LOW** | **Location**: `MessageLog.tsx` L134-138

The 15-second polling interval runs unconditionally regardless of SSE connection status. The `sseConnected` state from App.tsx is not passed to child views. If it were, MessageLog could skip polling when SSE is delivering events, reducing unnecessary HTTP traffic. The `document.hidden` check is good but insufficient.

### Additional Finding: MessageRow not memoized

**Severity: MEDIUM** | **Location**: `MessageLog.tsx` L275

`MessageRow` is a plain function component. When `expandedId` changes (line 99), every row re-renders because the parent passes a new `expanded` boolean and `onToggle` closure. Wrapping `MessageRow` in `React.memo()` with a comparison function (or stabilizing `onToggle` via useCallback keyed to `msg.msgId`) would eliminate 49 of 50 re-renders per click.
