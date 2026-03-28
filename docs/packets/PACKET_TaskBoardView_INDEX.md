# PACKET INDEX: TaskBoardView Remediation

**Source Audit**: `docs/audits/AUDIT-TaskBoardView.md`
**Date**: 2026-03-25
**Total Packets**: 7
**Estimated Total Effort**: ~5-7 hours

---

## Sequencing Rationale

Packet 1 fixes the stubbed Jira sync that actively misleads users. Packet 2 fixes type safety across the full chain (prerequisite for safe refactoring). Packet 3 extracts the `useTasks` hook and splits the file — the structural foundation for everything after. Packet 4 adds hover/focus/keyboard interactions. Packet 5 adds confirmation dialogs and error states. Packet 6 addresses accessibility. Packet 7 converts inline styles to CSS classes.

Packets 1-2 can ship independently. Packet 3 should ship before 4-7. Packets 4-7 are independent of each other.

---

## Packet 1: Implement Jira Sync (BUG-001 — High)

**Priority**: P0
**Effort**: 1.5 hours
**Files**: `src/main/ipc-bridge.ts`, `src/core/storage/task-store.ts`, `src/core/integrations/jira.ts`

### Tasks

1. **Implement `tasks:syncJira` handler** (ipc-bridge.ts L662-665): Replace the placeholder with real logic. For each task with a `jiraKey`, call `JiraClient.getIssue(jiraKey)` and map the Jira status back to `TaskStatus`. Use `taskStore.update()` to persist changes.
2. **Add `syncFromJira` method to TaskStore**: Accept an array of `{ taskId, jiraStatus, inferredPrismStatus }` and batch-update tasks with `type: 'jira-sync'` history entries and `actor: 'ai'`.
3. **Handle missing Jira keys gracefully**: Tasks without `jiraKey` should be skipped. Tasks whose Jira key returns 404 should get a history entry noting the issue was deleted/moved.
4. **Return meaningful result**: `{ success: true, synced: N, errors: string[] }` instead of hardcoded `{ success: true, synced: 0 }`.
5. **Surface sync result in TaskBoardView**: After `syncJira()` resolves, show a brief toast or status message with the sync count. Even a simple "Synced N tasks" inline message would suffice.

### Acceptance Criteria
- "Jira Sync" button fetches real statuses from Jira for all tasks with a `jiraKey`
- Tasks with changed Jira statuses get updated in both the Map and PersistentStore
- History entries record each sync with the old and new status
- Error cases (no Jira config, network failure, deleted issue) are handled without crashing

---

## Packet 2: Type Safety Fix

**Priority**: P0
**Effort**: 30 min
**Files**: `src/renderer/views/TaskBoardView.tsx`, `src/global.d.ts`

### Tasks

1. **Remove `any` cast** (TaskBoardView.tsx L75): Change `const taskApi = (window as any).prism.tasks` to `const taskApi = window.prism.tasks`. Verify TypeScript compiles.
2. **Strengthen `global.d.ts` task types** (L94-105): Change return types from `unknown` to concrete types:
   - `getAll` → `Promise<PrismTask[]>`
   - `update` → `Promise<PrismTask | null>`
   - `dismiss` → `Promise<boolean>`
   - `createManual` → `Promise<PrismTask>`
   - `triggerExtraction` → `Promise<{ success: boolean; count?: number; error?: string }>`
   - `pushToJira` → `Promise<PrismTask | null>`
   - `syncJira` → `Promise<{ success: boolean; synced: number; errors?: string[] }>`
   - `onNew` callback → `(task: PrismTask) => void`
   - `onUpdated` callback → `(task: PrismTask) => void`
3. **Add `PrismTask` import** to `global.d.ts` if not already imported (may need a `/// <reference>` or import for the type).
4. **Remove `onBack` from Props** (L18-20) or add a back button to the header. Currently `onBack` is passed by ViewRouter but never used. If other views have back buttons, add one here for consistency. If not, remove the prop.

### Acceptance Criteria
- Zero `any` casts in TaskBoardView.tsx
- All task API methods have concrete return types in `global.d.ts`
- TypeScript compiles with `--strict` and no new errors

---

## Packet 3: Extract `useTasks` Hook + File Split

**Priority**: P1
**Effort**: 1.5 hours
**Files**: New `src/renderer/hooks/useTasks.ts`, new `src/renderer/components/task-board/TaskCard.tsx`, modified `TaskBoardView.tsx`

### Tasks

1. **Create `src/renderer/hooks/useTasks.ts`**: Extract all task data logic:
   - State: `tasks`, `loading`
   - `refresh()` callback
   - Real-time event subscriptions (`onNew`, `onUpdated`, `onRemoved`)
   - Polling fallback with fingerprint comparison
   - Mutation callbacks: `updateTask`, `dismissTask`, `pushToJira`, `triggerExtraction`, `syncJira`, `createTask`
   - Return: `{ tasks, loading, counts, refresh, updateTask, dismissTask, pushToJira, triggerExtraction, syncJira, createTask, extracting, syncing }`
2. **Create `src/renderer/components/task-board/TaskCard.tsx`**: Extract TaskCard (L374-561) with its own typed props interface.
3. **Move constants**: Create `src/shared/task-constants.ts` for `STATUS_ORDER`, `STATUS_CONFIG`, `PRIORITY_CONFIG`, `SOURCE_ICON` — reusable by dashboard.
4. **Move `timeAgo`**: To `src/renderer/lib/format.ts` (check if one already exists; if so, add to it).
5. **Slim TaskBoardView.tsx** to ~150 lines: imports, hook consumption, filter/group logic (useMemo), layout JSX, create modal.

### Acceptance Criteria
- `TaskBoardView.tsx` < 200 lines
- `useTasks` hook is independently testable
- `TaskCard` has a named `TaskCardProps` interface
- All behavior identical to pre-split

---

## Packet 4: Hover, Focus, and Keyboard Interactions

**Priority**: P1
**Effort**: 45 min
**Files**: `TaskBoardView.tsx` (or split files from Packet 3), new/modified CSS

### Tasks

1. **Add hover styles** to filter tabs: Background shift on hover (e.g., `var(--bg-tertiary)` on inactive hover).
2. **Add hover styles** to action buttons (Extract, Sync, New Task): Border color change or subtle background shift.
3. **Add hover styles** to quick action buttons (Activate, Done, Block, etc.): Background fill on hover.
4. **Add `focus-visible` outlines** to all buttons, selects, and inputs. Use `outline: 2px solid var(--accent-primary); outline-offset: 2px`.
5. **Add keyboard support**: Escape key closes the create modal. Tab navigation through task cards (make cards focusable with `tabIndex={0}`).
6. **Convert style helper functions** (`btnOutlineStyle`, `btnPrimaryStyle`, `actionBtnStyle`) to CSS classes so hover/focus pseudo-classes work.

### Acceptance Criteria
- All interactive elements have visible hover and focus states
- Escape key closes the create modal
- Tab key navigates through tasks and actions
- No inline style objects for elements that need pseudo-class states

---

## Packet 5: Error States + Confirmation Dialogs

**Priority**: P1
**Effort**: 45 min
**Files**: `TaskBoardView.tsx`, `useTasks.ts`

### Tasks

1. **Add error state to `useTasks` hook**: Track `error: string | null`. Set on fetch failure. Display inline error banner above task list.
2. **Add confirmation dialog for Dismiss**: "Permanently remove this task? This cannot be undone." with Cancel/Dismiss buttons. Simple inline confirm or reuse the modal pattern.
3. **Show extraction result feedback**: After `triggerExtraction()`, display how many tasks were extracted (or "No new tasks found"). The IPC already returns `{ success, count }`.
4. **Show push-to-Jira feedback**: After `pushToJira()`, indicate success (show the Jira key) or failure. Currently silently swallows errors.
5. **Show sync result feedback**: After `syncJira()`, display "Synced N tasks" or error message.

### Acceptance Criteria
- Fetch failures show a user-visible error with retry button
- Dismiss requires explicit confirmation
- All async actions provide visible success/failure feedback

---

## Packet 6: Accessibility

**Priority**: P2
**Effort**: 45 min
**Files**: `TaskBoardView.tsx`, `TaskCard.tsx`

### Tasks

1. **Filter tabs**: Add `role="tablist"` to container, `role="tab"` + `aria-selected` to each tab, `aria-controls` pointing to the task list.
2. **Task list**: Add `role="tabpanel"` + `aria-labelledby` matching the active tab.
3. **Expand chevron**: Add `aria-label="Expand task details"` / `aria-expanded={expanded}`.
4. **Source icon**: Add `aria-label={task.source}` alongside the existing `title`.
5. **Create modal**: Add `role="dialog"` + `aria-labelledby` pointing to the "Create Task" heading. Implement focus trap (trap focus inside modal while open, return focus to trigger on close).
6. **Priority select in TaskCard**: Add `aria-label="Change priority"`.
7. **Status action buttons**: Add `aria-label` describing the action (e.g., "Mark task as done").
8. **Live region**: Add `aria-live="polite"` to the header stats bar so count changes are announced.

### Acceptance Criteria
- Screen reader can navigate the full task board workflow
- Focus trap works in the create modal
- All interactive elements have descriptive labels
- Filter tab pattern follows WAI-ARIA tab pattern

---

## Packet 7: CSS Migration (Inline Styles to Classes)

**Priority**: P3
**Effort**: 1 hour
**Files**: New `src/renderer/styles/task-board.css`, `TaskBoardView.tsx`, `TaskCard.tsx`

### Tasks

1. **Create `task-board.css`** with classes for:
   - `.task-header-stats` — the stats bar layout
   - `.task-filter-tab`, `.task-filter-tab--active` — filter buttons with hover/focus
   - `.task-group-header` — status group header with icon + label + count
   - `.task-card` — extends `.prism-card` with task-specific padding/opacity
   - `.task-priority-indicator` — priority arrow with color
   - `.task-tag` — tiny tag pills
   - `.task-history-entry` — history trail items
   - `.task-action-btn`, `.task-action-btn--danger` — quick action buttons
   - `.task-create-overlay` — modal backdrop
   - `.task-create-form` — form layout
2. **Replace all `style={{...}}` objects** with the new CSS classes. Keep only dynamic styles inline (e.g., `opacity` based on `isDone`).
3. **Delete style helper functions** (`inputStyle`, `btnOutlineStyle`, `btnPrimaryStyle`, `actionBtnStyle`) — replaced by CSS.
4. **Use design system typography tokens** where they exist. Replace hardcoded `fontSize` values with CSS custom properties if the design system defines them.

### Acceptance Criteria
- < 5 inline `style` attributes remain (only truly dynamic values)
- All hover/focus states work via CSS pseudo-classes
- Visual appearance unchanged
- Style helper functions deleted
