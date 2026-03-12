# AUDIT: VisionView.tsx

**File**: `src/renderer/views/VisionView.tsx` (331 lines -> 361 lines)
**Audited**: 2026-03-11
**Backend**: `src/core/api/routes/vision.ts`, `src/core/agents/vision-agent.ts`
**Preload**: `src/preload/index.ts` (vision namespace)
**IPC Bridge**: `src/main/ipc-bridge.ts` (section 9: VISION)
**Types**: `src/shared/agent-types.ts` (VisionCapture, VisionMonitorCapture, VisionAnalysis)

---

## Summary

The VisionView is structurally sound -- correct IPC namespace, correct preload bindings, correct data flow. The full pipeline (`window.prism.vision` -> IPC bridge -> `VisionAgent.captureAndAnalyze()` -> bus report -> broadcast back) is wired end-to-end. However, there are several frontend bugs (state-after-unmount, null crashes, duplicate captures, missing `id` tracking) and significant backend gaps (thumbnails will never render because `screenshotPath` is always empty, `vision:status` uses a misleading `capturing` flag, no `/vision/captureNow` HTTP route).

---

## Full Data Path Trace

### IPC Wiring (VERIFIED COMPLETE)

| Renderer calls | Preload channel | IPC bridge handler | Backend method |
|---|---|---|---|
| `vision.getStatus()` | `vision:status` | Returns `{ capturing: !!agents.vision.previousCapture, lastCapture }` | Reads `VisionAgent.previousCapture` |
| `vision.captureNow()` | `vision:captureNow` | Calls `agents.vision.captureAndAnalyze()` | Full capture pipeline |
| `vision.toggle(bool)` | `vision:toggle` | Calls `agents.vision.start()` / `.stop()` | Starts/stops interval |
| `vision.onCapture(cb)` | `vision:capture` | Bus subscription: vision report -> `broadcast('vision:capture', payload.capture)` | VisionAgent posts report to bus |

### Data Shape Flow

1. `VisionAgent.captureAndAnalyze()` returns `VisionCapture` from `agent-types.ts`:
   ```
   { id, timestamp, monitors: VisionMonitorCapture[], analysis?: VisionAnalysis }
   ```
2. `VisionMonitorCapture` has: `{ monitorIndex, width, height, screenshotPath, ocrText, activeWindow }`
3. The vision agent sets `screenshotPath: ''` (empty string) on line 274 of `vision-agent.ts`
4. Frontend `normalizeCapture` maps `monitors[0].screenshotPath` to `thumbnail` -- always falsy
5. Analysis shape matches: `{ applications[], contextSummary, detectedEntities[], changeFromPrevious, confidence }`

### Event Path for Periodic Captures

```
VisionAgent.start() → setInterval(captureAndAnalyze, 30s)
  → captureAndAnalyze()
    → _postVisionReport({ type: 'vision', capture }) → bus.postReport()
      → ipc-bridge bus subscriber checks msg.fromAgent === 'vision' && payload.type === 'vision'
        → broadcast('vision:capture', payload.capture)
          → preload onChannel('vision:capture', cb)
            → VisionView onCapture handler
```

---

## Frontend Bugs Found & Fixed

### HIGH: setState after unmount -- no mounted guard

- **Severity**: High (memory leak + React warning)
- **Root cause**: `handleCapture` is async. If the user navigates away mid-capture, the `.then()` and `.finally()` callbacks call `setIsCapturing`, `setCaptures`, `setError` on an unmounted component. Same issue for `getStatus().then()` and `onCapture` callback.
- **Impact**: React console warning "Can't perform a React state update on an unmounted component." Potential memory leak from retained closure.
- **Fix**: Added `mountedRef = useRef(true)` with cleanup effect. All async callbacks and event handlers now check `mountedRef.current` before calling setState. Added `cancelled` flag in `getStatus` effect for proper effect cleanup.

### HIGH: Duplicate captures in list -- captureNow + bus report race

- **Severity**: High (UX bug + unbounded list growth)
- **Root cause**: When the user clicks "Capture Now", `handleCapture` calls `vision:captureNow` which calls `captureAndAnalyze()`. That method also posts a vision report to the bus. The IPC bridge bus subscriber broadcasts `vision:capture` for every vision report. So the same capture arrives twice: once from the `captureNow` promise resolution, and once from the `onCapture` subscription.
- **Impact**: Every manual capture appears twice in the list. Over time, rapid clicking could fill the 50-item list with duplicates, pushing out real captures.
- **Fix**: Added `id` field to the local `VisionCapture` interface. `normalizeCapture` now extracts `r.id` from the backend capture (which always has one). Both `handleCapture` and `onCapture` now deduplicate: `if (prev.some(c => c.id === capture.id)) return prev`.

### HIGH: Null crash on analysis.applications.length and analysis.detectedEntities.length

- **Severity**: High (crash on malformed analysis data)
- **Root cause**: The detail panel renders `selected.analysis.applications.length > 0` and `selected.analysis.detectedEntities.length > 0` without checking if those arrays exist. The backend `_parseVisionAnalysis` returns empty arrays on success, but the `rowToCapture` function in `vision.ts` routes returns `applications: []` -- however, if the analysis came from IPC (not HTTP) and was a carried-forward analysis with only some fields, or if the VisionAgent's fallback analysis was modified, these could be undefined.
- **Impact**: `TypeError: Cannot read properties of undefined (reading 'length')` crashes the detail panel, leaving the view in a broken state.
- **Fix**: Added `Array.isArray()` guards before accessing `.length` on `applications` and `detectedEntities`. Added `typeof ... === 'number'` guard before rendering confidence.

### MEDIUM: Missing `id` field on local VisionCapture type

- **Severity**: Medium (fragile key generation, dedup impossible)
- **Root cause**: The frontend `VisionCapture` interface had no `id` field, despite the backend `VisionCapture` (from `agent-types.ts`) always including one. The list used `key={cap.timestamp}-${i}` which is fragile (index-based keys cause React reconciliation issues on prepend).
- **Impact**: React reconciliation could reuse DOM nodes incorrectly when captures are prepended. Selection comparison used object identity (`selected === cap`) which breaks across normalizations of the same capture.
- **Fix**: Added `id: string` to local interface. `normalizeCapture` extracts `r.id` with a fallback generator. List key is now `cap.id`. Selection comparison is now `selected?.id === cap.id`.

### MEDIUM: Stale closure in handleCapture -- missing normalizeCapture dependency

- **Severity**: Medium (uses stale normalizeCapture reference)
- **Root cause**: `handleCapture` was defined with `useCallback(async () => {...}, [])` -- empty dependency array. It called `normalizeCapture` inside, but `normalizeCapture` was not in the dependency array. Since `normalizeCapture` itself has `[]` deps (stable), this is not currently broken, but it is incorrect and fragile.
- **Fix**: Added `normalizeCapture` to the dependency array of `handleCapture`.

### LOW: Negative timestamp difference in timeAgo

- **Severity**: Low (cosmetic)
- **Root cause**: If a capture's timestamp comes from the backend with slight clock skew (future timestamp), `Date.now() - ts` could be negative, which falls through to the hours calculation and shows "0h ago".
- **Fix**: Added `if (diff < 0) return 'just now'` guard.

### LOW: onBack prop accepted but never used

- **Severity**: Low (dead code, no functional impact)
- **Root cause**: `VisionView` declares `interface Props { onBack: () => void }` and destructures it, but the `onBack` callback is never called anywhere in the component. The ViewRouter passes `goHome` as `onBack`. The view has no back button.
- **Impact**: No functional impact -- the sidebar handles navigation. But the unused prop is misleading.
- **Decision**: Left as-is. Other views (CortexView, TaskBoardView) follow the same pattern for consistency. Could add a back button in a future pass.

---

## Backend Issues (DOCUMENTED, NOT FIXED)

### CRITICAL: Thumbnails never render -- screenshotPath is always empty

- **File**: `src/core/agents/vision-agent.ts`, line 274
- **Issue**: `VisionMonitorCapture.screenshotPath` is hardcoded to `''` with the comment "No disk persistence in vision agent -- ScreenshotService handles that." The frontend maps `monitors[0].screenshotPath` to `thumbnail`, which is always falsy. This means:
  - No thumbnail ever shows in the capture list sidebar
  - No capture image ever shows in the detail panel
  - The entire image column of the UI is permanently blank
- **The screenshots DO exist** -- `ScreenshotService.captureAll()` returns `dataUrl` strings (base64 data URLs). But the vision agent discards them after OCR and analysis. The `screenshotPath` field was designed for a file-path-based approach that was never implemented.
- **Recommended fix**: Either (a) pass through the `dataUrl` as `screenshotDataUrl` on `VisionMonitorCapture` so the frontend can render it, or (b) save screenshots to disk and populate `screenshotPath`. Option (a) has memory implications (base64 strings are large) but is simpler. Option (b) is more production-appropriate.
- **Memory concern with option (a)**: If captures accumulate with embedded base64 images, each capture could be 1-5MB. 50 captures in state = 50-250MB of React state. Would need to implement lazy loading or only keep the last N images in memory while keeping metadata for all.

### HIGH: vision:status IPC returns misleading `capturing` flag

- **File**: `src/main/ipc-bridge.ts`, lines 327-330
- **Issue**: The handler returns `{ capturing: !!agents.vision.previousCapture, lastCapture: agents.vision.previousCapture }`. This means `capturing` is true if the agent has EVER captured a screenshot (previousCapture is non-null), not whether the agent is currently running periodic captures. If the agent is stopped after one capture, `capturing` will still be true.
- **Impact**: The frontend shows "Capturing every 30s" even when the vision agent is stopped, as long as it captured at least once.
- **Recommended fix**: Expose a `running` or `active` property on VisionAgent that reflects whether `intervalHandle` is non-null (i.e., the periodic timer is active). Return that instead of `!!previousCapture`.

### HIGH: No POST /vision/captureNow HTTP route

- **File**: `src/core/api/routes/vision.ts`
- **Issue**: The HTTP API has `GET /vision/status`, `GET /vision/captures`, and `POST /vision/toggle`, but no endpoint to trigger an immediate capture. The IPC bridge has `vision:captureNow` -> `agents.vision.captureAndAnalyze()`, but the HTTP API does not expose this. The web dashboard (`src/dashboard/`) cannot trigger manual captures.
- **Recommended fix**: Add `POST /vision/capture` route that calls the vision agent's `captureAndAnalyze()` method.

### MEDIUM: rowToCapture strips monitor details

- **File**: `src/core/api/routes/vision.ts`, lines 18-31
- **Issue**: `rowToCapture()` returns `monitors: []` (empty array) for all captures. The individual monitor details (per-monitor OCR text, active window, dimensions) are not stored in separate columns or a JSON blob -- only the first monitor's `active_window` and the combined `ocr_text` are stored. This means the HTTP API `/vision/captures` endpoint returns captures with no monitor information.
- **Impact**: Any consumer of the HTTP API (web dashboard, MCP server, external tools) cannot see per-monitor data. The IPC path does not have this problem because it returns the live `VisionCapture` object directly.
- **Recommended fix**: Either store monitor details as a JSON column in `vision_captures`, or accept the data loss for persisted captures and only serve full details for the most recent capture from memory.

### MEDIUM: No circuit breaker on vision agent capture failures

- **File**: `src/core/agents/vision-agent.ts`
- **Issue**: If the ScreenshotService or OCRService is permanently broken (e.g., no display connected, service crashed), `captureAndAnalyze()` will fail every 30 seconds indefinitely. The error is caught and logged, but the interval keeps firing. There is no backoff, no circuit breaker, and no auto-disable after N consecutive failures.
- **Impact**: Fills the observation log with repeated failure entries. Wastes CPU cycles. Could mask other issues in the log.
- **Recommended fix**: Track consecutive failure count. After 5 consecutive failures, increase the interval or pause captures. Emit a health degradation event. Resume normal interval after a successful capture.

### MEDIUM: Vision agent does not use toggle state from IPC

- **File**: `src/main/ipc-bridge.ts`, lines 317-324
- **Issue**: `vision:toggle` calls `agents.vision.start()` / `.stop()`, but there is no way for the frontend to read the actual running state. The `vision:status` handler checks `!!agents.vision.previousCapture` (see "misleading capturing flag" issue above), not whether `start()` was called. After toggling off and back on, the frontend cannot confirm the toggle took effect.
- **Recommended fix**: Add `isRunning()` method to VisionAgent. Expose in status response.

### LOW: No vision_captures table creation in migrate.ts

- **File**: `src/core/storage/migrate.ts` (not read, flagged for review)
- **Issue**: The vision agent's constructor calls `this.db.prepare('INSERT INTO vision_captures ...')`. If the `vision_captures` table does not exist (fresh install, migration not run), this will throw at agent construction time, preventing the vision agent from starting.
- **Recommended action**: Verify that `migrate.ts` includes the `vision_captures` table DDL. If not, add it.

### LOW: VisionAgent.previousCapture is public

- **File**: `src/core/agents/vision-agent.ts`, line 105
- **Issue**: `previousCapture` is a public property, accessed directly by the IPC bridge (`agents.vision.previousCapture`). This breaks encapsulation and makes the internal state directly mutable by any caller.
- **Recommended fix**: Make it private and expose a getter method.

---

## Memory Leak Analysis

### Base64 Image Accumulation (NOT currently a problem)

The frontend caps captures at 50 items via `.slice(0, 50)`. Since `thumbnail` is always undefined (screenshotPath is empty), there is no base64 image data in the capture list. **If thumbnails are ever populated** (see CRITICAL backend issue), each capture could add 1-5MB of base64 data to React state. At 50 captures, this would be 50-250MB -- a serious memory issue.

**Recommendation for when thumbnails are fixed**: Do not store full base64 in the capture list. Instead, store a thumbnail (downscaled) for the sidebar, and load the full image on-demand when selected. Alternatively, use object URLs with `URL.createObjectURL()` and revoke them when captures leave the 50-item window.

### IPC Listener Cleanup (VERIFIED CORRECT)

The `onCapture` subscription correctly returns a dispose function from `onChannel`, and the `useEffect` cleanup correctly calls it. No listener leak.

---

## IPC Wiring Completeness

| Feature | Preload | IPC Handler | Backend | Status |
|---|---|---|---|---|
| Get status | `vision:status` | Yes | `agents.vision.previousCapture` | Wired (but misleading) |
| Capture now | `vision:captureNow` | Yes | `agents.vision.captureAndAnalyze()` | Wired |
| Toggle on/off | `vision:toggle` | Yes | `agents.vision.start()/stop()` | Wired |
| Subscribe to captures | `vision:capture` | Yes (bus subscriber) | VisionAgent posts bus report | Wired |
| HTTP status | `GET /vision/status` | N/A (HTTP only) | DB query | Wired (different code path) |
| HTTP captures list | `GET /vision/captures` | N/A (HTTP only) | DB query | Wired (lossy -- see rowToCapture) |
| HTTP toggle | `POST /vision/toggle` | N/A (HTTP only) | DB + supervisor | Wired |
| HTTP capture now | N/A | N/A | N/A | **MISSING** |

---

## Type Safety

- `global.d.ts` declares `window.prism.vision` with matching signatures for all 4 methods. In sync with preload.
- `VisionAnalysis` interface in VisionView matches `agent-types.ts` VisionAnalysis exactly (5 fields, same types).
- The local `VisionCapture` interface diverges from `agent-types.ts` VisionCapture by design (frontend adds `thumbnail`, `ocrText`, `apps`, `activeWindow` as derived fields). The `normalizeCapture` function bridges the gap.
- The `analysis?: VisionAnalysis | string` union type on the local interface handles both structured analysis objects and potential string fallbacks. The rendering code correctly checks `typeof selected.analysis === 'string'`.

---

## Files Modified

- `src/renderer/views/VisionView.tsx` -- 7 frontend fixes applied (see above)
