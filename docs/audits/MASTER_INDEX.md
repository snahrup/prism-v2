# MASTER AUDIT INDEX — Prism v2

**Date**: 2026-03-25
**Scope**: All 18 UI views (10 renderer + 8 dashboard)
**Methodology**: 3-pass per view (Truth Audit → Interface Design → Modernization)

---

## Executive Summary

18 views audited across the Electron renderer and standalone web dashboard. The codebase is architecturally sound — dependency injection, hybrid bus, 3-tier storage — but the UI layer has significant gaps: entirely stubbed backends, broken data flows, dead code, and zero accessibility.

### Overall Health Scores

| View | Location | LOC | Data Truth | Design | Modernization | Critical Issues |
|------|----------|-----|------------|--------|---------------|-----------------|
| **ListeningView** | renderer | 829 | 8/10 | 6/10 | 5/10 | XSS risk (dangerouslySetInnerHTML), stale Jira token cache |
| **MeetingView** | renderer | 221 | 3/10 | 5/10 | 4/10 | Start/end never calls backend — meeting exists only in React state |
| **DigestView** | renderer | 166 | 9/10 | 7/10 | 6/10 | Clean, well-wired. Dead code (syncToNotion) |
| **SettingsView** | renderer | 567 | 8/10 | 6/10 | 5/10 | `execSync` blocks Electron main process for 30s |
| **CalendarView** | renderer | 767 | 7/10 | 5/10 | 4/10 | Accept/decline never renders (meetingStatus mapper broken) |
| **CortexView** | renderer | 714 | 10/10 | 7/10 | 6/10 | REAL — production-grade. Best-wired view in the app |
| **TaskBoardView** | renderer | 610 | 7/10 | 6/10 | 5/10 | Jira sync completely stubbed, push-to-Jira fragile |
| **WorkflowsView** | renderer | 469 | 0/10 | 4/10 | 3/10 | 100% STUBBED — no backend exists. All 7 IPC handlers return empty |
| **JiraBoardView** | renderer | 1222 | 8/10 | 7/10 | 4/10 | Thumbnail proxy stubbed, detail overlay transitions broken |
| **VisionView** | renderer | 360 | 6/10 | 5/10 | 4/10 | Type mismatches with shared types, dead code |
| **AgentMonitor** | dashboard | 349 | 7/10 | 6/10 | 5/10 | SSE health events broken (Supervisor lacks EventEmitter) |
| **BlockInspector** | dashboard | ~400 | 9/10 | 7/10 | 6/10 | Strongest data-truth dashboard view. No stubs. Keyboard a11y missing. |
| **ConstellationView** | dashboard | 1100+ | 8/10 | 8/10 | 5/10 | Dual SSE connections, tool:activity events silently dropped |
| **MemoryExplorer** | dashboard | 1341 | 7/10 | 5/10 | 4/10 | 3 critical field-name mismatches (Packets/Souls/Categories tabs silently broken) |
| **MessageLog** | dashboard | ~350 | 5/10 | 6/10 | 7/10 | Pagination broken beyond page 1, agent filter only applies to bus messages |
| **ObservationViewer** | dashboard | 403 | 6/10 | 5/10 | 5/10 | SSE type='observation' never emitted — falls back to 15s polling |
| **SessionArchive** | dashboard | 267 | 7/10 | 4/10 | 5/10 | Thin content for an "archive" — no search, no detail drill-down |
| **ToolRegistry** | dashboard | 237 | 7/10 | 6/10 | 5/10 | Health dots always green (no tools implement healthCheck), stubbed tools look identical to real ones |

---

## Critical Findings (Must Fix)

These are show-stoppers or fundamentally broken features.

| # | View | Severity | Finding |
|---|------|----------|---------|
| 1 | **MeetingView** | CRITICAL | `handleStartMeeting` / `handleEndMeeting` set React state only — never call `window.prism.meeting.start/end()`. Backend agents are never notified. Meeting lifecycle is a pure frontend illusion. |
| 2 | **CalendarView** | CRITICAL | Response buttons (accept/tentative/decline) gated on `meetingStatus === 'received'` but `MSGraphClient.mapMeetingStatus()` only returns `'meeting'` or `'non-meeting'`. Buttons never render. |
| 3 | **WorkflowsView** | CRITICAL | Entire view is 100% stubbed. All 7 IPC handlers return empty/false. No WorkflowStore, no WorkflowEngine, no HTTP routes. UI shows empty state forever. |
| 4 | **SettingsView** | HIGH | `auth:reauth` uses `execSync('claude auth login')` which blocks Electron main process for up to 30 seconds. Must be async `execFile`. |
| 5 | **TaskBoardView** | HIGH | `tasks:syncJira` is hardcoded to return `{ success: true, synced: 0 }`. Jira Sync button shows success spinner for a no-op. |
| 6 | **AgentMonitor** | HIGH | `AgentSupervisor` does not extend `EventEmitter`. SSE health event subscription (`events.ts:135`) silently fails. Dashboard never gets real-time health updates. |
| 7 | **ObservationViewer** | HIGH | SSE event type `'observation'` is never emitted by the server. View filters for it and gets nothing. Falls back to 15s polling. |
| 8 | **ListeningView** | HIGH | `dangerouslySetInnerHTML` used 3 times with `renderMarkdown()`. If markdown renderer doesn't sanitize, agent-generated content could inject arbitrary HTML (XSS). |
| 9 | **ConstellationView** | MEDIUM | `tool:activity` SSE handler listens for events that the server emits under a different name (`message:new` with `source: 'tool-activity'`). Tool activity visualization is dead. |
| 10 | **JiraBoardView** | MEDIUM | Detail overlay transitions pass transition ID where transition NAME is expected. Transitions from detail panel silently fail. |
| 11 | **MessageLog** | HIGH | Pagination broken for merged bus + cross-session results. Both queries apply same LIMIT/OFFSET independently, causing gaps and duplicates beyond page 1. |

---

## Cross-Cutting Patterns

Issues that appear across 5+ views:

### 1. Monolithic Components (ALL views)
Every view is a single file, 200-1200+ LOC. No component extraction, no custom hooks for local concerns. JiraBoardView is 1222 lines in one file.

### 2. Zero Accessibility (ALL views)
No ARIA roles, no keyboard navigation, no focus management, no screen reader support across any view. Buttons use `onClick` only with no `onKeyDown`. Interactive elements lack labels.

### 3. Inline Styles (15/18 views)
Most views use inline `style={{}}` objects instead of CSS classes. Creates style duplication, prevents theming, and blocks pseudo-class usage (hover, focus).

### 4. Missing Error Boundaries (ALL views)
No React error boundaries in any view component. A runtime error in any view crashes the entire app. ViewRouter has a boundary but individual views don't.

### 5. Dead Code Accumulation (12/18 views)
Unused props, unreachable code paths, defined-but-never-called functions, imported-but-unused types. Most views have 3-5 pieces of dead code.

### 6. Type Safety Gaps (10/18 views)
`(window as any).prism`, `unknown` returns cast inline, local type duplicates that drift from shared types. Several views define their own interfaces that shadow `shared/types.ts`.

### 7. SSE Event Type Mismatches (3 dashboard views)
ObservationViewer, ConstellationView, and AgentMonitor all have SSE event type expectations that don't match what the server actually emits.

### 8. No Loading/Error/Empty States (8/18 views)
Several views show blank white space while loading, no error feedback on failed fetches, or no empty state messaging.

---

## Stubbed/Fake Features Summary

Features that exist in the UI but have no real backend:

| Feature | View | Status |
|---------|------|--------|
| Entire Workflows system | WorkflowsView | 100% stubbed — no backend |
| Jira Sync | TaskBoardView | Hardcoded success response |
| Thumbnail proxy | JiraBoardView | Returns empty string always |
| Meeting accept/decline | CalendarView | Gated on impossible condition |
| Meeting start/end lifecycle | MeetingView | Frontend-only state |
| Tool health checks | ToolRegistry | All tools default to `true` |
| Desktop tools (3) | Tool system | Throw 'Not implemented' |
| Workflow tools (4) | Tool system | Throw 'Not implemented' |

---

## Recommended Execution Order

### Phase 1: Fix Broken Data Flows (Est. 8-12h)
1. Wire MeetingView start/end to backend IPC
2. Fix CalendarView meetingStatus mapper
3. Fix AgentMonitor SSE health event subscription
4. Fix ObservationViewer SSE event type matching
5. Fix MessageLog pagination math
6. Fix SettingsView execSync → async execFile

### Phase 2: Complete Stubbed Features (Est. 20-30h)
1. Implement WorkflowStore + WorkflowEngine backend
2. Wire Jira sync in TaskBoardView
3. Add Jira thumbnail proxy
4. Fix JiraBoardView detail overlay transitions

### Phase 3: Cross-Cutting Quality (Est. 15-20h)
1. Extract components from monolithic views (target: no file > 300 LOC)
2. Add error boundaries to all views
3. Replace inline styles with CSS classes / design system tokens
4. Add loading/error/empty states to all views
5. Sanitize all `dangerouslySetInnerHTML` usage

### Phase 4: Accessibility & Polish (Est. 10-15h)
1. Add ARIA roles and labels
2. Add keyboard navigation
3. Add focus management
4. Clean up dead code across all views

---

## Audit Documents

| View | Audit | Packets |
|------|-------|---------|
| ListeningView | [AUDIT-ListeningView.md](AUDIT-ListeningView.md) | [5 packets](../packets/PACKET_ListeningView_INDEX.md) |
| MeetingView | [AUDIT-MeetingView.md](AUDIT-MeetingView.md) | [5 packets](../packets/PACKET_MeetingView_INDEX.md) |
| DigestView | [AUDIT-DigestView.md](AUDIT-DigestView.md) | [4 packets](../packets/PACKET_DigestView_INDEX.md) |
| SettingsView | [AUDIT-SettingsView.md](AUDIT-SettingsView.md) | [6 packets](../packets/PACKET_SettingsView_INDEX.md) |
| CalendarView | [AUDIT-CalendarView.md](AUDIT-CalendarView.md) | [7 packets](../packets/PACKET_CalendarView_INDEX.md) |
| CortexView | [AUDIT-CortexView.md](AUDIT-CortexView.md) | [6 packets](../packets/PACKET_CortexView_INDEX.md) |
| TaskBoardView | [AUDIT-TaskBoardView.md](AUDIT-TaskBoardView.md) | [7 packets](../packets/PACKET_TaskBoardView_INDEX.md) |
| WorkflowsView | [AUDIT-WorkflowsView.md](AUDIT-WorkflowsView.md) | [7 packets](../packets/PACKET_WorkflowsView_INDEX.md) |
| JiraBoardView | [AUDIT-JiraBoardView.md](AUDIT-JiraBoardView.md) | [8 packets](../packets/PACKET_JiraBoardView_INDEX.md) |
| VisionView | [AUDIT-VisionView.md](AUDIT-VisionView.md) | [6 packets](../packets/PACKET_VisionView_INDEX.md) |
| AgentMonitor | [AUDIT-AgentMonitor.md](AUDIT-AgentMonitor.md) | [6 packets](../packets/PACKET_AgentMonitor_INDEX.md) |
| BlockInspector | [AUDIT-BlockInspector.md](AUDIT-BlockInspector.md) | [packets](../packets/PACKET_BlockInspector_INDEX.md) |
| ConstellationView | [AUDIT-ConstellationView.md](AUDIT-ConstellationView.md) | [5 packets](../packets/PACKET_ConstellationView_INDEX.md) |
| MemoryExplorer | [AUDIT-MemoryExplorer.md](AUDIT-MemoryExplorer.md) | [packets](../packets/PACKET_MemoryExplorer_INDEX.md) |
| MessageLog | [AUDIT-MessageLog.md](AUDIT-MessageLog.md) | [packets](../packets/PACKET_MessageLog_INDEX.md) |
| ObservationViewer | [AUDIT-ObservationViewer.md](AUDIT-ObservationViewer.md) | [6 packets](../packets/PACKET_ObservationViewer_INDEX.md) |
| SessionArchive | [AUDIT-SessionArchive.md](AUDIT-SessionArchive.md) | [packets](../packets/PACKET_SessionArchive_INDEX.md) |
| ToolRegistry | [AUDIT-ToolRegistry.md](AUDIT-ToolRegistry.md) | [6 packets](../packets/PACKET_ToolRegistry_INDEX.md) |

---

*Total estimated remediation: ~53-77 hours across 4 phases, ~95+ work packets*
