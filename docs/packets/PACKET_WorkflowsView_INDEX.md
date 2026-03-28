# PACKET INDEX: WorkflowsView Remediation

**Source Audit**: `docs/audits/AUDIT-WorkflowsView.md`
**Date**: 2026-03-25
**Total Packets**: 7
**Estimated Total Effort**: ~14-20 hours (includes backend implementation)

---

## Sequencing Rationale

Packet 1 is a triage decision: hide the nav item or commit to building the backend. If hiding, only Packet 1 ships and the rest is deferred. If building, Packets 2-3 create the backend engine and persistence. Packet 4 wires the IPC bridge to the real backend. Packet 5 adds the create workflow UI (currently missing). Packet 6 adds error feedback and confirmation dialogs. Packet 7 is modernization polish.

Packets 2-4 MUST ship together (backend + wiring). Packet 5 depends on 2-4. Packets 6-7 are independent.

---

## Packet 1: Triage — Hide or Build

**Priority**: P0
**Effort**: 15 min (hide path) or 0 min (decision to build)
**Files**: `src/renderer/components/AppSidebar.tsx`, `src/renderer/components/ViewRouter.tsx`

### Decision Required

The Workflows feature is a complete facade. Every backend handler returns stubs. Two paths:

**Path A — Hide**: Remove the Workflows entry from the sidebar navigation. Keep the view file for when the backend is ready. Add a `// TODO: re-enable when WorkflowEngine is implemented` comment.

**Path B — Build**: Proceed with Packets 2-7 to implement the full workflow engine.

### Tasks (Path A only)

1. Comment out or conditionally hide the "Workflows" nav item in `AppSidebar.tsx`
2. Add a comment in `ViewRouter.tsx` at the workflows case noting it's deferred
3. Optionally: Show "Coming Soon" badge if keeping the nav item visible but disabled

### Acceptance Criteria
- Users do not land on a non-functional page
- No confusion about what works and what doesn't

---

## Packet 2: WorkflowStore — SQLite Persistence

**Priority**: P1 (if building)
**Effort**: 3-4 hours
**Files**: `src/core/storage/workflow-store.ts` (NEW), `src/core/storage/migrate.ts`

### Tasks

1. **Create `workflow-store.ts`** with methods:
   - `createWorkflow(def: Omit<WorkflowDefinition, 'id' | 'created' | 'updated' | 'runCount'>): WorkflowDefinition`
   - `getWorkflow(id: string): WorkflowDefinition | null`
   - `listWorkflows(filter?: { enabled?: boolean }): WorkflowDefinition[]`
   - `updateWorkflow(id: string, patch: Partial<WorkflowDefinition>): WorkflowDefinition`
   - `deleteWorkflow(id: string): boolean`
   - `recordExecution(exec: WorkflowExecution): void`
   - `getExecutions(workflowId: string, limit?: number): WorkflowExecution[]`
2. **Add migration** in `migrate.ts` for two tables:
   - `workflows` — id, name, description, trigger_json, actions_json, enabled, created, updated, last_run, next_run, run_count
   - `workflow_executions` — id, workflow_id, status, started, completed, resolved_variables_json, action_results_json, error
3. **Use core.db** (not memory.db) — workflows are persistent cross-session data
4. **Add FTS5 index** on workflow name + description for future search

### Acceptance Criteria
- CRUD operations work against SQLite
- Execution history is persisted and queryable
- Migration runs cleanly on fresh DB and existing DB

---

## Packet 3: WorkflowEngine — Scheduler + Executor

**Priority**: P1 (if building)
**Effort**: 4-6 hours
**Files**: `src/core/workflows/engine.ts` (NEW), `src/core/workflows/variable-resolver.ts` (NEW), `src/core/bootstrap.ts`

### Tasks

1. **Create `engine.ts`** — WorkflowEngine class:
   - `start()` / `stop()` lifecycle methods
   - Cron scheduler using `node-cron` or a lightweight alternative
   - Interval scheduler using `setInterval` with proper cleanup
   - Event-triggered workflows listening on the AgentBus
   - `triggerWorkflow(id: string): Promise<WorkflowExecution>` — manual trigger
   - Execution runner: resolve variables -> execute actions in sequence -> record results
   - Emit `workflows:executed` event on completion
2. **Create `variable-resolver.ts`** — resolves `VariableSource` objects:
   - `date` — format current date
   - `jira` — query JiraClient with JQL
   - `calendar` — query MSGraphClient for upcoming events
   - `email` — query MSGraphClient for recent emails
   - `transcript` — pull from WorkingMemory transcript buffer
   - `static` — return literal value
   - `cortex` — pull from memory blocks
   - `ai` — query Claude with assembled context
3. **Wire into `bootstrap.ts`** — create WorkflowEngine with deps, start on boot, stop on shutdown
4. **Implement action executors**:
   - `email-send` — use MSGraphClient.sendMail
   - `teams-message` — use TeamsClient (if wired)
   - `jira-update` — use JiraClient
   - `custom` — log observation, no-op for now

### Acceptance Criteria
- Cron/interval workflows execute on schedule
- Manual trigger works via `triggerWorkflow()`
- Variable sources resolve real data from integrations
- Execution results are persisted via WorkflowStore

---

## Packet 4: Wire IPC Bridge + Tools + HTTP Routes

**Priority**: P1 (if building)
**Effort**: 2-3 hours
**Files**: `src/main/ipc-bridge.ts`, `src/core/tools/builtin/workflow.ts`, `src/core/api/routes/workflows.ts` (NEW), `src/core/api/server.ts`, `src/core/directives/plugins/workflow.ts`

### Tasks

1. **Replace IPC stubs in `ipc-bridge.ts`** (L1041-1074):
   - `workflows:list` → `workflowStore.listWorkflows()`
   - `workflows:get` → `workflowStore.getWorkflow(id)`
   - `workflows:create` → `workflowStore.createWorkflow(def)`
   - `workflows:update` → `workflowStore.updateWorkflow(id, patch)`
   - `workflows:delete` → `workflowStore.deleteWorkflow(id)`
   - `workflows:trigger` → `workflowEngine.triggerWorkflow(id)`
   - `workflows:executions` → `workflowStore.getExecutions(id, limit)`
2. **Emit `workflows:executed` IPC event** when engine completes an execution
3. **Replace tool stubs in `workflow.ts`** — point `execute` to WorkflowStore/Engine methods
4. **Create `routes/workflows.ts`** — Hono routes for `/api/workflows/*`:
   - `GET /` — list
   - `GET /:id` — get
   - `POST /` — create
   - `PATCH /:id` — update
   - `DELETE /:id` — delete
   - `POST /:id/trigger` — trigger
   - `GET /:id/executions` — execution history
5. **Mount in `server.ts`** — `app.route('/api/workflows', workflowRoutes)`
6. **Verify directive plugins** still work (they call tools, which now have real implementations)

### Acceptance Criteria
- `window.prism.workflows.list()` returns real data from SQLite
- Create/update/delete/trigger all work end-to-end
- HTTP API is accessible from dashboard
- Dashboard can be extended to show workflow data

---

## Packet 5: Create Workflow UI

**Priority**: P2
**Effort**: 2-3 hours
**Files**: `src/renderer/views/WorkflowsView.tsx`

### Tasks

1. **Add "Create Workflow" button** in header next to Refresh
2. **Create workflow form modal/drawer** with fields:
   - Name (text input, required)
   - Description (textarea, optional)
   - Trigger type selector (cron / interval / event / manual)
   - Trigger config (cron expression input, interval minutes, event name — conditional on type)
   - Actions list with add/remove capability:
     - Action type selector (email-send, teams-message, jira-update, custom)
     - Recipients (for email/teams)
     - Template selection (for email)
     - Variable sources editor (key-value pairs with source type selector)
     - Approval toggle
3. **Form validation** — required fields, cron expression format, interval range
4. **Submit handler** — calls `wfApi.create()` and refreshes list
5. **Design**: Match Claude Cowork aesthetic — warm tones, glassmorphism panels, design system tokens

### Acceptance Criteria
- Users can create workflows through the UI
- Form validates inputs before submission
- New workflow appears in list after creation
- Modal/drawer follows design system

---

## Packet 6: Error Feedback + Delete Confirmation

**Priority**: P2
**Effort**: 1 hour
**Files**: `src/renderer/views/WorkflowsView.tsx`

### Tasks

1. **Check return values from all mutations**:
   - `handleToggleEnabled` (L170-178): Check `wfApi.update()` return for `success: false` and show error
   - `handleTrigger` (L180-193): Check `wfApi.trigger()` return and show success/error toast
   - `handleDelete` (L195-205): Check `wfApi.delete()` return and show error if failed
2. **Add delete confirmation dialog** — "Delete workflow 'X'? This cannot be undone."
3. **Add toast/notification system** or inline status messages for operation results:
   - "Workflow triggered successfully" (green)
   - "Workflow enabled/disabled" (info)
   - "Failed to delete workflow: [reason]" (red)
4. **Add error boundaries** for individual workflow cards so one bad card doesn't crash the list

### Acceptance Criteria
- All mutations provide user-visible feedback on success and failure
- Delete requires confirmation
- Errors are surfaced clearly, not swallowed in console.error

---

## Packet 7: Modernization Polish

**Priority**: P3
**Effort**: 1-2 hours
**Files**: `src/renderer/views/WorkflowsView.tsx`, `src/renderer/hooks/useWorkflows.ts` (NEW)

### Tasks

1. **Extract `useWorkflows` hook** — encapsulate all state + CRUD + API calls:
   - `workflows`, `loading`, `error`, `expandedId`, `executions`, `triggering`
   - `loadWorkflows()`, `loadExecutions()`, `toggleEnabled()`, `trigger()`, `deleteWorkflow()`, `toggleExpand()`
   - View becomes pure render with destructured hook values
2. **Remove `(window as any)` cast** (L108) — use typed `window.prism.workflows`
3. **Replace `mountedRef` pattern** with `AbortController` in async operations
4. **Replace inline hover handlers** (L291-292) with CSS `:hover` class
5. **Fix file header comment** (L1-6) — remove "Ported from Prism v1" since backend was never ported
6. **Add ARIA labels** to icon buttons (trigger, enable/disable, delete)
7. **Make expand/collapse row a `button`** instead of a clickable `div` (L287)
8. **Add `role="list"`** to workflow list container
9. **Improve error typing** — replace `String(err)` with proper `Error` instance checking

### Acceptance Criteria
- Custom hook extracts all business logic from the view
- No `any` casts remain
- All interactive elements are keyboard accessible
- TypeScript strict mode passes with no warnings
