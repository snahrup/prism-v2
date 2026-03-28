# AUDIT: SessionArchive (Dashboard View)

**Audited**: 2026-03-25
**Files**:
- `src/dashboard/views/SessionArchive.tsx` (267 lines)
- `src/dashboard/lib/api-client.ts` — `sessions` namespace (lines 132-145)
- `src/core/api/routes/sessions.ts` (236 lines)
- `src/core/storage/session-store.ts` (162 lines)
- `src/core/storage/migrate.ts` — `sessions` table schema (lines 45-56)
- `src/shared/message-types.ts` — `SessionRegistration` interface (lines 102-111)
- `src/shared/api-types.ts` — `SessionListResponse` (lines 82-85)

---

## PASS 1: TRUTH AUDIT

### Data Flow Trace

```
SessionArchive.tsx
  -> api.sessions.list(filterStatus)         [api-client.ts:135-141]
  -> GET /prism-api/api/sessions?status=X    [proxied to localhost:3788]
  -> sessionRoutes GET /                     [routes/sessions.ts:153-176]
  -> SELECT * FROM sessions WHERE status=?   [SQLite core.db]
  -> rowToRegistration() maps DB row -> SessionRegistration
  -> response: { sessions: SessionRegistration[], total: number }
```

```
SessionArchive "End Session" button
  -> api.sessions.end(sessionId)             [api-client.ts:144]
  -> DELETE /prism-api/api/sessions/:id      [routes/sessions.ts:196-233]
  -> UPDATE sessions SET status='ended'      [SQLite]
  -> bus.broadcast('system','session-event') [SSE notification]
  -> response: { sessionId, ended: true }
```

```
Session registration (external sessions)
  -> POST /api/sessions/register             [routes/sessions.ts:62-123]
  -> generateSessionName() — shuffled animal name pool
  -> INSERT OR REPLACE INTO sessions         [SQLite]
  -> bus.broadcast('system','session-event') [SSE notification]
```

```
Session heartbeat
  -> POST /api/sessions/:id/heartbeat        [routes/sessions.ts:126-150]
  -> UPDATE sessions SET last_heartbeat=?, status='active'
  -> Marks stale sessions idle (>3min no heartbeat)
```

### Verdict by Data Element

| Data Element | Source | Verdict | Notes |
|---|---|---|---|
| Session list | `sessions` SQLite table in core.db | **REAL** | Populated by `/register` endpoint. Schema in migration 001 (migrate.ts:45-56). |
| Session name | `generateSessionName()` in routes/sessions.ts | **REAL** | Randomly picks from 25 animal names, avoids collisions with active sessions, retries on UNIQUE constraint. |
| Session status (active/idle/ended) | `sessions.status` column | **REAL** | `active` on register + heartbeat, `idle` on stale heartbeat (>3min), `ended` on DELETE. |
| Heartbeat age | Computed: `Date.now() - session.lastHeartbeat` | **REAL** | `last_heartbeat` updated by `/heartbeat` endpoint. Displayed as "Xs ago" or "Xm ago" in UI. |
| PID | `sessions.pid` column | **REAL** | Set by registering client, stored in SQLite. |
| Project / Branch | `sessions.project`, `sessions.branch` columns | **REAL** | Set by registering client. |
| Registration date | `sessions.registered_at` column | **REAL** | Set to `Date.now()` on registration. |
| End session action | DELETE route -> status='ended' | **REAL** | Idempotent (already-ended returns success). Emits SSE event. |
| FTS5 transcript search | `SessionStore.searchTranscripts()` | **REAL but NOT WIRED** | SessionStore has a working FTS5 search method, but SessionArchive.tsx does not expose or use it. The view has no search input. |
| Session detail (transcript, chat, digest) | `SessionStore.get()`, `getTranscript()`, `getChatHistory()`, `getDigest()` | **REAL but NOT WIRED** | SessionStore provides these methods, but the HTTP route GET / only returns registration data from the `sessions` table. There is no GET /sessions/:id route for detail. The expanded row in SessionArchive only shows sessionId, registeredAt, lastHeartbeat -- no transcript, no chat history, no digest. |
| Pagination | Query params `limit`, `offset` on GET / | **REAL** | Route supports pagination with total count. API client supports it. UI does NOT use it -- always fetches all sessions with default limit 100. |
| SSE live updates | bus.broadcast on register/end | **REAL but NOT CONSUMED** | The route emits SSE events, but SessionArchive.tsx does not subscribe to SSE. It uses 30s polling instead. |

### Critical Findings

**F1. SessionArchive shows registration data only -- not session content**
The view name "Session Archive" implies browsing historical session content (transcripts, digests, chat history). In reality, it only shows the `sessions` table registration metadata: name, project, branch, PID, heartbeat. The rich SessionStore data (transcripts, chat, digests, FTS5 search) is completely inaccessible from this view. The "Archive" part of the name is **MISLEADING** -- this is a "Session Registry" or "Active Sessions" monitor, not an archive.

**F2. No HTTP route for session detail**
There is no `GET /sessions/:id` HTTP route. The `SessionStore.get(sessionId)` method exists and returns metadata + digest, but no route exposes it. The `SessionStore.getTranscript()`, `getChatHistory()` methods also have no HTTP route. The only way to access session content is via the IPC bridge (Electron renderer), not from the dashboard.

**F3. FTS5 search exists but is completely invisible**
`SessionStore.searchTranscripts()` implements FTS5 full-text search across transcripts with snippet extraction and HTML `<mark>` highlighting. This is one of the most powerful features in the storage layer, and it has zero UI surface. The API client has no `sessions.search()` method. No HTTP route exposes it.

**F4. Two parallel session stores with different data**
The `sessions` SQLite table (core.db, migration 001) stores registration/heartbeat data and is used by `routes/sessions.ts`. The `session_data` SQLite table (memory.db, migration 002) stores transcripts/chat/digests and is used by `SessionStore`. These are in DIFFERENT databases. The dashboard only accesses core.db's `sessions` table. There is no join or correlation between the two in the HTTP API.

**F5. `normaliseSessions()` papers over response shape confusion (SessionArchive.tsx:12-19)**
The function tries both `data.sessions` and `data` as array, suggesting the response shape was unstable at some point. The API reliably returns `{ sessions: [...], total: N }`, and the `request<T>()` helper unwraps the `ApiResponse` envelope. The `data` parameter is `SessionListResponse` which has a `sessions` field. The normaliser is defensive but unnecessary -- the type system already guarantees the shape.

**F6. Polling interval is 30s, no SSE subscription**
The route emits SSE events on session register/end via `bus.broadcast()`, but SessionArchive.tsx does not listen to SSE. It polls every 30 seconds. A session could register and end within the polling gap without the dashboard ever showing it.

---

## PASS 2: INTERFACE DESIGN

### Visual Hierarchy

| Aspect | Assessment | Notes |
|---|---|---|
| Page title | Good | "Session Archive" with dynamic subtitle: "X sessions tracked. Y active, Z idle, W ended." |
| Layout | **Flat** | Single flat list of all sessions, not grouped by status despite having the data to do so. Active/idle/ended sessions are interleaved by recency. The `activeSessions`/`idleSessions`/`endedSessions` arrays are computed (lines 67-69) but only used for the count in the subtitle. |
| Card structure | Adequate | Color bar at top (2px), session name + status, project/branch line, PID + heartbeat on right. |
| Information density | **Low** | Each session card is very thin (one line of content). The expanded state adds only 3 metadata items (ID, registered, last heartbeat) plus an "End Session" button. No transcript preview, no digest summary, no activity timeline. |
| Filter controls | Minimal | Single `<select>` dropdown for status + a refresh button. No text search, no date range, no project filter, no sort toggle. |
| Empty state | Present | Shows "No sessions found." text. |
| Loading state | Present | Shows "Loading sessions..." text. |
| Error state | Present | Red banner with error message, no dismiss button. |

### Design System Compliance

| Element | Compliant | Issue |
|---|---|---|
| Typography: `ui-text`, `mono-text` classes | Yes | Title uses `ui-text`, all data uses `mono-text`. |
| Colors: CSS variables | Yes | All colors via `var(--*)`. Status colors map to design tokens (`accent-success`, `accent-warning`, `text-tertiary`). |
| Cards: `prism-card` class | Yes | Uses standard card class with padding override. |
| Radii: `var(--radius-md)`, `var(--radius-sm)` | Yes | Select input, buttons, error banner all use radius tokens. |
| Shadows: inherited from `.prism-card` | Yes | |
| Spacing | Mostly | Inline styles use rem values consistent with token scale. The `1.25rem` gap and `0.5rem` card gap feel tight for the "breathable spacing" philosophy. |
| Dark mode | Inherited | All vars have dark overrides. |
| Agent dots | Partial | Uses `agent-dot` class but maps to non-standard class names: `healthy active`, `degraded`, `stopped`. These work for healthy/degraded/stopped but rely on multi-class combos not documented in design system. |

### Missing States and Features

**S1. No search capability**
For a view called "Session Archive," the absence of search is a major gap. SessionStore has FTS5 search. The UI has no search input.

**S2. No session detail drill-down**
Expanding a row shows only 3 metadata fields. No transcript excerpt, no digest summary, no chat message count, no session duration, no agent activity during the session.

**S3. No grouped/sectioned layout**
Active, idle, and ended sessions are mixed in a single flat list sorted by last heartbeat. Grouping by status (active first, then idle, then ended) would improve scanability.

**S4. No pagination UI**
The API supports pagination (`limit`/`offset`) and returns `total`, but the UI fetches all sessions with the default limit (100) and has no next/previous controls or infinite scroll.

**S5. Error banner has no dismiss**
Same pattern as other views -- error persists until next successful fetch.

**S6. No confirmation dialog on "End Session"**
Ending a session is destructive (marks it ended, cannot be restarted). The button fires immediately with no confirmation.

**S7. Heartbeat staleness is computed once at render**
`lastHeartbeatAgo` is computed in the render function as `Math.floor((Date.now() - session.lastHeartbeat) / 1000)`. It does not update between renders (no interval), so the "Xs ago" display goes stale until the next 30s poll.

### Accessibility

| Check | Status | Issue |
|---|---|---|
| Clickable card semantics | **Fail** | The entire card is clickable (`onClick={onToggle}`) but is a `<div>`, not a `<button>` or element with `role="button"`. No keyboard focus, no `tabIndex`, no `onKeyDown` handler. |
| Status dot | **Fail** | Color-only status indicator. No `aria-label`. No text alternative for screen readers beyond the small status text beside the name. |
| Select input | **Partial** | Native `<select>` element is accessible. No `<label>` element associated with it. |
| Focus management | **Fail** | No focus-visible styles on any interactive element. Expanded detail area has no focus trap or management. |
| "End Session" button | **Partial** | Is a proper `<button>`. Has `e.stopPropagation()` to prevent card toggle. No `aria-label` describing which session it ends. |
| Contrast | OK | Design system colors meet WCAG AA. |

---

## PASS 3: MODERNIZATION

### React Patterns

| Pattern | Status | Notes |
|---|---|---|
| Functional components | Yes | `SessionArchive`, `SessionRow`, `MetaItem` are all function components. |
| Hooks usage | Good | `useState`, `useEffect`, `useCallback`, `useRef` used appropriately. |
| Memoization | **Missing** | `SessionRow` is rendered in a `.map()` but not wrapped in `React.memo`. Every 30s poll re-renders ALL rows even if nothing changed. |
| Cleanup | Good | Interval cleared on unmount. `mountedRef` guards async state updates after unmount. |
| Key stability | Good | Keys use `session.sessionId` which is stable. |
| State colocation | Good | All state is local. No unnecessary context or global state. |
| Error boundaries | Missing | No error boundary around the view. A JSON parse error or rendering crash would blank the entire dashboard. |

### TypeScript

| Check | Status | Notes |
|---|---|---|
| Props interface | Good | `SessionRow` props are inline-typed in the destructured parameter. `MetaItem` also inline-typed. |
| Type imports | Good | Uses `import type` for `SessionRegistration`. |
| Type assertions | **Weak** | `normaliseSessions` casts `data as Record<string, unknown>` (line 14). The function signature accepts `unknown` and does runtime checks, which is actually good defensive programming, but the cast could be replaced with a type guard. |
| API response typing | **Mismatch** | `api.sessions.list()` returns `Promise<SessionListResponse>` which is `{ sessions: SessionRegistration[], total: number }`. But `normaliseSessions` (line 12-19) receives the unwrapped envelope data, which IS `SessionListResponse`. The function checks for a `.sessions` property which will always exist. The fallback to `Array.isArray(data)` is dead code. |
| Nullish handling | Good | Uses `??` for branch display, `NaN` check for heartbeat. |

### Performance

| Area | Status | Notes |
|---|---|---|
| Re-render frequency | **Moderate** | 30s polling re-renders entire list. No memo on SessionRow. |
| Fetch volume | Low | Single API call every 30s. Lightweight response (session metadata only). |
| Memory | OK | Session list is small (typically <50 entries). No memory leaks. |
| Bundle | Light | No heavy dependencies. Pure React + fetch. |
| Stale closure risk | None | `fetchSessions` depends on `filterStatus` via `useCallback`. Effect re-subscribes correctly when filter changes. |

### Code Organization

| Aspect | Status | Notes |
|---|---|---|
| File size | Light | 267 lines for 3 components. Well within reason. |
| Component decomposition | Adequate | `SessionArchive` (parent), `SessionRow` (per-session), `MetaItem` (label/value pair). |
| Inline styles | **Heavy** | All styling is inline via `style={{}}`. Same pattern as other dashboard views -- creates new style objects on every render, makes JSX dense. |
| CSS class reuse | Limited | Only reuses `prism-card`, `ui-text`, `mono-text`, `agent-dot` from design system. Everything else is inline. |
| Hardcoded values | Several | `1200px` max-width, `30_000` poll interval, status color map. Should be constants. |
| Component export | Named export | `SessionArchive` is a named export. Consistent with other views. |

### Specific Issues

**M1. `normaliseSessions` is dead code for the happy path**
The API client's `request<T>()` function (api-client.ts:10-26) unwraps the `ApiResponse<T>` envelope and returns `T`. For `sessions.list()`, `T` is `SessionListResponse` which always has a `sessions` field. The `normaliseSessions` function's `Array.isArray(data)` fallback (line 17) can never be reached in normal operation. The function exists to guard against a response shape that doesn't occur.

**M2. Inline style objects on every render**
`SessionRow` creates ~10 style objects per render. With 50 sessions showing, that's 500 style objects every 30 seconds. Not a performance bottleneck, but trivially fixable by hoisting to module-level constants.

**M3. Status grouping computed but unused**
Lines 67-69 compute `activeSessions`, `idleSessions`, `endedSessions` arrays, but these are only used for the count in the subtitle. The actual rendered list (line 141) iterates `sessions` (the unsorted/ungrouped original). This is wasted computation and a missed UX opportunity.

**M4. `handleEndSession` lacks optimistic update**
Ending a session calls the API, then re-fetches the entire list on success. An optimistic update (immediately setting the local session status to `ended` while the API call is in flight) would feel instant.

**M5. No debouncing on filter change**
Changing the status filter immediately triggers `setLoading(true)` + `fetchSessions()`. Rapid filter toggling could fire multiple concurrent requests. Not a real problem at 30s poll rate, but the loading flash on every filter change is jarring.

---

## Summary Scorecard

| Dimension | Score | Key Issue |
|---|---|---|
| Data truth | 4/10 | Registration data is real from SQLite. But the "Archive" name is misleading -- there is no session content (transcripts, digests, chat). FTS5 search exists in storage but has zero UI surface. No HTTP route for session detail. Two disconnected session stores in different databases. |
| Interface design | 4/10 | Clean cards with design system compliance. But critically thin content -- expanded view shows 3 metadata fields. No search, no detail drill-down, no grouped layout, no pagination. For an "Archive" view, it's closer to a session heartbeat monitor. |
| Modernization | 6/10 | Standard React patterns, good cleanup, good type imports. Heavy inline styles, missing memo on SessionRow, dead normaliser code, unused status grouping arrays. |
| **Overall** | **5/10** | The plumbing is sound -- real data from SQLite with proper schemas, working CRUD operations, SSE event emission. But the view delivers maybe 20% of what the backend can support. SessionStore's FTS5 search, transcript/digest/chat retrieval, and pagination are all implemented but invisible. This view needs a major scope expansion to earn the "Archive" name. |
