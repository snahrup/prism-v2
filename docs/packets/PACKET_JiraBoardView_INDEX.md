# PACKET INDEX: JiraBoardView Remediation

**Source**: `docs/audits/AUDIT-JiraBoardView.md`
**View**: `src/renderer/views/JiraBoardView.tsx`
**Total Packets**: 8
**Estimated Total Effort**: 12-16 hours

---

## Packet Sequence

Packets are ordered by dependency chain -- later packets may depend on earlier ones completing.

### Packet 1: Fix Detail Overlay Transition Bug (T4)
**Priority**: P0 -- Broken functionality
**Effort**: 30 min
**Files**: `src/renderer/views/JiraBoardView.tsx`

**Problem**: `handleTransition` at line 1007 receives `t.id` (Jira transition ID like `"31"`) but passes it to `jiraApi.transition()` which sends it as `transitionName`. The backend `transitionTo()` matches by name, so it will never find `"31"` as a status name.

**Fix**:
- Change line 1138 from `onClick={() => handleTransition(t.id)}` to `onClick={() => handleTransition(t.name)}`
- Rename parameter from `transitionId` to `transitionName` for clarity
- Verify the transition buttons in the detail overlay actually work end-to-end

**Acceptance**: Click a transition button in the issue detail overlay -> issue moves to new status in Jira -> board refreshes to show new column placement.

---

### Packet 2: Add Existing Comments Display to Detail Overlay (D2)
**Priority**: P0 -- Missing feature in visible UI
**Effort**: 1-2 hours
**Files**: `src/renderer/views/JiraBoardView.tsx` (or new `components/jira/IssueDetailOverlay.tsx` if extracted)

**Problem**: The detail overlay has "Add Comment" but never fetches or displays existing comments. The `jiraApi` helper also lacks a `getComments()` method, though the backend route (`GET /api/jira/issues/:key/comments`) exists and works.

**Fix**:
1. Add `getComments(issueKey: string)` to the `jiraApi` helper, calling `GET /api/jira/issues/:key/comments`
2. In `IssueDetailOverlay`, add state for `comments` and a `useEffect` that fetches them on mount
3. Render comment list above the "Add Comment" form: author name, timestamp, body text
4. After successfully posting a comment, re-fetch the comment list
5. Design: Use existing Claude Cowork card styling, author initials avatar (same as assignee), `timeAgo` for timestamps

**Acceptance**: Open issue detail -> see existing Jira comments rendered. Post a new comment -> it appears in the list.

---

### Packet 3: Extract Component File Structure (O1, R1)
**Priority**: P1 -- Code health prerequisite for later packets
**Effort**: 2-3 hours
**Files**: Creates multiple new files, modifies `JiraBoardView.tsx`

**Extract to**:
- `src/renderer/lib/jira-api.ts` -- the `jiraApi` helper, `unwrap`, `getAuthHeaders`, thumbnail cache
- `src/renderer/hooks/useJiraBoard.ts` -- all data fetching state/effects/callbacks from lines 219-398
- `src/renderer/components/jira/KanbanColumn.tsx` -- `KanbanColumn` component
- `src/renderer/components/jira/IssueCard.tsx` -- `IssueCard` + `IssueTypeIcon` + `JiraThumbnail`
- `src/renderer/components/jira/IssueDetailOverlay.tsx` -- `IssueDetailOverlay`
- `src/renderer/components/jira/jira-constants.ts` -- `CATEGORY_COLORS`, `CATEGORY_ORDER`, `priorityColor`, `timeAgo`

**Acceptance**: View works identically after extraction. Each file is under 200 lines. `JiraBoardView.tsx` is a thin composition of hook + components.

---

### Packet 4: Eliminate Dual Data Path (T3, R2)
**Priority**: P1 -- Architecture cleanup
**Effort**: 1-2 hours
**Files**: `src/renderer/lib/jira-api.ts` (from Packet 3)

**Problem**: The view uses raw HTTP fetch to `:3788` while the preload exposes `window.prism.jira.*` via IPC. Two code paths, different error handling, different envelope formats.

**Decision required**: Pick ONE path.
- **Option A (recommended)**: Use `window.prism.jira.*` IPC. Simpler, no auth token management, works offline/embedded. Requires adding `getSubtasks` and `getComments` to preload + IPC bridge.
- **Option B**: Keep HTTP fetch. Works in standalone dashboard mode. But needs auth middleware on the Hono server to justify the token flow.

**Fix (Option A)**:
1. Add `jira:getSubtasks` and `jira:getComments` IPC handlers in `ipc-bridge.ts`
2. Add corresponding methods to preload `jira` namespace
3. Rewrite `jira-api.ts` to call `window.prism.jira.*` when available, fall back to HTTP for dashboard/standalone mode
4. Remove `_cachedToken` module-scope state

**Acceptance**: Jira board works via IPC in Electron mode and via HTTP in dashboard standalone mode.

---

### Packet 5: Implement Thumbnail Proxy (T1)
**Priority**: P2 -- Feature completion
**Effort**: 2-3 hours
**Files**: `src/core/api/routes/jira.ts`, `src/core/integrations/jira.ts`, `src/renderer/lib/jira-api.ts`

**Problem**: `fetchThumbnail()` returns empty string. Jira attachment thumbnails require authentication, so the renderer can't load them directly.

**Fix**:
1. Add `GET /api/jira/thumbnail?url=<encoded-jira-url>` route to `jira.ts`
2. In `JiraClient`, add `fetchAttachmentContent(url: string): Promise<Buffer>` that fetches with auth headers
3. Route fetches the image, returns it as `image/*` with proper content-type
4. Update `jiraApi.fetchThumbnail()` to construct the proxy URL and return it (no base64 needed -- just use the proxy URL as `src`)
5. OR: Add thumbnail proxy as an IPC handler returning base64 data URLs

**Acceptance**: Issue cards with image attachments show cover images. Thumbnail grid shows image previews.

---

### Packet 6: Keyboard Accessibility + ARIA (A1, A2, A3, A4)
**Priority**: P2 -- Accessibility
**Effort**: 2-3 hours
**Files**: `IssueCard.tsx`, `KanbanColumn.tsx`, `IssueDetailOverlay.tsx` (post Packet 3)

**Fix**:
1. Cards: Add `role="button"`, `tabIndex={0}`, `aria-label="{issue.key}: {issue.summary}"`, `onKeyDown` for Enter/Space to open detail
2. Drag-and-drop keyboard alternative: Add a "Move to..." dropdown/menu on each card (visible on focus or via context menu) that lists available transitions. This is simpler than implementing full keyboard DnD.
3. Detail overlay: Add `role="dialog"`, `aria-modal="true"`, `aria-labelledby`. Implement focus trap (focus first interactive element on open, trap Tab, return focus on close). Add visible close (X) button.
4. "Hide Done" button: Add `aria-pressed={hideDone}`
5. Column headers: Add `role="region"`, `aria-label="{statusName} column, {count} issues"`

**Acceptance**: Navigate entire board and transition issues using keyboard only. Screen reader announces cards, columns, and dialog.

---

### Packet 7: Inline Styles to Design System Classes (DS1, C1)
**Priority**: P2 -- Maintainability
**Effort**: 2-3 hours
**Files**: All files from Packet 3 extraction, `src/shared/globals.css` or `src/renderer/styles.css`

**Fix**:
1. Define typography utility classes: `.text-xs` (0.625rem), `.text-sm` (0.75rem), `.text-base` (0.8125rem), `.text-md` (0.875rem) -- or use Tailwind's built-in scale
2. Convert inline `style={{}}` blocks to Tailwind classes or CSS custom classes where appropriate
3. Move `CATEGORY_COLORS` rgba values into CSS custom properties so they respect dark/light mode
4. Replace hardcoded `#8B6B9A` epic color with a design token
5. Target: reduce inline style blocks from ~120 to under 20 (some dynamic styles like conditional colors must remain inline)

**Acceptance**: View renders identically. Dark mode works correctly for column backgrounds. Style changes can be made via CSS without touching component code.

---

### Packet 8: Project Switcher + Empty State Polish (D1, D4, D5, D6, D10)
**Priority**: P3 -- UX polish
**Effort**: 1-2 hours
**Files**: `JiraBoardView.tsx` (or extracted components)

**Fix**:
1. Replace raw `<select>` with a custom searchable dropdown component (or use Radix/Headless UI Select). Show project key + name, filter by typing.
2. "No Jira projects" empty state: Add a "Go to Settings" button that calls `onBack()` or navigates to settings view
3. Error banner: Add dismiss (X) button and "Retry" button
4. Detail overlay: Add close (X) button in top-right corner
5. Comment textarea: Allow vertical resize (`resize: vertical`)

**Acceptance**: Project switcher is searchable. Empty state has actionable button. Errors are dismissible and retryable.

---

## Dependency Graph

```
Packet 1 (T4 fix)         -- standalone, do first
Packet 2 (comments)        -- standalone
Packet 3 (file extraction) -- prerequisite for 4, 5, 6, 7
Packet 4 (dual path)       -- after 3
Packet 5 (thumbnails)      -- after 3 (and ideally 4)
Packet 6 (a11y)            -- after 3
Packet 7 (design system)   -- after 3
Packet 8 (UX polish)       -- after 3, can overlap with 6/7
```

Recommended execution order: **1 -> 2 -> 3 -> 4 -> 6 -> 7 -> 5 -> 8**

Packets 1 and 2 are quick wins that fix user-visible bugs/gaps. Packet 3 is the structural prerequisite. Packet 5 (thumbnails) is deferred because it requires backend work and the feature is currently invisible to users. Packet 8 is polish.
