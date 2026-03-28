# Prism v2 — Product Requirements Document

## 1. Product Vision

Prism v2 is an **always-on ambient AI companion** for knowledge workers. It runs as an Electron desktop app that listens to your meetings, watches your screen, manages tasks, remembers context across sessions, and proactively assists — all without requiring explicit commands.

**Target User**: Steve Nahrup — a power user running 5-7+ concurrent AI coding sessions, managing Jira projects, attending meetings, and coordinating across Outlook, Teams, Notion, and calendar.

**Core Value Prop**: Prism is your second brain. It listens, remembers, connects dots across conversations, extracts action items, drafts emails, and surfaces insights you'd miss.

---

## 2. System Architecture

- **Platform**: Electron desktop app (Windows 11)
- **Backend API**: Hono HTTP server on `localhost:3788` (41 endpoints, 12 route groups)
- **Storage**: 3-tier SQLite with WAL mode (working memory → session store → persistent store)
- **AI Engine**: 6 specialized Claude agents coordinated by a supervisor with circuit-breaker protection
- **Message Bus**: Hybrid EventEmitter + SQLite with priority routing
- **External Integrations**: Jira Cloud, Outlook (MS Graph), Teams, Notion, Deepgram STT
- **UIs**: Electron renderer (React) + standalone web dashboard

---

## 3. The 6 AI Agents

### 3.1 Chat Agent
- **Purpose**: User-facing conversational assistant
- **Model**: Claude Sonnet
- **Trigger**: User sends a message via the chat panel
- **Capabilities**:
  - Multi-turn conversation with full context (memory blocks, transcript, screen context)
  - Tool use across 7 categories (Jira, Calendar, Outlook, Teams, Notion, Desktop, Workflow)
  - Directive execution — pattern-matched commands like `JIRA CREATE: ...` or `EMAIL: to | subject | body`
  - Streaming responses with visible thinking/reasoning
  - Inline directive scanning (agent output can trigger directives automatically)
  - Mode-aware behavior: proactive, attentive, laid-back, meeting, focus

### 3.2 Listener Agent
- **Purpose**: Real-time transcript analysis and meeting coaching
- **Model**: Claude Sonnet
- **Trigger**: Every 20 seconds when transcript buffer has new content
- **Capabilities**:
  - Analyzes live meeting transcripts for key decisions, action items, and topics
  - Wake-word detection ("Prism, ...") — routes command to Chat Agent
  - Coaching cards with prefixes: SAY THIS, CORRECTION, DATA, HEADS UP
  - Decision and action item tracking posted to memory blocks
  - Abort-and-replace: new transcript chunk cancels in-flight analysis
  - Posts structured AnalystReport to bus

### 3.3 Memory Agent
- **Purpose**: Long-term intelligence consolidation (inspired by Letta/MemGPT)
- **Model**: Claude Sonnet
- **Trigger**: Every 5 minutes (consolidation cycle)
- **Capabilities**:
  - Owns 8 of 15 memory blocks (user_profile, active_projects, people_network, decisions_made, open_questions, calendar_awareness, communication_threads, strategic_insights)
  - Importance scoring with temporal decay
  - Hypothesis formation and tracking (forming → strengthening → weakening → confirmed/rejected)
  - Cross-reference analysis across all memory blocks
  - Strategic insight generation — patterns across sessions
  - Stale context detection and cleanup
  - Posts CortexReport to bus

### 3.4 Summary Agent
- **Purpose**: Session digest generation
- **Model**: Claude Haiku (fast, single-shot)
- **Trigger**: Session end or every 30 minutes
- **Capabilities**:
  - Reads all accessible memory blocks (transcript_summary, meeting_context, action_items, decisions_made, chat_context)
  - Generates structured digest with: Key Decisions, Action Items, Context Updates (NEW/UPDATE/CONTRADICTION), Connections & Patterns, Notable Quotes
  - Posts DigestReport to bus and updates digest memory block

### 3.5 Task Agent
- **Purpose**: Automatic task extraction from ambient context
- **Model**: Claude Sonnet
- **Trigger**: On transcript chunks, emails, screen context changes
- **Capabilities**:
  - Extracts tasks with confidence scores from transcript, emails, and screen
  - Infers status updates (inbox → active → blocked → done → deferred)
  - Priority rebalancing by deadline, time investment, dependencies, and age
  - Surfaces alerts: due today, blocker removed, urgent new task
  - Jira integration — auto-creates issues from extracted tasks
  - Posts TaskReport to bus

### 3.6 Vision Agent
- **Purpose**: Screen capture and analysis
- **Model**: Claude Sonnet (vision)
- **Trigger**: Every 30 seconds (configurable)
- **Capabilities**:
  - Multi-monitor screenshot capture via Electron desktopCapturer
  - OCR text extraction
  - Significance detection (change ratio ≥ 0.3 triggers full analysis)
  - Entity extraction: people names, Jira issue keys, project names
  - App detection: what's on screen (IDE, browser, Jira, email, etc.)
  - Updates screen_context memory block
  - Falls back to text-based analysis if direct image analysis unavailable

---

## 4. Memory System

### 4.1 Three-Tier Storage

| Tier | Name | Persistence | Use |
|------|------|-------------|-----|
| 1 | Working Memory | In-process volatile | TTL caches, transcript buffer, chat history, memory block mirror |
| 2 | Session Store | Per-session SQLite (`core.db`) | Transcripts, chat messages, digests, metadata. FTS5 full-text search |
| 3 | Persistent Store | Cross-session SQLite (`memory.db`) | Long-term key-value store with FTS5 search. Survives app restart |

### 4.2 Memory Blocks (15 Shared State Blocks)

Memory blocks are the inter-agent communication layer. Each block has an owner, permission model, character limit, and audit trail.

| Block | Owner | Purpose |
|-------|-------|---------|
| `user_profile` | memory | Steve's role, preferences, priorities |
| `meeting_context` | listener | Current meeting: attendees, topics, decisions |
| `active_projects` | memory | Project statuses, blockers, recent activity |
| `people_network` | memory | People Steve interacts with, roles, context |
| `screen_context` | vision | What's on screen: active apps, entities, OCR text |
| `transcript_summary` | listener | Rolling compressed transcript with timestamps |
| `coaching` | listener | Real-time conversation coaching suggestions |
| `action_items` | task | Extracted action items with status and priority |
| `decisions_made` | memory | Key decisions with rationale and timestamp |
| `open_questions` | memory | Unresolved questions needing follow-up |
| `calendar_awareness` | memory | Next 24h meetings with prep context |
| `communication_threads` | memory | Active email/Teams threads |
| `strategic_insights` | memory | Deep cross-session patterns and analysis |
| `chat_context` | chat | Recent conversation compressed summary |
| `digest` | summary | Latest session digest |

### 4.3 Observation Log (Anti-Black-Box Audit Trail)

Every agent action is logged with:
- **summary**: Human-readable one-liner
- **detail**: Full structured JSON
- **reasoning**: WHY the agent made this decision

Types: `block-modified`, `agent-message`, `tool-invoked`, `tool-result`, `agent-decision`, `failure`, `recovery`, `vision-capture`, `context-budget-trim`

---

## 5. HTTP API (localhost:3788)

All endpoints return `{ ok: true/false, data: {...} }`. No authentication (localhost-only). CORS enabled.

### 5.1 Health
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/health` | Service health: uptime, timestamp |

### 5.2 Agents
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/agents` | List all 6 agents with health (status, errorCount, circuitState, uptime) |
| GET | `/api/agents/:id` | Single agent health. Valid IDs: `chat`, `listener`, `memory`, `summary`, `task`, `vision` |
| POST | `/api/agents/:id/restart` | Restart a failed/degraded agent via supervisor |

### 5.3 Memory Blocks
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/blocks` | All 15 block states with schemas |
| GET | `/api/blocks/:label/history` | Block state + modification history. Query: `limit` (default 20) |
| GET | `/api/blocks/modifications` | Recent modifications across all blocks. Query: `limit` |

### 5.4 Persistent Memory
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/memory` | List memories. Query: `category` filter |
| GET | `/api/memory/search?q=term` | FTS5 full-text search across memories |
| GET | `/api/memory/context` | Aggregated context as markdown |
| POST | `/api/memory` | Store memory. Body: `{ category, key, value }`. Categories: fact, decision, pattern, context, discovery |
| DELETE | `/api/memory/:id` | Delete memory by ID |

### 5.5 Sessions
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/sessions` | List sessions. Query: `status` (active/idle/ended) |
| GET | `/api/sessions/by-name/:name` | Look up session by animal name |
| POST | `/api/sessions/register` | Register session. Body: `{ project, pid }` |
| POST | `/api/sessions/:id/heartbeat` | Keep session alive |
| DELETE | `/api/sessions/:id` | End session |

### 5.6 Observations
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/observations` | Query. Params: `agent`, `type`, `limit`, `since` (ISO timestamp) |
| GET | `/api/observations/search?q=term` | FTS5 search on observation text |
| GET | `/api/observations/stats` | Aggregate counts by agent and type. Query: `hours` (default 24) |

### 5.7 Tools
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/tools` | List all 30 registered tools with health |
| POST | `/api/tools/:name/toggle` | Enable/disable tool. Body: `{ enabled: boolean }` |
| GET | `/api/tools/attachments` | Attachment history. Query: `agentId`, `limit` |

### 5.8 Configuration
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/config` | All config key-value pairs |
| GET | `/api/config/:key` | Single config value |
| PUT | `/api/config` | Set config. Body: `{ key, value }` |
| PUT | `/api/config/:key` | Set single config value |

### 5.9 Messages (Agent Bus)
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/messages` | Query messages. Params: `agentId`, `type`, `limit`, `offset`, `since` |
| POST | `/api/messages` | Send message. Body: `{ content, type, fromSession }`. Types: info, alert, discovery, request, response |
| GET | `/api/messages/unread/:sessionId` | Unread messages (marks as read on retrieval) |

### 5.10 Actions
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/actions` | List actions. Query: `status`, `source` |
| GET | `/api/actions/:id` | Action details |
| POST | `/api/actions/:id/approve` | Approve pending action |
| POST | `/api/actions/:id/reject` | Reject. Body: `{ reason }` |

### 5.11 Directives
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/directives` | List all 31 registered directive plugins |
| GET | `/api/directives/log` | Execution history. Query: `name`, `limit` |

### 5.12 Vision
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/vision/status` | Vision agent status + last capture |
| GET | `/api/vision/captures` | Recent captures. Query: `limit`, `since` |
| POST | `/api/vision/toggle` | Enable/disable. Body: `{ enabled: boolean }` |

### 5.13 SSE Events
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/stream/events` | Server-Sent Events: observations, bus messages, health changes |

---

## 6. Tool System (30 Tools, 7 Categories)

Tools are available to agents based on per-agent permission filtering.

| Category | Tools | Description |
|----------|-------|-------------|
| Jira | search, getIssue, createIssue, addComment, transition | Jira Cloud REST v3 with ADF formatting |
| Calendar | getEvents, createEvent, findMeetingTimes | MS Graph Calendar API |
| Outlook | listEmails, getMessage, sendEmail, reply, createDraft | MS Graph Mail |
| Teams | listChats, sendMessage, readMessages | MS Graph Teams |
| Notion | readPage, updatePage, search | Notion API with markdown export |
| Desktop | screenshot, activeWindow, clipboard | Electron desktop automation |
| Workflow | create, list, execute | Custom workflow orchestration |

---

## 7. Directive Plugins (31 Plugins)

Pattern-matched commands the Chat Agent executes directly (no LLM call needed):

| Plugin | Example Pattern | Risk Level |
|--------|----------------|------------|
| Jira | `JIRA CREATE: Bug | Login fails | High` | medium |
| Email | `EMAIL: user@example.com | Subject | Body` | high |
| Teams | `TEAMS: @user | message` | medium |
| Calendar | `CALENDAR CREATE: Meeting | 2pm | 30min` | medium |
| Memory | `MEMORY UPDATE: user_profile | Updated preference` | medium |
| Notion | `NOTION UPDATE: Page Title | Content` | medium |
| Task | Task extraction trigger | low |
| Agent | `AGENT RESTART: chat` | high |
| Rule | Rule creation for automation | medium |
| Desktop | File/app operations | high |
| Workflow | Workflow trigger/execution | medium |

---

## 8. Electron Desktop UI

### 8.1 Window Types
- **Main Window**: 3-pane layout (sidebar | content | chat panel)
- **Widget Window**: Acrylic floating widget (glassmorphism, Electron `setBackgroundMaterial('acrylic')`)
- **Status Bar**: Bottom bar with agent health indicators

### 8.2 Views (Sidebar Navigation)
| View | Component | Status | Description |
|------|-----------|--------|-------------|
| Listening | ListeningView | Working | Live transcription + coaching cards |
| Digest | DigestView | Working | Session digest display + generation |
| Meeting | MeetingView | Needs data binding | Meeting phase management + coaching |
| Settings | SettingsView | Needs save wiring | API keys, integrations, preferences |
| Cortex | CortexView | Implemented, needs routing | Memory insights, hypotheses, strategic analysis |
| Tasks | TaskBoardView | Implemented, needs routing | Extracted tasks with Kanban board |
| Jira | JiraBoardView | Implemented, needs routing | Jira issue management |
| Calendar | CalendarView | Implemented, needs routing | Calendar events and scheduling |
| Workflows | WorkflowsView | Implemented, needs routing | Custom workflow management |
| Email | EmailView | Not yet created | Outlook inbox (to be ported from v1) |
| Teams | TeamsView | Not yet created | Teams chat (to be ported from v1) |

### 8.3 Chat Panel (Persistent)
- Floating chat widget available from every view
- Streaming responses with visible thinking/reasoning
- Tool use indicators during execution
- Stop button for in-flight requests
- File/image attachment support
- Markdown rendering with syntax highlighting

### 8.4 Design System: Claude Cowork
- **Background**: `#1a1714` (warm dark)
- **Accent**: `#c4704b` (terracotta)
- **Text**: `#f5f0e8` (cream)
- **Typography**: Inter (UI), Spectral (AI text), JetBrains Mono (code)
- **Grid**: 40px engineering grid background
- **Effects**: Glassmorphism with Electron acrylic
- **Spacing**: Breathable layout with CSS custom properties

---

## 9. Web Dashboard (localhost:3790 or /dashboard)

Standalone admin/inspection dashboard accessible via browser.

| View | Description |
|------|-------------|
| Agent Monitor | Real-time agent health, circuit-breaker states, restart controls |
| Block Inspector | All 15 memory blocks with live content and modification history |
| Constellation | Force-directed graph visualization of agent + session relationships |
| Memory Explorer | Browse and search persistent memory store |
| Message Log | Agent bus message history with filtering |
| Observation Viewer | Full audit trail with agent/type filtering |
| Session Archive | Past sessions with FTS search |
| Tool Registry | All registered tools with enable/disable controls |
| App Config | Runtime configuration management |

---

## 10. MCP Server

Exposes Prism as an MCP tool provider for external AI agents (e.g., Claude Code sessions).

| Tool | Description |
|------|-------------|
| `prism:register` | Register as active session |
| `prism:send_message` | Send message to session or broadcast |
| `prism:read_messages` | Get unread messages |
| `prism:share_memory` | Write to persistent memory |
| `prism:get_context` | Pull aggregated context (markdown) |
| `prism:list_sessions` | List active sessions |
| `prism:search_memory` | FTS5 search across memories |
| `prism:search_archive` | Search past session transcripts and digests |

**Transports**: stdio (JSON-RPC) or SSE (HTTP on port 3778)

---

## 11. Agent Supervisor & Resilience

- **Health Polling**: Every 30 seconds
- **Auto-Restart**: Failed agents restart with exponential backoff (max 3 restarts per 10min)
- **Circuit Breaker**: 3-strike escalation (healthy → degraded → failed)
- **Stale Detection**: 5min gap with no activity = degraded
- **Context Budget**: Token budget manager per agent, auto-trims lowest-priority sections when budget exceeded (default 64K tokens, 4K reserved for response)

---

## 12. External Integrations

| Service | Client | Auth | Purpose |
|---------|--------|------|---------|
| Anthropic Claude | SDK wrapper | API key or OAuth | All agent LLM queries + vision |
| Deepgram | WebSocket STT | API key | Live speech-to-text transcription |
| Jira Cloud | REST v3 | Email + API token | Issue CRUD, transitions, comments, worklogs |
| Microsoft Graph | OAuth | MSAL client ID + tenant | Outlook mail, Calendar, Teams |
| Notion | REST API | API token | Page read/write, search |

---

## 13. Key User Workflows

### 13.1 Meeting Mode
1. Calendar integration detects upcoming meeting
2. Memory Agent prepares context (attendees, previous interactions, related projects)
3. User starts listening → Deepgram captures audio → transcript streams
4. Listener Agent analyzes every 20s → coaching cards appear (SAY THIS, CORRECTION, DATA, HEADS UP)
5. Task Agent extracts action items in real-time
6. Meeting ends → Summary Agent generates digest → Memory Agent consolidates
7. Tasks auto-created in Jira if configured

### 13.2 Ambient Work Mode
1. Vision Agent captures screen every 30s → detects what user is working on
2. Memory Agent updates active_projects, people_network based on screen context
3. Task Agent monitors for blocked tasks becoming unblocked
4. Proactive engine surfaces relevant context when user switches apps
5. Chat available for on-demand queries with full context awareness

### 13.3 Chat Interaction
1. User types message in chat panel
2. Chat Agent checks for directive pattern match (fast path — no LLM call)
3. If no directive: LLM query with context budget (memory blocks, transcript, screen context, chat history)
4. Response streams with thinking/reasoning visible
5. Agent scans output for inline directives (auto-executes Jira creates, email drafts, etc.)
6. Response rendered with markdown formatting

### 13.4 Cross-Session Intelligence
1. Memory Agent runs 5-minute consolidation cycles
2. Forms hypotheses about patterns (e.g., "Steve always reviews PRs after standup")
3. Tracks hypothesis lifecycle: forming → strengthening → confirmed
4. Strategic insights surface in CortexView
5. Persistent store survives app restart — context carries across sessions

---

## 14. Known Limitations & Current Status

- **API server not auto-started**: `startServer()` exists but is never called in bootstrap or main process. Must be wired up.
- **Chat streaming is stubbed**: IPC bridge returns full response, doesn't stream deltas
- **Transcript routing incorrect**: Goes to Chat Agent instead of dedicated Listener Agent
- **Digest routing incorrect**: Goes through Chat Agent instead of Summary Agent
- **5 views not routed**: CortexView, TaskBoardView, JiraBoardView, CalendarView, WorkflowsView exist but ViewRouter has stub catch-all
- **Email/Teams views missing**: Not yet ported from v1
- **Meeting view needs data binding**: UI exists but no event flow from agents
- **External integrations require API keys**: Jira, Outlook, Teams, Notion all need credentials
- **Vision requires Electron**: Desktop capture only works in full Electron context
- **Audio requires Electron**: Microphone access via Electron IPC only
