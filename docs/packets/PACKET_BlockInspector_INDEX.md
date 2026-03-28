# PACKET INDEX: BlockInspector

**Source audit**: `docs/audits/AUDIT-BlockInspector.md`
**Created**: 2026-03-25 (updated: 2026-03-25)
**Packets**: 9, sequenced by dependency and impact

---

## Packet Sequence

| # | Packet | Priority | Est. | Dependency | Summary |
|---|--------|----------|------|------------|---------|
| 1 | Keyboard accessibility + ARIA | **P0** | 30min | None | Make block cards keyboard-navigable, add ARIA landmarks, fix focus management on selection. |
| 2 | History refresh on SSE + selected block sync | P1 | 20min | None | Re-fetch history when SSE events arrive for the selected block. Add detail panel close button. |
| 3 | Missing UI states | P1 | 15min | None | Empty state for zero blocks, error banner dismiss, last-fetched timestamp. |
| 4 | Type cleanup + response normalization | P1 | 20min | None | Replace `BlockWithSchema` with shared type, remove `as any` cast, normalize history response field. |
| 5 | Performance: memo + style hoisting | P2 | 25min | None | Wrap `BlockCard` and `ModificationEntry` in `React.memo`, hoist inline style objects to module-level constants. |
| 6 | Design system alignment | P2 | 15min | Pkt 5 | Replace hardcoded transition/color values with design tokens. |
| 7 | Search/filter + manual refresh | P3 | 25min | None | Add owner filter dropdown and label search. Add manual refresh button with "last updated" timestamp. |
| 8 | Responsive layout + sticky panel overflow | P1 | 20min | None | Add responsive breakpoint to stack detail panel below grid on narrow screens. Constrain sticky panel height. |
| 9 | Deduplicate SSE-triggered fetches | P2 | 15min | None | Debounce or deduplicate the dual memory:update SSE events that fire per block write. |

---

## Packet 1: Keyboard Accessibility + ARIA

**Problem**: Block cards use `<div onClick>` with no keyboard support. No `tabIndex`, no `role`, no `onKeyDown`, no ARIA landmarks. Keyboard and screen reader users cannot interact with the view.

**Changes**:
1. `src/dashboard/views/BlockInspector.tsx` -- `BlockCard`:
   - Add `role="button"`, `tabIndex={0}`, `aria-pressed={selected}` to the card wrapper div.
   - Add `onKeyDown` handler: Enter/Space triggers `onClick`.
   - Add `aria-label={`${block.label} memory block, owned by ${block.schema?.owner}, ${capacityPct}% capacity`}`.
2. Grid container: Add `role="group"` and `aria-label="Memory block cards"`.
3. Detail panel: Add `role="complementary"` and `aria-label={`Details for ${selectedBlock}`}`.
4. History diff button: Add `aria-expanded={showDiff}` to the toggle button.
5. When a block is selected, move focus to the detail panel heading via a ref.

**Validation**: Tab through the page. Verify every block card is focusable and activatable via Enter. Verify screen reader announces block name, owner, and capacity on focus.

---

## Packet 2: History Refresh on SSE + Selected Block Sync

**Problem A**: When SSE `memory:update` events arrive, `fetchBlocks()` is called but `fetchHistory()` is NOT. The modification history for the currently-selected block goes stale while the value preview updates.

**Problem B**: No close button on the detail panel. The only way to dismiss it is to click the selected card again.

**Changes**:
1. `BlockInspector.tsx` -- SSE refresh effect (lines 80-86): After calling `fetchBlocks()`, also call `fetchHistory(selectedBlock)` if `selectedBlock` is non-null.
2. Add a close button (X icon or "Close" text) to the detail panel header. On click, set `selectedBlock` to null.

**Validation**: Select a block. Trigger a block write via the API or agent. Verify both the value preview AND the history list update without re-selecting.

---

## Packet 3: Missing UI States

**Problem**: No empty state when blocks array is empty. Error banner has no dismiss. No staleness indicator.

**Changes**:
1. `BlockInspector.tsx`: After the `loading` check, add an empty state: `if (blocks.length === 0) return <div>No memory blocks registered. Is the core bootstrapped?</div>`.
2. Add a dismiss button (X) to the error banner div. On click, `setError(null)`.
3. Add `aria-live="polite"` to the error banner so screen readers announce it.
4. Track `lastFetchedAt` via a ref or state. Display "Updated Xs ago" near the header subtitle. This tells the user how fresh the data is.

---

## Packet 4: Type Cleanup + Response Normalization

**Problem A**: `BlockWithSchema` interface manually duplicates all fields from `MemoryBlockState` instead of composing with it. Drift risk if `MemoryBlockState` changes.

**Problem B**: History response handling uses `(data as any)?.history` -- an unsafe cast that bypasses TypeScript.

**Changes**:
1. `BlockInspector.tsx`: Remove `BlockWithSchema` interface. Import `MemoryBlocksResponse` from `@shared/api-types` and use `MemoryBlocksResponse['blocks'][number]` as the block type (which is already `MemoryBlockState & { schema: MemoryBlockSchema }`).
2. `BlockInspector.tsx` line 60: Replace `data?.modifications ?? (data as any)?.history ?? []` with just `data?.modifications ?? []`. The API client already types the response as `MemoryBlockHistoryResponse` which has `modifications`.
3. `api-client.ts` line 90: Verify the return type matches `MemoryBlockHistoryResponse`. The route returns `{ history, items, modifications }` -- the client should access `.modifications` (the canonical field per the type definition).

---

## Packet 5: Performance -- Memo + Style Hoisting

**Problem**: Every poll/SSE event re-renders all 16 BlockCards. Inline style objects (128+ per render) are recreated on every cycle.

**Changes**:
1. `BlockInspector.tsx`: Wrap `BlockCard` in `React.memo` with a custom comparator checking `block.label`, `block.value`, `block.version`, `block.charCount`, `block.updatedAt`, and `selected`.
2. Wrap `ModificationEntry` in `React.memo` (default shallow comparison is sufficient since `mod` is a stable object from the history array).
3. Hoist all static inline style objects to module-level `const` declarations. Group by component:
   - `CARD_STYLES`, `DETAIL_PANEL_STYLES`, `META_GRID_STYLES`, `VALUE_PREVIEW_STYLES`, `HISTORY_CONTAINER_STYLES`.
4. For dynamic styles (e.g., capacity bar width, owner color bar), keep inline but minimize to only the dynamic properties.

**Validation**: Use React DevTools Profiler to confirm BlockCards do not re-render when their data has not changed.

---

## Packet 6: Design System Alignment

**Problem**: Several hardcoded values bypass the design system tokens.

**Changes**:
1. Capacity bar transition (detail panel, line 187): Replace `transition: 'width 0.3s ease'` with `transition: 'width var(--duration-normal) var(--ease-default)'`.
2. Diff background colors (lines 368, 378): Replace `rgba(184, 92, 92, 0.08)` with `color-mix(in srgb, var(--accent-error) 8%, transparent)` (or define `--diff-removed-bg` / `--diff-added-bg` custom properties in globals.css). Same for the green.
3. Extract named constants: `POLL_INTERVAL_MS = 20_000`, `HISTORY_LIMIT = 50`, `DETAIL_PANEL_WIDTH = '480px'`, `MIN_CARD_WIDTH = '280px'`, `MAX_CONTENT_WIDTH = '1400px'`.

---

## Packet 7: Search/Filter + Manual Refresh

**Problem**: With 16 blocks (and potentially more as the system grows), there's no way to filter by owner agent or search by label. No manual refresh mechanism.

**Changes**:
1. Add a filter bar between the header and the grid:
   - Owner filter: dropdown with "All" + each `AgentId`. Filters `blocks` array by `schema.owner`.
   - Label search: text input that filters by `block.label.includes(query)`.
2. Add a refresh button (circular arrow icon) next to the filter bar. On click, calls `fetchBlocks()`. Show "Refreshing..." briefly.
3. Style the filter bar consistently with other dashboard views (if any have filters -- check AgentMonitor pattern).

**Validation**: Select "listener" in the owner filter. Verify only `meeting_context`, `transcript_summary`, and `coaching` blocks are shown. Clear the filter. Verify all 16 return.

---

## Packet 8: Responsive Layout + Sticky Panel Overflow

**Problem A (F8)**: The detail panel uses `width: 480px; flexShrink: 0` which overflows the viewport below ~760px width. No responsive breakpoint collapses it.

**Problem B (F7)**: The sticky detail panel has no `maxHeight` or `overflow` on its outer container. On viewports shorter than ~900px, the history section clips below the fold and is inaccessible.

**Changes**:
1. `BlockInspector.tsx` -- Detail panel container (line 142):
   - Add responsive behavior: below 900px viewport width, the flex container should switch to `flexDirection: 'column'` and the detail panel should become `width: '100%'` instead of `480px`.
   - This can be done via a media query in CSS (preferred) or via a `useMediaQuery` hook if inline styles are retained.
2. Detail panel `.prism-card` wrapper (line 143):
   - Add `maxHeight: 'calc(100vh - 2rem)'` and `overflow: 'auto'` to the sticky container so the entire panel scrolls when it exceeds viewport height.
3. Alternative: Use CSS `@container` query on the parent flex container if available in the Tailwind/CSS setup.

**Validation**: Resize the browser to 768px width. Verify the detail panel stacks below the grid instead of overflowing. Resize to 700px height with a block selected. Verify the history section is scrollable within the panel.

---

## Packet 9: Deduplicate SSE-Triggered Fetches

**Problem (F6)**: A single `writeBlock()` call emits `memory:update` from two independent SSE sources (ObservationLog block-modified + WorkingMemory onChange). This causes `fetchBlocks()` to fire twice in rapid succession.

**Changes**:
1. `BlockInspector.tsx` -- SSE refresh effect (lines 80-86):
   - Add a debounce to the SSE-triggered fetch. Use a ref-based timer: when `sseEvents.length` increases, set a 500ms timeout before calling `fetchBlocks()`. If another event arrives within that window, reset the timer. This collapses the dual events into a single fetch.
   - Implementation: `const sseDebounceRef = useRef<ReturnType<typeof setTimeout>>(null)` + clear/set pattern in the effect.
2. Alternative (server-side fix): In `routes/events.ts`, deduplicate `memory:update` emissions by tracking the last emitted block label + timestamp and suppressing duplicates within 100ms. This is cleaner but affects all SSE consumers.

**Validation**: Trigger a block write. Verify via Network tab that only ONE `GET /blocks` request fires (not two).
