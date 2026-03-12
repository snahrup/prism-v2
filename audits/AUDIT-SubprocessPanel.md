# AUDIT: SubprocessPanel

**File**: `src/renderer/components/SubprocessPanel.tsx` (477 lines post-fix)
**Hook**: `src/renderer/hooks/useSubprocesses.ts` (170 lines post-fix)
**Preload**: `src/preload/index.ts` (subprocess namespace, lines 259-296)
**Backend**: `src/core/subprocess/manager.ts`, `src/core/subprocess/types.ts`
**Date**: 2026-03-11

---

## Summary

SubprocessPanel provides a slide-out panel for monitoring and interacting with spawned Claude Code CLI sessions. Cards show status, elapsed time, task, and live output; clicking expands into a conversation view with chat input. The hook (`useSubprocesses`) manages state via IPC event subscriptions.

The component was generally well-structured but had several bugs around async safety, unbounded memory growth, and stale timer display. All frontend issues have been fixed.

---

## Frontend Bugs Found & Fixed

### FIX-01 [CRITICAL]: `handleSend` state update after unmount

**Location**: `SubprocessPanel.tsx` — `SubprocessConversation.handleSend`
**Problem**: `setSending(false)` was called after `await onSendMessage(...)` without checking if the component was still mounted. If the user clicks "Back" during an in-flight send, React would warn about state updates on an unmounted component.
**Fix**: Added `mountedRef` tracking. The `finally` block now guards `setSending(false)` and `inputRef.current?.focus()` with `mountedRef.current` check.

### FIX-02 [CRITICAL]: Unhandled promise rejection in `handleSend`

**Location**: `SubprocessPanel.tsx` — `SubprocessConversation.handleSend`
**Problem**: `await onSendMessage(subprocess.id, text)` had no try/catch. If the IPC call rejects (pipe broken, process dead), the promise rejection is unhandled AND `setSending(false)` never executes, permanently locking the input in the disabled/sending state.
**Fix**: Wrapped in try/catch/finally. The `finally` block always resets sending state (when still mounted).

### FIX-03 [CRITICAL]: Unhandled promise rejection in `sendMessage` hook

**Location**: `useSubprocesses.ts` — `sendMessage` callback
**Problem**: `window.prism.subprocess.sendMessage(id, text)` was called without try/catch. If the IPC invoke rejects, the error propagates as an unhandled rejection.
**Fix**: Wrapped in try/catch, returns `false` on failure.

### FIX-04 [HIGH]: Unbounded `conversationLog` growth in hook

**Location**: `useSubprocesses.ts` — `onOutput` handler
**Problem**: Every output event appends to `conversationLog` without any cap. The backend (`SubprocessManager._addMessage`) caps at 500 messages, but the frontend had no limit. For long-running sessions (e.g., a 10-minute claude session with verbose output), this grows unbounded in React state, causing progressively slower re-renders and memory bloat.
**Fix**: Added `MAX_CONVERSATION_LOG = 500` constant. The `onOutput` handler now trims to the last 500 entries when the cap is exceeded, matching the backend's behavior.

### FIX-05 [HIGH]: Stale closure in `dismiss` callback

**Location**: `useSubprocesses.ts` — `dismiss` callback
**Problem**: The `dismiss` callback closed over `activeId` from the closure and had `[activeId]` in its dependency array. This meant every `activeId` change recreated the callback, and the `if (activeId === id)` check used the closure value rather than the current state. While functionally mostly correct, it's fragile: if `dismiss` is called from a stale closure (e.g., during a batch of state updates), it could fail to reset `activeId`.
**Fix**: Replaced `if (activeId === id) setActiveId(null)` with `setActiveId(prev => prev === id ? null : prev)` (functional update). Removed `activeId` from the dependency array, making the callback stable.

### FIX-06 [HIGH]: Unhandled promise rejection in `kill` hook

**Location**: `useSubprocesses.ts` — `kill` callback
**Problem**: `window.prism.subprocess.kill(id)` was called without try/catch.
**Fix**: Wrapped in try/catch, returns `false` on failure.

### FIX-07 [MEDIUM]: Elapsed timer frozen between state updates

**Location**: `SubprocessPanel.tsx` — `SubprocessPanel` component
**Problem**: The `elapsed(subprocess.spawnedAt)` display on each card only re-renders when `subprocesses` state changes. For idle or slowly-updating subprocesses, the elapsed timer shows a frozen value (e.g., "2m 14s" for minutes at a time).
**Fix**: Added a periodic tick (`setInterval` every 5 seconds) that forces a re-render while any subprocess is in `running` or `spawning` status. The interval is cleaned up when no live subprocesses exist.

### FIX-08 [LOW]: Index-based keys on output preview lines

**Location**: `SubprocessPanel.tsx` — `SubprocessCardItem`, line ~207
**Problem**: `lastLines.map((line, i) => <div key={i}>...)` uses index-based keys. Since `lastLines` is `outputTail.slice(-3)`, every new output line shifts the array, causing React to incorrectly reuse DOM nodes (wrong content mapped to wrong element).
**Fix**: Changed key to `subprocess.outputTail.length - lastLines.length + i`, which gives each line a stable identity based on its absolute position in the output tail.

### FIX-09 [LOW]: Mount guard on `sendMessage` state update in hook

**Location**: `useSubprocesses.ts` — `sendMessage` callback
**Problem**: After the async `sendMessage` IPC call, the code updates `subprocesses` state without checking if the hook's host component is still mounted.
**Fix**: Added `mountedRef` to the hook. The `sendMessage` callback now checks `mountedRef.current` before calling `setSubprocesses`.

---

## Noted But Not Fixed (Low Priority)

### NOTE-01 [LOW]: Unused `timeAgo` function

**Location**: `SubprocessPanel.tsx`, line 23
**Problem**: `timeAgo()` is defined but never called anywhere in the file.
**Impact**: Dead code, no runtime impact. May be intended for future use.

---

## Backend Issues (DOCUMENTED ONLY -- NOT FIXED)

### BACKEND-01 [MEDIUM]: Subprocess auto-cleanup removes entry while UI may still reference it

**Location**: `src/core/subprocess/manager.ts`, lines 398-400
**Problem**: After a subprocess exits, `_handleExit` schedules `this.subprocesses.delete(id)` after 60 seconds. If the user has the subprocess panel open and calls `get(id)` or `sendMessage(id)` after that 60-second window, the backend returns `undefined`/`false` silently. The frontend still shows the card (since it's in React state), but any interaction will silently fail. There is no event emitted when the entry is purged, so the frontend has no way to know the backend no longer has the data.

### BACKEND-02 [MEDIUM]: `list()` does not return `outputTail` data

**Location**: `src/core/subprocess/manager.ts`, line 246-249
**Problem**: When the hook calls `window.prism.subprocess.list()` on mount, the backend returns `SubprocessInfo` objects which have `conversationLog` but no `outputTail` property. The hook initializes `outputTail: []` for all existing subprocesses (line 44 of hook). This means if the panel is unmounted and remounted, all output previews on cards are blank until new output arrives. The conversation log is preserved (from `sp.conversationLog`), but the card preview is not.

### BACKEND-03 [LOW]: `sendMessage` returns synchronous boolean

**Location**: `src/core/subprocess/manager.ts`, line 179; `src/main/ipc-bridge.ts`, line 576-578
**Problem**: `SubprocessManager.sendMessage()` returns a synchronous `boolean` (not a Promise), but the IPC bridge wraps it in `ipcMain.handle` which always returns a Promise. The preload types and hook treat it as `Promise<{ success: boolean }>`. This works because `ipcMain.handle` auto-wraps the return value in a resolved Promise, but it means the "success" only confirms the stdin write succeeded, not that the subprocess actually received or processed the message. A subprocess that has a broken pipe but hasn't exited yet will still return `true` from the `stdin.write()` call.

### BACKEND-04 [LOW]: No rate limiting on subprocess output events

**Location**: `src/core/subprocess/manager.ts`, line 440-446
**Problem**: Every line of subprocess stdout/stderr emits a `subprocess:output` event via EventEmitter, which gets forwarded through IPC to the renderer. For verbose subprocess sessions (e.g., `--verbose` flag is always set, line 84), this can produce hundreds of events per second during active tool use. Each event triggers a React state update in the hook. While the conversation log cap (FIX-04) prevents unbounded growth, the render frequency itself could cause UI jank.

---

## Prop/Type Wiring Verification

| Prop | Source (App.tsx) | Hook field | Panel usage | Match? |
|------|-----------------|------------|-------------|--------|
| `subprocesses` | `subprocesses.subprocesses` | `SubprocessCard[]` | Iterated for cards + find for active | OK |
| `activeId` | `subprocesses.activeId` | `string \| null` | Find active subprocess | OK |
| `onSetActive` | `subprocesses.setActiveId` | `(id: string \| null) => void` | Card click / back button | OK |
| `onSendMessage` | `subprocesses.sendMessage` | `(id, text) => Promise<boolean>` | Conversation input | OK |
| `onKill` | `subprocesses.kill` | `(id: string) => Promise<boolean>` | Kill button (cast to void in props) | OK |
| `onDismiss` | `subprocesses.dismiss` | `(id: string) => void` | Dismiss button | OK |
| `onClose` | `setSubprocessPanelOpen(false)` | N/A (parent state) | Close button | OK |

---

## Data Shape Verification

The `SubprocessCard` interface (hook) aligns with `SubprocessInfo` (backend types):

| Hook field | Backend field | Notes |
|-----------|---------------|-------|
| `id` | `id` | OK |
| `repo` | `repo` | OK |
| `repoName` | `repoName` | OK |
| `task` | `task` | OK |
| `status` | `status` | Hook uses `string`, backend uses `SubprocessStatus` enum -- compatible |
| `spawnedAt` | `spawnedAt` | OK |
| `lastActivity` | `lastActivity` | OK |
| `outputTail` | N/A | Frontend-only field, populated from output events |
| `conversationLog` | `conversationLog` | Backend type uses `SubprocessMessage`, hook uses inline type -- compatible |
| `conversationLog[].type` | `SubprocessMessage.type` | Backend: `'prompt' \| 'response' \| 'tool-use' \| 'error' \| 'system'`; Hook: `string`. Panel checks `'error'` and `'tool-use'` -- matches subset. `'system'` type messages render with default styling (acceptable). |

---

## IPC Channel Verification

| Channel | Preload | IPC Bridge | Manager method | Hook usage |
|---------|---------|------------|----------------|------------|
| `subprocess:list` | OK | OK | `list()` | `useEffect` mount |
| `subprocess:sendMessage` | OK | OK | `sendMessage()` | `sendMessage()` |
| `subprocess:kill` | OK | OK | `kill()` | `kill()` |
| `subprocess:spawned` | OK | OK | emitted in `spawn()` | `onSpawned` |
| `subprocess:output` | OK | OK | emitted in `_addMessage()` | `onOutput` |
| `subprocess:status-changed` | OK | OK | emitted in `_setStatus()` | `onStatusChanged` |
| `subprocess:exited` | OK | OK | emitted in `_handleExit()` | `onExited` |

All channels are properly wired end-to-end.

---

## Files Modified

- `src/renderer/components/SubprocessPanel.tsx` -- FIX-01, FIX-02, FIX-07, FIX-08
- `src/renderer/hooks/useSubprocesses.ts` -- FIX-03, FIX-04, FIX-05, FIX-06, FIX-09
