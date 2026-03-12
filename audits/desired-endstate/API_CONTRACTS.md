# Prism — API Contract Documentation

## Overview

Prism's backend exposes a RESTful API plus WebSocket endpoints for real-time features. All endpoints require authentication via Bearer token. Workspace-scoped endpoints accept an optional `workspace` query parameter.

**Base URL:** `https://api.prism.app/v1`
**WebSocket URL:** `wss://api.prism.app/ws`

---

## Authentication

All requests must include:
```
Authorization: Bearer <token>
```

Roles: **Owner**, **Standard**, **Read-only** (scoped per workspace).

---

## REST Endpoints

### Avatar

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/avatar/state` | Get current avatar state |
| POST | `/api/v1/avatar/action` | Trigger quick action (summarize, draft, pause, etc.) |

**GET /api/v1/avatar/state**
```json
{
  "status": "running",
  "focus": "Q1 Planning Sprint — reviewing Jira backlog",
  "confidence": 0.87,
  "confidenceExplanation": "High confidence based on 14 Jira tickets analyzed...",
  "triggerExplanation": "Sprint planning meeting in 45 minutes",
  "lastUpdated": "2026-02-14T10:32:00Z"
}
```

**POST /api/v1/avatar/action**
```json
// Request
{ "action": "summarize" }
// Response
{ "success": true, "result": "..." }
```

### Workspaces

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/workspaces` | List all workspaces |

### Timeline

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/timeline` | Get timeline events (paginated) |
| GET | `/api/v1/timeline/:id/evidence` | Get evidence for an event |

**Query params:** `workspace`, `type`, `limit`, `offset`

### Insights

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/insights` | Get active insights |
| POST | `/api/v1/insights/:id/dismiss` | Dismiss an insight |
| POST | `/api/v1/insights/:id/convert-runbook` | Convert to runbook |

**Query params:** `workspace`, `category`, `impact`

### Runbooks

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/runbooks` | List runbooks |
| POST | `/api/v1/runbooks/:id/execute` | Start execution |
| GET | `/api/v1/runbooks/executions/:id` | Get execution report |

### Approvals

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/approvals` | Get approval items |
| POST | `/api/v1/approvals/:id/approve` | Approve action |
| POST | `/api/v1/approvals/:id/reject` | Reject action |

### Meetings

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/meetings` | Get meetings with pre-brief data |

### Communications

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/comms` | Get comm threads |
| POST | `/api/v1/comms/:id/send-draft` | Send draft to approvals |

### Jira

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/jira/tickets` | Get tickets with Prism overlay |

### Notion

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/notion/pages` | Get Notion pages |

### Reports

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/reports/weekly` | Get/generate weekly report |

### Memory

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/memory` | Browse memory items |
| DELETE | `/api/v1/memory/:id` | Forget a memory item |

### Search

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/search` | Unified search across all sources |

**Query params:** `q` (required), `scope[]`, `workspace`

### Audit Log

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/audit-log` | Get audit log entries |

**Query params:** `workspace`, `from`, `to`, `limit`

---

## WebSocket Endpoints

| Path | Description |
|------|-------------|
| `/ws/avatar` | Real-time avatar state updates |
| `/ws/timeline` | Real-time timeline event stream |
| `/ws/meeting/:id` | Live meeting transcript and suggestions |
| `/ws/approvals` | Approval queue updates |

**Message format:**
```json
{
  "type": "avatar_update" | "timeline_event" | "transcript" | "decision" | "action_item" | "approval_update",
  "data": { ... }
}
```

---

## Roles & Permissions

| Role | Permissions |
|------|-------------|
| **Owner** | Full access, manage workspaces, configure safety policies, approve all actions |
| **Standard** | View all data, approve own actions, execute runbooks with approval, manage own memory |
| **Read-only** | View timeline, insights, reports. Cannot approve, execute, or modify. |

---

## Safety Levels

| Level | Description |
|-------|-------------|
| `read` | Read-only operations, no side effects |
| `draft` | Can create drafts but not send/publish |
| `execute` | Can execute with explicit approval |
| `bounded` | Autonomous within defined boundaries |
