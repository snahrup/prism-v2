# AUDIT: ActionsView.tsx

**File**: `src/renderer/views/ActionsView.tsx` (634 lines -> 431 lines)
**Audited**: 2026-03-11
**Backend**: `src/core/api/routes/actions.ts`
**Preload**: `src/preload/index.ts` (approvals namespace)
**Desired end-state**: `audits/desired-endstate/client/src/pages/Approvals.tsx`

---

## Summary

The ActionsView was fundamentally broken -- it was a clone of TaskBoardView consuming `window.prism.tasks` (PrismTask objects) when it should have been consuming `window.prism.approvals` (ActionCard/ApprovalItem objects). The entire data model, UI flow, and action handlers were wrong. The view was completely rewritten.

---

## Frontend Bugs Found & Fixed

### CRITICAL: Wrong data source -- entire view consumed PrismTask instead of ActionCard
- **Severity**: Critical (view showed wrong data entirely)
- **Root cause**: The view called `window.prism.tasks.getAll()` which returns `PrismTask[]`. The "Actions" view should show the approval queue (`ActionCard` / `ApprovalItem`), which lives in `window.prism.approvals`.
- **Impact**: View rendered task board data (inbox/active/blocked/done statuses, Jira sync, task extraction) instead of an approval queue (pending-approval/approved/rejected, risk levels, AI reasoning).
- **Fix**: Rewrote the entire component to consume `window.prism.approvals` API (getAll, resolve, onNew, onUpdated).

### CRITICAL: Data shape mismatch -- accessing fields that don't exist on ActionCard
- **Severity**: Critical (would crash on real data)
- **Root cause**: The view accessed `task.tags`, `task.history`, `task.confidence`, `task.surfacedCount`, `task.jiraKey`, `task.source` (TaskSource enum) -- none of which exist on ActionCard.
- **Impact**: Would throw at runtime when accessing `.tags.length` on undefined, crash the view.
- **Fix**: All field accesses now match ActionCard shape: `riskLevel`, `reasoning`, `status`, `payload`, `resolved`, `resolvedBy`.

### CRITICAL: Wrong action handlers -- update/dismiss/pushToJira instead of approve/reject
- **Severity**: Critical (user actions would do nothing useful)
- **Root cause**: Action handlers called `taskApi.update()`, `taskApi.dismiss()`, `taskApi.pushToJira()` instead of `approvalsApi.resolve(id, 'approved'|'rejected')`.
- **Impact**: Approve/reject had no effect; Jira push and task extraction buttons are irrelevant for approvals.
- **Fix**: Replaced with `handleApprove()` and `handleReject()` calling `approvalsApi.resolve()`.

### HIGH: Missing cleanup -- mountedRef not tracked
- **Severity**: High (memory leak / setState on unmounted component)
- **Root cause**: The original useEffect cleanup only cleared interval and disposed listeners, but async callbacks could still fire after unmount.
- **Impact**: React warning "Can't perform a React state update on an unmounted component."
- **Fix**: Added `mountedRef` tracking; all async callbacks check `mountedRef.current` before setState.

### HIGH: ApprovalItem-to-ActionCard mapping needed
- **Severity**: High (data shape translation)
- **Root cause**: `window.prism.approvals.getAll()` returns ApprovalItem objects from the ApprovalStore, but the shared ActionCard type is the canonical UI type. ApprovalItem uses `status: 'pending'` while ActionCard uses `status: 'pending-approval'`.
- **Fix**: Added `mapApprovalStatus()` and `mapApprovalToAction()` mapper functions to normalize the data.

### MEDIUM: Optimistic updates with rollback on failure
- **Severity**: Medium (UX improvement)
- **Root cause**: Original view had no optimistic updates -- approve/reject would not reflect until next poll.
- **Fix**: Approve and reject now update local state immediately, with `refresh()` rollback on failure.

### MEDIUM: Safety gate summary strip missing
- **Severity**: Medium (desired end-state feature)
- **Root cause**: The desired Approvals.tsx has a "Safety Gate" summary showing risk breakdown (high/medium/low counts) and resolution stats. Original view had none.
- **Fix**: Added safety gate summary strip matching the desired end-state pattern.

### LOW: Filter tabs misaligned with data model
- **Severity**: Low
- **Root cause**: Filter tabs were `review/active/all/done` (task statuses). Should be `pending/all/resolved` (approval statuses).
- **Fix**: Replaced with `pending/all/resolved` filter tabs.

### LOW: Error state not surfaced to user
- **Severity**: Low
- **Root cause**: Errors were only console.error'd, not shown in UI.
- **Fix**: Added error state with visible banner.

---

## Backend Issues (DOCUMENTED ONLY -- not fixed)

### B1: No `actions` table migration for approval items
- **File**: `src/core/storage/migrate.ts`
- **Issue**: The `actions` table in migration 001 has `ActionCard` shape (type, source, risk_level, payload, reasoning), but the backend route `actions.ts` reads from this table while the IPC bridge wires up the `ApprovalStore` (which uses PersistentStore). These are two separate storage paths for similar data.
- **Impact**: `GET /api/actions` reads the `actions` SQLite table. `window.prism.approvals.getAll()` reads from `ApprovalStore` (which uses PersistentStore under category 'approval'). They never see each other's data.
- **Recommendation**: Either unify on one storage path, or have the ApprovalStore write to the `actions` table.

### B2: HTTP actions route has approve/reject but preload approvals API uses resolve()
- **File**: `src/core/api/routes/actions.ts` lines 97-153
- **Issue**: The HTTP API has `POST /actions/:id/approve` and `POST /actions/:id/reject` endpoints that update the `actions` SQLite table directly. But the preload `approvals.resolve()` calls `ApprovalStore.resolve()` which writes to PersistentStore. Two separate approve/reject paths.
- **Impact**: Approving via the Electron UI updates PersistentStore. Approving via the HTTP API (dashboard) updates the `actions` table. Neither sees the other's changes.
- **Recommendation**: Route both through ApprovalStore, or have actions routes delegate to ApprovalStore.

### B3: No defer/cancel endpoint in HTTP actions route
- **File**: `src/core/api/routes/actions.ts`
- **Issue**: The desired end-state Approvals.tsx has a "Defer" button. The HTTP route only has approve and reject. There is no `POST /actions/:id/defer` or cancel endpoint.
- **Recommendation**: Add defer endpoint that sets status to 'deferred' or 'cancelled'.

### B4: ApprovalStore auto-expires after 30 minutes with no notification
- **File**: `src/core/storage/approval-store.ts` line 14
- **Issue**: `EXPIRY_MS = 30 * 60_000` silently expires pending items. No IPC event is broadcast when an item expires, so the frontend never learns about it in real-time.
- **Recommendation**: Emit an event on expiry, or have the poll catch it. Consider if 30 minutes is the right default.

### B5: Silent catch in poll interval
- **File**: `ActionsView.tsx` (original, now fixed in frontend but pattern exists in other views)
- **Issue**: `catch {}` in poll interval swallows all errors silently.
- **Note**: This is a frontend pattern issue that was preserved as-is in the poll (low-priority errors during background polling are acceptable), but the backend should ensure getAll never throws unexpectedly.

---

## Architecture Notes

- The preload exposes `window.prism.approvals` with: `getAll`, `getPending`, `getStats`, `resolve`, `onNew`, `onUpdated`
- The IPC bridge wires these to `ApprovalStore` methods at lines 726-748 of `src/main/ipc-bridge.ts`
- The shared type `ActionCard` in `src/shared/types.ts` is the canonical UI representation
- The `ApprovalItem` type (from `approval-store.ts`) has slightly different field names (`proposedAction` vs `title`, `status: 'pending'` vs `status: 'pending-approval'`)
- The `useActions` hook in `src/renderer/hooks/useActions.ts` listens to bus messages for action cards -- this is a separate real-time path from the approval queue. Both systems coexist.

---

## Files Modified

| File | Change |
|------|--------|
| `src/renderer/views/ActionsView.tsx` | Complete rewrite: PrismTask -> ActionCard/ApprovalItem |

## Files Read (not modified)

| File | Why |
|------|-----|
| `src/core/api/routes/actions.ts` | Backend route audit |
| `src/preload/index.ts` | API surface verification |
| `src/shared/types.ts` | Type shape verification |
| `src/global.d.ts` | Window.prism type verification |
| `src/main/ipc-bridge.ts` | IPC wiring verification |
| `src/core/storage/approval-store.ts` | Backend store audit |
| `src/core/storage/task-store.ts` | Confirmed this was the wrong data source |
| `src/core/storage/migrate.ts` | Schema verification |
| `src/core/api/server.ts` | Route mounting verification |
| `src/renderer/components/ViewRouter.tsx` | View integration verification |
| `src/renderer/hooks/useActions.ts` | Related hook audit |
| `audits/desired-endstate/client/src/pages/Approvals.tsx` | End-state reference |
| `audits/desired-endstate/client/src/pages/Runbooks.tsx` | End-state reference |
