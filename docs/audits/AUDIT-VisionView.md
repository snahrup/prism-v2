# AUDIT: VisionView.tsx

**File**: `src/renderer/views/VisionView.tsx` (360 lines)
**Date**: 2026-03-25
**Auditor**: 3-pass (Truth / Interface / Modernization)

---

## Architecture Chain

```
VisionView.tsx (renderer)
  -> window.prism.vision.getStatus()   -> ipcRenderer.invoke('vision:status')
  -> window.prism.vision.captureNow()  -> ipcRenderer.invoke('vision:captureNow')
  -> window.prism.vision.onCapture()   -> ipcRenderer.on('vision:capture')
  -> window.prism.vision.toggle()      -> ipcRenderer.invoke('vision:toggle')  [NOT USED IN VIEW]

IPC Bridge (src/main/ipc-bridge.ts)
  vision:status    -> { capturing: !!agents.vision.previousCapture, lastCapture }
  vision:captureNow -> agents.vision.captureAndAnalyze() -> { success, capture }
  vision:capture   -> broadcast from bus listener when vision report arrives

VisionAgent (src/core/agents/vision-agent.ts)
  -> ScreenshotService.captureAll()  -> ElectronScreenshotService (vision-bridge.ts)
  -> OCRService.extractText()        -> ClaudeVisionOCR (screenshot.ts)
  -> ClaudeVisionClient.analyzeImage() -> OpenAI gpt-4o-mini (NOT Claude)
  -> Returns VisionCapture { id, timestamp, monitors[], analysis? }

VisionMonitorCapture (shared/agent-types.ts)
  { monitorIndex, width, height, screenshotPath, thumbnailDataUrl?, ocrText, activeWindow }
```

---

## PASS 1: TRUTH AUDIT

| # | Line(s) | Item | Classification | Detail |
|---|---------|------|----------------|--------|
| T1 | 9-15 | Local `VisionAnalysis` interface | **MISMATCHED** | Duplicates `VisionAnalysis` from `shared/agent-types.ts` but not imported. If the shared type ever changes (e.g., adding fields), this local copy silently drifts. |
| T2 | 17-26 | Local `VisionCapture` interface | **MISMATCHED** | Duplicates `VisionCapture` + `VisionMonitorCapture` from shared types. Local version adds `thumbnail?: string`, `apps?: string[]`, `ocrText?: string` which are computed fields not on the shared type. Should import the shared type and create a `VisionCaptureDisplay` extends type. |
| T3 | 66 | `thumbnailDataUrl` fix | **REAL (CORRECT)** | `r.monitors?.[0]?.thumbnailDataUrl || r.monitors?.[0]?.screenshotPath || undefined` -- The `thumbnailDataUrl` field was added to `VisionMonitorCapture` (line 146 agent-types.ts) and the VisionAgent sets it to `shot.dataUrl` (vision-agent.ts line 285). This is correct and will produce real base64 data URLs. The `screenshotPath` fallback is always `''` so it correctly falls to `undefined`. |
| T4 | 73-84 | `getStatus()` response shape | **PARTIAL** | IPC returns `{ capturing: !!agents.vision.previousCapture, lastCapture }`. The `capturing` field is truthy when there's a previous capture, NOT when the periodic loop is running. `agents.vision.isRunning` would be the correct check. On first load with no captures yet, `capturing` is `false` even if the agent is actively running its 30s loop. |
| T5 | 41 | `visionActive` default `true` | **MISLEADING** | Defaults to `true` before any IPC call returns. The status text shows "Capturing every 30s" even if the agent hasn't started or is using mock services. Combined with T4, the status indicator is unreliable. |
| T6 | 143 | Status text "Capturing every 30s" | **HARDCODED** | The actual interval is `captureIntervalMs` (default 30s but configurable). This text should read from the status response, not be hardcoded. |
| T7 | 88-98 | `onCapture` subscription | **REAL** | Correctly subscribes to `vision:capture` IPC channel. The broadcast happens in ipc-bridge.ts line 1184 when a vision report arrives on the bus. |
| T8 | 101-123 | `captureNow()` handler | **REAL** | Correctly calls `vision:captureNow`, handles `{ success, capture, error }` shape from IPC. Deduplication at line 110 prevents double-add when bus report also fires. |
| T9 | 29 | `onBack` prop | **DEAD CODE** | Declared in Props, received by component, but never used anywhere in the JSX. No back button rendered. |
| T10 | 83 | `toggle()` | **UNUSED** | `window.prism.vision.toggle()` is defined in preload and wired in IPC but VisionView never calls it. No toggle control exposed to user. |
| T11 | 67 | `apps` derivation | **FRAGILE** | `r.analysis?.applications ?? undefined`. The analysis is `VisionAnalysis | string` locally (line 22), so if analysis is a string, `.applications` is undefined. However, the shared `VisionCapture.analysis` is typed as `VisionAnalysis` only (never string). The `| string` union is unnecessary dead code from an earlier iteration. |
| T12 | 62 | `activeWindow` from monitors[0] | **PARTIAL** | Only takes the first monitor's active window. Multi-monitor setups lose window info from secondary monitors. |
| T13 | 63-64 | OCR text concatenation | **REAL** | Correctly joins all monitors' OCR text with newlines. |
| T14 | 401-402 | IPC `vision:status` `capturing` field | **BUG** | `capturing: !!agents.vision.previousCapture` means "has ever captured", not "is currently capturing". After the agent stops, `previousCapture` persists so `capturing` stays `true`. |

---

## PASS 2: INTERFACE DESIGN

| # | Line(s) | Item | Severity | Detail |
|---|---------|------|----------|--------|
| I1 | 125-162 | Header layout | **Minor** | Title + description + controls on one row works well. Clean hierarchy. |
| I2 | 140-145 | Status indicator | **Medium** | The `agent-dot` + mono text is good design system usage. But the binary state ("Capturing every 30s" / "Initializing...") is insufficient. Should show: `Running (30s)`, `Paused`, `Error`, `No captures yet`. |
| I3 | 148-161 | Capture button | **Minor** | Good: disabled state, cursor change, opacity feedback. Missing: focus ring for keyboard navigation (a11y). No `aria-label`. |
| I4 | 164-172 | Error banner | **Good** | Clean error display with appropriate color treatment. Missing: dismiss button, auto-dismiss after timeout. |
| I5 | 177 | Left panel width | **Minor** | Fixed `16rem` (256px). On narrow windows this is too wide relative to detail panel. Should be responsive or collapsible. |
| I6 | 178-188 | Empty state | **Good** | Centered empty state with clear CTA. Uses `ai-text` correctly. |
| I7 | 190-245 | Capture list items | **Medium** | Font sizes are extremely small: timestamp at `0.625rem` (10px), OCR preview at `0.5625rem` (9px). Below WCAG minimum of 12px for body text. Accessibility concern. |
| I8 | 204-216 | Thumbnail in list | **Good** | 5rem height, cover fit, rounded corners. Will show real screenshots when `thumbnailDataUrl` is populated. |
| I9 | 233-242 | OCR preview truncation | **Good** | `-webkit-box` + `WebkitLineClamp: 2` with 120 char slice. Effective truncation. |
| I10 | 249 | Detail panel | **Minor** | Uses `prism-panel` + Tailwind utility classes (`flex-1 min-h-0 overflow-y-auto`). Mixing className and style prop patterns. |
| I11 | 250-258 | Empty detail state | **Good** | Appropriate placeholder text. |
| I12 | 262-273 | Full-size capture image | **Good** | Full width, border radius, cover. Will display correctly with base64 data URLs. |
| I13 | 276-285 | Meta row | **Good** | Timestamp + active window + apps in a wrapping flex row. Clean. |
| I14 | 288-335 | Analysis section | **Good** | Handles both string and object analysis types. Shows contextSummary, application pills, entities, change, confidence. Well-structured. |
| I15 | 291-293 | Section headers | **Minor** | `0.5625rem` (9px) uppercase headers are very small. Readability concern, especially on high-DPI displays. |
| I16 | 307-315 | Application pills | **Good** | Accent-colored pills with mono font. Good visual treatment for tag-like data. |
| I17 | 338-353 | OCR text block | **Good** | Monospace, pre-wrap, max-height with scroll. Appropriate for raw text data. |
| I18 | -- | No loading skeleton | **Medium** | Initial load shows nothing while `getStatus()` resolves. Should show a loading skeleton or spinner for the initial data fetch. |
| I19 | -- | No keyboard navigation | **Medium** | Capture list items are `<button>` elements (good) but no visible focus indicators. No keyboard shortcut for "Capture Now". |
| I20 | -- | No responsive breakpoints | **Minor** | Two-panel layout has no collapse behavior for narrow viewports. Left panel at 16rem will eat 50%+ of space on small Electron windows. |
| I21 | -- | No dark/light mode handling | **Info** | Claude Cowork is dark-only by design. CSS variables handle this correctly. Not an issue. |

---

## PASS 3: MODERNIZATION

| # | Line(s) | Item | Severity | Detail |
|---|---------|------|----------|--------|
| M1 | 9-26 | Duplicate type definitions | **High** | Types should be imported from `shared/agent-types.ts`. The component defines its own `VisionAnalysis` and `VisionCapture` that shadow the shared types. Create a `VisionCaptureDisplay` interface that extends the shared type with UI-specific fields (`thumbnail`, `apps`, flattened `ocrText`). |
| M2 | 57-68 | `normalizeCapture` with `any` | **Medium** | The function takes `any` and builds a local shape. Should accept the shared `VisionCapture` type and use a proper transform function. |
| M3 | 73 | `getStatus()` return cast to `unknown` | **Medium** | `status as { capturing?: boolean; lastCapture?: any }` -- Should define a proper `VisionStatusResponse` type (already exists in `shared/api-types.ts` line 187). |
| M4 | 105 | `captureNow()` return cast | **Medium** | `result as { success?: boolean; capture?: any; error?: string }` -- Same as M3, use typed response. |
| M5 | 125-358 | Inline styles everywhere | **Medium** | 230+ lines of inline `style={{}}` objects. These are re-created every render. Should extract to CSS classes or at minimum `useMemo`-ized style objects. The component uses Claude Cowork CSS classes already (`prism-grid-bg`, `prism-card`, `prism-panel`) but most styling is inline. |
| M6 | 32-38 | `timeAgo` utility | **Low** | Could use a shared date utility. Simple enough that it's fine standalone, but duplicated patterns exist in other views. |
| M7 | 46-51 | `mountedRef` pattern | **Low** | Standard async-safety pattern. In React 18+, `useEffect` cleanup + `cancelled` flag (already used at line 72) is sufficient. The `mountedRef` at line 46 is redundant with the `cancelled` local at line 72 for the first effect but is used by the callback effects. Acceptable but slightly over-defensive. |
| M8 | 22 | `analysis?: VisionAnalysis | string` | **Low** | The `| string` union is dead code. The backend never returns analysis as a string. The rendering code at lines 294-299 handles the string case defensively, but it's unreachable. |
| M9 | -- | No error boundary integration | **Low** | Parent `ViewErrorBoundary` in ViewRouter catches render errors, but the component swallows all async errors silently (`.catch(() => {})` at line 82). Should at minimum log or surface these. |
| M10 | -- | No data refresh mechanism | **Low** | Initial load is fire-once. If the vision agent restarts or the IPC connection drops, the view has no way to re-fetch status. A periodic poll or reconnect mechanism would improve resilience. |
| M11 | 91-94 | Captures capped at 50 | **Info** | `.slice(0, 50)` is appropriate for in-memory display list. No pagination needed for this use case. |
| M12 | 249 | Mixed className + Tailwind | **Low** | `className="prism-panel flex-1 min-h-0 overflow-y-auto"` mixes design system classes with Tailwind utilities. This works but is inconsistent with the rest of the component which uses inline styles. Pick one approach. |
| M13 | -- | No React.memo or virtualization | **Info** | With max 50 items and simple rendering, virtualization is unnecessary. `React.memo` on list items could help if re-renders become expensive with large thumbnails. |

---

## Summary

**Overall Assessment**: Functionally solid with one notable bug and several type-safety gaps.

### Critical Issues
1. **T4/T14**: `vision:status` `capturing` field is semantically wrong -- reports "has captured before" not "is actively running". Fix in `ipc-bridge.ts`.
2. **T5**: Default `visionActive = true` displays misleading status before data loads.

### High Priority
3. **M1/T1/T2**: Duplicate type definitions drift risk. Import from shared types.
4. **T9**: Dead `onBack` prop -- either use it (add back button) or remove it.
5. **T10**: No toggle control exposed. Vision agent can be toggled via IPC but user has no UI to do it.

### Medium Priority
6. **I7/I15**: Font sizes below WCAG minimum (9-10px). Increase to 11-12px minimum.
7. **M5**: Inline styles create unnecessary object allocations. Extract to CSS.
8. **I18**: No loading state on initial fetch.
9. **I19**: Missing focus indicators and keyboard shortcuts.
10. **M2/M3/M4**: `any` casts where typed alternatives exist.
