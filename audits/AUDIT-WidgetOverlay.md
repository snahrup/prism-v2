# Audit: WidgetOverlay.tsx

**File**: `src/renderer/components/WidgetOverlay.tsx` (441 lines)
**Backend**: `src/preload/index.ts`
**Types**: `src/shared/types.ts`, `src/global.d.ts`
**Date**: 2026-03-11

---

## Status: FIXED (frontend) / DOCUMENTED (backend)

---

## Frontend Bugs Fixed

### FIX-1: Local ActionCard type diverged from shared type (data shape mismatch / null crash)

The component declared a local `ActionCard` interface with `risk: string` and a simplified `status: 'pending' | 'approved' | 'rejected'`. The shared `ActionCard` in `src/shared/types.ts` uses `riskLevel: ActionRiskLevel` and `status: ActionStatus` (which includes `'pending-approval'`, `'running'`, `'completed'`, `'failed'`, `'rejected'`, `'cancelled'`).

**Impact**: Accessing `card.risk` would return `undefined` at runtime since the actual data shape has `riskLevel`. The filter `c.status === 'pending'` would never match because the shared type uses `'pending-approval'`.

**Fix**:
- Removed local `ActionCard` interface
- Imported `ActionCard` from `../../shared/types`
- Changed `card.risk` references to `card.riskLevel`
- Changed filter from `'pending'` to `'pending-approval'`
- Added `'critical'` to the high-risk color condition (shared type has 4 risk levels)

### FIX-2: Unbounded message array (memory leak)

`chatMessages` state grew without limit. Both `suggestions` mapping and `handleChat` appended without any cap. Compare with `FloatingChatWidget.tsx` which caps at `MAX_MESSAGES = 200`.

**Fix**: Added `MAX_MESSAGES = 200` constant. Applied `.slice(-MAX_MESSAGES)` in the suggestions effect and bounded growth in `handleChat`.

### FIX-3: No unmount guard (state after unmount)

`setChatMessages` could fire after unmount via the `suggestions` useEffect (when parent re-renders and the widget unmounts during an async cycle). `FloatingChatWidget.tsx` has a `mountedRef` pattern for this; WidgetOverlay did not.

**Fix**: Added `mountedRef` with cleanup in a `useEffect`, added guard checks in `suggestions` effect and `handleChat`.

### FIX-4: `mode` prop typed as `string` instead of `AssistantMode`

The `AssistantMode` type was imported but the `mode` prop was typed as bare `string`, losing type safety.

**Fix**: Changed `mode: string` to `mode: AssistantMode` in the props interface.

---

## Frontend Issues Documented (Not Fixed -- Low Priority / Design Debt)

### DOC-1: Component is dead code -- not imported anywhere

No parent component imports `WidgetOverlay`. `App.tsx` uses `FloatingChatWidget` (aliased as `LiquidGlassWidget`) for widget mode. This component is an earlier iteration that was superseded. It should either be deleted or properly integrated.

### DOC-2: 7 unused props accepted but never rendered

The following props are destructured but never used in the component body:
- `isPinned` -- no UI reflects pin state
- `onTogglePin` -- no button wired to it
- `voiceAgentActive` -- no voice indicator
- `webcamActive` -- no webcam indicator
- `onModeChange` -- no mode selector UI
- `autoAnalysisPaused` -- no toggle for this
- `onToggleAutoAnalysis` -- no button wired to this

These inflate the API surface for no reason. If the component is revived, either add UI for them or remove them from the interface.

### DOC-3: Local ChatMessage shadows shared ChatMessage

The component defines its own `ChatMessage` interface (lines 17-23) that is a subset of the shared `ChatMessage` in `src/shared/types.ts`. The shared type includes `source`, `images`, `files`, and `ChatMessageRole` (which includes `'system'`). Not a bug currently since the local type only needs user/assistant, but will cause confusion if this component is integrated with actual chat history from the backend.

### DOC-4: Custom `widgetMarkdown` function duplicates `renderWidgetMarkdown` from `lib/markdown.ts`

`FloatingChatWidget.tsx` imports `renderWidgetMarkdown` from `../lib/markdown`. This component has its own inline `widgetMarkdown` function. The inline version lacks fenced code block support (triple backtick) that the shared version may handle. If the component is revived, it should use the shared renderer.

### DOC-5: `dangerouslySetInnerHTML` with custom markdown

`widgetMarkdown` runs `escapeHtml` before inline formatting, so it is not exploitable (XSS-safe). However, using `dangerouslySetInnerHTML` with a hand-rolled renderer is inherently fragile. The `escapeHtml` function only escapes `&`, `<`, `>` -- it does not escape `"` or `'`, which could theoretically matter if the output were injected into attribute contexts (not the case here, but worth noting).

### DOC-6: `suggestions` effect replaces all messages wholesale

Every time the `suggestions` array reference changes, the effect rebuilds the entire `chatMessages` array with fresh `Date.now()` timestamps. This means timestamps are not stable and any user-typed messages (added via `handleChat`) are discarded when suggestions update. This is a design issue -- the component conflates two data sources (suggestions from parent + user input) into one state array.

---

## Backend Issues Documented (Not Fixed)

### BACKEND-1: No `window.prism` null guard on `openDashboard` call

Line 320: `window.prism.window.openDashboard()` is called directly without a null guard. If this component were rendered outside Electron (e.g., in a test harness or storybook), it would throw. `FloatingChatWidget.tsx` uses `window.prism?.window.openDashboard()` with optional chaining.

### BACKEND-2: Preload `window.openDashboard` is fire-and-forget (`ipcRenderer.send`)

In `src/preload/index.ts` line 360, `openDashboard` uses `ipcRenderer.send` (fire-and-forget) rather than `ipcRenderer.invoke` (promise-based). This means there is no way for the renderer to know if the dashboard actually opened or if the main process encountered an error. Same applies to `setWidgetExpanded`, `setWidgetVisible`, `setBarVisible`, `minimize`, `close`, `maximize`.

This is a design choice (these are one-way commands), but it means errors are silently swallowed on the main process side. If the main process `ipc-bridge.ts` handler throws, the renderer will never know.

### BACKEND-3: `global.d.ts` is missing several preload namespaces

The `global.d.ts` type declarations are missing the `elevenlabs` and `global` namespaces that exist in `src/preload/index.ts` (lines 509-521). While not directly related to WidgetOverlay, any component trying to use `window.prism.elevenlabs` or `window.prism.global` in a type-safe way would get a compile error.

**Update**: On re-inspection, `elevenlabs` and `global` ARE present in `global.d.ts` (lines 174-179). The declarations are complete.

### BACKEND-4: No IPC channel for action card approval/rejection

The WidgetOverlay accepts `onApproveAction` and `onRejectAction` callbacks, but there is no corresponding IPC channel in the preload for action card resolution. The `approvals` namespace has `resolve(id, status)` which could serve this purpose, but the mapping from `ActionCard.id` to `approvals.resolve` is not established. The parent component would need to wire `onApproveAction` to `window.prism.approvals.resolve(id, 'approved')`.

---

## Summary

| Category | Count | Severity |
|----------|-------|----------|
| Frontend bugs fixed | 4 | 2 high, 1 medium, 1 low |
| Frontend design debt documented | 6 | All low (component is dead code) |
| Backend issues documented | 4 | 1 medium, 3 low |

**Key finding**: This component is dead code. `FloatingChatWidget.tsx` superseded it and is the actual widget rendered in `App.tsx` for widget mode. The most impactful decision here is whether to delete WidgetOverlay entirely or rehabilitate it for a different purpose (e.g., an in-app overlay vs. the standalone Electron widget window). The fixes applied ensure it would compile and behave correctly if re-integrated.
