# AUDIT: TaskBoardView.tsx

**File**: `src/renderer/views/TaskBoardView.tsx` (628 lines post-fix)
**Auditor**: Claude Opus 4
**Date**: 2026-03-11
**Status**: PASS (with fixes applied)

---

## Summary

TaskBoardView is a full-featured task board with status grouping, filtering, inline status transitions, priority changes, manual task creation, Jira push, and AI extraction triggering. The component uses `window.prism.tasks` IPC bridge with real-time event subscriptions and a 10-second polling fallback. Overall architecture is solid. Five frontend bugs were found and fixed; three backend concerns documented.

---

## Frontend Bugs Found & Fixed

### FIX-1: Null crash on `task.tags` access [Critical]
- **Line**: 444 (original)
- **Issue**: `task.tags.length > 0` crashes if `tags` is undefined. The `TaskStore._loadFromPersistent()` deserializes tasks from the persistent store and only validates `id` and `title` -- a malformed or legacy record with missing `tags` would crash the entire card render.
- **Fix**: Changed to `task.tags?.length > 0` with optional chaining.

### FIX-2: Null crash on `task.history` and `task.confidence` access [Critical]
- **Lines**: 531-540 (original)
- **Issue**: `task.history.length`, `task.history.slice(-3)`, and `task.confidence * 100` all crash if these fields are undefined from a malformed persisted record or incomplete IPC payload.
- **Fix**: Added defensive fallbacks: `(task.history ?? [])`, `(task.confidence ?? 0)`, `(task.surfacedCount ?? 0)`.

### FIX-3: Unhandled promise rejections in `updateTask`, `dismissTask`, `pushToJira` [Medium]
- **Lines**: 122-138 (original)
- **Issue**: These `useCallback` async functions call `taskApi.update/dismiss/pushToJira` without try/catch. If the IPC call rejects (e.g., main process error, IPC channel dead), the promise rejection goes unhandled, producing console errors and potential app instability.
- **Fix**: Wrapped each in try/catch with `console.error` logging.

### FIX-4: Unhandled promise rejection in `createTask` [Medium]
- **Lines**: 152-157 (original)
- **Issue**: Same pattern as FIX-3 -- `taskApi.createManual()` call has no error handling. A failed create would leave the modal open with no feedback and produce an unhandled rejection.
- **Fix**: Wrapped in try/catch. Form state is only cleared on success (moved inside try block before the catch).

### FIX-5: Silent error swallowing in polling interval [Medium]
- **Line**: 114 (original)
- **Issue**: `catch {}` in the 10-second polling interval discards all errors with zero logging. If the IPC channel dies or returns malformed data, the polling silently stops working with no diagnostic trail.
- **Fix**: Changed to `catch (err) { console.warn('[TaskBoard] Poll failed:', err); }`.

---

## Frontend Issues Noted (Not Fixed -- Low Severity)

### NOTE-1: `onBack` prop declared but unused [Low]
- **Line**: 19, 62
- **Detail**: The `Props` interface declares `onBack: () => void` and the component destructures it, but never calls it. No back button is rendered. This is dead interface surface area from the Prism v1 port.
- **Impact**: None at runtime. TypeScript compiles fine. Callers must still pass it.

### NOTE-2: Unused import `ExternalLink` from lucide-react [Low]
- **Line**: 12
- **Detail**: `ExternalLink` is imported but actually IS used on line 538 ("Push to Jira" button). Confirmed not unused -- this is fine.

### NOTE-3: `taskApi` not in useCallback dependency arrays [Low]
- **Lines**: 79, 122, 128, 134
- **Detail**: `taskApi` is computed via `(window as any).prism.tasks` on every render but not included in any `useCallback` dependency array. This is technically a React hooks lint violation, but `window.prism.tasks` is a stable object reference injected by the preload script -- it never changes. No real bug, but could be addressed by extracting `taskApi` to a module-level constant or `useMemo`.

---

## Backend Issues (DOCUMENT ONLY -- not fixed)

### BACKEND-1: `tasks:pushToJira` IPC handler has fragile Jira key extraction [High]
- **File**: `src/main/ipc-bridge.ts` lines 506-534
- **Detail**: The Jira push handler sends a raw `JIRA CREATE:` message through the chat agent, then regex-matches `[A-Z]+-\d+` from the text response to find the Jira key. This is fragile:
  1. If the chat agent returns structured data instead of text, the regex match fails silently.
  2. The `taskStore.update(taskId, {} as any)` call with an empty patch does nothing useful -- it just bumps `updated` timestamp. The actual `jiraKey` is set via a direct property mutation `(updated as any).jiraKey = jiraKeyMatch[0]` which bypasses the store's persist cycle (the `update()` method already called `_persist()` before the jiraKey is set).
  3. The jiraKey assignment is lost on next app restart since it was never persisted after being set.

### BACKEND-2: `tasks:syncJira` is a placeholder [Medium]
- **File**: `src/main/ipc-bridge.ts` lines 536-539
- **Detail**: The handler returns `{ success: true, synced: 0 }` unconditionally. The "Jira Sync" button in the frontend will always appear to succeed but never actually sync anything. The frontend calls `refresh()` after sync, which re-fetches from the task store -- but since no sync happened, nothing changes.

### BACKEND-3: `TaskStore.update()` silently ignores unknown patch fields [Low]
- **File**: `src/core/storage/task-store.ts` lines 46-79
- **Detail**: The `update()` method only processes `status` and `priority` from the patch. Any other fields (e.g., `jiraKey`, `tags`, `detail`) are silently ignored. This means the IPC handler's attempt to set `jiraKey` via `update()` can never work through the official API -- it requires the direct mutation hack used in BACKEND-1.

### BACKEND-4: `actions.ts` routes are for ActionCards, not tasks [Info]
- **File**: `src/core/api/routes/actions.ts`
- **Detail**: The actions route handles `ActionCard` objects from an `actions` SQLite table -- these are the proactive action cards system, not the task board. The task board uses `TaskStore` via IPC, not the HTTP API. No task-specific HTTP routes exist. The dashboard (web UI) has no way to interact with the task board -- it's Electron-only via IPC.

---

## Architecture Notes

- **Data flow**: Renderer -> IPC (`tasks:*`) -> `ipc-bridge.ts` -> `TaskStore` -> `PersistentStore` (SQLite). Real-time updates flow back via `TaskStore` EventEmitter -> `broadcast()` -> IPC channels -> preload `onChannel()` -> React state.
- **Dual update path**: The view gets updates from both real-time events (onNew/onUpdated/onRemoved) AND a 10-second polling fallback. The fingerprint check prevents unnecessary re-renders from polling when events already delivered the update.
- **No HTTP API for tasks**: Unlike most other Prism features, the task board has no HTTP route. It's exclusively available through the Electron IPC bridge, meaning the web dashboard cannot access tasks.
