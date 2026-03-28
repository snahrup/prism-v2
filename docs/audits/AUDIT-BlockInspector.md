# AUDIT: BlockInspector (Dashboard View)

**Audited**: 2026-03-25 (updated: 2026-03-25, Pass 2 re-audit)
**Files**:
- `src/dashboard/views/BlockInspector.tsx` (417 lines)
- `src/dashboard/lib/api-client.ts` -- `blocks` namespace (lines 88-92)
- `src/core/api/routes/blocks.ts` (141 lines)
- `src/core/storage/memory-blocks.ts` -- `MemoryBlockManager` (387 lines)
- `src/core/storage/working-memory.ts` -- block mirror (lines 109-129)
- `src/shared/agent-types.ts` -- `MemoryBlockSchema`, `MemoryBlockState`, `MemoryBlockModification`, `DEFAULT_MEMORY_BLOCKS` (lines 47-93)
- `src/shared/api-types.ts` -- `MemoryBlocksResponse`, `MemoryBlockHistoryResponse` (lines 171-176)
- `src/dashboard/lib/sse-client.ts` -- SSE client (event type `memory:update`)
- `src/dashboard/App.tsx` -- event routing to BlockInspector (line 157)

---

## PASS 1: TRUTH AUDIT

### Data Flow Trace

```
BlockInspector.tsx fetchBlocks()
  -> api.blocks.list()                        [api-client.ts:89]
  -> GET /prism-api/api/blocks                [proxied to localhost:3788]
  -> blockRoutes GET /                        [routes/blocks.ts:50-101]
  -> SELECT * FROM memory_block_state         [SQLite]
  -> SELECT * FROM memory_block_schemas       [SQLite]
  -> Merges state + schema; includes schema-only blocks with empty state
  -> response: { blocks: Array<MemoryBlockState & { schema }> }
```

```
BlockInspector.tsx fetchHistory(label)
  -> api.blocks.history(label, 50)            [api-client.ts:90]
  -> GET /prism-api/api/blocks/:label/history?limit=50
  -> blockRoutes GET /:label/history          [routes/blocks.ts:105-117]
  -> deps.memoryBlocks.getBlockHistory(label, limit)   [memory-blocks.ts:259-262]
  -> SELECT * FROM memory_block_history WHERE label = ? ORDER BY timestamp DESC LIMIT ?
  -> response: { history, items, modifications }  (triple-aliased for compat)
```

```
SSE refresh path
  -> App.tsx filters sseEvents for type 'memory:update'  [App.tsx:157]
  -> BlockInspector watches sseEvents.length; on increase, calls fetchBlocks()
```

### Verdict by Data Element

| Data Element | Source | Verdict | Notes |
|---|---|---|---|
| Block list (labels) | `memory_block_schemas` + `memory_block_state` SQLite tables | **REAL** | Route merges both tables. Blocks with schema but no state are included with empty values. Covers all registered schemas. |
| Block value (content) | `memory_block_state.value` | **REAL** | Written by `MemoryBlockManager.writeBlock()` in a transaction. Reflects latest persisted state from SQLite, NOT the working memory mirror. |
| Block version | `memory_block_state.version` | **REAL** | Auto-incremented on each `writeBlock()` call. Starts at 1. |
| Block char count | `memory_block_state.char_count` | **REAL** | Computed as `value.length` at write time. |
| Block updatedAt | `memory_block_state.updated_at` | **REAL** | `Date.now()` at write time. |
| Block updatedBy | `memory_block_state.updated_by` | **REAL** | The `agentId` parameter from `writeBlock()`. Ownership enforced. |
| Schema: owner | `memory_block_schemas.owner` | **REAL** | Populated from `DEFAULT_MEMORY_BLOCKS` at initialization. |
| Schema: readers | `memory_block_schemas.readers` | **REAL** | JSON-stringified array in DB, parsed by `rowToSchema()`. |
| Schema: maxChars | `memory_block_schemas.max_chars` | **REAL** | Hard limit enforced in `writeBlock()` via truncation. |
| Schema: persistent | `memory_block_schemas.persistent` | **REAL** | Controls whether block survives restart in `loadPersistedBlocks()`. |
| Schema: description | `memory_block_schemas.description` | **REAL** | Human-readable from `DEFAULT_MEMORY_BLOCKS`. |
| Modification history | `memory_block_history` SQLite table | **REAL** | Inserted transactionally with every `writeBlock()`. Contains old_value, new_value, reason, agent_id, version. Full audit trail. |
| Capacity bar | Computed: `charCount / schema.maxChars` | **REAL** | Live computation from real data. Color thresholds: green <60%, yellow <85%, red >=85%. |
| 15/16 block count | Schema initialization | **REAL** | `DEFAULT_MEMORY_BLOCKS` defines 16 blocks (15 original + `graphrag_context`). All are registered at bootstrap. The subtitle dynamically shows `blocks.length`. |
| SSE refresh trigger | `memory:update` events | **PARTIAL** | The dashboard receives `memory:update` SSE events and triggers a full re-fetch. However, the SSE event is only emitted if the events route subscribes to `MemoryBlockManager.emit('modified', ...)`. Need to verify the wiring in events.ts. The component does NOT process the SSE event payload -- it just uses the event count as a trigger to re-poll. |
| Block editing | N/A | **NOT IMPLEMENTED** | There is NO write/update endpoint in `blockRoutes`. The API is read-only (`GET /blocks`, `GET /blocks/:label/history`, `GET /blocks/modifications`). The dashboard cannot edit block values. This is intentional -- blocks are agent-owned and written via `writeBlock()` with ownership enforcement. |

### Critical Findings

**F1. Route reads from SQLite directly, bypassing working memory**
The `GET /blocks` route (blocks.ts:52-58) queries `memory_block_state` and `memory_block_schemas` tables directly via SQL. Meanwhile, `MemoryBlockManager.getAllBlocks()` (memory-blocks.ts:324-342) reads from the WorkingMemory in-process mirror. These can drift: a `writeBlock()` call updates both, but the SQLite write is transactional while the working memory update happens AFTER the transaction (memory-blocks.ts:215). Under normal operation they're in sync, but if `setBlock()` throws, SQLite has the new value while working memory has the old one. The route's SQL approach is actually MORE reliable. However, the `MemoryBlockManager.getAllBlocks()` method exists and is used by the IPC bridge -- two different code paths return the same data from different sources. Not a bug, but a latent consistency risk.

**F2. History response field aliasing is defensive but leaky (blocks.ts:113)**
The history endpoint returns `{ history, items, modifications }` -- three aliases for the same array. The comment says "TC008 expects 'items', TC010 expects 'modifications'". The dashboard client (api-client.ts:90) expects `MemoryBlockHistoryResponse` which has `modifications`. The component (BlockInspector.tsx:60) tries `data?.modifications ?? (data as any)?.history ?? []` -- a defensive chain that works but reveals type uncertainty. The `as any` cast bypasses TypeScript safety.

**F3. SSE event filtering relies on length comparison, not event content (BlockInspector.tsx:80-86)**
The component watches `sseEvents.length` via a ref (`prevSSECountRef`). If length increases, it re-fetches ALL blocks. This means any `memory:update` event (even for a different block than the one selected) triggers a full re-fetch. More importantly, the component never inspects the SSE event payload to know WHICH block changed. This is correct behavior for the grid (all blocks should refresh), but the history panel for the selected block should also re-fetch -- and it does NOT. If a block's value changes while the user is viewing its history, the value preview updates but the history panel is stale until the user re-selects the block.

**F6. Dual SSE source causes redundant fetches per single block write**
Verified in `routes/events.ts`: a single `writeBlock()` call emits `memory:update` from TWO independent sources -- (1) the ObservationLog `block-modified` handler (events.ts:28-35) and (2) the WorkingMemory `onChange` handler (events.ts:117-131). Both fire for the same write. This means BlockInspector's SSE-triggered `fetchBlocks()` fires twice in rapid succession for each block modification. Not functionally broken but doubles network requests unnecessarily.

**F7. Detail panel sticky overflow on short viewports**
The detail panel (line 142-143) uses `position: sticky; top: 1rem` with `width: 480px`. When the panel content (metadata grid + value preview 200px max + history list 400px max) exceeds viewport height, the bottom of the panel becomes inaccessible. The panel has no `maxHeight` or `overflow: auto` constraint on the outer container, only on interior sections. On viewports shorter than ~900px, the history section clips below the fold.

**F8. No responsive collapse for detail panel**
The detail panel uses `width: 480px; flexShrink: 0` (line 142). The grid uses `minmax(280px, 1fr)`. Below ~760px total viewport width, the flex container overflows horizontally. No media query or responsive breakpoint collapses the panel below the grid on narrow screens.

**F4. No `GET /blocks/:label` endpoint for single block state**
The route file has `GET /:label/history` but no `GET /:label` for fetching a single block's current state + schema. The component works around this by fetching ALL blocks via `GET /blocks` and filtering client-side (`blocks.find(b => b.label === selectedBlock)` at line 95). This means selecting a block to inspect requires no additional network request, which is efficient, but there's no way to deep-link to or refresh a single block.

**F5. `graphrag_context` is the 16th block but CLAUDE.md documents 15**
`DEFAULT_MEMORY_BLOCKS` in agent-types.ts contains 16 entries (the original 15 + `graphrag_context` added later at line 92). The CLAUDE.md header says "15 blocks". The subtitle in BlockInspector correctly shows the dynamic count from `blocks.length`, so it will display "16" when all blocks are loaded. Minor documentation drift.

---

## PASS 2: INTERFACE DESIGN

### Visual Hierarchy

| Aspect | Assessment | Notes |
|---|---|---|
| Page title | Good | "Block Inspector" with dynamic block count in subtitle. |
| Grid layout | Good | `auto-fill, minmax(280px, 1fr)` responsive grid for block cards. Adapts well. |
| Card structure | Good | 2px owner-color bar at top, label + owner badge, capacity bar, char count + version footer, persistent badge. Compact and informative. |
| Detail panel | Good | Sticky 480px right panel on selection. Metadata grid (2x4), capacity bar, value preview, modification history. Well-organized information hierarchy. |
| Master-detail pattern | Good | Click card -> detail panel appears. Click again -> deselects. Clear interaction model. |
| Information density | Appropriate | Cards show 5 data points without crowding. Detail panel adds 8 metadata fields + full value + history. |

### Design System Compliance

| Element | Compliant | Issue |
|---|---|---|
| Typography: `ui-text`, `mono-text` classes | Yes | Correctly uses design system font classes throughout. Block labels use `mono-text`, descriptions use `ui-text`. |
| Colors: CSS variables | Yes | All colors via `var(--*)`. Agent owner colors via `var(--agent-*)`. Capacity colors via helper function using `var(--accent-success/warning/error)`. |
| Cards: `prism-card` class | Yes | Both block cards and detail panel use `.prism-card`. |
| Radii: design system tokens | Yes | Uses `var(--radius-sm)`, `var(--radius-md)` via card class. |
| Transitions: design tokens | Partial | Outline transition uses `var(--duration-fast) var(--ease-default)`. Capacity bar uses hardcoded `0.3s ease` instead of design tokens. |
| Spacing | Inline | All spacing via inline `style={{}}` with raw px/rem values. Consistent with design token scale but not referencing tokens directly. |
| Dark mode | Inherited | All CSS variables have dark mode overrides in globals.css. Component inherits correctly. |

### Interaction Quality

| Interaction | Assessment | Notes |
|---|---|---|
| Block selection | Good | Click to select/deselect. Visual feedback via 2px accent outline with offset. |
| History diff toggle | Good | Per-modification "Show diff" / "Hide diff" toggle. Red/green diff preview for old/new values. |
| Auto-refresh | Good | 20s polling interval + SSE-triggered refresh on `memory:update` events. |
| Loading states | Minimal | Global "Loading blocks..." text. History has its own "Loading..." text. No skeleton screens. |

### Missing States

**S1. No empty state for zero blocks**
If the API returns an empty `blocks` array (e.g., before bootstrap completes), the grid renders nothing with no message. Should show "No memory blocks registered. Is the core bootstrapped?"

**S2. No empty state for empty block value**
When a block has no content yet (`value === ''`), the value preview shows `(empty)` -- this IS handled (line 208). Good.

**S3. Error banner has no dismiss button**
The error banner (lines 109-120) persists until the next successful fetch. No way to dismiss it manually.

**S4. No visual feedback for stale data**
The 20s polling interval means data can be up to 20s stale. No "last fetched" timestamp or staleness indicator is shown. The user has no way to force-refresh.

**S5. Selected block history does not refresh on SSE events**
When a `memory:update` SSE event arrives, `fetchBlocks()` is called (updating the grid and value preview), but `fetchHistory()` is NOT re-triggered unless the user re-selects the block. The history panel for the currently-selected block goes stale.

**S6. No search/filter for blocks**
With 16 blocks, a filter/search is not critical, but at scale (or with user-defined blocks), finding a specific block by name or owner would be useful.

**S7. Detail panel has no close button**
The only way to close the detail panel is to click the selected card again to deselect it. No explicit close/X button on the panel itself.

### Accessibility

| Check | Status | Issue |
|---|---|---|
| Card click target | **Fail** | Block cards use `<div onClick>` -- not keyboard-accessible. No `role="button"`, no `tabIndex`, no `onKeyDown` handler. Keyboard users cannot select blocks. |
| Button semantics | OK | "Show diff" / "Hide diff" uses `<button>`. |
| Color-only indicators | **Fail** | Owner identity and capacity status are conveyed primarily via color (owner bar, capacity bar colors). No text redundancy for the owner bar color. Capacity DOES have a text percentage, which partially compensates. |
| Keyboard navigation | **Fail** | Cards are not focusable. No tab order. No keyboard shortcut for navigation between blocks. |
| Screen reader | **Fail** | No ARIA landmarks on the grid or detail panel. No `aria-label` on cards. No `aria-live` region for dynamic content updates. History diff toggle has no `aria-expanded`. |
| Contrast | OK | Design system colors meet WCAG AA on respective backgrounds. |
| Focus management | **Fail** | When a block is selected, focus does not move to the detail panel. Screen reader users get no indication that new content appeared. |

---

## PASS 3: MODERNIZATION

### React Patterns

| Pattern | Status | Notes |
|---|---|---|
| Functional components | Yes | All 4 components (`BlockInspector`, `BlockCard`, `ModificationEntry`, `MetaItem`) are function components. |
| Hooks usage | Good | `useState`, `useEffect`, `useCallback`, `useRef` used appropriately. `mountedRef` pattern for async safety. |
| Memoization | **Missing** | `BlockCard` is rendered in a `.map()` but is not wrapped in `React.memo`. Every 20s poll re-renders ALL 16 cards even if none changed. `ModificationEntry` is also unmemoized. |
| Cleanup | Good | Timer cleanup in useEffect return. `mountedRef` guards async state updates on unmount. |
| Key stability | Good | Cards keyed by `block.label` (stable). History entries keyed by `${mod.timestamp}-${i}` (stable enough for append-only data). |
| State colocation | Good | State is local to the component. No unnecessary context or lifting. |
| Derived state | Good | `selectedBlockData` is derived inline (line 95) rather than duplicated in state. |

### TypeScript

| Check | Status | Notes |
|---|---|---|
| Props interface | Good | `Props` is explicit. `BlockWithSchema` interface clearly defines the block+schema merge shape. |
| Type imports | Good | Uses `import type` for `MemoryBlockSchema`, `MemoryBlockModification`, `AgentId`, `SSEEvent`. |
| Type assertions | **Weak** | `(data as any)?.history` at line 60 bypasses TypeScript for the history response field aliasing. |
| Nullish handling | Good | Extensive `??` and `?.` usage throughout. |
| Generic consistency | **Mismatch** | `BlockWithSchema` (component-local interface) duplicates fields from `MemoryBlockState` instead of extending it. If `MemoryBlockState` gains a field, `BlockWithSchema` won't pick it up. Should be `MemoryBlockState & { schema: MemoryBlockSchema }` to match `MemoryBlocksResponse`. |
| Return types | Implicit | `fetchBlocks`, `fetchHistory`, `getCapacityColor` all lack explicit return types. Minor. |

### Performance

| Area | Status | Notes |
|---|---|---|
| Re-render frequency | **Moderate** | 20s polling interval is reasonable. SSE-triggered re-fetches are good. But every fetch replaces the entire `blocks` array reference, causing all 16 BlockCards to re-render even if data is identical. |
| Inline style objects | **Heavy** | Every render creates new style objects. The detail panel alone creates 15+ style objects per render. BlockCard creates 8+ per card x 16 cards = 128+ style objects per render cycle. |
| Network efficiency | OK | Full block list is small (16 items with metadata). History is fetched on-demand per block. No unnecessary requests. |
| Memory | OK | No unbounded growth. History capped at 50 entries. No event buffer accumulation. |
| Bundle | Light | No heavy dependencies. Pure React + fetch. |

### Code Organization

| Aspect | Status | Notes |
|---|---|---|
| File size | Good | 417 lines for 4 components + 2 helpers. Well-structured. |
| Component decomposition | Good | `BlockInspector` (orchestrator), `BlockCard` (summary card), `ModificationEntry` (history item), `MetaItem` (label+value pair). Clear separation. |
| Inline styles | **Heavy** | All styling is inline via `style={{}}`. No CSS modules, no Tailwind utility classes (despite Tailwind being available). Makes JSX dense and creates objects on every render. |
| Hardcoded values | Some | `280px` min card width, `480px` detail panel width, `20_000` poll interval, `50` history limit, `1400px` max width -- all hardcoded. Should be named constants. |
| Helper reusability | Good | `MetaItem` and `getCapacityColor` are reusable. `MetaItem` in particular could be shared across dashboard views. |

### Specific Issues

**M1. `BlockWithSchema` interface duplicates `MemoryBlockState` fields**
```tsx
interface BlockWithSchema {
  label: string;
  value: string;
  updatedAt: number;
  updatedBy: AgentId;
  version: number;
  charCount: number;
  schema: MemoryBlockSchema;
}
```
This manually repeats every field from `MemoryBlockState` rather than using `MemoryBlockState & { schema: MemoryBlockSchema }`. This is exactly what `MemoryBlocksResponse` already defines (api-types.ts:172). The component should use the shared type.

**M2. Inline style objects created on every render**
The detail panel's metadata grid, value preview, capacity bar, and history section each create multiple style objects per render. Conservative estimate: 30+ unique style objects created per render when a block is selected. These should be hoisted to module-level constants or converted to CSS classes/Tailwind utilities.

**M3. History does not re-fetch on SSE events for selected block**
The SSE-triggered refresh (lines 80-86) calls `fetchBlocks()` but NOT `fetchHistory()`. If the currently-selected block is modified, the grid card updates and the value preview in the detail panel updates (because it's derived from `blocks`), but the modification history list is stale.

**M4. Capacity bar transition uses hardcoded timing**
Line 187: `transition: 'width 0.3s ease'` instead of design system tokens `var(--duration-normal) var(--ease-default)`.

**M5. Diff colors use hardcoded rgba instead of design tokens**
Lines 368 and 378: `rgba(184, 92, 92, 0.08)` and `rgba(107, 143, 113, 0.08)` are hardcoded. These should derive from `var(--accent-error)` and `var(--accent-success)` with opacity.

**M6. No error boundary**
If the API response shape changes or a block has malformed data, the entire view crashes. A local error boundary around the grid and/or detail panel would prevent full-view failures.

---

## Summary Scorecard

| Dimension | Score | Key Issue |
|---|---|---|
| Data truth | **9/10** | All data is real from SQLite via transactional writes. Full audit trail with old/new values and reasons. No stubs, no mocks. Minor issue: route reads SQL directly while IPC bridge reads working memory -- two paths for same data. Dual SSE source causes redundant fetches (F6). |
| Interface design | **6.5/10** | Clean master-detail layout, good information hierarchy, solid design system compliance. Missing: block card keyboard accessibility, history refresh on SSE, empty state, search/filter, detail panel close button. Responsive breakpoints absent (F8). Sticky panel overflow on short viewports (F7). |
| Modernization | **6/10** | Good hook patterns and component decomposition. Heavy inline styles, missing React.memo, type interface duplication, hardcoded magic numbers. |
| **Overall** | **7/10** | Strong data foundation -- one of the most trustworthy views in the dashboard. All 16 blocks with real schemas, real values, real history. Interface is clean but lacks keyboard accessibility, responsive design, and a few interaction refinements. Performance and style organization are the main upgrade paths. |
