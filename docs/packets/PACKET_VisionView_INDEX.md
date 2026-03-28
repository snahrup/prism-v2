# PACKET INDEX: VisionView

**Source Audit**: `docs/audits/AUDIT-VisionView.md`
**Date**: 2026-03-25

Packets are sequenced by dependency order and priority. Earlier packets unblock later ones.

---

## Packet 1: Fix Vision Status Semantics (CRITICAL)

**Audit refs**: T4, T5, T14
**Files**: `src/main/ipc-bridge.ts`, `src/renderer/views/VisionView.tsx`
**Effort**: 15 min

### Problem
`vision:status` IPC handler returns `capturing: !!agents.vision.previousCapture`, which means "has ever captured" not "is currently running". The VisionView defaults `visionActive = true` before any data loads, showing misleading "Capturing every 30s" text.

### Tasks
1. In `ipc-bridge.ts` line 399-404, change the status handler to return:
   ```ts
   return {
     capturing: agents.vision.isRunning,
     intervalMs: agents.vision.captureIntervalMs,
     lastCapture: agents.vision.previousCapture ?? null,
     captureCount: agents.vision.captureCount, // (expose as public getter)
   };
   ```
2. In `VisionView.tsx` line 41, change default to `useState(false)`.
3. In `VisionView.tsx` line 143, replace hardcoded "30s" with dynamic interval from status response.
4. Add a third status state: `'loading'` | `'active'` | `'inactive'` to handle the initial unknown period.

### Verification
- Load VisionView before any captures. Should show "Initializing..." not "Capturing every 30s".
- After first capture, should show "Capturing every Xs" with correct interval.
- After `vision:toggle(false)`, should show "Paused" or "Stopped".

---

## Packet 2: Import Shared Types, Kill Duplicates (HIGH)

**Audit refs**: T1, T2, M1, M2, M3, M4, M8
**Files**: `src/renderer/views/VisionView.tsx`
**Effort**: 20 min

### Problem
VisionView defines its own `VisionAnalysis` and `VisionCapture` interfaces (lines 9-26) that duplicate `shared/agent-types.ts`. The `| string` union on `analysis` is dead code. Multiple `any` casts where typed alternatives exist.

### Tasks
1. Delete local `VisionAnalysis` interface (lines 9-15).
2. Delete local `VisionCapture` interface (lines 17-26).
3. Add imports:
   ```ts
   import type { VisionCapture, VisionAnalysis } from '../../shared/agent-types';
   ```
4. Create a display-specific interface:
   ```ts
   interface VisionCaptureDisplay {
     id: string;
     timestamp: number;
     thumbnail?: string;
     ocrText?: string;
     analysis?: VisionAnalysis;
     activeWindow?: string;
     apps?: string[];
     monitors?: VisionCapture['monitors'];
   }
   ```
5. Type `normalizeCapture` parameter as `VisionCapture` instead of `any`.
6. Type `getStatus()` response using `VisionStatusResponse` from `shared/api-types.ts`.
7. Remove the `| string` union handling in analysis rendering (lines 294-299). Keep the structured analysis branch only.

### Verification
- `npm run typecheck` passes.
- View renders identically.

---

## Packet 3: Add Toggle Control + Remove Dead onBack Prop (HIGH)

**Audit refs**: T9, T10
**Files**: `src/renderer/views/VisionView.tsx`
**Effort**: 15 min

### Problem
The `onBack` prop is declared but never used (no back button rendered). `window.prism.vision.toggle()` is fully wired in preload/IPC but VisionView has no toggle control.

### Tasks
1. Remove `onBack` from the `Props` interface and function signature.
2. Update ViewRouter.tsx to not pass `onBack` to VisionView.
3. Add a toggle switch (or button) next to the status indicator that calls `window.prism.vision.toggle(enabled)`.
4. Wire the toggle's callback to update `visionActive` state and show appropriate status text.
5. When toggled off, disable the "Capture Now" button.

### Verification
- Toggle off: status dot turns gray, shows "Paused", Capture Now disabled.
- Toggle on: status dot pulses green, shows "Capturing every Xs", Capture Now enabled.
- ViewRouter renders VisionView without passing onBack.

---

## Packet 4: Accessibility + Font Size Fixes (MEDIUM)

**Audit refs**: I3, I7, I15, I19
**Files**: `src/renderer/views/VisionView.tsx`
**Effort**: 15 min

### Problem
Multiple font sizes below WCAG minimum (9-10px). No focus rings on interactive elements. No aria-labels.

### Tasks
1. Increase timestamp font from `0.625rem` (10px) to `0.6875rem` (11px).
2. Increase OCR preview font from `0.5625rem` (9px) to `0.6875rem` (11px).
3. Increase section headers from `0.5625rem` to `0.6875rem`.
4. Add `aria-label="Capture screenshot now"` to the Capture Now button.
5. Add `aria-label` to capture list items: `aria-label={`Capture from ${timeAgo(cap.timestamp)}`}`.
6. Add focus-visible ring to Capture Now button: `outline: '2px solid var(--accent-primary)'` on `:focus-visible`.
7. Add keyboard shortcut hint (e.g., Ctrl+Shift+V) if a global shortcut is wired.

### Verification
- Tab through the view: all interactive elements receive visible focus ring.
- No text smaller than 11px.
- Screen reader announces button purposes correctly.

---

## Packet 5: Loading State + Error Handling (MEDIUM)

**Audit refs**: I18, M9
**Files**: `src/renderer/views/VisionView.tsx`
**Effort**: 15 min

### Problem
No loading skeleton on initial fetch. Silent error swallowing on `getStatus()`.

### Tasks
1. Add an `isLoading` state, set `true` initially, `false` after `getStatus()` resolves or rejects.
2. Show a loading skeleton in both panels while `isLoading` is true (pulsing placeholder blocks matching layout).
3. Replace `.catch(() => {})` on line 82 with error capture:
   ```ts
   .catch((err) => {
     if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load vision status');
   });
   ```
4. Add a retry mechanism: when error is displayed, show a "Retry" button that re-calls `getStatus()`.

### Verification
- On slow IPC, see loading skeleton before data appears.
- On IPC error, see error banner with retry button.
- On retry success, error clears and data displays.

---

## Packet 6: Extract Inline Styles to CSS (MEDIUM)

**Audit refs**: M5, M12
**Files**: `src/renderer/views/VisionView.tsx`, `src/shared/globals.css`
**Effort**: 30 min

### Problem
230+ lines of inline `style={{}}` creating new objects every render. Inconsistent with the design system's CSS class approach.

### Tasks
1. Create CSS classes in `globals.css` under a `/* ── Vision View ──── */` section:
   - `.vision-header` for the header row
   - `.vision-status-row` for status + button group
   - `.vision-capture-list` for the left panel
   - `.vision-detail-panel` for the right panel
   - `.vision-meta-row` for the timestamp/window/apps row
   - `.vision-section-header` for "Analysis" / "OCR Text" headings
   - `.vision-ocr-block` for the pre element
   - `.vision-app-pill` for application pills
   - `.vision-error-banner` for the error display
2. Replace inline styles with className references.
3. Keep only truly dynamic styles (e.g., `border` on active capture item) as inline.

### Verification
- Visual output unchanged.
- Component JSX significantly shorter and more readable.
- React DevTools shows fewer re-render-induced style object allocations.

---

## Packet 7: Multi-Monitor Detail Display (LOW)

**Audit refs**: T12
**Files**: `src/renderer/views/VisionView.tsx`
**Effort**: 20 min

### Problem
`activeWindow` only takes `monitors[0]`. Multi-monitor setups lose context from secondary monitors.

### Tasks
1. In the detail panel, when `selected.monitors?.length > 1`, show a tabbed or stacked view of each monitor.
2. Each monitor section shows: index label ("Monitor 1", "Monitor 2"), thumbnail (if available), active window, OCR text.
3. Keep single-monitor layout unchanged for the common case.

### Verification
- Mock a 2-monitor VisionCapture. Both monitors render in detail panel.
- Single-monitor captures render unchanged.

---

## Packet 8: Responsive Layout (LOW)

**Audit refs**: I5, I20
**Files**: `src/renderer/views/VisionView.tsx`
**Effort**: 15 min

### Problem
Left panel is fixed 16rem. No collapse behavior for narrow windows.

### Tasks
1. Add a CSS media query or container query: below 640px width, stack panels vertically.
2. On narrow viewports, capture list becomes a horizontal scroll strip or collapses to a dropdown.
3. Add a collapse/expand toggle for the capture list panel.

### Verification
- Resize Electron window below 640px: panels stack vertically.
- Capture list remains usable at narrow widths.

---

## Dependency Graph

```
Packet 1 (Status fix)
  |
  v
Packet 2 (Types)  -->  Packet 3 (Toggle + dead code)
  |                       |
  v                       v
Packet 5 (Loading)    Packet 4 (a11y)
  |
  v
Packet 6 (CSS extraction)
  |
  v
Packet 7 (Multi-monitor) --> Packet 8 (Responsive)
```

**Recommended execution order**: 1, 2, 3, 4, 5, 6, 7, 8
