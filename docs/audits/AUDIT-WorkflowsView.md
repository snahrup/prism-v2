# AUDIT: WorkflowsView.tsx

**File**: `src/renderer/views/WorkflowsView.tsx` (469 lines)
**Date**: 2026-03-25
**Auditor**: 3-Pass Full Audit (Truth + Design + Modernization)

---

## PASS 1: TRUTH AUDIT — Data Flow Classification

### Architecture Map

```
WorkflowsView.tsx
  └─ window.prism.workflows.*       (preload/index.ts L601-633)
       └─ ipcRenderer.invoke(...)    (7 channels)
            └─ ipc-bridge.ts L1041-1074  (ipcMain.handle)
                 └─ *** ALL STUBS — return [], null, false, {success: false} ***
                      (no WorkflowStore or WorkflowEngine exists anywhere)

Agent tool path (also dead):
  bootstrap.ts → ToolRegistry.register(workflowTools)
    └─ src/core/tools/builtin/workflow.ts
         └─ ALL 4 tools execute = stub = throw Error('Not implemented')

Directive path (also dead):
  src/core/directives/plugins/workflow.ts
    └─ 3 directive plugins (workflow-create, workflow-trigger, workflow-list)
         └─ All call tool.execute() which throws 'Not implemented'

HTTP API path: NO WORKFLOW ROUTES EXIST
  └─ No file in src/core/api/routes/ for workflows
  └─ No workflow routes mounted in server.ts
```

### Data Flow Table

| Feature | Source | Flow | Classification | Notes |
|---------|--------|------|----------------|-------|
| List workflows | `wfApi.list()` | IPC `workflows:list` → ipc-bridge L1041 | **STUBBED** | Returns `[]` always. No WorkflowStore exists. |
| Get workflow | `wfApi.get(id)` | IPC `workflows:get` → ipc-bridge L1046 | **STUBBED** | Returns `null` always. Not called by UI. |
| Create workflow | `wfApi.create(wf)` | IPC `workflows:create` → ipc-bridge L1051 | **STUBBED** | Returns `{success: false, error: 'not yet implemented'}`. UI has NO create button/form anyway. |
| Update workflow | `wfApi.update(id, patch)` | IPC `workflows:update` → ipc-bridge L1056 | **STUBBED** | Returns `{success: false}`. Called by enable/disable toggle — silently fails. |
| Delete workflow | `wfApi.delete(id)` | IPC `workflows:delete` → ipc-bridge L1061 | **STUBBED** | Returns `false`. Called by delete button — silently fails. |
| Trigger workflow | `wfApi.trigger(id)` | IPC `workflows:trigger` → ipc-bridge L1066 | **STUBBED** | Returns `{success: false}`. Called by play button — silently fails. |
| Get executions | `wfApi.getExecutions(id, 10)` | IPC `workflows:executions` → ipc-bridge L1071 | **STUBBED** | Returns `[]` always. |
| Execution events | `wfApi.onExecuted(cb)` | IPC channel `workflows:executed` | **STUBBED** | Event is never emitted because no engine runs. |
| Builtin tools | `workflow.list/create/trigger/delete` | ToolRegistry → workflow.ts | **STUBBED** | All 4 tools `execute = stub` which throws `Error('Not implemented')`. |
| Directive plugins | `WORKFLOW CREATE/TRIGGER/LIST` | DirectiveRegistry → workflow.ts | **STUBBED** | All 3 plugins call tools that throw. |

### Critical Findings

| ID | Severity | Line(s) | Description |
|----|----------|---------|-------------|
| **TRUTH-001** | **CRITICAL** | Entire file | **The entire Workflows feature is a facade.** The view renders correctly against the type contracts, but every single backend handler is a hardcoded stub. There is no `WorkflowStore`, no `WorkflowEngine`, no scheduler, no SQLite table, no HTTP routes. The UI will always show "No workflows yet" because `list()` always returns `[]`. |
| **TRUTH-002** | **HIGH** | L170-178 | **Toggle enabled silently fails.** `handleToggleEnabled` calls `wfApi.update()` which returns `{success: false}`. The view never checks the return value — it calls `loadWorkflows()` after, which re-fetches `[]`, giving no user feedback that the operation failed. |
| **TRUTH-003** | **HIGH** | L180-193 | **Trigger silently fails.** `handleTrigger` calls `wfApi.trigger()` which returns `{success: false}`. No error feedback to user. The spinner shows briefly then disappears. |
| **TRUTH-004** | **HIGH** | L195-205 | **Delete silently fails.** Same pattern — `wfApi.delete()` returns `false`, never checked. |
| **TRUTH-005** | **MEDIUM** | L108 | **Unsafe `any` cast.** `(window as any).prism?.workflows` bypasses the typed `window.prism.workflows` definition in `global.d.ts` L214-222. The types exist and are correct. |
| **TRUTH-006** | **MEDIUM** | — | **No HTTP API routes.** Unlike every other feature (agents, blocks, memory, sessions, vision, etc.), workflows have no Hono route file. The dashboard has no way to access workflow data. |
| **TRUTH-007** | **LOW** | L1-6 | **Misleading header.** Comment says "Ported from Prism v1" but the backend is entirely unimplemented. The view design is ported, the functionality is not. |
| **TRUTH-008** | **LOW** | — | **Type/tool schema mismatch.** `WorkflowDefinition` in types.ts uses `actions: WorkflowAction[]` with `variableSources`, `templateId`, `recipients`. But the `workflow.create` tool schema expects `steps: string` (JSON-encoded). These are different models — the tool schema doesn't match the domain types. |

### Dead Code

| Line(s) | Item | Status |
|----------|------|--------|
| L40-51 | `formatTrigger()` function | **UNREACHABLE** — only called on workflows, which are always `[]` |
| L53-61 | `StatusIcon` component | **UNREACHABLE** — only used in execution history, which is always `[]` |
| L63-70 | `statusColor()` function | **UNREACHABLE** — same reason |
| L272-451 | Entire workflow list render | **UNREACHABLE** — never enters `.map()` because `workflows` is always `[]` |
| L460-469 | `SectionLabel` component | **UNREACHABLE** — only used inside expanded workflow detail |

### Missing Pieces for Feature Completion

1. **WorkflowStore** — SQLite persistence for workflow definitions + execution history
2. **WorkflowEngine** — Scheduler (cron/interval), event listener, execution runner
3. **Variable resolver** — Resolves `VariableSource` objects by querying Jira, Calendar, Email, Transcript, AI
4. **HTTP routes** — Hono route file for `/api/workflows/*`
5. **IPC bridge wiring** — Connect stub handlers to WorkflowStore/Engine
6. **Tool implementations** — Replace `stub` functions in `workflow.ts` builtin tools
7. **Create workflow UI** — The view has no form/modal to create workflows

---

## PASS 2: INTERFACE DESIGN AUDIT

### Visual Hierarchy

| Aspect | Assessment | Details |
|--------|------------|---------|
| Header | **Good** | Timer icon + title + subtitle with active count. Refresh button. Consistent with other views. |
| Empty state | **Fair** | Shows large faded icon + text. But no call-to-action button ("Create your first workflow") because create isn't wired. |
| Error state | **Good** | Red banner with AlertCircle icon. Clear error message. |
| Loading state | **Minimal** | Single centered spinner. No skeleton or explanatory text. |
| Workflow cards | **Good (untestable)** | Well-structured cards with expand/collapse, status dots, action buttons. Can't be visually verified since list is always empty. |
| Expanded detail | **Good (untestable)** | Sections for trigger, actions, variable sources, execution history, metadata. Well-organized. |

### Information Density

| Area | Issue | Line(s) |
|------|-------|---------|
| Header subtitle | Shows "0 workflows configured -- 0 active" which is accurate but uninformative for the stub state | L225-229 |
| Empty state | Missing context about what workflows CAN do — no examples, no templates, no "coming soon" indicator | L256-266 |
| Stats area | Run count, last/next run are all zero/undefined — adds noise with no signal when stubs are in place | L317-329 |

### Interaction States

| State | Implemented | Quality | Line(s) |
|-------|-------------|---------|---------|
| Loading | Yes | Minimal — spinner only, no text | L209-215 |
| Error | Yes | Good — red banner with icon | L240-253 |
| Empty | Yes | Fair — icon + text, no CTA | L256-266 |
| Hover on card | Yes | Background color change via inline event handlers | L291-292 |
| Expand/collapse | Yes | Framer Motion animation | L346-446 |
| Triggering spinner | Yes | Per-workflow loading state | L333-334 |
| Delete confirmation | **NO** | Delete is immediate — no confirmation dialog | L339 |
| Success/failure toast | **NO** | All operations fail silently | L170-205 |
| Disabled button states | **Partial** | Trigger button disables during execution, but enable/disable and delete have no disabled state | L333 |

### Design System Compliance

| Check | Status | Notes |
|-------|--------|-------|
| CSS custom properties | **Pass** | Uses `--bg-elevated`, `--border-default`, `--text-primary`, etc. throughout |
| `prism-grid-bg` class | **Pass** | Applied to root container |
| `prism-card` class | **Pass** | Applied to workflow cards |
| `prism-panel` class | **Pass** | Applied to detail panels |
| `mono-text` class | **Pass** | Applied to stats and metadata |
| `agent-dot` class | **Pass** | Used for enabled/disabled indicator |
| Typography | **Pass** | Uses `var(--font-ui)` and system font sizes |
| Color tokens | **Pass** | All colors from design system tokens |
| Inline styles vs CSS | **Issue** | Heavy inline style usage (L74-89 hoisted, but L220-466 all inline). No component-level CSS classes. |

### Accessibility

| Issue | Severity | Line(s) |
|-------|----------|---------|
| No ARIA labels on icon buttons | Medium | L333, L336, L339 — have `title` but no `aria-label` |
| Clickable div for expand/collapse | Medium | L287-293 — `div` with `onClick` instead of `button`. Not keyboard accessible. |
| No focus indicators | Medium | Inline `ICON_BTN` style has no `:focus-visible` outline |
| Color-only status differentiation | Low | Status dots use color alone (green/gray). No shape/text alternative. |
| No `role` on workflow list | Low | L270 — List container has no `role="list"` |

---

## PASS 3: MODERNIZATION AUDIT

### React Patterns

| Issue | Severity | Line(s) | Recommendation |
|-------|----------|---------|----------------|
| `(window as any)` cast | Medium | L108 | Use typed `window.prism.workflows` from `global.d.ts` |
| `mountedRef` anti-pattern | Low | L101-106 | Modern React: use AbortController or move async logic into useEffect cleanup. The mountedRef pattern is pre-React 18. |
| Multiple `useCallback` with shared deps | Low | L110-205 | Consider a custom `useWorkflows` hook to encapsulate all CRUD + state. Reduces prop threading. |
| Side-effect in state setter callback removed but extra useEffect added | Low | L164-168 | The `useEffect` for loading executions on expand works but couples expand state to data fetching. A custom hook would be cleaner. |
| No `useReducer` for complex state | Low | L94-99 | 5 related state variables (workflows, loading, error, expandedId, executions, triggering) — candidate for `useReducer`. |

### TypeScript

| Issue | Severity | Line(s) | Recommendation |
|-------|----------|---------|----------------|
| `any` cast on window | Medium | L108 | Remove cast — `window.prism` is typed in `global.d.ts` |
| No return type on component | Low | L93 | Add `JSX.Element` return type |
| No error typing | Low | L123-125 | `catch (err)` — `err` is `unknown`, `String(err)` is fragile. Use `err instanceof Error ? err.message : String(err)`. |
| Inline React.CSSProperties | Low | L74-89 | These are properly hoisted outside the component — good pattern. |

### Performance

| Issue | Severity | Line(s) | Recommendation |
|-------|----------|---------|----------------|
| Inline event handlers for hover | Low | L291-292 | `onMouseEnter/onMouseLeave` with `e.currentTarget.style` is imperative DOM manipulation. Use CSS `:hover` or a hover class. |
| `loadWorkflows` called after every mutation | Low | L174, L186, L200 | Full refetch after every create/update/delete/trigger. Should use optimistic updates or at minimum `setWorkflows` locally. |
| Framer Motion AnimatePresence on empty list | Negligible | L271 | AnimatePresence wraps an empty array — no perf impact but unnecessary. |

### Code Organization

| Issue | Recommendation |
|-------|----------------|
| 469 lines in one file | Acceptable size for a view, but helpers (L20-70) and style constants (L72-89) could be extracted if the file grows. |
| No custom hook | Extract `useWorkflows()` hook to encapsulate API calls, state, CRUD operations. View becomes pure render. |
| No error boundary integration | Wrapped by `ViewErrorBoundary` in ViewRouter — good. But internal errors (failed API calls) are swallowed with `console.error` only. |

### CSS / Styling

| Issue | Severity | Line(s) | Recommendation |
|-------|----------|---------|----------------|
| Heavy inline styles | Medium | L220-466 | 95%+ of styling is inline. Extract to CSS classes or CSS modules. Makes themes/overrides impossible. |
| Hover via JS instead of CSS | Low | L291-292 | Replace with CSS `:hover` pseudo-class on a dedicated class. |
| Magic numbers | Low | Various | `0.375rem`, `0.5625rem`, `0.0625rem` — not mapped to design system spacing tokens. |
| No responsive design | Low | — | Fixed layout with no breakpoints. Grid of variable sources (L395) uses `1fr 1fr` with no mobile fallback. |

### Event Cleanup

| Check | Status | Notes |
|-------|--------|-------|
| `onExecuted` listener cleanup | **Good** | L142 — returns unsub function in useEffect cleanup |
| `mountedRef` cleanup | **Good** | L105 — set to false on unmount |
| No interval/timer leaks | **Pass** | No `setInterval` or `setTimeout` in component |
| No EventEmitter leaks | **Pass** | Only IPC listener, properly cleaned |

---

## Summary Matrix

| Category | Findings | Critical | High | Medium | Low |
|----------|----------|----------|------|--------|-----|
| Truth | 8 | 1 | 3 | 3 | 1 |
| Design | 9 | 0 | 0 | 5 | 4 |
| Modernization | 15 | 0 | 0 | 3 | 12 |
| **Total** | **32** | **1** | **3** | **11** | **17** |

### Top-Level Verdict

**This is a well-crafted empty shell.** The frontend component is thoughtfully designed with good design system compliance, proper event cleanup, and thorough state handling — but it renders against a completely stubbed backend. Every IPC handler returns hardcoded empty/error values. There is no `WorkflowStore`, no `WorkflowEngine`, no HTTP routes, no SQLite schema, and the builtin agent tools all throw "Not implemented". The 3 directive plugins also route through the dead tools.

The view will always show "No workflows yet" in its current state. All action buttons (trigger, enable/disable, delete) silently fail with no user feedback.

**Recommendation**: Either (a) implement the full workflow engine backend or (b) hide the Workflows nav item from the sidebar until the backend exists. Shipping a view that presents interactive controls for a non-functional system is misleading.
