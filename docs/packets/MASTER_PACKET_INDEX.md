# MASTER PACKET INDEX — Prism v2

**Date**: 2026-03-25
**Source**: 18-view audit (Truth + Interface Design + Modernization)

---

## Packet Summary by View

| View | Packets | Est. Effort | Top Priority |
|------|---------|-------------|--------------|
| ListeningView | 5 | 6-8h | XSS sanitization, Jira IPC migration |
| MeetingView | 5 | 5-7h | Wire backend meeting lifecycle (CRITICAL) |
| DigestView | 4 | 3-4h | Dead code cleanup, error states |
| SettingsView | 6 | 4-6h | Fix execSync blocking (HIGH) |
| CalendarView | 7 | 6-8h | Fix meetingStatus mapper (CRITICAL) |
| CortexView | 6 | 8-10h | Component extraction, accessibility |
| TaskBoardView | 7 | 5-7h | Wire Jira sync (HIGH) |
| WorkflowsView | 7 | 14-20h | Build entire backend (CRITICAL) |
| JiraBoardView | 8 | 12-16h | Fix transitions, thumbnail proxy |
| VisionView | 6 | 4-6h | Fix type mismatches, status semantics |
| AgentMonitor | 6 | 4-6h | Fix SSE health subscription (HIGH) |
| BlockInspector | 7 | 2-3h | Keyboard accessibility (P0) |
| ConstellationView | 5 | 5-7h | Fix tool:activity SSE, dedupe connections |
| MemoryExplorer | 14 | 8-12h | Fix 3 field-name mismatches (CRITICAL) |
| MessageLog | 7 | 8-10h | Fix pagination merge logic (HIGH) |
| ObservationViewer | 6 | 4-6h | Fix SSE observation type (HIGH) |
| SessionArchive | 12 | 6-8h | Bridge disconnected session stores (CRITICAL) |
| ToolRegistry | 6 | 5-7h | Distinguish stubbed vs real tools |
| **TOTAL** | **~103** | **~93-133h** | |

---

## Priority Execution Plan

### Tier 1: CRITICAL — Broken Core Flows (12-18h)

These features appear to work but are silently broken or completely fake.

| Packet | View | What's Broken | Fix |
|--------|------|---------------|-----|
| MV-A | MeetingView | Start/end meeting never calls backend | Wire `window.prism.meeting.start/end()` in useMeeting |
| CV-A | CalendarView | Accept/decline buttons never render | Fix `mapMeetingStatus()` to return `'received'` for invites |
| WV-* | WorkflowsView | 100% stubbed — no backend | Build WorkflowStore, WorkflowEngine, HTTP routes |
| SV-A | SettingsView | `execSync` blocks main process 30s | Replace with async `execFile` |
| ML-A | MessageLog | Pagination broken beyond page 1 | Unify bus + cross queries into single sorted stream |

### Tier 2: HIGH — Broken Subsystems (15-20h)

Features that partially work but have significant gaps.

| Packet | View | What's Broken | Fix |
|--------|------|---------------|-----|
| AM-A | AgentMonitor | SSE health events never arrive | Add EventEmitter to AgentSupervisor or use ObservationLog path |
| OV-A | ObservationViewer | SSE type='observation' never emitted | Either emit 'observation' SSE events or fix client filter |
| TB-A | TaskBoardView | Jira sync returns hardcoded success | Implement real two-way Jira sync |
| LV-A | ListeningView | XSS via dangerouslySetInnerHTML | Audit/add DOMPurify to renderMarkdown |
| JB-A | JiraBoardView | Detail panel transitions broken | Fix transitionId vs transitionName mismatch |
| CN-A | ConstellationView | tool:activity events silently dropped | Fix SSE event name mapping |

### Tier 3: MEDIUM — Quality & Completeness (25-35h)

Cross-cutting improvements that affect all views.

| Category | Affected Views | Work |
|----------|---------------|------|
| Component extraction | ALL (18) | Break monolithic files into focused components (target <300 LOC) |
| Error boundaries | ALL (18) | Add React error boundaries per view |
| Loading/error/empty states | 8 views | Add proper state handling |
| CSS migration | 15 views | Replace inline styles with design system classes |
| Type safety | 10 views | Replace `any` casts, import shared types |
| Dead code removal | 12 views | Remove unused props, unreachable paths, shadow types |

### Tier 4: LOW — Polish & Accessibility (10-15h)

| Category | Affected Views | Work |
|----------|---------------|------|
| ARIA roles + labels | ALL (18) | Add semantic roles to all interactive elements |
| Keyboard navigation | ALL (18) | `onKeyDown` handlers, tab order, focus indicators |
| Focus management | ALL (18) | Modal focus traps, view transition focus |
| Responsive design | 12 views | Min-width constraints, overflow handling |

---

## Per-View Packet Links

| View | Packet Index |
|------|-------------|
| ListeningView | [PACKET_ListeningView_INDEX.md](PACKET_ListeningView_INDEX.md) |
| MeetingView | [PACKET_MeetingView_INDEX.md](PACKET_MeetingView_INDEX.md) |
| DigestView | [PACKET_DigestView_INDEX.md](PACKET_DigestView_INDEX.md) |
| SettingsView | [PACKET_SettingsView_INDEX.md](PACKET_SettingsView_INDEX.md) |
| CalendarView | [PACKET_CalendarView_INDEX.md](PACKET_CalendarView_INDEX.md) |
| CortexView | [PACKET_CortexView_INDEX.md](PACKET_CortexView_INDEX.md) |
| TaskBoardView | [PACKET_TaskBoardView_INDEX.md](PACKET_TaskBoardView_INDEX.md) |
| WorkflowsView | [PACKET_WorkflowsView_INDEX.md](PACKET_WorkflowsView_INDEX.md) |
| JiraBoardView | [PACKET_JiraBoardView_INDEX.md](PACKET_JiraBoardView_INDEX.md) |
| VisionView | [PACKET_VisionView_INDEX.md](PACKET_VisionView_INDEX.md) |
| AgentMonitor | [PACKET_AgentMonitor_INDEX.md](PACKET_AgentMonitor_INDEX.md) |
| BlockInspector | [PACKET_BlockInspector_INDEX.md](PACKET_BlockInspector_INDEX.md) |
| ConstellationView | [PACKET_ConstellationView_INDEX.md](PACKET_ConstellationView_INDEX.md) |
| MemoryExplorer | [PACKET_MemoryExplorer_INDEX.md](PACKET_MemoryExplorer_INDEX.md) |
| MessageLog | [PACKET_MessageLog_INDEX.md](PACKET_MessageLog_INDEX.md) |
| ObservationViewer | [PACKET_ObservationViewer_INDEX.md](PACKET_ObservationViewer_INDEX.md) |
| SessionArchive | [PACKET_SessionArchive_INDEX.md](PACKET_SessionArchive_INDEX.md) |
| ToolRegistry | [PACKET_ToolRegistry_INDEX.md](PACKET_ToolRegistry_INDEX.md) |
