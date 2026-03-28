# AUDIT: TaskBoardView.tsx

**File**: `src/renderer/views/TaskBoardView.tsx` (610 lines)
**Date**: 2026-03-25
**Auditor**: 3-Pass Full Audit (Truth + Design + Modernization)

---

## PASS 1: TRUTH AUDIT — Data Flow Classification

### Architecture Map

```
TaskBoardView.tsx
  └─ (window as any).prism.tasks.*     (L75, cast to `any`)
       └─ preload/index.ts L229-268    (contextBridge.exposeInMainWorld)
            └─ ipcRenderer.invoke(...)  (7 channels + 3 event listeners)
                 └─ ipc-bridge.ts L611-676   (ipcMain.handle)
                      ├─ TaskStore           (src/core/storage/task-store.ts)
                      │    └─ PersistentStore (SQLite, category='task')
                      ├─ TaskAgent.triggerManual()  (src/core/agents/task-agent.ts)
                      │    └─ Claude Sonnet (claude-sonnet-4-6) — JSON extraction
                      └─ ChatAgent.handleMessage()  (for Jira push)
                           └─ JiraClient (src/core/integrations/jira.ts)

Real-time events (IPC push):
  TaskStore.emit('new'|'updated'|'removed')
    → ipc-bridge broadcast('tasks:new'|'tasks:updated'|'tasks:removed')
      → preload onChannel → renderer callbacks (L98-106)
```

### Data Flow Table

| Feature | Source | Flow | Classification | Line(s) | Notes |
|---------|--------|------|----------------|---------|-------|
| Load all tasks | `taskApi.getAll()` | IPC → TaskStore.getAll() → Map → sorted array | **REAL** | L79-88 | Loads from PersistentStore on startup, returns all tasks sorted by `updated` desc |
| Update task (status/priority) | `taskApi.update(id, patch)` | IPC → TaskStore.update() → history entry + persist | **REAL** | L122-126 | Adds history entries with actor='human', persists to SQLite |
| Dismiss task | `taskApi.dismiss(id)` | IPC → TaskStore.dismiss() → Map.delete + PersistentStore.delete | **REAL** | L128-132 | Permanent deletion, no undo |
| Create manual task | `taskApi.createManual(input)` | IPC → TaskStore.createManual() → persist + emit | **REAL** | L152-157 | Sets source='manual', confidence=1.0, status='inbox' |
| Trigger AI extraction | `taskApi.triggerExtraction()` | IPC → TaskAgent.triggerManual() → Claude query → parse → TaskStore.addTasks() | **REAL** | L140-144 | Aggregates transcript/meeting/screen/comms blocks, sends to Claude, parses JSON response |
| Push to Jira | `taskApi.pushToJira(id)` | IPC → ChatAgent.handleMessage("JIRA CREATE: ...") → regex match for Jira key | **PARTIAL** | L134-138 | Works but fragile: relies on chat agent producing a Jira key in response text, matched via regex `/[A-Z]+-\d+/`. No structured Jira tool call, no error feedback to user |
| Jira sync | `taskApi.syncJira()` | IPC → **returns `{ success: true, synced: 0 }` hardcoded** | **STUBBED** | L146-150 | ipc-bridge L662-665: placeholder comment, always returns synced:0 |
| Real-time new task | `taskApi.onNew(cb)` | IPC event push from TaskStore → renderer | **REAL** | L98-100 | Inserts at front, deduplicates by id |
| Real-time task update | `taskApi.onUpdated(cb)` | IPC event push from TaskStore → renderer | **REAL** | L101-103 | Replaces matching task in state |
| Real-time task removal | `taskApi.onRemoved(cb)` | IPC event push from TaskStore → renderer | **REAL** | L104-106 | Filters out by taskId |
| Polling fallback | 10s `setInterval` → `taskApi.getAll()` + JSON fingerprint | IPC → TaskStore → compare fingerprint | **REAL** | L108-115 | Good defensive pattern; only updates state if fingerprint differs |

### Critical Bugs

| ID | Severity | Line(s) | Description |
|----|----------|---------|-------------|
| **BUG-001** | **HIGH** | L662-665 (ipc-bridge) | `tasks:syncJira` is **completely stubbed**. The "Jira Sync" button (L213-215) appears functional with spinner animation, but the IPC handler returns `{ success: true, synced: 0 }` unconditionally. **Users see a success state for a no-op.** The view does call `refresh()` after (L149), which at least re-fetches real data, but no actual Jira sync occurs. |
| **BUG-002** | **MEDIUM** | L75 | `const taskApi = (window as any).prism.tasks` — casts to `any`, bypassing the full TypeScript type checking from `global.d.ts` (L94-105). The tasks API IS declared in `global.d.ts`, so this cast is unnecessary and hides type errors. |
| **BUG-003** | **MEDIUM** | L641-660 (ipc-bridge) | Push-to-Jira relies on regex matching a Jira key from the chat agent's free-text response. If the chat agent doesn't include a key (error, different format, no Jira access), the task is returned unchanged with no error indication to the user. The view (L136-137) silently swallows the failure. |
| **BUG-004** | **LOW** | L128-132 | `dismissTask` permanently deletes with no confirmation dialog and no undo. The "Dismiss" button (L525) is in the expanded action area but has no safety gate. |
| **BUG-005** | **LOW** | L89, L118, L126, L132 | `useCallback` dependencies are empty `[]` but close over `taskApi` (which references `(window as any).prism.tasks`). While `taskApi` doesn't change at runtime (it's a static preload binding), the pattern is technically incorrect and ESLint would flag stale closures. |

### Unused / Dead Code

| Line(s) | Item | Status |
|----------|------|--------|
| L15 (import) | `GitBranch` from lucide-react | Used as Jira source icon (L44). Live. |
| L19-20 | `Props` interface with `onBack` | `onBack` prop is **declared but never called**. There is no back button in the UI. The `Props` type is consumed at L62 but `onBack` is unused. Semi-dead (depends on ViewRouter contract). |

### Type Safety Gaps

| Line(s) | Issue |
|---------|-------|
| L75 | `(window as any).prism.tasks` — should be `window.prism.tasks` |
| L95 | `global.d.ts` declares `getAll` return as `Promise<unknown>` — should be `Promise<PrismTask[]>` |
| L96 | `update` return typed as `Promise<unknown>` — should be `Promise<PrismTask \| null>` |
| L98 | `onNew` callback param typed as `unknown` — should be `PrismTask` |

---

## PASS 2: INTERFACE DESIGN AUDIT

### Visual Hierarchy

| Aspect | Assessment | Details |
|--------|------------|---------|
| Header stats bar | **Good** | Active/blocked/inbox counts with color-coded icons. Total count right-aligned. Scannable. |
| Action buttons (Extract/Sync/New) | **Good** | Grouped right, clear iconography, disabled states with spinners. |
| Filter tabs | **Good** | Horizontal tab strip with counts, accent highlight for active tab. Standard pattern. |
| Status groups | **Good** | Grouped by status with colored section headers + count badges. STATUS_ORDER puts 'active' first. |
| Task cards | **Good** | Compact card with priority arrow, title, optional detail, source icon, time ago, expand chevron. Good density. |
| Empty state | **Good** | Centered icon + message + CTA button. Appropriate for zero-task state. |
| Create modal | **Fair** | Basic overlay with backdrop blur. Functional but lacks form validation feedback. |

### Information Density

| Area | Issue | Line(s) |
|------|-------|---------|
| Filter "Done" tab | Groups `done` AND `deferred` under "Done" count (L163, L177). Users can't distinguish between completed and deferred tasks from the tab count alone. | L163, L177 |
| Task card detail | Truncated to 2 lines via `line-clamp-2` (L423). No "show more" affordance in collapsed state. | L423 |
| History trail | Only shows last 3 events (L540). No way to see full history without more data. | L540 |
| Confidence display | Shows as "85% conf" (L532) — cryptic for non-technical users. No tooltip explaining what confidence means. | L532 |
| Tags | Tiny 9px font (`0.5625rem`, L448). Barely readable at standard DPI. | L448 |

### Interaction States

| Element | Hover | Focus | Disabled | Active | Loading |
|---------|-------|-------|----------|--------|---------|
| Filter tabs | No hover style | No focus ring | N/A | Accent bg + inverse text | N/A |
| Action buttons | No hover style defined | No focus ring | Opacity not reduced (disabled prop exists but no visual change) | N/A | Spinner replaces icon |
| Task cards | `group` class present but no group-hover rules used | No focus management | N/A | N/A | N/A |
| Expand chevron | No hover feedback | No focus ring | N/A | Rotates 90deg | N/A |
| Quick action buttons | No hover style | No focus ring | N/A | N/A | N/A |
| Priority select | Native browser styling | Native focus | N/A | N/A | N/A |
| Create form submit | Opacity 0.5 when disabled | No focus ring | Opacity reduction | N/A | N/A |

### Design System Compliance

| Token/Pattern | Used? | Notes |
|---------------|-------|-------|
| CSS custom properties (colors) | Yes | All colors via `var(--accent-*)`, `var(--text-*)`, `var(--bg-*)` |
| Design tokens (borders) | Yes | `var(--border-default)`, `var(--border-subtle)`, `var(--radius-*)` |
| Typography tokens | Partial | Uses `var(--font-ui)` in style helpers, but font sizes are hardcoded rem values rather than tokens |
| `prism-card` class | Yes | Used for task cards (L394) and create modal (L318) |
| `prism-grid-bg` class | Yes | Root container (L192) and loading state (L184) |
| `mono-text` class | Yes | Used for Jira key badges, timestamps, count badges |
| Spacing via CSS properties | Partial | Mix of inline style padding/gap values and utility classes. No spacing tokens used. |
| Font families | Mixed | `var(--font-ui)` in style helpers, but AI text (detail, history) doesn't use `var(--font-serif)` per design system spec |

### Accessibility

| Issue | Severity | Line(s) |
|-------|----------|---------|
| No ARIA labels on icon-only buttons (expand chevron) | Medium | L437 |
| No ARIA role on filter tabs (should be `role="tablist"` / `role="tab"`) | Medium | L224-250 |
| No keyboard navigation between task cards | Medium | — |
| Create modal has no focus trap | Medium | L309-367 |
| Create modal doesn't close on Escape key | Low | L309-367 |
| Color alone distinguishes priority/status (no text labels in collapsed card view) | Low | L398-399 |
| Source icon has `title` but no `aria-label` | Low | L431 |
| Select elements have no associated `<label>` | Low | L341, L501-515 |
| No `aria-live` region for task count changes | Low | L194-206 |

---

## PASS 3: MODERNIZATION AUDIT

### React Patterns

| Issue | Severity | Line(s) | Recommendation |
|-------|----------|---------|----------------|
| No custom hook extraction | Medium | L62-369 | 300+ lines of state/effects/callbacks in the component body. Extract `useTasks()` hook for data, real-time events, polling, and mutations. This was flagged in HANDOFF.md but never done. |
| Inline component `TaskCard` defined in same file | Low | L374-561 | 187-line sub-component. Should be extracted to its own file. |
| Style helper functions at module scope | Low | L565-609 | `inputStyle()`, `btnOutlineStyle()`, `btnPrimaryStyle()`, `actionBtnStyle()` create new objects on every call. Should be `const` objects or CSS classes. |
| `useCallback` with empty deps closing over `taskApi` | Low | L89, L118, L126, L132 | Either include `taskApi` in deps (won't change, but correct) or use a ref. |
| No error boundary within view | Low | — | ViewRouter wraps in ViewErrorBoundary, but internal fetch errors are silently caught. No user-facing error state. |
| `(window as any)` cast | Low | L75 | Should use typed `window.prism.tasks` per `global.d.ts`. |

### TypeScript

| Issue | Severity | Line(s) | Recommendation |
|-------|----------|---------|----------------|
| `any` cast on window.prism | Medium | L75 | Remove `as any`. The tasks namespace is fully typed in `global.d.ts` L94-105. |
| `global.d.ts` return types are `unknown` | Medium | global.d.ts L95-105 | All task API returns typed as `Promise<unknown>`. Should be `Promise<PrismTask[]>`, `Promise<PrismTask \| null>`, etc. This forces the view to trust the shape blindly. |
| No runtime validation of API responses | Low | L82-83 | `taskApi.getAll()` result is cast directly to `PrismTask[]` via `useState`. No Zod/validation. |
| TaskCard `onUpdate` callback type could be stronger | Low | L378 | Uses `Partial<Pick<PrismTask, 'status' | 'priority'>>` — correct but verbose. A dedicated `TaskPatch` type would be cleaner. |

### Performance

| Issue | Severity | Line(s) | Recommendation |
|-------|----------|---------|----------------|
| JSON.stringify fingerprint on every poll | Low | L112 | Serializes all tasks every 10s. Fine for <500 tasks but O(n) per poll. Could hash or compare `updated` timestamps instead. |
| Style helper functions recreate objects per render | Low | L565-609 | `btnOutlineStyle()`, `btnPrimaryStyle()`, etc. return new objects on each call. Should be `const` or CSS classes. Not a bottleneck but unnecessary GC pressure. |
| AnimatePresence `mode="popLayout"` on full list | Low | L276 | Layout animations on every card in a potentially long list. Could degrade with >50 tasks. Consider virtualizing or removing layout animation for lists >N. |
| 10s polling + real-time events = redundant | Info | L108-115 | Polling is a good fallback but with real-time events working, most polls will be no-ops. The fingerprint check prevents unnecessary re-renders, so this is fine as-is. |

### Code Organization

| Issue | Recommendation |
|-------|----------------|
| 610-line single file | Split into: `TaskBoardView.tsx` (~150 lines, layout shell), `TaskCard.tsx` (~190 lines), `useTasks.ts` hook (~100 lines), `task-board.css` or shared constants |
| Style helpers at bottom of file | Extract to `src/renderer/lib/style-helpers.ts` or convert to CSS classes. These exact helpers are likely duplicated across views. |
| Constants block (L22-58) | Move status/priority/source config to `src/shared/task-constants.ts` — reusable by dashboard views too |
| `timeAgo` utility (L52-58) | Exists in multiple views. Extract to `src/renderer/lib/format.ts` |

### CSS / Styling

| Issue | Line(s) | Recommendation |
|-------|---------|----------------|
| Extensive inline styles | Throughout | 90%+ of styling is inline `style={{}}`. Should migrate to CSS classes or Tailwind utilities for consistency with design system. |
| No hover/focus styles on interactive elements | L209-219, L232-248, L437 | Buttons and tabs lack `:hover` and `:focus-visible` states. Must be CSS (can't do pseudo-classes inline). |
| Hardcoded font sizes | L195, L239, L266, etc. | Uses raw rem values (`0.8125rem`, `0.75rem`, `0.625rem`) instead of design system typography tokens. |
| No responsive behavior | — | No media queries or responsive breakpoints. Task cards don't adapt to narrow widths. |

### Event Cleanup

| Issue | Line(s) | Assessment |
|-------|---------|------------|
| IPC listener cleanup | L117 | Disposers collected and cleaned up on unmount. Correct. |
| Poll interval cleanup | L117 | `clearInterval(pollInterval)` in the same cleanup. Correct. |
| No abort controller for async operations | L79-88, L140-150 | `refresh()`, `triggerExtraction()`, `syncJira()` don't cancel on unmount. Could update state after unmount. Low risk since IPC calls resolve quickly. |

---

## SUMMARY

### Health Scorecard

| Dimension | Score | Notes |
|-----------|-------|-------|
| Data integrity | 7/10 | Core CRUD is real and persisted. Jira sync is stubbed. Push-to-Jira is fragile. |
| Type safety | 5/10 | `any` cast, `unknown` returns in global.d.ts, no runtime validation |
| Visual design | 7/10 | Clean layout, good density, follows Claude Cowork tokens for colors/borders |
| Interaction quality | 4/10 | No hover/focus states, no keyboard nav, no confirmation on destructive actions |
| Accessibility | 3/10 | No ARIA roles, no focus management, no keyboard patterns, no focus trap in modal |
| Code organization | 4/10 | Monolithic 610-line file, no hook extraction, inline styles, duplicated utilities |
| Performance | 8/10 | Efficient polling with fingerprint, proper event cleanup, lightweight renders |

### Top 5 Priorities

1. **Implement Jira sync** (BUG-001) — users see a lie
2. **Fix type safety** — remove `any` cast, strengthen `global.d.ts` return types
3. **Add hover/focus states** — buttons and tabs are visually dead on interaction
4. **Extract `useTasks` hook** + split file — 610 lines is unmaintainable
5. **Add confirmation on dismiss** — permanent deletion with no undo needs a gate
