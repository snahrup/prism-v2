# AUDIT: JiraBoardView.tsx

**File**: `src/renderer/views/JiraBoardView.tsx` (1222 lines)
**Date**: 2026-03-25
**Passes**: Truth Audit, Interface Design, Modernization

---

## PASS 1: TRUTH AUDIT -- Data Flow Integrity

### Architecture Chain

```
JiraBoardView (renderer)
  -> jiraApi helper (local fetch wrapper, lines 58-121)
    -> HTTP fetch to localhost:3788/api/jira/*
      -> Hono routes (src/core/api/routes/jira.ts)
        -> JiraClient (src/core/integrations/jira.ts)
          -> Jira Cloud REST API v3 (Basic Auth, email:apiToken)
```

### Data Flow Classification

| Flow | Lines | Classification | Notes |
|------|-------|---------------|-------|
| `jiraApi.getProjects()` | 59-66 | **REAL** | Calls `/api/jira/projects` -> `JiraClient.getProjects()` -> `/rest/api/3/project`. Full chain verified. |
| `jiraApi.getProjectStatuses()` | 67-74 | **REAL** | Calls `/api/jira/projects/:key/statuses` -> `JiraClient.getProjectStatuses()` -> `/rest/api/3/project/:key/statuses`. Deduplication and category mapping in client. |
| `jiraApi.search()` | 75-82 | **REAL** | Calls `/api/jira/search?jql=` -> `JiraClient.searchIssues()` -> `POST /rest/api/3/search/jql`. Fields list is comprehensive. |
| `jiraApi.getSubtasks()` | 83-90 | **REAL** | Calls `/api/jira/issues/:key/subtasks` -> constructs `parent = KEY` JQL. Clean. |
| `jiraApi.getTransitions()` | 91-98 | **REAL** | Calls `/api/jira/issues/:key/transitions` -> `JiraClient.getTransitions()` -> `/rest/api/3/issue/:key/transitions`. |
| `jiraApi.transition()` | 99-107 | **REAL** | Calls `POST /api/jira/issues/:key/transitions` with `transitionName` -> `JiraClient.transitionTo()` which resolves name to ID. |
| `jiraApi.addComment()` | 108-116 | **REAL** | Calls `POST /api/jira/issues/:key/comments` -> `JiraClient.addComment()` with ADF conversion. |
| `jiraApi.fetchThumbnail()` | 117-120 | **STUBBED** | Returns empty string always. No proxy implemented for Jira attachment thumbnails. Cover images and thumbnail grid will never render. |
| `window.prism.settings.get()` | 260-271, 1202 | **REAL** | Preload exposes `settings.get()` via IPC. Used to read `jiraDefaultProject` and `jiraBaseUrl`. |
| `window.prism.api.getToken()` | 48 | **PARTIAL** | Preload exposes `api.getToken()` via IPC -> `getApiToken()` from server. Auth header is constructed but Hono routes do NOT validate bearer tokens -- they're open on localhost. Token flow exists but is a no-op. |

### Findings

| # | Severity | Line(s) | Finding |
|---|----------|---------|---------|
| T1 | **HIGH** | 117-120 | `fetchThumbnail()` is a dead stub returning `''`. All `<JiraThumbnail>` components (lines 137-171, 819-826, 853-854) will never show images. The cover image feature (line 819-826) and attachment thumbnail grid (846-865) are **entirely non-functional** despite being prominently coded. |
| T2 | **MEDIUM** | 44-56 | Bearer token auth is security theater. `getAuthHeaders()` fetches a token and sets `Authorization: Bearer`, but the Hono server at `:3788` has no auth middleware on jira routes. Any local process can call the API. The token is cached permanently in a module-scoped variable (`_cachedToken`) with no expiry or refresh. |
| T3 | **LOW** | 58-121 | `jiraApi` helper duplicates the preload `window.prism.jira.*` namespace almost exactly. The preload already exposes search, getIssue, create, update, transition, getTransitions, getProjects, getProjectStatuses, addComment. The view bypasses the preload entirely in favor of raw HTTP calls. This means there are TWO ways to call Jira from the renderer, with different error handling (IPC returns `[]`/`null` on error; HTTP throws). |
| T4 | **LOW** | 1007-1010 | `handleTransition` in `IssueDetailOverlay` passes `transitionId` (which is actually `t.id`, the Jira transition ID string like `"31"`) to `jiraApi.transition()`. But `jiraApi.transition()` sends `{ transitionName }` to the backend route, which then calls `JiraClient.transitionTo()` that matches by name. So the detail overlay **passes an ID where a name is expected**. This will fail silently -- `transitionTo` will not find a matching transition since `"31"` won't match status names like "Done". |
| T5 | **INFO** | 312 | JQL excludes subtask issue types (`issuetype not in subtaskIssueTypes()`). This is correct for the parent board view. Subtasks are loaded separately via drill-down. |
| T6 | **INFO** | 260 | Default project selection reads from `window.prism.settings.get()` (async IPC). This creates a brief race condition where `selectedProject` is set after projects load, potentially triggering a double-fetch of issues. Not harmful but visible as a flicker. |

### Auth Flow

JiraClient uses **HTTP Basic Auth** (`email:apiToken` -> Base64). Credentials come from `PrismSettings` (jiraBaseUrl, jiraEmail, jiraApiToken) via bootstrap config. The auth chain is:

1. User enters credentials in Settings view -> stored in config
2. `bootstrap.ts` reads config -> creates `JiraClient` instance with credentials
3. `JiraClient` pre-computes `Authorization: Basic <base64>` header
4. All Jira REST calls include this header

This is **REAL and functional**. No OAuth complexity, no token refresh needed for API tokens.

---

## PASS 2: INTERFACE DESIGN

### Visual Hierarchy

| # | Severity | Line(s) | Finding |
|---|----------|---------|---------|
| D1 | **HIGH** | 501-519 | Project switcher is a raw `<select>` with inline styles. No custom dropdown, no search/filter for orgs with 50+ projects. Inconsistent with Claude Cowork's glassmorphism aesthetic. |
| D2 | **HIGH** | 1033-1220 | Issue detail overlay lacks existing comments display. It has "Add Comment" (line 1162) but **never fetches or shows existing comments**. `jiraApi` has no `getComments()` method. The detail panel makes the issue look comment-free even when it has dozens of comments in Jira. |
| D3 | **MEDIUM** | 680-758 | Column minimum width is `180px` (line 682). For projects with 6+ workflow statuses, columns become very narrow. No horizontal scroll indicator or column collapse behavior. Cards at 180px are cramped. |
| D4 | **MEDIUM** | 465-486 | Loading and empty states are minimal. The "No Jira projects found" state (line 474-486) shows a Settings icon and text, but no action button to navigate to Settings. User must know to navigate manually. |
| D5 | **MEDIUM** | 592-602 | Error banner has no dismiss button and no retry action. Errors persist until the next successful fetch (every 30s) or manual refresh. |
| D6 | **MEDIUM** | 1050-1054 | Detail overlay header has no close button (X). Dismiss requires clicking backdrop or pressing Escape. Non-discoverable. |
| D7 | **LOW** | 698-717 | Column headers use `agent-dot` CSS class for status indicators but override width/height to 6px (line 703). The `.agent-dot` class defines 8px. Inconsistent sizing. |
| D8 | **LOW** | 868-885 | Labels are limited to 4 visible with "+N" overflow. No tooltip or popover to see all labels. |
| D9 | **LOW** | 897-906 | Assignee avatar is initials-only with no option for Jira avatar images. Acceptable for v1. |
| D10 | **LOW** | 1164-1179 | Comment textarea has `resize: none` (line 1177). Users can't expand it for longer comments. |

### Accessibility

| # | Severity | Line(s) | Finding |
|---|----------|---------|---------|
| A1 | **HIGH** | 802-809 | Cards are `draggable` divs with `onClick` but no keyboard drag support. No `role="button"`, no `tabIndex`, no `aria-label`. Screen readers cannot interact with cards. |
| A2 | **HIGH** | 689-696 | Drag-and-drop is mouse-only. No keyboard alternative for moving issues between columns (e.g., arrow keys or a "Move to" context menu). |
| A3 | **MEDIUM** | 1033-1038 | Overlay backdrop has `onClick={onClose}` on the outer div but no `role="dialog"`, no `aria-modal="true"`, no focus trap. |
| A4 | **MEDIUM** | 547-563 | "Hide Done" toggle button has no `aria-pressed` or `aria-label`. |
| A5 | **LOW** | 703 | Status dot indicators convey meaning through color alone. No text label for the category (though the status name is adjacent). |

### Design System Compliance

| # | Severity | Line(s) | Finding |
|---|----------|---------|---------|
| DS1 | **MEDIUM** | Throughout | Heavy use of inline `style={{}}` props instead of CSS classes or Tailwind utilities. The view has ~120 inline style blocks. This bypasses the design system's CSS custom properties for spacing and creates inconsistencies. Font sizes are hardcoded as `0.8125rem`, `0.75rem`, `0.625rem` etc. rather than using a typography scale. |
| DS2 | **LOW** | 187-192 | `CATEGORY_COLORS` defines raw rgba values instead of referencing CSS custom properties. Only `dot` color uses design tokens. The `bg`, `border`, and `dropBg` colors bypass the theme system and won't adapt to light/dark mode changes. |
| DS3 | **LOW** | 962 | Epic color is hardcoded `#8B6B9A` instead of a design token. |

---

## PASS 3: MODERNIZATION

### React Patterns

| # | Severity | Line(s) | Finding |
|---|----------|---------|---------|
| R1 | **HIGH** | 219-661 | `JiraBoardView` is a 443-line monolith with 12+ state variables, 6 effects, 5 callbacks. Should be decomposed: extract `useJiraBoard` hook for data fetching, `useJiraColumns` for column grouping, `useJiraDragDrop` for DnD logic. |
| R2 | **HIGH** | 58-121 | `jiraApi` is a module-scoped singleton with internal mutable state (`_cachedToken`). Should be a hook or context provider, or at minimum the token should use a ref pattern that clears on unmount. The module-scope token survives HMR and component remounts. |
| R3 | **MEDIUM** | 123-134 | `thumbnailCache` is a module-scoped `Map` that grows indefinitely during the session (bounded to 200, but never cleared on route change). Since `fetchThumbnail` is stubbed, this is dead code. |
| R4 | **MEDIUM** | 337-351 | `setInterval` for polling (30s) should use `useEffect` cleanup more carefully. The interval callback captures `parentIssue` from render scope but the effect dependency array includes `parentIssue`, so the interval is recreated on every drill-in/out. Correct but creates momentary gaps in polling. |
| R5 | **MEDIUM** | 376-398 | Column grouping in `useMemo` uses case-insensitive fallback matching (line 385) but the first lookup (line 381) is case-sensitive. Inconsistent -- if Jira returns "In Progress" but statuses list "IN PROGRESS", the first lookup fails, the fallback matches, but the issue is grouped under a different column key. |
| R6 | **LOW** | 819-826 | Cover image IIFE (`{(() => { ... })()}`) inside JSX is an anti-pattern. Extract to a variable or a component. |
| R7 | **LOW** | 846-865 | Attachments rendering IIFE same issue as R6. |

### TypeScript

| # | Severity | Line(s) | Finding |
|---|----------|---------|---------|
| TS1 | **MEDIUM** | 260-262 | `s?.jiraDefaultProject as string | undefined` uses type assertion on untyped settings return. `window.prism.settings.get()` returns `PrismSettings` but the cast is loose. |
| TS2 | **LOW** | 39-41 | `unwrap<T>(json: any)` accepts `any`. Should accept `{ ok: boolean; data: T }` or a discriminated union. |
| TS3 | **LOW** | 1007 | `handleTransition` parameter is `transitionId: string` but the function sends it as `transitionName`. Variable name is misleading. (Also functionally broken -- see T4.) |

### Performance

| # | Severity | Line(s) | Finding |
|---|----------|---------|---------|
| P1 | **MEDIUM** | 400-411 | `totalVisible` and `doneCount` both iterate `displayIssues` and `statusColumns` separately. Could be a single memo that computes both values in one pass. |
| P2 | **MEDIUM** | 737-749 | `AnimatePresence mode="popLayout"` on every column with `motion.div layout` on every card. With 100 issues across 6 columns, Framer Motion's layout animations can cause jank during refreshes. Consider `layoutId` only on actively transitioning cards. |
| P3 | **LOW** | 779-788 | Each `IssueCard` attaches a native `dragstart` event listener via `useEffect`. For 100 cards, that's 100 event listeners. Could use a single delegated handler on the column container. |

### Code Organization

| # | Severity | Line(s) | Finding |
|---|----------|---------|---------|
| O1 | **MEDIUM** | 1-1222 | Everything in one file: API helper, thumbnail cache, thumbnail component, main view, kanban column, issue card, issue type icon, issue detail overlay, utility functions. Should be split into at minimum: `hooks/useJiraBoard.ts`, `components/jira/KanbanColumn.tsx`, `components/jira/IssueCard.tsx`, `components/jira/IssueDetailOverlay.tsx`, `lib/jira-api.ts`. |
| O2 | **LOW** | 187-199 | `CATEGORY_COLORS` and `CATEGORY_ORDER` could live in a shared `jira-constants.ts` for reuse by dashboard views. |

### CSS

| # | Severity | Line(s) | Finding |
|---|----------|---------|---------|
| C1 | **MEDIUM** | Throughout | ~120 inline style blocks. Tailwind classes are used sparingly (flex, items-center, gap-*) but most styling is inline. This defeats Tailwind's purging, increases bundle indirectly, and makes style changes require code changes. |
| C2 | **LOW** | 157, 166 | `className` strings include Tailwind utilities like `w-8 h-8 rounded` alongside inline `style` blocks. Mixed approach. |

### Event Cleanup

| # | Severity | Line(s) | Finding |
|---|----------|---------|---------|
| E1 | **OK** | 248-250 | `mountedRef` pattern used correctly to prevent state updates after unmount. |
| E2 | **OK** | 340-350 | Interval cleanup in effect return. |
| E3 | **OK** | 413-417 | Timeout cleanup via `moveTimersRef`. |
| E4 | **OK** | 779-788 | `dragstart` listener cleanup in effect return. |
| E5 | **OK** | 992-996 | Keydown listener cleanup in effect return. |
| E6 | **OK** | 140-151, 254-277, 283-301, 999-1004 | All async effects use `cancelled` flag pattern. |

---

## Summary

### Critical Issues (Must Fix)

1. **T4**: Detail overlay transitions pass ID where name is expected -- transitions from the detail panel are broken
2. **T1**: Thumbnail/attachment rendering is entirely non-functional (stub)
3. **D2**: Detail overlay never shows existing comments despite having an "Add Comment" form
4. **A1/A2**: Zero keyboard accessibility for core drag-and-drop interaction

### High Priority

5. **R1**: 443-line monolith component needs decomposition
6. **T3**: Dual data paths (HTTP fetch vs preload IPC) create maintenance burden
7. **D1**: Raw `<select>` for project switcher
8. **DS1**: 120+ inline style blocks bypass design system

### Architectural Verdict

The data pipeline from JiraBoardView -> Hono routes -> JiraClient -> Jira Cloud is **REAL and correctly wired**. The JiraClient has proper retry/backoff, rate-limit handling, ADF conversion, and field mapping. The core fetch/display/transition loop works. The main gaps are: the detail overlay transition bug (T4), missing comment display (D2), dead thumbnail code (T1), and the view-level code quality issues.
