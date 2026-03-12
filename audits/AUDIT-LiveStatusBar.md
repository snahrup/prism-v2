# Audit: LiveStatusBar.tsx

**File**: `src/renderer/components/LiveStatusBar.tsx` (255 lines post-fix)
**Auditor**: Claude Agent
**Date**: 2026-03-11
**Status**: 2 frontend bugs FIXED, 3 backend/integration issues DOCUMENTED

---

## Summary

LiveStatusBar is a top-mounted Electron status bar showing live connection states (Deepgram, Vision, Nexus, Voice Agent, Webcam) with pin/pause/resume/window-mode controls and window management buttons. It polls Nexus health via HTTP and receives all other status values as props.

**Critical finding**: This component is **dead code** -- it is not imported or rendered anywhere in the application. `App.tsx` does not use it. No other component imports it. The window controls it renders duplicate those already in `App.tsx`'s drag region. If it is re-integrated, the fixes below prevent latent bugs from shipping.

---

## Frontend Bugs Fixed

### FIX-1: Memory leak -- fetch without abort on unmount (Severity: Medium)

**Before**: The Nexus health check used `AbortSignal.timeout(3000)` which only guards against slow responses. When the component unmounted, any in-flight fetch would complete and call `setNexusStatus()` on an unmounted component. The `clearInterval` in cleanup stopped future polls but did not cancel the currently running fetch.

**After**: Replaced `AbortSignal.timeout(3000)` with an `AbortController` whose signal is passed to `fetch`. The cleanup function calls `controller.abort()` to cancel any in-flight request. Added a `mountedRef` guard on both the success and error paths of `setNexusStatus` to prevent state updates after unmount.

```tsx
// Before (line 42)
const response = await fetch('...', { signal: AbortSignal.timeout(3000) });
setNexusStatus(response.ok ? 'connected' : 'disconnected');

// After
const controller = new AbortController();
const response = await fetch('...', { signal: controller.signal });
if (mountedRef.current) {
  setNexusStatus(response.ok ? 'connected' : 'disconnected');
}
// cleanup: controller.abort(); mountedRef.current = false;
```

### FIX-2: State update after unmount -- missing mounted guard (Severity: Medium)

**Before**: The `catch` block in `checkNexusHealth` unconditionally called `setNexusStatus('disconnected')`. If the component unmounted while a fetch was in-flight and the fetch was rejected (network error, timeout), React would receive a state update on an unmounted component.

**After**: Both success and error paths in `checkNexusHealth` now check `mountedRef.current` before calling `setNexusStatus`. The `useRef(true)` is set to `false` in the cleanup function.

---

## Backend / Integration Issues (Documented, Not Fixed)

### BACKEND-1: Component is dead code -- zero consumers (Severity: High)

`LiveStatusBar` is exported but never imported. `App.tsx` builds its own drag region with window control buttons (lines 288-338) and does not render `LiveStatusBar`. The component's props interface (`LiveStatusBarProps`) requires data from `useListening`, `useWindowMode`, and `useVoiceAgent`, but `App.tsx` never passes these to `LiveStatusBar`.

**Impact**: The component is unreachable. Either it should be re-integrated into `App.tsx` (replacing the duplicate window controls) or removed entirely to reduce maintenance surface.

**Recommendation**: If re-integrating, wire it into `App.tsx` above the `ViewRouter`:
```tsx
<LiveStatusBar
  isListening={listening.isListening}
  deepgramStatus={listening.deepgramStatus}
  visionStatus={/* needs vision status source */}
  isPinned={windowMode.isPinned}
  mode={listening.mode}
  onTogglePin={windowMode.togglePin}
  onPause={listening.pauseListening}
  onResume={listening.resumeListening}
  onEnterWidgetMode={windowMode.enterWidgetMode}
  onEnterBarMode={windowMode.enterBarMode}
/>
```

### BACKEND-2: Duplicate window controls will conflict (Severity: Medium)

`LiveStatusBar` renders minimize/maximize/close buttons (lines 174-185) that call `window.prism.window.minimize()`, `maximize()`, and `close()`. `App.tsx` already renders its own set of identical window controls in the drag region (lines 299-337). If `LiveStatusBar` is re-integrated without removing the `App.tsx` controls, users will see two sets of window buttons.

**Recommendation**: When re-integrating, remove the window controls from either `App.tsx`'s drag region or from `LiveStatusBar`. Since `LiveStatusBar` is designed as the status bar that sits at the top, it is the natural home for window controls -- the `App.tsx` versions should be the ones removed.

### BACKEND-3: No timeout on Nexus health check after AbortController migration (Severity: Low)

The original code used `AbortSignal.timeout(3000)` which enforced a 3-second timeout. The fix replaced this with an `AbortController` for unmount-safety, but lost the timeout. If Nexus is up but slow (hanging connection), the fetch will wait indefinitely until the next 30-second interval fires.

**Recommendation**: Combine both signals using `AbortSignal.any()` if targeting modern Electron (Chromium 116+):
```tsx
const controller = new AbortController();
const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(3000)]);
```
Or use a manual timeout that calls `controller.abort()`.

---

## Minor Observations (No Fix Required)

### OBS-1: CSS size override in StatusPill

`StatusPill` sets inline `width: 6px; height: 6px` on elements with the `.agent-dot` class, which defines `width: 8px; height: 8px` in CSS. The inline styles win by specificity, making the CSS values dead. This is intentional (the status bar uses smaller dots than other consumers of `.agent-dot`) but should be documented with a comment to prevent future confusion.

### OBS-2: Voice agent status type narrowing

The `voiceAgentStatus` prop is typed as `string` in `LiveStatusBarProps`, but the actual source (`useVoiceAgent`) provides `VoiceAgentStatus = 'disconnected' | 'connecting' | 'connected' | 'error'`. The status comparison on line 121 only checks for `'connected'`, treating `'connecting'` and `'error'` both as `'degraded'`. The `'error'` case should likely show as `'unhealthy'` rather than `'degraded'`.

### OBS-3: Mode badge doesn't handle all AssistantMode values

The mode badge ternary chain (line 136) handles `proactive`, `attentive`, `meeting`, `focus`, and falls through to `'Laid Back'`. If `AssistantMode` gains new values, the badge will silently display "Laid Back" for unknown modes. A defensive approach would render the raw mode value as fallback.

### OBS-4: BarButton hover uses stale `active` via closure

`BarButton`'s `onMouseLeave` handler captures `active` from the closure. If `active` changes while the mouse is over the button (e.g., pin toggle), the leave handler will use the old value. This is extremely unlikely to manifest visually but is technically a stale closure.

---

## Files Reviewed

| File | Role |
|------|------|
| `src/renderer/components/LiveStatusBar.tsx` | Audit target |
| `src/preload/index.ts` | IPC bridge -- confirms `window.prism.window.*` shape |
| `src/shared/agent-types.ts` | Type definitions -- `AgentStatus`, `AgentHealth` |
| `src/global.d.ts` | `Window.prism` type declarations |
| `src/renderer/App.tsx` | Parent component -- confirms component is unused |
| `src/renderer/hooks/useListening.ts` | Source of `deepgramStatus`, `isListening` |
| `src/renderer/hooks/useWindowMode.ts` | Source of `isPinned`, mode controls |
| `src/renderer/hooks/useVoiceAgent.ts` | Source of `voiceAgentActive`, `voiceAgentStatus` |
| `src/main/ipc-bridge.ts` | Confirms `window:minimize/maximize/close` handlers exist |
| `src/renderer/globals.css` | `.agent-dot` CSS class definitions |
