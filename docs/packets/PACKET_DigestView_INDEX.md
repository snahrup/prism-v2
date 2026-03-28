# PACKET INDEX: DigestView

**Source Audit**: `docs/audits/AUDIT-DigestView.md`
**Date**: 2026-03-25

---

## Packet Sequence

Execute in order. Each packet is self-contained and testable.

---

### PACKET 1: Foundation Fixes

**Goal**: Eliminate bugs, dead code, and data flow issues before touching UI.
**Effort**: Small (1-2 hours)
**Files**: `src/renderer/hooks/useDigest.ts`, `src/renderer/views/DigestView.tsx`

| # | Task | Audit Ref | Details |
|---|---|---|---|
| 1.1 | Fix duplicate digest delivery | T2 | In `generateDigest()`, after the manual `digest:generate` IPC call succeeds, set a flag (e.g., `manualDigestPendingRef`) that the `onComplete` listener checks. If the flag is set when `onComplete` fires, skip the duplicate `setDigestText` + `addSuggestion` call. Clear the flag after. |
| 1.2 | Fix redundant Export button ternary | T5 | Line 82: change `background: digestText ? 'var(--bg-tertiary)' : 'var(--bg-tertiary)'` to just `background: 'var(--bg-tertiary)'`. |
| 1.3 | Fix setTimeout leak | T12 | Store the timeout ID in a ref. Clear it in the useEffect cleanup for `runBackgroundDigest`, or in a dedicated cleanup effect. |
| 1.4 | Remove dead code or wire it up | T3, T4 | Either: (a) remove `syncToNotion`, `bgDigestStatus`, `isSyncing` from the hook return if no consumer is planned, OR (b) keep them and wire to UI in Packet 2. Recommend option (b). |
| 1.5 | Fix pipeline key stability | T11 | Add a `id` field to `PipelineStep` (e.g., `step-0`, `step-1`, `step-2`) and use it as the React key instead of array index. |
| 1.6 | Improve IPC response typing | TS1, TS2 | Import `DigestResult` from `@core/agents/summary-agent` (or re-export from shared types). Type the `onComplete` callback data and `generate` return value properly instead of using `as unknown` casts. |

**Verification**: Manual digest generation produces a single notification. Export button renders identically. No console warnings about unmounted state updates.

---

### PACKET 2: UI Enhancements

**Goal**: Add missing UI features identified in the audit. Improve user experience.
**Effort**: Medium (2-3 hours)
**Files**: `src/renderer/views/DigestView.tsx`, `src/renderer/hooks/useDigest.ts`
**Depends on**: Packet 1

| # | Task | Audit Ref | Details |
|---|---|---|---|
| 2.1 | Add copy feedback | T7 | After `navigator.clipboard.writeText()`, show a brief "Copied!" indicator. Options: (a) swap button text for 2s, (b) toast notification, (c) checkmark icon. Keep it lightweight -- option (a) is simplest. |
| 2.2 | Add "Regenerate" button | Pass 2 | Add a button next to Copy/Export that calls `generateDigest()`. Disabled while `isDigesting`. Only visible when `digestText` exists. |
| 2.3 | Add digest timestamp | Pass 2 | Display when the digest was generated. Store `digestGeneratedAt` in useDigest state, set it when `digestText` is populated. Show as relative time ("Generated 5 min ago") below the header. |
| 2.4 | Add Notion sync button | T3 | Wire `syncToNotion` from useDigest to a "Sync to Notion" button in the header. Show `isSyncing` state. Only visible when Notion is configured (check `window.prism.settings.get()`). |
| 2.5 | Auto-hide pipeline on completion | Pass 2 | After all steps are `done` or `failed`, fade out the pipeline section after 3s. Use a simple opacity transition + `setTimeout`. |
| 2.6 | Add background digest status indicator | T4 | Show `bgDigestStatus` as a subtle badge or pill in the header area when a background digest ran (e.g., "Auto-digest: 2 min ago"). |

**Verification**: Copy shows feedback. Regenerate works. Timestamp updates. Notion sync button appears when configured. Pipeline auto-hides.

---

### PACKET 3: Accessibility

**Goal**: Make the view usable with screen readers and keyboard navigation.
**Effort**: Small (1 hour)
**Files**: `src/renderer/views/DigestView.tsx`
**Depends on**: Packet 2

| # | Task | Audit Ref | Details |
|---|---|---|---|
| 3.1 | Add ARIA labels to buttons | A1 | `aria-label="Go back"`, `aria-label="Copy digest to clipboard"`, `aria-label="Export digest as markdown"` |
| 3.2 | Add live region for status | A2 | Wrap loading/empty states in `<div role="status" aria-live="polite">` |
| 3.3 | Add text alternatives for pipeline dots | A3 | Add `aria-label` to each pipeline step row: `aria-label="${step.label}: ${step.status}"`. Add `role="list"` to pipeline container. |
| 3.4 | Announce copy success | A4 | Use an `aria-live="assertive"` region to announce "Digest copied to clipboard" |
| 3.5 | Add landmark for digest content | A6 | Wrap digest card in `<article role="article" aria-label="Session digest">` |
| 3.6 | Add keyboard shortcuts | A5 | `Ctrl+C` for copy (when view is focused), `Ctrl+E` for export. Register via `useEffect` with `keydown` listener. |

**Verification**: Navigate entire view with Tab key. VoiceOver/NVDA announces all status changes. Pipeline status is audible.

---

### PACKET 4: Modernization

**Goal**: Improve code quality, types, and performance without changing behavior.
**Effort**: Small-Medium (1-2 hours)
**Files**: `src/renderer/views/DigestView.tsx`, `src/renderer/hooks/useDigest.ts`
**Depends on**: Packet 1

| # | Task | Audit Ref | Details |
|---|---|---|---|
| 4.1 | Remove redundant default export | M5 | DigestView.tsx L165: remove `export default DigestView;`. ViewRouter already imports the named export. Verify the lazy import in ViewRouter still works (L17 uses `.then(m => ({ default: m.DigestView }))`). |
| 4.2 | Memoize markdown rendering | P1 | Wrap `renderMarkdown(digestText)` in `useMemo` with `[digestText]` dependency. Only matters for large digests but is trivial to add. |
| 4.3 | Pre-compute transcript count | P4 | Pass `finalTranscriptCount` as a number prop instead of the full `transcript` array. Compute in App.tsx or ViewRouter. Removes need for DigestView to import `TranscriptEntry` type. |
| 4.4 | Consider hook decomposition | O2 | If useDigest grows further, split into: `useDigestPipeline` (manual generation + pipeline state), `useBackgroundDigest` (auto-digest interval), `useDigestSync` (Notion sync). Not urgent at 217 LOC. |
| 4.5 | Add discriminated union for view state | M2 | Optional: refactor Props to `{ status: 'idle', transcriptCount: number } \| { status: 'generating', pipeline: PipelineStep[] } \| { status: 'complete', text: string, pipeline: PipelineStep[] }`. Makes impossible states unrepresentable. |

**Verification**: No behavioral changes. TypeScript compiles cleanly. Lazy loading still works.

---

## Priority Matrix

| Packet | Impact | Effort | Priority |
|---|---|---|---|
| 1 - Foundation | High (correctness) | Small | **P0 -- Do first** |
| 2 - UI | High (usability) | Medium | **P1 -- Do next** |
| 3 - Accessibility | Medium (compliance) | Small | **P2 -- Schedule** |
| 4 - Modernization | Low (quality) | Small | **P3 -- Opportunistic** |
