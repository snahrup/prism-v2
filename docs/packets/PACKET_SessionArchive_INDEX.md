# PACKET INDEX: SessionArchive

**Source audit**: `docs/audits/AUDIT-SessionArchive.md`
**Created**: 2026-03-25
**Packets**: 12 discrete work items derived from audit findings

---

## Packet Summary

| ID | Title | Severity | Est. | Audit Ref |
|----|-------|----------|------|-----------|
| SA-001 | Add session detail HTTP routes | CRITICAL | 2h | F2, F4 |
| SA-002 | Expose FTS5 search via HTTP + API client | CRITICAL | 1.5h | F3 |
| SA-003 | Session detail drill-down UI | HIGH | 2h | S2 |
| SA-004 | FTS5 transcript search UI | HIGH | 1.5h | S1 |
| SA-005 | Grouped layout by session status | HIGH | 1h | S3, M3 |
| SA-006 | SSE live updates replace polling | MEDIUM | 1h | F6 |
| SA-007 | Pagination controls | MEDIUM | 1h | S4 |
| SA-008 | Accessibility pass | MEDIUM | 1.5h | A11y audit |
| SA-009 | End Session confirmation dialog | MEDIUM | 0.5h | S6 |
| SA-010 | Live heartbeat ticker | LOW | 0.5h | S7 |
| SA-011 | Performance: memo + style hoisting | LOW | 1h | M2, M4 |
| SA-012 | Dead code removal + type cleanup | LOW | 0.5h | F5, M1, M5 |

---

## SA-001: Add Session Detail HTTP Routes

**Severity**: CRITICAL
**Effort**: 2 hours
**Audit refs**: F2 (no HTTP route for session detail), F4 (two parallel session stores)

**Description**: SessionStore in `session-store.ts` provides `get()`, `getTranscript()`, `getChatHistory()`, `getDigest()` but none are exposed via HTTP routes. The sessions route only queries the `sessions` table in core.db. SessionStore operates on `session_data` in memory.db. The dashboard cannot access any session content -- transcripts, digests, or chat history are completely invisible from the web UI.

**What to fix**:
1. Add `GET /sessions/:id` -- merge registration data (core.db) with content summary from SessionStore (memory.db): metadata, digest, transcript count, chat message count
2. Add `GET /sessions/:id/transcript` -- paginated transcript entries
3. Add `GET /sessions/:id/chat` -- paginated chat history
4. Ensure `sessionStore` is in `CoreDependencies` and passed to session routes
5. Add `SessionDetailResponse` type to `api-types.ts`
6. Add `get()`, `transcript()`, `chat()` methods to `api-client.ts` sessions namespace

**Affected files**:
- `src/core/api/routes/sessions.ts`
- `src/core/api/server.ts`
- `src/dashboard/lib/api-client.ts`
- `src/shared/api-types.ts`

---

## SA-002: Expose FTS5 Search via HTTP + API Client

**Severity**: CRITICAL
**Effort**: 1.5 hours
**Audit ref**: F3 (FTS5 search exists but is completely invisible)

**Description**: `SessionStore.searchTranscripts()` implements FTS5 full-text search across transcripts with snippet extraction and HTML `<mark>` highlighting. This is one of the most powerful features in the storage layer, and it has zero HTTP surface. No route exposes it, and the API client has no `sessions.search()` method.

**What to fix**:
1. Add `GET /sessions/search?q=...&limit=...` route that calls `deps.sessionStore.searchTranscripts(q, limit)`
2. Return `{ results: [{ sessionId, snippet }], total }` response shape
3. Add `SessionSearchResponse` type to `api-types.ts`
4. Add `search(q, limit)` method to `api-client.ts` sessions namespace

**Affected files**:
- `src/core/api/routes/sessions.ts`
- `src/dashboard/lib/api-client.ts`
- `src/shared/api-types.ts`

---

## SA-003: Session Detail Drill-Down UI

**Severity**: HIGH
**Effort**: 2 hours
**Audit ref**: S2 (no session detail drill-down)
**Depends on**: SA-001

**Description**: Expanding a session row shows only 3 metadata fields (sessionId, registeredAt, lastHeartbeat) plus an "End Session" button. No transcript preview, no digest summary, no chat message count, no session duration, no agent activity. The view name "Session Archive" implies browsable historical content, but the expanded state is nearly empty.

**What to fix**:
1. Redesign expanded row to include: session duration (registered to last heartbeat), transcript entry count, chat message count, digest preview (truncated ~200 chars with "Show more"), last 5 transcript entries as mini-timeline
2. Add fetch-on-expand that calls `api.sessions.get(sessionId)` with loading skeleton
3. Style with `prism-panel` for content area, `ai-text` for digest preview, `mono-text` for transcript entries

**Affected files**:
- `src/dashboard/views/SessionArchive.tsx`

---

## SA-004: FTS5 Transcript Search UI

**Severity**: HIGH
**Effort**: 1.5 hours
**Audit ref**: S1 (no search capability)
**Depends on**: SA-002

**Description**: For a view called "Session Archive," the absence of search is a major gap. SessionStore has FTS5 search with snippet extraction and `<mark>` highlighting. The UI has no search input whatsoever.

**What to fix**:
1. Add search input above filter controls with debounced onChange (300ms)
2. When non-empty, switch from `api.sessions.list()` to `api.sessions.search(query)`
3. Display results as session cards with snippet highlights rendered via `dangerouslySetInnerHTML` (safe -- content from own FTS5 engine)
4. Add "Clear" button to reset to normal list view
5. Style using design system tokens

**Affected files**:
- `src/dashboard/views/SessionArchive.tsx`

---

## SA-005: Grouped Layout by Session Status

**Severity**: HIGH
**Effort**: 1 hour
**Audit refs**: S3 (no grouped/sectioned layout), M3 (status grouping computed but unused)

**Description**: Active, idle, and ended sessions are mixed in a single flat list sorted by last heartbeat. The `activeSessions`, `idleSessions`, `endedSessions` arrays are already computed (lines 67-69) but only used for the count in the subtitle -- the actual rendered list iterates the unsorted original. This is wasted computation and a missed UX opportunity.

**What to fix**:
1. Replace flat list with grouped sections: Active (green header), Idle (amber header), Ended (gray header, collapsed by default)
2. Use the already-computed filtered arrays for rendering instead of the flat `sessions` list
3. Section headers should be collapsible with session count badge

**Affected files**:
- `src/dashboard/views/SessionArchive.tsx`

---

## SA-006: SSE Live Updates Replace Polling

**Severity**: MEDIUM
**Effort**: 1 hour
**Audit ref**: F6 (polling interval is 30s, no SSE subscription)

**Description**: The session routes emit SSE events on register/end via `bus.broadcast()`, but SessionArchive.tsx does not subscribe to SSE. It polls every 30 seconds. A session could register and end within the polling gap without the dashboard ever showing it.

**What to fix**:
1. Subscribe to SSE `session:registered` and `session:ended` event types
2. On event receipt, re-fetch session list (debounced 500ms to batch rapid events)
3. Keep 30s poll as fallback for SSE disconnection
4. Optionally add optimistic update for new sessions from event payload

**Affected files**:
- `src/dashboard/views/SessionArchive.tsx`

---

## SA-007: Pagination Controls

**Severity**: MEDIUM
**Effort**: 1 hour
**Audit ref**: S4 (no pagination UI)

**Description**: The API supports pagination (`limit`/`offset`) and returns `total`, but the UI fetches all sessions with the default limit (100) and has no next/previous controls or infinite scroll.

**What to fix**:
1. Pass `limit` and `offset` to `api.sessions.list()`
2. Add pagination controls at the bottom: "Showing X-Y of Z", Previous/Next buttons
3. Default page size: 25
4. Persist page size preference in local state

**Affected files**:
- `src/dashboard/views/SessionArchive.tsx`

---

## SA-008: Accessibility Pass

**Severity**: MEDIUM
**Effort**: 1.5 hours
**Audit ref**: Accessibility table in Pass 2

**Description**: Clickable cards use `<div>` without `role="button"`, `tabIndex`, or `onKeyDown`. Status dots convey info via color only with no `aria-label`. Select input has no associated `<label>`. No `focus-visible` styles on any interactive element. Error banner has no `role="alert"`.

**What to fix**:
1. `SessionRow`: Add `role="button"`, `tabIndex={0}`, `onKeyDown` (Enter/Space toggles). Or refactor to `<details>/<summary>`
2. Status dot: Add `aria-label={`Session ${name} is ${status}`}`
3. Select: Add associated `<label>` (visually hidden `sr-only`)
4. Add `:focus-visible` outline styles: `outline: 2px solid var(--accent-primary); outline-offset: 2px`
5. Error banner: Add `role="alert"` and `aria-live="assertive"`
6. "End Session" button: Add `aria-label={`End session ${name}`}`

**Affected files**:
- `src/dashboard/views/SessionArchive.tsx`

---

## SA-009: End Session Confirmation Dialog

**Severity**: MEDIUM
**Effort**: 0.5 hours
**Audit ref**: S6 (no confirmation dialog on "End Session")

**Description**: Ending a session is destructive (marks it ended, cannot be restarted). The "End Session" button fires immediately with no confirmation. A misclick ends a session permanently.

**What to fix**:
1. Add confirmation step before ending a session -- either native `confirm()` dialog or two-click pattern (click once reveals "Confirm?" button with auto-dismiss after 3s)
2. Disable the button while the API call is in flight

**Affected files**:
- `src/dashboard/views/SessionArchive.tsx`

---

## SA-010: Live Heartbeat Ticker

**Severity**: LOW
**Effort**: 0.5 hours
**Audit ref**: S7 (heartbeat staleness computed once at render)

**Description**: `lastHeartbeatAgo` is computed once in the render function as `Math.floor((Date.now() - session.lastHeartbeat) / 1000)`. It does not update between renders, so the "Xs ago" display goes stale for up to 30 seconds until the next poll cycle.

**What to fix**:
1. Create a `useRelativeTime(timestamp)` hook with internal `setInterval` (1s for <60s, 10s for <5min, 60s for older)
2. Or simpler: add a `tick` counter state at `SessionArchive` level with 5s interval, pass as prop to force SessionRow re-renders
3. Clean up interval on unmount

**Affected files**:
- `src/dashboard/views/SessionArchive.tsx`

---

## SA-011: Performance -- Memo + Style Hoisting

**Severity**: LOW
**Effort**: 1 hour
**Audit refs**: M2 (inline style objects every render), M4 (no optimistic update)

**Description**: `SessionRow` creates ~10 style objects per render. With 50 sessions, that is 500 style objects every 30 seconds. `SessionRow` is not wrapped in `React.memo`, so every poll re-renders all rows even if nothing changed. `handleEndSession` re-fetches the entire list instead of optimistically updating local state.

**What to fix**:
1. Wrap `SessionRow` in `React.memo` with custom comparator checking `session.status`, `session.lastHeartbeat`, `session.sessionId`, `expanded`
2. Hoist all inline style objects to module-level constants (HEADER_STYLE, ROW_BAR_STYLE, META_LABEL_STYLE, etc.)
3. Add optimistic update to `handleEndSession` -- immediately set local session status to `ended` while API call is in flight

**Affected files**:
- `src/dashboard/views/SessionArchive.tsx`

---

## SA-012: Dead Code Removal + Type Cleanup

**Severity**: LOW
**Effort**: 0.5 hours
**Audit refs**: F5 (normaliseSessions papers over confusion), M1 (normaliser is dead code), M5 (no debounce on filter)

**Description**: `normaliseSessions` function (lines 12-19) contains dead code -- the `Array.isArray(data)` fallback can never be reached because the API client always returns `SessionListResponse` which has a `sessions` field. The function also casts to `Record<string, unknown>` unnecessarily. Type assertions can be replaced with proper type guards or removed entirely.

**What to fix**:
1. Remove `normaliseSessions` function entirely. Replace usage with direct `data.sessions` access since `api.sessions.list()` returns properly typed `SessionListResponse`
2. Extract hardcoded constants: `POLL_INTERVAL_MS = 30_000`, `MAX_WIDTH = '1200px'`
3. Add explicit return type annotations to `SessionRow` and `MetaItem`

**Affected files**:
- `src/dashboard/views/SessionArchive.tsx`

---

## Dependency Graph

```
SA-001 (HTTP routes) ─┬─> SA-003 (detail drill-down UI)
                      │
SA-002 (FTS5 HTTP)  ──┴─> SA-004 (search UI)

SA-005 (grouped layout)  -- independent
SA-006 (SSE updates)      -- independent
SA-007 (pagination)       -- independent
SA-008 (accessibility)    -- independent (but best after SA-005, SA-009)
SA-009 (confirmation)     -- independent
SA-010 (heartbeat ticker) -- independent
SA-011 (memo + styles)    -- independent
SA-012 (dead code)        -- independent
```

## Recommended Execution Order

1. **SA-001** + **SA-002** (backend routes -- unblocks all UI work)
2. **SA-003** + **SA-004** (the two features that justify the "Archive" name)
3. **SA-005** + **SA-007** (layout and navigation improvements)
4. **SA-006** + **SA-009** (real-time updates and safety)
5. **SA-008** (accessibility -- best done after layout is stable)
6. **SA-010** + **SA-011** + **SA-012** (polish and cleanup)
