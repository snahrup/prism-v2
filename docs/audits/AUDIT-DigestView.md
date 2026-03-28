# AUDIT: DigestView

**Target**: `src/renderer/views/DigestView.tsx` + `src/renderer/hooks/useDigest.ts`
**Date**: 2026-03-25
**Auditor**: Claude Opus 4.6

---

## Architecture Chain

```
DigestView.tsx (166 LOC, presentational)
  Props fed by App.tsx (L149-159, L362-365)
    useDigest.ts (217 LOC, hook)
      window.prism.digest.generate() -> IPC 'digest:generate'
        -> ipc-bridge.ts L208 -> SummaryAgent.generateDigest()
          -> Returns DigestResult (with rawText field)
          -> Posts 'digest-report' to bus
      window.prism.digest.onComplete() -> IPC 'digest:complete'
        -> ipc-bridge.ts L1188-1198: bus listener forwards digest-report
      window.prism.blocks.getAll() -> IPC 'blocks:getAll'
      window.prism.chat.send() -> IPC 'chat:send' (Notion sync path)
    useListening.ts (transcript source)
    useAnalyst.ts (suggestions source)
```

---

## PASS 1: TRUTH AUDIT

### Data Flow Classification

| Data Source | Flow | Classification | Notes |
|---|---|---|---|
| `digestText` (prop) | useDigest state -> App -> ViewRouter -> DigestView | **REAL** | Fed by `digest:generate` IPC + `digest:complete` event |
| `isDigesting` (prop) | useDigest state -> App -> ViewRouter -> DigestView | **REAL** | Set/cleared around generate call |
| `transcript` (prop) | useListening state -> App -> ViewRouter -> DigestView | **REAL** | Only used for `.filter(e => e.isFinal).length` count display |
| `pipeline` (prop) | useDigest state -> App -> ViewRouter -> DigestView | **REAL** | 3-step pipeline with live status updates |
| `onBack` (prop) | App.tsx L186-188 callback -> `setView('listening')` | **REAL** | Simple navigation |
| `window.prism.digest.generate()` | IPC -> SummaryAgent.generateDigest() | **REAL** | Writes blocks, queries Claude, posts bus report |
| `window.prism.digest.onComplete()` | IPC event from bus listener | **REAL** | Dual-path: manual generate AND bus-forwarded digest-report |
| `window.prism.blocks.getAll()` | IPC -> memoryBlocks.readAllBlocks() | **REAL** | Used in pipeline step 3 (context reload) |
| `syncToNotion` (useDigest) | Sends chat message with directive prefix | **PARTIAL** | Exists in hook but **never exposed to DigestView** |
| `bgDigestStatus` (useDigest) | Background digest status | **PARTIAL** | Exists in hook but **never exposed to DigestView** |
| `isSyncing` (useDigest) | Notion sync busy flag | **PARTIAL** | Exists in hook but **never exposed to DigestView** |

### Findings

| # | Severity | Line(s) | File | Finding |
|---|---|---|---|---|
| T1 | **MEDIUM** | useDigest:97-115 | useDigest.ts | **Response shape mismatch**: IPC returns `{ success, response: DigestResult \| null }`. `DigestResult` has a `rawText` field (summary-agent.ts L25). The hook correctly handles `r.response.rawText` (L112-113). However, when `generateDigest()` returns `null` (failure), the IPC bridge returns `{ success: false, error: msg }` via the catch block AND broadcasts `digest:complete` with `{ error }`. This means the hook's try block receives `{ success: false, error }` which has no `response` property -- so `digest` stays empty string, which is correct but the error message is silently swallowed. The only error path that works is the catch block (L136-141). |
| T2 | **MEDIUM** | useDigest:54-56 | useDigest.ts | **Duplicate digest delivery**: When `digest:generate` is called manually, the result is set in the try block (L116). Then the bus-forwarded `digest:complete` event fires (ipc-bridge L1188-1198) which ALSO sets digestText via the `onComplete` listener (L54-66). This causes a double-set of `digestText` -- harmless but wasteful. The `onComplete` handler also calls `addSuggestion('Digest generated successfully.')` on the second delivery, creating a duplicate notification. |
| T3 | **LOW** | useDigest:192-206 | useDigest.ts | **Dead code**: `syncToNotion()` is defined in the hook and returned but **never consumed** by App.tsx or DigestView.tsx. No UI element triggers it. Similarly `bgDigestStatus` and `isSyncing` are returned but unused by any consumer. |
| T4 | **LOW** | useDigest:41-43 | useDigest.ts | **Unused state**: `bgDigestStatus` is set by `runBackgroundDigest` but never read by any view component. |
| T5 | **LOW** | DigestView:82 | DigestView.tsx | **Redundant ternary**: `background: digestText ? 'var(--bg-tertiary)' : 'var(--bg-tertiary)'` -- both branches are identical. The Export button background doesn't change based on `digestText`. |
| T6 | **LOW** | DigestView:142 | DigestView.tsx | **XSS surface via dangerouslySetInnerHTML**: `renderMarkdown(digestText)` is used. The markdown renderer does call `escapeHtml()` on raw lines before processing, so this is safe as long as the digest comes from the Claude API (which it does). Low risk but worth noting. |
| T7 | **INFO** | DigestView:21-23 | DigestView.tsx | **No clipboard feedback**: `handleCopyDigest` writes to clipboard but provides no visual confirmation to the user. |
| T8 | **INFO** | DigestView:25-33 | DigestView.tsx | **Export creates and clicks anchor**: This is the standard browser download pattern. Works in Electron but creates a transient DOM element. No cleanup issue since `URL.revokeObjectURL` is called. |
| T9 | **INFO** | useDigest:99-100 | useDigest.ts | **Transcript truncation**: Manual digest truncates to 8000 chars, background digest to 6000 chars. These limits are arbitrary and undocumented. The IPC bridge appends to existing block content (L216-218), so multiple calls accumulate. |
| T10 | **INFO** | useDigest:176-189 | useDigest.ts | **Auto-digest interval logic**: Checks every 120s. Runs if 30+ min since last OR 100+ new entries. But the `finalCount < 10` guard (L182) means it never runs with fewer than 10 final transcript entries. This is reasonable. |
| T11 | **MEDIUM** | DigestView:94 | DigestView.tsx | **Missing key stability**: Pipeline steps use array index as key (`key={i}`). Since steps are re-created on every update (L78 `[...steps]`), this works but violates React best practices. |
| T12 | **LOW** | useDigest:164-166 | useDigest.ts | **setTimeout cleanup**: The 15s auto-clear timeout for `bgDigestStatus` is not cleaned up on unmount. If the component unmounts before the timeout fires, it will attempt a state update on an unmounted component. |

### Missing Features (visible in hook but absent from view)

1. **Notion sync button** -- `syncToNotion()` exists but no UI trigger
2. **Background digest status indicator** -- `bgDigestStatus` tracked but not displayed
3. **Session archive retrieval** -- `sessions.list/get` in preload but DigestView doesn't load past digests

---

## PASS 2: INTERFACE DESIGN

### Visual Hierarchy Assessment

| Aspect | Rating | Notes |
|---|---|---|
| **Information density** | Low | View has 3 states (empty, loading, content) but each is sparse |
| **Header** | Good | Clean back/copy/export toolbar. Proper disabled states. |
| **Pipeline progress** | Good | Status dots with labels work well. Uses design system `agent-dot` classes correctly. |
| **Empty state** | Adequate | Shows transcript entry count. Message could be more actionable. |
| **Loading state** | Minimal | Just italic "Generating digest..." text. No progress indicator beyond pipeline steps. |
| **Content rendering** | Good | Uses `prism-card` + `ai-text` classes. Markdown renders in serif font per design system. |

### Design System Compliance

| Element | Compliant? | Issue |
|---|---|---|
| Grid background | Yes | `prism-grid-bg` class applied to root |
| Typography | Yes | `ui-text`, `ai-text`, `mono-text` classes used correctly |
| Card styling | Yes | `prism-card` wrapper for digest content |
| Agent dots | Yes | `agent-dot` with `healthy`/`degraded`/`unhealthy`/`stopped` states |
| Spacing | Yes | Uses `var(--space-*)` custom properties throughout |
| Colors | Yes | Uses `var(--text-*)`, `var(--bg-*)`, `var(--accent-*)` tokens |
| Buttons | Partial | Inline styles instead of reusable button component. Consistent with other views but could be extracted. |
| Border radius | Yes | Uses `var(--radius-sm)` |

### Accessibility Issues

| # | Issue | Location |
|---|---|---|
| A1 | No `aria-label` on Back, Copy, Export buttons | L49, L65, L79 |
| A2 | No `role="status"` or `aria-live` on loading/empty states | L129-135, L146-158 |
| A3 | Pipeline step status conveyed only by color (agent-dot) -- no text alternative for screen readers | L101-105 |
| A4 | Copy success not announced to assistive technology | L21-23 |
| A5 | No keyboard shortcut for common actions (copy, export) | Throughout |
| A6 | `dangerouslySetInnerHTML` content not in a landmark region | L142 |

### Interaction Gaps

1. **No "Regenerate" button** -- user must navigate away and back to trigger a new digest
2. **No loading skeleton** -- just italic text during generation
3. **No timestamp** -- digest shows content but not when it was generated
4. **No expandable sections** -- long digests have no collapsible structure
5. **Pipeline doesn't auto-hide** -- stays visible even after completion

---

## PASS 3: MODERNIZATION

### React Patterns

| # | Issue | Recommendation |
|---|---|---|
| M1 | Component uses inline styles exclusively (no CSS modules or Tailwind utilities) | Consistent with codebase convention. The project uses Tailwind v4 but views use inline styles. No change needed unless migrating all views. |
| M2 | Props interface is clean but could use discriminated union for states | `{ status: 'idle' } \| { status: 'generating', pipeline } \| { status: 'complete', text }` would eliminate impossible state combinations |
| M3 | `useCallback` dependencies correct | Both `handleCopyDigest` and `handleExportMd` depend only on `digestText` |
| M4 | No `useMemo` needed -- render logic is lightweight | Correct |
| M5 | Named export + default export (L163, L165) | Redundant. ViewRouter imports the named export via lazy (L17). The default export is unused. |

### TypeScript

| # | Issue | Recommendation |
|---|---|---|
| TS1 | `useDigest.ts:54` casts `data as unknown` then manually narrows with `as { digest?: string; ... }` | Should type the IPC event properly in global.d.ts |
| TS2 | `useDigest.ts:109` uses `as { response?: ... }` cast | Should import `DigestResult` from summary-agent and type the IPC response |
| TS3 | DigestView properly imports `PipelineStep` type from hook | Good |

### Performance

| # | Issue | Impact |
|---|---|---|
| P1 | `renderMarkdown(digestText)` called on every render | Low -- only re-renders when digestText changes. Could `useMemo` if digests are large. |
| P2 | Pipeline `[...steps]` spread creates new array on every update | Negligible -- only during active generation |
| P3 | Lazy-loaded via `React.lazy` in ViewRouter | Good -- not loaded until needed |
| P4 | `transcript.filter(e => e.isFinal).length` computed on every render | Low impact but could be memoized or passed as a pre-computed prop |

### Code Organization

| # | Issue | Recommendation |
|---|---|---|
| O1 | View is clean and focused (166 LOC) | Good size |
| O2 | Hook is larger (217 LOC) with multiple concerns: manual digest, background digest, Notion sync, pipeline | Could split into `useDigestPipeline` + `useBackgroundDigest` + `useDigestSync` |
| O3 | No test file exists | Should have unit tests for pipeline state machine and response parsing |

### Event/Subscription Cleanup

| # | Issue | Status |
|---|---|---|
| E1 | `onComplete` listener in useDigest L53-67 | **Properly cleaned up** via returned disposer in useEffect cleanup |
| E2 | Auto-digest interval in useDigest L176-189 | **Properly cleaned up** via `clearInterval` in useEffect cleanup |
| E3 | `bgDigestStatus` setTimeout L164-166 | **NOT cleaned up** on unmount -- potential state update on unmounted component |

---

## Summary

**Overall Health**: GOOD -- the view is clean, focused, and correctly wired. The data flows are real (not stubbed). Main issues are:

1. **Duplicate digest delivery** (T2) -- manual generate + bus event both fire, causing double state set
2. **Dead code** (T3/T4) -- `syncToNotion`, `bgDigestStatus`, `isSyncing` returned from hook but never used
3. **Missing UI features** -- no regenerate button, no Notion sync UI, no timestamp, no copy feedback
4. **Accessibility** -- no ARIA labels, no screen reader support for status changes
5. **Minor cleanup** -- redundant ternary (T5), setTimeout leak (T12), index keys (T11)
