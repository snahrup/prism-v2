# JiraBoardView Audit
Audited: 2026-03-11

## Frontend Bugs Fixed

### 1. CRITICAL -- Entire Jira API surface unreachable via preload
**Problem:** The view called `(window as any).prism.jira.*` for every data operation (getProjects, getProjectStatuses, search, getSubtasks, getTransitions, transition, addComment, fetchThumbnail). The preload (`src/preload/index.ts`) does NOT expose a `jira` namespace -- only `chat`, `audio`, `vision`, `blocks`, `settings`, `agents`, `observations`, `tasks`, etc. Because the view used optional chaining (`jira?.getProjects`), the calls returned `undefined` silently -- no crash, but zero data ever loaded. The board was permanently empty.
**Fix:** Created a `jiraApi` helper object at module scope that routes all Jira calls through the Prism HTTP API at `localhost:3788/jira/*`. Replaced all 12 instances of `(window as any).prism.jira` calls with `jiraApi.*` calls. Each method has proper error handling and returns sensible defaults. The view will now work once the backend Jira routes are created (see B1 below).

### 2. CRITICAL -- Drag-and-drop broken (Framer Motion event vs native DragEvent)
**Problem:** `IssueCard` used `<motion.div draggable onDragStart={(e: any) => { e.dataTransfer?.setData(...) }}>`. Framer Motion's `onDragStart` fires a `PointerEvent`, not a native `DragEvent` -- there is no `dataTransfer` property on the event object. The `?.` optional chaining prevented a crash but `setData` never executed, so `e.dataTransfer.getData('text/plain')` in the column's `onDrop` handler always returned an empty string. Drag-and-drop silently did nothing.
**Fix:** Replaced the Framer Motion `onDragStart` handler with a native `dragstart` event listener attached via `useRef` + `useEffect`. The native `DragEvent` correctly has `dataTransfer`. Also set `effectAllowed = 'move'` for proper cursor feedback. Cleanup removes the listener on unmount.

### 3. HIGH -- State updates after unmount (6 locations)
**Problem:** Multiple async operations (`fetchIssues`, `drillIntoSubtasks`, `handleCardDrop`, auto-refresh interval, project/status loading effects) could call `setState` after the component unmounts, causing React warnings and potential memory leaks.
**Fix:** Added a `mountedRef` (set to `false` in cleanup). All async callbacks now guard state updates with `if (mountedRef.current)` or `if (!cancelled)` patterns. The `setTimeout` timers for `recentlyMoved` highlights are now tracked in a `moveTimersRef` Set and cleared on unmount.

### 4. HIGH -- Anti-flash loading pattern missing
**Problem:** When `loading` or `subtasksLoading` was true, the entire kanban board was hidden and replaced with a spinner. On 30-second auto-refresh cycles, this caused the board to briefly flash away and reappear. On subtask drill-down, the old board vanished before new data arrived.
**Fix:** The loading spinner now only shows when there is no cached data (`loading && issues.length === 0` or `subtasksLoading && subtasks.length === 0`). When refreshing with existing data visible, the header refresh icon spins but the board stays rendered. On refresh failure, existing issues are preserved (only cleared on initial load failure).

### 5. HIGH -- Detail overlay had no Escape key handler
**Problem:** The `IssueDetailOverlay` modal could only be dismissed by clicking the backdrop. No keyboard escape handler existed.
**Fix:** Added a `useEffect` that listens for `keydown` events and calls `onClose()` when Escape is pressed. Cleanup removes the listener.

### 6. HIGH -- Detail overlay transition fetch had no cleanup
**Problem:** `useEffect` in `IssueDetailOverlay` fetched transitions for `issue.key` but had no cancellation. If the user rapidly opened different issue detail overlays, stale promises could set transitions for the wrong issue.
**Fix:** Added a `cancelled` flag pattern with cleanup function that sets `cancelled = true`.

### 7. MEDIUM -- Thumbnail cache grows unbounded (memory leak)
**Problem:** `thumbnailCache` was a module-level `Map<string, string>` with no eviction. Each thumbnail is a base64 data URL (potentially hundreds of KB). Over a long session with many Jira issues, this could consume significant memory.
**Fix:** Added a `MAX_THUMBNAIL_CACHE = 200` limit with FIFO eviction. When the cache exceeds 200 entries, the oldest entry (first Map key) is deleted before inserting a new one.

### 8. LOW -- Unused imports
**Problem:** `CheckCircle2` and `GripVertical` from lucide-react were imported but never used in the component.
**Fix:** Removed both unused imports.

### 9. LOW -- `onBack` prop unused in component body
**Problem:** The `onBack` prop was accepted in the Props interface and destructured, but never wired to any UI element. The view relies on `ViewRouter` to handle navigation, so the prop isn't needed in the component body, but it's part of the contract. This is documented but not changed -- the parent view system handles back navigation.
**Fix:** No code change needed. Added JSDoc to the prop for clarity.

## Backend Issues (documented, not fixed)

### B1. MISSING FILE -- CRITICAL -- No Jira HTTP API routes exist
The view now calls `localhost:3788/jira/*` endpoints, but no `src/core/api/routes/jira.ts` file exists and `server.ts` does not mount any Jira routes. The `JiraClient` class in `src/core/integrations/jira.ts` has full capabilities (search, transitions, projects, statuses, comments, etc.) but is only wired as agent tools via `src/core/tools/builtin/jira.ts` (which are themselves stubs -- `execute: stub`).

**Required routes:**
- `GET /jira/projects` -- list projects (calls `JiraClient.getProjects()`)
- `GET /jira/projects/:key/statuses` -- project workflow statuses (calls `JiraClient.getProjectStatuses()`)
- `GET /jira/search?jql=...&maxResults=...` -- JQL search (calls `JiraClient.searchIssues()`)
- `GET /jira/issues/:key/subtasks` -- subtask list (calls `JiraClient.searchIssues()` with parent JQL)
- `GET /jira/issues/:key/transitions` -- available transitions (calls `JiraClient.getTransitions()`)
- `POST /jira/issues/:key/transitions` -- execute transition (calls `JiraClient.transitionIssue()`)
- `POST /jira/issues/:key/comments` -- add comment (calls `JiraClient.addComment()`)
- `GET /jira/proxy/thumbnail?url=...` -- authenticated proxy for attachment thumbnails

### B2. src/core/tools/builtin/jira.ts -- MEDIUM -- All tool executors are stubs
All 5 Jira tools (`jira.search`, `jira.getIssue`, `jira.createIssue`, `jira.addComment`, `jira.transition`) use `execute: stub` which throws `"Not implemented -- wire to integration client"`. The `JiraClient` integration exists but is never injected into these tool definitions. The tool system and the view both need the same wiring.

### B3. src/preload/index.ts -- MEDIUM -- No `jira` namespace in preload
If a future decision is made to use IPC instead of HTTP for Jira calls (which would be more consistent with the rest of the app), the preload needs a `jira` namespace with methods matching what the view needs. The `ipc-bridge.ts` also has no Jira IPC handlers. This is an alternative to B1 (HTTP routes) -- one or the other should be implemented.

### B4. src/core/api/server.ts -- LOW -- Missing error handling pattern
The `actions.ts` route file wraps every handler in try/catch with `err()` responses, which is correct. When Jira routes are created, they should follow this same pattern. Note that the `JiraClient` already has retry/rate-limit handling internally.

## Design Gap vs Desired End-State

The desired mockup (`JiraHub.tsx`) has several UX features not present in the current implementation:

1. **Board/List toggle** -- The mockup has a Board/List view toggle in the header. The current view only has Board (kanban). List view would show all issues in a compact table.
2. **Sprint Health bar** -- A horizontal segmented progress bar showing distribution across statuses (To Do / In Progress / Review / Done) with proportional widths and color coding. Current view has no sprint-level summary.
3. **Prism Analysis overlay** -- Each ticket card in the mockup shows a `prismAnalysis` field (AI-generated insight) with a lightbulb icon. The current `JiraIssue` type doesn't have this field -- it would need to come from the memory/cortex agents.
4. **Recommended Actions in detail dialog** -- The mockup's ticket detail dialog shows AI-recommended actions (array of action strings). Not present in current implementation.
5. **Blocked-by indicators** -- The mockup shows `blockedBy` badges with destructive styling on cards and in the detail dialog. The `JiraIssue` type doesn't include `blockedBy` (though the task system's `PrismTask` does).
6. **Evidence Links** -- The mockup shows linked evidence items as badges in the detail dialog. Not modeled in current types.
7. **Story Points** -- The mockup shows story points on cards and in the detail dialog. Not in the current `JiraIssue` type.
8. **shadcn/ui components** -- The mockup uses `Card`, `Badge`, `Button`, `Dialog` from shadcn. Current view uses inline-styled native elements consistent with the Claude Cowork design system. This is a style choice, not a bug.
9. **Framer Motion stagger animations** -- The mockup has staggered column and card entrance animations with delays. Current view has individual card animations but no column-level stagger.
