# PACKET INDEX: ListeningView Modernization

**Source Audit**: `docs/audits/AUDIT-ListeningView.md` (2026-03-25)
**Total Packets**: 5 (A through E)
**Estimated Total Effort**: ~6-8 hours

---

## Packet A: Foundation Fixes (Data Integrity & Security)

**Objective**: Eliminate the stale token cache, migrate MiniJiraPanel to use the IPC bridge, and verify XSS safety of `renderMarkdown`.

**Scope**:
- Replace `MiniJiraPanel` direct HTTP fetch with `window.prism.jira.search()` IPC calls
- Remove module-level `_jiraToken` cache and `getJiraHeaders()` helper (lines 686-694)
- Remove `PRISM_API` constant (line 675) and the `(window as any)` cast (line 689)
- Audit `renderMarkdown` in `src/renderer/lib/markdown.ts` — confirm it sanitizes HTML output. If not, add DOMPurify or equivalent.
- Fix misleading insight count: either show all suggestions in Feed (paginated/virtual) or change the stats badge to show "10 of 42 insights" so it matches what is displayed.

**Non-Scope**:
- UI restyling of the Jira panel
- Adding new Jira features (transitions, comments, etc.)

**Findings Addressed**: #4, #5, #6, #10, #20

**Files to Change**:
- `src/renderer/views/ListeningView.tsx` (MiniJiraPanel rewrite, insight count fix)
- `src/renderer/lib/markdown.ts` (audit + potential sanitization addition)

**Dependencies**: None (foundation packet)

**Acceptance Criteria**:
- [ ] MiniJiraPanel uses `window.prism.jira.search()` exclusively — no `fetch()` to localhost
- [ ] No module-level token cache exists
- [ ] `renderMarkdown` output is sanitized (verified by test or code inspection)
- [ ] Insight stats accurately reflect what the user sees in the Feed panel
- [ ] Jira panel still shows issues, handles loading/error/empty states

---

## Packet B: Dead Code & Type Safety Cleanup

**Objective**: Remove unused props, eliminate `any` casts, and add proper TypeScript interfaces for task/meeting data.

**Scope**:
- Remove `startTime`, `deepgramStatus`, and `activeWindow` from ListeningView Props interface (lines 35-40)
- Remove these props from ViewRouter passthrough (ViewRouter.tsx lines 179-184) and the ViewRouterProps interface
- Remove them from App.tsx ViewRouter JSX (only if no other view consumes them — check first)
- Replace `as any` casts at lines 158 and 172 with a proper `TaskApiResponse` interface
- Remove the passthrough `handleChat` wrapper (line 228-230), use `onChat` directly
- Deduplicate `priorityColor` maps in `MiniJiraPanel` and `MiniTaskRow` into a shared constant
- Type the `useMeeting` state fields (`meetingPrep`, `meetingDebrief`, `meetingInfo`, `focusDebrief`) — define `MeetingPrepData`, `MeetingDebriefData` interfaces

**Non-Scope**:
- Functional changes to meeting or task behavior

**Findings Addressed**: #1, #2, #3, #7, #21

**Files to Change**:
- `src/renderer/views/ListeningView.tsx`
- `src/renderer/components/ViewRouter.tsx`
- `src/renderer/App.tsx`
- `src/renderer/hooks/useMeeting.ts`
- `src/shared/types.ts` (if adding shared interfaces)

**Dependencies**: None (can run in parallel with Packet A)

**Acceptance Criteria**:
- [ ] No `any` casts in ListeningView.tsx
- [ ] `startTime`, `deepgramStatus`, `activeWindow` removed from Props (or documented if needed for future use)
- [ ] `priorityColor` map defined once, shared between components
- [ ] Meeting hook state fields properly typed
- [ ] TypeScript compiles with no new errors

---

## Packet C: Component Extraction & Code Organization

**Objective**: Break the 829-line `ListeningView.tsx` into focused sub-components for maintainability.

**Scope**:
- Extract `MiniJiraPanel` to `src/renderer/components/MiniJiraPanel.tsx` (with Packet A's IPC-based rewrite)
- Extract `MiniTaskRow` to `src/renderer/components/MiniTaskRow.tsx`
- Extract `SectionLabel` to `src/renderer/components/SectionLabel.tsx` (shared by Tasks/Jira)
- Extract `StatsBar` component (lines 255-331) — mic toggle, timer, word count, insights, toggles
- Extract `FeedPanel` component (lines 566-612) — insight cards + streaming indicator
- Move task loading + subscription logic into a `useTasks` hook (lines 152-186)
- Fix `insightIdsRef` memory leak: prune entries when suggestions are removed, or use a WeakRef/LRU approach, or replace with `useMemo` + `crypto.randomUUID()` keyed by index position

**Non-Scope**:
- Visual changes (this is a refactor-only packet)
- Changes to data flow or hook architecture

**Findings Addressed**: #8, #9, File size, Mixed concerns, Duplicate priority maps

**Files to Change**:
- `src/renderer/views/ListeningView.tsx` (reduce to ~250-300 lines)
- New: `src/renderer/components/MiniJiraPanel.tsx`
- New: `src/renderer/components/MiniTaskRow.tsx`
- New: `src/renderer/components/SectionLabel.tsx`
- New: `src/renderer/components/StatsBar.tsx`
- New: `src/renderer/components/FeedPanel.tsx`
- New: `src/renderer/hooks/useTasks.ts`

**Dependencies**: Packet A (MiniJiraPanel rewrite), Packet B (type cleanup)

**Acceptance Criteria**:
- [ ] ListeningView.tsx is under 300 lines
- [ ] Each extracted component is independently testable
- [ ] `insightIdsRef` does not grow unboundedly
- [ ] No behavioral changes — same rendering, same data flows
- [ ] All components still use Claude Cowork design tokens

---

## Packet D: Accessibility & Interaction Polish

**Objective**: Bring the view to WCAG AA compliance and improve interaction patterns.

**Scope**:
- Add `role="tab"`, `role="tablist"`, `role="tabpanel"`, `aria-selected` to right panel tab buttons
- Add `aria-pressed` to mode pill buttons
- Add `aria-expanded` to transcript toggle and panels toggle buttons
- Add `aria-label` to all icon-only buttons (mic toggle, transcript toggle)
- Add keyboard navigation for right panel tabs (arrow keys)
- Widen resize handle hit area to 8px (visual remains 3px, surrounding area is transparent click target)
- Add keyboard resize alternative (Shift+Arrow while handle is focused)
- Add a "Retry" button to MiniJiraPanel error state
- Make Jira issue rows clickable (open in browser or show detail modal)
- Add focus-visible styles to all interactive elements
- Replace raw hex `#fff` (line 345) with `var(--text-inverse)` or equivalent token
- Fix timer drift: compute `listeningSecs` from `Date.now() - startTimestamp` instead of incrementing

**Non-Scope**:
- Screen reader testing (separate QA pass)
- Full color contrast audit (needs design system review)

**Findings Addressed**: #11, #13, #14, Accessibility assessment, Design system compliance

**Files to Change**:
- `src/renderer/views/ListeningView.tsx` (or extracted components from Packet C)
- `src/renderer/components/StatsBar.tsx` (timer fix)
- `src/renderer/components/MiniJiraPanel.tsx` (retry button, clickable rows)

**Dependencies**: Packet C (component extraction)

**Acceptance Criteria**:
- [ ] Tab panel has proper ARIA roles
- [ ] Mode pills have `aria-pressed`
- [ ] Resize handle can be activated via keyboard
- [ ] Jira error state has a manual retry button
- [ ] No raw hex color values in the view
- [ ] Timer does not drift over multi-hour sessions

---

## Packet E: Performance & React Modernization

**Objective**: Add memoization, eliminate unnecessary re-renders, and clean up inline style objects.

**Scope**:
- Wrap `suggestionsWithIds` computation in `useMemo`
- Wrap `activeTasks`, `inboxTasks`, `doneTasks` in `useMemo`
- Move `MODES` array and other constant arrays/objects outside component scope (they already are — verify after extraction)
- Extract frequently-used inline style objects to module-level constants or CSS classes
- Add `React.memo` to `SectionLabel`, `StatsBar`, `FeedPanel` if they receive stable props
- Evaluate whether `MiniJiraPanel` fetch should use `useSWR` or a lightweight data-fetching hook for stale-while-revalidate, retry, and dedup
- Add a loading skeleton for the Tasks tab (brief shimmer while tasks load)

**Non-Scope**:
- Virtualization (not needed at current data caps)
- Changing the streaming architecture
- Adding new features

**Findings Addressed**: React memoization gaps, inline style objects, loading state gaps

**Files to Change**:
- `src/renderer/views/ListeningView.tsx` (or extracted components)
- `src/renderer/components/FeedPanel.tsx`
- `src/renderer/components/MiniJiraPanel.tsx`
- `src/renderer/hooks/useTasks.ts`

**Dependencies**: Packet C (component extraction)

**Acceptance Criteria**:
- [ ] `useMemo` used for derived data arrays
- [ ] No inline object literals re-created on every render for static styles
- [ ] Tasks tab shows a brief loading state
- [ ] React DevTools Profiler shows reduced unnecessary re-renders during idle state (no streaming, no transcript)

---

## Execution Order

```
Packet A (Foundation)  ─┬──> Packet C (Extraction) ──> Packet D (A11y)
Packet B (Type Safety) ─┘                          ──> Packet E (Perf)
```

Packets A and B can run in parallel. C depends on both. D and E depend on C and can run in parallel.
