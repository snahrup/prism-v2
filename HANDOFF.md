# Prism v2 Handoff — Forensic Audit Results + Completion Plan

**From**: Session cool-bear | **Date**: 2026-03-03
**Project**: `C:\Users\snahrup\CascadeProjects\prism-v2`
**Branch**: master | **Last commit**: `2d9c5a4 fix: Final assembly — TypeScript compiles, all Vite builds pass`
**Build**: PASSES (renderer 1.93s, main 352ms, preload 25ms)

---

## Current State: What's Built (~25%)

### Architecture (SOLID — this is the right foundation)
```
src/core/           ← Zero Electron deps, pure business logic
  agents/           ← 6 agents: chat, listener, memory, summary, task, vision
    base-agent.ts   ← Agent SDK query(), streamQuery(), circuit breaker, 3-strike escalation
  bus/              ← EventEmitter + SQLite durable message log + priority queue
  storage/          ← SQLite (better-sqlite3): WorkingMemory, MemoryBlocks, ObservationLog, SessionStore
  integrations/     ← Claude (vision-only), Deepgram, Jira, MS Graph, Notion, Screenshot
  directives/       ← 31 directives across 11 plugin files
  tools/            ← ToolRegistry + ToolManager + 7 builtin tool sets
  api/              ← Hono HTTP server (localhost:3788) + MCP server + 13 route files

src/main/           ← Thin Electron shell (~400 LOC index.ts)
  index.ts          ← App lifecycle, windows, tray, shortcuts
  ipc-bridge.ts     ← Renderer ↔ Core bridge
  audio-bridge.ts   ← Audio ↔ Deepgram
  vision-bridge.ts  ← Screenshot via desktopCapturer
  windows.ts        ← BrowserWindow creation/management

src/preload/        ← 246 LOC context bridge (window.prism.*)
src/renderer/       ← React UI (Claude Cowork design system)
  9 views, 11 hooks, 7 components

src/dashboard/      ← Separate admin/inspection web UI (Hono-served)
  9 views: AgentMonitor, BlockInspector, ConstellationView, etc.

src/shared/         ← Shared TypeScript types
```

### What WORKS
- Build compiles clean (all 3 targets)
- Electron launches, boot sequence completes
- Agent SDK integration (`query()` via lazy dynamic import for ESM compat)
- CLI path resolution (`~/.local/bin/claude.exe`)
- 6 agents instantiate and report "healthy" to supervisor
- Settings load/save from `%APPDATA%/Prism/prism-data/settings.json`
- API keys migrated from v1 (Deepgram, Notion, Jira, ElevenLabs, Outlook, etc.)
- System tray with context menu
- Global shortcuts (Ctrl+Shift+P, Ctrl+Shift+M, Ctrl+Shift+D)
- ListeningView has play/stop button, mode selector, transcript display
- Chat panel (slide-out sidebar on non-listening views)
- Widget overlay, bar mode (UI exists)

### What DOESN'T WORK (Audit Findings)

---

## Forensic Audit: 4 Parallel Agents, Full Stack Analysis

### Audit 1: Agent → Renderer Pipeline

| Agent | Status | Issue |
|-------|--------|-------|
| **Chat** | BROKEN | `chat:stream` handler just calls `handleMessage()` — no streaming deltas broadcast. Preload defines `onStream`/`onError` but main never broadcasts to `chat:stream-delta` or `chat:error` channels |
| **Listener** | DEGRADED | Main sends entire consolidated report `{ kind, suggestions, transcriptChunkSize }` but renderer expects streaming events `{ type: 'start'|'delta'|'end' }` — structure mismatch |
| **Summary** | WORKING | `digest:complete` event properly wired end-to-end |
| **Task** | BROKEN | No IPC channel in main, no preload API, no renderer hook. Tasks extracted but never displayed |
| **Memory** | DEGRADED | No real-time event for hypothesis updates. Renderer can only poll `blocks.getAll()`. Cortex-report posted to bus but only broadcast as generic `agent:message` |
| **Vision** | DEGRADED | Captures analyzed but no renderer component subscribes to `vision.onCapture()`. Data flows through but isn't displayed |

### Audit 2: IPC Bridge Wiring

- **48 preload methods** defined, **24 actually called** by renderer (50%)
- **settings.set() NEVER CALLED** — Settings form can't save
- No TypeScript `PrismAPI` interface for compile-time IPC validation
- Dead code: observations.*, directives.list, tools.list, agents.health*, bus.recent, sessions.get, blocks.get/getHistory/onChange
- Vision API partially wired: only `getStatus()` called, `toggle()`, `captureNow()`, `onCapture()` unused

### Audit 3: Renderer Hooks Wiring

- **Listener Agent never triggered** — `useListening.ts` routes transcript chunks to Chat Agent via `chat:send('[TRANSCRIPT ANALYSIS]')` instead of Listener Agent
- **No digest generation handler** — `useDigest.ts` sends requests to Chat Agent via `chat:send('[DIGEST REQUEST]')` instead of Summary Agent
- **Action card approval/rejection not wired** — local state updates but never notifies agents
- **Meeting mode not implemented** — no agent generates `meeting:*` events
- **Background digest hardcoded** — goes through Chat Agent instead of Summary Agent

### Audit 4: View Completeness

- **ViewRouter stub catch-all** (lines 180-203) blocks 5 implemented views from rendering:
  - `CortexView.tsx` — EXISTS, fully implemented
  - `TaskBoardView.tsx` — EXISTS, fully implemented
  - `JiraBoardView.tsx` — EXISTS, fully implemented
  - `CalendarView.tsx` — EXISTS, fully implemented
  - `WorkflowsView.tsx` — EXISTS, fully implemented
- **Email view** — DOES NOT EXIST (no `EmailView.tsx`)
- **Teams view** — DOES NOT EXIST (no `TeamsView.tsx`)
- **MeetingView** — Has UI but data binding is stubbed (no props from App.tsx)

---

## Work Packages (for formal Plans)

### WP-1: ViewRouter — Route Implemented Views
**Effort**: Small | **Files**: 1
- Update `src/renderer/components/ViewRouter.tsx`
- Add lazy imports for CortexView, TaskBoardView, JiraBoardView, CalendarView, WorkflowsView
- Remove those 5 from the stub catch-all array
- Wire them with proper error boundaries (like the existing listening/digest/meeting views)
- Keep `email` and `teams` in the catch-all (files don't exist yet)

### WP-2: Chat Streaming Pipeline
**Effort**: Medium | **Files**: 3
- `src/main/ipc-bridge.ts` — Rewrite `chat:stream` handler to actually stream
  - Call `agents.chat.streamQuery()` or equivalent
  - Forward text deltas via `broadcast('chat:stream-delta', delta)`
  - Forward errors via `broadcast('chat:error', error)`
  - Forward completion signal
- `src/renderer/hooks/useChat.ts` — Verify it subscribes to `window.prism.chat.onStream()` and processes deltas
- `src/core/agents/chat-agent.ts` — Ensure `handleMessage()` supports streaming (or add `handleStream()` method)

### WP-3: Transcript Analysis Routing
**Effort**: Medium | **Files**: 4
- `src/preload/index.ts` — Add `listener.analyze(text: string)` to preload API
- `src/main/ipc-bridge.ts` — Add `ipcMain.handle('listener:analyze', ...)` that calls `agents.listener.analyze()`
- `src/renderer/hooks/useListening.ts` — Change transcript chunk routing from `chat:send('[TRANSCRIPT ANALYSIS]')` to `listener:analyze`
- `src/renderer/hooks/useAnalyst.ts` — Fix report parsing to handle the actual report structure from Listener Agent (consolidated vs streaming format alignment)

### WP-4: Digest Generation Routing
**Effort**: Medium | **Files**: 3
- `src/preload/index.ts` — Add `digest.generate(transcript, conversation)` to preload API
- `src/main/ipc-bridge.ts` — Add `ipcMain.handle('digest:generate', ...)` that calls `agents.summary.generateDigest()`
- `src/renderer/hooks/useDigest.ts` — Replace `chat:send('[DIGEST REQUEST]')` with `digest.generate()`

### WP-5: Settings Save
**Effort**: Small | **Files**: 1-2
- `src/renderer/views/SettingsView.tsx` — Wire the save button to call `window.prism.settings.set(formData)`
- Verify `ipc-bridge.ts` handler for `settings:set` calls `configStore.set()` and returns success

### WP-6: Task Agent Pipeline
**Effort**: Large | **Files**: 5+
- `src/preload/index.ts` — Add `tasks.*` namespace (getAll, onNew, onUpdated, triggerExtraction)
- `src/main/ipc-bridge.ts` — Add task-specific IPC handlers routing to `agents.task`
- Create `src/renderer/hooks/useTasks.ts` — Subscribe to task events, manage task state
- Wire TaskBoardView to consume the hook
- Ensure TaskAgent.extractTasks() posts structured reports that reach the renderer

### WP-7: Memory/Cortex Real-time Events
**Effort**: Medium | **Files**: 3
- `src/main/ipc-bridge.ts` — Add dedicated handler for Memory Agent's cortex-report (not generic `agent:message`)
- `src/preload/index.ts` — Add `cortex.*` namespace (onNewInsight, onHypothesisUpdate)
- Wire CortexView to subscribe to these events

### WP-8: Vision Display
**Effort**: Medium | **Files**: 2-3
- Create renderer component/view that subscribes to `window.prism.vision.onCapture()`
- Wire into existing SettingsView or create dedicated VisionView
- Display last capture, OCR text, analysis

### WP-9: Missing Views (Email, Teams)
**Effort**: Large | **Files**: 2+ each
- Create `src/renderer/views/EmailView.tsx` — Port from v1's EmailInboxView
- Create `src/renderer/views/TeamsView.tsx` — Port from v1's TeamsView
- Wire preload API (may need new IPC channels if not already in preload)
- Note: v1 has full Outlook COM Bridge and Teams CDP Bridge that may need porting to v2's integration layer

### WP-10: Meeting View Data Binding
**Effort**: Medium | **Files**: 2-3
- Wire MeetingView props from App.tsx (currently renders with no props)
- Ensure meeting lifecycle events (phase changes, coaching cards, prep/debrief) flow from agents to renderer
- May need `useMeeting` hook updates

---

## Key Technical Notes for Next Session

### Agent SDK ESM Compatibility
`base-agent.ts` uses lazy dynamic `import()` for `@anthropic-ai/claude-agent-sdk` because it ships as ESM-only (.mjs) but Electron main outputs CJS. Pattern:
```typescript
let _queryFn = null;
async function getQueryFn() {
  if (!_queryFn) {
    const mod = await import('@anthropic-ai/claude-agent-sdk');
    _queryFn = mod.query;
  }
  return _queryFn;
}
```

### Model Assignments
- Chat: `claude-opus-4-6` (upgraded from sonnet)
- Listener/Memory/Summary/Task/Vision: `claude-sonnet-4-6` (upgraded from haiku)

### ENV_ALLOW_LIST
Only these env vars are passed to Agent SDK subprocesses:
`HOME, USERPROFILE, PATH, CLAUDE_CODE_OAUTH_TOKEN, ANTHROPIC_AUTH_TOKEN, ANTHROPIC_API_KEY, APPDATA, LOCALAPPDATA, TEMP, TMP, SystemRoot, COMSPEC, windir`

### Settings Location
`%APPDATA%/Prism/prism-data/settings.json` — already populated with v1 keys (Deepgram, Notion, Jira, ElevenLabs, Outlook)

### Claude CLI Path
Resolved at `C:\Users\sasnahrup\.local\bin\claude.exe`

### v1 Reference Files
When porting views/hooks from v1, reference implementations are at `C:\Users\snahrup\CascadeProjects\Prism\src/renderer/views/` and `src/renderer/hooks/`. The v1 preload at `src/preload/index.ts` (485 LOC) shows the full IPC surface needed.

---

## Priority Order for Plans

1. **WP-1** (ViewRouter) + **WP-5** (Settings Save) — Quick wins, unblock existing views
2. **WP-2** (Chat Streaming) — Core chat must work for the app to be usable
3. **WP-3** (Transcript Analysis) + **WP-4** (Digest Routing) — The ambient AI features
4. **WP-6** (Task Pipeline) + **WP-7** (Cortex Events) — Agent intelligence visibility
5. **WP-8** (Vision Display) + **WP-10** (Meeting Binding) — Feature completeness
6. **WP-9** (Email/Teams Views) — Last, requires porting v1 integration code
