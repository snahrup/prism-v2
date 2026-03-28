# AUDIT: CortexView.tsx

**File**: `src/renderer/views/CortexView.tsx` (714 lines)
**Date**: 2026-03-25
**Auditor**: Claude Code 3-pass audit
**Verdict**: REAL -- well-wired, production-grade architecture. No stubs, no fake data.

---

## PASS 1: TRUTH AUDIT -- Data Flow Tracing

### Architecture Map

```
CortexView.tsx
  |
  v
window.prism.cortex.*  (preload/index.ts L310-341)
  |
  v
ipcRenderer.invoke('cortex:*')  -->  ipcMain.handle('cortex:*')  (ipc-bridge.ts L488-541)
  |
  v
PersistentStore.getByCategory('cortex-insight' | 'cortex-hypothesis')
  |
  v
MemoryAgent.runCycle()  -->  Claude API query  -->  parse response  -->  persist to PersistentStore
  |
  v
AgentBus.postReport({ kind: 'cortex-report' })  -->  ipc-bridge broadcast  -->  cortex:new-insight IPC event
```

### Data Flow Classifications

| Flow | Source | Sink | Status | Lines | Notes |
|------|--------|------|--------|-------|-------|
| getInsights | PersistentStore.getByCategory('cortex-insight') | CortexView state | **REAL** | CV:154, IPC:488-496 | Returns MemoryRecord[], parsed in-component |
| getHypotheses | PersistentStore.getByCategory('cortex-hypothesis') | CortexView state | **REAL** | CV:156, IPC:497-505 | Same pattern |
| getStats | PersistentStore.get('cortex', 'analysis-runs'/'last-run') + counts | Stats bar | **REAL** | CV:157, IPC:506-522 | Aggregates from persisted records |
| trigger | MemoryAgent.runCycle(true) | Triggers full Claude analysis cycle | **REAL** | CV:233-248, IPC:531-541 | Calls real Claude API, persists results |
| onNewInsight | AgentBus cortex-report -> IPC broadcast | Live insight append | **REAL** | CV:198-204, IPC:1235-1251 | Real-time via IPC channel |
| onHypothesisUpdate | AgentBus cortex-hypothesis -> IPC broadcast | Live hypothesis upsert | **REAL** | CV:205-217, IPC:1253-1254 | Real-time via IPC channel |
| onAnalysisStatus | AgentBus status broadcast | UI status indicators | **REAL** | CV:218-227, IPC:1243 | Running/error/skipped states |
| MemoryRecord parsing | IPC returns MemoryRecord[] | CortexInsight/CortexHypothesis | **REAL** | CV:17-87 | Proper JSON.parse with safety checks |

### Are insights real?

**YES.** The MemoryAgent (memory-agent.ts L213-464) runs a full consolidation cycle:
1. Reads all 15 memory blocks + transcript + screen context (L243-257)
2. Builds a prompt with all context (L298)
3. Queries Claude via `this.query()` (L308) -- real Anthropic API call
4. Parses structured response (L311)
5. Persists insights as `cortex-insight` category in PersistentStore (L399-412)
6. Persists hypotheses as `cortex-hypothesis` category (L415-428)
7. Posts CortexReport to AgentBus (L443-449)

Insights are genuine Claude analysis of accumulated cross-block context. Not mocked, not templated.

### Are hypotheses real?

**YES.** The MemoryAgent maintains `this._hypotheses` (CortexHypothesis[]) and updates them each cycle via `updateHypothesis()` and `addHypothesis()` (L361-381). Evidence for/against arrays, status transitions, and history are all populated from Claude's structured response.

### Structural Issues Found

| # | Issue | Severity | Line(s) | Detail |
|---|-------|----------|---------|--------|
| T1 | `onBack` prop accepted but never used | LOW | 13-14, 130 | Prop defined in interface but no back button rendered; dead code |
| T2 | Stats count mismatch potential | LOW | IPC:508-509 | `getByCategory('cortex-insight', 1000)` counts records but parsed insights may be fewer (malformed records silently dropped) |
| T3 | Empty text says "every 10 minutes" but agent cycle is 5 min | LOW | 356 | Message says "analyzes context every 10 minutes" but `MEMORY_CYCLE_INTERVAL_MS = 5 * 60_000` |
| T4 | Duplicate MemoryView exists | INFO | ViewRouter:24,266 | MemoryView.tsx says "Replaces the old CortexView" but both are routed. May cause user confusion about which view to use. |
| T5 | `staleSkips` status broadcast shape untyped | LOW | 220-226 | Cast to ad-hoc object literal; no shared type for analysis-status payload |

---

## PASS 2: INTERFACE DESIGN AUDIT

### Visual Hierarchy

| Aspect | Assessment | Notes |
|--------|------------|-------|
| Layout | **GOOD** | Two-panel (38% list / 62% detail) is appropriate for master-detail pattern |
| Stats bar | **GOOD** | Compact, monospace numbers, tabular-nums for alignment |
| Type filter pills | **GOOD** | Color-coded, clear active state, wrappable |
| Empty state | **ADEQUATE** | Single italic text; could be richer with illustration or CTA |
| Loading state | **GOOD** | Centered spinner with label |
| Error state | **GOOD** | Error banner with AlertCircle icon, proper color coding |

### Information Density

| # | Issue | Severity | Line(s) | Detail |
|---|-------|----------|---------|--------|
| D1 | No page title / heading | MEDIUM | 252 | View opens directly into stats bar. No "Cortex Intelligence" heading or context for what this view is. Other views in the app have headings. |
| D2 | Insight card text too small | LOW | 383-384 | Type label at 0.625rem (10px), summary at 0.75rem (12px). Bordering readability threshold on standard DPI. |
| D3 | Hypothesis evidence count lacks context | LOW | 447-449 | "3 for / 1 against" shown but no visual indicator (bar, ratio, tilt direction) |
| D4 | No pagination or virtualization | MEDIUM | 359 | All 50 insights rendered at once. With real usage producing hundreds over time, scrolling will degrade. |
| D5 | Detail panel has no close/back affordance | LOW | 460-468 | Once detail is selected, the only way to deselect is clicking another item. No "X" or ESC handler. |
| D6 | Connections detail uses `->` text instead of arrow icon | TRIVIAL | 536 | Using HTML entity `-&gt;` where a styled arrow or icon would be cleaner |

### Interactions

| # | Issue | Severity | Line(s) | Detail |
|---|-------|----------|---------|--------|
| I1 | No keyboard navigation | MEDIUM | 365-408 | Insight list items are `<button>` (good for a11y) but no arrow-key list navigation, no focus ring visible |
| I2 | No hover state on insight cards | LOW | 369-376 | Only border change on active. No `:hover` feedback for discoverability |
| I3 | Trigger button has no confirmation or rate-limit UI | LOW | 279-295 | Backend has MIN_RUN_GAP_MS (60s) but UI shows no cooldown indicator. Rapid clicks get silent server-side rejections. |
| I4 | Trigger button cursor: 'wait' during analysis | LOW | 288 | `cursor: wait` is unusual for disabled buttons; `not-allowed` is more conventional |

### Design System Compliance

| Token / Class | Usage | Compliant? |
|---------------|-------|------------|
| `prism-grid-bg` | Root container | YES |
| `prism-card` | Insight cards | YES (but overrides padding from 1.5rem to 0.75rem via inline style) |
| `prism-panel` | Detail panel, connections, actions | YES |
| `ai-text` | AI-generated content | YES |
| `mono-text` | Timestamps, stats | YES |
| CSS custom properties | All colors via `var(--*)` | YES, except `opportunity` type hardcodes `#8B6B9A` (L97) |
| Font sizes | All inline rem values | CONSISTENT but no design token for sizes; raw values throughout |

### Accessibility

| # | Issue | Severity | Line(s) | Detail |
|---|-------|----------|---------|--------|
| A1 | No ARIA labels on filter pills | MEDIUM | 311-339 | Filter buttons have no `aria-pressed` for toggle state |
| A2 | No ARIA landmark or heading structure | MEDIUM | 252 | No `<section>`, `<nav>`, or heading element. Screen readers get no structure. |
| A3 | Color-only confidence indicator | MEDIUM | 398-403 | Confidence bar is color-only; no text alternative in card (detail panel has percentage, but card does not) |
| A4 | Color dots for insight types | MEDIUM | 379-382 | 6px colored dot conveys type via color alone. Label text IS present but dot is the primary visual cue. |
| A5 | Stats bar separators are decorative spans | LOW | 260 | `<span>` styled as vertical lines; should be `aria-hidden` |

---

## PASS 3: MODERNIZATION AUDIT

### React Patterns

| # | Issue | Severity | Line(s) | Detail |
|---|-------|----------|---------|--------|
| M1 | Massive monolithic component | HIGH | 130-700 | 570-line component. Insight detail, hypothesis detail, stats bar, filter pills, and list are all inline. Should be 5-6 extracted components. |
| M2 | IIFE render pattern `{selected && (() => { ... })()}` | MEDIUM | 471, 613 | Immediately invoked function expressions for conditional rendering. Extract to `<InsightDetail>` and `<HypothesisDetail>` components. |
| M3 | No custom hook for data fetching | MEDIUM | 148-248 | Data loading, subscriptions, and trigger logic are all in the component body. Should be `useCortexData()` hook. |
| M4 | Inline styles dominate | MEDIUM | Entire file | ~60 inline `style={{}}` objects. Each re-creates object references on every render. Should use CSS classes or `useMemo`. |
| M5 | `mountedRef` pattern is legacy | LOW | 143, 159 | React 18+ with StrictMode handles this via cleanup. The pattern works but is unnecessary boilerplate. |
| M6 | `useCallback` loadData depends on `cortexApi` | LOW | 148-185 | `cortexApi` is `window.prism?.cortex` which never changes after mount. Dependency is stable but semantically redundant. |
| M7 | No error boundary within view | LOW | - | ViewRouter wraps with error boundary, but component has no internal try/catch for render-phase errors on malformed data |

### TypeScript

| # | Issue | Severity | Line(s) | Detail |
|---|-------|----------|---------|--------|
| TS1 | Ad-hoc type casting throughout | MEDIUM | 176, 220, 238 | `as { total_insights: number; ... }`, `as { running?: boolean; ... }`. Should import/define shared types. |
| TS2 | `MemoryRecord` interface duplicated | LOW | 23-34 | This interface exists in the component but should be imported from shared types or storage types |
| TS3 | `parseInsight` / `parseHypothesis` use duck-typing | LOW | 47-87 | Checking `candidate.type && candidate.title` -- works but a Zod schema or type guard on all required fields would be safer |
| TS4 | IPC return types are `Promise<unknown>` | MEDIUM | global.d.ts:65-67 | All cortex IPC methods return `Promise<unknown>`. Should be typed to `Promise<MemoryRecord[]>` etc. |

### Performance

| # | Issue | Severity | Line(s) | Detail |
|---|-------|----------|---------|--------|
| P1 | Inline style objects recreated every render | MEDIUM | Entire file | ~60 style objects allocated per render. Not catastrophic but wasteful. |
| P2 | No list virtualization | MEDIUM | 359 | 50 insight cards rendered unconditionally. Fine for now, scales poorly. |
| P3 | `filteredInsights` recomputed every render | LOW | 250 | Should be `useMemo` with `[insights, typeFilter]` deps |
| P4 | No debounce on trigger button | LOW | 233 | Backend has MIN_RUN_GAP_MS but UI should also debounce to prevent queue buildup |
| P5 | Three parallel IPC calls on mount | LOW | 154-158 | `Promise.all([getInsights, getHypotheses, getStats])` -- correct pattern, efficient |

### Code Organization

| # | Issue | Severity | Line(s) | Detail |
|---|-------|----------|---------|--------|
| O1 | Helpers at top, component in middle, sub-component at bottom | LOW | 1-127, 128-700, 702-713 | Standard pattern but the component block is too large. |
| O2 | `SectionLabel` is the only extracted sub-component | LOW | 704-713 | One tiny helper. The 570-line component body needs more decomposition. |
| O3 | No constants file for TYPE_CONFIG / HYP_STATUS | TRIVIAL | 91-106 | Fine inline for a single-use view, but these could be shared with dashboard MemoryExplorer. |

### Event Cleanup

| # | Issue | Severity | Line(s) | Detail |
|---|-------|----------|---------|--------|
| E1 | IPC subscriptions properly cleaned up | GOOD | 197-229 | `disposers` array with proper cleanup in useEffect return. Correct pattern. |
| E2 | mountedRef correctly reset on unmount | GOOD | 190-193 | Prevents state updates after unmount. |
| E3 | No AbortController for async operations | LOW | 154-158, 237-247 | Promise.all and trigger don't use AbortController. If component unmounts mid-flight, mountedRef guards state but doesn't cancel the IPC call. |

---

## Summary Scorecard

| Category | Score | Key Finding |
|----------|-------|-------------|
| **Data Integrity** | 9/10 | All data flows are REAL. No stubs, no mocks, no placeholder data. Insights come from actual Claude analysis. Minor: empty-state message has wrong interval. |
| **Interface Design** | 6/10 | Functional but dense. Missing page heading, no pagination, no keyboard nav, accessibility gaps. Solid design-system adherence otherwise. |
| **Modernization** | 5/10 | Monolithic 570-line component with 60+ inline styles and IIFE render patterns. Needs extraction into hooks + sub-components. TypeScript could be stronger with shared types. |
| **Overall** | 7/10 | Architecturally sound, data fully wired, but the component is a maintenance liability in its current form. Decomposition + a11y pass would bring it to production-quality. |
