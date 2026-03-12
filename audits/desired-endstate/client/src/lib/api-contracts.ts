// ============================================================
// PRISM — API Contract Definitions
// Minimal API schema with endpoints + payload examples
// ============================================================

export const apiEndpoints = [
  {
    method: 'GET',
    path: '/api/v1/avatar/state',
    description: 'Get current avatar state including status, focus, and confidence',
    response: `{
  "status": "running",
  "focus": "Q1 Planning Sprint — reviewing Jira backlog",
  "confidence": 0.87,
  "confidenceExplanation": "High confidence based on 14 Jira tickets analyzed...",
  "triggerExplanation": "Sprint planning meeting in 45 minutes",
  "lastUpdated": "2026-02-14T10:32:00Z"
}`,
  },
  {
    method: 'WS',
    path: '/ws/avatar',
    description: 'WebSocket for real-time avatar state updates',
    response: `// Server pushes AvatarState on change
{ "type": "avatar_update", "data": { ...AvatarState } }`,
  },
  {
    method: 'GET',
    path: '/api/v1/workspaces',
    description: 'List all workspaces for the authenticated user',
    response: `[{
  "id": "personal",
  "name": "Personal",
  "icon": "◆",
  "clientSafe": false,
  "integrations": ["calendar", "email", "jira", "notion", "screen"]
}]`,
  },
  {
    method: 'GET',
    path: '/api/v1/timeline',
    description: 'Get unified timeline events with pagination and filtering',
    params: 'workspace?: string, type?: string, limit?: number, offset?: number',
    response: `{
  "events": [{ ...TimelineEvent }],
  "total": 42,
  "hasMore": true
}`,
  },
  {
    method: 'GET',
    path: '/api/v1/timeline/:id/evidence',
    description: 'Get all evidence artifacts for a timeline event',
    response: `[{
  "id": "ev-1",
  "type": "transcript",
  "label": "Meeting transcript",
  "snippet": "...",
  "source": "Zoom recording",
  "timestamp": "2026-02-14T09:12:00Z",
  "confidence": 0.95
}]`,
  },
  {
    method: 'GET',
    path: '/api/v1/insights',
    description: 'Get active insights with filtering',
    params: 'workspace?: string, category?: string, impact?: string',
    response: `[{ ...Insight }]`,
  },
  {
    method: 'POST',
    path: '/api/v1/insights/:id/dismiss',
    description: 'Dismiss an insight',
    response: `{ "success": true }`,
  },
  {
    method: 'POST',
    path: '/api/v1/insights/:id/convert-runbook',
    description: 'Convert an insight into a runbook template',
    response: `{ "runbookId": "rb-4" }`,
  },
  {
    method: 'GET',
    path: '/api/v1/runbooks',
    description: 'List all runbooks',
    params: 'workspace?: string',
    response: `[{ ...Runbook }]`,
  },
  {
    method: 'POST',
    path: '/api/v1/runbooks/:id/execute',
    description: 'Start a runbook execution',
    body: '{ "params": {}, "dryRun": false }',
    response: `{ "executionId": "exec-2", "status": "running" }`,
  },
  {
    method: 'GET',
    path: '/api/v1/runbooks/executions/:id',
    description: 'Get execution report for a runbook run',
    response: `{ ...ExecutionReport }`,
  },
  {
    method: 'GET',
    path: '/api/v1/approvals',
    description: 'Get pending approval items',
    params: 'workspace?: string, status?: string',
    response: `[{ ...ApprovalItem }]`,
  },
  {
    method: 'POST',
    path: '/api/v1/approvals/:id/approve',
    description: 'Approve a pending action',
    body: '{ "edits": null }',
    response: `{ "success": true, "executedAt": "2026-02-14T10:20:00Z" }`,
  },
  {
    method: 'POST',
    path: '/api/v1/approvals/:id/reject',
    description: 'Reject a pending action',
    body: '{ "reason": "..." }',
    response: `{ "success": true }`,
  },
  {
    method: 'GET',
    path: '/api/v1/meetings',
    description: 'Get meetings with pre-brief data',
    params: 'workspace?: string, status?: string',
    response: `[{ ...Meeting }]`,
  },
  {
    method: 'WS',
    path: '/ws/meeting/:id',
    description: 'WebSocket for live meeting transcript stream',
    response: `// Server pushes transcript entries in real-time
{ "type": "transcript", "data": { "speaker": "...", "text": "...", "timestamp": "..." } }
{ "type": "decision", "data": { "text": "..." } }
{ "type": "action_item", "data": { "text": "...", "assignee": "..." } }`,
  },
  {
    method: 'GET',
    path: '/api/v1/comms',
    description: 'Get communication threads needing response',
    params: 'workspace?: string, needsResponse?: boolean',
    response: `[{ ...CommThread }]`,
  },
  {
    method: 'POST',
    path: '/api/v1/comms/:id/send-draft',
    description: 'Send draft response to approval queue',
    body: '{ "content": "...", "tone": "professional" }',
    response: `{ "approvalId": "appr-5" }`,
  },
  {
    method: 'GET',
    path: '/api/v1/jira/tickets',
    description: 'Get Jira tickets with Prism analysis overlay',
    params: 'workspace?: string, sprint?: string, status?: string',
    response: `[{ ...JiraTicket }]`,
  },
  {
    method: 'GET',
    path: '/api/v1/notion/pages',
    description: 'Get Notion pages with Prism-generated content tracking',
    params: 'workspace?: string, type?: string',
    response: `[{ ...NotionPage }]`,
  },
  {
    method: 'GET',
    path: '/api/v1/reports/weekly',
    description: 'Get or generate weekly status report',
    params: 'workspace?: string, weekOf?: string',
    response: `{ ...WeeklyReport }`,
  },
  {
    method: 'GET',
    path: '/api/v1/memory',
    description: 'Browse memory items',
    params: 'workspace?: string, type?: string, search?: string',
    response: `[{ ...MemoryItem }]`,
  },
  {
    method: 'DELETE',
    path: '/api/v1/memory/:id',
    description: 'Delete (forget) a memory item',
    response: `{ "success": true }`,
  },
  {
    method: 'GET',
    path: '/api/v1/search',
    description: 'Unified search across timeline, memory, Jira, Notion, meetings',
    params: 'q: string, scope?: string[], workspace?: string',
    response: `{
  "results": [
    { "type": "timeline", "item": { ...TimelineEvent }, "relevance": 0.95 },
    { "type": "memory", "item": { ...MemoryItem }, "relevance": 0.82 }
  ],
  "total": 12
}`,
  },
  {
    method: 'GET',
    path: '/api/v1/audit-log',
    description: 'Get audit log of all automated actions and approvals',
    params: 'workspace?: string, from?: string, to?: string, limit?: number',
    response: `[{
  "id": "audit-1",
  "action": "email_sent",
  "target": "david.park@acmecorp.com",
  "approvedBy": "owner",
  "timestamp": "2026-02-14T10:20:00Z",
  "workspace": "client-a"
}]`,
  },
  {
    method: 'POST',
    path: '/api/v1/avatar/action',
    description: 'Trigger a quick action on the avatar',
    body: '{ "action": "summarize" | "draft" | "create-task" | "pause" | "resume" | "start-runbook" }',
    response: `{ "success": true, "result": "..." }`,
  },
];

export const wsEndpoints = [
  { path: '/ws/avatar', description: 'Real-time avatar state updates' },
  { path: '/ws/timeline', description: 'Real-time timeline event stream' },
  { path: '/ws/meeting/:id', description: 'Live meeting transcript and suggestions' },
  { path: '/ws/approvals', description: 'Approval queue updates' },
];

export const roles = [
  { name: 'Owner', permissions: 'Full access, manage workspaces, configure safety policies, approve all actions' },
  { name: 'Standard', permissions: 'View all data, approve own actions, execute runbooks with approval, manage own memory' },
  { name: 'Read-only', permissions: 'View timeline, insights, reports. Cannot approve, execute, or modify.' },
];
