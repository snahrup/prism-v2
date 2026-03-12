# AUDIT: ViewRouter.tsx

**File**: `src/renderer/components/ViewRouter.tsx` (330 lines)
**Related**: `src/renderer/App.tsx`, `src/shared/types.ts`, `src/preload/index.ts`, `src/main/ipc-bridge.ts`
**Auditor**: Claude Opus 4.6
**Date**: 2026-03-11

---

## Summary

ViewRouter is the lazy-loading router that conditionally mounts 14 views based on the `view` prop (an `AppView` string union). It wraps each view in a `ViewErrorBoundary` class component and lazy-loaded views in `<Suspense>` boundaries. The component also renders a global error banner at the top of the content area.

**Verdict**: Structurally sound but had several fixable frontend bugs and carries backend dependency gaps. All frontend bugs have been fixed in-place.

---

## Frontend Bugs Found and Fixed

### FIX-1: ViewErrorBoundary never resets on view navigation (FIXED)

**Severity**: High
**Location**: `ViewErrorBoundary` class, lines 31-77

The error boundary captured errors via `getDerivedStateFromError` but had no `componentDidUpdate` to clear the error when `viewName` changed. If a view crashed, the error screen persisted even after the user navigated away and back, because React reuses the same class component instance when the tree structure is identical.

**Fix applied**: Added `componentDidUpdate(prevProps)` that resets `{ error: null }` when `viewName` changes.

### FIX-2: Deprecated `chatResponses` prop still threaded through entire tree (FIXED)

**Severity**: Medium
**Location**: `ViewRouterProps` interface, `ListeningView` Props interface, `App.tsx` call site

`chatResponses: string[]` was marked `@deprecated` in `ListeningView` (not consumed, not destructured), yet ViewRouter declared it in its Props interface and App.tsx passed `chat.chatResponses` through. This created unnecessary re-renders whenever `chatResponses` changed, since the array identity changes on every mutation even though no view reads it.

**Fix applied**:
- Removed `chatResponses` from `ViewRouterProps` interface
- Removed `chatResponses` from `ListeningView` Props interface
- Removed `chatResponses={chat.chatResponses}` from App.tsx call site
- Removed `chatResponses={[]}` pass-through in ViewRouter's ListeningView mount

### FIX-3: Missing Suspense boundaries on lazy-loaded DigestView and MeetingView (FIXED)

**Severity**: Medium
**Location**: `view === 'digest'` block (line ~209), `view === 'meeting'` block (line ~190)

`DigestView` and `MeetingView` are lazy-loaded via `React.lazy()` (lines 17-18) but were rendered without inner `<Suspense>` wrappers, unlike all other lazy-loaded views (CortexView through EmailTemplatesView). While the outer `<Suspense>` at line 131 catches them, it replaces the *entire* router content (including the error banner) with a generic "Loading..." fallback. The inner Suspense boundaries on other views provide view-specific fallback text and only replace the view area.

**Fix applied**: Added inner `<Suspense>` wrappers with view-specific fallback text ("Loading Digest...", "Loading Meeting...") consistent with other lazy-loaded views.

### FIX-4: Dead import in MeetingView (FIXED)

**Severity**: Low
**Location**: `src/renderer/views/MeetingView.tsx`, line 7

`usePrismState` was imported from `../contexts/PrismContext` but never called anywhere in MeetingView. Dead import increases bundle size marginally and creates misleading dependency signals.

**Fix applied**: Removed the unused import.

---

## Frontend Issues Documented (Not Fixed -- Design Decisions)

### ISSUE-1: WorkflowsView has no `onBack` prop

**Severity**: Low
**Location**: ViewRouter line 258, WorkflowsView component signature

`WorkflowsView` is the only lazy-loaded view that accepts no `onBack` prop. All other views (CortexView, TaskBoardView, JiraBoardView, CalendarView, MemoryView, ActionsView, ActivityView, VisionView, EmailTemplatesView) accept `onBack: () => void`. This means there's no way to navigate back from WorkflowsView to the listening view, short of clicking the sidebar. This is inconsistent but may be intentional since WorkflowsView is a self-contained management screen.

### ISSUE-2: `tasks` view has no sidebar entry

**Severity**: Low
**Location**: `AppSidebar.tsx` nav sections vs. ViewRouter `view === 'tasks'` block

The `tasks` AppView is handled in ViewRouter (renders `<TaskBoardView>`) but has no corresponding entry in `AppSidebar.tsx`'s `navSections` array. The view is only reachable programmatically (e.g., via `setView('tasks')`). This may be intentional if TaskBoardView is accessed from within ListeningView's right panel rather than as a standalone route.

### ISSUE-3: Conditional rendering pattern causes full unmount/remount on view switch

**Severity**: Low (acceptable tradeoff)

ViewRouter uses `{view === 'X' && <Component />}` for every view, meaning each view is fully unmounted and remounted on every navigation. This discards all local state (scroll position, form inputs, filter selections, expanded panels). An alternative pattern would use `display: none` to hide inactive views, preserving state. However, the current pattern is correct for memory efficiency given that lazy-loaded views can be garbage-collected when inactive.

### ISSUE-4: `goHome` creates a new function reference on every render

**Severity**: Negligible

`const goHome = () => setView('listening')` is defined inside the render function, creating a new reference each render. This is passed as `onReset` to every ViewErrorBoundary and as `onBack` to every lazy-loaded view. In practice this has near-zero performance impact since these components don't memoize on `onBack` identity, but wrapping in `useCallback` would be more idiomatic.

---

## Backend Issues Documented (Not Fixed)

### BACKEND-1: `workflows` IPC namespace missing from preload and IPC bridge

**Severity**: Critical (for WorkflowsView functionality)
**Files**: `src/preload/index.ts`, `src/main/ipc-bridge.ts`, `src/global.d.ts`

`WorkflowsView` calls `(window as any).prism?.workflows` (line 108 of WorkflowsView.tsx) to access `.list()`, `.update()`, `.trigger()`, `.delete()`, `.getExecutions()`, and `.onExecuted()`. However:

- `src/preload/index.ts` does not expose a `workflows` namespace -- there is no `window.prism.workflows`
- `src/main/ipc-bridge.ts` has zero workflow-related IPC handlers
- `src/global.d.ts` does not declare a `workflows` property on `window.prism`

**Result**: WorkflowsView loads fine but immediately shows "Workflow API not available. The workflows IPC bridge is not wired up." because `wfApi?.list` is falsy. The view is entirely non-functional.

**Required backend work**:
1. Add `workflows` namespace to preload (`list`, `update`, `trigger`, `delete`, `getExecutions`, `onExecuted`)
2. Add `workflows:*` IPC handlers in ipc-bridge.ts delegating to a WorkflowManager service
3. Add `workflows` type declaration to `global.d.ts`
4. Create or wire up the WorkflowManager core service in bootstrap.ts

### BACKEND-2: Jira REST routes do not exist on the HTTP API

**Severity**: High (for JiraBoardView functionality)
**Files**: `src/core/api/routes/`, `src/core/api/server.ts`

`JiraBoardView` calls the Prism HTTP API at `localhost:3788` for Jira operations (`/jira/projects`, `/jira/search`, `/jira/issues/:key/subtasks`, `/jira/issues/:key/transitions`, etc.). The view correctly uses `fetch()` against the API (since no `window.prism.jira` namespace exists in the preload), but the backend Hono routes for these Jira endpoints have not been created.

The core Jira integration (`src/core/integrations/jira.ts`) exists and provides the underlying functionality, but no HTTP route module exposes it.

**Required backend work**:
1. Create `src/core/api/routes/jira.ts` with routes for projects, search, transitions, comments, worklogs
2. Mount the Jira routes in `src/core/api/server.ts`
3. Wire the Jira integration service through bootstrap into the route handler

### BACKEND-3: No `jira` IPC namespace in preload

**Severity**: Medium
**Files**: `src/preload/index.ts`, `src/global.d.ts`

There is no `window.prism.jira` namespace. JiraBoardView works around this by using direct HTTP API calls, but this means Jira operations bypass the IPC security boundary entirely. If the app is running with `nodeIntegration: false` and `contextIsolation: true` (which it should be), the fetch calls to localhost:3788 work fine, but a proper IPC namespace would be more consistent with other namespaces.

### BACKEND-4: Calendar, Email, and Teams views have no backend implementation

**Severity**: Medium (stub views exist for email/teams)
**Files**: `src/core/api/routes/`, `src/preload/index.ts`

- **CalendarView**: Renders but relies on `window.prism.calendar` which does not exist in the preload. The view likely hits the HTTP API directly (like JiraBoardView) or shows an error state.
- **Email view**: Stub only ("This view will be ported in a future session")
- **Teams view**: Stub only

The core integrations exist (`src/core/integrations/ms-graph.ts` for Outlook/Calendar) but no IPC or HTTP API routes expose them.

---

## Lazy Import Audit

| View | Import Pattern | Export Type | Correct? |
|------|---------------|-------------|----------|
| DigestView | `.then(m => ({ default: m.DigestView }))` | Named + default | Yes |
| MeetingView | `.then(m => ({ default: m.MeetingView }))` | Named + default | Yes |
| CortexView | Direct `import()` | Default export | Yes |
| TaskBoardView | Direct `import()` | Default export | Yes |
| JiraBoardView | Direct `import()` | Default export | Yes |
| CalendarView | Direct `import()` | Default export | Yes |
| WorkflowsView | Direct `import()` | Default export | Yes |
| MemoryView | Direct `import()` | Default export | Yes |
| ActionsView | Direct `import()` | Default export | Yes |
| ActivityView | Direct `import()` | Default export | Yes |
| VisionView | Direct `import()` | Default export | Yes |
| EmailTemplatesView | Direct `import()` | Default export | Yes |

All 12 lazy imports are correctly wired. Views with only named exports (DigestView, MeetingView) correctly use the `.then()` adapter to provide a synthetic default. Views with default exports use direct `import()`.

**Eager imports** (ListeningView, SettingsView) use named imports `{ ListeningView }` and `{ SettingsView }` respectively. Both files export named functions. ListeningView has no default export (correct for eager import). SettingsView has both named and default (correct either way).

---

## View File Existence Audit

All 14 view files referenced by ViewRouter exist on disk:

| Route | View File | Exists |
|-------|-----------|--------|
| `listening` | `ListeningView.tsx` | Yes |
| `settings` | `SettingsView.tsx` | Yes |
| `digest` | `DigestView.tsx` | Yes |
| `meeting` | `MeetingView.tsx` | Yes |
| `cortex` | `CortexView.tsx` | Yes |
| `tasks` | `TaskBoardView.tsx` | Yes |
| `jira-board` | `JiraBoardView.tsx` | Yes |
| `calendar` | `CalendarView.tsx` | Yes |
| `workflows` | `WorkflowsView.tsx` | Yes |
| `memory` | `MemoryView.tsx` | Yes |
| `actions` | `ActionsView.tsx` | Yes |
| `activity` | `ActivityView.tsx` | Yes |
| `vision` | `VisionView.tsx` | Yes |
| `email-templates` | `EmailTemplatesView.tsx` | Yes |
| `email` | (stub) | N/A |
| `teams` | (stub) | N/A |

No dead routes to non-existent files. All `AppView` union members in `src/shared/types.ts` are handled (either as real views or stubs).

---

## Prop Mismatch Audit

| View | Router passes | View expects | Match? |
|------|--------------|--------------|--------|
| ListeningView | 17 props (after fix) | 17 props | Yes |
| SettingsView | `onSaved` | `onSaved` | Yes |
| DigestView | `digestText, isDigesting, transcript, pipeline, onBack` | Same | Yes |
| MeetingView | 9 props | 9 optional props with defaults | Yes |
| CortexView | `onBack` | `onBack?` (optional) | Yes |
| TaskBoardView | `onBack` | `onBack` | Yes |
| JiraBoardView | `onBack` | `onBack` | Yes |
| CalendarView | `onBack` | `onBack` | Yes |
| WorkflowsView | (none) | (none) | Yes |
| MemoryView | `onBack` | `onBack` | Yes |
| ActionsView | `onBack` | `onBack` | Yes |
| ActivityView | `onBack` | `onBack` | Yes |
| VisionView | `onBack` | `onBack` | Yes |
| EmailTemplatesView | `onBack` | `onBack` | Yes |

No prop mismatches after fixes applied.

---

## Memory Leak Assessment

No memory leaks found in ViewRouter itself. The component:

1. Creates no subscriptions, intervals, or event listeners
2. Lazy-loaded components are properly wrapped in Suspense (module chunks are cached by the bundler after first load, not re-fetched)
3. ViewErrorBoundary is a class component that only holds error state -- no teardown needed
4. The `goHome` function closure is lightweight (captures `setView` from props)

Individual views manage their own subscriptions with proper cleanup (verified: WorkflowsView uses `mountedRef` + cleanup in `useEffect` returns; ActivityView uses `mountedRef`; ListeningView uses `mountedRef`).

---

## Files Modified

| File | Change |
|------|--------|
| `src/renderer/components/ViewRouter.tsx` | Added `componentDidUpdate` to ViewErrorBoundary; removed `chatResponses` from props; added Suspense to DigestView + MeetingView |
| `src/renderer/App.tsx` | Removed `chatResponses={chat.chatResponses}` prop pass |
| `src/renderer/views/ListeningView.tsx` | Removed deprecated `chatResponses` from Props interface |
| `src/renderer/views/MeetingView.tsx` | Removed dead `usePrismState` import |
