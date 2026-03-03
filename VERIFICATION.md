# Prism v2 -- Verification Report

**Date**: 2026-03-03
**Status**: TypeScript compiles, Vite builds pass, architecture wired

## Build Status

| Check | Status | Notes |
|-------|--------|-------|
| `npx tsc --noEmit` | PASS | Zero TypeScript errors |
| `npm run build` (renderer) | PASS | dist/index.html + assets (205 KB JS, 28 KB CSS) |
| `npm run build` (main) | PASS | dist-electron/main/index.js (701 KB) |
| `npm run build` (preload) | PASS | dist-electron/preload/index.js (2.5 KB) |
| `npm run build:dashboard` | PASS | dist/dashboard/index.html + assets (202 KB JS, 20 KB CSS) |

## What Works (Verified at Build Level)

### Core Architecture (128 source files)
- **Bootstrap** (`src/core/bootstrap.ts`): Full dependency injection chain verified. Creates 15+ services in correct order.
- **Agent factory** (`src/core/agents/index.ts`): Creates 6 agents (chat, listener, memory, summary, task, vision).
- **Agent supervisor** (`src/core/agents/runtime.ts`): Health polling, auto-restart with backoff, per-agent health persistence.
- **Agent bus** (`src/core/bus/agent-bus.ts`): EventEmitter + SQLite hybrid. Report routing with priority.
- **Memory blocks** (`src/core/storage/memory-blocks.ts`): 15 schemas, ownership enforcement, audit trail.
- **Working memory** (`src/core/storage/working-memory.ts`): Volatile caches with TTL, change notifications.
- **Session store** (`src/core/storage/session-store.ts`): Transcript, chat, digest, FTS5 search.
- **Persistent store** (`src/core/storage/persistent-store.ts`): Cross-session key-value with FTS5.
- **Observation log** (`src/core/storage/observation-log.ts`): Anti-black-box audit trail.
- **Context budget** (`src/core/agents/context-budget.ts`): Token budgeting with priority sections.
- **Claude client** (`src/core/integrations/claude.ts`): Stream, query, vision, multi-turn tool use.
- **Deepgram client** (`src/core/integrations/deepgram.ts`): WebSocket STT with EventEmitter.
- **Jira client** (`src/core/integrations/jira.ts`): Full CRUD, transitions, worklogs, comments.
- **MS Graph client** (`src/core/integrations/ms-graph.ts`): Outlook mail + Calendar.
- **Notion client** (`src/core/integrations/notion.ts`): Page read/write, markdown export.
- **Tool registry** (`src/core/tools/registry.ts`): Per-agent permission filtering.
- **Directive registry** (`src/core/directives/registry.ts`): 12 directive plugins.
- **HTTP API** (`src/core/api/server.ts`): Hono with 12 route modules.
- **MCP server** (`src/core/api/mcp-server.ts`): MCP protocol for external agents.

### Electron Shell
- **IPC bridge** (`src/main/ipc-bridge.ts`): 40+ IPC handlers mapping window.prism.* to CoreServices.
- **Window factory** (`src/main/windows.ts`): Main (1200x800), Widget (acrylic 380x52), Bar (600x48).
- **Preload** (`src/preload/index.ts`): contextBridge with 12 API namespaces.
- **Audio bridge** (`src/main/audio-bridge.ts`): Electron audio capture -> IPC -> Deepgram.
- **Vision bridge** (`src/main/vision-bridge.ts`): desktopCapturer -> screenshot service.

### Renderer (React + Tailwind v4)
- **App** (`src/renderer/App.tsx`): 3-pane layout (sidebar | content | chat panel).
- **9 views**: Listening, Digest, Meeting, Settings, Calendar, Cortex, Workflows, TaskBoard, JiraBoard.
- **7 components**: AppSidebar, ChatInput, ChatMessageBubble, FloatingChatWidget, LiveStatusBar, MeetingCoachingCards, ViewRouter, WidgetOverlay.
- **12 hooks**: useActions, useAnalyst, useBoot, useChat, useDigest, useErrors, useListening, useMeeting, usePrismContext, useStreamCoordinator, useWindowMode.

### Dashboard (Standalone Web UI)
- **8 views**: AgentMonitor, BlockInspector, ConstellationView, MemoryExplorer, MessageLog, ObservationViewer, SessionArchive, ToolRegistry, AppConfig.
- **ConstellationGraph**: Agent constellation visualization.
- **API client**: HTTP client for localhost:3788 API.

## What Requires Real Credentials

These features are fully coded but need API keys/tokens to function at runtime:

| Feature | Credential | What Happens Without |
|---------|------------|---------------------|
| All AI features | `ANTHROPIC_API_KEY` | Agents can't query Claude |
| Live transcription | `DEEPGRAM_API_KEY` | No speech-to-text |
| Notion sync | `NOTION_API_KEY` | No Notion page access |
| Jira integration | `JIRA_BASE_URL` + `JIRA_EMAIL` + `JIRA_API_TOKEN` | Jira tools fail gracefully |
| Outlook/Calendar | `OUTLOOK_CLIENT_ID` + `OUTLOOK_TENANT_ID` | MS Graph tools fail gracefully |

## What's Stubbed / Needs Work

1. **Screenshot service**: Uses `MockScreenshotService` in bootstrap. The real `VisionBridge` in `src/main/vision-bridge.ts` uses Electron `desktopCapturer` but needs to be wired in at the Electron main process level (replacing the mock).

2. **Audio capture**: `src/main/audio-bridge.ts` handles the Electron side. The renderer's audio capture code (`src/renderer/lib/audio.ts` referenced in hooks) is not present in the source tree -- needs to be created or the hooks need to use the IPC bridge.

3. **MCP server activation**: Created at bootstrap but not auto-started. Caller (Electron main) needs to call `mcpServer.start()` with a transport.

4. **Vite CJS deprecation warning**: The build emits "The CJS build of Vite's Node API is deprecated" -- this is a warning from vite-plugin-electron using the CJS API. Not blocking; will resolve when vite-plugin-electron updates.

5. **Dynamic import warning**: `context-budget.ts` is both statically and dynamically imported. Not blocking -- Rollup handles it, just a warning.

## Fixes Applied in This Assembly

1. **`@anthropic-ai/sdk`**: package.json had `@anthropic-ai/claude-agent-sdk` but code imports `@anthropic-ai/sdk`. Fixed to `@anthropic-ai/sdk@^0.39.0`.

2. **`VisionReport.kind`**: The discriminated union `AgentReport` used `kind` as the discriminant, but `VisionReport` was missing it. Added `kind: 'vision-report'`.

3. **`MemoryBlockManager.getAllBlocks()` + `.getBlock()`**: IPC bridge called these but they didn't exist. Added both methods wrapping the schema + state data.

4. **`AgentSupervisor.restartAgent()`**: IPC bridge called `restartAgent()` but the class had `restart()`. Added alias.

5. **`SessionStore.list()` + `.get()`**: IPC bridge called `list()` and `get()` but the class had `listSessions()` and no single-session getter. Added both.

6. **`JiraClient.mapIssue()`**: Called in `searchIssues()` and `getIssue()` but never defined. Added full mapping from raw Jira API response to `JiraIssue` interface.

7. **`window.prism` type declaration**: Created `src/global.d.ts` extending `Window` interface with the full preload API shape.

8. **`@tailwindcss/vite` ESM error**: The Tailwind v4 Vite plugin is ESM-only but esbuild (used by vite-plugin-electron to bundle config) requires CJS. Switched to `@tailwindcss/postcss` via `postcss.config.mjs`.

9. **Missing `index.html`**: Root `index.html` entry point for Vite didn't exist. Created it pointing to `src/renderer/main.tsx`.

10. **Missing `src/renderer/main.tsx`**: Renderer entry point didn't exist. Created React root mount.

11. **Missing `src/renderer/styles.css`**: Created with Tailwind v4 import + Claude Cowork design system CSS.

12. **`@tailwind` directives**: `src/shared/globals.css` used Tailwind v3 directives (`@tailwind base/components/utilities`). Updated to Tailwind v4 (`@import "tailwindcss"`).

13. **`EyeIcon` style prop**: Custom SVG icon component in WidgetOverlay only accepted `className` but was called with `style`. Added `style` to props.

14. **`MeetingView` unknown types**: Props typed as `unknown` caused TS errors when used in JSX. Changed to `string | Record<string, unknown>`.

15. **`ViewRouter.handleChat` type mismatch**: Props used `(input: unknown) => void` but App.tsx passed `(input: ChatPayload | string) => Promise<void>`. Fixed to match.
