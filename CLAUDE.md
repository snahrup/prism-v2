# Prism v2 -- Always-On Ambient AI Companion

## Overview

Prism v2 is a greenfield rebuild of the Prism Electron desktop AI companion. Production-grade agent architecture with 6 specialized agents, 3-tier SQLite storage, hybrid message bus, HTTP API, MCP server, and dual UIs (Electron renderer + standalone web dashboard).

## Architecture

```
prism-v2/
├── src/
│   ├── core/                    # ZERO Electron deps -- portable core
│   │   ├── agents/              # 6 agents + supervisor + factory + context budget
│   │   │   ├── base-agent.ts    # Shared infrastructure: query/stream, circuit-breaker, observation
│   │   │   ├── chat-agent.ts    # User-facing chat: directives, tool use, multi-turn, context sections
│   │   │   ├── listener-agent.ts # Transcript analysis: periodic 20s cycle, coaching cards, wake-word
│   │   │   ├── memory-agent.ts  # Long-term memory consolidation: patterns, people, decisions
│   │   │   ├── summary-agent.ts # Session digest generation: decisions, action items, quotes
│   │   │   ├── task-agent.ts    # Task extraction: parses transcript for tasks -> Jira integration
│   │   │   ├── vision-agent.ts  # Screen capture + analysis: OCR, app detection, context updates
│   │   │   ├── runtime.ts       # AgentSupervisor: health polling, auto-restart with backoff
│   │   │   ├── context-budget.ts # Token budget manager: priority-sorted context sections
│   │   │   └── index.ts         # Agent factory: createAllAgents()
│   │   ├── api/                 # Hono HTTP API (localhost:3788)
│   │   │   ├── server.ts        # Hono app creation + route mounting
│   │   │   ├── mcp-server.ts    # Model Context Protocol server (for external tools)
│   │   │   ├── middleware/       # SSE middleware
│   │   │   └── routes/          # 12 route modules (agents, blocks, config, directives, events, etc.)
│   │   ├── bus/
│   │   │   └── agent-bus.ts     # Hybrid EventEmitter + SQLite message bus with priorities
│   │   ├── directives/          # Chat directive plugins (pattern-matched agent commands)
│   │   │   ├── registry.ts      # DirectiveRegistry
│   │   │   ├── types.ts         # DirectivePlugin, DirectiveContext interfaces
│   │   │   └── plugins/         # 12 plugins (jira, calendar, email, teams, notion, etc.)
│   │   ├── integrations/        # External service clients
│   │   │   ├── claude.ts        # Anthropic SDK wrapper: stream, query, vision, multi-turn tools
│   │   │   ├── deepgram.ts      # Deepgram WebSocket STT client
│   │   │   ├── jira.ts          # Jira Cloud REST v3: CRUD, transitions, worklogs, comments
│   │   │   ├── ms-graph.ts      # Microsoft Graph: Outlook mail + Calendar
│   │   │   ├── notion.ts        # Notion API: page read/write, markdown export
│   │   │   └── screenshot.ts    # Screenshot service interface + mock
│   │   ├── storage/             # 3-tier SQLite persistence
│   │   │   ├── db.ts            # Database factory (core.db + memory.db), WAL mode
│   │   │   ├── migrate.ts       # Schema migration runner
│   │   │   ├── working-memory.ts # Tier 1: volatile in-process caches with TTL + change notifications
│   │   │   ├── session-store.ts # Tier 2: per-session data (transcript, chat, digest, FTS5 search)
│   │   │   ├── persistent-store.ts # Tier 3: cross-session long-term storage (key-value + FTS5)
│   │   │   ├── memory-blocks.ts # 15-block shared memory: ownership, permissions, audit trail
│   │   │   └── observation-log.ts # Anti-black-box audit trail with EventEmitter
│   │   ├── tools/               # Agent tool system
│   │   │   ├── registry.ts      # ToolRegistry: per-agent permission filtering
│   │   │   ├── tool-manager.ts  # ToolManager: execution, output caching, persistence
│   │   │   └── builtin/         # 7 tool categories (jira, calendar, outlook, teams, notion, desktop, workflow)
│   │   └── bootstrap.ts         # Single entrypoint: creates everything in dependency order
│   ├── main/                    # Electron main process
│   │   ├── index.ts             # App lifecycle, tray icon, global shortcuts, bootstrap orchestration
│   │   ├── ipc-bridge.ts        # Maps window.prism.* -> CoreServices (40+ IPC handlers)
│   │   ├── windows.ts           # Window factory: main, widget (acrylic), status bar
│   │   ├── audio-bridge.ts      # Electron audio capture -> IPC -> Deepgram
│   │   └── vision-bridge.ts     # Electron desktopCapturer -> screenshot service
│   ├── preload/
│   │   └── index.ts             # contextBridge: exposes window.prism API (12 namespaces)
│   ├── renderer/                # React UI (Electron BrowserWindow)
│   │   ├── main.tsx             # Entry point
│   │   ├── App.tsx              # Root: 3-pane layout (sidebar | content | chat panel)
│   │   ├── components/          # Reusable components
│   │   │   ├── AppSidebar.tsx   # Navigation sidebar with view list
│   │   │   ├── ChatInput.tsx    # Chat input with file/image support
│   │   │   ├── ChatMessageBubble.tsx # Message rendering with markdown
│   │   │   ├── FloatingChatWidget.tsx # Persistent chat FAB
│   │   │   ├── LiveStatusBar.tsx # Bottom status bar with agent health
│   │   │   ├── MeetingCoachingCards.tsx # Real-time meeting coaching cards
│   │   │   ├── ViewRouter.tsx   # Lazy-loaded view router with error boundaries
│   │   │   └── WidgetOverlay.tsx # Acrylic floating widget
│   │   ├── contexts/
│   │   │   └── PrismContext.tsx  # Global state context
│   │   ├── hooks/               # 12 custom hooks
│   │   │   ├── useActions.ts, useAnalyst.ts, useBoot.ts, useChat.ts
│   │   │   ├── useDigest.ts, useErrors.ts, useListening.ts, useMeeting.ts
│   │   │   ├── usePrismContext.ts, useStreamCoordinator.ts, useWindowMode.ts
│   │   ├── views/               # View components
│   │   │   ├── ListeningView.tsx, DigestView.tsx, MeetingView.tsx
│   │   │   ├── SettingsView.tsx, CalendarView.tsx, CortexView.tsx
│   │   │   ├── WorkflowsView.tsx, TaskBoardView.tsx, JiraBoardView.tsx
│   │   ├── lib/
│   │   │   └── markdown.ts      # Markdown rendering utilities
│   │   └── styles.css           # Claude Cowork design system CSS
│   ├── dashboard/               # Standalone web UI (localhost:3790 or /dashboard)
│   │   ├── index.html           # Dashboard entry HTML
│   │   ├── main.tsx             # Dashboard entry point
│   │   ├── App.tsx              # Dashboard root with sidebar navigation
│   │   ├── components/
│   │   │   └── ConstellationGraph.tsx # Agent constellation visualization
│   │   ├── views/               # 8 dashboard views
│   │   │   ├── AgentMonitor.tsx, BlockInspector.tsx, ConstellationView.tsx
│   │   │   ├── MemoryExplorer.tsx, MessageLog.tsx, ObservationViewer.tsx
│   │   │   ├── SessionArchive.tsx, ToolRegistry.tsx, AppConfig.tsx
│   │   └── lib/
│   │       └── api-client.ts    # HTTP client for Prism API
│   └── shared/                  # Cross-boundary types + design tokens
│       ├── types.ts             # Core domain types (TranscriptEntry, ChatMessage, JiraIssue, etc.)
│       ├── agent-types.ts       # Agent-specific types (AgentId, AgentHealth, MemoryBlockSchema, etc.)
│       ├── message-types.ts     # Bus message types (BusMessage, AgentReport variants)
│       ├── api-types.ts         # HTTP API request/response types
│       ├── design-system.ts     # Claude Cowork design tokens (colors, typography, spacing)
│       └── globals.css          # Shared CSS (Tailwind v4 + custom properties)
├── index.html                   # Vite entry point for renderer
├── vite.config.ts               # Vite + electron plugin config
├── vite.dashboard.config.ts     # Dashboard-specific Vite config
├── postcss.config.mjs           # Tailwind v4 via @tailwindcss/postcss
├── tsconfig.json                # TypeScript config with path aliases
└── package.json
```

## Agent Architecture

### 6 Specialized Agents

| Agent | ID | Role | Model | Trigger | Tools |
|-------|----|------|-------|---------|-------|
| **Chat** | `chat` | User-facing conversation, directive execution | Sonnet | User input | All 7 categories |
| **Listener** | `listener` | Transcript analysis, coaching cards, wake-word detection | Sonnet | Every 20s (transcript buffer) | Light tools |
| **Memory** | `memory` | Long-term consolidation: patterns, people, decisions | Sonnet | Periodic / on significant events | Memory tools |
| **Summary** | `summary` | Session digest generation | Haiku | Session end / periodic | None |
| **Task** | `task` | Task extraction from transcript to Jira | Sonnet | On transcript chunks | Jira tools |
| **Vision** | `vision` | Screen capture + analysis (OCR, app detection) | Sonnet (vision) | Configurable interval | None |

### Agent Communication

- **AgentBus**: Hybrid EventEmitter + SQLite persistence. Per-agent queues. Priority routing (0=critical, 3=low).
- **Reports**: Sub-agents post structured reports (AnalystReport, CortexReport, DigestReport, TaskReport, VisionReport) to orchestrator.
- **Broadcasts**: System-wide events (session lifecycle, health changes) via `bus.broadcast()`.

### Memory Blocks (15 blocks)

Shared state between agents with ownership/permission model:

| Block | Owner | Description |
|-------|-------|-------------|
| `user_profile` | memory | Steve's role, preferences, priorities |
| `meeting_context` | listener | Current meeting: attendees, topics, decisions |
| `active_projects` | memory | Project statuses, blockers |
| `people_network` | memory | People Steve interacts with |
| `screen_context` | vision | What's currently on screen |
| `transcript_summary` | listener | Rolling compressed transcript |
| `coaching` | listener | Real-time conversation tips |
| `action_items` | task | Extracted action items |
| `decisions_made` | memory | Key decisions with rationale |
| `open_questions` | memory | Unresolved questions |
| `calendar_awareness` | memory | Upcoming meetings + prep |
| `communication_threads` | memory | Active email/Teams threads |
| `strategic_insights` | memory | Cross-session patterns |
| `chat_context` | chat | Recent conversation summary |
| `digest` | summary | Latest session digest |

### Anti-Black-Box Observability

Every agent action is logged to the **ObservationLog** with:
- `summary` — human-readable one-liner
- `detail` — full structured JSON data
- `reasoning` — WHY the agent made this decision

Types: `block-modified`, `agent-message`, `tool-invoked`, `tool-result`, `agent-decision`, `failure`, `recovery`, `vision-capture`, `context-budget-trim`

### Context Budget Manager

Each agent has a `ContextBudget` that tracks token usage:
- Max tokens (default 64K)
- Reserved for response (4K)
- Priority-sorted context sections (transcript, memory blocks, reports, screen context)
- Auto-trims lowest-priority sections when budget exceeded

## Three-Tier Storage

1. **Working Memory** (Tier 1): In-process volatile. TTL caches, transcript buffer, chat history, memory block mirror.
2. **Session Store** (Tier 2): Per-session SQLite. Transcripts, chat, digests, metadata. FTS5 full-text search.
3. **Persistent Store** (Tier 3): Cross-session SQLite. Long-term key-value store with FTS5 search.

Both databases use WAL mode for concurrent reads. WAL checkpoints run every 5 minutes.

## HTTP API (localhost:3788)

12 route groups via Hono:
- `GET/POST /agents` — Health, restart, list
- `GET/POST /blocks` — Memory block CRUD + history
- `GET/POST /config` — Settings
- `GET /directives` — List directive plugins
- `GET /events` — SSE event stream
- `GET/POST /memory` — Persistent store search/write
- `GET /messages` — Bus message log
- `GET /observations` — Observation log with filtering
- `GET /sessions` — Session archive + FTS search
- `GET /tools` — Tool registry
- `GET/POST /vision` — Vision status + trigger capture
- `POST /actions` — Execute agent actions

## MCP Server

Exposes Prism's capabilities as MCP tools for external AI agents. Created at bootstrap, started on demand. Provides access to memory blocks, observations, sessions, and agent health.

## Design System: Claude Cowork

- Warm tones: `#1a1714` bg, `#c4704b` accent, `#f5f0e8` text
- Three font families: Inter (UI), Spectral (AI text), JetBrains Mono (code)
- Glassmorphism widget with Electron `setBackgroundMaterial('acrylic')`
- Grid background pattern (40px engineering grid)
- Breathable spacing with CSS custom properties

## Development

```bash
npm install          # Install dependencies
npm run dev          # Dev mode (Vite + Electron HMR)
npm run build        # Production build (renderer + main + preload)
npm run build:dashboard  # Build standalone web dashboard
npm run start        # Build + launch Electron
npm run dev:dashboard    # Dev dashboard standalone (port 3790)
```

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `ANTHROPIC_API_KEY` | Yes | Claude API key (agents use Agent SDK with MAX OAuth, but this is fallback) |
| `OPENAI_API_KEY` | Yes* | OpenAI key for vision (GPT-4o-mini). *Only needed if vision is enabled. |
| `DEEPGRAM_API_KEY` | No | Deepgram STT key (enables live transcription) |
| `NOTION_API_KEY` | No | Notion integration token |
| `NOTION_FEED_PAGE_ID` | No | Notion Feed page ID |
| `JIRA_BASE_URL` | No | Jira Cloud base URL |
| `JIRA_EMAIL` | No | Jira user email |
| `JIRA_API_TOKEN` | No | Jira API token |
| `OUTLOOK_CLIENT_ID` | No | Azure AD app client ID (MS Graph) |
| `OUTLOOK_TENANT_ID` | No | Azure AD tenant ID |

## Tool Categories (7)

1. **Jira**: search, get, create, update, transition, comment, worklog
2. **Calendar**: list events, create event, accept/decline
3. **Outlook**: search mail, read mail, send mail, list folders
4. **Teams**: list chats, send message, read messages
5. **Notion**: read page, update page, search
6. **Desktop**: screenshot, active window, clipboard
7. **Workflow**: create/list/execute workflows

## Directive Plugins (12)

Chat commands parsed by pattern matching:
- `agent` — Agent management (health, restart)
- `calendar` — Calendar operations
- `desktop` — Desktop control
- `email` — Email composition + send
- `jira` — Jira issue management
- `memory` — Memory block read/write
- `notion` — Notion page operations
- `rule` — Runtime rule management
- `task` — Task extraction + management
- `teams` — Teams messaging
- `workflow` — Workflow CRUD + execution

## Key Architectural Decisions

1. **Core is Electron-free**: `src/core/` has zero Electron imports. Can run standalone for testing or as a server.
2. **Dependency injection via bootstrap**: Every service is created in `bootstrap.ts` and passed via constructor injection. No singletons, no global state.
3. **Hybrid bus**: EventEmitter for speed + SQLite for durability. Messages are persisted best-effort; EventEmitter delivery is primary.
4. **Memory blocks as shared state**: Agents don't share state directly. They read/write memory blocks with ownership enforcement.
5. **Observation log for transparency**: Every agent decision, tool invocation, and failure is logged with reasoning. The dashboard exposes this for debugging.
