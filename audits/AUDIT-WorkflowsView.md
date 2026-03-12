# Audit: WorkflowsView

**File**: `src/renderer/views/WorkflowsView.tsx` (430 lines -> 305 lines)
**Backend**: `src/preload/index.ts`, `src/core/api/routes/actions.ts`, `src/core/tools/builtin/workflow.ts`
**Types**: `src/shared/types.ts`
**Desired end-state reference**: `audits/desired-endstate/client/src/pages/Runbooks.tsx`
**Auditor**: Claude Code
**Date**: 2026-03-11
**Status**: Frontend FIXED / Backend DOCUMENTED

---

## Summary

WorkflowsView is **dead on arrival** -- it references `window.prism.workflows` which does not exist anywhere in the preload bridge, IPC bridge, or global type declarations. The entire view renders a spinner, immediately falls through to the `!wfApi?.list` guard, and shows an empty list with zero user feedback about why. Beyond that, the view had several React anti-patterns including stale closures, state updates after unmount, side effects inside state setters, unused imports, and no error state UI.

Backend workflow infrastructure exists only as stubs (`workflow.ts` tools all throw "Not implemented") and directive plugins that delegate to those stubs. No HTTP API routes exist for workflows. No IPC handlers exist. The `actions.ts` route is for a different concept (ActionCards) and has no relationship to WorkflowDefinition/WorkflowExecution.

---

## Frontend Bugs FIXED

### F-01: Unused import `Plus`
- **Severity**: Low (lint warning, dead code)
- **Line**: 11
- **Fix**: Removed `Plus` from lucide-react imports.

### F-02: Unused import `WorkflowTriggerType`
- **Severity**: Low (lint warning, dead code)
- **Line**: 15
- **Fix**: Removed `WorkflowTriggerType` from type imports.

### F-03: `onBack` prop accepted but never used
- **Severity**: Medium (misleading API contract)
- **Detail**: The component accepts `onBack: () => void` in its props interface but never renders a back button or calls it anywhere. ViewRouter passes `goHome` to this prop for no reason.
- **Fix**: Removed `onBack` from the component signature and the props interface. Updated `ViewRouter.tsx` line 249 to stop passing the prop.

### F-04: Missing API namespace -- `window.prism.workflows` does not exist
- **Severity**: CRITICAL (entire view non-functional)
- **Detail**: The component reads `(window as any).prism.workflows` on line 85. This namespace is not defined in:
  - `src/preload/index.ts` (no `workflows` section)
  - `src/global.d.ts` (no `workflows` on `Window.prism`)
  - `src/main/ipc-bridge.ts` (no `workflow:*` IPC handlers)
- **Impact**: `wfApi` is always `undefined`. The `!wfApi?.list` guard silently exits `loadWorkflows`, sets `loading=false`, and shows an empty list with no explanation.
- **Fix**: Changed to defensive access `(window as any).prism?.workflows` to avoid crash if `prism` itself is undefined. Added explicit error state when API is unavailable: "Workflow API not available. The workflows IPC bridge is not wired up."

### F-05: Stale closure in `loadWorkflows` and `loadExecutions`
- **Severity**: Medium (correctness)
- **Detail**: `wfApi` is captured in render scope but `loadWorkflows` and `loadExecutions` both use it via closure without listing it in `useCallback` deps. If `wfApi` reference changes between renders (unlikely but possible), the callbacks would use stale references.
- **Fix**: Added `wfApi` to the dependency arrays of `loadWorkflows`, `loadExecutions`, `handleToggleEnabled`, `handleTrigger`, and `handleDelete`.

### F-06: State updates after unmount
- **Severity**: Medium (React warning, potential crash)
- **Detail**: Multiple async callbacks (`loadWorkflows`, `loadExecutions`, `handleTrigger`, `handleDelete`, `handleToggleEnabled`) perform `setState` after their `await` without checking if the component is still mounted. If the user navigates away during an API call, React will warn about state updates on unmounted components.
- **Fix**: Added `mountedRef` via `useRef(true)`, set to `false` on cleanup. All async state setters now guard with `if (!mountedRef.current) return`.

### F-07: Side effect inside state setter (`toggleExpand`)
- **Severity**: Medium (anti-pattern, stale reads)
- **Detail**: `toggleExpand` calls `loadExecutions(id)` inside the `setExpandedId` updater function. State setter functions should be pure -- side effects inside them can fire during React's batching/concurrent rendering and read stale closure values.
- **Fix**: Extracted the `loadExecutions` call into a separate `useEffect` that watches `expandedId` and `executions`, firing `loadExecutions` when a newly-expanded ID has no cached executions.

### F-08: Potential null crash on `variableSources`
- **Severity**: Medium (runtime crash)
- **Detail**: Line 330 calls `Object.keys(a.variableSources)` which will throw `TypeError: Cannot convert undefined or null to object` if `variableSources` is undefined. While the TypeScript type marks it as required, backend stubs or incomplete data could return actions without it.
- **Fix**: Added null guard: `a.variableSources && Object.keys(a.variableSources).length > 0` and `Object.entries(a.variableSources || {})`.

### F-09: Potential null crash on `exec.actionResults`
- **Severity**: Medium (runtime crash)
- **Detail**: Line 360 accesses `exec.actionResults.length` without null check. If the backend returns an execution without `actionResults`, this crashes.
- **Fix**: Added guard: `exec.actionResults && exec.actionResults.length > 0`.

### F-10: Style helper functions recreated every render
- **Severity**: Low (performance)
- **Detail**: `btnOutline()` and `iconBtn()` are called in JSX on every render, creating new object references each time. This prevents React's shallow comparison optimization.
- **Fix**: Converted to module-level `const BTN_OUTLINE` and `const ICON_BTN` constants.

### F-11: No error state UI
- **Severity**: High (UX: silent failure)
- **Detail**: All catch blocks only `console.error`. The user sees a blank list with no indication that something went wrong. This violates the "anti-black-box" philosophy.
- **Fix**: Added `error` state and a visible error banner below the header with the error message.

### F-12: `useEffect` cleanup doesn't guard `unsub` type
- **Severity**: Low (defensive programming)
- **Detail**: The `useEffect` for `onExecuted` returns `unsub` directly. If `wfApi.onExecuted` returns something other than a function (e.g., undefined from a mock), this silently fails. Not a crash but sloppy.
- **Fix**: Wrapped in `() => { if (typeof unsub === 'function') unsub(); }`.

### F-13: `loadWorkflows` doesn't validate API return type
- **Severity**: Low (defensive programming)
- **Detail**: `setWorkflows(list)` assumes `list` is an array. If the API returns `null`, `undefined`, or an object, downstream `.map()`, `.length`, `.filter()` will crash.
- **Fix**: Added `Array.isArray(list) ? list : []` guard. Same for `loadExecutions`.

---

## Backend Issues DOCUMENTED (not fixed)

### B-01: No `workflows` namespace in preload bridge
- **File**: `src/preload/index.ts`
- **Severity**: CRITICAL (blocker)
- **Detail**: The preload script exposes 17 namespaces on `window.prism` but `workflows` is not one of them. The view expects `list`, `getExecutions`, `update`, `trigger`, `delete`, and `onExecuted` methods.
- **Required**: Add a `workflows` section to `contextBridge.exposeInMainWorld('prism', { ... })` with IPC wrappers for:
  - `list` -> `ipcRenderer.invoke('workflows:list')`
  - `getExecutions` -> `ipcRenderer.invoke('workflows:getExecutions', workflowId, limit)`
  - `update` -> `ipcRenderer.invoke('workflows:update', id, patch)`
  - `trigger` -> `ipcRenderer.invoke('workflows:trigger', id)`
  - `delete` -> `ipcRenderer.invoke('workflows:delete', id)`
  - `onExecuted` -> `onChannel('workflows:executed', cb)`

### B-02: No `workflows` in `global.d.ts` type declaration
- **File**: `src/global.d.ts`
- **Severity**: CRITICAL (blocker, co-dependent with B-01)
- **Detail**: The `Window.prism` type declaration does not include a `workflows` section. This forces the view to use `(window as any)` cast, losing all type safety.

### B-03: No workflow IPC handlers in `ipc-bridge.ts`
- **File**: `src/main/ipc-bridge.ts`
- **Severity**: CRITICAL (blocker, co-dependent with B-01)
- **Detail**: Even if the preload bridge is wired up, there are no `ipcMain.handle('workflows:*')` handlers to service the requests. These handlers need to be created and wired to a workflow engine service.

### B-04: Workflow tools are all stubs
- **File**: `src/core/tools/builtin/workflow.ts`
- **Severity**: HIGH (backend incomplete)
- **Detail**: All 4 workflow tools (`workflow.list`, `workflow.create`, `workflow.trigger`, `workflow.delete`) have `execute: stub` where `stub` throws `'Not implemented -- wire to integration client'`. These tools exist in the tool registry (registered via `bootstrap.ts`) but cannot execute.

### B-05: No workflow engine / service
- **Severity**: HIGH (missing infrastructure)
- **Detail**: There is no `src/core/workflows/` directory, no workflow engine, no scheduler, no execution runner. The type system defines `WorkflowDefinition`, `WorkflowExecution`, `WorkflowAction`, `WorkflowTrigger`, and `VariableSource` in `shared/types.ts`, but there is no implementation that:
  - Persists workflows to SQLite
  - Schedules cron/interval triggers
  - Resolves variable sources (jira, calendar, email, transcript, cortex, ai, date, static)
  - Executes workflow actions (email-send, teams-message, jira-update, custom)
  - Manages execution history
  - Integrates with the approval system

### B-06: No workflow HTTP API routes
- **Severity**: HIGH (no REST API)
- **Detail**: `src/core/api/routes/` has no `workflows.ts` route file. The `actions.ts` route handles `ActionCard` CRUD, which is a different concept from `WorkflowDefinition` + `WorkflowExecution`. There is no HTTP API for the dashboard to interact with workflows either.

### B-07: Workflow directives delegate to stub tools
- **File**: `src/core/directives/plugins/workflow.ts`
- **Severity**: MEDIUM (cascading from B-04)
- **Detail**: The 3 workflow directive plugins (`workflow-create`, `workflow-trigger`, `workflow-list`) correctly delegate to the tool registry but will always get "Not implemented" errors because the underlying tools are stubs.

---

## Desired End-State Gap Analysis

The reference `Runbooks.tsx` from the desired end-state shows a significantly different UX paradigm:

| Feature | Current (WorkflowsView) | Desired (Runbooks) |
|---|---|---|
| **Layout** | Flat list with expand/collapse | Grid cards + recent executions section |
| **Detail view** | Inline expand panel | Modal dialog with steps + execution simulation |
| **Safety levels** | Not present | read/draft/execute/bounded badges |
| **Step visualization** | Actions list only | Numbered steps with descriptions + expected output |
| **Execution simulation** | Not present | Animated step-by-step progress with toast notification |
| **Execution reports** | Inline in expand panel | Separate section + detail dialog with per-step receipt/output |
| **Prerequisites** | Not shown | Listed in detail dialog |
| **Stats** | Run count + last/next run | Execution count + avg duration + success rate |
| **Approval badge** | Per-action "approval required" tag | Per-runbook "Requires approval" indicator |
| **Data source** | IPC bridge (window.prism.workflows) | Mock data import |

The desired end-state uses shadcn/ui components (Card, Badge, Button, Dialog) and a different motion library (`@/components/motion`), neither of which exist in Prism v2. Adapting the UX pattern without those dependencies would require significant work.

---

## Files Modified

| File | Change |
|---|---|
| `src/renderer/views/WorkflowsView.tsx` | Fixed F-01 through F-13 |
| `src/renderer/components/ViewRouter.tsx` | Removed `onBack={goHome}` prop from WorkflowsView (line 249) |
