# PACKET INDEX: CortexView Modernization

**Source Audit**: `docs/audits/AUDIT-CortexView.md`
**Date**: 2026-03-25
**Total Packets**: 6
**Estimated Total Effort**: ~8-10 hours

---

## Packet Sequence

| # | Packet | Priority | Effort | Depends On | Key Issues Addressed |
|---|--------|----------|--------|------------|---------------------|
| 1 | Extract `useCortexData` hook | HIGH | 1.5h | -- | M3, M6, E3 |
| 2 | Decompose into sub-components | HIGH | 2h | P1 | M1, M2, O1, O2, P1 |
| 3 | Type safety pass | MEDIUM | 1.5h | P1, P2 | TS1, TS2, TS3, TS4, T5 |
| 4 | Accessibility + keyboard nav | MEDIUM | 1.5h | P2 | A1, A2, A3, A4, A5, I1, I2 |
| 5 | UX polish + missing affordances | LOW | 1.5h | P2, P4 | D1, D2, D3, D4, D5, I3, I4, T1, T3 |
| 6 | Performance + virtualization | LOW | 1h | P2 | P2, P3, P4 |

---

## Packet 1: Extract `useCortexData` Hook

**Goal**: Move all data fetching, subscriptions, and trigger logic out of the component into a dedicated hook.

**Files**:
- Create `src/renderer/hooks/useCortexData.ts`
- Edit `src/renderer/views/CortexView.tsx`

**Scope**:
- Extract lines 131-250 (state declarations, loadData, subscriptions, handleTrigger, filteredInsights) into `useCortexData()` hook
- Hook returns: `{ insights, hypotheses, stats, selected, setSelected, selectedHyp, setSelectedHyp, typeFilter, setTypeFilter, isAnalyzing, isLoading, lastRun, analysisError, staleSkips, filteredInsights, handleTrigger }`
- Add AbortController to async operations (IPC calls + trigger)
- Remove `mountedRef` pattern; rely on hook cleanup + AbortController

**Acceptance**:
- Component body starts at JSX return, no data logic inline
- All IPC subscriptions cleaned up on unmount
- Async operations cancellable

---

## Packet 2: Decompose into Sub-Components

**Goal**: Break the 570-line monolith into focused, testable components.

**Files**:
- Create `src/renderer/views/cortex/CortexStatsBar.tsx`
- Create `src/renderer/views/cortex/CortexFilterPills.tsx`
- Create `src/renderer/views/cortex/InsightCard.tsx`
- Create `src/renderer/views/cortex/InsightDetail.tsx`
- Create `src/renderer/views/cortex/HypothesisCard.tsx`
- Create `src/renderer/views/cortex/HypothesisDetail.tsx`
- Edit `src/renderer/views/CortexView.tsx` (reduce to ~80 lines of layout composition)

**Scope**:
- `CortexStatsBar`: Stats counters + trigger button + error banner (lines 254-307)
- `CortexFilterPills`: Type filter pill row (lines 309-340)
- `InsightCard`: Single insight list item (lines 364-409). Move `TYPE_CONFIG`, `confidenceColor`, `confidenceLabel`, `timeAgo` to shared constants.
- `InsightDetail`: Right-panel insight detail with reasoning chain, observations, connections, etc. (lines 471-610). Eliminate IIFE pattern.
- `HypothesisCard`: Single hypothesis list item (lines 426-452)
- `HypothesisDetail`: Right-panel hypothesis detail with evidence, history (lines 613-695). Eliminate IIFE pattern.
- Move inline styles to CSS classes or `const styles = { ... }` objects outside render

**Acceptance**:
- CortexView.tsx under 100 lines
- Each sub-component is independently renderable
- No IIFE render patterns remain
- Inline style count reduced by 80%+

---

## Packet 3: Type Safety Pass

**Goal**: Eliminate ad-hoc casts and establish shared types for IPC payloads.

**Files**:
- Edit `src/shared/types.ts` or create `src/shared/cortex-types.ts`
- Edit `src/global.d.ts` (cortex IPC return types)
- Edit `src/renderer/views/CortexView.tsx` (or hook from P1)
- Edit `src/main/ipc-bridge.ts` (ensure handlers return typed shapes)

**Scope**:
- Define `CortexStats` interface: `{ total_insights: number; total_hypotheses: number; total_analysis_runs: number; last_run: number | null }`
- Define `AnalysisStatusEvent` interface: `{ running: boolean; error?: string; last_run?: number; skipped?: boolean; stale_skips?: number; timestamp?: number }`
- Define `TriggerResult` interface: `{ success: boolean; error?: string }`
- Move `MemoryRecord` interface to `src/shared/types.ts` (it's a storage-layer type used across multiple views)
- Update `global.d.ts` cortex namespace: typed return types instead of `Promise<unknown>`
- Replace all `as { ... }` casts in CortexView with proper type imports

**Acceptance**:
- Zero `as { ... }` casts in CortexView
- IPC bridge return types match global.d.ts declarations
- `MemoryRecord` importable from shared types

---

## Packet 4: Accessibility + Keyboard Navigation

**Goal**: Make the view screen-reader accessible and keyboard-navigable.

**Files**:
- Edit sub-components from P2 (or CortexView.tsx if P2 not done)
- Edit `src/shared/globals.css` (focus ring styles)

**Scope**:
- Add `role="region"` and `aria-label` to main sections (stats, filter, list, detail)
- Add `<h2>` page heading ("Cortex Intelligence" or similar)
- Add `aria-pressed` to filter pill buttons
- Add `aria-label` to insight/hypothesis cards with meaningful text
- Add visible focus ring (`:focus-visible` outline) to all interactive elements
- Add `aria-hidden="true"` to decorative separator spans
- Keyboard: arrow-key navigation in insight list (roving tabindex pattern)
- Keyboard: ESC to deselect / close detail panel
- Confidence bar: add `aria-valuenow`, `aria-valuemin`, `aria-valuemax`, or `role="meter"`

**Acceptance**:
- Tab through all interactive elements with visible focus
- Arrow keys move selection in insight list
- ESC clears selection
- Screen reader announces insight type, title, and confidence on focus

---

## Packet 5: UX Polish + Missing Affordances

**Goal**: Fix minor UX gaps identified in the audit.

**Files**:
- Edit CortexView.tsx and sub-components
- Edit `src/shared/globals.css` if needed

**Scope**:
- Add page heading with icon (D1)
- Fix empty-state text: "every 5 minutes" not "every 10 minutes" (T3)
- Remove unused `onBack` prop or wire it to a back button (T1)
- Add hover state to insight/hypothesis cards (I2)
- Add cooldown indicator to trigger button (show countdown or "ready in Xs") (I3)
- Change `cursor: wait` to `cursor: not-allowed` on disabled trigger (I4)
- Add "X" button or click-to-deselect in detail panel (D5)
- Add evidence ratio bar to hypothesis cards (D3)
- Increase minimum font sizes: type label to 0.6875rem, summary to 0.8125rem (D2)

**Acceptance**:
- Page has a heading
- All text accurate
- Hover and focus states on all interactive elements
- Trigger button shows cooldown state

---

## Packet 6: Performance + Virtualization

**Goal**: Optimize rendering for large insight counts.

**Files**:
- Edit CortexView.tsx (or sub-components from P2)
- `package.json` (add `@tanstack/react-virtual` if not present)

**Scope**:
- Wrap `filteredInsights` in `useMemo` with `[insights, typeFilter]` (P3)
- Add virtualized list for insights using `@tanstack/react-virtual` or similar (P2/D4)
- Memoize sub-components with `React.memo` where props are stable (P1)
- Add debounce to trigger button (P4) -- disable for 60s after click, matching backend MIN_RUN_GAP_MS

**Acceptance**:
- Smooth scrolling with 200+ insights
- No unnecessary re-renders (verify with React DevTools Profiler)
- Trigger button shows cooldown timer matching backend rate limit
