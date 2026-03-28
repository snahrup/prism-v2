# Prism v2 Completion Sprint — Session Prompt

Copy everything below into a new Claude Code session opened in `C:\Users\snahrup\CascadeProjects\prism-v2`.

---

## Context

You're picking up a greenfield Electron rebuild of Prism — an always-on ambient AI companion. The architecture is solid (~128 source files, clean build), but a forensic audit found it's only ~25% functionally wired. The other 75% is scaffolded but not connected end-to-end.

**Read these files first (in this order):**
1. `CLAUDE.md` — Full reference architecture (266 lines). This is the bible.
2. `HANDOFF.md` — Forensic audit results from 4 parallel agents + 10 prioritized work packages
3. `VERIFICATION.md` — Build status, what compiles, what's stubbed

**v1 reference** (the abandoned but feature-complete predecessor):
- `C:\Users\snahrup\CascadeProjects\Prism\src\main\agents\` — Working Agent SDK integration (orchestrator/analyst/digest)
- `C:\Users\snahrup\CascadeProjects\Prism\src\preload\index.ts` — 485 LOC preload showing the full IPC surface v2 needs
- `C:\Users\snahrup\CascadeProjects\Prism\src\main\ai-engine.ts` — 293 LOC multi-agent facade (proven patterns)
- `C:\Users\snahrup\CascadeProjects\Prism\src\renderer\hooks\` — 14 working hooks to reference

## The Problem

The v2 audit found 4 systemic issues that are all interconnected:

1. **Agent → Renderer pipeline is broken** — Chat agent doesn't stream, Listener agent is never called, Task agent has no IPC surface, Memory/Vision events are silently dropped
2. **IPC bridge is half-built** — 48 preload methods defined, only 24 called. The bridge exists but doesn't actually bridge.
3. **Hooks misroute to wrong agents** — Transcript analysis and digest generation both go through the Chat Agent instead of their dedicated agents (Analyst and Digest)
4. **ViewRouter blocks 5 implemented views** — CortexView, TaskBoardView, JiraBoardView, CalendarView, WorkflowsView all exist and are fully implemented, but the ViewRouter has a stub catch-all that shows "coming soon" instead

These aren't 10 independent tasks. They're **one architectural problem** expressed in 10 places: the IPC bridge, preload API, and renderer hooks need to be wired as a cohesive system, not patched individually.

## What I Want

Work through these **in priority order** using formal Plans for each work package. Each Plan should:
- Read the actual source files before proposing changes
- Consider how the change interacts with other work packages
- Match v1's proven patterns where applicable
- Build cleanly (`npm run build`) after each package

### Priority Order

**Phase 1 — Unblock what's already built:**
- WP-1: ViewRouter — add lazy imports for 5 existing views, shrink stub catch-all to just email/teams
- WP-5: Settings Save — verify the full save pipeline (renderer → preload → IPC → configStore → disk)

**Phase 2 — Core chat must work:**
- WP-2: Chat Streaming — rewrite `chat:stream` IPC handler to actually stream via `broadcast()`. The preload listeners and useChat hook already exist, the bridge just doesn't emit events.

**Phase 3 — Ambient AI features:**
- WP-3: Transcript Analysis — route to Analyst Agent instead of Chat Agent
- WP-4: Digest Generation — route to Digest Agent instead of Chat Agent
- These two share preload/IPC changes, so think about them together

**Phase 4 — Agent intelligence visibility:**
- WP-6: Task Pipeline — full stack: preload API → IPC handlers → useTasks hook → TaskBoardView
- WP-7: Cortex Events — dedicated channels for Memory Agent insights/hypotheses → CortexView

**Phase 5 — Feature completeness:**
- WP-8: Vision Display — subscribe to `vision.onCapture()` somewhere in the UI
- WP-10: Meeting View — wire MeetingView props from App.tsx, add meeting lifecycle events

**Phase 6 — v1 ports (last, largest):**
- WP-9: Email + Teams views — port from v1, requires reading v1 integration code

## Key Technical Notes

- **Agent SDK ESM compat**: `base-agent.ts` uses lazy dynamic `import()` because `@anthropic-ai/claude-agent-sdk` is ESM-only but Electron main outputs CJS
- **Agent team structure**: `{ bus, state, orchestrator, analyst, digest }` — see `src/main/agents/index.ts`. "Listener" = Analyst Agent, "Summary" = Digest Agent
- **Model assignments**: Chat = opus-4-6, all others = sonnet-4-6
- **Settings**: `%APPDATA%/Prism/prism-data/settings.json` (v1 keys already migrated)
- **Claude CLI**: `C:\Users\sasnahrup\.local\bin\claude.exe`
- **v1 path**: `C:\Users\snahrup\CascadeProjects\Prism\` — read but don't modify

## What NOT to Do

- Don't use `/ralphy` or bulldoze through tasks in parallel worktrees — these changes are interconnected
- Don't refactor the architecture — the foundation is sound, just unwired
- Don't add new features — we're wiring what's already built
- Don't modify v1 files — that project is abandoned
- Don't skip reading source files — the audit summaries in HANDOFF.md are good but the actual code may have nuances

## PRD Reference

`PRD.yaml` in this directory has detailed task descriptions with exact file paths, line numbers, and code snippets for each work package. Use it as a reference, not as a script.
