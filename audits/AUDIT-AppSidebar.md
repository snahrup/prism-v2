# Audit: AppSidebar.tsx

**File**: `src/renderer/components/AppSidebar.tsx` (261 lines)
**Auditor**: Claude Code (automated)
**Date**: 2026-03-11
**Status**: Frontend bugs FIXED in-place. Backend issues DOCUMENTED only.

---

## Summary

AppSidebar is the primary navigation component for the Prism renderer. It renders a collapsible sidebar with 5 nav sections (15 items total), a status indicator, and a collapse toggle. It consumes `PrismContext` for view state, listening status, and suggestion count.

---

## Frontend Bugs Found & Fixed

### FIX-1: Resize listener not debounced (performance)

**Severity**: Medium
**Lines**: 72-78 (original)

The `resize` event handler called `setAutoCollapsed()` on every pixel of window resize with no debounce, causing excessive React re-renders during drag-resize.

**Fix**: Added a 150ms debounce via `useRef<ReturnType<typeof setTimeout>>` with proper cleanup in the effect destructor.

---

### FIX-2: Hover style race condition on nav buttons

**Severity**: Medium
**Lines**: 197-208 (original)

The `onMouseEnter`/`onMouseLeave` handlers checked a closure-captured `isActive` boolean to decide whether to apply hover styles. If the user clicked a nav item while hovering it (common), the following sequence occurred:

1. `onMouseEnter` fires with `isActive = false` (correct, applies hover style)
2. User clicks, React re-renders, `view` state changes
3. `onMouseLeave` fires on the **old** button -- but `isActive` was captured at render time as `false`, so the guard `if (!isActive)` passes and resets to non-active styles
4. Meanwhile, the **new** active button never got hover cleanup

The root issue: the closured `isActive` variable reflects render-time state, but the check needs click-time state. Fixed by comparing `view !== item.view` (reading the stable `view` from context) instead of the pre-computed `isActive`, and adding an `else` branch on `onMouseLeave` that restores active styles when the item IS the current view. This handles the case where a user hovers an already-active item and leaves.

---

### FIX-3: Zero accessibility attributes (a11y)

**Severity**: High
**Lines**: Entire component

The original component had **zero** ARIA attributes -- no `role`, no `aria-label`, no `aria-current`, no `aria-expanded`. Screen readers would see an unmarked `<aside>` with unlabeled buttons.

**Fixes applied**:
- `<aside aria-label="Main navigation">` -- landmarks the sidebar
- `<nav aria-label="Sidebar">` -- labels the nav region
- `role="group" aria-label={section.label}` on each nav section wrapper -- groups items semantically
- `aria-current="page"` on the active nav button -- communicates current page to screen readers
- `aria-label={item.label}` on collapsed buttons -- when labels are hidden, screen readers still get text
- `role="status" aria-label={statusLabel}` on the status indicator -- live region for listening state
- `aria-expanded={!collapsed}` on the collapse toggle button
- `aria-label` on the collapse toggle for explicit screen reader text
- `aria-hidden="true"` on decorative elements (logo "P" div, icons, active-indicator bar)
- Section `<p>` labels marked `aria-hidden="true"` (redundant with `role="group" aria-label`)

---

### FIX-4: Status dot and status label logic duplicated inline

**Severity**: Low (code quality)
**Lines**: 127, 138, 141

The ternary chain `isListening && deepgramStatus === 'connected' ? ... : isListening ? ... : ...` was repeated 3 times (once for each dot and once for the label). Extracted into `getStatusDotClass()` and `getStatusLabel()` helper functions.

---

### FIX-5: Debounce timer ref not cleaned up on unmount

**Severity**: Low (potential memory leak)
**Lines**: 72-78 (original)

If the component unmounted while a resize debounce was pending, the timer callback would fire and call `setAutoCollapsed` on an unmounted component. Fixed by clearing the timer in the effect cleanup function.

---

## Backend Issues (documented, NOT fixed)

### BACKEND-1: `tasks` view exists in AppView type and ViewRouter but has no sidebar nav item

**Severity**: Medium
**Impact**: The `tasks` view (mapped to `TaskBoardView`) is a valid route in ViewRouter (line 231) and is declared in the `AppView` union type, but there is **no nav item** in AppSidebar pointing to it. Users can only reach it programmatically (e.g., `setView('tasks')`).

**Location**: `src/shared/types.ts` line 10 (`'tasks'` in AppView union), `src/renderer/components/ViewRouter.tsx` lines 231-237

**Recommendation**: Either add a nav item for `tasks` in the sidebar (perhaps in the "Integrations" section), or remove it from the `AppView` type if it's been superseded by `jira-board`.

---

### BACKEND-2: `email` and `teams` views are stub routes in ViewRouter

**Severity**: Low
**Impact**: AppSidebar links to `email` and `teams` views, but ViewRouter renders them as placeholder stubs ("This view will be ported in a future session."). The sidebar gives no visual indication these are stubs. Users clicking these items see a dead-end.

**Location**: `src/renderer/components/ViewRouter.tsx` lines 303-326

**Recommendation**: Either add a visual badge/indicator on stub nav items (e.g., "Coming Soon" badge), or remove them from the sidebar until the views are implemented.

---

### BACKEND-3: PrismContext does not include `suggestions` in the interface but provides it

**Severity**: Low (type safety)
**Impact**: `AppSidebar` destructures `suggestions` from `usePrismState()`, and `App.tsx` does pass `suggestions: analyst.suggestions` in the context value. The `PrismState` interface in `PrismContext.tsx` correctly declares `suggestions: string[]` at line 33. However, the context value assembled in `App.tsx` (line 249) uses `analyst.suggestions` which is typed as `string[]` -- this is consistent, no actual bug, but worth noting that the suggestion count display (`{suggestions.length}`) in the sidebar shows raw count with no label or `aria-label`, which was fixed in FIX-3.

---

### BACKEND-4: `deepgramStatus` is typed as `string` but used with magic string comparisons

**Severity**: Low (type safety)
**Impact**: `deepgramStatus` is typed as `string` in PrismContext, but AppSidebar checks `deepgramStatus === 'connected'`. The actual state values (`'connected'`, `'disconnected'`, `'connecting'`) are not constrained by a union type. If the backend changes the status string, the sidebar check silently breaks.

**Location**: `src/renderer/contexts/PrismContext.tsx` line 23, `src/renderer/hooks/useListening.ts` line 26

**Recommendation**: Define `type DeepgramStatus = 'connected' | 'connecting' | 'disconnected' | 'error'` and use it in PrismState and useListening.

---

### BACKEND-5: No keyboard navigation support for sidebar sections

**Severity**: Medium (a11y)
**Impact**: While buttons are natively focusable and keyboard-activatable, there is no roving tabindex, arrow-key navigation, or Home/End key support. Users must Tab through all 15 nav items plus the collapse toggle to navigate. This is a UX issue for keyboard-only users but requires architectural changes to the navigation pattern (possibly `role="tablist"` or `role="menubar"`).

**Location**: This would be a broader change beyond just AppSidebar.

---

## Cross-file Consistency Check

| Sidebar nav `view` | In `AppView` type? | In ViewRouter? | View file exists? | Notes |
|---|---|---|---|---|
| `listening` | Yes | Yes | Yes | Eager-loaded |
| `meeting` | Yes | Yes | Yes | Lazy-loaded |
| `cortex` | Yes | Yes | Yes | Lazy-loaded |
| `memory` | Yes | Yes | Yes | Lazy-loaded |
| `actions` | Yes | Yes | Yes | Lazy-loaded |
| `activity` | Yes | Yes | Yes | Lazy-loaded |
| `vision` | Yes | Yes | Yes | Lazy-loaded |
| `jira-board` | Yes | Yes | Yes | Lazy-loaded |
| `workflows` | Yes | Yes | Yes | Lazy-loaded |
| `calendar` | Yes | Yes | Yes | Lazy-loaded |
| `email` | Yes | Yes (stub) | No dedicated file | Stub in ViewRouter |
| `email-templates` | Yes | Yes | Yes | Lazy-loaded |
| `teams` | Yes | Yes (stub) | No dedicated file | Stub in ViewRouter |
| `digest` | Yes | Yes | Yes | Lazy-loaded |
| `settings` | Yes | Yes | Yes | Eager-loaded |
| _(not in sidebar)_ `tasks` | Yes | Yes | Yes | **Orphaned route** |

---

## Architecture Notes

- The component is stateless aside from collapse state (derived from window width + user preference). All navigation state comes from PrismContext.
- The collapse behavior has a clean separation: `autoCollapsed` (viewport-driven) vs `userCollapsed` (manual override). `userCollapsed !== null` acts as the override flag.
- Inline styles are used throughout (no CSS modules, no Tailwind classes). This is consistent with the rest of the Prism renderer, but makes hover states awkward (hence the `onMouseEnter`/`onMouseLeave` pattern instead of `:hover` pseudo-class).
- The `WebkitAppRegion: 'drag'` on the logo area enables Electron window dragging from the sidebar header.
